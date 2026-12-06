// @vitest-environment node
import { mkdtemp, open, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { antigravityPrompt } from '../../src/main/adapters/AntigravityAttachments';
import { AGENT_PROTOCOL_VERSION, MAX_MESSAGE_ATTACHMENT_BYTES, type MessageAttachment, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { testRm } from '../helpers/autoTest.mjs';

let root: string;
const command: SendMessageCommand = { type: 'message.send', protocolVersion: AGENT_PROTOCOL_VERSION, commandId: 'fixture-command', partnerId: 'fixture-partner', conversationId: 'fixture-chat', clientMessageId: 'fixture-message', connectionSource: 'local_cli', content: { type: 'text', text: 'Inspect these selected files.' } };
const item = (name: string, mediaType: string, sizeBytes: number): MessageAttachment => ({ id: name, name, mediaType, sizeBytes });
beforeEach(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'agy-attachments-')); });
afterEach(async () => { await testRm(root, { recursive: true, force: true }); });

it('sends negotiated image bytes and untouched document/ZIP resource links in selection order', async () => {
  const files = [item('fixture.png', 'image/png', 3), item('fixture.txt', 'text/plain', 8), item('fixture.zip', 'application/zip', 4)];
  for (const [index, file] of files.entries()) await writeFile(path.join(root, file.name), [Buffer.from([1, 2, 3]), Buffer.from('document'), Buffer.from('PK\x03\x04')][index]);
  const resolve = vi.fn(async (file: MessageAttachment) => path.join(root, file.name));
  const prompt = await antigravityPrompt({ ...command, attachments: files }, true, resolve);
  expect(prompt[1]).toEqual({ type: 'image', mimeType: 'image/png', data: 'AQID' });
  expect(prompt.slice(2)).toMatchObject([{ type: 'resource_link', name: 'fixture.txt', mimeType: 'text/plain', size: 8 }, { type: 'resource_link', name: 'fixture.zip', mimeType: 'application/zip', size: 4 }]);
  expect(String(prompt[3].uri)).toMatch(/^file:/);
  expect(resolve).toHaveBeenCalledTimes(3);
});

it('rejects absent negotiation, missing/changed files and unowned attachment resolution before prompting', async () => {
  const file = item('fixture.png', 'image/png', 3);
  const resolve = async () => path.join(root, file.name);
  await expect(antigravityPrompt({ ...command, attachments: [file] }, true)).rejects.toThrow('ATTACHMENT_REFERENCE_INVALID');
  await expect(antigravityPrompt({ ...command, attachments: [file] }, true, resolve)).rejects.toThrow('ATTACHMENT_MISSING');
  await writeFile(await resolve(), Buffer.from([1, 2, 3]));
  await expect(antigravityPrompt({ ...command, attachments: [file] }, false, resolve)).rejects.toThrow('ANTIGRAVITY_IMAGE_UNAVAILABLE');
  await expect(antigravityPrompt({ ...command, attachments: [{ ...file, sizeBytes: 4 }] }, true, resolve)).rejects.toThrow('ATTACHMENT_CHANGED');
  await expect(antigravityPrompt({ ...command, attachments: [file] }, true, async () => { throw new Error('ATTACHMENT_MESSAGE_MISMATCH'); })).rejects.toThrow('ATTACHMENT_MESSAGE_MISMATCH');
});

it('bounds image/snapshot sizes while preserving the existing large-file reference path', async () => {
  const target = path.join(root, 'large.zip');
  const handle = await open(target, 'w'); await handle.truncate(MAX_MESSAGE_ATTACHMENT_BYTES + 1); await handle.close();
  const file = item('large.zip', 'application/zip', MAX_MESSAGE_ATTACHMENT_BYTES + 1);
  await expect(antigravityPrompt({ ...command, attachments: [file] }, true, async () => target)).rejects.toThrow('ATTACHMENT_TOO_LARGE');
  const prompt = await antigravityPrompt({ ...command, attachments: [{ ...file, localReference: true }] }, true, async () => target);
  expect(prompt[1]).toMatchObject({ type: 'resource_link', size: file.sizeBytes });
  await expect(antigravityPrompt({ ...command, attachments: [{ ...file, localReference: true, mediaType: 'image/png' }] }, true, async () => target)).rejects.toThrow('ATTACHMENT_TOO_LARGE');
});
