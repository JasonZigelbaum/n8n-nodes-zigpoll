const test = require('node:test');
const assert = require('node:assert');
const shape = require('../dist/nodes/Zigpoll/shape.js');

test('toList accepts text, lists and mixes, de-duplicated', () => {
  assert.deepStrictEqual(shape.toList('a@x.com, b@x.com;a@x.com\n c@x.com'), ['a@x.com', 'b@x.com', 'c@x.com']);
  assert.deepStrictEqual(shape.toList(['a@x.com', ' b@x.com , ']), ['a@x.com', 'b@x.com']);
  assert.deepStrictEqual(shape.toList(undefined), []);
});

test('toMillis and toIso', () => {
  assert.strictEqual(shape.toMillis('2026-01-01T00:00:00Z'), 1767225600000);
  assert.strictEqual(shape.toMillis('1767225600000'), 1767225600000);
  assert.strictEqual(shape.toMillis(''), undefined);
  assert.ok(Number.isNaN(shape.toMillis('last tuesday-ish')));
  assert.strictEqual(shape.toIso(1767285000000), '2026-01-01T16:30:00.000Z');
  assert.strictEqual(shape.toIso('nope'), undefined);
});

const polls = [
  { _id: 'p1', title: 'NPS Survey', status: 'live', createdAt: '2026-01-01T00:00:00.000Z', surveyResponseCount: 10, slides: ['a', 'b'] },
  { _id: 'p2', title: 'Post-Purchase NPS', status: 'draft', isVisible: false, createdAt: '2026-02-01T00:00:00.000Z', surveyResponseCount: 90 },
  { _id: 'p3', title: 'Exit Intent', status: 'live', createdAt: '2026-03-01T00:00:00.000Z' },
].map(shape.shapeSurvey);

test('surveys: newest first, exact title first, status filter', () => {
  assert.deepStrictEqual(shape.sortSurveys(polls).map((s) => s.id), ['p3', 'p2', 'p1']);
  assert.deepStrictEqual(shape.filterSurveys(polls, 'nps', '').map((s) => s.title), ['Post-Purchase NPS', 'NPS Survey']);
  assert.strictEqual(shape.filterSurveys(polls, 'NPS survey', '')[0].title, 'NPS Survey');
  assert.strictEqual(shape.filterSurveys(polls, '', 'live').length, 2);
  assert.deepStrictEqual(shape.filterSurveys(polls, 'nothing like this', ''), []);
  assert.strictEqual(polls[0].questionCount, 2);
  assert.strictEqual(polls[1].isVisible, false);
});

test('answers are flattened with sentiment and metadata', () => {
  const a = shape.shapeAnswer({ _id: 'r1', pollId: 'p1', slideId: 's1', participantId: 7, response: 'Too expensive', createdAt: '2026-01-01T16:30:00.000Z', sentiment: { label: 'negative', score: -0.6 }, metadata: { utm_source: 'tiktok' } });
  assert.deepStrictEqual(a, { id: 'r1', surveyId: 'p1', questionId: 's1', participantId: '7', answer: 'Too expensive', answeredAt: '2026-01-01T16:30:00.000Z', sentiment: 'negative', sentimentScore: -0.6, orderValue: undefined, files: undefined, metadata: { utm_source: 'tiktok' } });
});

test('respondent carries each survey and a text summary', () => {
  const r = shape.shapeRespondent({ participantId: 'p1', accountId: 'acc1', email: 'jane@example.com', surveys: [{ surveyId: 's', title: 'NPS Survey', answers: [{ question: 'How likely?', answer: '9' }] }] });
  assert.strictEqual(r.id, 'p1');
  assert.strictEqual(r.surveyCount, 1);
  assert.strictEqual(r.answersSummary, 'NPS Survey\nHow likely?: 9');
});

