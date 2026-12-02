import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	getQuestions,
	getSurveys,
	zigpollApiRequest,
	zigpollApiRequestAllAccounts,
} from './GenericFunctions';
import {
	filterSurveys,
	shapeAnswer,
	shapeAttribution,
	shapeCapturedEmail,
	shapeNpsScores,
	shapePattern,
	shapeRespondent,
	shapeResponseCounts,
	shapeSurvey,
	shapeSurveyResults,
	toIso,
	toList,
	toMillis,
} from './shape';

const show = (resource: string[], operation?: string[]) => ({
	show: operation ? { resource, operation } : { resource },
});

const surveyField = (
	resource: string[],
	operation: string[],
	required: boolean,
	description: string,
): INodeProperties => ({
	displayName: 'Survey Name or ID',
	name: 'surveyId',
	type: 'options',
	typeOptions: { loadOptionsMethod: 'getSurveys' },
	default: '',
	required,
	description: `${description}. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.`,
	displayOptions: show(resource, operation),
});

const questionField = (
	resource: string[],
	operation: string[],
	required: boolean,
	description: string,
): INodeProperties => ({
	displayName: 'Question Name or ID',
	name: 'questionId',
	type: 'options',
	typeOptions: { loadOptionsMethod: 'getQuestions', loadOptionsDependsOn: ['surveyId'] },
	default: '',
	required,
	description: `${description}. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.`,
	displayOptions: show(resource, operation),
});

const dateRangeFields = (resource: string[], operation: string[]): INodeProperties[] => [
	{
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		default: '',
		description: 'Only include answers given on or after this time. Leave empty for no lower limit.',
		displayOptions: show(resource, operation),
	},
	{
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		default: '',
		description: 'Only include answers given on or before this time. Leave empty to include everything up to now.',
		displayOptions: show(resource, operation),
	},
];

const limitField = (resource: string[], operation: string[]): INodeProperties => ({
	displayName: 'Limit',
	name: 'limit',
	type: 'number',
	typeOptions: { minValue: 1 },
	default: 50,
	description: 'Max number of results to return',
	displayOptions: show(resource, operation),
});

