import type { IDataObject } from 'n8n-workflow';

/* Pure functions that turn Zigpoll API responses into the items the nodes
   output. Kept free of n8n runtime calls so they can be tested directly
   (test/shape.test.js). The same shapes are used by the Zigpoll apps for
   Zapier and Make, so a field means the same thing everywhere. */

const NOT_QUESTIONS = ['copy', 'thank-you', 'reward', 'action', 'embed'];
const SCORED_TYPES = ['range', 'satisfaction', 'star-rating'];

export function toIso(value: unknown): string | undefined {
	if (value === undefined || value === null || value === '') return undefined;
	const date = new Date(
		typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : (value as string | number),
	);
	return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/* How far `timeZone` is ahead of UTC at the instant `t`, in milliseconds. */
function zoneOffset(t: number, timeZone: string): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	}).formatToParts(new Date(t));
	const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
	const wall = Date.UTC(
		get('year'),
		get('month') - 1,
		get('day'),
		get('hour'),
		get('minute'),
		get('second'),
	);
	return wall - (t - (t % 1000));
}

/* The API filters on millisecond timestamps; n8n hands dates over as ISO
   strings. Returns undefined for an empty value and NaN for one that is not
   a date, so the caller can report it.

   A date with no zone on it ("2026-01-01T00:00:00", which is what n8n's date
   picker produces) is read in `timeZone`, the workflow's own, when one is
   given. Without that it would be read in whatever zone the n8n server
   runs in, and a date range would be off by the difference. */
export function toMillis(value: unknown, timeZone?: string): number | undefined {
	if (value === undefined || value === null || value === '') return undefined;
	const text = String(value).trim();
	if (/^\d+$/.test(text)) return Number(text);
	if (!timeZone || /(Z|[+-]\d{2}:?\d{2})$/i.test(text)) return Date.parse(text);

	const m = text.match(
		/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/,
	);
	if (!m) return Date.parse(text);

	const asUtc = Date.UTC(
		Number(m[1]),
		Number(m[2]) - 1,
		Number(m[3]),
		Number(m[4] || 0),
		Number(m[5] || 0),
		Number(m[6] || 0),
	);
	try {
		/* Twice, so a time just after a daylight-saving change lands right. */
		const first = asUtc - zoneOffset(asUtc, timeZone);
		return asUtc - zoneOffset(first, timeZone);
	} catch {
		return Date.parse(text);
	}
}

/* Accepts one value, a list, or comma-separated text; returns trimmed,
   de-duplicated values. */
export function toList(value: unknown): string[] {
	const items = Array.isArray(value) ? value : [value];
	const flat = items
		.filter((item) => item !== undefined && item !== null)
		.flatMap((item) => String(item).split(/[,;\n]/))
		.map((item) => item.trim())
		.filter(Boolean);
	return [...new Set(flat)];
}

const percent = (part: number, total: number) =>
	total ? Math.round((part / total) * 1000) / 10 : 0;

const round = (value: unknown, places = 2): number | undefined => {
	if (typeof value !== 'number' || Number.isNaN(value)) return undefined;
	const factor = 10 ** places;
	return Math.round(value * factor) / factor;
};

const toPercent = (value: unknown): number | undefined =>
	typeof value === 'number' ? round(value * 100, 1) : undefined;

export function isQuestion(slide: IDataObject): boolean {
	return !!slide && !!slide._id && NOT_QUESTIONS.indexOf(String(slide.type)) === -1;
}

export function shapeSurvey(poll: IDataObject): IDataObject {
	return {
		id: String(poll._id),
		title: (poll.title as string) || `Survey ${poll._id}`,
		status: poll.status,
		isVisible: poll.isVisible !== false,
		isArchived: !!poll.isArchived,
		accountId: poll.accountId ? String(poll.accountId) : undefined,
		createdAt: toIso(poll.createdAt),
		responseCount: (poll.surveyResponseCount as number) || 0,
		answerCount: (poll.submissionCount as number) || 0,
		participantCount: (poll.participantCount as number) || 0,
		questionCount: Array.isArray(poll.slides) ? poll.slides.length : 0,
	};
}

