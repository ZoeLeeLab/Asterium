import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { z } from 'zod';
import { automationToolSchema } from '../../shared/automationTool';
import type { AutomationAgentTools } from '../automation/AutomationAgentTools';
import type { ExistingThreadReplyEvent, SendMessageCommand } from '../../shared/agentProtocol';
import { MAX_MESSAGE_ATTACHMENT_BYTES } from '../../shared/agentProtocol';
import type { StudioMcpCredential } from '../../shared/studioMcp';
import type { SingleChatHistoryStore } from '../conversation/SingleChatHistoryStore';
import type { SingleChatMessageStore } from '../conversation/SingleChatMessageStore';
import type { ArtifactRegistry } from '../security/ArtifactRegistry';
import type { StudioRuntimeCatalog } from '../studio/StudioRuntimeCatalog';
import type { createDelegationToolHandler } from './DelegationToolHandler';
import type { PartnerDelegation } from './PartnerDelegation';

export const EXTERNAL_PARTNER_TOOLS_PATH = '/partner-tools';
const sourceTurnTimeoutMs = 3 * 60_000;
const requestId = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/);
const toolRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('automation'), input: automationToolSchema }).strict(),
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('submit'), requestId, tasks: z.array(z.object({
    targetPartnerId: z.string().min(1).max(200),
    instruction: z.string().trim().min(1).max(8_000),
  }).strict()).min(1).max(3) }).strict(),
  z.object({ action: z.literal('result'), batchId: z.uuid() }).strict(),
]);
const filename = z.string().trim().min(1).max(180).refine(name => name !== '.' && name !== '..'
  && !/[<>:"/\\|?*]/.test(name)
  && ![...name].some(character => character.charCodeAt(0) < 32));

export class ExternalPartnerToolError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

interface Dependencies {
  history: Pick<SingleChatHistoryStore, 'readMetadata' | 'readPage' | 'upsertManagedMessage'>;
  messages: Pick<SingleChatMessageStore, 'listMetadata'>;
  artifacts: Pick<ArtifactRegistry, 'register' | 'inspect'>;
  catalog: Pick<StudioRuntimeCatalog, 'allPartners'>;
  automationEnabled?(): Promise<boolean>;
  currentThread(partnerId: string): string | undefined;
  withAuthority?<T>(operation: () => Promise<T>): Promise<T>;
  delegation: Pick<PartnerDelegation, 'list'>;
  toolsFor: ReturnType<typeof createDelegationToolHandler>;
  emit(event: ExistingThreadReplyEvent): void;
}

interface SourceTurn {
  command: SendMessageCommand;
  signal: AbortSignal;
  end(): void;
  requestId?: string;
}

export class ExternalPartnerTools {
  automation?: Pick<AutomationAgentTools, 'call'>;
  private readonly sourceTurns = new Map<string, SourceTurn>();

  constructor(private readonly deps: Dependencies) {}

  dispose() { for (const turn of this.sourceTurns.values()) turn.end(); }

  observeUserTurn(command: SendMessageCommand, threadId: string, state: 'accepted' | 'ended') {
    const current = this.sourceTurns.get(command.conversationId);
    if (state === 'ended') {
      if (current?.command.clientMessageId === command.clientMessageId) current.end();
      return;
    }
    if (command.sourceMessage?.authorType !== 'user' || command.sessionId !== threadId
      || (command.route && command.route.scope !== 'single') || current?.command.clientMessageId === command.clientMessageId) return;
    current?.end();
    const controller = new AbortController();
    const end = () => {
      clearTimeout(timer);
      this.sourceTurns.delete(command.conversationId);
      controller.abort();
    };
    const timer = setTimeout(end, sourceTurnTimeoutMs);
    timer.unref();
    this.sourceTurns.set(command.conversationId, { command, signal: controller.signal, end });
  }

  async bind(partnerId: string) {
    const threadId = this.deps.currentThread(partnerId);
    if (!threadId) throw new Error('PARTNER_TOOLS_BINDING_UNAVAILABLE');
    const candidates = (await this.deps.messages.listMetadata()).filter(item => item.partnerId === partnerId
      && item.sessionId === threadId && !item.isArchived && !item.isDisabled);
    if (!candidates.length) throw new Error('PARTNER_TOOLS_BINDING_UNAVAILABLE');
    if (candidates.length === 1) return { conversationId: candidates[0].conversationId, threadId };
    const primary = (await Promise.all(candidates.map(item => this.deps.history.readMetadata(item.conversationId))))
      .filter(item => item?.isPrimaryThread);
    if (primary.length !== 1 || !primary[0]) throw new Error('PARTNER_TOOLS_BINDING_UNAVAILABLE');
    return { conversationId: primary[0].id, threadId };
  }

  async handle(request: IncomingMessage, identity: StudioMcpCredential, validateCredential: () => Promise<unknown>, signal?: AbortSignal) {
    const binding = await this.binding(identity);
    const type = request.headers['content-type']?.split(';', 1)[0];
    if (type === 'application/octet-stream') {
      const nameHeader = request.headers['x-asterium-file-name'];
      const id = requestId.safeParse(request.headers['x-asterium-request-id']);
      const name = filename.safeParse(typeof nameHeader === 'string' && /^[a-zA-Z0-9_-]{1,1024}$/.test(nameHeader)
        ? Buffer.from(nameHeader, 'base64url').toString('utf8') : '');
      if (!id.success || !name.success) throw new ExternalPartnerToolError(400, 'PARTNER_TOOLS_INVALID_FILE');
      const bytes = await readBody(request, MAX_MESSAGE_ATTACHMENT_BYTES);
      if (!bytes.length) throw new ExternalPartnerToolError(400, 'PARTNER_TOOLS_INVALID_FILE');
      await validateCredential();
      const finish = async () => {
        await validateCredential();
        const current = await this.binding(identity);
        if (current.threadId !== binding.threadId) throw new ExternalPartnerToolError(409, 'PARTNER_TOOLS_BINDING_CHANGED');
        return this.deliver(identity.partnerId, binding, id.data, name.data, bytes, async () => {
          await validateCredential();
          const latest = await this.binding(identity);
          if (latest.threadId !== binding.threadId) throw new ExternalPartnerToolError(409, 'PARTNER_TOOLS_BINDING_CHANGED');
        });
      };
      return this.deps.withAuthority ? this.deps.withAuthority(finish) : finish();
    }
    if (type !== 'application/json') throw new ExternalPartnerToolError(415, 'PARTNER_TOOLS_CONTENT_TYPE');
    const raw = await readBody(request, 128 * 1024);
    let input: unknown;
    try { input = JSON.parse(raw.toString('utf8')); } catch { throw new ExternalPartnerToolError(400, 'PARTNER_TOOLS_INVALID_TASK'); }
    const parsed = toolRequest.safeParse(input);
    if (!parsed.success) throw new ExternalPartnerToolError(400, 'PARTNER_TOOLS_INVALID_TASK');
    const { data } = parsed;
    const revalidate = async () => {
      await validateCredential();
      if ((await this.binding(identity)).threadId !== binding.threadId) throw new ExternalPartnerToolError(409, 'PARTNER_TOOLS_BINDING_CHANGED');
      if (data.action === 'automation') {
        if (!await this.deps.automationEnabled?.()) throw new ExternalPartnerToolError(403, 'AUTOMATION_EXTERNAL_DISABLED');
        signal?.throwIfAborted();
      }
    };
    if (data.action === 'automation') {
      if (!this.automation) throw new ExternalPartnerToolError(403, 'AUTOMATION_EXTERNAL_DISABLED');
      try {
        // The shared tool checks authority before reading and again after user confirmation.
        const result = await this.automation.call(data.input, { partnerId: identity.partnerId, automatic: false, revalidate, signal });
        if (data.input.action === 'list') await revalidate();
        return JSON.parse(result) as object;
      } catch (error) {
        if (error instanceof ExternalPartnerToolError) throw error;
        if (error instanceof Error && /^AUTOMATION_[A-Z_]+$/.test(error.message)) throw new ExternalPartnerToolError(400, error.message);
        throw new ExternalPartnerToolError(400, 'PARTNER_TOOLS_INVALID_TASK');
      }
    }
    await revalidate();
    const partners = this.deps.catalog.allPartners().filter(partner => partner.partnerId !== identity.partnerId
      && partner.available && partner.sourceMode !== 'existing_thread');
    if (data.action === 'list') return { partners: partners.map(partner => ({ id: partner.partnerId, name: partner.publicIdentity.displayName })) };
    if (data.action === 'result') {
      const batch = (await this.deps.delegation.list(binding.conversationId))
        .find(item => item.id === data.batchId && item.partnerId === identity.partnerId);
      if (!batch) throw new ExternalPartnerToolError(404, 'PARTNER_TOOLS_TASK_NOT_FOUND');
      return { id: batch.id, tasks: batch.tasks.map(({ id, targetPartnerId, status, result, reason }) => ({ id, targetPartnerId, status, result, reason })) };
    }
    const turn = this.sourceTurns.get(binding.conversationId);
    const command = turn?.command;
    const sourceMessage = command?.sourceMessage;
    if (!turn || !command || !sourceMessage || command.partnerId !== identity.partnerId || command.sessionId !== binding.threadId) {
      throw new ExternalPartnerToolError(409, 'PARTNER_TOOLS_ACTIVE_USER_TURN_REQUIRED');
    }
    const source = await this.deps.history.readPage({ conversationId: binding.conversationId });
    if (turn.signal.aborted || !source?.messages.some(message => message.id === sourceMessage.messageId
      && message.authorId === sourceMessage.authorId)) {
      throw new ExternalPartnerToolError(409, 'PARTNER_TOOLS_ACTIVE_USER_TURN_REQUIRED');
    }
    if (data.tasks.some(task => !partners.some(partner => partner.partnerId === task.targetPartnerId))) {
      throw new ExternalPartnerToolError(400, 'PARTNER_TOOLS_TARGET_UNAVAILABLE');
    }
    if (turn.requestId && turn.requestId !== data.requestId) {
      throw new ExternalPartnerToolError(409, 'PARTNER_TOOLS_TURN_ALREADY_DELEGATED');
    }
    turn.requestId = data.requestId;
    const delegated = await this.deps.toolsFor(command)('delegate_tasks', {
      tasks: data.tasks.map(task => ({ ...task, access: 'read' })),
    }, AbortSignal.any([turn.signal, AbortSignal.timeout(10_000)]), 'external:' + data.requestId);
    return JSON.parse(delegated) as object;
  }

  private async binding(identity: StudioMcpCredential) {
    const binding = identity.singleChat;
    const current = binding && await this.deps.history.readMetadata(binding.conversationId);
    // A credential identifies one partner and one desktop conversation. The
    // original thread is a creation-time snapshot, not a permanent destination.
    // Only follow a thread already agreed by the conversation and its live host.
    if (!binding || !current || current.partnerId !== identity.partnerId || !current.sessionId
      || current.isArchived || current.isDisabled || this.deps.currentThread(identity.partnerId) !== current.sessionId) {
      throw new ExternalPartnerToolError(409, 'PARTNER_TOOLS_BINDING_CHANGED');
    }
    return { conversationId: binding.conversationId, threadId: current.sessionId };
  }

  private async deliver(partnerId: string, binding: NonNullable<StudioMcpCredential['singleChat']>, request: string, name: string, bytes: Buffer, validate: () => Promise<void>) {
    const { conversationId, threadId } = binding;
    const hash = createHash('sha256').update(JSON.stringify([partnerId, conversationId, threadId, request, name])).update(bytes).digest('hex');
    const id = 'partner-file-' + hash;
    const prior = await this.deps.artifacts.inspect(id).catch(() => undefined);
    const artifact = prior?.availability === 'available' ? prior : await this.deps.artifacts.register(
      { kind: 'content', transport: 'base64', value: bytes.toString('base64') },
      { id, name, partnerId, conversationId, sessionId: threadId, method: 'deliver_tool' },
    );
    const file = { id, name: artifact.name, mediaType: artifact.mediaType ?? 'application/octet-stream', sizeBytes: bytes.length };
    const event: ExistingThreadReplyEvent = {
      type: 'existing_thread.reply', partnerId, conversationId, threadId, eventId: id,
      occurredAt: artifact.createdAt, text: '', file,
    };
    await validate();
    const saved = await this.deps.history.upsertManagedMessage(conversationId, partnerId, {
      id: 'cyberboss-reply:' + threadId + ':' + id, authorId: partnerId, occurredAt: event.occurredAt,
      createdAt: new Date(event.occurredAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
      content: '', timeline: [{ id, sequence: 1, kind: 'file', artifactId: id, name: file.name,
        state: 'success', mediaType: file.mediaType, sizeBytes: file.sizeBytes, summary: '产出文件：' + file.name }],
    }, threadId);
    if (!saved) throw new ExternalPartnerToolError(409, 'PARTNER_TOOLS_BINDING_CHANGED');
    this.deps.emit(event);
    return file;
  }
}

async function readBody(request: IncomingMessage, limit: number) {
  if (Number(request.headers['content-length']) > limit) throw new ExternalPartnerToolError(413, 'PARTNER_TOOLS_FILE_TOO_LARGE');
  const chunks: Buffer[] = [];
  let total = 0;
  // Keep the socket writable when rejecting an oversized chunked body.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > limit) throw new ExternalPartnerToolError(413, 'PARTNER_TOOLS_FILE_TOO_LARGE');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, total);
}
