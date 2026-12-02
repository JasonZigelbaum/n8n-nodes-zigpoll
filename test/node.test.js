const test = require('node:test');
const assert = require('node:assert');
const { Zigpoll } = require('../dist/nodes/Zigpoll/Zigpoll.node.js');
const { ZigpollPollingTrigger } = require('../dist/nodes/Zigpoll/ZigpollPollingTrigger.node.js');
const { ZigpollTrigger } = require('../dist/nodes/Zigpoll/ZigpollTrigger.node.js');

/* A stand-in for the n8n runtime: answers parameter lookups from a plain
   object and HTTP calls from a list of canned replies, recording each call. */
function context(params, replies, { mode = 'trigger', staticData = {}, continueOnFail = false } = {}) {
  const calls = [];
  const queue = [...replies];
  const get = (name, fallback) => (name.split('.').reduce((o, k) => (o == null ? undefined : o[k]), params) ?? fallback);
  return {
    calls,
    staticData,
    getInputData: () => [{ json: {} }],
    getNodeParameter: (name, indexOrFallback, fallback) => get(name, typeof indexOrFallback === 'number' ? fallback : indexOrFallback),
    getCurrentNodeParameter: (name) => get(name),
    getNode: () => ({ name: 'Zigpoll', type: 'zigpoll', typeVersion: 1, position: [0, 0], parameters: {} }),
    getMode: () => mode,
    getTimezone: () => 'America/New_York',
    getWorkflowStaticData: () => staticData,
    getNodeWebhookUrl: () => 'https://n8n.example.com/webhook/x',
    continueOnFail: () => continueOnFail,
    helpers: {
      returnJsonArray: (items) => items.map((json) => ({ json })),
      httpRequestWithAuthentication: async function (credential, options) {
        calls.push({ credential, ...options });
        const reply = queue.shift();
        if (!reply) throw new Error(`Unexpected request: ${options.method} ${options.url}`);
        return { statusCode: reply.status ?? 200, body: reply.body };
      },
    },
  };
}

const run = async (params, replies, opts) => {
  const ctx = context(params, replies, opts);
  const out = await new Zigpoll().execute.call(ctx);
  return { items: out[0].map((i) => i.json), calls: ctx.calls };
};

test('every node declares what n8n needs to load it', () => {
  for (const Node of [Zigpoll, ZigpollTrigger, ZigpollPollingTrigger]) {
    const d = new Node().description;
    assert.ok(d.displayName && d.name && d.description && d.properties.length);
    assert.deepStrictEqual(d.credentials.map((c) => c.name), ['zigpollApi']);
  }
  const d = new Zigpoll().description;
  assert.strictEqual(d.usableAsTool, true);
  const resources = d.properties.find((p) => p.name === 'resource').options.map((o) => o.value);
  /* Each resource has an Operation field, and every operation has an action label. */
  resources.forEach((resource) => {
    const op = d.properties.find((p) => p.name === 'operation' && p.displayOptions.show.resource.includes(resource));
    assert.ok(op, `no operation for ${resource}`);
    op.options.forEach((o) => assert.ok(o.action && o.description, `${resource}.${o.value}`));
  });
});

test('answers: date filters go out as milliseconds and rows come back flattened', async () => {
  const { items, calls } = await run(
    { resource: 'answer', operation: 'getAll', surveyId: 'p1', limit: 25, startDate: '2026-01-01T00:00:00Z', order: 'oldest' },
    [{ body: { data: [{ _id: 'r1', pollId: 'p1', response: 'Too expensive', createdAt: '2026-01-01T16:30:00.000Z' }] } }],
  );
  assert.strictEqual(calls[0].url, 'https://v1.zigpoll.com/responses');
  assert.deepStrictEqual(calls[0].qs, { pollId: 'p1', limit: 25, createdAfter: 1767225600000, order: 'oldest' });
  /* A date with no zone is read in the workflow's zone (New York here, UTC-5). */
  const local = await run({ resource: 'answer', operation: 'getAll', surveyId: 'p1', limit: 5, startDate: '2026-01-01T00:00:00' }, [{ body: { data: [] } }]);
  assert.strictEqual(local.calls[0].qs.createdAfter, 1767225600000 + 5 * 3600 * 1000);
  assert.strictEqual(calls[0].credential, 'zigpollApi');
  assert.strictEqual(items[0].answer, 'Too expensive');
});