export function sortSurveys(surveys: IDataObject[]): IDataObject[] {
	return [...surveys].sort((a, b) =>
		String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
	);
}

/* Title match ignores capitalization; an exact title comes first, then the
   most answered. */
export function filterSurveys(
	surveys: IDataObject[],
	title: string,
	status: string,
): IDataObject[] {
	const fold = (value: unknown) => String(value || '').trim().toLowerCase();
	const wanted = fold(title);
	let result = sortSurveys(surveys);
	if (status) result = result.filter((survey) => survey.status === status);
	if (wanted) {
		result = result.filter((survey) => fold(survey.title).indexOf(wanted) !== -1);
		result.sort((a, b) => {
			const exact = Number(fold(b.title) === wanted) - Number(fold(a.title) === wanted);
			return exact || (b.responseCount as number) - (a.responseCount as number);
		});
	}
	return result;
}

export function shapeAnswer(row: IDataObject): IDataObject {
	const sentiment = row.sentiment as IDataObject | undefined;
	const response = row.response;
	return {
		id: String(row._id),
		surveyId: row.pollId ? String(row.pollId) : undefined,
		questionId: row.slideId ? String(row.slideId) : undefined,
		participantId:
			row.participantId !== undefined && row.participantId !== null
				? String(row.participantId)
				: undefined,
		answer:
			typeof response === 'string'
				? response
				: response === undefined || response === null
					? ''
					: JSON.stringify(response),
		answeredAt: toIso(row.createdAt),
		sentiment: sentiment ? sentiment.label : undefined,
		sentimentScore: sentiment ? sentiment.score : undefined,
		orderValue: row.orderValue,
		files: Array.isArray(row.files) ? row.files : undefined,
		metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
	};
}

export function shapeRespondent(match: IDataObject): IDataObject {
	const surveys = (Array.isArray(match.surveys) ? (match.surveys as IDataObject[]) : []).map(
		(survey) => ({
			surveyId: survey.surveyId,
			title: survey.title || '',
			firstAnswerAt: toIso(survey.firstAnswerAt),
			lastAnswerAt: toIso(survey.lastAnswerAt),
			orderNumber: survey.orderNumber,
			discountCode: survey.discountCode,
			answers: Array.isArray(survey.answers) ? survey.answers : [],
		}),
	);

	return {
		id: String(match.participantId),
		accountId: match.accountId,
		name: match.name,
		email: match.email,
		customerId: match.customerId !== undefined ? String(match.customerId) : undefined,
		country: match.country,
		orderNumber: match.orderNumber !== undefined ? String(match.orderNumber) : undefined,
		orderTotal: match.orderTotal,
		currency: match.currency,
		lifetimeOrders: match.lifetimeOrders,
		lifetimeSpent: match.lifetimeSpent,
		firstSeenAt: toIso(match.firstSeenAt),
		surveyCount: surveys.length,
		surveys,
		/* Everything this person answered, as text an AI step or a message
		   template can use directly. */
		answersSummary: surveys
			.map(
				(survey) =>
					`${survey.title || survey.surveyId}\n${(survey.answers as IDataObject[])
						.map((a) => `${a.question}: ${a.answer}`)
						.join('\n')}`,
			)
			.join('\n\n'),
	};
}

export function shapeResponseCounts(
	data: IDataObject,
	surveyId: string,
	groupBy: string,
): IDataObject {
	const periods = Array.isArray(data.periods) ? (data.periods as IDataObject[]) : [];
	return {
		surveyId: data.pollId || surveyId,
		groupBy: data.groupBy || groupBy,
		timezone: data.timezone || 'UTC',
		total: data.total || 0,
		firstPeriod: data.firstPeriod || '',
		lastPeriod: data.lastPeriod || '',
		periodCount: periods.length,
		periods,
		summary: periods.map((p) => `${p.period}: ${p.count}`).join('\n'),
	};
}

