import { open } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { MAX_MESSAGE_ATTACHMENT_BYTES, type MessageAttachment, type SendMessageCommand } from '../../shared/agentProtocol';

export type AntigravityAttachmentResolver = (attachment: MessageAttachment, command: SendMessageCommand) => Promise<string>;

/** Main resolves an owned snapshot/reference first; never accept renderer paths. */
export async function antigravityPrompt(command: SendMessageCommand, imageSupported: boolean, resolve?: AntigravityAttachmentResolver) {
  const prompt: Record<string, unknown>[] = [{ type: 'text', text: command.content.text }];
  if ((command.attachments?.length ?? 0) > 10) throw new Error('ATTACHMENT_COUNT_LIMIT');
  for (const item of command.attachments ?? []) {
    if (!resolve) throw new Error('ATTACHMENT_REFERENCE_INVALID');
    const filePath = await resolve(item, command);
    const file = await open(filePath, 'r').catch(() => { throw new Error('ATTACHMENT_MISSING'); });
    try {
      const info = await file.stat();
      if (!info.isFile()) throw new Error('ATTACHMENT_MISSING');
      if (info.size > MAX_MESSAGE_ATTACHMENT_BYTES && (!item.localReference || item.mediaType.startsWith('image/'))) throw new Error('ATTACHMENT_TOO_LARGE');
      if (info.size !== item.sizeBytes) throw new Error('ATTACHMENT_CHANGED');
      if (item.mediaType.startsWith('image/')) {
        if (!imageSupported) throw new Error('ANTIGRAVITY_IMAGE_UNAVAILABLE');
        // Fixed upper bound even if the source grows while being read.
        const buffer = Buffer.alloc(info.size + 1);
        let offset = 0;
        while (offset < buffer.length) {
          const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
          if (!bytesRead) break;
          offset += bytesRead;
        }
        const after = await file.stat();
        if (offset !== info.size || after.size !== info.size || after.mtimeMs !== info.mtimeMs) throw new Error('ATTACHMENT_CHANGED');
        prompt.push({ type: 'image', mimeType: item.mediaType, data: buffer.subarray(0, offset).toString('base64') });
      } else {
        // Resource links are core ACP v1. Preserve binary/ZIP originals; do not unpack or extract.
        prompt.push({ type: 'resource_link', uri: pathToFileURL(filePath).href, name: item.name, mimeType: item.mediaType, size: info.size });
      }
    } finally { await file.close(); }
  }
  return prompt;
}