test('NPS matches the dashboard buckets on a 0-10 scale', () => {
  const scale = (votes) => votes.map((v, i) => ({ title: String(i), votes: v }));
  const slides = [
    { _id: 's1', title: 'How likely are you to recommend us?', type: 'range', answers: scale([4, 4, 4, 4, 4, 4, 4, 26, 26, 60, 60]) },
    { _id: 's2', title: 'Why?', type: 'long-answer', answers: [] },
  ];
  const [nps] = shape.shapeNpsScores(slides, 'p1', '');
  assert.strictEqual(shape.shapeNpsScores(slides, 'p1', '').length, 1);
  assert.deepStrictEqual([nps.npsScore, nps.responseCount, nps.promoters, nps.passives, nps.detractors, nps.promoterPercent, nps.detractorPercent], [46, 200, 120, 52, 28, 60, 14]);
  const [empty] = shape.shapeNpsScores([{ _id: 's1', title: 'NPS', type: 'range', answers: scale(new Array(11).fill(0)) }], 'p1', 's1');
  assert.strictEqual(empty.hasScore, false);
  assert.strictEqual(empty.npsScore, undefined);
  assert.deepStrictEqual(shape.shapeNpsScores([{ _id: 's2', type: 'long-answer' }], 'p1', ''), []);
});

test('attribution report: percent shares, change, and a text summary', () => {
  const report = shape.shapeAttribution({
    slideId: 's1', question: 'How did you hear about us?', currency: 'USD', responseRate: 0.412,
    window: { startDate: '2025-10-03T16:30:00.000Z', endDate: '2026-01-01T16:30:00.000Z' },
    totals: { count: 400, revenue: 31200.456, orders: 390, aov: 80.001 }, previousTotals: { count: 360 },
    byAnswer: [
      { title: 'TikTok', count: 220, revenue: 17700, orders: 214, aov: 82.71, share: 0.55, previous: { count: 200 }, change: { count: 0.1, revenue: null } },
      { title: 'Instagram', count: 180, revenue: 13500.456, orders: 176, aov: 76.7, share: 0.45, previous: { count: 0 }, change: { count: null, revenue: null } },
    ],
  }, 's1');
  assert.strictEqual(report.totalRevenue, 31200.46);
  assert.strictEqual(report.responseRatePercent, 41.2);
  assert.strictEqual(report.topChannel, 'TikTok');
  assert.strictEqual(report.channels[0].responsesChangePercent, 10);
  assert.strictEqual(report.channels[1].responsesChangePercent, undefined);
  assert.strictEqual(report.summary, 'TikTok: 220 responses (55%), 17700 USD revenue, +10% vs previous period\nInstagram: 180 responses (45%), 13500.46 USD revenue');
});

test('survey results are shaped by question type, in survey order', () => {
  const results = shape.shapeSurveyResults([
    { _id: 's1', title: 'How did you hear about us?', type: 'question', answers: [{ title: 'Instagram', votes: 180 }, { title: 'TikTok', votes: 220 }] },
    { _id: 's2', title: 'Why?', type: 'long-answer', answers: [] },
    { _id: 's3', title: 'Rank these', type: 'rank', answers: [{ title: 'Price', rankings: { 1: 2, 2: 8 } }, { title: 'Quality', rankings: { 1: 8, 2: 2 } }] },
    { _id: 's4', title: 'Rate each', type: 'matrix', rows: [{ title: 'Shipping', answers: [{ title: 'Good', votes: 5 }, { title: 'Bad', votes: 15 }] }] },
    { _id: 's5', title: 'Thanks', type: 'thank-you' },
  ], 'p1', '');
  assert.deepStrictEqual(results.map((r) => r.questionId), ['s1', 's2', 's3', 's4']);
  assert.strictEqual(results[0].summary, 'How did you hear about us?\nTikTok: 220 (55%)\nInstagram: 180 (45%)');
  assert.deepStrictEqual([results[1].resultType, results[1].hasBreakdown, results[1].topAnswer], ['written', false, '']);
  assert.deepStrictEqual(results[2].answers.map((a) => [a.answer, a.averageRank]), [['Quality', 1.2], ['Price', 1.8]]);
  assert.deepStrictEqual([results[3].topAnswer, results[3].topAnswerPercent], ['Shipping: Bad', 75]);
  assert.strictEqual(shape.shapeSurveyResults([{ _id: 's1', title: 'Q', type: 'question', answers: [{ title: 'A', votes: 0 }] }], 'p1', 's1')[0].summary, 'Q: no answers in this period.');
});