/* The same position-based buckets the Zigpoll dashboard uses, so the score
   here matches the one on the dashboard: an answer's place on its scale
   decides its bucket (on a 0-10 scale, 0-6 are detractors, 7-8 passives,
   9-10 promoters). */
export function computeNps(answers: unknown) {
	const list = Array.isArray(answers) ? (answers as IDataObject[]) : [];
	const len = list.length;
	if (!len) return null;

	const breakpoints =
		len <= 5 ? { detractor: 0.5, promoter: 0.8 } : { detractor: 0.7, promoter: 0.9 };
	let total = 0;
	let promoters = 0;
	let passives = 0;
	let detractors = 0;

	list.forEach((answer, idx) => {
		const votes = (answer && (answer.votes as number)) || 0;
		total += votes;
		const position = (idx + 1) / len;
		if (position < breakpoints.detractor) detractors += votes;
		else if (position < breakpoints.promoter) passives += votes;
		else promoters += votes;
	});

	if (!total) return null;
	return {
		score: Math.round((promoters / total - detractors / total) * 100),
		promoters,
		passives,
		detractors,
		total,
	};
}

export function shapeNpsScores(
	slides: unknown,
	surveyId: string,
	questionId: string,
): IDataObject[] {
	return (Array.isArray(slides) ? (slides as IDataObject[]) : [])
		.filter((slide) => slide && SCORED_TYPES.indexOf(String(slide.type)) !== -1)
		.filter((slide) => !questionId || String(slide._id) === String(questionId))
		.map((slide) => {
			const nps = computeNps(slide.answers) || {
				score: null,
				promoters: 0,
				passives: 0,
				detractors: 0,
				total: 0,
			};
			const title = (slide.title as string) || (slide.handle as string) || '';
			return {
				surveyId,
				questionId: String(slide._id),
				question: title,
				hasScore: nps.score !== null,
				npsScore: nps.score === null ? undefined : nps.score,
				responseCount: nps.total,
				promoters: nps.promoters,
				passives: nps.passives,
				detractors: nps.detractors,
				promoterPercent: percent(nps.promoters, nps.total),
				passivePercent: percent(nps.passives, nps.total),
				detractorPercent: percent(nps.detractors, nps.total),
				summary:
					nps.score === null
						? `${title || 'This question'}: no answers in this period.`
						: `${title || 'NPS'}: ${nps.score} from ${nps.total} answers (${percent(nps.promoters, nps.total)}% promoters, ${percent(nps.passives, nps.total)}% passives, ${percent(nps.detractors, nps.total)}% detractors).`,
			};
		})
		.sort((a, b) => b.responseCount - a.responseCount);
}

