import {
  AGENT_PROTOCOL_VERSION,
  type PartnerEvent,
  type SendMessageCommand,
  type SendMessageReceipt,
} from '../../shared/agentProtocol';
import { ASTERIUM_USER_ID } from '../../shared/identity';
import { trimChatHistory } from '../../shared/chatHistory';
import { streamFailureEvent } from '../runtime/RunCoordinator';
import type { QQActivity } from '../../shared/qq';
import type { SingleChatMessageStore } from '../conversation/SingleChatMessageStore';
import type { StudioRuntimeCatalog } from '../studio/StudioRuntimeCatalog';
import type { RunCoordinator } from '../runtime/RunCoordinator';
import type {
  ApiSendRequest,
  LocalCliSendRequest,
} from '../ipc/runInteractionIpc';
import type { QQJob } from './QQJobStore';

export interface QQRunResult {
  state: 'completed' | 'failed' | 'cancelled' | 'uncertain';
  text: string;
  runId?: string;
}
export interface QQExecutionPort {
  launch(job: QQJob, signal: AbortSignal): Promise<QQRunResult>;
  publish(job: QQJob): Promise<void>;
}
interface Active {
  job: QQJob;
  signal: AbortSignal;
  command: SendMessageCommand;
  text: string;
  sequence: number;
  receipt?: SendMessageReceipt;
  resolve(result: QQRunResult): void;
  settled: boolean;
  queue: Promise<void>;
}
interface Options {
  messages: SingleChatMessageStore;
  catalog: StudioRuntimeCatalog;
  coordinator: RunCoordinator;
  startApi(request: ApiSendRequest): Promise<SendMessageReceipt>;
  startLocal(request: LocalCliSendRequest): Promise<SendMessageReceipt>;
  validate(job: QQJob): Promise<void>;
  state(job: QQJob, state: 'running' | 'waiting_approval'): Promise<void>;
  activity(activity: QQActivity): void;
}
export class QQRuntimeBridge implements QQExecutionPort {
  private readonly active = new Map<string, Active>();
  constructor(private readonly options: Options) {}
  owns(id: string) {
    return id.startsWith('qq:');
  }
  incoming(event: PartnerEvent) {
    const a = this.active.get(event.clientMessageId);
    if (!a) return;
    // Native transformations (including artifact registration) happen before
    // this observer. Serialize async control updates without reordering deltas.
    a.queue = a.queue
      .then(() => this.observe(event, a.command))
      .catch(() => this.fail(a.command));
  }
  async released(command: SendMessageCommand) {
    const a = this.active.get(command.clientMessageId);
    await a?.queue;
    if (a && !a.settled) this.fail(command);
  }
  private source(job: QQJob) {
    return {
      messageId: 'qq-user:' + job.id,
      authorType: 'user' as const,
      authorId: ASTERIUM_USER_ID,
      content: job.text,
      createdAt: new Date(job.createdAt).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      occurredAt: job.createdAt,
    };
  }
  async validate(command: SendMessageCommand) {
    if (!this.owns(command.clientMessageId)) return;
    const a = this.active.get(command.clientMessageId);
    if (!a || a.signal.aborted) throw Error('QQ_ACCESS_DENIED');
    await this.options.validate(a.job);
    // RunCoordinator calls this after acquiring the original conversation's
    // writer lease. Refresh queued input against the latest accepted settings
    // and history, rather than the snapshot taken before waiting for the lease.
    const source =
      command.connectionSource === 'api_partner'
        ? await this.options.messages.getConversation(command.conversationId)
        : await this.options.messages.getMetadata(command.conversationId);
    if (
      !source ||
      source.partnerId !== command.partnerId ||
      source.sessionId !== a.job.target.nativeThreadId ||
      source.isArchived ||
      source.isDisabled
    )
      throw Error('QQ_TARGET_UNAVAILABLE');
    command.execution = {
      permissionMode: source.permissionMode ?? 'manual',
      planMode: source.planMode ?? 'default',
    };
    if (command.apiContext)
      command.apiContext = {
        ...command.apiContext,
        apiSessionHistoryEnabled: source.apiSessionHistoryEnabled ?? true,
        history: trimChatHistory(
          source.messages
            .filter(
              (m) =>
                m.fallbackEligible !== false &&
                m.messageId !== this.source(a.job).messageId,
            )
            .map((m) => ({
              role:
                m.authorType === 'user'
                  ? ('user' as const)
                  : ('assistant' as const),
              content: m.content,
            })),
        ),
      };
  }
  async launch(job: QQJob, signal: AbortSignal): Promise<QQRunResult> {
    await this.options.validate(job);
    signal.throwIfAborted();
    const p = this.options.catalog.partner(job.target.partnerId);
    if (!p || p.runtime.kind === 'unsupported')
      throw Error('QQ_TARGET_UNAVAILABLE');
    const source =
      p.runtime.kind === 'api'
        ? await this.options.messages.getConversation(job.target.conversationId)
        : await this.options.messages.getMetadata(job.target.conversationId);
    if (!source) throw Error('QQ_TARGET_UNAVAILABLE');
    const command: SendMessageCommand = {
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: 'message.send',
      commandId: 'qq:' + job.id,
      clientMessageId: 'qq:' + job.id,
      partnerId: job.target.partnerId,
      conversationId: job.target.conversationId,
      connectionSource: job.target.sourceMode,
      sessionId: job.target.nativeThreadId,
      content: { type: 'text', text: job.text },
      messageId: this.source(job).messageId,
      sourceMessage: this.source(job),
      execution: {
        permissionMode: source.permissionMode ?? 'manual',
        planMode: source.planMode ?? 'default',
      },
      runtimeContext: {
        partner: {
          displayName: p.publicIdentity.displayName,
          introduction: p.publicIdentity.introduction,
          expertise: p.publicIdentity.expertise,
          mentionName: p.publicIdentity.mentionName,
          avatarAvailable: Boolean(p.publicIdentity.avatarDataUrl),
        },
        runtime: p.runtimeContext,
        user: this.options.catalog.user(),
        conversation: { title: source.title ?? '单聊' },
      },
      ...(p.runtime.kind === 'api'
        ? {
            apiContext: {
              apiSessionHistoryEnabled: source.apiSessionHistoryEnabled ?? true,
              history: trimChatHistory(
                source.messages
                  .filter(
                    (m) =>
                      m.fallbackEligible !== false &&
                      m.messageId !== this.source(job).messageId,
                  )
                  .map((m) => ({
                    role:
                      m.authorType === 'user'
                        ? ('user' as const)
                        : ('assistant' as const),
                    content: m.content,
                  })),
              ),
            },
          }
        : {}),
    };
    let resolve!: (r: QQRunResult) => void;
    const completion = new Promise<QQRunResult>((r) => {
      resolve = r;
    });
    const a: Active = {
      job,
      command,
      signal,
      text: '',
      sequence: 0,
      resolve,
      settled: false,
      queue: Promise.resolve(),
    };
    this.active.set(command.clientMessageId, a);
    const stop = () => {
      if (!a.settled && a.receipt)
        this.options.activity({
          jobId: job.id,
          target: job.target,
          source: this.source(job),
          event: {
            ...streamFailureEvent({
              command,
              receipt: a.receipt,
              lastSequence: a.sequence,
            }),
            type: 'run.cancelled',
            reason: 'QQ 本轮已停止接收，执行结果待确认。',
          },
        });
      if (!a.settled) {
        a.settled = true;
        resolve({ state: 'uncertain', text: a.text, runId: a.receipt?.runId });
      }
      if (a.receipt)
        void this.options.coordinator
          .cancel({
            ...command,
            type: 'run.cancel',
            commandId: 'qq-cancel:' + job.id,
            runId: a.receipt.runId,
            sessionId: a.receipt.sessionId,
            reason: 'QQ 任务已停止',
          })
          .catch(() => undefined);
    };
    signal.addEventListener('abort', stop, { once: true });
    try {
      a.receipt =
        p.runtime.kind === 'api'
          ? await this.options.startApi({
              connection: p.runtime.connection,
              command,
            })
          : await this.options.startLocal({
              command,
              adapterType: p.runtime.adapterType,
              partnerId: p.partnerId,
              partnerRootGrantId: p.runtime.partnerRootGrantId,
              workspaceGrantIds: p.runtime.workspaceGrantIds,
              codexRuntimeId: p.runtime.codexRuntimeId,
              codexRuntimeEnvironment: p.runtime.codexRuntimeEnvironment,
            });
      if (signal.aborted) stop();
      return await completion;
    } catch {
      return { state: 'uncertain', text: a.text, runId: a.receipt?.runId };
    } finally {
      signal.removeEventListener('abort', stop);
      this.active.delete(command.clientMessageId);
    }
  }
  async observe(event: PartnerEvent, command: SendMessageCommand) {
    const a = this.active.get(command.clientMessageId);
    if (!a || a.settled) return;
    if (
      event.partnerId !== a.job.target.partnerId ||
      event.clientMessageId !== command.clientMessageId ||
      (event.route && event.route.scope !== 'single') ||
      event.conversationId !== a.job.target.conversationId ||
      event.sessionId !== a.job.target.nativeThreadId ||
      event.connectionSource !== a.job.target.sourceMode ||
      (a.receipt && a.receipt.runId !== event.runId)
    )
      throw Error('QQ_ACCESS_DENIED');
    if (event.sequence <= a.sequence) return;
    a.sequence = event.sequence;
    if (event.type === 'text.delta') {
      if (a.text.length + event.text.length > 100_000)
        throw Error('QQ_MESSAGE_TOO_LARGE');
      a.text += event.text;
    }
    if (event.type === 'session.bound')
      a.receipt = { runId: event.runId, sessionId: event.sessionId };
    if (
      event.type === 'authorization.requested' ||
      event.type === 'user_input.requested'
    )
      await this.options.state(a.job, 'waiting_approval');
    if (
      event.type === 'message.accepted' ||
      event.type === 'authorization.resolved' ||
      event.type === 'user_input.resolved'
    )
      await this.options.state(a.job, 'running');
    this.options.activity({
      jobId: a.job.id,
      target: a.job.target,
      source: this.source(a.job),
      event,
    });
    if (
      event.type === 'run.completed' ||
      event.type === 'run.failed' ||
      event.type === 'run.cancelled'
    ) {
      a.settled = true;
      a.resolve({
        state:
          event.type === 'run.completed'
            ? 'completed'
            : event.type === 'run.failed'
              ? 'failed'
              : 'cancelled',
        text: a.text,
        runId: event.runId,
      });
    }
  }
  fail(command: Pick<SendMessageCommand, 'clientMessageId'>) {
    const a = this.active.get(command.clientMessageId);
    if (!a || a.settled) return;
    if (a.receipt)
      this.options.activity({
        jobId: a.job.id,
        target: a.job.target,
        source: this.source(a.job),
        event: streamFailureEvent({
          command: a.command,
          receipt: a.receipt,
          lastSequence: a.sequence,
        }),
      });
    a.settled = true;
    a.resolve({ state: 'uncertain', text: a.text, runId: a.receipt?.runId });
    if (a.receipt)
      void this.options.coordinator
        .cancel({
          ...a.command,
          type: 'run.cancel',
          commandId: 'qq-failed:' + a.job.id,
          runId: a.receipt.runId,
          sessionId: a.receipt.sessionId,
          reason: 'QQ 运行状态不明确，停止继续接收。',
        })
        .catch(() => undefined);
  }
  async publish(job: QQJob) {
    await this.options.validate(job);
    if (!job.result || !job.runId) throw Error('QQ_EMPTY_RESULT');
    await this.options.messages.upsertMessage(
      job.target.conversationId,
      job.target.partnerId,
      {
        messageId: 'assistant-' + job.runId,
        channelJobId: job.id,
        authorType: 'partner',
        authorId: job.target.partnerId,
        content: job.result,
        createdAt: new Date(job.createdAt).toLocaleTimeString('zh-CN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        occurredAt: job.createdAt,
        completedAt: new Date().toISOString(),
        fallbackEligible: true,
      },
      job.target.nativeThreadId,
    );
  }
}
