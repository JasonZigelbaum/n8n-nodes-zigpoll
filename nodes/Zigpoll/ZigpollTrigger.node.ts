import {
  INodeType,
  INodeTypeDescription,
  IWebhookFunctions,
  IHookFunctions,
  IWebhookResponseData,
  ICredentialTestFunctions,
  ICredentialsDecrypted,
  INodeCredentialTestResult,
  NodeConnectionTypes
} from 'n8n-workflow';

import { getSurveys } from './GenericFunctions';

export class ZigpollTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Zigpoll Trigger',
    icon: { light: 'file:zigpoll.svg', dark: 'file:zigpoll.dark.svg' },
    name: 'zigpollTrigger',
    group: ['trigger'],
    version: 1,
    description: 'Starts the workflow when a respondent submits answers to a Zigpoll survey',
    defaults: {
      name: 'Zigpoll',
    },
    inputs: [],
    outputs: [NodeConnectionTypes.Main],
    credentials: [
      {
        name: 'zigpollApi',
        required: true,
        testedBy: 'testZigpollTokenAuth',
      },
    ],
    webhooks: [
      {
        name: 'default',
        httpMethod: 'POST',
        responseMode: 'onReceived',
        path: 'zigpoll-survey',
      },
    ],
    properties: [
      {
        displayName: 'Survey Name or ID',
        name: 'surveyId',
        type: 'options',
        default: '',
        required: true,
        description: 'Select the survey to listen for. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
        typeOptions: {
          loadOptionsMethod: 'getSurveys',
        },
      },
      {
        displayName: 'Completed Surveys Only',
        name: 'completedOnly',
        type: 'boolean',
        default: false,
        description: 'Whether to trigger once, when the respondent finishes the survey, with all of their answers. When off, a survey with several questions can trigger more than once as answers come in.',
      },
    ]
  };

  methods = {
    loadOptions: {
      getSurveys,
    },
    credentialTest: {
      async testZigpollTokenAuth(
        this: ICredentialTestFunctions,
        credential: ICredentialsDecrypted,
      ): Promise<INodeCredentialTestResult> {
        const credentials = credential.data;
        const options = {
          headers: {
            Authorization: `Bearer ${credentials!.apiKey}`,
          },
          uri: 'https://v1.zigpoll.com/me',
          json: true,
        };
        try {
          const response = await this.helpers.request(options);
          if (!response._id) {
            return {
              status: 'Error',
              message: 'Token is not valid.',
            };
          }
        } catch (err) {
          return {
            status: 'Error',
            message: `Token is not valid; ${err.message}`,
          };
        }

        return {
          status: 'OK',
          message: 'Authentication successful!',
        };
      },
    },
  };

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        // Optional: return true if webhook already exists
        return false;
      },
      async create(this: IHookFunctions): Promise<boolean> {
        let targetUrl = this.getNodeWebhookUrl('default');
        const pollId = this.getNodeParameter('surveyId') as string;

        const response = await this.helpers.httpRequestWithAuthentication.call(this, 'zigpollApi', {
          method: 'POST',
          url: 'https://v1.zigpoll.com/n8n/hooks',
          body: {
            targetUrl,
            pollId,
            completedOnly: this.getNodeParameter('completedOnly', false) as boolean,
          },
          json: true,
        });

        const webhookId = response.data.externalHookId;
        this.getWorkflowStaticData('node').webhookId = webhookId;

        return true;
      },
      async delete(this: IHookFunctions): Promise<boolean> {
        const staticData = this.getWorkflowStaticData('node');
        const pollId = this.getNodeParameter('surveyId') as string;

        const webhookId = staticData.webhookId;

        if (!webhookId) return true;

        const url = `https://v1.zigpoll.com/n8n/hooks`;

        await this.helpers.httpRequestWithAuthentication.call(this, 'zigpollApi', {
          method: 'DELETE',
          url,
          body: {
            pollId,
            targetUrl: webhookId
          },
          json: true
        });

        return true;
      },
    },
  };

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const body = this.getBodyData();

    const expectedSurveyId = this.getNodeParameter('surveyId') as string;

    if (body.pollId !== expectedSurveyId) {
      return {
        workflowData: [],
      };
    }

    body.receivedAt = Date.now()

    return {
      workflowData: [[{ json: body }]],
    };
  }
}