export function shapeAttribution(data: IDataObject, questionId: string): IDataObject {
	const currency = (data.currency as string) || '';
	const totals = (data.totals as IDataObject) || {};
	const money = (value: unknown) => {
		const amount = round((value as number) || 0);
		return currency ? `${amount} ${currency}` : String(amount);
	};

	const channels = (Array.isArray(data.byAnswer) ? (data.byAnswer as IDataObject[]) : []).map(
		(row) => {
			const previous = row.previous as IDataObject | undefined;
			const change = row.change as IDataObject | undefined;
			return {
				channel: row.title || row.handle,
				responses: (row.count as number) || 0,
				sharePercent: toPercent(row.share) || 0,
				revenue: round((row.revenue as number) || 0),
				orders: (row.orders as number) || 0,
				averageOrderValue: round(row.aov),
				previousResponses: previous ? (previous.count as number) || 0 : 0,
				responsesChangePercent: change ? toPercent(change.count) : undefined,
				revenueChangePercent: change ? toPercent(change.revenue) : undefined,
			};
		},
	);

	const top = channels[0];
	const window = (data.window as IDataObject) || {};
	const previousTotals = data.previousTotals as IDataObject | undefined;

	return {
		questionId: String(data.slideId || questionId),
		question: data.question || '',
		startDate: toIso(window.startDate),
		endDate: toIso(window.endDate),
		currency,
		totalResponses: totals.count || 0,
		totalRevenue: round((totals.revenue as number) || 0),
		totalOrders: totals.orders || 0,
		averageOrderValue: round(totals.aov),
		previousTotalResponses: previousTotals ? previousTotals.count || 0 : 0,
		responseRatePercent: toPercent(data.responseRate),
		topChannel: top ? top.channel : '',
		topChannelSharePercent: top ? top.sharePercent : undefined,
		channelCount: channels.length,
		channels,
		summary: channels
			.map(
				(c) =>
					`${c.channel}: ${c.responses} responses (${c.sharePercent}%), ${money(c.revenue)} revenue${
						c.responsesChangePercent !== undefined
							? `, ${c.responsesChangePercent >= 0 ? '+' : ''}${c.responsesChangePercent}% vs previous period`
							: ''
					}`,
			)
			.join('\n'),
	};
}

/* One result per question, shaped by question type: counts and shares for
   choice questions, average rank for ranking questions, a count per
   row-and-column pair for a matrix, and no breakdown for written answers. */
export function shapeSurveyResults(
	slides: unknown,
	surveyId: string,
	questionId: string,
): IDataObject[] {
	return (Array.isArray(slides) ? (slides as IDataObject[]) : [])
		.filter(isQuestion)
		.filter((slide) => !questionId || String(slide._id) === String(questionId))
		.map((slide) => {
			type Row = { answer: string; count: number; percent?: number; averageRank?: number };
			let answers: Row[] = [];
			let kind = 'choice';

			if (slide.type === 'matrix' && Array.isArray(slide.rows)) {
				kind = 'matrix';
				(slide.rows as IDataObject[]).forEach((row) => {
					((row.answers as IDataObject[]) || []).forEach((column) => {
						answers.push({
							answer: `${row.title || row.handle}: ${column.title || column.handle}`,
							count: (column.votes as number) || 0,
						});
					});
				});
			} else if (slide.type === 'rank') {
				kind = 'ranking';
				answers = ((slide.answers as IDataObject[]) || []).map((answer) => {
					const rankings =
						answer.rankings && typeof answer.rankings === 'object'
							? (answer.rankings as IDataObject)
							: {};
					let count = 0;
					let weighted = 0;
					Object.keys(rankings).forEach((position) => {
						const times = Number(rankings[position]) || 0;
						const place = Number(position);
						if (!times || Number.isNaN(place)) return;
						count += times;
						weighted += place * times;
					});
					return {
						answer: String(answer.title || answer.handle),
						count,
						averageRank: count ? Math.round((weighted / count) * 100) / 100 : undefined,
					};
				});
			} else {
				answers = (Array.isArray(slide.answers) ? (slide.answers as IDataObject[]) : []).map(
					(answer) => ({
						answer: String(answer.title || answer.handle),
						count: (answer.votes as number) || 0,
					}),
				);
			}

			const hasBreakdown = answers.length > 0;
			if (!hasBreakdown) kind = 'written';

			const total = answers.reduce((sum, a) => sum + a.count, 0);
			answers.forEach((a) => {
				a.percent = percent(a.count, total);
			});

			if (kind === 'ranking') {
				answers.sort(
					(a, b) =>
						Number(a.averageRank === undefined) - Number(b.averageRank === undefined) ||
						(a.averageRank || 0) - (b.averageRank || 0),
				);
			} else if (kind !== 'matrix') {
				answers.sort((a, b) => b.count - a.count);
			}

			const top =
				kind === 'matrix' ? [...answers].sort((a, b) => b.count - a.count)[0] : answers[0];
			const title = (slide.title as string) || (slide.handle as string) || 'Question';

			let summary: string;
			if (!hasBreakdown) {
				summary = `${title}: written answers. Use the Answer resource to read them.`;
			} else if (!total) {
				summary = `${title}: no answers in this period.`;
			} else if (kind === 'ranking') {
				summary = `${title}\n${answers
					.map(
						(a, i) =>
							`${i + 1}. ${a.answer}${a.averageRank !== undefined ? ` (average rank ${a.averageRank})` : ''}`,
					)
					.join('\n')}`;
			} else {
				summary = `${title}\n${answers.map((a) => `${a.answer}: ${a.count} (${a.percent}%)`).join('\n')}`;
			}

			return {
				surveyId,
				questionId: String(slide._id),
				question: title,
				questionType: slide.type,
				resultType: kind,
				hasBreakdown,
				answerTotal: total,
				topAnswer: top && total ? top.answer : '',
				topAnswerCount: top && total ? top.count : 0,
				topAnswerPercent: top && total ? top.percent : 0,
				answers,
				summary,
			} as IDataObject;
		});
}

