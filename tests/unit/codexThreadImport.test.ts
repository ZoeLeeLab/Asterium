// @vitest-environment node
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { zstdCompressSync } from 'node:zlib';
import path from 'node:path';
import { dialog, type BrowserWindow, type IpcMain } from 'electron';
import { registerAgentIpc } from '../../src/main/agentIpc';
import { expect, it, vi } from 'vitest';
import { testRm } from '../helpers/autoTest.mjs';
import { DESKTOP_IPC as AGENT_IPC } from '../../src/shared/desktopIpc';
import { AGENT_PROTOCOL_VERSION } from '../../src/shared/agentProtocol';
import type { CodexAppServerTransport, CodexRpcMessage } from '../../src/main/adapters/codexAppServerProtocol';
import { createInitialState } from '../../src/renderer/data/initialState';
import { prepareSingleChatProfile } from '../../src/renderer/app/persistence';
import { NativeThreadBindingStore } from '../../src/main/studio/NativeThreadBindingStore';
import { CODEX_THREAD_IN_USE } from '../../src/shared/codexThreadInUse';
import { ASTERIUM_USER_ID } from '../../src/shared/identity';

const state = vi.hoisted(() => ({
  root: '',
  home: '',
  cwd: '',
  file: '',
  secondThreadId: '00000000-0000-7000-8000-000000000002',
  secondFile: '',
  thirdThreadId: '00000000-0000-7000-8000-000000000003',
  thirdFile: '',
  threadId: '00000000-0000-7000-8000-000000000001',
  selections: [] as string[],
  requests: [] as Array<{ cwd: string; method: string; params?: Record<string, unknown> }>,
  runtimeId: 'test-codex-runtime',
  writerInUse: false,
  closeCount: 0,
  forkThreadId: 'fixture-regenerated-thread',
  forkCwd: '',
}));

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => name === 'userData' ? state.root : state.home,
    getAppPath: () => process.cwd(),
    isPackaged: false,
    whenReady: async () => undefined,
  },
  BrowserWindow: class {},
  clipboard: {},
  shell: {},
  safeStorage: {},
  dialog: { showOpenDialog: vi.fn(async () => {
    const selected = state.selections.shift();
    return { canceled: !selected, filePaths: selected ? [selected] : [] };
  }) },
}));

vi.mock('../../src/main/adapters/CodexCliAdapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/adapters/CodexCliAdapter')>();
  return {
    ...actual,
    detectCodexCli: async () => ({
      installed: true, loggedIn: true, runtimes: [{
        runtimeId: state.runtimeId, executablePath: process.execPath, executableLabel: 'fixture-codex.exe',
        environment: 'global_cli', environmentLabel: 'Fixture Codex', codexHome: state.home, installed: true, loggedIn: true,
      }],
    }),
    readCodexThreadsMetadata: (...args: Parameters<typeof actual.readCodexThreadsMetadata>) =>
      actual.readCodexThreadsMetadata(args[0], args[1], args[2], (_executable, cwd) => transport(cwd)),
    readCodexThreadMetadata: (...args: Parameters<typeof actual.readCodexThreadMetadata>) =>
      actual.readCodexThreadMetadata(args[0], args[1], args[2], (_executable, cwd) => transport(cwd)),
    getImportedCodexThreadLifecycle: (...args: Parameters<typeof actual.getImportedCodexThreadLifecycle>) =>
      actual.getImportedCodexThreadLifecycle(args[0], args[1], args[2], args[3], (_executable, cwd) => transport(cwd)),
    getBoundCodexThreadLifecycles: (...args: Parameters<typeof actual.getBoundCodexThreadLifecycles>) =>
      actual.getBoundCodexThreadLifecycles(args[0], args[1], args[2], (_executable, cwd) => transport(cwd)),
    searchCodexThreadHistory: (...args: Parameters<typeof actual.searchCodexThreadHistory>) =>
      actual.searchCodexThreadHistory(args[0], args[1], args[2], args[3], (_executable, cwd) => transport(cwd)),
    readCodexThreadHistory: (...args: Parameters<typeof actual.readCodexThreadHistory>) =>
      actual.readCodexThreadHistory(args[0], args[1], args[2], args[3], (_executable, cwd) => transport(cwd)),
    CodexCliAdapter: class extends actual.CodexCliAdapter {
      constructor(...args: ConstructorParameters<typeof actual.CodexCliAdapter>) {
        args[2] = (_executable, cwd) => transport(cwd);
        super(...args);
      }
    },
  };
});

