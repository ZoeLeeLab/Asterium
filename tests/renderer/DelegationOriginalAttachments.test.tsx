import { fireEvent, render, screen, within } from '@testing-library/react';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { CyberBossBridgeClient } from '../../src/main/adapters/CyberBossBridgeClient';
import { createDelegationToolHandler } from '../../src/main/runtime/DelegationToolHandler';
import { runExistingPartnerAttachmentDelegation } from '../../src/main/runtime/ExistingPartnerAttachmentDelegation';
import { PartnerDelegation } from '../../src/main/runtime/PartnerDelegation';
import { App } from '../../src/renderer/app/App';
import { PrototypeProvider } from '../../src/renderer/app/PrototypeProvider';
import type { SendMessageCommand } from '../../src/shared/agentProtocol';
import { createTestState } from '../fixtures/applicationState';
import { testRm } from '../helpers/autoTest.mjs';

const zip = Buffer.from('UEsDBBQAAAAIAABgfV10DzY2HAAAABoAAAALAAAAcmVjZWlwdC50eHRzDA5xDfIM9dWN8gzQDXENDtE1MjAyMzQ0sgQAUEsBAhQAFAAAAAgAAGB9XXQPNjYcAAAAGgAAAAsAAAAAAAAAAAAAAAAAAAAAAHJlY2VpcHQudHh0UEsFBgAAAAABAAEAOQAAAEUAAAAAAA==', 'base64');
const file = { id: 'zip-snapshot', name: 'asterium-delegation-test.zip', mediaType: 'application/zip', sizeBytes: zip.length };
const capabilities = { ok: true, files: {
  version: 1, maxFileBytes: 20 * 1024 * 1024, maxAttachmentsPerMessage: 10, maxTotalBytes: 50 * 1024 * 1024,
  uncommittedTtlSeconds: 60, mixedWithImages: true, types: [{ extension: '.zip', contentType: file.mediaType }],
}, images: { maxFileBytes: 10 * 1024 * 1024, maxImagesPerMessage: 4 } };

afterEach(() => { window.asteriumDelegation = undefined; });