export function shapePattern(pattern: IDataObject): IDataObject {
	return {
		id: String(pattern._id),
		surveyId: pattern.pollId ? String(pattern.pollId) : undefined,
		questionId: pattern.slideId ? String(pattern.slideId) : undefined,
		accountId: pattern.accountId ? String(pattern.accountId) : undefined,
		headline: pattern.headline,
		meaning: pattern.meaning,
		why: pattern.why,
		recommendedAction: pattern.action,
		kind: pattern.kind,
		respondentCount: pattern.n,
		firstSeenAt: toIso(pattern.firstSeenAt),
		lastSeenAt: toIso(pattern.lastSeenAt),
		summary: [
			pattern.headline,
			pattern.meaning,
			pattern.action ? `What to do: ${pattern.action}` : null,
		]
			.filter(Boolean)
			.join('\n\n'),
	};
}

export function shapeCapturedEmail(row: IDataObject): IDataObject {
	return {
		id: String(row._id),
		email: row.email,
		surveyId: row.pollId ? String(row.pollId) : undefined,
		questionId: row.slideId ? String(row.slideId) : undefined,
		accountId: row.accountId ? String(row.accountId) : undefined,
		participantId:
			row.participantId !== undefined && row.participantId !== null
				? String(row.participantId)
				: undefined,
		capturedAt: toIso(row.createdAt),
	};
}

/* Drops items older than `hours` at `now`, going by `dateKey`. Used by the
   polling trigger so that switching a workflow back on after a long pause
   does not send everything that arrived in between. An item with no
   readable date is kept. Zero or less means no limit. */
export function withinHours(
	items: IDataObject[],
	dateKey: string,
	hours: number,
	now: number,
): IDataObject[] {
	if (!hours || hours <= 0) return items;
	const cutoff = now - hours * 60 * 60 * 1000;
	return items.filter((item) => {
		const at = Date.parse(String(item[dateKey] || ''));
		return Number.isNaN(at) || at >= cutoff;
	});
}

/* For a polling trigger: which of `items` (newest first) have not been seen,
   and the ids to remember next time. The first poll remembers everything
   and emits nothing, so turning a workflow on does not replay history. */
export function newSince(
	items: IDataObject[],
	seen: string[] | undefined,
	keep = 2000,
): { fresh: IDataObject[]; seen: string[] } {
	const ids = items.map((item) => String(item.id));
	if (!Array.isArray(seen)) return { fresh: [], seen: ids };
	const known = new Set(seen);
	const fresh = items.filter((item) => !known.has(String(item.id)));
	/* Never remember fewer ids than one check returns: an item that is still
	   being returned but had been dropped from memory would be sent again on
	   every check. */
	const merged = [...new Set([...ids, ...seen])].slice(0, Math.max(keep, ids.length));
	return { fresh, seen: merged };
}
