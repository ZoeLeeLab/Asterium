import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { AGENT_PROTOCOL_VERSION, type AdapterEventBase, type CancelRunCommand, type PartnerEvent, type SendMessageCommand } from '../../shared/agentProtocol';
import type { PartnerAdapter } from './PartnerAdapter';
import { AntigravityAcpClient, record } from './AntigravityAcpClient';
import { antigravityModelCatalog } from './antigravityModels';
import type { AntigravityModelCatalog } from '../../shared/antigravityModels';
import { AntigravityTurnStream } from './AntigravityTurnStream';

interface ActiveTurn {
  runId: string;
  cancelled: boolean;
  timer?: NodeJS.Timeout;
  stream?: AntigravityTurnStream;
}

export class AntigravityAdapter implements PartnerAdapter {
  readonly connectionSource = 'local_cli' as const;
  readonly capabilities = {
    streamingText: true, cancellation: true, sessionResume: false, toolEvents: false,
    fileEvents: false, authorizationBridge: false, extensions: [],
  };

  private client?: AntigravityAcpClient;
  private sessionId?: string;
  private models: AntigravityModelCatalog = { models: [] };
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
      yield event({ type: 'session.bound', isNew: !command.sessionId,
        ...(this.models.currentModel ? { model: this.models.currentModel, modelSource: 'runtime' as const } : {}),
      });
      if (active.cancelled) {
        yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
        return;
      }
      const selected = command.execution?.antigravityModel?.model;
      if (selected) {
        if (!this.models.models.some(item => item.model === selected)) throw new Error('ANTIGRAVITY_MODEL_UNAVAILABLE');
        if (selected !== this.models.currentModel) {
          await client.request('session/set_model', { sessionId, modelId: selected });
          this.models.currentModel = selected;
          yield event({ type: 'extension.event', namespace: 'asterium.runtime', name: 'model_observed', schemaVersion: 1,
            payload: { model: selected, source: 'runtime' } });
        }
      }
      if (active.cancelled) {
        yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
        return;
      }
      const stream = new AntigravityTurnStream(error => client?.close(error));
      active.stream = stream;
      let outputLength = 0;
      let verificationRequired = false;
      let reasoningId: string | undefined;
      let reasoningTruncated = false;
      client.onUpdate = params => {
        const update = record(params.update);
        const content = record(update?.content);
        if (params.sessionId !== sessionId || !['agent_message_chunk', 'agent_thought_chunk'].includes(String(update?.sessionUpdate))
          || content?.type !== 'text' || typeof content.text !== 'string' || !content.text) return;
        if (update?.sessionUpdate === 'agent_message_chunk' && !outputLength && /^\s*⚠\uFE0F?\s*Verification Required\s*[.!]?\s*$/i.test(content.text)) {
          verificationRequired = true;
          stream.suppress();
          return;
        }
        if (verificationRequired) return;
        if (update?.sessionUpdate === 'agent_message_chunk') outputLength += content.text.length;
        stream.push(update?.sessionUpdate === 'agent_thought_chunk' ? 'thought' : 'text', content.text);
      };
      try {
        void client.request('session/prompt', {
          sessionId, prompt: [{ type: 'text', text: command.content.text }],
        }, 120_000).then(
          result => stream.finish({ stopReason: result.stopReason }),
          error => stream.finish({ error }),
        );
        yield event({ type: 'message.accepted' });
        while (true) {
          const update = await stream.read();
          if (active.cancelled) {
            if (!update.end) continue;
            if (reasoningId) yield event({ type: 'reasoning.completed', reasoningId, outcome: 'interrupted', truncated: reasoningTruncated });
            yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
            return;
          }
          for (const chunk of update.chunks) {
            if (active.cancelled) break;
            if (chunk.kind === 'thought') {
              if (!reasoningId) {
                reasoningId = `antigravity-thought-${randomUUID()}`;
                reasoningTruncated = false;
                yield event({ type: 'reasoning.started', reasoningId, summary: '伙伴正在思考…' });
              }
              reasoningTruncated ||= Boolean(chunk.truncated);
              if (chunk.text) yield event({ type: 'reasoning.delta', reasoningId, text: chunk.text });
            } else {
              if (reasoningId) {
                yield event({ type: 'reasoning.completed', reasoningId, outcome: 'completed', truncated: reasoningTruncated });
                reasoningId = undefined;
              }
              yield event({ type: 'text.delta', text: chunk.text });
            }
          }
          if (active.cancelled) {
            if (!update.end) continue;
            if (reasoningId) yield event({ type: 'reasoning.completed', reasoningId, outcome: 'interrupted', truncated: reasoningTruncated });
            yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
            return;
          }
          if (!update.end) continue;
          if (reasoningId) yield event({ type: 'reasoning.completed', reasoningId,
            outcome: 'error' in update.end || update.end.stopReason === 'cancelled' || verificationRequired ? 'interrupted' : 'completed', truncated: reasoningTruncated });
          if (verificationRequired) throw new Error('ANTIGRAVITY_VERIFICATION_REQUIRED');
          if ('error' in update.end) throw update.end.error;
          if (update.end.stopReason === 'cancelled') {
            yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
          } else if (outputLength) {
            yield event({ type: 'run.completed', finishReason: 'end_turn' });
          } else {
            throw new Error('ANTIGRAVITY_ACP_EMPTY');
          }
          return;
        }
      } finally {
        stream.dispose();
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
    this.models = { models: [] };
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
        this.models = antigravityModelCatalog(await client.request('session/load', { ...config, sessionId }));
      } else {
        const result = await client.request('session/new', config);
        if (typeof result.sessionId !== 'string' || !result.sessionId || result.sessionId.length > 300) {
          throw new Error('ANTIGRAVITY_ACP_INVALID');
        }
        sessionId = result.sessionId;
        this.models = antigravityModelCatalog(result);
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
    this.active.stream?.suppress();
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
    message: code === 'ANTIGRAVITY_MODEL_UNAVAILABLE' ? '官方 CLI 当前未提供所选模型，请重新拉取模型后选择。'
      : code === 'ANTIGRAVITY_TEXT_ONLY' ? 'Antigravity 当前接入范围是单聊文字。'
      : code === 'ANTIGRAVITY_RESUME_UNAVAILABLE' ? '官方 CLI 无法续接这条会话。'
        : 'Antigravity 未能完成这一轮，请检查官方 CLI 的连接后重试。',
    stage: 'adapter' as const,
    retryable: code !== 'ANTIGRAVITY_TEXT_ONLY' && code !== 'ANTIGRAVITY_RESUME_UNAVAILABLE',
  };
}
