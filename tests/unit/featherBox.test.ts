// @vitest-environment node
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { afterEach, expect, it } from 'vitest';
import { FeatherBoxStore } from '../../src/main/featherBox/FeatherBoxStore';
import { registerFeatherBoxIpc } from '../../src/main/ipc/featherBoxIpc';
import { DESKTOP_IPC } from '../../src/shared/desktopIpc';
import { FEATHER_BOX_NOTE_LIMIT } from '../../src/shared/featherBox';
import { testRm } from '../helpers/autoTest.mjs';

const directories: string[] = [];
const author = { id: 'synthetic-author', name: '合成伙伴' };
afterEach(() => Promise.all(directories.splice(0).map(directory => testRm(directory, { recursive: true, force: true }))));

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'synthetic-feather-box-'));
  directories.push(directory);
  const file = path.join(directory, 'feather-box.v1.json');
  return { file, store: new FeatherBoxStore(file) };
}

it('keeps exact snapshots across concurrent saves, retries and restart', async () => {
  const { file, store } = await fixture();
  expect((await store.list()).entries).toEqual([]);
  const first = '  合成句子。\n第二行。';
  const second = '另一个合成片段。';
  await Promise.all([store.add({ text: first, author }), store.add({ text: second, author }), store.add({ text: first, author })]);
  const snapshot = await new FeatherBoxStore(file).list();
  expect(snapshot.entries.map(entry => entry.text)).toEqual([second, first]);
  expect(snapshot.entries[0].author).toEqual(author);
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(snapshot);
});

it('keeps legacy text unattributed and supports independent classification after restart', async () => {
  const { file, store } = await fixture();
  const text = '合成早期片羽';
  const original = JSON.stringify({ entries: [text] });
  await writeFile(file, original);
  const initial = await store.list();
  const [legacy] = initial.entries;
  expect(legacy).toEqual({ id: expect.any(String), text });
  expect(await readFile(file, 'utf8')).toBe(original);

  const [created] = await Promise.all([store.categorize({ kind: 'create', name: '合成分类' }), store.add({ text, author })]);
  const category = created.categories.at(-1)!;
  await store.categorize({ kind: 'assign', entryId: legacy.id, categoryId: category.id });
  await expect(store.categorize({ kind: 'create', name: '合成分类' })).rejects.toThrow('FEATHER_BOX_CATEGORY_EXISTS');
  await expect(store.categorize({ kind: 'assign', entryId: legacy.id, categoryId: 'unknown' })).rejects.toThrow('FEATHER_BOX_CATEGORY_TARGET_MISSING');

  const reopened = new FeatherBoxStore(file);
  const result = await reopened.list();
  expect(result.entries).toEqual([{ id: expect.any(String), text, author, savedAt: expect.any(String) }, { ...legacy, categoryId: category.id }]);
  expect(result.categories.at(-1)).toEqual(category);
  expect((await reopened.categorize({ kind: 'assign', entryId: legacy.id, categoryId: null })).entries[1]).toEqual(legacy);
});

it('leaves a damaged file intact when saving fails', async () => {
  const { file, store } = await fixture();
  await writeFile(file, '{synthetic-damaged');
  await expect(store.list()).rejects.toThrow();
  await expect(store.add({ text: '合成片段', author })).rejects.toThrow();
  expect(await readFile(file, 'utf8')).toBe('{synthetic-damaged');
});

it('edits and clears notes on legacy entries without changing the quote or concurrent category edits', async () => {
  const { file, store } = await fixture();
  const originalText = '合成早期收藏。';
  await writeFile(file, JSON.stringify({ entries: [originalText] }));
  const { entries: [entry] } = await store.list();
  const firstNote = '合成私有标注。\n第二行。';
  await Promise.all([
    store.updateNote({ entryId: entry.id, note: firstNote }),
    store.categorize({ kind: 'assign', entryId: entry.id, categoryId: 'warm-moments' }),
  ]);
  const categoryId = 'warm-moments';
  const reopened = new FeatherBoxStore(file);
  expect((await reopened.list()).entries).toEqual([{ ...entry, note: firstNote, categoryId }]);
  await reopened.updateNote({ entryId: entry.id, note: '合成修改。' });
  expect((await reopened.list()).entries[0].note).toBe('合成修改。');
  await reopened.updateNote({ entryId: entry.id, note: '' });
  expect((await reopened.list()).entries).toEqual([{ ...entry, categoryId }]);
  await expect(reopened.updateNote({ entryId: 'missing', note: firstNote })).rejects.toThrow('FEATHER_BOX_ENTRY_MISSING');
});

