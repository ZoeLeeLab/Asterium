import { randomUUID } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import type { PermissionMode } from '../../shared/agentProtocol';
import type { ConversationWorkspaceRequest } from '../../shared/conversationWorkspace';
import type { SingleChatHistoryStore } from './SingleChatHistoryStore';
import type { PartnerWorkspaceStore } from '../security/PartnerWorkspaceStore';
import type { WorkspaceGrantStore } from '../security/WorkspaceGrantStore';
import { assertCanonicalPathOutsideProtectedRoots } from '../security/ProtectedPathPolicy';
import type { WriterLeaseCoordinator } from '../runtime/WriterLeaseCoordinator';
import { conversationWriterScope } from '../runtime/WriterLeaseCoordinator';

interface Dependencies {
  history: Pick<SingleChatHistoryStore, 'readMetadata' | 'setWorkspaceBinding' | 'readProjection'>;
  partners: Pick<PartnerWorkspaceStore, 'grantIds' | 'snapshot'>;
  grants: Pick<WorkspaceGrantStore, 'get'>;
  leases: WriterLeaseCoordinator;
  protectedRoots: readonly string[];
  canSwitch(partnerId: string, hasSession: boolean): boolean;
  releaseRuntime(partnerId: string, conversationId: string): Promise<void>;
  importedDirectory?(partnerId: string, conversationId: string): Promise<string | undefined>;
  isDeleted?(conversationId: string): Promise<boolean>;
}

/** Per-conversation CWD; partner extras remain shared. Never creates native threads. */
export class ConversationWorkspaceService {
  constructor(private readonly options: Dependencies) {}

  /** Pin only legacy metadata before changing a partner default. Does not read
   * transcripts or query the partner store while it owns its write lock. */
  async pinDefaults(partnerId: string, previousGrantId?: string) {
    const projection = await this.options.history.readProjection(undefined, id => id === partnerId, { metadataOnly: true });
    for (const metadata of projection?.conversations ?? []) {
      if (metadata.workspaceBinding || metadata.importedCodexThread) continue;
      const cwdGrantId = metadata.partnerRootGrantId ?? previousGrantId;
      const directory = cwdGrantId ? await this.options.grants.get(cwdGrantId) : undefined;
      await this.options.history.setWorkspaceBinding(partnerId, metadata.id, undefined, { version: 0, cwdGrantId, directory: directory ?? metadata.partnerRoot });
    }
  }

  /** Old/temporary runtime callers may not have a persisted chat yet. Their
   * original partner defaults remain in force; changing CWD still requires one. */
  async runtimeBinding(partnerId: string, conversationId: string, fallbackGrantId?: string) {
    if (await this.options.isDeleted?.(conversationId)) throw new Error('CONVERSATION_WORKSPACE_UNAVAILABLE');
    if (!await this.options.history.readMetadata(conversationId)) return undefined;
    return this.binding(partnerId, conversationId, fallbackGrantId);
  }

  async binding(partnerId: string, conversationId: string, fallbackGrantId?: string) {
    const metadata = await this.options.history.readMetadata(conversationId);
    if (!metadata || metadata.partnerId !== partnerId) throw new Error('CONVERSATION_WORKSPACE_UNAVAILABLE');
    if (metadata.workspaceBinding) return metadata.workspaceBinding;
    if (metadata.importedCodexThread && this.options.importedDirectory) {
      const directory = await this.options.importedDirectory(partnerId, conversationId);
      if (!directory) throw new Error('CONVERSATION_WORKSPACE_UNAVAILABLE');
      const initialized = await this.options.history.setWorkspaceBinding(partnerId, conversationId, undefined, { version: 0, directory });
      return initialized.workspaceBinding!;
    }
    const cwdGrantId = metadata.partnerRootGrantId ?? fallbackGrantId
      ?? (await this.options.partners.grantIds(partnerId))?.cwdGrantId;
    const directory = cwdGrantId ? await this.directory(cwdGrantId) : undefined;
    const initialized = await this.options.history.setWorkspaceBinding(partnerId, conversationId, undefined,
      { version: 0, ...(cwdGrantId ? { cwdGrantId, directory } : {}) });
    return initialized.workspaceBinding!;
  }

