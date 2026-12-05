import { z } from 'zod';
import type { ExternalThreadSnapshot, ExternalThreadSummary } from '../../shared/externalThreads';
import { normalizeExternalThreadUrl, readThreadJson, requestSignal } from './ExternalThreadTransport';

const caption = z.object({ id: z.uuid(), title: z.string() });
const list = z.object({ items: z.array(caption) });
const part = z.object({ type: z.string(), text: z.string().optional() });
const node = z.object({
  id: z.uuid(),
  selectIndex: z.number().int().nonnegative(),
  messages: z.array(z.object({ role: z.string(), createdAt: z.string(), parts: z.array(part) })),
});
const conversation = z.object({ id: z.uuid(), isGenerating: z.boolean().default(false), messages: z.array(node) });
const auth = z.object({ token: z.string().min(1).max(8_192), expiresAt: z.number() });

export class RikkaHubClient {
  private readonly origin: string;
  private token?: { token: string; expiresAt: number };
  constructor(serviceUrl: string, private readonly password: string, private readonly fetcher: typeof fetch = fetch) {
    this.origin = normalizeExternalThreadUrl(serviceUrl);
  }

  async list(): Promise<ExternalThreadSummary[]> {
    const data = await this.request('/api/conversations/paged?offset=0&limit=100');
    return list.parse(data).items;
  }

  async read(threadId: string, signal?: AbortSignal): Promise<ExternalThreadSnapshot> {
    const data = conversation.parse(await this.request(this.threadPath(threadId), undefined, signal));
    if (data.id.toLowerCase() !== threadId.toLowerCase()) throw new Error('RIKKAHUB_THREAD_MISMATCH');
    const messages: ExternalThreadSnapshot['messages'] = [];
    for (const item of data.messages) {
      const chosen = item.messages[item.selectIndex];
      if (!chosen) continue;
      const role = chosen.role.toLowerCase();
      if (role !== 'user' && role !== 'assistant') continue;
      const text = chosen.parts.filter(item => item.type === 'text').map(item => item.text ?? '').join('');
      if (!text.trim() || !Number.isFinite(Date.parse(chosen.createdAt))) continue;
      messages.push({ id: item.id, role, text, occurredAt: chosen.createdAt });
    }
    return { threadId: data.id, messages, generating: data.isGenerating };
  }

  async send(threadId: string, text: string, signal?: AbortSignal) {
    await this.request(this.threadPath(threadId) + '/messages', { parts: [{ type: 'text', text }] }, signal);
  }

  private threadPath(threadId: string) { return '/api/conversations/' + z.uuid().parse(threadId); }

  private async request(path: string, body?: object, signal?: AbortSignal) {
    const token = await this.authenticate(signal);
    const response = await this.fetcher(this.origin + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: requestSignal(signal),
      headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status === 401 || response.status === 403) this.token = undefined;
    return readThreadJson(response);
  }

  private async authenticate(signal?: AbortSignal) {
    if (this.token && this.token.expiresAt > Date.now() + 10_000) return this.token.token;
    const response = await this.fetcher(this.origin + '/api/auth/token', {
      method: 'POST', redirect: 'error', signal: requestSignal(signal),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: this.password }),
    });
    this.token = auth.parse(await readThreadJson(response));
    return this.token.token;
  }
}
