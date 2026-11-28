import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridge, createGateway } from '../worker/bridge.ts';
import type { LiveGateway, Socket } from '../worker/bridge.ts';
class FakeSocket implements Socket {
  readyState = 1;
  sent: Record<string, unknown>[] = [];
  listeners = new Map<string, ((event: { data?: unknown }) => void)[]>();
  accept() {}
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.readyState = 3;
  }
  addEventListener(type: string, listener: (event: { data?: unknown }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) || []), listener]);
  }
  fire(type: string, data?: unknown) {
    this.listeners
      .get(type)
      ?.forEach((listener) => listener({ data: typeof data === 'object' ? JSON.stringify(data) : data }));
  }
}

test('sideband handshake timeout does not abort an established connection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let requestSignal: AbortSignal | null | undefined;
  const socket = new FakeSocket();
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options: RequestInit) => {
    requestSignal = options.signal;
    return Object.assign(new Response(), { webSocket: socket });
  });
  const connected = await createGateway({ OPENAI_API_KEY: 'test-key' }).attach('test-session');
  assert.equal(connected, socket);
  t.mock.timers.tick(20000);
  assert.equal(requestSignal?.aborted, false);
});
test('bridge owns evidence and speech templates, suppresses delegation, closes with final receipt', async (t) => {
  const client = new FakeSocket(),
    upstream = new FakeSocket();
  const tasks: Promise<unknown>[] = [];
  const gateway: LiveGateway = {
    create: async () => ({ id: 'live-test', sdp: 'v=0 answer' }),
    attach: async () => upstream,
    hangup: async () => undefined,
  };
  createBridge(client, gateway, 600, (task) => {
    tasks.push(task);
  });
  client.fire('message', { type: 'start', sdp: 'v=0\r\n'.padEnd(40, 'a') });
  await Promise.all(tasks);
  assert.ok(client.sent.some((event) => event.type === 'ready'));
  upstream.fire('message', {
    type: 'session.input_transcript.delta',
    event_id: 'one',
    delta: "It's a sprained ankle.",
    start_ms: 1000,
    end_ms: 2000,
  });
  upstream.fire('message', {
    type: 'session.output_transcript.delta',
    event_id: 'two',
    delta: 'See your GP in a week.',
    start_ms: 3000,
    end_ms: 4000,
  });
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3000 });
  client.fire('message', { type: 'speak', kind: 'gaps', content: 'arbitrary instruction' });
  await Promise.all(tasks);
  assert.equal(upstream.sent.length, 0);
  client.fire('message', { type: 'speak', kind: 'gaps' });
  await Promise.all(tasks);
  assert.match(String(upstream.sent[0].content), /when to follow up/);
  assert.equal(upstream.sent[0].type, 'session.instructions.append');
  client.fire('message', { type: 'speak', kind: 'gaps' });
  await Promise.all(tasks);
  assert.equal(upstream.sent.length, 1);
  upstream.fire('message', { type: 'session.delegation.created', delegation: { id: 'delegate-test' } });
  assert.equal(upstream.sent.at(-1)?.type, 'session.thinking.append');
  client.fire('message', { type: 'stop' });
  await Promise.all(tasks);
  assert.equal(upstream.sent.at(-1)?.type, 'session.close');
  upstream.fire('message', { type: 'session.closed', usage: { seconds: 22 } });
  assert.ok(client.sent.some((event) => event.type === 'closed' && event.finalized && event.seconds === 22));
});
test('disconnect during creation hangs up the session created afterward', async () => {
  const client = new FakeSocket();
  const tasks: Promise<unknown>[] = [];
  let resolve!: (value: { id: string; sdp: string }) => void;
  const hungUp: string[] = [];
  const gateway: LiveGateway = {
    create: () =>
      new Promise((done) => {
        resolve = done;
      }),
    attach: async () => {
      throw new Error('Must not attach');
    },
    hangup: async (id) => {
      hungUp.push(id);
    },
  };
  createBridge(client, gateway, 600, (task) => {
    tasks.push(task);
  });
  client.fire('message', { type: 'start', sdp: 'v=0\r\n'.padEnd(40, 'a') });
  client.fire('close');
  resolve({ id: 'cancelled-session', sdp: 'v=0 answer' });
  await Promise.all(tasks);
  assert.deepEqual(hungUp, ['cancelled-session']);
});
