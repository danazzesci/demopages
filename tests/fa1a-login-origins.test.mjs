import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { Script } from 'node:vm';

const source = await readFile(new URL('../supabase/functions/fa1a-login/index.ts', import.meta.url), 'utf8');
// Node cannot load JSR imports. Stub only the SDK; run the actual request handler.
const handlerScript = new Script(stripTypeScriptTypes(source.replace(
  /^import \{ createClient \} from "jsr:@supabase\/supabase-js@2";\r?\n/m, '',
)));

function harness() {
  let handler;
  const calls = { clients: 0, lookups: [], auth: [] };
  const environment = {
    SUPABASE_URL: 'https://supabase.example.test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-only-service-key',
  };
  handlerScript.runInNewContext({
    Headers, Response,
    Deno: {
      serve(callback) { handler = callback; },
      env: { get(name) { return environment[name]; } },
    },
    createClient() {
      calls.clients++;
      return {
        from(table) {
          assert.equal(table, 'fa1a_admin_logins');
          return {
            select() { return this; },
            eq(column, value) { calls.lookups.push({ column, value }); return this; },
            async maybeSingle() { return { data: null, error: null }; },
          };
        },
      };
    },
    async fetch(url, options) {
      calls.auth.push({ url, options });
      return Response.json({ error: 'Test authentication failure' }, { status: 401 });
    },
  });
  assert.equal(typeof handler, 'function');
  return { handler, calls };
}

function request(origin, method) {
  const headers = { apikey: 'test-only-publishable-key', 'content-type': 'application/json' };
  if (origin !== null) headers.origin = origin;
  return new Request('https://edge.example.test/fa1a-login', {
    method, headers,
    ...(method === 'POST' ? { body: JSON.stringify({ username: ' TEST-ADMIN-IDENTIFIER-123 ', password: 'test-only-password' }) } : {}),
  });
}

test('new FA1A and temporary legacy origins receive preflight approval without backend calls', async t => {
  for (const origin of [
    'https://fa1a.danschaupner.com',
    'https://danschaupner.com',
    'https://www.danschaupner.com',
    'http://localhost:8000',
  ]) {
    await t.test(origin, async () => {
      const { handler, calls } = harness();
      const response = await handler(request(origin, 'OPTIONS'));
      assert.equal(response.status, 204);
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
      assert.equal(response.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
      assert.equal(response.headers.get('access-control-allow-headers'), 'apikey, content-type');
      assert.equal(response.headers.get('vary'), 'Origin');
      assert.deepEqual(calls, { clients: 0, lookups: [], auth: [] });
    });
  }
});

test('new FA1A origin reaches normal password verification and retains CORS on failure', async () => {
  const origin = 'https://fa1a.danschaupner.com';
  const { handler, calls } = harness();
  const response = await handler(request(origin, 'POST'));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.equal(calls.clients, 1);
  assert.deepEqual(calls.lookups, [{ column: 'username_key', value: 'test-admin-identifier-123' }]);
  assert.equal(calls.auth.length, 1);
  assert.equal(calls.auth[0].url, 'https://supabase.example.test/auth/v1/token?grant_type=password');
  assert.equal(calls.auth[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls.auth[0].options.body), {
    email: 'fa1a-invalid-login@invalid.example', password: 'test-only-password',
  });
  assert.equal(typeof (await response.json()).error, 'string');
});

test('untrusted, lookalike, sibling, and absent origins receive no CORS approval or backend access', async t => {
  for (const origin of [
    'https://untrusted.example',
    'https://fa1a.danschaupner.com.untrusted.example',
    'https://members.danschaupner.com',
    'http://fa1a.danschaupner.com',
    'https://fa1a.danschaupner.com:444',
    'null',
    null,
  ]) {
    await t.test(origin ?? 'missing Origin header', async () => {
      const { handler, calls } = harness();
      const preflight = await handler(request(origin, 'OPTIONS'));
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), null);
      assert.equal(preflight.headers.get('access-control-allow-methods'), null);
      const response = await handler(request(origin, 'POST'));
      assert.equal(response.status, 404);
      assert.equal(response.headers.get('access-control-allow-origin'), null);
      assert.deepEqual(calls, { clients: 0, lookups: [], auth: [] });
    });
  }
});
