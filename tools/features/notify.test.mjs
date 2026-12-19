import test from 'node:test';
import assert from 'node:assert/strict';
import { notify, notificationKey, validateSharingHTML, APP_ID } from './notify.mjs';

const id = name => `https://danschaupner.com/features/#${name}`;
const item = (name, changes = {}) => ({
  id: id(name), url: `https://danschaupner.com/${name}/`,
  title: name, summary: `About ${name}`, date_published: '2026-12-19T12:00:00Z', ...changes,
});
const feed = (...items) => ({ version: 'https://jsonfeed.org/version/1.1', items });
const baseline = { schemaVersion: 1, ids: [id('existing')] };
const seeded = () => ({ schemaVersion: 1, entries: { [id('existing')]: { status: 'baseline' } } });
const quiet = () => {};
const noHTTP = async () => { assert.fail('This operation must not make HTTP requests'); };
const response = (body, status = 200) => new Response(JSON.stringify(body), { status });
const run = options => notify({ baseline, log: quiet, fetchImpl: noHTTP, ...options });
const pageHTML = item => `<title>${item.title}</title>
<link rel="canonical" href="${item.url}">
<meta property="og:title" content="${item.title}">
<meta property="og:description" content="About this feature">
<meta property="og:url" content="${item.url}">
<meta property="og:image" content="https://danschaupner.com/assets/images/previews/home-sharp-v4.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1731">
<meta property="og:image:height" content="909">
<meta property="og:image:alt" content="Dan Schaupner">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://danschaupner.com/assets/images/previews/home-sharp-v4.png">`;

test('first deployment seeds the fixed migration baseline and preserves later additions without sending', async () => {
  const saved = [];
  const result = await run({ feed: feed(item('existing'), item('new')), send: true, apiKey: 'test-key', saveState: async s => saved.push(structuredClone(s)) });
  assert.equal(result.bootstrap, true);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].entries[id('existing')].status, 'baseline');
  assert.equal(saved[0].entries[id('new')].status, 'pending');
  assert.deepEqual(result.sent, []);
});

test('default dry run makes no network requests or state writes', async () => {
  const state = seeded();
  const before = structuredClone(state);
  const result = await run({ feed: feed(item('new')), state, saveState: async () => assert.fail('Dry run must not save') });
  assert.equal(result.payloads.length, 1);
  assert.deepEqual(state, before);
});

test('edits, reordering, deletion and later reappearance of known IDs do not send', async () => {
  const state = seeded();
  state.entries[id('previously-sent')] = { status: 'sent', notificationId: 'past-message' };
  await run({ feed: feed(item('previously-sent'), item('existing', { title: 'Changed title', summary: 'Changed summary' })), state, send: true, apiKey: 'test-key' });
  const removed = await run({ feed: feed(), state, send: true, apiKey: 'test-key' });
  assert.equal(removed.state.entries[id('previously-sent')].status, 'sent');
  await run({ feed: feed(item('previously-sent'), item('existing')), state: removed.state, send: true, apiKey: 'test-key' });
});

test('missing API key queues new IDs and gives an actionable setup warning', async () => {
  let saved;
  const logs = [];
  const result = await run({ feed: feed(item('new')), state: seeded(), send: true, saveState: async s => { saved = structuredClone(s); }, log: message => logs.push(message) });
  assert.equal(result.missingKey, true);
  assert.equal(saved.entries[id('new')].status, 'pending');
  assert.ok(logs.some(line => line.includes('ONESIGNAL_REST_API_KEY')));
});

