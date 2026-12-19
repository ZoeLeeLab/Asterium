// @vitest-environment node
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import type { BrowserWindow, IpcMain } from 'electron';
import { registerAgentIpc } from '../../src/main/agentIpc';
import { DESKTOP_IPC as IPC } from '../../src/shared/desktopIpc';
import type { ClaudeSessionImport } from '../../src/shared/agentProtocol';
import type { NativeSessionDiscovery, NativeSessionImportResult } from '../../src/shared/nativeSessionImport';
import { createInitialState } from '../../src/renderer/data/initialState';
import { prepareSingleChatProfile } from '../../src/renderer/app/persistence';
import { NativeThreadBindingStore } from '../../src/main/studio/NativeThreadBindingStore';
import { testRm } from '../helpers/autoTest.mjs';
import { AGENT_PROTOCOL_VERSION, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { ASTERIUM_USER_ID } from '../../src/shared/identity';

const fixture = vi.hoisted(() => ({ profile: '', home: '', choices: [] as string[], sessions: [] as Array<{ sessionId: string; title: string; cwd: string }>, calls: [] as Array<{ method: string; params: unknown }>,
  claudeQueries: [] as Array<{ prompt: unknown; options: Record<string, unknown> }>, claudeDetections: 0, claudeFailure: false, events: [] as Array<{ type?: string }> }));
vi.mock('../../src/main/adapters/ClaudeCodeAdapter', async original => ({ ...await original<typeof import('../../src/main/adapters/ClaudeCodeAdapter')>(),
  detectClaudeCode: vi.fn<typeof import('../../src/main/adapters/ClaudeCodeAdapter').detectClaudeCode>(async () => {
    fixture.claudeDetections++;
    return { installed: true, loggedIn: true, executablePath: process.execPath, executableLabel: 'fixture-claude.exe', version: '2.1.292' };
  }) }));
vi.mock('../../src/main/adapters/ClaudeCliTransport', async original => ({ ...await original<typeof import('../../src/main/adapters/ClaudeCliTransport')>(),
  query: (input: { prompt: unknown; options: Record<string, unknown> }) => {
    fixture.claudeQueries.push(input);
    const iterator = (async function* () {
      if (fixture.claudeFailure) throw new Error('synthetic CLI failure');
      const session_id = String(input.options.sessionId ?? input.options.resume);
      yield { type: 'system', subtype: 'init', session_id };
      yield { type: 'assistant', session_id, message: { content: [{ type: 'text', text: '原生新回复' }] } };
      const directory = path.join(fixture.home, '.claude', 'projects', 'fixture-project');
      await mkdir(directory, { recursive: true });
      const parent = '00000002-0000-4000-8000-000000000002';
      await writeFile(path.join(directory, session_id + '.jsonl'), [
        { type: 'attachment', uuid: parent, sessionId: session_id, cwd: input.options.cwd },
        { type: 'user', uuid: '00000004-0000-4000-8000-000000000004', parentUuid: parent, sessionId: session_id, cwd: input.options.cwd, message: { content: input.prompt } },
        { type: 'assistant', uuid: 'fixture-native-reply', sessionId: session_id, cwd: input.options.cwd, message: { content: [{ type: 'text', text: '原生新回复' }] } },
      ].map(row => JSON.stringify(row)).join('\n') + '\n');
      yield { type: 'result', subtype: 'success', result: '原生新回复', is_error: false, session_id };
    })();
    return Object.assign(iterator, { close: () => {} });
  } }));
vi.mock('electron', () => ({ app: { getPath: () => fixture.profile, getAppPath: () => process.cwd(), isPackaged: false, whenReady: async () => {} },
  BrowserWindow: class {}, clipboard: {}, safeStorage: {}, shell: {}, session: { defaultSession: { resolveProxy: async () => 'DIRECT' } }, dialog: { showOpenDialog: async () => {
    const file = fixture.choices.shift(); return { canceled: !file, filePaths: file ? [file] : [] };
  } } }));
vi.mock('../../src/main/runtime/AntigravityInstallation', () => ({ AntigravityInstallation: class {
  executable = async () => 'fixture-agy.exe'; detect = async () => ({ installed: true });
} }));
vi.mock('../../src/main/adapters/AntigravityAcpClient', async original => ({
  ...await original<typeof import('../../src/main/adapters/AntigravityAcpClient')>(),
  AntigravityAcpClient: class {
    request = async (method: string, params: unknown) => {
      fixture.calls.push({ method, params });
      if (method === 'initialize') return { protocolVersion: 1, agentInfo: { name: 'Antigravity' }, agentCapabilities: { sessionCapabilities: { list: {} } } };
      if (method === 'session/list') return { sessions: fixture.sessions };
      throw new Error('No native execution allowed in metadata fixtures');
    };
    close() {}
  },
}));

async function setup(run: (f: {
  a: string; b: string; c: string; file: string; sessionId: string;
  invoke: <T = unknown>(channel: string, value?: unknown) => Promise<T>;
  save: (id: string, adapter: 'claude_code' | 'antigravity_acp', withDefault: boolean) => Promise<void>;
  select: (adapter: 'claude_code' | 'antigravity_acp') => Promise<string>;
  switchSender: () => void;
}) => Promise<void>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-native-import-'));
  fixture.profile = path.join(root, 'profile'); fixture.home = root; fixture.choices.length = 0; fixture.calls.length = 0;
  fixture.claudeQueries.length = 0; fixture.claudeDetections = 0; fixture.claudeFailure = false; fixture.events.length = 0;
  const a = path.join(root, 'native-A'), b = path.join(root, 'default-B'), c = path.join(root, 'changed-C');
  const sessionId = '00000001-0000-4000-8000-000000000001', file = path.join(root, '.claude', 'projects', 'fixture-project', sessionId + '.jsonl');
  await Promise.all([fixture.profile, a, b, c, path.dirname(file)].map(dir => mkdir(dir, { recursive: true })));
  await writeFile(file, JSON.stringify({ sessionId, cwd: a }) + '\n');
  fixture.sessions = [{ sessionId, cwd: a, title: '合成原生会话' }];
  const home = vi.spyOn(os, 'homedir').mockReturnValue(root);
  // This fixture must work without a locally installed or signed-in native CLI.
  vi.stubEnv('USERPROFILE', root);
  vi.stubEnv('PATH', path.join(root, 'no-native-cli-on-path'));
  let sender = Object.assign(new EventEmitter(), { send: vi.fn((_channel: string, event: { type?: string }) => fixture.events.push(event)), isDestroyed: () => false });
  const handlers = new Map<string, (event: unknown, value: unknown) => unknown>();
  const main = { handle: (name: string, handler: (event: unknown, value: unknown) => unknown) => { expect(handlers.has(name)).toBe(false); handlers.set(name, handler); },
    removeHandler: (name: string) => handlers.delete(name) } as unknown as IpcMain;
  const invoke = async <T,>(channel: string, value?: unknown) => await handlers.get(channel)!({ sender }, value) as T;
  const dispose = registerAgentIpc(main, () => ({ webContents: sender, isDestroyed: () => false }) as unknown as BrowserWindow, { environment: {
    profile: 'autotest', label: 'Fixture', userDataDirectory: fixture.profile, projectsDirectory: path.join(root, 'projects'), temporaryDirectory: root,
    appUserModelId: 'Asterium.Test', allowStartup: false, allowUpdates: false, restoreBackgroundServices: false, mcpPort: 0,
  } });
  try {
    await invoke(IPC.conversationMigrateHistory, { profile: prepareSingleChatProfile(createInitialState()), conversations: [] });
    const save = async (id: string, adapter: 'claude_code' | 'antigravity_acp', withDefault: boolean) => {
      await invoke(IPC.savePartnerProfile, { partnerId: id, sourceMode: 'local_cli', publicIdentity: { displayName: id, mentionName: id, introduction: '', expertise: '' },
        management: { personality: false, userProfile: false, memoryMode: 'none' }, connectionSettings: { adapterType: adapter, location: 'local', sessionMode: 'new',
          __studioRuntime: { persist: true, available: true, runtime: { kind: 'local', adapterType: adapter, workspaceGrantIds: [] } } } });
      if (withDefault) {
        fixture.choices.push(b);
        const grant = await invoke<{ grantId: string }>(IPC.selectWorkspace, 'partner_root');
        await invoke(IPC.syncPartnerWorkspace, { partnerId: id, cwdGrantId: grant.grantId, workspaceGrantIds: [] });
      }
    };
    const select = async (adapter: 'claude_code' | 'antigravity_acp') => {
      if (adapter === 'claude_code') { fixture.choices.push(file); return (await invoke<ClaudeSessionImport>(IPC.importClaudeSession)).selectionId; }
      return (await invoke<NativeSessionDiscovery>(IPC.discoverAntigravitySessions)).sessions[0].selectionId;
    };
    await run({ a, b, c, file, sessionId, invoke, save, select, switchSender: () => { sender = Object.assign(new EventEmitter(), { send: vi.fn(), isDestroyed: () => false }); } });
    expect(fixture.calls.every(call => ['initialize', 'session/list'].includes(call.method))).toBe(true);
  } finally {
    try { await dispose(); }
    finally { home.mockRestore(); vi.unstubAllEnvs(); await testRm(root, { recursive: true, force: true }); }
  }
  expect(handlers.size).toBe(0);
}

it('runs imported Claude regeneration through real Main/runtime/adapter wiring and returns to the old branch on failure', async () => {
  await setup(async ({ a, file, sessionId, invoke, save, select }) => {
    const partnerId = 'fixture-claude-regen'; await save(partnerId, 'claude_code', true);
    const selectionId = await select('claude_code');
    const imported = await invoke<NativeSessionImportResult>(IPC.confirmNativeSessionImport, { selectionId, partnerId, permissionMode: 'manual' });
    if (imported.kind !== 'conversation') throw Error('fixture import failed');
    const conversationId = imported.conversation.id, parent = '00000002-0000-4000-8000-000000000002', user = '00000003-0000-4000-8000-000000000003';
    const rows = [{ sessionId, cwd: a, type: 'attachment', uuid: parent },
      { sessionId, cwd: a, type: 'user', uuid: user, parentUuid: parent, message: { content: '原问题' } },
      { sessionId, cwd: a, type: 'assistant', uuid: 'fixture-reply', message: { content: [{ type: 'text', text: '原回复' }] } }];
    await writeFile(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
    const snapshot = await invoke<import('../../src/shared/singleChatHistory').SingleChatHistorySnapshot>(IPC.conversationOpenHistory, true);
    await invoke(IPC.conversationWriteHistory, { generation: snapshot.generation, changes: [{ conversationId, upsert: [
      { id: 'fixture-user', authorId: ASTERIUM_USER_ID, content: '原问题', createdAt: '00:00' },
      { id: 'fixture-assistant', authorId: partnerId, content: '原回复', runId: 'fixture-old-run', createdAt: '00:00' },
    ], remove: [] }] });
    const command: SendMessageCommand = { protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'fixture-regeneration', clientMessageId: 'fixture-regeneration',
      partnerId, conversationId, connectionSource: 'local_cli', sessionId, messageId: 'fixture-user', content: { type: 'text', text: '新问题' },
      sourceMessage: { messageId: 'fixture-user', authorType: 'user', authorId: ASTERIUM_USER_ID, content: '新问题', createdAt: '00:00' },
      claudeRegenerate: { runId: 'fixture-old-run', replacementText: '新问题' } };
    const request = { adapterType: 'claude_code', partnerId, workspaceGrantIds: [], partnerRootGrantId: imported.conversation.workspaceBinding?.cwdGrantId, command };
    await writeFile(file, [{ ...rows[1], parentUuid: null }, rows[2]].map(row => JSON.stringify(row)).join('\n') + '\n');
    const firstAttempt = structuredClone(request); firstAttempt.command.commandId = 'fixture-first'; firstAttempt.command.clientMessageId = 'fixture-first';
    await expect(invoke(IPC.sendMessage, firstAttempt)).rejects.toThrow('FIRST_TURN_UNSUPPORTED');
    expect(fixture.claudeDetections).toBeGreaterThan(0);
    expect(fixture.claudeQueries).toHaveLength(0);
    await writeFile(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
    const original = await readFile(file);
    const receipt = await invoke<{ sessionId: string; runId: string }>(IPC.sendMessage, structuredClone(request));
    await vi.waitFor(() => expect(fixture.events.some(e => e.type === 'run.completed')).toBe(true));
    expect(await invoke(IPC.sendMessage, structuredClone(request))).toEqual(receipt); expect(fixture.claudeQueries).toHaveLength(1);
    expect(fixture.claudeQueries[0]).toMatchObject({ prompt: '新问题', options: { cwd: a, sessionId: receipt.sessionId, resume: sessionId, forkSession: true, resumeSessionAt: parent, resumeDropsTurn: user } });
    expect(await readFile(file)).toEqual(original);
    const after = await invoke<import('../../src/shared/singleChatHistory').SingleChatHistorySnapshot>(IPC.conversationOpenHistory, true);
    expect(after.conversations.find(c => c.id === conversationId)?.sessionId).toBe(receipt.sessionId);
    await invoke(IPC.conversationWriteHistory, { generation: after.generation, changes: [{ conversationId, upsert: [
      { id: 'fixture-new-assistant', authorId: partnerId, content: '原生新回复', runId: receipt.runId, createdAt: '00:00' },
    ], remove: [] }] });
    fixture.claudeFailure = true;
    const failed = structuredClone(request); failed.command.sessionId = receipt.sessionId;
    failed.command.commandId = 'fixture-failed-regen'; failed.command.clientMessageId = 'fixture-failed-regen';
    failed.command.claudeRegenerate = { runId: receipt.runId, replacementText: '失败修改不能覆盖问题' };
    failed.command.sourceMessage!.content = '失败修改不能覆盖问题';
    await invoke(IPC.sendMessage, failed);
    await vi.waitFor(() => expect(fixture.events.some(e => e.type === 'run.failed')).toBe(true));
    const rolledBack = await invoke<import('../../src/shared/singleChatHistory').SingleChatHistorySnapshot>(IPC.conversationOpenHistory, true);
    expect(rolledBack.conversations.find(c => c.id === conversationId)?.sessionId).toBe(receipt.sessionId);
    const restoredPage = await invoke<import('../../src/shared/singleChatHistory').SingleChatHistoryPage>(IPC.conversationReadHistoryPage, { conversationId });
    expect(restoredPage.messages.map(m => m.content)).toEqual(['新问题', '原生新回复']); expect(fixture.claudeQueries).toHaveLength(2);
    const reimported = await invoke<NativeSessionImportResult>(IPC.confirmNativeSessionImport, { partnerId, permissionMode: 'manual', selectionId: await select('claude_code') });
    expect(reimported).toMatchObject({ kind: 'conversation', conversation: { id: conversationId, sessionId: receipt.sessionId } });
  });
});

it.each(['claude_code', 'antigravity_acp'] as const)('keeps a configured default and imports %s into a separate native-CWD conversation', async adapter => {
  await setup(async ({ a, b, c, sessionId, invoke, save, select }) => {
    await save('fixture-partner', adapter, true);
    const selectionId = await select(adapter);
    const request = { partnerId: 'fixture-partner', selectionId, permissionMode: 'manual' };
    const result = await invoke<NativeSessionImportResult>(IPC.confirmNativeSessionImport, request);
    expect(result).toMatchObject({ kind: 'conversation', conversation: { sessionId, importedNativeSession: { adapterType: adapter, originalCwd: await realpath(a) }, workspaceBinding: { directory: await realpath(a) } } });
    if (result.kind !== 'conversation') throw new Error('Expected conversation');
    expect(await invoke(IPC.getPartnerWorkspace, 'fixture-partner')).toMatchObject({ cwd: { displayPath: b } });
    await expect(invoke(IPC.confirmNativeSessionImport, request)).resolves.toEqual(result);
    fixture.choices.push(c);
    const grant = await invoke<{ grantId: string }>(IPC.selectWorkspace, 'workspace');
    const change = { partnerId: 'fixture-partner', conversationId: result.conversation.id, cwdGrantId: grant.grantId, expectedVersion: 0 };
    if (adapter === 'claude_code') {
      await expect(invoke(IPC.changeConversationWorkspace, change)).resolves.toMatchObject({ sessionId, workspaceBinding: { directory: await realpath(c), version: 1 } });
      const repeated = await invoke<NativeSessionImportResult>(IPC.confirmNativeSessionImport, request);
      expect(repeated).toMatchObject({ kind: 'conversation', conversation: { id: result.conversation.id, sessionId, workspaceBinding: { directory: await realpath(c) } } });
    } else await expect(invoke(IPC.changeConversationWorkspace, change)).rejects.toThrow('UNSUPPORTED');
  });
});

it.each(['claude_code', 'antigravity_acp'] as const)('adopts the native directory only for an empty %s default', async adapter => {
  await setup(async ({ a, invoke, save, select }) => {
    await save('fixture-empty', adapter, false);
    const selectionId = await select(adapter);
    await invoke(IPC.confirmNativeSessionImport, { selectionId, partnerId: 'fixture-empty', permissionMode: 'manual' });
    expect(await invoke(IPC.getPartnerWorkspace, 'fixture-empty')).toMatchObject({ cwd: { displayPath: await realpath(a) } });
  });
});

it('rejects unknown, cross-window, wrong-adapter and cross-partner imports without changing defaults', async () => {
  await setup(async ({ b, invoke, save, select, switchSender }) => {
    await save('fixture-cc', 'claude_code', true); await save('fixture-agy', 'antigravity_acp', true);
    await expect(invoke(IPC.prepareNativeSessionImport, b)).rejects.toThrow('重新选择');
    const selectionId = await select('claude_code');
    await expect(invoke(IPC.confirmNativeSessionImport, { selectionId, partnerId: 'fixture-agy', permissionMode: 'manual' })).rejects.toThrow('对应的本地伙伴');
    await invoke(IPC.confirmNativeSessionImport, { selectionId, partnerId: 'fixture-cc', permissionMode: 'manual' });
    await save('fixture-other-cc', 'claude_code', true);
    expect(await invoke(IPC.confirmNativeSessionImport, { selectionId, partnerId: 'fixture-other-cc', permissionMode: 'manual' })).toMatchObject({ kind: 'bound_elsewhere' });
    expect(await invoke(IPC.getPartnerWorkspace, 'fixture-other-cc')).toMatchObject({ cwd: { displayPath: b } });
    switchSender();
    await expect(invoke(IPC.prepareNativeSessionImport, selectionId)).rejects.toThrow('重新选择');
  });
});

it('recovers a persisted import after activation is interrupted and preserves authoritative directory provenance', async () => {
  await setup(async ({ a, sessionId, invoke, save, select, file }) => {
    await save('fixture-cc', 'claude_code', true);
    const selectionId = await select('claude_code'), request = { selectionId, partnerId: 'fixture-cc', permissionMode: 'manual' };
    const fail = vi.spyOn(NativeThreadBindingStore.prototype, 'activate').mockRejectedValueOnce(new Error('synthetic interruption'));
    await expect(invoke(IPC.confirmNativeSessionImport, request)).rejects.toThrow('synthetic interruption'); fail.mockRestore();
    const history = await invoke<import('../../src/shared/singleChatHistory').SingleChatHistorySnapshot>(IPC.conversationOpenHistory, true);
    const imported = history.conversations.find(c => c.sessionId === sessionId)!;
    const { messages: _messages, ...metadata } = imported; void _messages;
    await invoke(IPC.conversationWriteHistory, { generation: history.generation, changes: [{ conversationId: imported.id, metadata: { ...metadata,
      sessionId: 'forged-thread', importedNativeSession: { adapterType: 'antigravity_acp', originalCwd: 'forged' }, workspaceBinding: { version: 55, directory: 'forged' } }, upsert: [], remove: [] }] });
    const repeated = await invoke<NativeSessionImportResult>(IPC.confirmNativeSessionImport, request);
    expect(repeated).toMatchObject({ kind: 'conversation', conversation: { sessionId, importedNativeSession: { adapterType: 'claude_code', originalCwd: await realpath(a) }, workspaceBinding: { version: 0, directory: await realpath(a) } } });
    expect(await readFile(file, 'utf8')).toBe(JSON.stringify({ sessionId, cwd: a }) + '\n');
  });
});

it('expires selections and revalidates the current native CWD before saving an import', async () => {
  await setup(async ({ b, file, sessionId, invoke, save, select }) => {
    await save('fixture-cc', 'claude_code', false);
    const selectionId = await select('claude_code');
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 16 * 60_000);
    try { await expect(invoke(IPC.prepareNativeSessionImport, selectionId)).rejects.toThrow('重新选择'); }
    finally { now.mockRestore(); }
    await writeFile(file, JSON.stringify({ sessionId, cwd: b }) + '\n');
    await expect(invoke(IPC.confirmNativeSessionImport, { selectionId, partnerId: 'fixture-cc', permissionMode: 'manual' })).rejects.toThrow('目录已变化');
    expect(await invoke(IPC.getPartnerWorkspace, 'fixture-cc')).not.toHaveProperty('cwd');
  });
});

it('preserves the official Antigravity CWD spelling when it points through a directory alias', async () => {
  await setup(async ({ a, invoke, save, select }) => {
    const alias = path.join(path.dirname(a), 'native-alias');
    await symlink(a, alias, process.platform === 'win32' ? 'junction' : 'dir');
    fixture.sessions[0].cwd = alias;
    await save('fixture-agy', 'antigravity_acp', false);
    const selectionId = await select('antigravity_acp');
    expect(await invoke(IPC.prepareNativeSessionImport, selectionId)).toMatchObject({ cwd: alias, workspaceGrant: { displayPath: alias } });
    await invoke(IPC.confirmNativeSessionImport, { selectionId, partnerId: 'fixture-agy', permissionMode: 'manual' });
    expect(await invoke(IPC.getPartnerWorkspace, 'fixture-agy')).toMatchObject({ cwd: { displayPath: alias } });
  });
});