  async directory(grantId: string) {
    const selected = await this.options.grants.get(grantId);
    if (!selected) throw new Error('WORKSPACE_GRANT_REQUIRED');
    const canonical = await realpath(selected);
    if (!(await stat(canonical)).isDirectory()) throw new Error('CONVERSATION_WORKSPACE_UNAVAILABLE');
    await assertCanonicalPathOutsideProtectedRoots(canonical, this.options.protectedRoots);
    return canonical;
  }

  async snapshot(partnerId: string, conversationId: string, mode: PermissionMode, fallbackGrantId?: string) {
    const base = await this.options.partners.snapshot(partnerId, mode);
    const binding = await this.runtimeBinding(partnerId, conversationId, fallbackGrantId);
    if (!binding) return base;
    const cwd = binding.cwdGrantId ? await this.directory(binding.cwdGrantId) : binding.directory;
    const extras = base.workspaceSources.map(item => item.path);
    return { ...base, cwd, workspaceFolders: [...new Set([...(cwd ? [cwd] : []), ...extras])], conversationWorkspaceVersion: binding.version };
  }

  async assertCurrent(partnerId: string, conversationId: string, version: number, grantId?: string) {
    if (await this.options.isDeleted?.(conversationId)) throw new Error('CONVERSATION_WORKSPACE_CHANGED');
    const metadata = await this.options.history.readMetadata(conversationId);
    if (!metadata || metadata.partnerId !== partnerId || metadata.isArchived || metadata.isDisabled
      || (metadata.workspaceBinding?.version ?? 0) !== version
      || (metadata.workspaceBinding && metadata.workspaceBinding.cwdGrantId !== grantId)) throw new Error('CONVERSATION_WORKSPACE_CHANGED');
    if (grantId) await this.directory(grantId);
  }

  async change(request: ConversationWorkspaceRequest) {
    const scope = conversationWriterScope(request);
    if (this.options.leases.hasWaiting(scope)) throw new Error('CONVERSATION_WORKSPACE_BUSY');
    const lease = this.options.leases.tryAcquire(scope, `workspace:${randomUUID()}`);
    if (!lease) throw new Error('CONVERSATION_WORKSPACE_BUSY');
    try {
      if (await this.options.isDeleted?.(request.conversationId)) throw new Error('CONVERSATION_WORKSPACE_UNAVAILABLE');
      const metadata = await this.options.history.readMetadata(request.conversationId);
      if (!metadata || metadata.partnerId !== request.partnerId || metadata.isArchived || metadata.isDisabled) throw new Error('CONVERSATION_WORKSPACE_UNAVAILABLE');
      if (metadata.activeRun || metadata.awaitingFirstResponse || metadata.pendingAuthorization || metadata.pendingUserInput) throw new Error('CONVERSATION_WORKSPACE_BUSY');
      if (!this.options.canSwitch(request.partnerId, Boolean(metadata.sessionId))) throw new Error('CONVERSATION_WORKSPACE_UNSUPPORTED');
      if ((metadata.workspaceBinding?.version ?? 0) !== request.expectedVersion) throw new Error('CONVERSATION_WORKSPACE_CHANGED');
      const directory = await this.directory(request.cwdGrantId);
      const currentGrant = metadata.workspaceBinding?.cwdGrantId ?? metadata.partnerRootGrantId;
      const currentDirectory = currentGrant ? await this.directory(currentGrant).catch(() => undefined) : undefined;
      if (currentDirectory === directory) return metadata;
      // Release the old native writer before a later turn resumes the same thread.
      await this.options.releaseRuntime(request.partnerId, request.conversationId);
      return await this.options.history.setWorkspaceBinding(request.partnerId, request.conversationId, request.expectedVersion, {
        version: request.expectedVersion + 1, cwdGrantId: request.cwdGrantId, directory,
      });
    } finally { lease.release(); }
  }
}