test('new ID sends one browser push using its stable public path, then never resends', async () => {
  const calls = [];
  let saved;
  const result = await run({
    feed: feed(item('existing'), item('new')), state: seeded(), send: true, apiKey: 'test-key',
    fetchImpl: async (url, options) => { calls.push({ url, options }); return response({ id: 'message-123' }); },
    saveState: async s => { saved = structuredClone(s); },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.onesignal.com/notifications?c=push');
  assert.equal(calls[0].options.headers.Authorization, 'Key test-key');
  const payload = JSON.parse(calls[0].options.body);
  assert.equal(payload.app_id, APP_ID);
  assert.equal(payload.target_channel, 'push');
  assert.equal(payload.isAnyWeb, true);
  assert.deepEqual(payload.included_segments, ['Subscribed Users']);
  assert.equal(payload.web_url, 'https://danschaupner.com/new/');
  assert.equal(payload.idempotency_key, notificationKey(id('new')));
  assert.match(payload.idempotency_key, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(result.sent, [id('new')]);
  assert.equal(saved.entries[id('new')].status, 'sent');
  assert.equal(saved.entries[id('new')].notificationId, 'message-123');
  await run({ feed: feed(item('new')), state: saved, send: true, apiKey: 'test-key' });
});

test('partial failure preserves successes and retries pending IDs with the same idempotency key', async () => {
  let ledger;
  const attempted = [];
  await assert.rejects(run({
    feed: feed(item('one'), item('two')), state: seeded(), send: true, apiKey: 'test-key',
    saveState: async s => { ledger = structuredClone(s); },
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      attempted.push(body);
      return attempted.length === 1 ? response({ id: 'message-one' }) : response({}, 503);
    },
  }), /HTTP 503/);
  assert.equal(ledger.entries[id('one')].status, 'sent');
  assert.equal(ledger.entries[id('two')].status, 'pending');
  const retried = [];
  await run({
    feed: feed(item('one'), item('two', { title: 'Edited while pending' })), state: ledger, send: true, apiKey: 'test-key',
    fetchImpl: async (_url, options) => { retried.push(JSON.parse(options.body)); return response({ id: 'message-two' }); },
  });
  assert.equal(retried.length, 1);
  assert.equal(retried[0].web_url, 'https://danschaupner.com/two/');
  assert.equal(retried[0].idempotency_key, attempted[1].idempotency_key);
});

test('HTTP 200 with no notification ID is a failure, not a claimed delivery', async () => {
  let saved;
  await assert.rejects(run({
    feed: feed(item('new')), state: seeded(), send: true, apiKey: 'test-key',
    saveState: async s => { saved = structuredClone(s); },
    fetchImpl: async () => response({ id: '', errors: ['All included players are not subscribed'] }),
  }), /did not create a notification/);
  assert.equal(saved.entries[id('new')].status, 'pending');
});

test('network errors do not leak secrets or mark updates sent', async () => {
  let saved;
  await assert.rejects(run({
    feed: feed(item('new')), state: seeded(), send: true, apiKey: 'never-expose-this-key',
    saveState: async s => { saved = structuredClone(s); },
    fetchImpl: async () => { throw new Error('Connection failed: never-expose-this-key'); },
  }), error => !error.message.includes('never-expose-this-key') && /same idempotency key/.test(error.message));
  assert.equal(saved.entries[id('new')].status, 'pending');
});

test('live-feed check prevents announcements until the new item is publicly available', async () => {
  const calls = [];
  await assert.rejects(run({
    feed: feed(item('new')), state: seeded(), send: true, apiKey: 'test-key', verifyLive: true,
    fetchImpl: async (url, options) => { calls.push({ url, options }); return response(feed(item('existing'))); },
  }), /does not contain this deployment/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://danschaupner.com/features/feed.json');
  assert.equal(calls[0].options.method, undefined);
});

test('a matching live feed, initial HTML preview and accessible image permit the push', async () => {
  const entry = item('new');
  const requests = [];
  const result = await run({
    feed: feed(entry), state: seeded(), send: true, apiKey: 'test-key', verifyLive: true,
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (url.endsWith('/feed.json')) return response(feed(entry));
      if (url === entry.url) return new Response(pageHTML(entry));
      if (options.method === 'HEAD') return new Response(null, { headers: { 'Content-Type': 'image/png' } });
      return response({ id: 'message-new' });
    },
  });
  assert.equal(requests.length, 4);
  assert.equal(requests.at(-1).options.method, 'POST');
  assert.deepEqual(result.sent, [entry.id]);
});

test('all new sharing pages are validated before any subscriber receives an update', async () => {
  let posts = 0;
  const entries = [item('one'), item('two')];
  await assert.rejects(run({
    feed: feed(...entries), state: seeded(), send: true, apiKey: 'test-key', verifyLive: true,
    fetchImpl: async (url, options) => {
      if (options.method === 'POST') posts++;
      if (url.endsWith('/feed.json')) return response(feed(...entries));
      return new Response(url === entries[0].url ? pageHTML(entries[0]) : '<title>Not ready</title>');
    },
  }), /missing its own title, description, or canonical/);
  assert.equal(posts, 0);
});

test('sharing HTML rejects duplicate or unapproved preview images', () => {
  const entry = item('new');
  const html = pageHTML(entry);
  assert.doesNotThrow(() => validateSharingHTML(html, entry));
  assert.throws(() => validateSharingHTML(html + '<meta property="og:image" content="https://example.com/extra.png">', entry), /incorrect sharing preview/);
  assert.throws(() => validateSharingHTML(html.replaceAll('home-sharp-v4.png', 'different.png'), entry), /incorrect sharing preview/);
});

test('stable .html feature paths can be announced', async () => {
  let payload;
  await run({
    feed: feed(item('html-example', { url: 'https://danschaupner.com/exercises/module1.html' })), state: seeded(), send: true, apiKey: 'test-key',
    fetchImpl: async (_url, options) => { payload = JSON.parse(options.body); return response({ id: 'message-html' }); },
  });
  assert.equal(payload.web_url, 'https://danschaupner.com/exercises/module1.html');
});

test('duplicate IDs, hash destinations and a corrupt ledger fail before making requests', async () => {
  await assert.rejects(run({ feed: feed(item('new'), item('new')), state: seeded(), send: true, apiKey: 'test-key' }), /unique/);
  await assert.rejects(run({ feed: feed(item('new', { url: 'https://danschaupner.com/#new' })), state: seeded(), send: true, apiKey: 'test-key' }), /stable public paths/);
  await assert.rejects(run({ feed: feed(item('new')), state: { schemaVersion: 1, entries: { [id('existing')]: { status: 'unknown' } } }, send: true, apiKey: 'test-key' }), /unknown delivery status/);
});
