import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { AGENT_PROTOCOL_VERSION, type AdapterEventBase, type CancelRunCommand, type PartnerEvent, type ResolveAuthorizationCommand, type SendMessageCommand } from '../../shared/agentProtocol';
import type { PartnerAdapter } from './PartnerAdapter';
import { AntigravityAcpClient, record } from './AntigravityAcpClient';
import { antigravityModelCatalog } from './antigravityModels';
import type { AntigravityModelCatalog } from '../../shared/antigravityModels';
import { AntigravityTurnStream } from './AntigravityTurnStream';

import { AntigravityPermissions } from './AntigravityPermissions';
import { AntigravityNativeEvents } from './AntigravityNativeEvents';
import { antigravityPrompt, type AntigravityAttachmentResolver } from './AntigravityAttachments';
import { AntigravityFileResults } from './AntigravityFileResults';
import { AntigravityPermissionPolicy, antigravityPermissionProfile } from './AntigravityPermissionPolicy';
import type { PermissionMode } from '../../shared/agentProtocol';

interface ActiveTurn {
  runId: string;
  cancelled: boolean;
  timer?: NodeJS.Timeout;
  stream?: AntigravityTurnStream;
  permissions?: AntigravityPermissions;
}

type AntigravityPhase = 'connect' | 'initialize' | 'session/new' | 'session/load' | 'session/set_config_option' | 'session/set_model' | 'attachments' | 'session/prompt';
// Native session setup includes extension discovery. It is separate from both
// the short protocol handshake and the unbounded, user-cancellable prompt.
const SESSION_SETUP_TIMEOUT = 60_000;

export class AntigravityAdapter implements PartnerAdapter {
  readonly connectionSource = 'local_cli' as const;
  readonly capabilities = {
    streamingText: true, cancellation: true, sessionResume: false, toolEvents: true,
    fileEvents: true, authorizationBridge: true, nativeAuthorizationOptions: true, startFailureEvents: true, extensions: [],
  };

  private client?: AntigravityAcpClient;
  private sessionId?: string;
  private models: AntigravityModelCatalog = { models: [] };
  private imageSupported = false;
  private permissionPolicy?: AntigravityPermissionPolicy;
  private permissionProfile?: ReturnType<typeof antigravityPermissionProfile>;
  private active?: ActiveTurn;

