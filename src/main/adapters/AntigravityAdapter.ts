import { randomUUID } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { AGENT_PROTOCOL_VERSION, type AdapterEventBase, type CancelRunCommand, type PartnerEvent, type SendMessageCommand } from '../../shared/agentProtocol';
import type { PartnerAdapter } from './PartnerAdapter';
import { AntigravityAcpClient, record } from './AntigravityAcpClient';

type TurnUpdate = { text: string } | { stopReason: unknown } | { error: unknown };
interface ActiveTurn {
  runId: string;
  cancelled: boolean;
  timer?: NodeJS.Timeout;
}

export class AntigravityAdapter implements PartnerAdapter {
  readonly connectionSource = 'local_cli' as const;
  readonly capabilities = {
    streamingText: true, cancellation: true, sessionResume: false, toolEvents: false,
    fileEvents: false, authorizationBridge: false, extensions: [],
  };

  private client?: AntigravityAcpClient;
  private sessionId?: string;
  private active?: ActiveTurn;

  constructor(
    private readonly executable: string,
    private readonly cwd: string,
    private readonly dataDirectory: string,
    private readonly proxy?: string,
  ) {}

  async *sendMessage(command: SendMessageCommand): AsyncIterable<PartnerEvent> {
    const runId = `antigravity-run-${randomUUID()}`;
    let sessionId = command.sessionId ?? runId;
    let sequence = 0;
    const event = <T extends Omit<PartnerEvent, keyof AdapterEventBase>>(value: T) => ({
      ...value,
      protocolVersion: AGENT_PROTOCOL_VERSION, eventId: randomUUID(), runId, sessionId,
      partnerId: command.partnerId, conversationId: command.conversationId,
      connectionSource: this.connectionSource, clientMessageId: command.clientMessageId,
      sequence: ++sequence, occurredAt: new Date().toISOString(),
    } as PartnerEvent);
    let active: ActiveTurn | undefined;
    let client: AntigravityAcpClient | undefined;
    try {
      if (this.active) throw new Error('ANTIGRAVITY_ACP_BUSY');
      if (command.attachments?.length || command.contextHandoff || command.forkFromTurnId || (command.route && command.route.scope !== 'single')) {
        throw new Error('ANTIGRAVITY_TEXT_ONLY');
      }
      active = { runId, cancelled: false };
      this.active = active;
      client = await this.connect(command.sessionId);
      sessionId = this.sessionId!;
      yield event({ type: 'session.bound', isNew: !command.sessionId });
      if (active.cancelled) {
        yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
        return;
      }
      const bus = new EventEmitter();
      const updates = on(bus, 'update');
      let outputLength = 0;
      let verificationRequired = false;
      client.onUpdate = params => {
        const update = record(params.update);
        const content = record(update?.content);
        if (params.sessionId !== sessionId || update?.sessionUpdate !== 'agent_message_chunk'
          || content?.type !== 'text' || typeof content.text !== 'string' || !content.text) return;
        if (!outputLength && /^\s*⚠\uFE0F?\s*Verification Required\s*[.!]?\s*$/i.test(content.text)) {
          verificationRequired = true;
          return;
        }
        if (verificationRequired) return;
        outputLength += content.text.length;
        if (outputLength > 1024 * 1024) {
          client?.close(new Error('ANTIGRAVITY_ACP_INVALID'));
          return;
        }
        bus.emit('update', { text: content.text });
      };
      try {
        void client.request('session/prompt', {
          sessionId, prompt: [{ type: 'text', text: command.content.text }],
        }, 120_000).then(
          result => bus.emit('update', { stopReason: result.stopReason }),
          error => bus.emit('update', { error }),
        );
        yield event({ type: 'message.accepted' });
        for await (const [update] of updates as AsyncIterable<[TurnUpdate]>) {
          if (active.cancelled) {
            if ('text' in update) continue;
            yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
            return;
          }
          if ('error' in update) throw update.error;
          if ('text' in update) {
            yield event({ type: 'text.delta', text: update.text });
            continue;
          }
          if (verificationRequired) throw new Error('ANTIGRAVITY_VERIFICATION_REQUIRED');
          if (update.stopReason === 'cancelled') {
            yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
          } else if (outputLength) {
            yield event({ type: 'run.completed', finishReason: 'end_turn' });
          } else {
            throw new Error('ANTIGRAVITY_ACP_EMPTY');
          }
          return;
        }
      } finally {
        await updates.return?.();
      }
    } catch (error) {
      if (active?.cancelled) yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
      else yield event({ type: 'run.failed', error: antigravityError(error) });
    } finally {
      if (active) {
        if (client) client.onUpdate = undefined;
        clearTimeout(active.timer);
        this.active = undefined;
      }
    }
  }

