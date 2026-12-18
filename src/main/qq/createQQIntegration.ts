import { QQActivityDelivery } from './QQActivityDelivery';
import path from 'node:path';
import type { AutomationTargetOption } from '../../shared/automations';
import type { QQActivity } from '../../shared/qq';
import type { ConversationDeletionService } from '../conversation/ConversationDeletionService';
import type { SingleChatMessageStore } from '../conversation/SingleChatMessageStore';
import type { RunCoordinator } from '../runtime/RunCoordinator';
import type { WriterLeaseCoordinator } from '../runtime/WriterLeaseCoordinator';
import {
  QQ_CREDENTIAL_PREFIX,
  type CredentialStore,
} from '../security/CredentialStore';
import type { NativeThreadBindingStore } from '../studio/NativeThreadBindingStore';
import type { StudioRuntimeCatalog } from '../studio/StudioRuntimeCatalog';
import { QQAccountStore } from './QQAccountStore';
import { QQJobStore, type QQJob } from './QQJobStore';
import { QQRuntimeBridge } from './QQRuntimeBridge';
import { QQSdkTransport } from './QQSdkTransport';
import { QQService } from './QQService';

interface Options {
  dataPath(): string;
  credentials: CredentialStore;
  targets(): Promise<AutomationTargetOption[]>;
  workspaceSignature(partnerId: string, projectId?: string, conversationId?: string): Promise<string>;
  backgroundEnabled(): boolean;
  messages: SingleChatMessageStore;
  catalog: StudioRuntimeCatalog;
  coordinator: RunCoordinator;
  bindings: NativeThreadBindingStore;
  leases: WriterLeaseCoordinator;
  deletions: ConversationDeletionService;
  startApi: ConstructorParameters<typeof QQRuntimeBridge>[0]['startApi'];
  startLocal: ConstructorParameters<typeof QQRuntimeBridge>[0]['startLocal'];
  activity(value: QQActivity): void;
}
export function createQQIntegration(o: Options) {
  const targets = async () =>
    (await o.targets()).filter(
      (t) =>
        !t.target.roomId &&
        o.catalog.partner(t.target.partnerId)?.runtime.kind !== 'unsupported' &&
        t.target.sourceMode !== 'existing_thread',
    );
  const available = async (
    t: QQJob['target'],
  ): Promise<'ready' | 'busy' | 'unavailable'> => {
    const p = o.catalog.partner(t.partnerId);
    if (
      !p?.available ||
      p.sourceMode !== t.sourceMode ||
      p.runtime.kind === 'unsupported' ||
      t.roomId ||
      (await o.deletions.isDeleted(t.conversationId))
    )
      return 'unavailable';
    const b = await o.bindings.getForScope(
      t.partnerId,
      'single',
      t.conversationId,
    );
    if (
      !b ||
      b.state !== 'active' ||
      b.profileRecoveryRequired ||
      b.generation !== t.bindingGeneration ||
      b.nativeThreadId !== t.nativeThreadId ||
      (await o.workspaceSignature(t.partnerId, undefined, t.conversationId)) !== t.workspaceSignature
    )
      return 'unavailable';
    const c = await o.messages.getMetadata(t.conversationId);
    if (
      !c ||
      c.partnerId !== t.partnerId ||
      c.sessionId !== t.nativeThreadId ||
      c.isArchived ||
      c.isDisabled
    )
      return 'unavailable';
    const owner = o.leases.ownerFor({
      kind: 'conversation',
      partnerId: t.partnerId,
      conversationId: t.conversationId,
    });
    return owner || c.busy ? 'busy' : 'ready';
  };
  const service: QQService = new QQService(
    new QQAccountStore(
      () => path.join(o.dataPath(), 'qq-accounts.v1.json'),
      o.credentials.forNamespace(QQ_CREDENTIAL_PREFIX),
    ),
    new QQJobStore(() => path.join(o.dataPath(), 'qq-jobs.v1.sqlite')),
    new QQSdkTransport(),
    {
      targets,
      available,
      backgroundEnabled: o.backgroundEnabled,
      execution: () => runtime,
    },
  );
  const activity = new QQActivityDelivery(o.activity);
  const runtime: QQRuntimeBridge = new QQRuntimeBridge({
    messages: o.messages,
    catalog: o.catalog,
    coordinator: o.coordinator,
    startApi: o.startApi,
    startLocal: o.startLocal,
    validate: (j) => service.validate(j),
    state: (j, s) => service.state(j, s),
    activity: (a) => activity.send(a),
  });
  return {
    service,
    runtime,
    initialize: async () => service.initialize(await o.deletions.listDeletedIds()),
    dispose: async () => {
      await service.dispose();
      activity.dispose();
    },
  };
}
