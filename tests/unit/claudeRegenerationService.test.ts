// @vitest-environment node
import { mkdir, mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { ClaudeRegenerationService } from '../../src/main/conversation/ClaudeRegenerationService';
import { SingleChatHistoryStore } from '../../src/main/conversation/SingleChatHistoryStore';
import { NativeThreadBindingStore } from '../../src/main/studio/NativeThreadBindingStore';
import { createInitialState } from '../../src/renderer/data/initialState';
import { prepareSingleChatProfile } from '../../src/renderer/app/persistence';
import { AGENT_PROTOCOL_VERSION, type PartnerEvent, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { ASTERIUM_USER_ID } from '../../src/shared/identity';
import { claudeRegeneration } from '../../src/main/adapters/ClaudeRegenerationNative';
import { testRm } from '../helpers/autoTest.mjs';

async function fixture(imported: boolean, run: (f: { history: SingleChatHistoryStore; bindings: NativeThreadBindingStore; service: ClaudeRegenerationService;
  command: SendMessageCommand; prepare: () => Promise<void>; create: () => ClaudeRegenerationService; native: ReturnType<typeof vi.fn>; event: (type: string) => PartnerEvent }) => Promise<void>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-claude-regen-store-')), cwd = path.join(root, 'cwd'); await mkdir(cwd);
  const history = new SingleChatHistoryStore(root), bindings = new NativeThreadBindingStore(path.join(root, 'bindings.json'));
  const source = '00000001-0000-4000-8000-000000000001', partnerId = 'fixture-claude';
  await history.initialize(async () => ({ profile: prepareSingleChatProfile(createInitialState()), conversations: [], deletedConversationIds: [] }));
  let id = 'fixture-chat'; const origin = { adapterType: 'claude_code' as const, originalCwd: cwd, sessionFilePath: path.join(root, source + '.jsonl') };
  if (imported) { const b = await bindings.reserveLocalImport(partnerId, source, origin); await bindings.activate(b.bindingId, source); id = b.conversationId; }
  else await bindings.registerSingle({ partnerId, conversationId: id, source: 'local_cli', nativeThreadId: source });
  const meta = { id, partnerId, sessionId: source, title: '合成对话', updatedAt: '', workspaceBinding: { version: 1, directory: cwd, cwdGrantId: 'fixture-cwd' } };
  if (imported) await history.createImportedNativeConversation({ ...meta, importedNativeSession: origin });
  const initial = (await history.open())!;
  await history.write({ generation: initial.generation, changes: [{ conversationId: id, metadata: meta, upsert: [
    { id: 'fixture-user', authorId: ASTERIUM_USER_ID, content: '原问题', createdAt: '00:00' },
    { id: 'fixture-answer', authorId: partnerId, content: '原回复', runId: 'fixture-run', createdAt: '00:00' },
  ], remove: [] }] });
  const command: SendMessageCommand = { protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'fixture-command', clientMessageId: 'fixture-client',
    partnerId, conversationId: id, connectionSource: 'local_cli', sessionId: source, messageId: 'fixture-user', content: { type: 'text', text: '新问题' },
    sourceMessage: { messageId: 'fixture-user', authorType: 'user', authorId: ASTERIUM_USER_ID, content: '新问题', createdAt: '00:00' },
    claudeRegenerate: { runId: 'fixture-run', replacementText: '新问题' } };
  const native = vi.fn(async () => ({ sourceSessionId: source, sessionFilePath: origin.sessionFilePath, size: 10, mtimeMs: 1, userId: 'fixture-native-user', beforeId: 'fixture-prefix', prompt: 'native-only' }));
  const create = (reopen = true) => new ClaudeRegenerationService({ history,
    bindings: reopen ? new NativeThreadBindingStore(path.join(root, 'bindings.json')) : bindings,
    isDeleted: async () => false, isClaude: async p => p === partnerId, prepareNative: native });
  const service = create(false);
  try { await run({ history, bindings, service, command, prepare: () => service.prepare(command, async () => {}), native, create,
    event: type => ({ ...command, type, eventId: type, runId: 'fixture-new-run', sequence: 1, occurredAt: '', finishReason: 'end_turn' } as PartnerEvent) }); }
  finally { await history.flush(); await testRm(root, { recursive: true, force: true }); }
}
it.each([false, true])('prepares and commits native regeneration without changing the CWD (imported=%s)', async imported => fixture(imported, async f => {
  await f.prepare(); const next = f.command.sessionId!; expect(next).not.toBe('00000001-0000-4000-8000-000000000001'); expect(claudeRegeneration(f.command)?.prompt).toBe('native-only');
  expect((await f.history.readPage({ conversationId: f.command.conversationId }))?.messages.map(m => m.content)).toEqual(['原问题', '原回复']);
  const snapshot = (await f.history.open())!, metadata = (await f.history.readMetadata(f.command.conversationId))!;
  await f.history.write({ generation: snapshot.generation, changes: [{ conversationId: metadata.id, metadata: { ...metadata, sessionId: 'forged', claudeNativeThread: false }, upsert: [], remove: [] }] });
  expect((await f.history.readMetadata(metadata.id))?.sessionId).toBe(next);
  await f.service.observe(f.event('run.completed'), f.command);
  expect((await f.history.readPage({ conversationId: metadata.id }))?.messages.map(m => m.content)).toEqual(['新问题']);
  expect((await f.history.readMetadata(metadata.id))?.workspaceBinding).toEqual(metadata.workspaceBinding);
  expect((await f.bindings.getForScope(f.command.partnerId, 'single', metadata.id))?.claudeRegeneration).toBeUndefined();
  if (imported) expect((await f.bindings.reserveLocalImport(f.command.partnerId, '00000001-0000-4000-8000-000000000001', metadata.importedNativeSession!)).nativeThreadId).toBe(next);
}));
it.each(['run.failed', 'run.cancelled'])('restores the old question, reply and binding on %s', async type => fixture(true, async f => {
  await f.prepare(); await f.service.observe(f.event(type), f.command);
  expect((await f.history.readPage({ conversationId: f.command.conversationId }))?.messages.map(m => m.content)).toEqual(['原问题', '原回复']);
  expect((await f.history.readMetadata(f.command.conversationId))?.sessionId).toBe('00000001-0000-4000-8000-000000000001');
}));
it('recovers interrupted preparation without another native execution', async () => fixture(false, async f => {
  await f.prepare(); await f.create().recover(); expect(f.native).toHaveBeenCalledTimes(1);
  expect((await f.history.readMetadata(f.command.conversationId))?.sessionId).toBe('00000001-0000-4000-8000-000000000001');
}));
it('keeps the source untouched when the first native turn has no predecessor', async () => fixture(true, async f => {
  f.native.mockResolvedValueOnce({ sourceSessionId: f.command.sessionId!, sessionFilePath: 'fixture', size: 1, mtimeMs: 1, userId: 'fixture-user', beforeId: undefined as never, prompt: '原问题' });
  await expect(f.prepare()).rejects.toThrow('FIRST_TURN_UNSUPPORTED');
  expect((await f.history.readMetadata(f.command.conversationId))?.sessionId).toBe('00000001-0000-4000-8000-000000000001');
  expect((await f.history.readPage({ conversationId: f.command.conversationId }))?.messages.map(m => m.content)).toEqual(['原问题', '原回复']);
  expect(await f.bindings.pendingClaudeRegenerations()).toEqual([]);
}));
it('only finishes storage after a completed checkpoint fault', async () => fixture(true, async f => {
  await f.prepare(); const fault = vi.spyOn(f.history, 'setClaudeRegenerationSession').mockRejectedValueOnce(Error('synthetic disk failure'));
  await f.service.observe(f.event('run.completed'), f.command); fault.mockRestore(); await f.create().recover();
  expect((await f.history.readMetadata(f.command.conversationId))?.sessionId).toBe(f.command.sessionId); expect(f.native).toHaveBeenCalledTimes(1);
}));
it('refuses wrong owners, stale displayed turns and a changed workspace', async () => fixture(false, async f => {
  const owner = f.command.partnerId; f.command.partnerId = 'other'; await expect(f.prepare()).rejects.toThrow('BINDING_CHANGED'); f.command.partnerId = owner;
  f.command.claudeRegenerate!.runId = 'stale'; await expect(f.prepare()).rejects.toThrow('TURN_CHANGED'); f.command.claudeRegenerate!.runId = 'fixture-run';
  await expect(f.service.prepare(f.command, async () => { throw Error('WORKSPACE_CHANGED'); })).rejects.toThrow('WORKSPACE_CHANGED');
  expect((await f.history.readMetadata(f.command.conversationId))?.sessionId).toBe('00000001-0000-4000-8000-000000000001');
}));
