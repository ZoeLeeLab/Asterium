import { randomUUID } from 'node:crypto';
import type { WebContents } from 'electron';
import type { PermissionMode } from '../../shared/agentProtocol';
import type { NativeImportAdapter, NativeSessionImportPreview, NativeSessionImportResult, NativeSessionOrigin } from '../../shared/nativeSessionImport';
import type { NativeThreadBindingStore } from '../studio/NativeThreadBindingStore';
import type { StudioRuntimeCatalog } from '../studio/StudioRuntimeCatalog';
import type { PartnerProfileStore } from '../partner/PartnerProfileStore';
import type { PartnerWorkspaceStore } from '../security/PartnerWorkspaceStore';
import type { WorkspaceGrantStore } from '../security/WorkspaceGrantStore';
import type { SingleChatHistoryStore } from './SingleChatHistoryStore';
import type { ConversationWorkspaceService } from './ConversationWorkspaceService';
import type { ConversationDeletionService } from './ConversationDeletionService';
import type { WriterLeaseCoordinator } from '../runtime/WriterLeaseCoordinator';

interface Selection {
  adapterType: NativeImportAdapter;
  sessionId: string;
  title: string;
  cwd: string;
  sessionFilePath?: string;
  verify: () => Promise<void>;
  expiresAt: number;
  grant?: import('../../shared/agentProtocol').WorkspaceGrant;
}

interface Dependencies {
  bindings: Pick<NativeThreadBindingStore, 'reserveLocalImport' | 'activate' | 'getForScope'>;
  catalog: Pick<StudioRuntimeCatalog, 'partner'>;
  profiles: Pick<PartnerProfileStore, 'runtimeProfile' | 'localAdapter'>;
  workspaces: Pick<PartnerWorkspaceStore, 'ensure' | 'setDefaultIfEmpty'>;
  grants: Pick<WorkspaceGrantStore, 'add' | 'deleteMany'>;
  conversations: Pick<ConversationWorkspaceService, 'directory'>;
  history: Pick<SingleChatHistoryStore, 'readMetadata' | 'createImportedNativeConversation'>;
  deletions: Pick<ConversationDeletionService, 'isDeleted'>;
  leases: WriterLeaseCoordinator;
}

/** Owns selected native identities and import writes; never starts or replaces an agent. */
export class NativeSessionImportService {
  private selections = new WeakMap<WebContents, Map<string, Selection>>();
  private disposed = false;
  constructor(private readonly options: Dependencies) {}

  select(sender: WebContents, value: Omit<Selection, 'expiresAt' | 'grant'>) {
    this.assertOpen(sender);
    const entries = this.selections.get(sender) ?? new Map<string, Selection>();
    for (const [id, item] of entries) if (item.expiresAt < Date.now()) entries.delete(id);
    if (entries.size >= 1000) throw new Error('NATIVE_IMPORT_SELECTION_LIMIT');
    const selectionId = randomUUID();
    entries.set(selectionId, { ...value, expiresAt: Date.now() + 15 * 60_000 });
    this.selections.set(sender, entries);
    return selectionId;
  }

  async prepare(sender: WebContents, selectionId: string): Promise<NativeSessionImportPreview> {
    const selected = this.selection(sender, selectionId);
    await selected.verify();
    this.selection(sender, selectionId);
    let grant = selected.grant;
    if (!grant) {
      grant = await this.options.grants.add(selected.cwd);
      try {
        await this.options.conversations.directory(grant.grantId);
        this.selection(sender, selectionId);
        selected.grant = grant;
      } catch (error) { await this.options.grants.deleteMany([grant.grantId]); throw error; }
    } else await this.options.conversations.directory(grant.grantId);
    return { selectionId, adapterType: selected.adapterType, sessionId: selected.sessionId, title: selected.title, cwd: selected.cwd, workspaceGrant: grant };
  }

