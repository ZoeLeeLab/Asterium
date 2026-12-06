import { testRm as rm } from '../helpers/autoTest.mjs';
import { mkdir, mkdtemp, readFile, readdir, rename, stat, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConversationAttachmentStore, MAX_MESSAGE_ATTACHMENT_BYTES } from '../../src/main/security/ConversationAttachmentStore';
import { AGENT_PROTOCOL_VERSION, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { assertAgentCommand } from '../../src/shared/agentProtocolValidation';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-attachments-'));
  temporaryDirectories.push(root);
  const source = path.join(root, '用户文件.txt');
  const storeRoot = path.join(root, 'user-data', 'conversation-attachments', 'v2');
  const legacyIndexPath = path.join(root, 'user-data', 'message-attachments.v1.json');
  await writeFile(source, 'hello attachment', 'utf8');
  const options = { rootDirectory: storeRoot, legacyIndexPath };
  return { root, source, storeRoot, legacyIndexPath, options, store: new ConversationAttachmentStore(options) };
}

describe('ConversationAttachmentStore', () => {
  it('keeps a staged screenshot usable after a day until it is explicitly committed', async () => {
    const { store } = await fixture();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFZsAAAAASUVORK5CYII=', 'base64');
    const pending = await store.stageClipboardImage(png);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 24 * 60 * 60 * 1000);
    try {
      expect(await readFile(await store.pendingPath(pending.selectionId))).toEqual(png);
      const [sent] = await store.commit('fixture-conversation', [pending.selectionId], 'fixture-message', true);
      expect(await store.read(sent.id, 'fixture-conversation')).toEqual(png);
      const [retried] = await store.commit('fixture-conversation', [pending.selectionId], 'fixture-message-retry', true);
      expect(await store.read(retried.id, 'fixture-conversation')).toEqual(png);
      await store.discard([pending.selectionId]);
      await expect(store.pendingPath(pending.selectionId)).rejects.toThrow();
    } finally { clock.mockRestore(); }
  });

  it('reclaims identical internal copies while preserving original files, message IDs and distinct versions', async () => {
    const { root, source, store, options } = await fixture();
    const identical = path.join(root, 'another-source.txt');
    const equalContents = await readFile(source);
    await writeFile(identical, equalContents);
    const send = async (file: string, conversation: string, message: string) => {
      const [pending] = await store.stage([file]);
      const [attachment] = await store.commit(conversation, [pending.selectionId], message);
      return attachment.id;
    };
    const first = await send(source, 'conversation-a', 'message-one');
    const duplicate = await send(identical, 'conversation-b', 'message-two');
    const studio = await send(identical, 'studio-attachments-fixture', 'group-message');
    await writeFile(source, 'updated original contents', 'utf8');
    const distinct = await send(source, 'conversation-a', 'message-three');
    const oldPath = await store.pathFor(first, 'conversation-a');
    const duplicatePath = await store.pathFor(duplicate, 'conversation-b');
    const studioPath = await store.pathFor(studio, 'studio-attachments-fixture');
    expect((await stat(duplicatePath)).nlink).toBe(1);
    const preview = await store.previewSnapshotCleanup();
    expect(preview).toMatchObject({ count: 1, bytes: equalContents.length, skippedCount: 0 });
    expect((await stat(duplicatePath)).nlink).toBe(1);
    expect(await store.clearSnapshots(preview.planId)).toEqual({ clearedCount: 1, freedBytes: equalContents.length, skippedCount: 0 });
    expect((await stat(oldPath, { bigint: true })).ino).toBe((await stat(duplicatePath, { bigint: true })).ino);
    expect((await stat(studioPath)).nlink).toBe(1);
    expect(await readFile(source, 'utf8')).toBe('updated original contents');
    expect(await readFile(identical)).toEqual(equalContents);
    const restarted = new ConversationAttachmentStore(options);
    expect(await restarted.read(first, 'conversation-a')).toEqual(equalContents);
    expect(await restarted.read(duplicate, 'conversation-b')).toEqual(equalContents);
    expect((await restarted.read(distinct, 'conversation-a')).toString()).toBe('updated original contents');
    expect((await restarted.previewSnapshotCleanup()).count).toBe(0);
  });

  it('leaves a duplicate untouched if an internal snapshot changes after the preview', async () => {
    const { root, source, store } = await fixture();
    const other = path.join(root, 'other.txt');
    await writeFile(other, await readFile(source));
    const prepared = await store.stage([source, other]);
    const [, duplicate] = await store.commit('conversation-a', prepared.map(item => item.selectionId), 'message-one');
    const duplicatePath = await store.pathFor(duplicate.id, 'conversation-a');
    const plan = await store.previewSnapshotCleanup();
    expect(plan.count).toBe(1);
    await writeFile(duplicatePath, 'updated internal fixture');
    expect(await store.clearSnapshots(plan.planId)).toEqual({ clearedCount: 0, freedBytes: 0, skippedCount: 1 });
    expect(await readFile(duplicatePath, 'utf8')).toBe('updated internal fixture');
    expect(await readFile(other, 'utf8')).toBe('hello attachment');
  });

  it('keeps an immutable conversation copy while source paths remain main-process-only metadata', async () => {
    const { source, storeRoot, store } = await fixture();
    const [pending] = await store.stage([source]);
    const [attachment] = await store.commit('conversation-a', [pending.selectionId], 'message-one');
    const savedPath = await store.pathFor(attachment.id, 'conversation-a');

    expect(attachment).toEqual({ id: expect.stringMatching(/^attachment-/), name: '用户文件.txt', mediaType: 'text/plain', sizeBytes: 16 });
    expect(savedPath).toContain(path.join('conversation-attachments', 'v2', 'conversation-a', attachment.id, 'content'));
    expect(await store.sourcePathFor(attachment.id, 'conversation-a')).toBe(source);
    await writeFile(source, 'changed at source', 'utf8');
    await rm(source);
    expect(await readFile(savedPath, 'utf8')).toBe('hello attachment');
    const listed = await store.list('conversation-a');
    expect(listed[0]).toMatchObject({ availability: 'available', sourceAvailability: 'missing', sends: [{ messageId: 'message-one' }] });
    expect(JSON.stringify(listed)).not.toContain(source);
    await expect(store.sourcePathFor(attachment.id, 'conversation-a')).rejects.toThrow('ATTACHMENT_SOURCE_MISSING');

    const indexText = await readFile(path.join(storeRoot, 'conversation-a', 'index.json'), 'utf8');
    const privateIndex = JSON.parse(indexText) as { attachments: Record<string, { sourcePath: string; snapshotPath: string }> };
    expect(privateIndex.attachments[attachment.id].sourcePath).toBe(source);
    expect(privateIndex.attachments[attachment.id].snapshotPath).toBe(savedPath);
    expect(indexText).not.toContain('attachmentRef');
  });

  it('stages pasted PNG bytes, saves a snapshot without an original file, and discards unused drafts', async () => {
    const { options, store } = await fixture();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFZsAAAAASUVORK5CYII=', 'base64');
    const pending = await store.stageClipboardImage(png);
    expect(pending).toMatchObject({ name: '截图.png', mediaType: 'image/png', sizeBytes: png.length });
    const preview = await store.pendingPath(pending.selectionId);
    expect(await readFile(preview)).toEqual(png);
    const [saved] = await store.commit('conversation-a', [pending.selectionId], 'message-one');
    await expect(stat(preview)).rejects.toThrow();
    const restarted = new ConversationAttachmentStore(options);
    expect(await restarted.read(saved.id, 'conversation-a')).toEqual(png);
    expect(await restarted.inspect(saved.id, 'conversation-a')).toMatchObject({ availability: 'available', sourceAvailability: 'unknown' });

    const unused = await restarted.stageClipboardImage(png);
    const unusedPath = await restarted.pendingPath(unused.selectionId);
    await restarted.discard([unused.selectionId]);
    await expect(stat(unusedPath)).rejects.toThrow();
    await expect(restarted.stageClipboardImage(Buffer.from('not a png'))).rejects.toThrow('ATTACHMENT_CLIPBOARD_IMAGE_INVALID');
    await expect(restarted.stageClipboardImage(new Uint8Array(MAX_MESSAGE_ATTACHMENT_BYTES + 1))).rejects.toThrow('ATTACHMENT_TOO_LARGE');
  });

  it('canonicalizes renderer metadata and isolates attachment ids by conversation', async () => {
    const { source, store } = await fixture();
    const [pending] = await store.stage([source]);
    const [attachment] = await store.commit('conversation-a', [pending.selectionId], 'message-one');

    expect(await store.canonicalize('conversation-a', [{ ...attachment, name: '伪造.exe', mediaType: 'image/png', sizeBytes: 1 }])).toEqual([attachment]);
    await expect(store.pathFor(attachment.id, 'conversation-b')).rejects.toThrow('ATTACHMENT_REFERENCE_INVALID');
  });

  it('sends a large local reference as text to local and existing partners while preserving ordinary snapshots', async () => {
    const { root, source, storeRoot, options, store } = await fixture();
    const large = path.join(root, '示例 大文件.json');
    await writeFile(large, '');
    await truncate(large, MAX_MESSAGE_ATTACHMENT_BYTES + 1);
    const [reference, snapshot] = await store.stage([large, source], true);
    expect(reference).toMatchObject({ localReference: true, sizeBytes: MAX_MESSAGE_ATTACHMENT_BYTES + 1 });
    expect(await readdir(path.join(storeRoot, '.pending'))).toEqual([snapshot.selectionId]);
    const attachments = await store.commit('conversation-a', [reference.selectionId, snapshot.selectionId], 'message-one');
    expect(await readdir(path.join(storeRoot, 'conversation-a'))).toEqual(expect.arrayContaining(['index.json', attachments[1].id]));
    await expect(stat(path.join(storeRoot, 'conversation-a', attachments[0].id))).rejects.toMatchObject({ code: 'ENOENT' });

    const restarted = new ConversationAttachmentStore(options);
    const command: SendMessageCommand = {
      protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'command', partnerId: 'partner',
      conversationId: 'conversation-a', messageId: 'message-one', clientMessageId: 'client-message',
      connectionSource: 'local_cli', content: { type: 'text', text: '请查看' }, attachments,
    };
    expect(() => assertAgentCommand(command)).not.toThrow();
    expect(await restarted.prepareSend(command, [])).toMatchObject({
      content: { text: `请查看\n\n本地文件路径\n- ${large}` }, attachments: [attachments[1]],
    });
    const forExistingPartner = await restarted.prepareSend({
      ...command, connectionSource: 'existing_thread', attachments: [attachments[0]], content: { type: 'text', text: '' },
    }, []);
    expect(forExistingPartner.content.text).toBe(`本地文件路径\n- ${large}`);
    expect(forExistingPartner.attachments).toBeUndefined();
    const forApiPartner = await restarted.prepareSend({ ...command, connectionSource: 'api_partner' }, []);
    expect(forApiPartner.content).toEqual(command.content);
    expect(forApiPartner.attachments).toEqual(attachments);
    const forNativeAcp = await restarted.prepareSend(command, [], true);
    expect(forNativeAcp.content).toEqual(command.content);
    expect(forNativeAcp.attachments).toEqual(attachments);
    await expect(restarted.prepareSend({ ...command, messageId: 'another-message' }, [], true)).rejects.toThrow('ATTACHMENT_REFERENCE_SCOPE_INVALID');
    await expect(restarted.prepareSend(command, [root], true)).rejects.toThrow('PROFILE_DATA_ACCESS_DENIED');
    await expect(restarted.prepareSend({ ...command, messageId: 'another-message' }, [])).rejects.toThrow('ATTACHMENT_REFERENCE_SCOPE_INVALID');
    await expect(restarted.prepareSend(command, [root])).rejects.toThrow('PROFILE_DATA_ACCESS_DENIED');
    await expect(restarted.read(attachments[0].id, 'conversation-a')).rejects.toThrow('ATTACHMENT_REFERENCE_HAS_NO_SNAPSHOT');

    await rename(large, path.join(root, '移走的文件.json'));
    await expect(restarted.inspect(attachments[0].id, 'conversation-a')).resolves.toMatchObject({ availability: 'missing' });
    await expect(restarted.prepareSend(command, [])).rejects.toThrow('ATTACHMENT_SOURCE_MISSING');
  });

  it('keeps the size limit for media and project group attachments', async () => {
    const { root, store } = await fixture();
    const file = path.join(root, '示例.xlsx');
    const video = path.join(root, '示例.mp4');
    await writeFile(file, '');
    await truncate(file, MAX_MESSAGE_ATTACHMENT_BYTES + 1);
    await expect(store.stage([file])).rejects.toThrow('ATTACHMENT_TOO_LARGE');
    const [reference] = await store.stage([file], true);
    await expect(store.commit('studio-attachments-room', [reference.selectionId], 'message-one', true)).rejects.toThrow('ATTACHMENT_REFERENCE_SCOPE_INVALID');
    await rename(file, video);
    await expect(store.stage([video], true)).rejects.toThrow('ATTACHMENT_TOO_LARGE');
  });

  it('reuses an unchanged snapshot, creates a new version after edits, and restores indexes after restart', async () => {
    const { source, options, store } = await fixture();
    const firstPending = await store.stage([source]);
    const [first] = await store.commit('conversation-a', firstPending.map((item) => item.selectionId), 'message-one');
    const secondPending = await store.stage([source]);
    const [second] = await store.commit('conversation-a', secondPending.map((item) => item.selectionId), 'message-two');
    expect(second.id).toBe(first.id);
    await writeFile(source, 'version two', 'utf8');
    const thirdPending = await store.stage([source]);
    const [third] = await store.commit('conversation-a', thirdPending.map((item) => item.selectionId), 'message-three');
    expect(third.id).not.toBe(first.id);

    const restarted = new ConversationAttachmentStore(options);
    const listed = await restarted.list('conversation-a');
    expect(listed.map((item) => item.id)).toEqual([first.id, third.id]);
    expect(listed[0].sourceId).toBe(listed[1].sourceId);
    expect(listed[0].sends.map((item) => item.messageId)).toEqual(['message-one', 'message-two']);
  });

  it('cleans pending copies and rejects the actual copied byte count above 20 MB', async () => {
    const { root, source, storeRoot, store } = await fixture();
    const [pending] = await store.stage([source]);
    const pendingPath = await store.pendingPath(pending.selectionId);
    await store.discard([pending.selectionId]);
    await expect(stat(pendingPath)).rejects.toThrow();

    const oversized = path.join(root, 'large.bin');
    await writeFile(oversized, Buffer.alloc(MAX_MESSAGE_ATTACHMENT_BYTES + 1));
    await expect(store.stage([oversized])).rejects.toThrow('ATTACHMENT_TOO_LARGE');
    expect(await stat(path.join(storeRoot, '.pending'))).toBeTruthy();

    const [selected] = await store.stage([source]);
    await writeFile(source, Buffer.alloc(MAX_MESSAGE_ATTACHMENT_BYTES + 1));
    await expect(store.commit('conversation-a', [selected.selectionId], 'message-too-large')).rejects.toThrow('ATTACHMENT_TOO_LARGE');
    expect(await store.list('conversation-a')).toEqual([]);
  });

  it('keeps archived data untouched until explicit permanent deletion', async () => {
    const { source, store } = await fixture();
    const [pending] = await store.stage([source]);
    const [attachment] = await store.commit('conversation-a', [pending.selectionId], 'message-one');
    expect((await store.list('conversation-a'))[0].availability).toBe('available');
    await store.deleteConversation('conversation-a');
    await expect(store.pathFor(attachment.id, 'conversation-a')).rejects.toThrow('ATTACHMENT_REFERENCE_INVALID');
    expect(await readFile(source, 'utf8')).toBe('hello attachment');
  });

  it('migrates v1 records, preserves ids, and never treats a missing original as a usable snapshot', async () => {
    const { source, legacyIndexPath, options } = await fixture();
    await mkdir(path.dirname(legacyIndexPath), { recursive: true });
    await writeFile(legacyIndexPath, JSON.stringify({ version: 1, attachments: {
      present: { id: 'attachment-00000000-0000-0000-0000-000000000001', name: '旧文件.txt', mediaType: 'TEXT/PLAIN', sizeBytes: 16, attachmentRef: 'message-attachment:attachment-00000000-0000-0000-0000-000000000001', conversationId: 'conversation-a', sourcePath: source, createdAt: '2026-01-01T00:00:00.000Z' },
      missing: { id: 'attachment-00000000-0000-0000-0000-000000000002', name: '丢失.txt', mediaType: 'text/plain', sizeBytes: 7, attachmentRef: 'message-attachment:attachment-00000000-0000-0000-0000-000000000002', conversationId: 'conversation-a', sourcePath: `${source}.missing`, createdAt: '2026-01-01T00:00:01.000Z' },
    } }), 'utf8');
    const store = new ConversationAttachmentStore(options);
    const listed = await store.list('conversation-a');
    expect(listed.map((item) => [item.id, item.availability, item.sourceAvailability])).toEqual([
      ['attachment-00000000-0000-0000-0000-000000000001', 'available', 'available'],
      ['attachment-00000000-0000-0000-0000-000000000002', 'missing', 'missing'],
    ]);
    expect(await readFile(`${legacyIndexPath}.migrated`, 'utf8')).toContain('attachments');
  });
});