export class Zigpoll implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Zigpoll',
		name: 'zigpoll',
		icon: { light: 'file:zigpoll.svg', dark: 'file:zigpoll.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Read survey answers, results, NPS and attribution from Zigpoll, find respondents, and send survey invitations',
		defaults: {
			name: 'Zigpoll',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'zigpollApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Answer', value: 'answer' },
					{ name: 'Attribution Report', value: 'attributionReport' },
					{ name: 'Captured Email', value: 'capturedEmail' },
					{ name: 'Invitation', value: 'invitation' },
					{ name: 'NPS Score', value: 'npsScore' },
					{ name: 'Pattern', value: 'pattern' },
					{ name: 'Respondent', value: 'respondent' },
					{ name: 'Response Count', value: 'responseCount' },
					{ name: 'Survey', value: 'survey' },
					{ name: 'Survey Link', value: 'surveyLink' },
					{ name: 'Survey Result', value: 'surveyResult' },
				],
				default: 'answer',
			},

			// ----------------------------------------------------------------
			// Operations
			// ----------------------------------------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['answer']),
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description:
							'Get the answers given to a survey in a date range, one item per question answered',
						action: 'Get many answers',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['attributionReport']),
				options: [
					{
						name: 'Get',
						value: 'get',
						description:
							'Get the channel breakdown for a "How did you hear about us?" question, with revenue and change against the previous period',
						action: 'Get an attribution report',
					},
				],
				default: 'get',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['capturedEmail']),
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get the email addresses respondents gave in a survey, newest first',
						action: 'Get many captured emails',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['invitation']),
				options: [
					{
						name: 'Send Email',
						value: 'sendEmail',
						description: 'Send a survey invitation by email to one or more recipients',
						action: 'Send an email invitation',
					},
					{
						name: 'Send SMS',
						value: 'sendSms',
						description: 'Send a survey invitation by text message to one or more phone numbers',
						action: 'Send an SMS invitation',
					},
				],
				default: 'sendEmail',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['npsScore']),
				options: [
					{
						name: 'Get',
						value: 'get',
						description:
							'Get the NPS score of a survey for a date range, with promoter, passive and detractor counts',
						action: 'Get an NPS score',
					},
				],
				default: 'get',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['pattern']),
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description:
							'Get the patterns Zigpoll found in your responses, each with a headline, what it means and a recommended action',
						action: 'Get many patterns',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['respondent']),
				options: [
					{
						name: 'Find',
						value: 'find',
						description:
							'Find a respondent by email, order number, Shopify customer or name, with everything they answered',
						action: 'Find a respondent',
					},
				],
				default: 'find',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['responseCount']),
				options: [
					{
						name: 'Get',
						value: 'get',
						description: 'Get how many answers a survey received per day, week or month',
						action: 'Get response counts',
					},
				],
				default: 'get',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['survey']),
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get your surveys, optionally filtered by title or status',
						action: 'Get many surveys',
					},
					{
						name: 'Publish or Pause',
						value: 'setVisibility',
						description:
							'Make a survey live so it collects responses, or pause it so it stops showing',
						action: 'Publish or pause a survey',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['surveyLink']),
				options: [
					{
						name: 'Create',
						value: 'create',
						description:
							'Create a unique, trackable link to a survey that you can send through any other app',
						action: 'Create a survey link',
					},
				],
				default: 'create',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: show(['surveyResult']),
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description:
							'Get the results of a survey, one item per question, with how many times each answer was chosen and its share',
						action: 'Get many survey results',
					},
				],
				default: 'getAll',
			},

			// ----------------------------------------------------------------
			// answer: getAll
			// ----------------------------------------------------------------
			surveyField(['answer'], ['getAll'], true, 'The survey whose answers to get'),
			limitField(['answer'], ['getAll']),
			...dateRangeFields(['answer'], ['getAll']),
			{
				displayName: 'Order',
				name: 'order',
				type: 'options',
				options: [
					{ name: 'Newest First', value: 'newest' },
					{ name: 'Oldest First', value: 'oldest' },
				],
				default: 'newest',
				description: 'Which answers come first in the results',
				displayOptions: show(['answer'], ['getAll']),
			},

			// ----------------------------------------------------------------
			// attributionReport: get
			// ----------------------------------------------------------------
			surveyField(
				['attributionReport'],
				['get'],
				true,
				'The survey that asks customers where they heard about you',
			),
			questionField(
				['attributionReport'],
				['get'],
				true,
				'The attribution question, usually "How did you hear about us?". Each answer option is reported as a channel',
			),
			{
				displayName: 'Start Date',
				name: 'startDate',
				type: 'dateTime',
				default: '',
				description: 'The start of the reporting period. Leave empty for the 90 days before the end date.',
				displayOptions: show(['attributionReport'], ['get']),
			},
			{
				displayName: 'End Date',
				name: 'endDate',
				type: 'dateTime',
				default: '',
				description: 'The end of the reporting period. Leave empty for now.',
				displayOptions: show(['attributionReport'], ['get']),
			},

			// ----------------------------------------------------------------
			// capturedEmail: getAll  /  pattern: getAll
			// ----------------------------------------------------------------
			surveyField(
				['capturedEmail', 'pattern'],
				['getAll'],
				false,
				'Only this survey. Leave empty for every survey in your account',
			),
			limitField(['capturedEmail', 'pattern'], ['getAll']),

			// ----------------------------------------------------------------
			// invitation: sendEmail, sendSms
			// ----------------------------------------------------------------
			{
				displayName:
					'If an AI Agent uses this operation as a tool, set Recipients yourself rather than letting the model fill it in. Survey answers are written by the public, and a model that reads them should not decide who gets a message.',
				name: 'agentNotice',
				type: 'notice',
				default: '',
				displayOptions: show(['invitation'], ['sendEmail', 'sendSms']),
			},
			surveyField(
				['invitation'],
				['sendEmail', 'sendSms'],
				true,
				'The survey to invite people to. It must be live before invitations can be sent',
			),
			{
				displayName: 'Recipients',
				name: 'recipients',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'jane@example.com, sam@example.com',
				description:
					'One email address, or several separated by commas. Invalid addresses are skipped, and each send counts toward the monthly email limit of your Zigpoll plan.',
				displayOptions: show(['invitation'], ['sendEmail']),
			},
			{
				displayName: 'Recipients',
				name: 'recipients',
				type: 'string',
				default: '',
				required: true,
				placeholder: '+14155551234',
				description:
					'One phone number, or several separated by commas, with country code. Each text counts toward the monthly SMS limit of your Zigpoll plan.',
				displayOptions: show(['invitation'], ['sendSms']),
			},
			{
				displayName: 'Message',
				name: 'message',
				type: 'string',
				typeOptions: { rows: 3 },
				default: '',
				description:
					'Custom text for the message. The survey link is added automatically, and any links you include are removed. Leave empty to send the default message.',
				displayOptions: show(['invitation'], ['sendSms']),
			},

			// ----------------------------------------------------------------
			// npsScore: get  /  surveyResult: getAll
			// ----------------------------------------------------------------
			surveyField(['npsScore'], ['get'], true, 'A survey with an NPS, rating or satisfaction question'),
			questionField(
				['npsScore'],
				['get'],
				false,
				'The rating question to score. Leave empty to score every rating question in the survey, most answered first',
			),
			...dateRangeFields(['npsScore'], ['get']),
			surveyField(['surveyResult'], ['getAll'], true, 'The survey to get results for'),
			questionField(
				['surveyResult'],
				['getAll'],
				false,
				'Only this question. Leave empty for every question in the survey, in order',
			),
			...dateRangeFields(['surveyResult'], ['getAll']),

			// ----------------------------------------------------------------
			// respondent: find
			// ----------------------------------------------------------------
			{
				displayName: 'Search By',
				name: 'searchBy',
				type: 'options',
				options: [
					{ name: 'Email', value: 'email', description: 'The fastest and most exact way to search' },
					{ name: 'Name', value: 'name', description: 'At least two characters of the respondent name' },
					{ name: 'Order Number', value: 'order', description: 'A Shopify order number, such as #1042' },
					{ name: 'Shopify Customer ID', value: 'customerId', description: 'A numeric Shopify customer ID' },
				],
				default: 'email',
				description: 'What to look the respondent up by',
				displayOptions: show(['respondent'], ['find']),
			},
			{
				displayName: 'Search Value',
				name: 'searchValue',
				type: 'string',
				default: '',
				required: true,
				description: 'The email, name, order number or customer ID to search for',
				displayOptions: show(['respondent'], ['find']),
			},
			surveyField(
				['respondent'],
				['find'],
				false,
				'Limits a name search to one survey. Leave empty to search every account your API key can open',
			),

			// ----------------------------------------------------------------
			// responseCount: get
			// ----------------------------------------------------------------
			surveyField(['responseCount'], ['get'], true, 'The survey to count answers for'),
			{
				displayName: 'Group By',
				name: 'groupBy',
				type: 'options',
				options: [
					{ name: 'Day', value: 'day' },
					{ name: 'Month', value: 'month' },
					{ name: 'Week', value: 'week' },
				],
				default: 'day',
				description: 'The size of each period in the results. Periods are in UTC.',
				displayOptions: show(['responseCount'], ['get']),
			},
			...dateRangeFields(['responseCount'], ['get']),

			// ----------------------------------------------------------------
			// survey: getAll, setVisibility
			// ----------------------------------------------------------------
			{
				displayName: 'Title Contains',
				name: 'title',
				type: 'string',
				default: '',
				description:
					'All or part of the survey title. Matching ignores capitalization. Leave empty to get every survey, newest first.',
				displayOptions: show(['survey'], ['getAll']),
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: [
					{ name: 'Any', value: '' },
					{ name: 'Archived', value: 'archived' },
					{ name: 'Draft (Hidden)', value: 'draft' },
					{ name: 'Live (Collecting Responses)', value: 'live' },
				],
				default: '',
				description: 'Only return surveys in this state',
				displayOptions: show(['survey'], ['getAll']),
			},
			limitField(['survey'], ['getAll']),
			surveyField(['survey'], ['setVisibility'], true, 'The survey to publish or pause'),
			{
				displayName: 'Set Survey To',
				name: 'state',
				type: 'options',
				options: [
					{ name: 'Live (Published and Collecting Responses)', value: 'live' },
					{ name: 'Paused (Hidden From Respondents)', value: 'paused' },
				],
				default: 'live',
				description:
					'Pausing keeps the survey and all of its responses. It only stops the survey from showing.',
				displayOptions: show(['survey'], ['setVisibility']),
			},

			// ----------------------------------------------------------------
			// surveyLink: create
			// ----------------------------------------------------------------
			surveyField(['surveyLink'], ['create'], true, 'The survey the link opens'),
			{
				displayName: 'Metadata',
				name: 'metadata',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Metadata',
				default: {},
				description:
					'Details to attach to every response collected through this link, such as an email, customer ID or order number. They come back on the response so you can tell who answered.',
				displayOptions: show(['surveyLink'], ['create']),
				options: [
					{
						displayName: 'Item',
						name: 'item',
						values: [
							{
								displayName: 'Key',
								name: 'key',
								type: 'string',
								default: '',
							},
							{
								displayName: 'Value',
								name: 'value',
								type: 'string',
								default: '',
							},
						],
					},
				],
			},
			{
				displayName: 'Expires At',
				name: 'expiresAt',
				type: 'dateTime',
				default: '',
				description: 'When the link stops working. Leave empty for a link that does not expire.',
				displayOptions: show(['surveyLink'], ['create']),
			},
		],
	};

	methods = {
		loadOptions: {
			getSurveys,
			getQuestions,
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const dateRange = (i: number, qs: IDataObject) => {
			const pairs: Array<[string, string, string]> = [
				['startDate', 'createdAfter', 'Start Date'],
				['endDate', 'createdBefore', 'End Date'],
			];
			for (const [param, key, label] of pairs) {
				const millis = toMillis(this.getNodeParameter(param, i, ''), this.getTimezone());
				if (millis === undefined) continue;
				if (Number.isNaN(millis)) {
					throw new NodeOperationError(
						this.getNode(),
						`${label} is not a date Zigpoll can read. Use a format like 2026-01-31T00:00:00Z.`,
						{ itemIndex: i },
					);
				}
				qs[key] = millis;
			}
		};

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const surveyId = this.getNodeParameter('surveyId', i, '') as string;
				let results: IDataObject[] = [];

				if (resource === 'answer') {
					const limit = Math.min(this.getNodeParameter('limit', i, 50) as number, 5000);
					const qs: IDataObject = { pollId: surveyId, limit };
					dateRange(i, qs);
					if (this.getNodeParameter('order', i, 'newest') === 'oldest') qs.order = 'oldest';
					const page = await zigpollApiRequest.call(this, 'GET', '/responses', undefined, qs);
					results = (page && Array.isArray(page.data) ? page.data : []).map(shapeAnswer);
				} else if (resource === 'attributionReport') {
					const questionId = this.getNodeParameter('questionId', i) as string;
					const qs: IDataObject = { slideId: questionId };
					dateRange(i, qs);
					const data = await zigpollApiRequest.call(
						this,
						'GET',
						'/poll/attribution',
						undefined,
						qs,
						'Zigpoll could not find that question. Choose the survey again, then pick its attribution question from the list.',
					);
					results = [shapeAttribution(data, questionId)];
				} else if (resource === 'capturedEmail' || resource === 'pattern') {
					const limit = this.getNodeParameter('limit', i, 50) as number;
					const path = resource === 'pattern' ? '/poll/patterns' : '/emails';
					const shape = resource === 'pattern' ? shapePattern : shapeCapturedEmail;
					const dateKey = resource === 'pattern' ? 'firstSeenAt' : 'capturedAt';
					const collect = (data: IDataObject) =>
						((data && (data.data as IDataObject[])) || [])
							.filter((row: IDataObject) => row && row._id)
							.map(shape);
					const qs: IDataObject =
						resource === 'pattern'
							? { limit: Math.min(Math.max(limit, 1), 200), sort: 'newest' }
							: { limit: Math.min(Math.max(limit, 1), 5000) };
					const rows = surveyId
						? collect(
								await zigpollApiRequest.call(this, 'GET', path, undefined, {
									...qs,
									pollId: surveyId,
								}),
							)
						: await zigpollApiRequestAllAccounts.call(this, path, qs, collect);
					results = rows
						.sort((a: IDataObject, b: IDataObject) =>
							String(b[dateKey] || '').localeCompare(String(a[dateKey] || '')),
						)
						.slice(0, limit);
				} else if (resource === 'invitation') {
					const recipients = toList(this.getNodeParameter('recipients', i));
					if (!recipients.length) {
						throw new NodeOperationError(this.getNode(), 'Add at least one recipient.', {
							itemIndex: i,
						});
					}
					if (operation === 'sendEmail') {
						const data = await zigpollApiRequest.call(this, 'POST', '/send-email', {
							pollId: surveyId,
							recipients,
						});
						const skipped = Array.isArray(data.skipped) ? data.skipped : [];
						results = [
							{
								success: true,
								surveyId,
								sentCount: typeof data.sent === 'number' ? data.sent : recipients.length,
								skippedCount: skipped.length,
								skippedRecipients: skipped,
							},
						];
					} else {
						const body: IDataObject = { pollId: surveyId, recipients };
						const message = this.getNodeParameter('message', i, '') as string;
						if (message) body.message = message;
						await zigpollApiRequest.call(this, 'POST', '/send-sms', body);
						results = [{ success: true, surveyId, recipientCount: recipients.length }];
					}
				} else if (resource === 'npsScore' || resource === 'surveyResult') {
					const questionId = this.getNodeParameter('questionId', i, '') as string;
					const qs: IDataObject = { pollId: surveyId };
					dateRange(i, qs);
					const slides = await zigpollApiRequest.call(this, 'GET', '/slides', undefined, qs);
					results =
						resource === 'npsScore'
							? shapeNpsScores(slides, surveyId, questionId)
							: shapeSurveyResults(slides, surveyId, questionId);
				} else if (resource === 'respondent') {
					const searchBy = this.getNodeParameter('searchBy', i) as string;
					const searchValue = String(this.getNodeParameter('searchValue', i, '')).trim();
					if (!searchValue) {
						throw new NodeOperationError(this.getNode(), 'Enter a value to search for.', {
							itemIndex: i,
						});
					}
					const criteria: IDataObject = { [searchBy]: searchValue };
					const collect = (data: IDataObject) =>
						((data && (data.matches as IDataObject[])) || []).map(shapeRespondent);
					results = surveyId
						? collect(
								await zigpollApiRequest.call(this, 'GET', '/participant/find', undefined, {
									...criteria,
									pollId: surveyId,
								}),
							)
						: await zigpollApiRequestAllAccounts.call(this, '/participant/find', criteria, collect);
				} else if (resource === 'responseCount') {
					const groupBy = this.getNodeParameter('groupBy', i, 'day') as string;
					const qs: IDataObject = { pollId: surveyId, groupBy };
					dateRange(i, qs);
					const data = await zigpollApiRequest.call(
						this,
						'GET',
						'/poll/response-counts',
						undefined,
						qs,
					);
					results = [shapeResponseCounts(data, surveyId, groupBy)];
				} else if (resource === 'survey' && operation === 'getAll') {
					const polls = await zigpollApiRequest.call(this, 'GET', '/polls');
					results = filterSurveys(
						(Array.isArray(polls) ? polls : []).map(shapeSurvey),
						this.getNodeParameter('title', i, '') as string,
						this.getNodeParameter('status', i, '') as string,
					).slice(0, this.getNodeParameter('limit', i, 50) as number);
				} else if (resource === 'survey' && operation === 'setVisibility') {
					const publish = this.getNodeParameter('state', i) === 'live';
					await zigpollApiRequest.call(this, 'POST', '/poll/update', {
						pollId: surveyId,
						isVisible: publish,
					});
					/* Read back what is now true: the API keeps a survey hidden when
					   it has no questions or is archived, without reporting an error. */
					const survey = shapeSurvey(
						await zigpollApiRequest.call(this, 'GET', '/poll', undefined, { pollId: surveyId }),
					);
					if (publish && survey.status !== 'live') {
						throw new NodeOperationError(
							this.getNode(),
							survey.isArchived
								? 'This survey is archived, so it cannot be published. Unarchive it in Zigpoll first.'
								: 'This survey could not be published. Add at least one question to it in Zigpoll first.',
							{ itemIndex: i },
						);
					}
					results = [survey];
				} else if (resource === 'surveyLink') {
					const body: IDataObject = { pollId: surveyId };
					const pairs = (this.getNodeParameter('metadata.item', i, []) as IDataObject[]) || [];
					const metadata: IDataObject = {};
					pairs.forEach(({ key, value }) => {
						if (key) metadata[String(key)] = value;
					});
					if (Object.keys(metadata).length) body.metadata = metadata;
					const expiresRaw = this.getNodeParameter('expiresAt', i, '');
					if (expiresRaw) {
						const expiresAt = toIso(expiresRaw);
						if (!expiresAt) {
							throw new NodeOperationError(
								this.getNode(),
								'Expires At is not a date Zigpoll can read. Use a format like 2026-01-31T00:00:00Z.',
								{ itemIndex: i },
							);
						}
						body.expiresAt = expiresAt;
					}
					const data = await zigpollApiRequest.call(this, 'POST', '/generate-survey-link', body);
					results = [{ id: data.activityId, url: data.url, surveyId, expiresAt: body.expiresAt }];
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`The operation "${operation}" is not supported for the resource "${resource}".`,
						{ itemIndex: i },
					);
				}

				results.forEach((json) => returnData.push({ json, pairedItem: { item: i } }));
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, {
						message: error.message,
						httpCode: error.httpCode ?? undefined,
						itemIndex: i,
					});
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