it('sends the original ZIP and instruction together and puts only the correlated reply on the source card', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'delegated-zip-'));
  const threadId = 'synthetic-recipient-thread', dispatchId = 'zip-delegation-tool-call';
  const owner = { conversationId: 'conversation-a-1', partnerId: 'fixture-local-a', clientMessageId: 'zip-source-turn' };
  const recipient = { partnerId: 'fixture-local-b', sourceMode: 'existing_thread', available: true, publicIdentity: { displayName: '测试伙伴 B' } };
  const connection = { serviceUrl: 'https://delegate.example.test', credentialRef: 'synthetic', threadId };
  const sourceMessage = { messageId: 'm2', content: '请转交这个测试 ZIP。', authorType: 'user' as const };
  const instruction = '请打开测试 ZIP 并读出 receipt.txt。';
  const result = '原文件已收到，receipt.txt 内是 ASTERIUM-ZIP-TEST-20261129。';
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  let posted: { text: string; threadId: string; clientMessageId: string; attachmentIds: string[]; mediaIds: string[] } | undefined;
  let sequence = 0;
  const emit = (role: string, text: string, clientMessageId = '') => {
    controller!.enqueue(new TextEncoder().encode(`id: ${++sequence}\nevent: chat\ndata: ${JSON.stringify({ role, text, clientMessageId })}\n\n`));
  };
  const upload = { kind: 'file', attachmentId: 'uploaded-zip', fileName: file.name, contentType: file.mediaType, sizeBytes: file.sizeBytes, url: '/attachments/example' };
  const fetcher: typeof fetch = vi.fn(async (url, init) => {
    switch (new URL(String(url)).pathname) {
      case '/api/auth': return new Response(null, { headers: { 'Set-Cookie': 'cyberboss_web_session=synthetic' } });
      case '/api/session': return Response.json({ threadId });
      case '/api/attachments/capabilities': return Response.json(capabilities);
      case '/api/attachments': {
        expect(init?.method).toBe('POST');
        const headers = new Headers(init?.headers);
        expect(headers.get('X-Cyberboss-Thread-Id')).toBe(threadId);
        expect(headers.get('Content-Type')).toBe(file.mediaType);
        expect(Buffer.from(headers.get('X-File-Name-B64')!, 'base64url').toString()).toBe(file.name);
        expect(Buffer.from(init?.body as Uint8Array)).toEqual(zip);
        return Response.json({ ok: true, threadId, attachment: upload }, { status: 201 });
      }
      case '/api/events':
        return new Response(new ReadableStream<Uint8Array>({ start: stream => { controller = stream; } }));
      case '/api/messages':
        expect(posted).toBeUndefined();
        posted = JSON.parse(init?.body as string) as NonNullable<typeof posted>;
        return Response.json({ ok: true, clientMessageId: posted.clientMessageId, message: { clientMessageId: posted.clientMessageId } }, { status: 202 });
      default: throw new Error('Unexpected fixture path');
    }
  });
  const client = new CyberBossBridgeClient({ serviceUrl: connection.serviceUrl, secret: 'synthetic', fetcher });
  const queue = new PartnerDelegation(path.join(directory, 'delegations.json'), (_batch, task, signal) =>
    runExistingPartnerAttachmentDelegation(client, {
      ...task.existingChat!, clientMessageId: `asterium-delegate-${task.id}-${task.attempt}`, attachments: [file],
      read: async () => zip, beforeSend: async () => undefined,
    }, signal));
  try {
    type Dependencies = Parameters<typeof createDelegationToolHandler>[0];
    const handle = createDelegationToolHandler({
      apiConnections: {} as Dependencies['apiConnections'], artifacts: {} as Dependencies['artifacts'],
      assertReviewThread: async () => { throw new Error('Review is unavailable on this fixture'); },
      conversationDeletions: { isDeleted: async () => false } as unknown as Dependencies['conversationDeletions'],
      delegation: queue, delegationHandles: {}, existingReviewConnection: () => connection,
      messageAttachments: { inspect: async () => ({ ...file, availability: 'available', sends: [{ messageId: sourceMessage.messageId }] }), read: async () => zip } as unknown as Dependencies['messageAttachments'],
      reviewClient: async () => client, reviewConnectionFingerprint: () => 'synthetic-binding',
      studioRuntimeCatalog: { allPartners: () => [recipient], partner: () => undefined } as unknown as Dependencies['studioRuntimeCatalog'],
    })({ ...owner, sourceMessage, attachments: [file] } as SendMessageCommand);
    const signal = new AbortController().signal;
    expect(JSON.parse(await handle('list_delegate_partners', {}, signal))).toEqual([
      expect.objectContaining({ materials: ['chat_attachments'], fileAttachments: expect.objectContaining({ fileTypes: { zip: file.mediaType } }) }),
    ]);
    await handle('delegate_tasks', { tasks: [{ targetPartnerId: recipient.partnerId, instruction, attachmentIds: [file.id] }] }, signal, dispatchId);
    await vi.waitFor(() => expect(posted).toBeDefined());
    const sent = posted!;
    expect(sent).toMatchObject({ threadId, attachmentIds: ['uploaded-zip'], mediaIds: [] });
    expect(sent.text).toContain(instruction);
    const marker = `[星丛任务回执:${sent.clientMessageId}]`;
    emit('user', sent.text, sent.clientMessageId);
    emit('assistant', '这是另一条消息的回复。');
    emit('assistant', `${marker}\n这个消息 ID 不匹配。`, 'other-message');

    window.asteriumDelegation = { list: id => queue.list(id), interruptWait: async () => false, control: async () => undefined };
    const state = createTestState();
    const conversation = state.conversations.find(item => item.id === owner.conversationId)!;
    const [, request, reply] = conversation.messages;
    request.clientMessageId = owner.clientMessageId;
    request.runId = reply.runId = 'synthetic-zip-run';
    reply.timeline = [{ id: 'dispatch', sequence: 1, kind: 'tool', toolCallId: dispatchId, toolName: 'delegate_tasks', summary: '转交测试 ZIP', state: 'success' }];
    localStorage.setItem('asterium.prototype.v7', JSON.stringify(state));
    render(<MemoryRouter initialEntries={['/chat']}><PrototypeProvider><App /></PrototypeProvider></MemoryRouter>);
    const receipt = await screen.findByRole('region', { name: '指派任务' });
    expect(receipt.closest('article')).toHaveAttribute('id', 'chat-message-m3');
    fireEvent.click(within(receipt).getByText('测试伙伴 B'));
    expect(within(receipt).getByText(file.name)).toBeVisible();
    expect(within(receipt).getByText('运行中')).toBeVisible();
    expect(within(receipt).queryByRole('button', { name: '取消任务' })).not.toBeInTheDocument();
    emit('assistant', `${marker}\n${result}`);
    expect(await within(receipt).findByText(result, {}, { timeout: 3_500 })).toBeVisible();
    expect(receipt).not.toHaveTextContent(marker);
    expect(receipt).not.toHaveTextContent('这个消息 ID 不匹配');
    expect((await queue.list(owner.conversationId))[0].tasks[0]).not.toHaveProperty('existingChat');
    expect(fetcher).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ method: 'POST' }));
  } finally {
    queue.close();
    await testRm(directory, { recursive: true, force: true });
  }
});
