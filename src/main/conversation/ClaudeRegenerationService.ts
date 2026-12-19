import { randomUUID } from 'node:crypto';
import type { PartnerEvent, SendMessageCommand } from '../../shared/agentProtocol';
import { isAsteriumUser } from '../../shared/identity';
import type { NativeThreadBinding } from '../../shared/studioRuntime';
import type { NativeThreadBindingStore } from '../studio/NativeThreadBindingStore';
import type { SingleChatHistoryStore } from './SingleChatHistoryStore';
import { prepareClaudeRegeneration, setClaudeRegeneration } from '../adapters/ClaudeRegenerationNative';

interface Dependencies {
  bindings: NativeThreadBindingStore; history: SingleChatHistoryStore;
  isDeleted(id: string): Promise<boolean>; isClaude(partnerId: string): Promise<boolean>;
  prepareNative?: typeof prepareClaudeRegeneration;
}

/** Owns CLI regeneration intent, native provenance and durable failure compensation. */
export class ClaudeRegenerationService {
  private readonly active = new Map<string, string>();
  private recovering?: Promise<boolean>;
  constructor(private readonly options: Dependencies) {}
  async prepare(command: SendMessageCommand, revalidate: () => Promise<void>) {
    const intent = command.claudeRegenerate;
    if (!intent) return;
    const { history, bindings } = this.options;
    const metadata = await history.readMetadata(command.conversationId), binding = await bindings.getForScope(command.partnerId, 'single', command.conversationId);
    if (command.connectionSource !== 'local_cli' || command.route || command.codexRegenerate || command.forkFromTurnId || command.contextHandoff || !command.sessionId
      || !command.messageId || !command.sourceMessage || command.sourceMessage.messageId !== command.messageId
      || command.sourceMessage.authorType !== 'user' || !isAsteriumUser(command.sourceMessage.authorId)
      || metadata?.partnerId !== command.partnerId || metadata.sessionId !== command.sessionId || metadata.isArchived || metadata.isDisabled
      || binding?.state !== 'active' || binding.nativeThreadId !== command.sessionId || binding.claudeRegeneration
      || !await this.options.isClaude(command.partnerId) || await this.options.isDeleted(command.conversationId)) throw new Error('CLAUDE_REGENERATION_BINDING_CHANGED');
    const page = await history.readPage({ conversationId: command.conversationId });
    const messages = page?.messages ?? [], last = [...messages].reverse().find(message => isAsteriumUser(message.authorId));
    const assistant = [...messages].reverse().find(message => !isAsteriumUser(message.authorId));
    if (!last || last.id !== command.messageId || last.isGuidance || assistant?.runId !== intent.runId || assistant.authorId !== command.partnerId
      || command.sourceMessage.content !== (intent.replacementText ?? last.content)
      || messages.indexOf(assistant) < messages.indexOf(last)) throw new Error('CLAUDE_REGENERATION_TURN_CHANGED');
    const plan = await (this.options.prepareNative ?? prepareClaudeRegeneration)({ sessionId: command.sessionId, expectedText: last.content,
      expectedReply: assistant.content, replacementText: intent.replacementText,
      sessionFilePath: binding.importedLocalSession?.sessionFilePath });
    if (!plan.beforeId) throw new Error('CLAUDE_REGENERATION_FIRST_TURN_UNSUPPORTED');
    await revalidate();
    const next = randomUUID(), previous = command.sessionId;
    await bindings.beginClaudeRegeneration(binding.bindingId, previous, next, { clientMessageId: command.clientMessageId, turnId: intent.runId,
      source: command.sourceMessage, assistantMessageIds: messages.slice(messages.indexOf(last) + 1).filter(message => !isAsteriumUser(message.authorId)).map(message => message.id) });
    this.active.set(command.clientMessageId, binding.bindingId);
    try {
      await history.setClaudeRegenerationSession(command.partnerId, command.conversationId, [previous], next);
      command.sessionId = next; setClaudeRegeneration(command, plan);
    } catch (error) { await this.fail(command); throw error; }
  }
  async observe(event: PartnerEvent, command: SendMessageCommand) {
    const id = this.active.get(command.clientMessageId);
    if (!id) return;
    if (event.type === 'run.failed' || event.type === 'run.cancelled') return this.fail(command);
    if (event.type !== 'run.completed') return;
    const binding = await this.options.bindings.getForScope(command.partnerId, 'single', command.conversationId);
    if (binding?.bindingId !== id || binding.nativeThreadId !== event.sessionId) throw new Error('CLAUDE_REGENERATION_BINDING_CHANGED');
    const completed = await this.options.bindings.completeClaudeRegeneration(id, command.clientMessageId);
    try { await this.commit(completed!); } catch { console.error('CLAUDE_REGENERATION_COMMIT_RECOVERY_REQUIRED'); }
    finally { this.active.delete(command.clientMessageId); }
  }
  async fail(command: SendMessageCommand) {
    const id = this.active.get(command.clientMessageId);
    if (!id) return;
    try { await this.restore(id, command.clientMessageId, command.conversationId); } catch { console.error('CLAUDE_REGENERATION_ROLLBACK_RECOVERY_REQUIRED'); }
    finally { this.active.delete(command.clientMessageId); }
  }
  recover() {
    return this.recovering ??= this.recoverPending().finally(() => { this.recovering = undefined; });
  }
  private async recoverPending() {
    let changed = false;
    for (const binding of await this.options.bindings.pendingClaudeRegenerations()) {
      const pending = binding.claudeRegeneration!;
      if (this.active.has(pending.clientMessageId)) continue;
      if (pending.phase === 'completed') await this.commit(binding); else await this.restore(binding.bindingId, pending.clientMessageId, binding.conversationId);
      changed = true;
    }
    return changed;
  }
  private async restore(id: string, owner: string, conversationId: string) {
    if (await this.options.isDeleted(conversationId)) { await this.options.bindings.finishClaudeRegeneration(id, owner); return; }
    const binding = await this.options.bindings.rollbackClaudeRegeneration(id, owner);
    if (!binding) return;
    const pending = binding.claudeRegeneration!;
    if (!await this.options.isDeleted(binding.conversationId)) await this.options.history.setClaudeRegenerationSession(binding.partnerId,
      binding.conversationId, [pending.fromThreadId, pending.toThreadId], pending.fromThreadId, undefined, true);
    await this.options.bindings.finishClaudeRegeneration(id, owner);
  }
  private async commit(binding: NativeThreadBinding) {
    const pending = binding.claudeRegeneration!;
    if (!await this.options.isDeleted(binding.conversationId)) await this.options.history.setClaudeRegenerationSession(binding.partnerId,
      binding.conversationId, [pending.toThreadId], pending.toThreadId, pending, true);
    await this.options.bindings.finishClaudeRegeneration(binding.bindingId, pending.clientMessageId);
  }
}
