import { z } from 'zod';
import type { ExternalThreadMessage, ExternalThreadSnapshot, ExternalThreadSummary } from '../../shared/externalThreads';
import { normalizeExternalThreadUrl, readThreadJson, requestSignal, requireThreadResponse } from './ExternalThreadTransport';

const summaries = z.array(z.object({ id: z.string().min(1).max(200), title: z.string() }));
const pageSchema = z.object({
  messages: z.array(z.object({
    id: z.string().min(1).max(500), sender: z.string(), content_raw: z.string(),
    display_content: z.string().nullish(), timestamp: z.number().int().nonnegative().max(8.64e15),
    streaming: z.boolean().optional(),
  })),
  has_more_before: z.boolean(),
  next_before_timestamp: z.number().int().nonnegative().nullish(),
});
const streamEvent = z.object({ event: z.string(), chat_id: z.string() });
const maximumPages = 100;
const maximumThreadTextLength = 4 * 1024 * 1024;
const maximumPendingEventBytes = 1024 * 1024;

export class OperitClient {
  private readonly origin: string;

  constructor(serviceUrl: string, private readonly token: string, private readonly fetcher: typeof fetch = fetch) {
    this.origin = normalizeExternalThreadUrl(serviceUrl);
  }

  async list(): Promise<ExternalThreadSummary[]> {
    return summaries.parse(await this.get('/api/web/chats'));
  }

  async read(threadId: string, signal?: AbortSignal): Promise<ExternalThreadSnapshot> {
    const pages: ExternalThreadMessage[][] = [];
    let generating = false;
    let before: number | undefined;
    let textLength = 0;
    const route = this.messagesRoute(threadId);
    for (let index = 0; index < maximumPages; index++) {
      const query = new URLSearchParams({ limit: '120' });
      if (before !== undefined) query.set('before_timestamp', String(before));
      const page = pageSchema.parse(await this.get(route + '?' + query, signal));
      const messages: ExternalThreadMessage[] = [];
      for (const message of page.messages) {
        generating ||= message.streaming === true;
        const sender = message.sender.toLowerCase();
        if (!['user', 'ai', 'assistant'].includes(sender)) continue;
        const text = message.display_content?.trim() ? message.display_content : message.content_raw;
        if (!text.trim()) continue;
        textLength += text.length;
        if (textLength > maximumThreadTextLength) throw new Error('EXTERNAL_THREAD_HISTORY_TOO_LARGE');
        messages.push({
          id: message.id, role: sender === 'user' ? 'user' : 'assistant',
          text, occurredAt: new Date(message.timestamp).toISOString(),
        });
      }
      pages.push(messages);
      if (!page.has_more_before) return { threadId, generating, messages: pages.reverse().flat() };
      if (page.next_before_timestamp == null || (before !== undefined && page.next_before_timestamp >= before)) {
        throw new Error('OPERIT_INVALID_HISTORY_CURSOR');
      }
      before = page.next_before_timestamp;
    }
    throw new Error('EXTERNAL_THREAD_HISTORY_TOO_LARGE');
  }

  async send(threadId: string, text: string, signal: AbortSignal) {
    const response = await this.fetcher(this.origin + this.messagesRoute(threadId) + '/stream', {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: 'Bearer ' + this.token, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ message: text, attachment_ids: [], return_tool_status: false }),
    });
    const reader = (await requireThreadResponse(response)).getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let completed = false;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? '';
        if (buffer.length > maximumPendingEventBytes) throw new Error('OPERIT_EVENT_TOO_LARGE');
        for (const frame of frames) {
          if (frame.length > maximumPendingEventBytes) throw new Error('OPERIT_EVENT_TOO_LARGE');
          const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
          if (!data) continue;
          const event = streamEvent.parse(JSON.parse(data));
          if (event.chat_id !== threadId) throw new Error('EXTERNAL_THREAD_MISMATCH');
          if (event.event === 'error') throw new Error('OPERIT_SEND_FAILED');
          completed ||= event.event === 'assistant_done';
        }
      }
      if (!completed) throw new Error('OPERIT_STREAM_INTERRUPTED');
    } finally { await reader.cancel(); }
  }

  private messagesRoute(threadId: string) { return '/api/web/chats/' + encodeURIComponent(threadId) + '/messages'; }

  private async get(path: string, signal?: AbortSignal) {
    return readThreadJson(await this.fetcher(this.origin + path, {
      redirect: 'error', signal: requestSignal(signal),
      headers: { Authorization: 'Bearer ' + this.token, Accept: 'application/json' },
    }));
  }
}
