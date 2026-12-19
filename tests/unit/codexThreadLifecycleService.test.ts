// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { CodexThreadLifecycleService } from '../../src/main/conversation/CodexThreadLifecycleService';
import type { NativeThreadBinding } from '../../src/shared/studioRuntime';
import type { CodexRuntimeInfo, LocalThreadLifecycleRequest } from '../../src/shared/agentProtocol';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../src/main/adapters/CodexCliAdapter', () => ({ getBoundCodexThreadLifecycles: rpc }));

function fixture() {
  rpc.mockReset();
  const runtime: CodexRuntimeInfo = { runtimeId: 'fixture-runtime', executablePath: 'fixture-codex.exe', executableLabel: 'fixture',
    environment: 'global_cli', environmentLabel: 'fixture', codexHome: 'K:\\fixture-home', installed: true, loggedIn: true };
  const bindings: NativeThreadBinding[] = ['one', 'two'].map(id => ({ bindingId: id, partnerId: 'fixture-partner', scope: 'single',
    conversationId: 'chat-' + id, nativeThreadId: 'native-' + id, source: 'local_cli', state: 'active', generation: 1, createdAt: '', updatedAt: '' }));
  const deleted = new Set<string>();
  const runtimeFor = vi.fn(async (partnerId: string) => { expect(partnerId).toBe('fixture-partner'); return runtime; }), importedRuntime = vi.fn(async () => runtime);
  const readMetadata = vi.fn(async (id: string) => { const b = bindings.find(item => item.conversationId === id)!;
    return { id, partnerId: b.partnerId, sessionId: b.nativeThreadId, title: '合成', updatedAt: '', importedCodexThread: Boolean(b.importedCodexWorkspace) }; });
  const service = new CodexThreadLifecycleService({
    bindings: { singleBindings: async (partnerId, ids) => bindings.filter(b => b.state === 'active' && b.partnerId === partnerId && ids.includes(b.nativeThreadId!)) },
    history: { isActive: async () => true, readMetadata }, deletions: { isDeleted: async id => deleted.has(id) }, runtime: runtimeFor, importedRuntime,
  });
  rpc.mockImplementation(async (_exe: string, _home: string, ids: string[]) => ids.map(threadId => ({ threadId, state: 'active', checkedAt: 'fixture-check' })));
  const request: LocalThreadLifecycleRequest = { adapterType: 'codex_cli', partnerId: 'fixture-partner', threadIds: ['native-one', 'native-two'] };
  return { service, request, bindings, runtime, runtimeFor, importedRuntime, deleted, readMetadata };
}

describe('bound Codex lifecycle identity', () => {
  it('batches authorized IDs using Main runtime and ignores supplied directory/runtime overrides', async () => {
    const f = fixture();
    expect(await f.service.query({ ...f.request, threadIds: [...f.request.threadIds, 'foreign'], partnerRootGrantId: 'forged', codexRuntimeId: 'forged' }))
      .toMatchObject([{ state: 'active' }, { state: 'active' }, { threadId: 'foreign', state: 'unavailable' }]);
    expect(rpc).toHaveBeenCalledExactlyOnceWith(f.runtime.executablePath, f.runtime.codexHome, f.request.threadIds);
    expect(f.runtimeFor.mock.calls.every(([id]) => id === 'fixture-partner')).toBe(true);
  });

  it('rejects another partner, conversation, revoked binding and mismatched persisted native ID', async () => {
    const f = fixture();
    expect(await f.service.query({ ...f.request, partnerId: 'other' })).toEqual(expect.arrayContaining([expect.objectContaining({ state: 'unavailable' })]));
    expect(await f.service.query({ ...f.request, conversationId: 'other-chat' })).toEqual(expect.arrayContaining([expect.objectContaining({ state: 'unavailable' })]));
    f.bindings[0].state = 'invalid'; f.deleted.add('chat-two');
    await f.service.query(f.request);
    expect(rpc).not.toHaveBeenCalled();
    f.bindings[0].state = 'active'; f.deleted.clear();
    f.readMetadata.mockImplementation(async id => ({ id, partnerId: 'other', sessionId: 'different', title: '合成', updatedAt: '', importedCodexThread: false }));
    await f.service.query(f.request); expect(rpc).not.toHaveBeenCalled();
  });

  it('discards a late deletion result after the binding was revoked', async () => {
    const f = fixture();
    rpc.mockImplementationOnce(async () => { f.bindings[0].state = 'invalid'; return [{ threadId: 'native-one', state: 'deleted', checkedAt: '' }]; });
    expect(await f.service.query({ ...f.request, threadIds: ['native-one'] })).toMatchObject([{ threadId: 'native-one', state: 'unavailable' }]);
  });

  it('keeps the imported runtime and Home even when its original directory is missing', async () => {
    const f = fixture();
    const workspace = { originalCwd: 'K:\\missing-old', directory: 'K:\\missing-old', runtimeId: 'import-runtime', runtimeEnvironment: 'global_cli' as const, codexHome: f.runtime.codexHome };
    f.bindings[0].importedCodexWorkspace = workspace;
    expect(await f.service.query({ ...f.request, conversationId: 'chat-one', threadIds: ['native-one'] })).toMatchObject([{ state: 'active' }]);
    expect(f.importedRuntime).toHaveBeenCalledExactlyOnceWith(workspace);
    expect(f.runtimeFor).not.toHaveBeenCalled();
  });
});