  constructor(
    private readonly executable: string,
    private readonly cwd: string,
    private readonly dataDirectory?: string,
    private readonly proxy?: string,
    private readonly resolveAttachment?: AntigravityAttachmentResolver,
    private readonly protectedRoots: readonly string[] = [],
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
    let phase: AntigravityPhase = 'connect';
    try {
      if (this.active) throw new Error('ANTIGRAVITY_ACP_BUSY');
      if (command.contextHandoff || command.forkFromTurnId || (command.route && command.route.scope !== 'single')) {
        throw new Error('ANTIGRAVITY_TEXT_ONLY');
      }
      active = { runId, cancelled: false };
      this.active = active;
      const permissionMode = command.execution?.permissionMode ?? 'manual';
      client = await this.connect(command.sessionId, permissionMode, next => { phase = next; });
      sessionId = this.sessionId!;
      yield event({ type: 'session.bound', isNew: !command.sessionId,
        nativePermissionModes: this.permissionPolicy!.available(),
        ...(this.models.currentModel ? { model: this.models.currentModel, modelSource: 'runtime' as const } : {}),
      });
      if (active.cancelled) {
        yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
        return;
      }
      phase = 'session/set_config_option';
      try { await this.permissionPolicy!.apply(client, sessionId, permissionMode); }
      catch (error) { client.close(); throw error; }
      if (active.cancelled) {
        yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
        return;
      }
      phase = 'session/set_model';
      const selected = command.execution?.antigravityModel?.model;
      if (selected) {
        if (!this.models.models.some(item => item.model === selected)) throw new Error('ANTIGRAVITY_MODEL_UNAVAILABLE');
        if (selected !== this.models.currentModel) {
          phase = 'session/set_model';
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
      phase = 'attachments';
      const prompt = await antigravityPrompt(command, this.imageSupported, this.resolveAttachment);
      if (active.cancelled) {
        yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
        return;
      }
      const stream = new AntigravityTurnStream(error => client?.close(error));
      active.stream = stream;
      const nativeEvents = new AntigravityNativeEvents();
      const files = new AntigravityFileResults(this.cwd, this.protectedRoots);
      const permissions = new AntigravityPermissions(command, runId, sessionId, value => stream.control(value));
      active.permissions = permissions;
      client.onRequest = (method, params) => {
        if (method === 'session/request_permission') return permissions.request(params);
        return Promise.reject(new Error('METHOD_UNAVAILABLE'));
      };
      client.onClose = () => permissions.close();
      let outputLength = 0;
      let verificationRequired = false;
      let reasoningId: string | undefined;
      let reasoningTruncated = false;
      client.onUpdate = params => {
        const update = record(params.update);
        if (params.sessionId !== sessionId || !update) return;
        files.update(update);
        for (const value of nativeEvents.update(update)) stream.control(value);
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
        phase = 'session/prompt';
        void client.request('session/prompt', {
          sessionId, prompt,
        }, 0).then(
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
            if (chunk.kind === 'event') { yield event(chunk.event); continue; }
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
          } else {
            let produced = false;
            for await (const file of files.finish()) {
              if (active.cancelled) break;
              produced ||= file.type === 'file.produced';
              yield event(file);
            }
            if (active.cancelled) { yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' }); return; }
            if (!outputLength && !produced) throw new Error(permissions.denied ? 'ANTIGRAVITY_PERMISSION_DENIED' : 'ANTIGRAVITY_ACP_EMPTY');
            yield event({ type: 'run.completed', finishReason: 'end_turn' });
          }
          return;
        }
      } finally {
        permissions.close();
        stream.dispose();
      }
    } catch (error) {
      if (active?.cancelled) yield event({ type: 'run.cancelled', reason: 'Antigravity 对话已停止。' });
      else yield event({ type: 'run.failed', error: antigravityError(error, phase) });
    } finally {
      if (active) {
        if (client) { client.onUpdate = undefined; client.onRequest = undefined; client.onClose = undefined; }
        clearTimeout(active.timer);
        this.active = undefined;
      }
    }
  }

  private async connect(sessionId: string | undefined, mode: PermissionMode, observePhase: (phase: AntigravityPhase) => void) {
    const profile = antigravityPermissionProfile(mode);
    if (this.client && !this.client.closed && this.sessionId && this.sessionId === sessionId && this.permissionProfile === profile) return this.client;
    this.client?.close();
    this.sessionId = undefined;
    this.models = { models: [] };
    if (this.dataDirectory) await mkdir(this.dataDirectory, { recursive: true });
    const initialization = {
      protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'Asterium', version: '1.0.0' },
    };
    // Probe under the old policy before lifting restrictions on this connection only.
    const probe = new AntigravityAcpClient(this.executable, this.cwd, this.dataDirectory, this.proxy);
    this.client = probe;
    observePhase('initialize');
    try {
      if (!supportsNativeBridge(await probe.request('initialize', initialization))) throw new Error('ANTIGRAVITY_NATIVE_BRIDGE_UNAVAILABLE');
    } finally { probe.close(); }
    const client = new AntigravityAcpClient(this.executable, this.cwd, this.dataDirectory, this.proxy, true, mode);
    this.client = client;
    try {
      observePhase('initialize');
      const init = await client.request('initialize', initialization);
      if (!supportsNativeBridge(init)) throw new Error('ANTIGRAVITY_NATIVE_BRIDGE_UNAVAILABLE');
      this.imageSupported = record(record(init.agentCapabilities)?.promptCapabilities)?.image === true;
      const config = { cwd: this.cwd, mcpServers: [] };
      if (sessionId) {
        if (record(init.agentCapabilities)?.loadSession !== true) throw new Error('ANTIGRAVITY_RESUME_UNAVAILABLE');
        observePhase('session/load');
        const result = await client.request('session/load', { ...config, sessionId }, SESSION_SETUP_TIMEOUT);
        this.models = antigravityModelCatalog(result);
        this.permissionPolicy = new AntigravityPermissionPolicy(result);
      } else {
        observePhase('session/new');
        const result = await client.request('session/new', config, SESSION_SETUP_TIMEOUT);
        if (typeof result.sessionId !== 'string' || !result.sessionId || result.sessionId.length > 300) {
          throw new Error('ANTIGRAVITY_ACP_INVALID');
        }
        sessionId = result.sessionId;
        this.models = antigravityModelCatalog(result);
        this.permissionPolicy = new AntigravityPermissionPolicy(result);
      }
      this.sessionId = sessionId;
      this.permissionProfile = profile;
      return client;
    } catch (error) {
      client.close();
      throw error;
    }
  }

  async cancel(command: CancelRunCommand) {
    if (!this.active || this.active.runId !== command.runId) return;
    const client = this.client;
    this.active.cancelled = true;
    this.active.permissions?.close();
    this.active.stream?.suppress();
    if (!client || !this.sessionId) { client?.close(); return; }
    client.notify('session/cancel', { sessionId: this.sessionId });
    this.active.timer ??= setTimeout(() => client.close(), 2500);
  }

  // eslint-disable-next-line require-yield -- Unsupported resume rejects when the adapter's async iterator is consumed.
  async *resumeSession(): AsyncIterable<PartnerEvent> {
    throw new Error('ANTIGRAVITY_RESUME_UNAVAILABLE');
  }

  async resolveAuthorization(command: ResolveAuthorizationCommand) {
    if (!this.active?.permissions || this.active.cancelled || this.client?.closed) throw new Error('AUTHORIZATION_NOT_PENDING');
    this.active.permissions.resolve(command);
  }

  async dispose() {
    this.client?.close();
  }
}

function supportsNativeBridge(init: Record<string, unknown>) {
  // Permission requests are a core ACP v1 method, not a separately advertised flag.
  return init.protocolVersion === 1 && /antigravity/i.test(String(record(init.agentInfo)?.name))
    && Boolean(record(init.agentCapabilities));
}

function antigravityError(error: unknown, phase: AntigravityPhase) {
  const code = error instanceof Error ? error.message : '';
  if (phase === 'session/set_config_option') return {
    code: 'ANTIGRAVITY_PERMISSION_MODE_FAILED', message: '官方 CLI 未能确认所选权限模式，本轮尚未发送。请换用可用档位或检查官方连接后重试。', stage: 'authorization' as const, retryable: true,
    technicalDetail: /^ANTIGRAVITY_[A-Z_]{1,80}$/.test(code) ? code : 'ANTIGRAVITY_PERMISSION_MODE_UNCONFIRMED',
  };
  if (code.startsWith('ATTACHMENT_') || code === 'ANTIGRAVITY_IMAGE_UNAVAILABLE' || code === 'PROFILE_DATA_ACCESS_DENIED') return {
    code, message: code === 'ANTIGRAVITY_IMAGE_UNAVAILABLE' ? '当前官方 ACP 连接未报告图片输入能力，本轮没有发送。'
      : code === 'ATTACHMENT_TOO_LARGE' ? '附件超过 20 MB，请缩小文件后重试。'
      : '附件不存在、已变化或不属于本次发送，请重新选择后重试。', stage: 'adapter' as const, retryable: true,
  };
  if (code === 'ANTIGRAVITY_VERIFICATION_REQUIRED') return {
    code, message: 'Google 要求验证账号。请在官方 Antigravity App 完成验证，再回来重试。', stage: 'authorization' as const, retryable: true,
  };
  if (code === 'ANTIGRAVITY_LOGIN_REQUIRED') return {
    code, message: '请先用官方 agy 登录个人 Google 账号，再回来重试。', stage: 'authorization' as const, retryable: true,
  };
  if (code === 'ANTIGRAVITY_QUOTA_UNAVAILABLE') return {
    code, message: 'Antigravity 暂无可用额度，请在官方 CLI 查询用量。', stage: 'transport' as const, retryable: true,
  };
  if (code === 'ANTIGRAVITY_PERMISSION_DENIED' || code === 'ANTIGRAVITY_ACP_EMPTY') return {
    code, message: code === 'ANTIGRAVITY_PERMISSION_DENIED' ? '本轮原生操作未获授权，请查看审批或官方权限规则。' : 'Antigravity 本轮结束但没有返回文字。消息没有自动重发。',
    stage: 'adapter' as const, retryable: true,
  };
  return {
    code: 'ANTIGRAVITY_CHAT_FAILED',
    technicalDetail: `${/^ANTIGRAVITY_[A-Z_]{1,80}$/.test(code) ? code : 'ANTIGRAVITY_ACP_UNKNOWN'} · ${phase}`,
    message: code === 'ANTIGRAVITY_MODEL_UNAVAILABLE' ? '官方 CLI 当前未提供所选模型，请重新打开模型选择框后选择。'
      : code === 'ANTIGRAVITY_ACP_TIMEOUT' && phase !== 'session/prompt' ? 'Antigravity 建立会话超时，本轮尚未提交给模型。请检查官方连接后手动重试。'
      : code === 'ANTIGRAVITY_TEXT_ONLY' ? 'Antigravity 当前仅支持单聊，尚未接入群聊、上下文交接与分支。'
      : code === 'ANTIGRAVITY_RESUME_UNAVAILABLE' ? '官方 CLI 无法续接这条会话。'
        : 'Antigravity 未能完成这一轮，请检查官方 CLI 的连接后重试。',
    stage: 'adapter' as const,
    retryable: code !== 'ANTIGRAVITY_TEXT_ONLY' && code !== 'ANTIGRAVITY_RESUME_UNAVAILABLE',
  };
}
