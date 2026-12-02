import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { getSurveys, zigpollApiRequest, zigpollApiRequestAllAccounts } from './GenericFunctions';
import { newSince, shapeCapturedEmail, shapePattern, shapeSurvey, sortSurveys } from './shape';

/* Events that Zigpoll does not push, so the node checks for them on the
   schedule the workflow sets. New survey responses are pushed: use the
   Zigpoll Trigger node for those. */
export class ZigpollPollingTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Zigpoll Polling Trigger',
		name: 'zigpollPollingTrigger',
		icon: { light: 'file:zigpoll.svg', dark: 'file:zigpoll.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description:
			'Starts the workflow when an email is captured, a new pattern is found, or a survey is created in Zigpoll',
		defaults: {
			name: 'Zigpoll Polling Trigger',
		},
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'zigpollApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'New Email Captured',
						value: 'newCapturedEmail',
						description: 'A respondent gave their email address in a survey',
					},
					{
						name: 'New Pattern',
						value: 'newPattern',
						description:
							'Zigpoll found a new pattern in your responses, with a headline, what it means and a recommended action',
					},
					{
						name: 'New Survey',
						value: 'newSurvey',
						description: 'A survey was created in your Zigpoll account',
					},
				],
				default: 'newCapturedEmail',
			},
			{
				displayName: 'Survey Name or ID',
				name: 'surveyId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getSurveys' },
				default: '',
				description:
					'Only watch this survey. Leave empty to watch every survey in your account. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: {
					show: {
						event: ['newCapturedEmail', 'newPattern'],
					},
				},
			},
		],
	};

	methods = {
		loadOptions: {
			getSurveys,
		},
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const event = this.getNodeParameter('event') as string;
		const staticData = this.getWorkflowStaticData('node');
		let items: IDataObject[] = [];

		if (event === 'newSurvey') {
			const polls = await zigpollApiRequest.call(this, 'GET', '/polls');
			items = sortSurveys((Array.isArray(polls) ? polls : []).map(shapeSurvey));
		} else {
			const surveyId = this.getNodeParameter('surveyId', '') as string;
			const isPattern = event === 'newPattern';
			const path = isPattern ? '/poll/patterns' : '/emails';
			const shape = isPattern ? shapePattern : shapeCapturedEmail;
			const dateKey = isPattern ? 'firstSeenAt' : 'capturedAt';
			const collect = (data: any) =>
				((data && data.data) || []).filter((row: IDataObject) => row && row._id).map(shape);
			const qs: IDataObject = { limit: 200 };
			const rows: IDataObject[] = surveyId
				? collect(
						await zigpollApiRequest.call(this, 'GET', path, undefined, { ...qs, pollId: surveyId }),
					)
				: await zigpollApiRequestAllAccounts.call(this, path, qs, collect);
			items = rows.sort((a, b) => String(b[dateKey] || '').localeCompare(String(a[dateKey] || '')));
		}

		/* A manual test run shows the newest item so fields can be mapped. */
		if (this.getMode() === 'manual') {
			return items.length ? [this.helpers.returnJsonArray(items.slice(0, 1))] : null;
		}

		/* Each event and survey choice keeps its own memory, so changing the
		   node's settings does not replay or skip items. */
		const key = `seen:${event}:${this.getNodeParameter('surveyId', '') || 'all'}`;
		const { fresh, seen } = newSince(items, staticData[key] as string[] | undefined);
		staticData[key] = seen;

		return fresh.length ? [this.helpers.returnJsonArray(fresh)] : null;
	}
}
