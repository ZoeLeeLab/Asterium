// @vitest-environment node
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { autoTestOutput } from '../helpers/autoTest.mjs';
import { ConversationWorkspaceService } from '../../src/main/conversation/ConversationWorkspaceService';
import { SingleChatHistoryStore } from '../../src/main/conversation/SingleChatHistoryStore';
import { PartnerWorkspaceStore } from '../../src/main/security/PartnerWorkspaceStore';
import { WorkspaceGrantStore } from '../../src/main/security/WorkspaceGrantStore';
import { WriterLeaseCoordinator } from '../../src/main/runtime/WriterLeaseCoordinator';
import { createTestState } from '../fixtures/applicationState';

async function fixture(name: string) {
  const root = path.join(autoTestOutput(), name);
  for (const folder of ['A', 'B', 'shared', 'data']) await mkdir(path.join(root, folder), { recursive: true });
  const grants = new WorkspaceGrantStore(path.join(root, 'data', 'grants.json'));
  const [a, b, shared] = await Promise.all(['A', 'B', 'shared'].map(folder => grants.add(path.join(root, folder))));
  const partners: PartnerWorkspaceStore = new PartnerWorkspaceStore(path.join(root, 'data', 'partners.json'), grants, [],
    (partnerId, previousGrantId) => service.pinDefaults(partnerId, previousGrantId));
  await partners.sync('fixture-partner', a.grantId, [shared.grantId]);
  const history = new SingleChatHistoryStore(path.join(root, 'data'));
  const chats = ['one', 'two'].map(id => ({ id, partnerId: 'fixture-partner', title: id, updatedAt: '2026-01-01T00:00:00.000Z',
    sessionId: `native-${id}`, messages: [], partnerRoot: a.displayPath, partnerRootGrantId: a.grantId }));
  const { conversations: _fixtureChats, ...profile } = createTestState(); void _fixtureChats;
  const opened = await history.initialize(async () => ({ conversations: chats, deletedConversationIds: [], profile }));
  const leases = new WriterLeaseCoordinator(), release = vi.fn(async () => undefined);
  const service: ConversationWorkspaceService = new ConversationWorkspaceService({ history, partners, grants, leases, protectedRoots: [path.join(root, 'data')],
    canSwitch: () => true, releaseRuntime: release });
  const metadata = chats.map(({ messages: _messages, ...item }) => { void _messages; return item; });
  return { root, a, b, shared, grants, partners, history, chats, metadata, opened, leases, release, service };
}