  private async connect(sessionId?: string) {
    if (this.client && !this.client.closed && this.sessionId && this.sessionId === sessionId) return this.client;
    this.client?.close();
    this.sessionId = undefined;
    await mkdir(this.dataDirectory, { recursive: true });
    const client = new AntigravityAcpClient(this.executable, this.cwd, this.dataDirectory, this.proxy);
    this.client = client;
    try {
      const init = await client.request('initialize', {
        protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'Asterium', version: '0.1.0' },
      });
      if (init.protocolVersion !== 1) throw new Error('ANTIGRAVITY_ACP_INVALID');
      const config = { cwd: this.cwd, mcpServers: [] };
      if (sessionId) {
        if (record(init.agentCapabilities)?.loadSession !== true) throw new Error('ANTIGRAVITY_RESUME_UNAVAILABLE');
        await client.request('session/load', { ...config, sessionId });
      } else {
        const result = await client.request('session/new', config);
        if (typeof result.sessionId !== 'string' || !result.sessionId || result.sessionId.length > 300) {
          throw new Error('ANTIGRAVITY_ACP_INVALID');
        }
        sessionId = result.sessionId;
      }
      this.sessionId = sessionId;
      return client;
    } catch (error) {
      client.close();
      throw error;
    }
  }

  async cancel(command: CancelRunCommand) {
    if (!this.active || this.active.runId !== command.runId || !this.sessionId || !this.client) return;
    const client = this.client;
    this.active.cancelled = true;
    client.notify('session/cancel', { sessionId: this.sessionId });
    this.active.timer ??= setTimeout(() => client.close(), 2500);
  }

  // eslint-disable-next-line require-yield -- Unsupported resume rejects when the adapter's async iterator is consumed.
  async *resumeSession(): AsyncIterable<PartnerEvent> {
    throw new Error('ANTIGRAVITY_RESUME_UNAVAILABLE');
  }

  async resolveAuthorization() {
    throw new Error('AUTHORIZATION_BRIDGE_NOT_AVAILABLE');
  }

  async dispose() {
    this.client?.close();
  }
}

function antigravityError(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  if (code === 'ANTIGRAVITY_VERIFICATION_REQUIRED') return {
    code, message: 'Google 要求验证账号。请在官方 Antigravity App 完成验证，再回来重试。', stage: 'authorization' as const, retryable: true,
  };
  if (code === 'ANTIGRAVITY_LOGIN_REQUIRED') return {
    code, message: '请先用官方 agy 登录个人 Google 账号，再回来重试。', stage: 'authorization' as const, retryable: true,
  };
  if (code === 'ANTIGRAVITY_QUOTA_UNAVAILABLE') return {
    code, message: 'Antigravity 暂无可用额度，请在官方 CLI 查询用量。', stage: 'transport' as const, retryable: true,
  };
  return {
    code: 'ANTIGRAVITY_CHAT_FAILED',
    message: code === 'ANTIGRAVITY_TEXT_ONLY' ? 'Antigravity 当前接入范围是单聊文字。'
      : code === 'ANTIGRAVITY_RESUME_UNAVAILABLE' ? '官方 CLI 无法续接这条会话。'
        : 'Antigravity 未能完成这一轮，请检查官方 CLI 的连接后重试。',
    stage: 'adapter' as const,
    retryable: code !== 'ANTIGRAVITY_TEXT_ONLY' && code !== 'ANTIGRAVITY_RESUME_UNAVAILABLE',
  };
}