test('a send the API refuses with a 200 fails the node', async () => {
  await assert.rejects(
    run({ resource: 'invitation', operation: 'sendEmail', surveyId: 'p1', recipients: 'a@example.com' }, [{ body: { error: 'Your survey must be visible before sending.' } }]),
    /must be visible/,
  );
  const ok = await run({ resource: 'invitation', operation: 'sendEmail', surveyId: 'p1', recipients: 'a@example.com, b@example.com' }, [{ body: { success: true, sent: 2, skipped: [] } }]);
  assert.deepStrictEqual(ok.calls[0].body, { pollId: 'p1', recipients: ['a@example.com', 'b@example.com'] });
  assert.deepStrictEqual(ok.items[0], { success: true, surveyId: 'p1', sentCount: 2, skippedCount: 0, skippedRecipients: [] });
  const sms = await run({ resource: 'invitation', operation: 'sendSms', surveyId: 'p1', recipients: '+14155551234', message: 'Quick question' }, [{ body: { success: true } }]);
  assert.deepStrictEqual(sms.calls[0].body, { pollId: 'p1', recipients: ['+14155551234'], message: 'Quick question' });
});

test('plan, key and not-found errors read clearly', async () => {
  await assert.rejects(run({ resource: 'survey', operation: 'getAll' }, [{ status: 403, body: { error: 'Please upgrade to the Premium plan or higher to use the API.' } }]), /Premium plan or higher/);
  await assert.rejects(run({ resource: 'survey', operation: 'getAll' }, [{ status: 401, body: 'Unauthorized' }]), /did not accept the API key/);
  /* What the API really sends for a key it does not recognise. */
  await assert.rejects(run({ resource: 'survey', operation: 'getAll' }, [{ status: 422, body: 'Unprocessable Entity' }]), /Check that the API key/);
  await assert.rejects(run({ resource: 'invitation', operation: 'sendSms', surveyId: 'p1', recipients: 'abc' }, [{ status: 422, body: { error: 'recipients must not be empty or contain valid phone numbers.' } }]), /valid phone numbers/);
  await assert.rejects(run({ resource: 'attributionReport', operation: 'get', surveyId: 'p1', questionId: 'nope' }, [{ status: 404, body: 'Not Found' }]), /could not find that question/);
  await assert.rejects(run({ resource: 'survey', operation: 'setVisibility', surveyId: 'p1', state: 'live' }, [{ status: 403, body: { error: 'Your role does not permit this action. Ask the account owner for admin access.' } }]), /role does not permit/);
});

test('publish reads the survey back and fails when the API kept it hidden', async () => {
  const live = await run({ resource: 'survey', operation: 'setVisibility', surveyId: 'p1', state: 'live' }, [{ body: {} }, { body: { _id: 'p1', title: 'BFCM', status: 'live', isVisible: true, slides: ['s'] } }]);
  assert.deepStrictEqual(live.calls[0].body, { pollId: 'p1', isVisible: true });
  assert.strictEqual(live.items[0].status, 'live');
  await assert.rejects(run({ resource: 'survey', operation: 'setVisibility', surveyId: 'p1', state: 'live' }, [{ body: {} }, { body: { _id: 'p1', status: 'draft', isVisible: false, slides: [] } }]), /Add at least one question/);
  const paused = await run({ resource: 'survey', operation: 'setVisibility', surveyId: 'p1', state: 'paused' }, [{ body: {} }, { body: { _id: 'p1', status: 'draft', isVisible: false } }]);
  assert.deepStrictEqual(paused.calls[0].body, { pollId: 'p1', isVisible: false });
});

