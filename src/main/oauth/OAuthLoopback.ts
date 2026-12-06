import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

/** One attempt, bound to IPv4 loopback; never serves credentials or accepts arbitrary redirects. */
export async function startOAuthLoopback(state: string, receive: (query: URLSearchParams) => void) {
  let used = false, redirectUri = '';
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    const reject = () => { response.writeHead(400); response.end('此授权回调无效，请返回星丛重试。'); };
    if (request.method !== 'GET' || !request.url || request.url.length > 16384 || request.headers.origin || request.headers.host !== new URL(redirectUri).host) return reject();
    const url = new URL(request.url, redirectUri);
    const values = url.searchParams;
    if (url.origin !== new URL(redirectUri).origin || url.pathname !== '/auth/callback' || used || [...values.keys()].some(key => values.getAll(key).length !== 1)) return reject();
    const actual = Buffer.from(values.get('state') ?? ''), expected = Buffer.from(state);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return reject();
    used = true;
    response.once('finish', () => receive(values));
    response.end('已收到授权回调，请返回星丛查看连接结果。可以关闭此页面。');
  });
  server.headersTimeout = 10000; server.requestTimeout = 10000;
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (!address || typeof address === 'string') { server.close(); throw new Error('OAUTH_LISTENER_FAILED'); }
  redirectUri = `http://127.0.0.1:${address.port}/auth/callback`;
  return { redirectUri, close: () => { server.close(); server.closeAllConnections(); } };
}