vi.mock('../../src/main/adapters/CodexRegenerationNative', async original => {
  const actual = await original<typeof import('../../src/main/adapters/CodexRegenerationNative')>();
  return { ...actual, forkCodexForRegeneration: (request: import('../../src/main/adapters/CodexRegenerationNative').CodexForkRequest) => actual.forkCodexForRegeneration(request, (_exe, cwd) => transport(cwd)) };
});

function transport(cwd: string): CodexAppServerTransport {
  const events = new EventEmitter();
  return {
    connected: true,
    start: async () => {},
    close: async () => { state.closeCount++; },
    respond: () => {},
    onClose: () => () => {},
    onMessage: (handler) => {
      events.on('message', handler);
      return () => { events.off('message', handler); };
    },
    async request<T>(method: string, params?: Record<string, unknown>) {
      state.requests.push({ cwd, method, params });
      if (method === 'thread/read') {
        if (params?.threadId === state.forkThreadId) return { thread: { id: state.forkThreadId, cwd: state.forkCwd, path: state.file, name: '合成重答分支' } } as T;
        if (params?.threadId === state.thirdThreadId) {
          return { thread: { id: state.thirdThreadId, cwd: state.cwd, path: state.thirdFile, name: '同年另一条线程' } } as T;
        }
        if (params?.threadId === state.secondThreadId) {
          return { thread: { id: state.secondThreadId, cwd: state.cwd, path: state.secondFile, name: '同日另一条线程', updatedAt: 1_700_000_000 } } as T;
        }
        return { thread: { id: state.threadId, cwd: state.cwd, path: state.file, name: '合成历史', updatedAt: 1_800_000_000 } } as T;
      }
      if (method === 'thread/turns/list') {
        if (params?.threadId === state.forkThreadId) return { data: [{ id: 'older-turn', items: [] }] } as T;
        return { data: [{ id: params?.cursor ? 'older-turn' : 'history-turn', items: [{ type: 'userMessage', id: 'history-message', content: [{ type: 'text', text: params?.cursor ? '更早的历史' : '测试历史' }] }] }], nextCursor: params?.cursor ? null : 'older-cursor' } as T;
      }
      if (method === 'thread/fork') { state.forkCwd = String(params?.cwd); return { thread: { id: state.forkThreadId } } as T; }
      if (method === 'thread/resume') {
        if (state.writerInUse && params?.threadId === state.threadId) throw new Error(CODEX_THREAD_IN_USE);
        return { thread: { id: params?.threadId }, model: 'gpt-test' } as T;
      }
      if (method === 'turn/start') {
        const threadId = params?.threadId;
        const turnId = 'new-turn-' + state.requests.length;
        queueMicrotask(() => {
          const event: CodexRpcMessage = { method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } };
          events.emit('message', event);
        });
        return { turn: { id: turnId } } as T;
      }
      return {} as T;
    },
  };
}

