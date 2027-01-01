import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import { assertPublicHostname } from '../security/PublicHttps';

// Pin the approved address to the actual socket. No redirects, cookies, proxies,
// user-supplied headers, bodies, credential forwarding or local network targets.
export async function readPublicText(url: URL) {
  const hostname = url.hostname;
  if (hostname.includes(':') || url.protocol !== 'https:' || url.port || url.username || url.password) throw Error();
  const { address } = await lookup(hostname, { family: 4 });
  await assertPublicHostname(address);
  return new Promise<string>((resolve, reject) => {
    const request = get(url, {
      agent: false, family: 4, lookup: (_host, _options, done) => done(null, address, 4),
      signal: AbortSignal.timeout(10000),
    }, response => {
      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on('error', reject);
      if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) {
        response.destroy(); reject(Error()); return;
      }
      response.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 512 * 1024) response.destroy(Error());
        else chunks.push(chunk);
      });
      response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    request.on('error', reject);
  });
}
