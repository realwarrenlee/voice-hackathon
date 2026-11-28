import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { sessionLimit } from '../worker/index.ts';
const context = { waitUntil: (_promise: Promise<unknown>) => undefined };
test('public hosted configuration works without sign-in and keeps secrets server-side', async () => {
  const env = { OPENAI_API_KEY: 'server-only-test-value' };
  const config = await worker.fetch(new Request('https://ally.example/api/config'), env, context);
  assert.equal(config.status, 200);
  const body = await config.text();
  assert.equal(JSON.parse(body).configured, true);
  assert.equal(body.includes(env.OPENAI_API_KEY), false);
});
test('live upgrade rejects foreign origins and fails clearly without a key', async () => {
  const headers = {
    Origin: 'https://foreign.example',
    Upgrade: 'websocket',
  };
  const denied = await worker.fetch(
    new Request('https://ally.example/api/live', { headers }),
    { OPENAI_API_KEY: 'test-value' },
    context,
  );
  assert.equal(denied.status, 403);
  const missing = await worker.fetch(
    new Request('http://127.0.0.1:3000/api/live', {
      headers: { Origin: 'http://127.0.0.1:3000', Upgrade: 'websocket' },
    }),
    {},
    context,
  );
  assert.equal(missing.status, 503);
});

test('anonymous live requests still require a same-origin WebSocket upgrade', async () => {
  const env = { OPENAI_API_KEY: 'server-only-test-value' };
  const missingOrigin = await worker.fetch(
    new Request('https://ally.example/api/live', { headers: { Upgrade: 'websocket' } }),
    env,
    context,
  );
  assert.equal(missingOrigin.status, 403);
  const missingUpgrade = await worker.fetch(
    new Request('https://ally.example/api/live', { headers: { Origin: 'https://ally.example' } }),
    env,
    context,
  );
  assert.equal(missingUpgrade.status, 426);
});
test('only bundled assets are served; runtime secrets and session limits are protected', async () => {
  const missing = await worker.fetch(new Request('http://127.0.0.1:3000/.env'), {}, context);
  assert.equal(missing.status, 404);
  const image = await worker.fetch(new Request('http://127.0.0.1:3000/perlin-noise.png'), {}, context);
  assert.equal(image.headers.get('Content-Type'), 'image/png');
  assert.equal(new Uint8Array(await image.arrayBuffer())[0], 137);
  assert.equal(sessionLimit({ MAX_SESSION_SECONDS: '999999' }), 600);
  assert.equal(sessionLimit({ MAX_SESSION_SECONDS: '-1' }), 30);
  assert.equal(sessionLimit({ MAX_SESSION_SECONDS: 'invalid' }), 600);
});
