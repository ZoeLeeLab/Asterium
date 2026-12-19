import type { PartnerEvent, SendMessageCommand } from '../../shared/agentProtocol';
import type { NativeThreadBindingStore } from '../studio/NativeThreadBindingStore';
import type { SingleChatHistoryStore } from './SingleChatHistoryStore';
import type { ConversationDeletionService } from './ConversationDeletionService';
import type { NativeHistoryHiddenInputs } from './NativeHistoryVisibility';
import { forkCodexForRegeneration, setCodexRegenerationInput, type CodexForkRequest, type CodexForkResult } from '../adapters/CodexRegenerationNative';

interface Dependencies {
  bindings: Pick<NativeThreadBindingStore, 'getForScope' | 'beginCodexRegeneration' | 'rollbackCodexRegeneration' | 'completeCodexRegeneration' | 'finishCodexRegeneration' | 'pendingCodexRegenerations'>;
  history: Pick<SingleChatHistoryStore, 'readMetadata' | 'setImportedCodexSession'>;
  deletions: Pick<ConversationDeletionService, 'isDeleted'>;
  hidden(command: SendMessageCommand): Promise<NativeHistoryHiddenInputs>;
  fork?: (request: CodexForkRequest) => Promise<CodexForkResult>;
}

/** Keeps native branching, durable identity and failure compensation in one owner. */
export class CodexRegenerationService {
  private readonly active = new Map<string, { bindingId: string; command: SendMessageCommand }>();
  private recovering?: Promise<boolean>;
  constructor(private readonly options: Dependencies) {}

  async prepare(command: SendMessageCommand, executable: string, cwd: string, workspaceRoots: string[], revalidate: () => Promise<void>) {
    const intent = command.codexRegenerate;
    if (!intent) return;
    if (command.route || command.forkFromTurnId || command.contextHandoff || !command.sessionId || command.connectionSource !== 'local_cli') throw new Error('CODEX_REGENERATION_UNAVAILABLE');
    const metadata = await this.options.history.readMetadata(command.conversationId);
    const binding = await this.options.bindings.getForScope(command.partnerId, 'single', command.conversationId);
    if (!metadata?.importedCodexThread || metadata.partnerId !== command.partnerId || metadata.sessionId !== command.sessionId
      || metadata.isArchived || metadata.isDisabled || !binding?.importedCodexWorkspace || binding.state !== 'active'
      || binding.nativeThreadId !== command.sessionId || binding.codexRegeneration || await this.options.deletions.isDeleted(command.conversationId)) throw new Error('CODEX_REGENERATION_BINDING_CHANGED');
    const fromThreadId = command.sessionId;
    const result = await (this.options.fork ?? forkCodexForRegeneration)({ executable, cwd, workspaceRoots,
      threadId: fromThreadId, turnId: intent.turnId, replacementText: intent.replacementText, hidden: await this.options.hidden(command) });
    await revalidate();
    if (await this.options.deletions.isDeleted(command.conversationId)) throw new Error('CODEX_REGENERATION_UNAVAILABLE');
    await this.options.bindings.beginCodexRegeneration(binding.bindingId, fromThreadId, result.threadId,
      { clientMessageId: command.clientMessageId, turnId: intent.turnId, sourceMessageId: command.messageId, source: command.sourceMessage });
    this.active.set(command.clientMessageId, { bindingId: binding.bindingId, command });
    try {
      await this.options.history.setImportedCodexSession(command.partnerId, command.conversationId, [fromThreadId], result.threadId);
      command.sessionId = result.threadId;
      setCodexRegenerationInput(command, result.input);
    } catch (error) { await this.fail(command); throw error; }
  }

  async observe(event: PartnerEvent, command: SendMessageCommand) {
    const running = this.active.get(command.clientMessageId);
    if (!running) return;
    if (event.type === 'run.failed' || event.type === 'run.cancelled') return this.fail(command);
    if (event.type !== 'run.completed') return;
    const binding = await this.options.bindings.getForScope(command.partnerId, 'single', command.conversationId), pending = binding?.codexRegeneration;
    if (!pending || binding.bindingId !== running.bindingId || pending.clientMessageId !== command.clientMessageId
      || binding.nativeThreadId !== event.sessionId || command.sessionId !== event.sessionId || await this.options.deletions.isDeleted(command.conversationId)) throw new Error('CODEX_REGENERATION_BINDING_CHANGED');
    const completed = await this.options.bindings.completeCodexRegeneration(binding.bindingId, command.clientMessageId);
    try { await this.commit(completed); }
    catch { console.error('CODEX_REGENERATION_COMMIT_RECOVERY_REQUIRED'); }
    finally { this.active.delete(command.clientMessageId); }
  }

  async fail(command: SendMessageCommand) {
    const running = this.active.get(command.clientMessageId);
    if (!running) return;
    try { await this.restore(running.bindingId, command); }
    catch { console.error('CODEX_REGENERATION_ROLLBACK_RECOVERY_REQUIRED'); }
    finally { this.active.delete(command.clientMessageId); }
  }

  /** Incomplete branches never cause automatic model retries after restart. */
  recover() {
    if (!this.recovering) this.recovering = this.recoverPending().finally(() => { this.recovering = undefined; });
    return this.recovering;
  }

  private async recoverPending() {
    let changed = false;
    for (const binding of await this.options.bindings.pendingCodexRegenerations()) {
      const pending = binding.codexRegeneration!;
      if (this.active.has(pending.clientMessageId)) continue;
      if (pending.phase === 'completed') await this.commit(binding);
      else await this.restore(binding.bindingId, { partnerId: binding.partnerId, conversationId: binding.conversationId, clientMessageId: pending.clientMessageId });
      changed = true;
    }
    return changed;
  }

  private async restore(bindingId: string, command: Pick<SendMessageCommand, 'partnerId' | 'conversationId' | 'clientMessageId'>) {
    if (await this.options.deletions.isDeleted(command.conversationId)) { await this.options.bindings.finishCodexRegeneration(bindingId, command.clientMessageId); return; }
    const binding = await this.options.bindings.rollbackCodexRegeneration(bindingId, command.clientMessageId), pending = binding.codexRegeneration!;
    if (!await this.options.deletions.isDeleted(command.conversationId)) {
      await this.options.history.setImportedCodexSession(command.partnerId, command.conversationId, [pending.fromThreadId, pending.toThreadId], pending.fromThreadId, undefined, true);
    }
    await this.options.bindings.finishCodexRegeneration(bindingId, command.clientMessageId);
  }

  private async commit(binding: Awaited<ReturnType<NativeThreadBindingStore['completeCodexRegeneration']>>) {
    const pending = binding.codexRegeneration!;
    if (!await this.options.deletions.isDeleted(binding.conversationId)) {
      await this.options.history.setImportedCodexSession(binding.partnerId, binding.conversationId, [pending.toThreadId], pending.toThreadId,
        { turnId: pending.turnId, source: pending.source, clientMessageId: pending.clientMessageId }, true);
    }
    await this.options.bindings.finishCodexRegeneration(binding.bindingId, pending.clientMessageId);
  }
}
