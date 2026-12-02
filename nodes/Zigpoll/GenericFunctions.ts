import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

import { isQuestion, shapeSurvey, sortSurveys } from './shape';

export const BASE_URL = 'https://v1.zigpoll.com';

const PLAN_MESSAGE =
	'API access requires the Premium plan or higher. Upgrade your Zigpoll subscription at https://app.zigpoll.com to use this node.';

type Context = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions | IPollFunctions;

interface ApiResult {
	status: number;
	data: unknown;
}

const errorTextOf = (data: unknown): string | null =>
	data && typeof data === 'object' && typeof (data as IDataObject).error === 'string'
		? ((data as IDataObject).error as string)
		: null;

async function rawRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
): Promise<ApiResult> {
	const options: IHttpRequestOptions = {
		method,
		url: `${BASE_URL}${path}`,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	if (body && Object.keys(body).length) options.body = body;
	if (qs && Object.keys(qs).length) options.qs = qs;

	const response = await this.helpers.httpRequestWithAuthentication.call(
		this,
		'zigpollApi',
		options,
	);
	return { status: response.statusCode as number, data: response.body };
}

function fail(this: Context, status: number, message: string, data: unknown): never {
	throw new NodeApiError(
		this.getNode(),
		(data && typeof data === 'object' ? data : { message }) as JsonObject,
		{ message, httpCode: String(status) },
	);
}

/* Every call to the Zigpoll API goes through here, so each operation reports
   failures the same way. Two things the default handling misses: a plan
   without API access answers 403, which should read as an upgrade prompt;
   and the send and survey-link endpoints answer 200 with { error } when a
   plan limit or an unpublished survey stops them, which would otherwise look
   like success. */
export async function zigpollApiRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
	notFound?: string,
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the API's responses differ by endpoint; callers shape them
): Promise<any> {
	const { status, data } = await rawRequest.call(this, method, path, body, qs);
	const message = errorTextOf(data);

	if (status === 401) {
		fail.call(this, status, 'Zigpoll did not accept the API key. Check the Zigpoll credential.', data);
	}
	if (status === 403) {
		const isPlan = !message || /upgrade|plan/i.test(message);
		fail.call(this, status, isPlan ? PLAN_MESSAGE : (message as string), data);
	}
	if (status === 404) {
		fail.call(
			this,
			status,
			message ||
				notFound ||
				'Zigpoll could not find that survey. It may have been deleted, or it belongs to an account this API key cannot open.',
			data,
		);
	}
	if (status === 429) {
		fail.call(this, status, 'Zigpoll rate limit reached. Try again in a minute.', data);
	}
	if (status === 422 && !message) {
		/* The API answers 422 with no explanation both for a key it does not
		   recognise and for a request missing something it needs. */
		fail.call(
			this,
			status,
			'Zigpoll rejected the request (HTTP 422). Check that the API key in the Zigpoll credential is current, and that a survey is selected.',
			data,
		);
	}
	if (status >= 400) {
		fail.call(
			this,
			status,
			message || `Zigpoll returned an unexpected error (HTTP ${status}).`,
			data,
		);
	}
	if (message) {
		fail.call(this, status, message, data);
	}

	return data;
}

/* Runs one GET per account the API key can open and gathers the results. An
   account whose plan has no API access answers 403 and is skipped, as the
   survey list does, so one free account does not block the paid ones. */
export async function zigpollApiRequestAllAccounts(
	this: Context,
	path: string,
	qs: IDataObject,
	collect: (data: IDataObject) => IDataObject[],
): Promise<IDataObject[]> {
	const accounts = await zigpollApiRequest.call(this, 'GET', '/accounts');
	const accountIds = (Array.isArray(accounts) ? accounts : [])
		.map((account: IDataObject) => String(account._id))
		.slice(0, 10);

	const results: IDataObject[] = [];
	let refused = 0;
	let firstError: { status: number; message: string; data: unknown } | null = null;

	/* All accounts at once: one after another, ten accounts took ten times
	   as long as one. Results are gathered in account order. */
	const replies = await Promise.all(
		accountIds.map((accountId) =>
			rawRequest.call(this, 'GET', path, undefined, { ...qs, accountId }),
		),
	);

	for (const { status, data } of replies) {
		if (status === 429) {
			fail.call(this, status, 'Zigpoll rate limit reached. Try again in a minute.', data);
		}
		if (status === 403) {
			refused += 1;
			continue;
		}
		if (status >= 400) {
			firstError = firstError || {
				status,
				message: errorTextOf(data) || `Zigpoll returned an unexpected error (HTTP ${status}).`,
				data,
			};
			continue;
		}
		collect((data || {}) as IDataObject).forEach((item) => results.push(item));
	}

	if (!results.length) {
		if (accountIds.length && refused === accountIds.length) {
			fail.call(this, 403, PLAN_MESSAGE, {});
		}
		if (firstError) {
			fail.call(this, firstError.status, firstError.message, firstError.data);
		}
	}

	return results;
}

export async function getSurveys(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const polls = await zigpollApiRequest.call(this, 'GET', '/polls');
	return sortSurveys((Array.isArray(polls) ? polls : []).map(shapeSurvey)).map((survey) => ({
		name:
			survey.status && survey.status !== 'live'
				? `${survey.title} (${survey.status})`
				: (survey.title as string),
		value: survey.id as string,
	}));
}

export async function getQuestions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const surveyId = this.getCurrentNodeParameter('surveyId') as string;
	if (!surveyId) return [];
	const slides = await zigpollApiRequest.call(this, 'GET', '/slides', undefined, {
		pollId: surveyId,
	});
	return (Array.isArray(slides) ? slides : []).filter(isQuestion).map((slide: IDataObject) => ({
		name: (slide.title as string) || (slide.handle as string) || `Question ${slide._id}`,
		value: String(slide._id),
	}));
}