test('survey link: metadata pairs and expiry', async () => {
  const { items, calls } = await run(
    { resource: 'surveyLink', operation: 'create', surveyId: 'p1', metadata: { item: [{ key: 'email', value: 'jane@example.com' }, { key: '', value: 'ignored' }] }, expiresAt: '2026-02-01T00:00:00Z' },
    [{ body: { url: 'https://survey.zigpoll.com/a/abc', activityId: 'act-1' } }],
  );
  assert.deepStrictEqual(calls[0].body, { pollId: 'p1', metadata: { email: 'jane@example.com' }, expiresAt: '2026-02-01T00:00:00.000Z' });
  assert.deepStrictEqual(items[0], { id: 'act-1', url: 'https://survey.zigpoll.com/a/abc', surveyId: 'p1', expiresAt: '2026-02-01T00:00:00.000Z' });
});

test('respondent search across accounts skips those without API access', async () => {
  const match = { participantId: 'x', accountId: 'acc1', email: 'jane@example.com', surveys: [] };
  const { items, calls } = await run(
    { resource: 'respondent', operation: 'find', searchBy: 'email', searchValue: ' jane@example.com ' },
    [{ body: [{ _id: 'free' }, { _id: 'acc1' }] }, { status: 403, body: { error: 'Please upgrade to the Premium plan or higher to use the API.' } }, { body: { matches: [match] } }],
  );
  assert.deepStrictEqual(calls[2].qs, { email: 'jane@example.com', accountId: 'acc1' });
  assert.strictEqual(items.length, 1);
  await assert.rejects(run({ resource: 'respondent', operation: 'find', searchBy: 'email', searchValue: 'j@example.com' }, [{ body: [{ _id: 'free' }] }, { status: 403, body: {} }]), /Premium plan or higher/);
});

test('NPS, results, counts and patterns call the right endpoints', async () => {
  const slides = [{ _id: 's1', title: 'NPS', type: 'range', answers: new Array(11).fill(0).map((_, i) => ({ title: String(i), votes: i >= 9 ? 10 : 0 })) }];
  const nps = await run({ resource: 'npsScore', operation: 'get', surveyId: 'p1' }, [{ body: slides }]);
  assert.strictEqual(nps.calls[0].url, 'https://v1.zigpoll.com/slides');
  assert.strictEqual(nps.items[0].npsScore, 100);
  const results = await run({ resource: 'surveyResult', operation: 'getAll', surveyId: 'p1' }, [{ body: slides }]);
  assert.strictEqual(results.items[0].answerTotal, 20);
  const counts = await run({ resource: 'responseCount', operation: 'get', surveyId: 'p1', groupBy: 'week' }, [{ body: { total: 3, periods: [{ period: '2026-W01', count: 3 }] } }]);
  assert.deepStrictEqual(counts.calls[0].qs, { pollId: 'p1', groupBy: 'week' });
  const patterns = await run({ resource: 'pattern', operation: 'getAll', surveyId: 'p1', limit: 1 }, [{ body: { data: [{ _id: 'a', headline: 'Old', firstSeenAt: '2026-01-01T00:00:00.000Z' }, { _id: 'b', headline: 'New', firstSeenAt: '2026-02-01T00:00:00.000Z' }] } }]);
  assert.deepStrictEqual(patterns.calls[0].qs, { limit: 1, sort: 'newest', pollId: 'p1' });
  assert.deepStrictEqual(patterns.items.map((p) => p.headline), ['New']);
});

test('continue on fail turns an error into an item', async () => {
  const { items } = await run({ resource: 'survey', operation: 'getAll' }, [{ status: 500, body: 'Internal Server Error' }], { continueOnFail: true });
  assert.match(items[0].error, /HTTP 500/);
});