  async confirm(sender: WebContents, selectionId: string, partnerId: string, permissionMode: PermissionMode): Promise<NativeSessionImportResult> {
    const selected = this.selection(sender, selectionId);
    const partner = this.options.catalog.partner(partnerId);
    if (partner?.sourceMode !== 'local_cli' || await this.options.profiles.localAdapter(partnerId) !== selected.adapterType
      || !await this.options.profiles.runtimeProfile(partnerId)) throw new Error('请先保存对应的本地伙伴。');
    const localRuntime = partner.runtime.kind === 'local' ? partner.runtime : undefined;
    if (selected.adapterType === 'claude_code' && (!partner.available || !localRuntime || localRuntime.adapterType !== 'claude_code')) throw new Error('请先保存对应的本地伙伴。');
    const lease = this.options.leases.tryAcquire({ kind: 'conversation', partnerId, conversationId: `native-import:${selected.sessionId}` }, randomUUID());
    if (!lease) throw new Error('该会话正在导入，请稍后重试。');
    try {
      const preview = await this.prepare(sender, selectionId);
      const directory = await this.options.conversations.directory(preview.workspaceGrant.grantId);
      const origin: NativeSessionOrigin = { adapterType: selected.adapterType, originalCwd: directory,
        ...(selected.sessionFilePath ? { sessionFilePath: selected.sessionFilePath } : {}) };
      const binding = await this.options.bindings.reserveLocalImport(partnerId, selected.sessionId, origin);
      if (binding.partnerId !== partnerId || binding.scope !== 'single' || binding.source !== 'local_cli') return { kind: 'bound_elsewhere', scope: binding.scope };
      if (binding.state === 'active') {
        const metadata = await this.options.history.readMetadata(binding.conversationId);
        if (!metadata || metadata.partnerId !== partnerId || metadata.sessionId !== binding.nativeThreadId || await this.options.deletions.isDeleted(binding.conversationId)) throw new Error('原会话已绑定，但对应对话暂不可用。');
        return { kind: 'conversation', conversation: { ...metadata, messages: [] } };
      }
      if (!binding.importedLocalSession || binding.importedLocalSession.adapterType !== selected.adapterType) throw new Error('NATIVE_IMPORT_BINDING_MISMATCH');
      this.selection(sender, selectionId);
      const created = await this.options.history.createImportedNativeConversation({
        id: binding.conversationId, partnerId, sessionId: selected.sessionId, title: selected.title,
        updatedAt: new Date().toISOString(), importedNativeSession: origin, permissionMode, planMode: 'default',
        workspaceBinding: { version: 0, cwdGrantId: preview.workspaceGrant.grantId, directory },
      });
      const metadata = await this.options.history.readMetadata(created.id);
      if (!metadata || metadata.partnerId !== partnerId || metadata.sessionId !== selected.sessionId) throw new Error('NATIVE_IMPORT_BINDING_MISMATCH');
      await this.options.workspaces.ensure(partnerId, localRuntime?.partnerRootGrantId, localRuntime?.workspaceGrantIds ?? []);
      await this.options.workspaces.setDefaultIfEmpty(partnerId, preview.workspaceGrant.grantId);
      await this.options.bindings.activate(binding.bindingId, selected.sessionId);
      return { kind: 'conversation', conversation: { ...metadata, messages: [] } };
    } finally { lease.release(); }
  }

  async assertCommand(partnerId: string, conversationId: string, sessionId: string | undefined, adapterType: string, scope = 'single', projectOverride = false) {
    const metadata = await this.options.history.readMetadata(conversationId);
    if (!metadata?.importedNativeSession) return;
    const binding = await this.options.bindings.getForScope(partnerId, 'single', conversationId);
    if (scope !== 'single' || projectOverride || metadata.partnerId !== partnerId || metadata.sessionId !== sessionId || metadata.importedNativeSession.adapterType !== adapterType
      || binding?.state !== 'active' || binding.nativeThreadId !== sessionId || binding.importedLocalSession?.adapterType !== adapterType
      || await this.options.deletions.isDeleted(conversationId)) throw new Error('NATIVE_IMPORT_BINDING_MISMATCH');
    if (adapterType === 'antigravity_acp' && metadata.workspaceBinding?.directory !== metadata.importedNativeSession.originalCwd) throw new Error('ANTIGRAVITY_SESSION_WORKSPACE_MISMATCH');
  }

  private selection(sender: WebContents, id: string) {
    this.assertOpen(sender);
    const selected = this.selections.get(sender)?.get(id);
    if (!selected || selected.expiresAt < Date.now()) throw new Error('请重新选择要导入的原生会话。');
    return selected;
  }
  private assertOpen(sender: WebContents) {
    if (this.disposed || sender.isDestroyed?.()) throw new Error('NATIVE_IMPORT_CLOSED');
  }
  dispose() { this.disposed = true; this.selections = new WeakMap(); }
}
