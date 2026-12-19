// @vitest-environment node
import { mkdir, mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { CodexRegenerationService } from '../../src/main/conversation/CodexRegenerationService';
import { SingleChatHistoryStore } from '../../src/main/conversation/SingleChatHistoryStore';
import { NativeThreadBindingStore } from '../../src/main/studio/NativeThreadBindingStore';
import { createInitialState } from '../../src/renderer/data/initialState';
import { prepareSingleChatProfile } from '../../src/renderer/app/persistence';
import { AGENT_PROTOCOL_VERSION, type PartnerEvent, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { ASTERIUM_USER_ID } from '../../src/shared/identity';
import { codexRegenerationInput } from '../../src/main/adapters/CodexRegenerationNative';
import { testRm } from '../helpers/autoTest.mjs';

async function setup(run: (f: {
  service: CodexRegenerationService; history: SingleChatHistoryStore; bindings: NativeThreadBindingStore; command: SendMessageCommand;
  prepare: () => Promise<void>; event: (type: 'run.completed' | 'run.failed' | 'run.cancelled') => PartnerEvent;
  restored: () => CodexRegenerationService; fork: ReturnType<typeof vi.fn>; id: string; cwd: string;
}) => Promise<void>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-codex-regen-')), cwd = path.join(root, 'cwd'); await mkdir(cwd);
  const history = new SingleChatHistoryStore(root), bindings = new NativeThreadBindingStore(path.join(root, 'bindings.json'));
  await history.initialize(async () => ({ profile: prepareSingleChatProfile(createInitialState()), conversations: [], deletedConversationIds: [] }));
  const binding = await bindings.reserveCodexImport('fixture-partner', 'fixture-source', { originalCwd: cwd, directory: cwd, runtimeId: 'fixture-runtime', runtimeEnvironment: 'global_cli', codexHome: path.join(root, 'codex-home') });
  await bindings.activate(binding.bindingId, 'fixture-source');
  const id = binding.conversationId;
  await history.createImportedCodexConversation({ id, partnerId: 'fixture-partner', sessionId: 'fixture-source', importedCodexThread: true, title: '合成导入对话', updatedAt: '', workspaceBinding: { version: 2, directory: cwd, cwdGrantId: 'fixture-current-cwd' } });
  const snapshot = (await history.open())!;
  await history.write({ generation: snapshot.generation, changes: [{ conversationId: id, upsert: [
    { id: 'fixture-user', authorId: ASTERIUM_USER_ID, content: '原问题', createdAt: '00:00' },
    { id: 'assistant-fixture-turn', runId: 'fixture-turn', authorId: 'fixture-partner', content: '原回复', createdAt: '00:00' },
  ], remove: [] }] });
  const command: SendMessageCommand = { protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'fixture-command', clientMessageId: 'fixture-client',
    partnerId: 'fixture-partner', conversationId: id, connectionSource: 'local_cli', sessionId: 'fixture-source', messageId: 'fixture-user',
    sourceMessage: { messageId: 'fixture-user', authorType: 'user', authorId: ASTERIUM_USER_ID, content: '新问题', createdAt: '00:00' },
    content: { type: 'text', text: '新问题' }, codexRegenerate: { turnId: 'fixture-turn', replacementText: '新问题' } };
  const fork = vi.fn(async () => ({ threadId: 'fixture-fork', input: [{ type: 'text', text: 'native-only' }] }));
  const create = () => new CodexRegenerationService({ history, bindings, deletions: { isDeleted: async () => false }, hidden: async () => ({ turnIds: new Set(), userMessageIds: new Set() }), fork });
  const service = create();
  const event = (type: 'run.completed' | 'run.failed' | 'run.cancelled') => ({ ...command, type, eventId: type, runId: 'fixture-new-turn', sequence: 1, occurredAt: '',
    ...(type === 'run.completed' ? { finishReason: 'end_turn' } : type === 'run.cancelled' ? { reason: 'cancelled' } : { error: { code: 'FIXTURE', message: 'synthetic', stage: 'adapter', retryable: true } }) } as PartnerEvent);
  try { await run({ service, history, bindings, command, event, restored: create, fork, id, cwd,
    prepare: () => service.prepare(command, 'fixture-executable', cwd, [cwd], async () => {}) }); }
  finally { await history.flush(); await testRm(root, { recursive: true, force: true }); }
}

it('keeps the runtime and CWD while Main changes the active native ID and commits one reply replacement', async () => {
  await setup(async f => {
    await f.prepare();
    expect(f.command.sessionId).toBe('fixture-fork'); expect(codexRegenerationInput(f.command)).toEqual([{ type: 'text', text: 'native-only' }]);
    expect(await f.bindings.getForScope('fixture-partner', 'single', f.id)).toMatchObject({ nativeThreadId: 'fixture-fork', importedCodexSourceThreadId: 'fixture-source', importedCodexWorkspace: { runtimeId: 'fixture-runtime', directory: f.cwd } });
    const state = (await f.history.open())!, metadata = (await f.history.readMetadata(f.id))!;
    await f.history.write({ generation: state.generation, changes: [{ conversationId: f.id, metadata: { ...metadata, sessionId: 'forged', importedCodexThread: false }, upsert: [], remove: [] }] });
    expect(await f.history.readMetadata(f.id)).toMatchObject({ sessionId: 'fixture-fork', importedCodexThread: true, workspaceBinding: { directory: f.cwd, version: 2 } });
    await f.service.observe(f.event('run.completed'), f.command);
    expect((await f.history.readPage({ conversationId: f.id }))?.messages.map(m => m.content)).toEqual(['新问题']);
    expect((await f.bindings.getForScope('fixture-partner', 'single', f.id))?.codexRegeneration).toBeUndefined();
    const reopened = await f.bindings.reserveCodexImport('fixture-partner', 'fixture-source', { originalCwd: f.cwd, directory: f.cwd, runtimeId: 'unused', runtimeEnvironment: 'global_cli', codexHome: 'unused' });
    expect(reopened.conversationId).toBe(f.id); expect(reopened.nativeThreadId).toBe('fixture-fork');
  });
});

it.each(['run.failed', 'run.cancelled'] as const)('restores the old native binding and reply on %s', async type => {
  await setup(async f => {
    await f.prepare(); await f.service.observe(f.event(type), f.command);
    expect(await f.history.readMetadata(f.id)).toMatchObject({ sessionId: 'fixture-source' });
    expect((await f.history.readPage({ conversationId: f.id }))?.messages.map(m => m.content)).toEqual(['原问题', '原回复']);
    expect((await f.bindings.getForScope('fixture-partner', 'single', f.id))?.nativeThreadId).toBe('fixture-source');
  });
});

it('compensates an incomplete branch after restart without another model/fork invocation', async () => {
  await setup(async f => {
    await f.prepare(); expect(await f.restored().recover()).toBe(true);
    expect((await f.history.readMetadata(f.id))?.sessionId).toBe('fixture-source'); expect(f.fork).toHaveBeenCalledTimes(1);
    expect(await f.restored().recover()).toBe(false);
  });
});

it('finishes a durably completed result after a checkpoint failure without rolling it back', async () => {
  await setup(async f => {
    await f.prepare(); const fault = vi.spyOn(f.history, 'setImportedCodexSession').mockRejectedValueOnce(Error('synthetic disk interruption'));
    await f.service.observe(f.event('run.completed'), f.command); fault.mockRestore();
    expect((await f.bindings.getForScope('fixture-partner', 'single', f.id))?.codexRegeneration?.phase).toBe('completed');
    await f.restored().recover(); expect((await f.history.readMetadata(f.id))?.sessionId).toBe('fixture-fork');
    expect((await f.history.readPage({ conversationId: f.id }))?.messages.map(m => m.content)).toEqual(['新问题']); expect(f.fork).toHaveBeenCalledTimes(1);
  });
});

it('does not change a binding when the workspace changes during native preparation', async () => {
  await setup(async f => {
    await expect(f.service.prepare(f.command, 'fixture-executable', f.cwd, [f.cwd], async () => { throw Error('WORKSPACE_CHANGED'); })).rejects.toThrow('WORKSPACE_CHANGED');
    expect((await f.history.readMetadata(f.id))?.sessionId).toBe('fixture-source');
    expect((await f.bindings.getForScope('fixture-partner', 'single', f.id))?.nativeThreadId).toBe('fixture-source');
  });
});

it('rejects cross-partner or duplicate preparation without creating another branch', async () => {
  await setup(async f => {
    const actor = f.command.partnerId; f.command.partnerId = 'other-partner'; await expect(f.prepare()).rejects.toThrow('BINDING_CHANGED'); f.command.partnerId = actor;
    await f.prepare(); await expect(f.prepare()).rejects.toThrow('BINDING_CHANGED'); expect(f.fork).toHaveBeenCalledTimes(1); await f.service.fail(f.command);
  });
});
