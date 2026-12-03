import {
  INodeType,
  INodeTypeDescription,
  IWebhookFunctions,
  IHookFunctions,
  IWebhookResponseData,
  NodeConnectionTypes
} from 'n8n-workflow';

import { getSurveys, zigpollApiRequest } from './GenericFunctions';

export class ZigpollTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Zigpoll Trigger',
    icon: { light: 'file:zigpoll.svg', dark: 'file:zigpoll.dark.svg' },
    name: 'zigpollTrigger',
    group: ['trigger'],
    version: 1,
    subtitle: '={{$parameter["completedOnly"] ? "Completed surveys" : "Every response"}}',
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
  };

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        // Optional: return true if webhook already exists
        return false;
      },
      async create(this: IHookFunctions): Promise<boolean> {
        const targetUrl = this.getNodeWebhookUrl('default');
        const pollId = this.getNodeParameter('surveyId') as string;

        // Through the shared request helper, so a rejected key or a plan
        // without API access is reported in plain words on activation.
        const response = await zigpollApiRequest.call(this, 'POST', '/n8n/hooks', {
          targetUrl,
          pollId,
          completedOnly: this.getNodeParameter('completedOnly', false) as boolean,
        });

        // Zigpoll identifies the subscription by its URL.
        const webhookId = (response && response.data && response.data.externalHookId) || targetUrl;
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

        // The subscription is gone, so forget its ID: a stale one would be
        // sent again the next time the workflow is deactivated.
        delete staticData.webhookId;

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
