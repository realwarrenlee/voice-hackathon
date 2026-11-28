import assets from './assets.generated.ts';
import { createBridge, createGateway } from './bridge.ts';
import type { BridgeEnv, Socket } from './bridge.ts';

declare const WebSocketPair: { new (): { 0: Socket; 1: Socket } };
interface Context {
  waitUntil(promise: Promise<unknown>): void;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
export default {
  async fetch(request: Request, env: BridgeEnv, context: Context): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      if (request.method !== 'GET') return json({ message: 'Method not allowed.' }, 405);
      if (url.pathname === '/api/config')
        return json({
          configured: Boolean(env.OPENAI_API_KEY),
          model: env.OPENAI_LIVE_MODEL || 'gpt-live-1',
          maxSessionSeconds: sessionLimit(env),
        });
      if (url.pathname !== '/api/live') return json({ message: 'Not found.' }, 404);
      if (!env.OPENAI_API_KEY)
        return json({ message: 'Add OPENAI_API_KEY to the server environment to use live voice.' }, 503);
      if (request.headers.get('Origin') !== url.origin)
        return json({ message: 'Cross-origin access is not allowed.' }, 403);
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
        return json({ message: 'WebSocket required.' }, 426);
      const pair = new WebSocketPair();
      pair[1].accept();
      createBridge(pair[1], createGateway(env), sessionLimit(env), (promise) => context.waitUntil(promise));
      return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    const asset = assets[url.pathname === '/' ? '/index.html' : url.pathname];
    if (!asset) return new Response('Not found', { status: 404 });
    const body = asset.binary ? Uint8Array.from(atob(asset.body), (char) => char.charCodeAt(0)) : asset.body;
    return new Response(request.method === 'HEAD' ? null : body, {
      headers: {
        'Content-Type': asset.type,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': url.pathname.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-store',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'",
        'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
      },
    });
  },
};
export function sessionLimit(env: BridgeEnv) {
  const value = Number(env.MAX_SESSION_SECONDS || 600);
  return Number.isFinite(value) ? Math.min(600, Math.max(30, Math.floor(value))) : 600;
}