describe('conversation workspace ownership', () => {
  it('changes one CWD without replacing its thread or changing the partner and other chat', async () => {
    const f = await fixture('workspace-independent');
    const result = await f.service.change({ partnerId: 'fixture-partner', conversationId: 'one', cwdGrantId: f.b.grantId, expectedVersion: 0 });
    expect(result).toMatchObject({ sessionId: 'native-one', workspaceBinding: { version: 1, cwdGrantId: f.b.grantId } });
    expect((await f.service.snapshot('fixture-partner', 'one', 'manual')).workspaceFolders).toEqual([f.b.displayPath, f.shared.displayPath]);
    expect((await f.service.snapshot('fixture-partner', 'two', 'manual')).cwd).toBe(f.a.displayPath);
    expect((await f.partners.grantIds('fixture-partner'))?.cwdGrantId).toBe(f.a.grantId);
    expect(f.release).toHaveBeenCalledExactlyOnceWith('fixture-partner', 'one');
    await f.history.flush();
    const restarted = new SingleChatHistoryStore(path.join(f.root, 'data'));
    expect(await restarted.readMetadata('one')).toMatchObject({ sessionId: 'native-one', workspaceBinding: result.workspaceBinding });
    await restarted.flush();
  });

  it('retains a saved conversation root after a partner default change', async () => {
    const f = await fixture('workspace-default');
    await f.partners.sync('fixture-partner', f.b.grantId, [f.shared.grantId]);
    expect((await f.service.snapshot('fixture-partner', 'one', 'manual')).cwd).toBe(f.a.displayPath);
    await f.history.flush();
  });

  it('does not release a native writer or invalidate tasks when the chosen folder is unchanged', async () => {
    const f = await fixture('workspace-noop');
    const same = await f.grants.add(f.a.displayPath);
    const result = await f.service.change({ partnerId: 'fixture-partner', conversationId: 'one', cwdGrantId: same.grantId, expectedVersion: 0 });
    expect(result.sessionId).toBe('native-one');
    expect(result.workspaceBinding?.version ?? 0).toBe(0);
    expect(f.release).not.toHaveBeenCalled(); await f.history.flush();
  });

  it('freezes a legacy API default once rather than following later partner changes', async () => {
    const f = await fixture('workspace-legacy-api');
    const { partnerRoot: _root, partnerRootGrantId: _grant, ...chat } = f.metadata[0];
    void _root; void _grant;
    await f.history.write({ generation: f.opened.generation, changes: [{ conversationId: 'one', metadata: chat, upsert: [], remove: [] }] });
    await f.partners.sync('fixture-partner', f.b.grantId, [f.shared.grantId]);
    expect((await f.history.readMetadata('one'))?.workspaceBinding).toMatchObject({ version: 0, cwdGrantId: f.a.grantId });
    expect((await f.service.binding('fixture-partner', 'one')).cwdGrantId).toBe(f.a.grantId);
    await f.history.flush();
  });

  it('preserves an explicit empty CWD when the partner later receives a default', async () => {
    const f = await fixture('workspace-empty-selection');
    await f.history.write({ generation: f.opened.generation, changes: [{ conversationId: 'empty', metadata: {
      id: 'empty', partnerId: 'fixture-partner', title: '合成无目录对话', updatedAt: '2026-01-01T00:00:00.000Z',
    }, upsert: [], remove: [] }] });
    await f.partners.sync('fixture-partner', f.b.grantId, [f.shared.grantId]);
    expect((await f.service.snapshot('fixture-partner', 'empty', 'manual')).cwd).toBeUndefined();
    await f.history.flush();
  });

  it('refuses a pending native question even when no writer lease has been acquired', async () => {
    const f = await fixture('workspace-pending-question');
    await f.history.write({ generation: f.opened.generation, changes: [{ conversationId: 'one', metadata: {
      ...f.metadata[0], pendingUserInput: { requestId: 'fixture-question', questions: [] },
    }, upsert: [], remove: [] }] });
    await expect(f.service.change({ partnerId: 'fixture-partner', conversationId: 'one', cwdGrantId: f.b.grantId, expectedVersion: 0 })).rejects.toThrow('BUSY');
    expect(f.release).not.toHaveBeenCalled(); await f.history.flush();
  });

  it('rejects stale revisions and queued tasks, and protects Main selection from late renderer checkpoints', async () => {
    const f = await fixture('workspace-revisions');
    await f.service.change({ partnerId: 'fixture-partner', conversationId: 'one', cwdGrantId: f.b.grantId, expectedVersion: 0 });
    await expect(f.service.assertCurrent('fixture-partner', 'one', 0, f.a.grantId)).rejects.toThrow('CONVERSATION_WORKSPACE_CHANGED');
    await expect(f.service.change({ partnerId: 'fixture-partner', conversationId: 'one', cwdGrantId: f.a.grantId, expectedVersion: 0 })).rejects.toThrow('CONVERSATION_WORKSPACE_CHANGED');
    await f.history.write({ generation: f.opened.generation, changes: [{ conversationId: 'one', metadata: {
      ...f.metadata[0], workspaceBinding: { version: 900, cwdGrantId: 'forged', directory: 'fake' },
    }, upsert: [], remove: [] }] });
    expect(await f.history.readMetadata('one')).toMatchObject({ partnerRootGrantId: f.b.grantId, workspaceBinding: { version: 1, cwdGrantId: f.b.grantId } });
    await f.history.flush();
  });

  it('refuses a busy writer and its pending queue', async () => {
    const f = await fixture('workspace-busy'), scope = { kind: 'conversation' as const, partnerId: 'fixture-partner', conversationId: 'one' };
    const lease = f.leases.tryAcquire(scope, 'running')!;
    const queued = f.leases.acquire(scope, 'queued');
    await expect(f.service.change({ ...scope, cwdGrantId: f.b.grantId, expectedVersion: 0 })).rejects.toThrow('BUSY');
    expect(f.release).not.toHaveBeenCalled();
    lease.release(); (await queued).release(); await f.history.flush();
  });

  it('does not accept another partner, revoked grants, protected paths or deleted conversations', async () => {
    const f = await fixture('workspace-boundaries');
    const request = { partnerId: 'fixture-partner', conversationId: 'one', cwdGrantId: f.b.grantId, expectedVersion: 0 };
    await expect(f.service.change({ ...request, partnerId: 'other' })).rejects.toThrow('UNAVAILABLE');
    await f.grants.deleteMany([f.b.grantId]);
    await expect(f.service.change(request)).rejects.toThrow('WORKSPACE_GRANT_REQUIRED');
    const denied = await f.grants.add(path.join(f.root, 'data'));
    await expect(f.service.change({ ...request, cwdGrantId: denied.grantId })).rejects.toThrow();
    await f.history.deleteConversation('one');
    await expect(f.service.change({ ...request, cwdGrantId: f.a.grantId })).rejects.toThrow('UNAVAILABLE');
    expect(f.release).not.toHaveBeenCalled(); await f.history.flush();
  });

  it('keeps an unregistered legacy execution on partner defaults without allowing a CWD change', async () => {
    const f = await fixture('workspace-legacy-caller');
    expect(await f.service.runtimeBinding('fixture-partner', 'temporary')).toBeUndefined();
    expect((await f.service.snapshot('fixture-partner', 'temporary', 'manual')).cwd).toBe(f.a.displayPath);
    await expect(f.service.change({ partnerId: 'fixture-partner', conversationId: 'temporary', cwdGrantId: f.b.grantId, expectedVersion: 0 })).rejects.toThrow('UNAVAILABLE');
    await expect(f.service.runtimeBinding('other', 'one')).rejects.toThrow('UNAVAILABLE');
    await f.history.flush();
  });
});
