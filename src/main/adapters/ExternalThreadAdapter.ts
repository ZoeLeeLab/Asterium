import { creationHostVisibleText, creationHostText } from '../runtime/PartnerCreationInstructions';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { AGENT_PROTOCOL_VERSION, type AdapterEventBase, type PartnerEvent, type SendMessageCommand } from '../../shared/agentProtocol';
import type { ExternalThreadSnapshot } from '../../shared/externalThreads';
import type { PartnerAdapter } from './PartnerAdapter';

export interface ExternalThreadClient {
  read(threadId: string, signal?: AbortSignal): Promise<ExternalThreadSnapshot>;
  send(threadId: string, text: string, signal: AbortSignal): Promise<void>;
}

export class ExternalThreadAdapter implements PartnerAdapter {
  readonly connectionSource = 'existing_thread' as const;
  readonly capabilities = {
    streamingText: false, cancellation: false, sessionResume: false, toolEvents: false, fileEvents: false,
    authorizationBridge: false, extensions: [] as const,
  };
  constructor(private readonly client: ExternalThreadClient, private readonly threadId: string, private readonly serviceName: string) {}

  async *sendMessage(command: SendMessageCommand): AsyncIterable<PartnerEvent> {
    const runId = randomUUID();
    let sequence = 0;
    let submitted = false;
    const event = <T extends Omit<PartnerEvent, keyof AdapterEventBase>>(value: T) => ({
      ...value, protocolVersion: AGENT_PROTOCOL_VERSION, eventId: randomUUID(), sequence: ++sequence,
      partnerId: command.partnerId, conversationId: command.conversationId, connectionSource: this.connectionSource,
      clientMessageId: command.clientMessageId, sessionId: this.threadId, runId, occurredAt: new Date().toISOString(),
    } as PartnerEvent);
    const stopped = new AbortController();
    const signal = AbortSignal.any([stopped.signal, AbortSignal.timeout(90_000)]);
    try {
      yield event({ type: 'session.bound', isNew: false });
      const before = await this.client.read(this.threadId, signal);
      if (before.generating) throw new Error('EXTERNAL_THREAD_BUSY');
      const knownIds = new Set(before.messages.map(message => message.id));
      const known = before.messages.some(message => message.role === 'user' && creationHostVisibleText(message.text) !== message.text);
      const text = creationHostText(command, known);
      submitted = true;
      await this.client.send(this.threadId, text, signal);
      yield event({ type: 'message.accepted' });
      yield event({ type: 'work.status', state: 'thinking', summary: `${this.serviceName} 伙伴正在回复…` });
      for (;;) {
        const after = await this.client.read(this.threadId, signal);
        if (!after.generating) {
          const added = after.messages.filter(message => !knownIds.has(message.id));
          const user = added.findIndex(message => message.role === 'user' && message.text.trim() === text.trim());
          const reply = user === -1 ? undefined : added[user + 1];
          if (reply?.role === 'assistant') {
            if (added.filter(message => message.role === 'user').length !== 1) throw new Error('EXTERNAL_THREAD_CHANGED');
            yield event({ type: 'text.delta', text: reply.text });
            yield event({ type: 'run.completed', finishReason: 'end_turn' });
            return;
          }
        }
        await wait(2_000, undefined, { signal });
      }
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      const busy = code === 'EXTERNAL_THREAD_BUSY';
      yield event({ type: 'run.failed', error: {
        code: busy ? code : submitted ? 'EXTERNAL_THREAD_SEND_UNCERTAIN' : 'EXTERNAL_THREAD_UNAVAILABLE',
        message: busy ? `${this.serviceName} 的原对话正在生成，请等这一轮结束。` : submitted
          ? `暂时无法确认这条消息的结果，请先在 ${this.serviceName} 原对话检查。`
          : `暂时无法读取 ${this.serviceName} 的原对话，请检查手机的 Web 服务。`,
        stage: 'transport', retryable: !submitted,
      } });
    } finally { stopped.abort(); }
  }

  async cancel() { throw new Error('EXTERNAL_THREAD_CANCEL_UNAVAILABLE'); }
  async *resumeSession(): AsyncIterable<PartnerEvent> { /* Sends target the selected remote conversation directly. */ }
  async resolveAuthorization() { throw new Error('EXTERNAL_THREAD_AUTHORIZATION_UNAVAILABLE'); }
}