test('polling trigger: seeds on the first check, then emits only new items; a manual run shows the newest', async () => {
  const staticData = {};
  const page = (ids) => ({ body: { data: ids.map((id, i) => ({ _id: id, email: `${id}@example.com`, pollId: 'p1', createdAt: `2026-01-0${9 - i}T00:00:00.000Z` })) } });
  const node = new ZigpollPollingTrigger();
  const params = { event: 'newCapturedEmail', surveyId: 'p1' };

  assert.strictEqual(await node.poll.call(context(params, [page(['e2', 'e1'])], { staticData })), null);
  const second = await node.poll.call(context(params, [page(['e3', 'e2', 'e1'])], { staticData }));
  assert.deepStrictEqual(second[0].map((i) => i.json.id), ['e3']);
  assert.strictEqual(await node.poll.call(context(params, [page(['e3', 'e2', 'e1'])], { staticData })), null);

  const manual = await node.poll.call(context(params, [page(['e3', 'e2'])], { mode: 'manual', staticData: {} }));
  assert.deepStrictEqual(manual[0].map((i) => i.json.id), ['e3']);

  const surveys = await node.poll.call(context({ event: 'newSurvey' }, [{ body: [{ _id: 'p1', title: 'A', createdAt: '2026-01-01T00:00:00.000Z' }] }], { mode: 'manual', staticData: {} }));
  assert.strictEqual(surveys[0][0].json.title, 'A');
});

test('response trigger subscribes with the completed-only choice and passes responses through', async () => {
  const node = new ZigpollTrigger();
  const ctx = context({ surveyId: 'p1', completedOnly: true }, [{ body: { data: { externalHookId: 'https://n8n.example.com/webhook/x' } } }]);
  /* The trigger's own HTTP helper returns the parsed body. */
  ctx.helpers.httpRequestWithAuthentication = async function (credential, options) { ctx.calls.push(options); return { data: { externalHookId: options.body.targetUrl } }; };
  assert.strictEqual(await node.webhookMethods.default.create.call(ctx), true);
  assert.deepStrictEqual(ctx.calls[0].body, { targetUrl: 'https://n8n.example.com/webhook/x', pollId: 'p1', completedOnly: true });
  assert.strictEqual(ctx.staticData.webhookId, 'https://n8n.example.com/webhook/x');

  const hook = context({ surveyId: 'p1' }, []);
  hook.getBodyData = () => ({ pollId: 'p1', nps: '9' });
  const out = await node.webhook.call(hook);
  assert.strictEqual(out.workflowData[0][0].json.nps, '9');
  hook.getBodyData = () => ({ pollId: 'other' });
  assert.deepStrictEqual((await node.webhook.call(hook)).workflowData, []);
});

test('polling trigger: an age limit remembers old items without sending them', async () => {
  const staticData = {};
  const node = new ZigpollPollingTrigger();
  const params = { event: 'newCapturedEmail', surveyId: 'p1', maxAgeHours: 6 };
  const recent = new Date(Date.now() - 3600 * 1000).toISOString();
  const page = (rows) => ({ body: { data: rows.map(([id, at]) => ({ _id: id, email: `${id}@example.com`, pollId: 'p1', createdAt: at })) } });

  assert.strictEqual(await node.poll.call(context(params, [page([['e1', '2026-01-01T00:00:00.000Z']])], { staticData })), null);
  const ctx = context(params, [page([['e3', recent], ['e2', '2026-01-02T00:00:00.000Z'], ['e1', '2026-01-01T00:00:00.000Z']])], { staticData });
  const out = await node.poll.call(ctx);
  assert.deepStrictEqual(out[0].map((i) => i.json.id), ['e3']);
  assert.deepStrictEqual(ctx.calls[0].qs, { limit: 1000, pollId: 'p1' });
  /* e2 was too old to send, and is not sent later either. */
  assert.strictEqual(await node.poll.call(context(params, [page([['e3', recent], ['e2', '2026-01-02T00:00:00.000Z']])], { staticData })), null);
});