it('renames folders without moving entries and deletes only the requested local snapshot', async () => {
  const { file, store } = await fixture();
  await store.add({ text: '合成保留的片段。', author });
  await store.add({ text: '合成待删除片段。', author });
  const { entries: [target, other] } = await store.list();
  const categoryId = 'warm-moments';
  await store.categorize({ kind: 'assign', entryId: target.id, categoryId });
  await store.updateNote({ entryId: target.id, note: '合成标注。' });
  const renamed = await store.categorize({ kind: 'rename', categoryId, name: '合成改名' });
  expect(renamed.categories.find(category => category.id === categoryId)?.name).toBe('合成改名');
  expect(renamed.entries[0]).toEqual({ ...target, categoryId, note: '合成标注。' });
  await expect(store.categorize({ kind: 'rename', categoryId, name: '想反复读' })).rejects.toThrow('FEATHER_BOX_CATEGORY_EXISTS');
  await expect(store.categorize({ kind: 'rename', categoryId: 'missing', name: '合成改名' })).rejects.toThrow('FEATHER_BOX_CATEGORY_TARGET_MISSING');
  const removed = await store.removeEntry({ entryId: target.id });
  expect(removed.entries).toEqual([other]);
  expect(removed.categories).toEqual(renamed.categories);
  expect(await store.removeEntry({ entryId: target.id })).toEqual(removed);
  expect(await new FeatherBoxStore(file).list()).toEqual(removed);
});

it('allows only the authenticated desktop sender to read and add nonblank text', async () => {
  const { store } = await fixture();
  const allowed = {} as IpcMainInvokeEvent;
  const handlers = new Map<string, Parameters<IpcMain['handle']>[1]>();
  registerFeatherBoxIpc({ handle: (channel, handler) => { handlers.set(channel, handler); } }, store, event => {
    if (event !== allowed) throw new Error('UNAUTHORIZED_SENDER');
    return {} as BrowserWindow;
  });
  const invoke = async (channel: string, event: IpcMainInvokeEvent, value?: unknown) => handlers.get(channel)!(event, value);
  for (const channel of [DESKTOP_IPC.featherBoxList, DESKTOP_IPC.featherBoxAdd, DESKTOP_IPC.featherBoxCategorize, DESKTOP_IPC.featherBoxUpdateNote, DESKTOP_IPC.featherBoxRemoveEntry]) {
    await expect(invoke(channel, {} as IpcMainInvokeEvent, '合成片段')).rejects.toThrow('UNAUTHORIZED_SENDER');
  }
  await expect(invoke(DESKTOP_IPC.featherBoxAdd, allowed, { text: ' \n ', author })).rejects.toThrow();
  await expect(invoke(DESKTOP_IPC.featherBoxAdd, allowed, { text: '合成片段' })).rejects.toThrow();
  expect(await invoke(DESKTOP_IPC.featherBoxList, allowed)).toMatchObject({ entries: [] });
  await invoke(DESKTOP_IPC.featherBoxAdd, allowed, { text: '合成片段', author });
  expect(await invoke(DESKTOP_IPC.featherBoxList, allowed)).toMatchObject({ entries: [{ text: '合成片段', author }] });
  const { entries: [entry] } = await store.list();
  await expect(invoke(DESKTOP_IPC.featherBoxUpdateNote, allowed, { entryId: entry.id, note: '字'.repeat(FEATHER_BOX_NOTE_LIMIT + 1) })).rejects.toThrow();
  await invoke(DESKTOP_IPC.featherBoxUpdateNote, allowed, { entryId: entry.id, note: '  合成标注。  ' });
  expect((await store.list()).entries[0].note).toBe('合成标注。');
  await expect(invoke(DESKTOP_IPC.featherBoxRemoveEntry, allowed, { entryId: '' })).rejects.toThrow();
  await invoke(DESKTOP_IPC.featherBoxRemoveEntry, allowed, { entryId: entry.id });
  expect((await store.list()).entries).toEqual([]);
});