it('imports with the native CWD, preserves a different partner default, and restores the same native ID after switching', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-codex-import-'));
  const partnerCwd = path.join(root, 'partner-default');
  const moved = path.join(root, 'renamed-project');
  state.root = path.join(root, 'app-data');
  state.cwd = path.join(root, 'codex-project');
  state.home = path.join(root, 'codex-home');
  const day = path.join(state.home, 'sessions', '2026', '11', '03');
  const currentDay = path.join(state.home, 'sessions', '2026', '11', '07');
  state.file = path.join(currentDay, 'current.jsonl');
  state.secondFile = path.join(day, 'second.jsonl.zst');
  const anotherMonth = path.join(state.home, 'sessions', '2026', '12', '03');
  const anotherYear = path.join(state.home, 'sessions', '2025', '11', '03');
  state.thirdFile = path.join(anotherMonth, 'third.jsonl');
  const changedFile = path.join(currentDay, 'changed.jsonl');
  await Promise.all([state.root, partnerCwd, state.cwd, day, currentDay, anotherMonth, anotherYear].map(directory => mkdir(directory, { recursive: true })));
  const writeHeader = (file: string, threadId: string) => {
    const content = JSON.stringify({ type: 'session_meta', payload: { id: threadId } }) + '\ninvalid body is not parsed\n';
    return writeFile(file, file.endsWith('.zst') ? zstdCompressSync(content) : content);
  };
  await Promise.all([
    ...[state.file + '.zst', changedFile, path.join(day, 'old.jsonl'), path.join(day, 'older.jsonl.zst')].map(file => writeHeader(file, state.threadId)),
    writeHeader(state.secondFile, state.secondThreadId),
    writeFile(path.join(day, 'invalid.jsonl'), '{}'),
    writeFile(path.join(day, 'invalid.jsonl.zst'), 'invalid zstd frame'),
    writeHeader(state.thirdFile, state.thirdThreadId),
    writeHeader(path.join(anotherYear, 'other-year.jsonl'), '00000000-0000-7000-8000-000000000004'),
  ]);

  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const sendEvent = vi.fn();
  const sender = Object.assign(new EventEmitter(), { send: sendEvent });
  const main = {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler),
    removeHandler: (channel: string) => handlers.delete(channel),
  } as unknown as IpcMain;
  const window = { webContents: sender, isDestroyed: () => false } as unknown as BrowserWindow;
  const invoke = <T = unknown>(channel: string, ...args: unknown[]) => handlers.get(channel)!({ sender }, ...args) as Promise<T>;
  const create = () => registerAgentIpc(main, () => window, { environment: {
    profile: 'autotest', label: 'Fixture', userDataDirectory: state.root, projectsDirectory: root,
    temporaryDirectory: root, appUserModelId: 'Asterium.Test', allowStartup: false, allowUpdates: false,
    restoreBackgroundServices: false, mcpPort: 0,
  } });
  let dispose = create();
  try {
    await invoke(AGENT_IPC.conversationMigrateHistory, { profile: prepareSingleChatProfile(createInitialState()), conversations: [] });
    const partnerId = 'partner-codex-fixture';
    const savePartner = () => invoke(AGENT_IPC.savePartnerProfile, {
      partnerId, publicIdentity: { displayName: '测试 Codex', mentionName: '测试', introduction: '', expertise: '' },
      connectionSettings: {
        adapterType: 'codex_cli', location: 'local', sessionMode: 'new',
        __studioRuntime: { persist: true, available: true, runtime: { kind: 'local', adapterType: 'codex_cli', workspaceGrantIds: [] } },
      },
      sourceMode: 'local_cli', management: { memoryMode: 'self_managed', personality: false, userProfile: false },
    });
    await savePartner();
    state.selections.push(partnerCwd);
    const grant = await invoke<{ grantId: string }>(AGENT_IPC.selectWorkspace, 'partner_root');
    await invoke(AGENT_IPC.syncPartnerWorkspace, { partnerId, cwdGrantId: grant.grantId, workspaceGrantIds: [] });

    type DirectoryPreview = import('../../src/shared/codexThreadImport').CodexThreadDirectoryPreview;
    const choose = (codexHome = state.home) => invoke<DirectoryPreview | null>(AGENT_IPC.chooseCodexThreadDirectory, {
      runtimeId: 'removed-runtime', runtimeEnvironment: 'global_cli', codexHome,
    });
    await expect(choose(path.join(root, 'another-codex-home'))).rejects.toThrow('重新检测');
    expect(await choose()).toBeNull();
    state.selections.push(root);
    await expect(choose()).rejects.toThrow('sessions');
    state.selections.push(path.join(state.home, 'sessions'));
    await expect(choose()).rejects.toThrow('年、月或日');
    state.selections.push(day);
    const directory = await choose();
    expect(dialog.showOpenDialog).toHaveBeenLastCalledWith(window, expect.objectContaining({
      defaultPath: path.join(state.home, 'sessions'), buttonLabel: '读取线程',
      properties: ['openDirectory', 'showHiddenFiles', 'dontAddToRecent'],
    }));
    expect(directory).toMatchObject({ date: '2026-11-03', unavailableCount: 2, threads: [
      { threadId: state.threadId, cwd: state.cwd, directoryAvailable: true, currentRecord: { date: '2026-11-07' } },
      { threadId: state.secondThreadId, title: '同日另一条线程' },
    ] });
    expect(state.requests.filter(request => request.method === 'thread/read').map(request => request.params))
      .toEqual([state.threadId, state.secondThreadId].map(threadId => ({ threadId, includeTurns: false })));
    const confirm = () => invoke<import('../../src/shared/codexThreadImport').CodexThreadImportResult>(AGENT_IPC.confirmCodexThreadImport, {
      partnerId, permissionMode: 'manual', selectionId: directory?.threads[0]?.selectionId,
    });
    const currentFile = state.file;
    state.file = changedFile;
    await expect(confirm()).rejects.toThrow('当前使用的记录已变化');
    state.file = currentFile;
    await writeHeader(currentFile, state.threadId);
    await unlink(currentFile + '.zst');
    const failActivation = vi.spyOn(NativeThreadBindingStore.prototype, 'activate').mockRejectedValueOnce(new Error('simulated interruption'));
    try {
      await expect(confirm()).rejects.toThrow('simulated interruption');
    } finally {
      failActivation.mockRestore();
    }
    await dispose();
    dispose = create();
    await savePartner();
    const restored = await invoke<import('../../src/shared/singleChatHistory').SingleChatHistorySnapshot>(AGENT_IPC.conversationOpenHistory, true);
    const recovered = restored.conversations.find(conversation => conversation.importedCodexThread);
    expect(recovered?.sessionId).toBe(state.threadId);
    expect(recovered?.workspaceBinding).toMatchObject({ version: 0, cwdGrantId: expect.any(String), directory: await realpath(state.cwd) });
    expect(recovered?.workspaceBinding?.cwdGrantId).not.toBe(grant.grantId);
    expect(await invoke(AGENT_IPC.getPartnerWorkspace, partnerId)).toMatchObject({ cwd: { grantId: grant.grantId, displayPath: partnerCwd } });
    state.selections.push(day);
    const reopened = (await choose())?.threads[0];
    if (!reopened) throw new Error('Expected a selected thread');
    const reopen = () => invoke<import('../../src/shared/codexThreadImport').CodexThreadImportResult>(AGENT_IPC.confirmCodexThreadImport, { partnerId, permissionMode: 'manual', selectionId: reopened.selectionId });
    const [first, repeated] = await Promise.all([reopen(), reopen()]);
    expect(first).toEqual(repeated);
    if (first.kind !== 'conversation') throw new Error('Expected an imported conversation');
    const conversationId = first.conversation.id;
    expect(conversationId).toBe(recovered?.id);

    // The next import starts in the same month and can still see both threads from the same day.
    state.selections.push(day);
    const nextDirectory = await choose();
    expect(dialog.showOpenDialog).toHaveBeenLastCalledWith(window, expect.objectContaining({
      defaultPath: await realpath(path.dirname(day)),
    }));
    expect(nextDirectory?.threads.map(thread => thread.threadId)).toEqual([state.threadId, state.secondThreadId]);
    const second = await invoke<import('../../src/shared/codexThreadImport').CodexThreadImportResult>(AGENT_IPC.confirmCodexThreadImport, {
      partnerId, permissionMode: 'manual', selectionId: nextDirectory?.threads[1]?.selectionId,
    });
    expect(second).toMatchObject({ kind: 'conversation', conversation: { sessionId: state.secondThreadId } });

    const month = path.dirname(day);
    const year = path.dirname(month);
    state.selections.push(month);
    const monthly = await choose();
    expect(monthly).toMatchObject({ date: '2026-11', unavailableCount: 2 });
    expect(monthly?.threads.map(thread => thread.threadId)).toEqual([state.threadId, state.secondThreadId]);
    expect(monthly?.threads[0]?.currentRecord).toBeUndefined();
    state.selections.push(year);
    const yearly = await choose();
    expect(dialog.showOpenDialog).toHaveBeenLastCalledWith(window, expect.objectContaining({ defaultPath: await realpath(year) }));
    expect(yearly).toMatchObject({ date: '2026', unavailableCount: 2 });
    expect(yearly?.threads.map(thread => thread.threadId)).toEqual([state.threadId, state.secondThreadId, state.thirdThreadId]);

    const send = (id: string, threadId: string, clientId: string) => invoke(AGENT_IPC.sendMessage, {
      adapterType: 'codex_cli', partnerId, partnerRootGrantId: grant.grantId, workspaceGrantIds: [], codexRuntimeId: state.runtimeId,
      command: { protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: clientId, clientMessageId: clientId,
        partnerId, conversationId: id, sessionId: threadId, connectionSource: 'local_cli', content: { type: 'text', text: '续接测试' } },
    });
    const waitForRun = async (count: number) => vi.waitFor(() => expect(sendEvent.mock.calls.filter(call => call[1]?.type === 'run.completed')).toHaveLength(count));

    await invoke(AGENT_IPC.conversationWriteHistory, { generation: restored.generation, changes: [{ conversationId: 'ordinary-chat',
      metadata: { id: 'ordinary-chat', partnerId, title: '合成普通对话', updatedAt: '2026-01-01T00:00:00.000Z',
        sessionId: 'ordinary-thread', partnerRoot: partnerCwd, partnerRootGrantId: grant.grantId }, upsert: [], remove: [] }] });
    await send('ordinary-chat', 'ordinary-thread', 'ordinary-message');
    await waitForRun(1);
    const beforeRetry = state.closeCount;
    state.writerInUse = true;
    await expect(send(conversationId, state.threadId, 'occupied')).rejects.toThrow(CODEX_THREAD_IN_USE);
    expect(state.closeCount).toBe(beforeRetry + 1);
    state.writerInUse = false;
    await send(conversationId, state.threadId, 'before-rename');
    await waitForRun(2);
    await vi.waitFor(() => expect(state.closeCount).toBe(beforeRetry + 2));
    expect(state.requests.filter(request => request.method === 'thread/resume')).toMatchObject([
      { cwd: await realpath(partnerCwd), params: { threadId: 'ordinary-thread', cwd: partnerCwd } },
      { cwd: await realpath(state.cwd), params: { threadId: state.threadId, cwd: await realpath(state.cwd), excludeTurns: true } },
      { cwd: await realpath(state.cwd), params: { threadId: state.threadId, cwd: await realpath(state.cwd), excludeTurns: true } },
    ]);

    const importedDirectory = await realpath(state.cwd);
    await rename(state.cwd, moved);
    const missingOriginalImport = await invoke<import('../../src/shared/codexThreadImport').CodexThreadImportResult>(AGENT_IPC.confirmCodexThreadImport, {
      partnerId, permissionMode: 'manual', selectionId: yearly?.threads.find(thread => thread.threadId === state.thirdThreadId)?.selectionId,
    });
    expect(missingOriginalImport).toMatchObject({ kind: 'conversation', conversation: { sessionId: state.thirdThreadId,
      workspaceBinding: { directory: state.cwd } } });
    const status = { partnerId, conversationId };
    await expect(invoke(AGENT_IPC.codexImportedWorkspaceStatus, status)).resolves.toEqual({ directory: importedDirectory, available: false });
    await expect(send(conversationId, state.threadId, 'original-directory-missing')).rejects.toThrow();
    await expect(invoke(AGENT_IPC.getLocalThreadLifecycles, { ...status, adapterType: 'codex_cli', threadIds: [state.threadId] })).resolves.toMatchObject([{ state: 'active' }]);
    await expect(invoke(AGENT_IPC.chooseCodexImportedDirectory, status)).resolves.toBeNull();
    state.selections.push(state.root);
    await expect(invoke(AGENT_IPC.chooseCodexImportedDirectory, status)).rejects.toThrow('不可访问');
    state.selections.push(moved);
    await expect(invoke(AGENT_IPC.chooseCodexImportedDirectory, status)).resolves.toEqual({ directory: moved, available: true });
    const history = await invoke(AGENT_IPC.readCodexHistory, { ...status, threadId: state.threadId });
    expect(history).toMatchObject({ turns: [{ id: 'history-turn' }], nextCursor: 'older-cursor' });
    await expect(invoke(AGENT_IPC.readCodexHistory, { ...status, threadId: state.threadId, cursor: 'older-cursor' })).resolves.toMatchObject({ turns: [{ id: 'older-turn' }] });
    await expect(invoke(AGENT_IPC.searchCodexHistory, { ...status, threadId: state.threadId, query: '更早的历史' })).resolves.toMatchObject({ hits: [{ turnId: 'older-turn' }] });

    await dispose();
    dispose = create();
    await expect(invoke(AGENT_IPC.codexImportedWorkspaceStatus, status)).resolves.toEqual({ directory: moved, available: true });
    await send(conversationId, state.threadId, 'after-restart');
    await waitForRun(3);
    expect(state.requests.filter(request => request.method === 'thread/resume').at(-1)).toMatchObject({
      cwd: await realpath(moved), params: { threadId: state.threadId, cwd: await realpath(moved), excludeTurns: true },
    });
    expect(state.requests.filter(request => request.method === 'thread/start' || request.method === 'thread/fork')).toEqual([]);
    expect(state.requests.filter(request => request.method === 'turn/start').at(-1)?.params?.cwd).toBe(await realpath(moved));
    expect(await readFile(state.file, 'utf8')).toContain('invalid body is not parsed');

    // The real IPC/runtime/store path accepts regeneration only after Main
    // resolves native history, and keeps the moved CWD and original import source.
    const beforeSnapshot = await invoke<import('../../src/shared/singleChatHistory').SingleChatHistorySnapshot>(AGENT_IPC.conversationOpenHistory, true);
    await invoke(AGENT_IPC.conversationWriteHistory, { generation: beforeSnapshot.generation, changes: [{ conversationId, upsert: [
      { id: 'fixture-source-user', authorId: ASTERIUM_USER_ID, content: '测试历史', createdAt: '00:00' },
      { id: 'assistant-history-turn', authorId: partnerId, content: '原来的回复', runId: 'history-turn', createdAt: '00:00' },
    ], remove: [] }] });
    const regen = { adapterType: 'codex_cli', partnerId, partnerRootGrantId: grant.grantId, workspaceGrantIds: [], codexRuntimeId: state.runtimeId,
      command: { protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'fixture-regen', clientMessageId: 'fixture-regen',
        partnerId, conversationId, sessionId: state.threadId, connectionSource: 'local_cli', content: { type: 'text', text: '界面文字不能代替原生输入' }, codexRegenerate: { turnId: 'history-turn' },
        messageId: 'fixture-source-user', sourceMessage: { messageId: 'fixture-source-user', authorType: 'user', authorId: ASTERIUM_USER_ID, content: '测试历史', createdAt: '00:00' } } };
    const stale = structuredClone(regen); stale.command.clientMessageId = 'fixture-stale-regen'; stale.command.commandId = 'fixture-stale-regen';
    stale.command.codexRegenerate.turnId = 'stale-turn'; stale.command.sourceMessage.content = '失败重答不能覆盖旧问题';
    await expect(invoke(AGENT_IPC.sendMessage, stale)).rejects.toThrow('TURN_CHANGED');
    const afterFailure = await invoke<import('../../src/shared/singleChatHistory').SingleChatHistoryPage>(AGENT_IPC.conversationReadHistoryPage, { conversationId });
    expect(afterFailure.messages.map(message => message.content)).toEqual(['测试历史', '原来的回复']);
    const beforeRegeneration = state.requests.filter(item => item.method === 'turn/start').length;
    const receipt = await invoke<{ sessionId: string }>(AGENT_IPC.sendMessage, structuredClone(regen));
    await waitForRun(4);
    expect(receipt.sessionId).toBe(state.forkThreadId);
    expect(await invoke(AGENT_IPC.sendMessage, structuredClone(regen))).toEqual(receipt);
    expect(state.requests.filter(item => item.method === 'turn/start')).toHaveLength(beforeRegeneration + 1);
    expect(state.requests.filter(item => item.method === 'turn/start').at(-1)?.params?.input).toEqual([{ type: 'text', text: '测试历史' }]);
    expect(state.requests.find(item => item.method === 'thread/fork')).toMatchObject({ cwd: await realpath(moved), params: { threadId: state.threadId, lastTurnId: 'older-turn', cwd: await realpath(moved) } });
    const after = await invoke<import('../../src/shared/singleChatHistory').SingleChatHistorySnapshot>(AGENT_IPC.conversationOpenHistory, true);
    expect(after.conversations.find(item => item.id === conversationId)).toMatchObject({ sessionId: state.forkThreadId, importedCodexThread: true });
    state.selections.push(year);
    const newSelection = await choose();
    await savePartner();
    const reopenedOriginal = await invoke<import('../../src/shared/codexThreadImport').CodexThreadImportResult>(AGENT_IPC.confirmCodexThreadImport, {
      partnerId, permissionMode: 'manual', selectionId: newSelection?.threads.find(thread => thread.threadId === state.threadId)?.selectionId,
    });
    expect(reopenedOriginal).toMatchObject({ kind: 'conversation', conversation: { id: conversationId, sessionId: state.forkThreadId } });
    await dispose(); dispose = create();
    const restarted = await invoke<import('../../src/shared/singleChatHistory').SingleChatHistorySnapshot>(AGENT_IPC.conversationOpenHistory, true);
    expect(restarted.conversations.find(item => item.id === conversationId)).toMatchObject({ sessionId: state.forkThreadId, importedCodexThread: true });
    await expect(invoke(AGENT_IPC.getLocalThreadLifecycles, { ...status, adapterType: 'codex_cli', threadIds: [state.forkThreadId] })).resolves.toMatchObject([{ state: 'active' }]);
  } finally {
    await dispose();
    await testRm(root, { recursive: true, force: true });
  }
});
