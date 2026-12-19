import type { CodexRuntimeInfo, LocalThreadLifecycleRequest, NativeThreadLifecycleResult } from '../../shared/agentProtocol';
import type { ImportedCodexWorkspace } from '../../shared/codexThreadImport';
import type { NativeThreadBinding } from '../../shared/studioRuntime';
import type { NativeThreadBindingStore } from '../studio/NativeThreadBindingStore';
import type { SingleChatHistoryStore } from './SingleChatHistoryStore';
import type { ConversationDeletionService } from './ConversationDeletionService';
import { getBoundCodexThreadLifecycles } from '../adapters/CodexCliAdapter';

interface Dependencies {
  bindings: Pick<NativeThreadBindingStore, 'singleBindings'>;
  history: Pick<SingleChatHistoryStore, 'isActive' | 'readMetadata'>;
  deletions: Pick<ConversationDeletionService, 'isDeleted'>;
  runtime(partnerId: string): Promise<CodexRuntimeInfo>;
  importedRuntime(workspace: ImportedCodexWorkspace): Promise<CodexRuntimeInfo>;
}

/** A binding authorizes identity; directory grants only choose execution CWD. */
export class CodexThreadLifecycleService {
  constructor(private readonly dependencies: Dependencies) {}

  private async authorized(request: LocalThreadLifecycleRequest) {
    const activeHistory = await this.dependencies.history.isActive();
    const candidates = await this.dependencies.bindings.singleBindings(request.partnerId, request.threadIds);
    const allowed: NativeThreadBinding[] = [];
    for (const binding of candidates) {
      if (request.conversationId && request.conversationId !== binding.conversationId) continue;
      if (await this.dependencies.deletions.isDeleted(binding.conversationId)) continue;
      if (activeHistory) {
        const metadata = await this.dependencies.history.readMetadata(binding.conversationId);
        if (!metadata || metadata.partnerId !== binding.partnerId || metadata.sessionId !== binding.nativeThreadId
          || Boolean(metadata.importedCodexThread) !== Boolean(binding.importedCodexWorkspace)) continue;
      }
      allowed.push(binding);
    }
    return allowed;
  }

  async query(request: LocalThreadLifecycleRequest): Promise<NativeThreadLifecycleResult[]> {
    const bindings = await this.authorized(request);
    const groups = new Map<string, { runtime: CodexRuntimeInfo; ids: string[] }>();
    const runtimes = new Map<string, Promise<CodexRuntimeInfo>>();
    const results = new Map<string, NativeThreadLifecycleResult>();
    for (const binding of bindings) {
      const id = binding.nativeThreadId!;
      try {
        const source = binding.importedCodexWorkspace;
        const runtimeKey = source ? JSON.stringify([source.runtimeId, source.runtimeEnvironment, source.codexHome]) : binding.partnerId;
        let pending = runtimes.get(runtimeKey);
        if (!pending) {
          pending = source ? this.dependencies.importedRuntime(source) : this.dependencies.runtime(binding.partnerId);
          runtimes.set(runtimeKey, pending);
        }
        const runtime = await pending;
        const key = JSON.stringify([runtime.executablePath, runtime.codexHome]);
        const group = groups.get(key) ?? { runtime, ids: [] };
        group.ids.push(id); groups.set(key, group);
      } catch {
        results.set(id, this.unavailable(id));
      }
    }
    for (const { runtime, ids } of groups.values()) {
      for (const result of await getBoundCodexThreadLifecycles(runtime.executablePath, runtime.codexHome, ids)) {
        if (ids.includes(result.threadId)) results.set(result.threadId, result);
      }
    }
    // Deletion/rebinding while the RPC was in flight invalidates its result.
    const current = new Map((await this.authorized(request)).map(binding => [binding.nativeThreadId, binding.bindingId]));
    for (const binding of bindings) if (current.get(binding.nativeThreadId) !== binding.bindingId) results.delete(binding.nativeThreadId!);
    return [...new Set(request.threadIds)].map(id => results.get(id) ?? this.unavailable(id));
  }

  private unavailable(threadId: string): NativeThreadLifecycleResult {
    return { threadId, state: 'unavailable', reason: 'runtime_unavailable', checkedAt: new Date().toISOString(),
      message: '暂时无法确认原生线程的绑定或运行时；星丛没有改动本地记录。' };
  }
}
