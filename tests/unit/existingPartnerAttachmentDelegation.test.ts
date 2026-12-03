import { expect, it, vi } from 'vitest';
import type { CyberBossSseEvent } from '../../src/main/adapters/cyberBossSseParser';
import { runExistingPartnerAttachmentDelegation } from '../../src/main/runtime/ExistingPartnerAttachmentDelegation';

type Client = Parameters<typeof runExistingPartnerAttachmentDelegation>[0];
const clientMessageId = 'synthetic-dispatch';
const threadId = 'synthetic-thread';
const pdf = Buffer.from('%PDF-1.4\n%%EOF\n');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1cAAAAASUVORK5CYII=', 'base64');
const attachments = [
  { name: 'example.pdf', mediaType: 'application/pdf', sizeBytes: pdf.length },
  { name: 'example.png', mediaType: 'image/png', sizeBytes: png.length },
];
const capabilities = {
  fileTypes: { pdf: 'application/pdf' }, maxFileBytes: 100, maxAttachments: 5, maxImages: 3,
  maxImageBytes: 100, mixedWithImages: true, maxTotalBytes: 200,
};
const signal = new AbortController().signal;

function fixture(reply?: CyberBossSseEvent) {
  let markPosted!: () => void;
  const posted = new Promise<void>(resolve => { markPosted = resolve; });
  const client = {
    checkSession: vi.fn<Client['checkSession']>().mockResolvedValue({ threadId }),
    chatFileCapabilities: vi.fn<Client['chatFileCapabilities']>().mockResolvedValue(capabilities),
    uploadChatFile: vi.fn<Client['uploadChatFile']>().mockResolvedValue('pdf-id'),
    uploadChatImage: vi.fn<Client['uploadChatImage']>().mockResolvedValue('png-id'),
    sendChatWithFiles: vi.fn<Client['sendChatWithFiles']>().mockImplementation(async () => { markPosted(); }),
    events: vi.fn<Client['events']>().mockImplementation(async function* (_signal, onConnected) {
      onConnected?.();
      let abort!: () => void;
      const stopped = new Promise<void>(resolve => { abort = resolve; });
      _signal.addEventListener('abort', abort, { once: true });
      try {
        await Promise.race([posted, stopped]);
        if (reply && !_signal.aborted) yield reply;
      } finally { _signal.removeEventListener('abort', abort); }
    }),
  };
  return { client, run: () => runExistingPartnerAttachmentDelegation(client, {
    threadId, clientMessageId, message: '请复核这个 PDF 和配图。', attachments,
    read: async index => [pdf, png][index], beforeSend: async () => undefined,
  }, signal) };
}

it('commits PDF and PNG together once the reply stream is connected', async () => {
  const { client, run } = fixture({
    event: 'chat', id: 'reply', role: 'assistant', text: '已收到两份资料。', clientMessageId, status: '', createdAt: '', media: [],
  });
  await expect(run()).resolves.toBe('已收到两份资料。');
  expect(client.uploadChatFile).toHaveBeenCalledWith(attachments[0], pdf, threadId, signal);
  expect(client.uploadChatImage).toHaveBeenCalledWith(attachments[1], png, true, signal);
  expect(client.events.mock.invocationCallOrder[0]).toBeLessThan(client.sendChatWithFiles.mock.invocationCallOrder[0]);
  expect(client.sendChatWithFiles).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    threadId, clientMessageId, attachmentIds: ['pdf-id'], mediaIds: ['png-id'], text: expect.stringContaining('请复核这个 PDF 和配图。'),
  }), signal);
});

it.each([
  [{ mixedWithImages: false }, 'DELEGATION_CHAT_MIXED_UNSUPPORTED'],
  [{ fileTypes: {} }, 'DELEGATION_CHAT_FILE_TYPE'],
  [{ maxFileBytes: 1 }, 'DELEGATION_CHAT_FILE_SIZE'],
  [{ maxTotalBytes: 1 }, 'DELEGATION_CHAT_TOTAL_SIZE'],
] as const)('rejects recipient policy violations before any upload (%j)', async (override, code) => {
  const { client, run } = fixture();
  client.chatFileCapabilities.mockResolvedValue({ ...capabilities, ...override });
  await expect(run()).rejects.toThrow(code);
  expect(client.uploadChatFile).not.toHaveBeenCalled();
  expect(client.uploadChatImage).not.toHaveBeenCalled();
  expect(client.sendChatWithFiles).not.toHaveBeenCalled();
});

it('blocks sending when the active thread changes during upload', async () => {
  const { client, run } = fixture();
  client.checkSession.mockResolvedValueOnce({ threadId }).mockResolvedValueOnce({ threadId: 'other-thread' });
  await expect(run()).rejects.toThrow('DELEGATION_CHAT_THREAD_CHANGED');
  expect(client.uploadChatFile).toHaveBeenCalledTimes(1);
  expect(client.sendChatWithFiles).not.toHaveBeenCalled();
});

it('does not attribute an unlinked assistant reply after the message is accepted', async () => {
  const { client, run } = fixture({
    event: 'chat', id: 'reply', role: 'assistant', text: '这是另一轮的回复。', clientMessageId: '', status: '', createdAt: '', media: [],
  });
  await expect(run()).rejects.toThrow('DELEGATION_CHAT_UNCERTAIN');
  expect(client.sendChatWithFiles).toHaveBeenCalledTimes(1);
});
