// @vitest-environment node
import { createHash } from 'node:crypto';
import { appendFile, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { SingleChatHistoryStore } from '../../src/main/conversation/SingleChatHistoryStore';
import { autoTestOutput } from '../helpers/autoTest.mjs';
import type { Conversation } from '../../src/renderer/types/domain';
import { createInitialState } from '../../src/renderer/data/initialState';
import { prepareSingleChatProfile } from '../../src/renderer/app/persistence';

async function fixture(name: string) {
  const root = path.join(autoTestOutput(), name);
  const conversation: Conversation = { id: 'fixture-chat', partnerId: 'fixture-partner', title: 'Synthetic conversation', updatedAt: '2026-01-01T00:00:00.000Z',
    messages: [{ id: 'fixture-first', content: 'Original synthetic message', authorId: 'fixture-partner', createdAt: '00:00' }] };
  const store = new SingleChatHistoryStore(root);
  const manifest = await store.initialize(async () => ({ profile: prepareSingleChatProfile(createInitialState()), conversations: [conversation], deletedConversationIds: [] }));
  const file = path.join(root, 'single-chat-history.v2/conversations', createHash('sha256').update(conversation.id).digest('hex'), 'events.jsonl');
  const { messages, ...metadata } = conversation;
  return { store, file, generation: manifest.generation, metadata, messages, root };
}

it('keeps identical metadata checkpoints byte- and timestamp-stable after restart, but saves busy, title, messages and order changes', async () => {
  const f = await fixture('unchanged-checkpoints');
  const store = new SingleChatHistoryStore(f.root);
  const before = await readFile(f.file, 'utf8'), stamp = (await stat(f.file, { bigint: true })).mtimeNs;
  for (let i = 0; i < 20; i++) await store.write({ generation: f.generation, changes: [{ conversationId: f.metadata.id, metadata: structuredClone(f.metadata), upsert: [], remove: [], busy: false }] });
  expect(await readFile(f.file, 'utf8')).toBe(before);
  expect((await stat(f.file, { bigint: true })).mtimeNs).toBe(stamp);
  const save = (change: Partial<Parameters<typeof store.write>[0]['changes'][number]>) => store.write({ generation: f.generation,
    changes: [{ conversationId: f.metadata.id, upsert: [], remove: [], ...change }] });
  await save({ busy: true });
  expect((await store.readProjection())?.busy.has(f.metadata.id)).toBe(true);
  await save({ busy: false });
  expect((await store.readProjection())?.busy.has(f.metadata.id)).toBe(false);
  await save({ metadata: { ...f.metadata, title: 'Updated synthetic title' } });
  await save({ upsert: [{ ...f.messages[0], id: 'fixture-second', content: 'Second synthetic message' }] });
  await save({ order: ['fixture-second', 'fixture-first'] });
  const loaded = await new SingleChatHistoryStore(f.root).readConversation(f.metadata.id);
  expect(loaded?.conversation.title).toBe('Updated synthetic title');
  expect(loaded?.conversation.messages.map(m => m.id)).toEqual(['fixture-second', 'fixture-first']);
  await save({ remove: ['fixture-first'] });
  expect((await store.readConversation(f.metadata.id))?.conversation.messages.map(m => m.id)).toEqual(['fixture-second']);
  await store.flush(); await f.store.flush();
});

it('still repairs an incomplete tail on an otherwise unchanged checkpoint', async () => {
  const f = await fixture('unchanged-tail-recovery');
  const before = await readFile(f.file, 'utf8');
  await appendFile(f.file, '{"type":"checkpoint","upsert":[');
  const store = new SingleChatHistoryStore(f.root);
  await store.write({ generation: f.generation, changes: [{ conversationId: f.metadata.id, metadata: f.metadata, upsert: [], remove: [] }] });
  const after = await readFile(f.file, 'utf8');
  expect(after.startsWith(before)).toBe(true);
  expect(after.trim().split('\n').every(line => { try { JSON.parse(line); return true; } catch { return false; } })).toBe(true);
  expect((await store.readConversation(f.metadata.id))?.conversation.messages).toHaveLength(1);
  await store.flush(); await f.store.flush();
});
