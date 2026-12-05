import { isIP } from 'node:net';

const maxResponseBytes = 16 * 1024 * 1024;

export function normalizeExternalThreadUrl(input: string): string {
  let url: URL;
  try { url = new URL(input); } catch { throw new Error('EXTERNAL_THREAD_ADDRESS_INVALID'); }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('EXTERNAL_THREAD_ADDRESS_INVALID');
  const host = url.hostname;
  const [first, second] = host.split('.').map(Number);
  const privateIpv4 = isIP(host) === 4 && (first === 10 || first === 127
    || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168) || (first === 100 && second >= 64 && second <= 127));
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (privateIpv4 || host === 'localhost' || host === '[::1]'))) {
    throw new Error('EXTERNAL_THREAD_ADDRESS_INVALID');
  }
  return url.origin;
}

export function requestSignal(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(12_000);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function requireThreadResponse(response: Response): Promise<ReadableStream<Uint8Array>> {
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403) throw new Error('EXTERNAL_THREAD_AUTH_FAILED');
    if (response.status === 404) throw new Error('EXTERNAL_THREAD_NOT_FOUND');
    throw new Error('EXTERNAL_THREAD_REQUEST_FAILED');
  }
  if (!response.body) throw new Error('EXTERNAL_THREAD_INVALID_RESPONSE');
  return response.body;
}

export async function readThreadJson(response: Response): Promise<unknown> {
  const reader = (await requireThreadResponse(response)).getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let payload = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(payload + decoder.decode()) as unknown;
      size += value.byteLength;
      if (size > maxResponseBytes) throw new Error('EXTERNAL_THREAD_HISTORY_TOO_LARGE');
      payload += decoder.decode(value, { stream: true });
    }
  } finally { await reader.cancel(); }
}