test('response counts, patterns and captured emails', () => {
  const counts = shape.shapeResponseCounts({ pollId: 'p1', groupBy: 'week', total: 57, firstPeriod: '2026-W01', lastPeriod: '2026-W02', periods: [{ period: '2026-W01', count: 31 }, { period: '2026-W02', count: 26 }] }, 'p1', 'week');
  assert.strictEqual(counts.summary, '2026-W01: 31\n2026-W02: 26');
  assert.strictEqual(counts.periodCount, 2);
  const pattern = shape.shapePattern({ _id: 'pat1', pollId: 'p1', headline: 'H', meaning: 'M', action: 'Do it', n: 80 });
  assert.strictEqual(pattern.summary, 'H\n\nM\n\nWhat to do: Do it');
  assert.strictEqual(pattern.recommendedAction, 'Do it');
  assert.deepStrictEqual(shape.shapeCapturedEmail({ _id: 'e1', email: 'jane@example.com', pollId: 'p1', createdAt: '2026-01-01T16:30:00.000Z' }).capturedAt, '2026-01-01T16:30:00.000Z');
});

test('polling: the first check remembers and emits nothing; later checks emit only what is new', () => {
  const first = shape.newSince([{ id: 'b' }, { id: 'a' }], undefined);
  assert.deepStrictEqual(first, { fresh: [], seen: ['b', 'a'] });
  const second = shape.newSince([{ id: 'c' }, { id: 'b' }, { id: 'a' }], first.seen);
  assert.deepStrictEqual(second.fresh, [{ id: 'c' }]);
  assert.deepStrictEqual(second.seen, ['c', 'b', 'a']);
  assert.deepStrictEqual(shape.newSince([{ id: 'c' }], second.seen).fresh, []);
  assert.deepStrictEqual(shape.newSince([], []).fresh, []);
});

test('a date with no zone is read in the workflow time zone, across daylight saving', () => {
  /* New York is UTC-5 in winter and UTC-4 in summer. */
  assert.strictEqual(shape.toMillis('2026-01-01T00:00:00', 'America/New_York'), Date.parse('2026-01-01T05:00:00Z'));
  assert.strictEqual(shape.toMillis('2026-07-01T00:00:00', 'America/New_York'), Date.parse('2026-07-01T04:00:00Z'));
  assert.strictEqual(shape.toMillis('2026-03-08T03:30:00', 'America/New_York'), Date.parse('2026-03-08T07:30:00Z'));
  assert.strictEqual(shape.toMillis('2026-01-01', 'Asia/Tokyo'), Date.parse('2025-12-31T15:00:00Z'));
  /* A zone already on the value wins; so does a plain timestamp. */
  assert.strictEqual(shape.toMillis('2026-01-01T00:00:00Z', 'America/New_York'), 1767225600000);
  assert.strictEqual(shape.toMillis('2026-01-01T00:00:00+02:00', 'America/New_York'), Date.parse('2025-12-31T22:00:00Z'));
  assert.strictEqual(shape.toMillis('1767225600000', 'America/New_York'), 1767225600000);
  assert.ok(Number.isNaN(shape.toMillis('nope', 'America/New_York')));
  assert.strictEqual(shape.toMillis('2026-01-01T00:00:00', 'Not/AZone'), Date.parse('2026-01-01T00:00:00'));
});

test('withinHours keeps recent items and those with no date', () => {
  const now = Date.parse('2026-01-02T00:00:00Z');
  const items = [{ id: 'new', at: '2026-01-01T23:00:00Z' }, { id: 'old', at: '2025-12-30T00:00:00Z' }, { id: 'undated' }];
  assert.deepStrictEqual(shape.withinHours(items, 'at', 6, now).map((i) => i.id), ['new', 'undated']);
  assert.strictEqual(shape.withinHours(items, 'at', 0, now).length, 3);
});

test('polling: items still being returned are never forgotten, however many there are', () => {
	const { newSince } = require('../dist/nodes/Zigpoll/shape.js');
	const items = Array.from({ length: 2500 }, (_, i) => ({ id: `e${i}` }));
	const first = newSince(items, undefined);
	assert.equal(first.fresh.length, 0);
	const second = newSince(items, first.seen);
	assert.equal(second.fresh.length, 0);
	const third = newSince([{ id: 'new' }, ...items], second.seen);
	assert.deepEqual(third.fresh.map((i) => i.id), ['new']);
	assert.equal(newSince([{ id: 'new' }, ...items], third.seen).fresh.length, 0);
});
