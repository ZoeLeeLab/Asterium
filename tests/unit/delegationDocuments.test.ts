// @vitest-environment node
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { generateClaudeOneShot, generateCodexDelegation } from '../../src/main/diary/DiaryGenerators';
import type { ApiProviderAdapter } from '../../src/main/api/ApiProviderAdapter';
import { readDelegationDocument } from '../../src/main/runtime/DelegationDocuments';
import { createDelegationExecutor } from '../../src/main/runtime/DelegationExecutor';
import { createDelegationToolHandler } from '../../src/main/runtime/DelegationToolHandler';
import { PartnerDelegation } from '../../src/main/runtime/PartnerDelegation';
import { AGENT_PROTOCOL_VERSION } from '../../src/shared/agentProtocol';
import { testRm } from '../helpers/autoTest.mjs';

vi.mock('../../src/main/diary/DiaryGenerators', () => ({
  generateClaudeOneShot: vi.fn(async () => '测试完成'),
  generateCodexDelegation: vi.fn(async () => '测试完成'),
}));
vi.mock('../../src/main/adapters/ClaudeCodeAdapter', () => ({ loadClaudeCliRuntime: async () => ({ query: vi.fn() }) }));

const signal = new AbortController().signal;

it('preserves ordered UTF-8 plain document content and keeps binary parsing out of the text path', async () => {
  const extract = vi.fn();
  for (const format of ['txt', 'md', 'csv', 'json'] as const) {
    const text = '合成资料\n{"数量": 3}\n';
    await expect(readDelegationDocument(format, Buffer.from(text), 200, extract, signal))
      .resolves.toEqual({ text, partial: false });
  }
  await expect(readDelegationDocument('md', Buffer.from('\n '), 5, extract, signal))
    .resolves.toEqual({ text: '\n ', partial: false });
  expect(extract).not.toHaveBeenCalled();
});

it('uses the existing task error channel for unreadable, timed out, textless and over-budget documents', async () => {
  const bytes = Buffer.from('%PDF-1.4');
  await expect(readDelegationDocument('pdf', bytes, 100, async () => { throw Error('invalid PDF'); }, signal))
    .rejects.toThrow('DELEGATION_DOCUMENT_UNREADABLE');
  await expect(readDelegationDocument('pdf', bytes, 100, async () => { throw Error('DELEGATION_DOCUMENT_TIMEOUT'); }, signal))
    .rejects.toThrow('DELEGATION_DOCUMENT_TIMEOUT');
  await expect(readDelegationDocument('pdf', bytes, 100, async () => ({ text: '', partial: true, overflow: false }), signal))
    .rejects.toThrow('DELEGATION_DOCUMENT_NO_TEXT');
  await expect(readDelegationDocument('pdf', bytes, 100, async () => ({ text: '', partial: false, overflow: true }), signal))
    .rejects.toThrow('DELEGATION_TEXT_LIMIT');
  await expect(readDelegationDocument('txt', Buffer.alloc(160_001), 100, undefined, signal))
    .rejects.toThrow('DELEGATION_ATTACHMENT_UNSUPPORTED');
});

it.each(['codex', 'claude', 'api'] as const)('passes the same extracted documents and ordering to %s', async target => {
  vi.clearAllMocks();
  const directory = await mkdtemp(path.join(os.tmpdir(), 'delegation-document-executor-'));
  const owner = { conversationId: 'conversation', partnerId: 'source', messageId: 'message' };
  const materials = [
    { id: 'pdf', name: 'sample.pdf', mediaType: 'application/pdf', bytes: Buffer.from('%PDF-1.4') },
    { id: 'csv', name: 'sample.csv', mediaType: 'text/csv', bytes: Buffer.from('名称,数量\n合成,3\n') },
  ];
  const task = { targetPartnerId: 'recipient', instruction: '请比较两份资料。', attachmentIds: ['pdf', 'csv'] };
  const connection = { provider: 'openai', model: 'fixture-model', endpoint: 'https://api.example.test/v1', credentialRef: 'synthetic' } as const;
  const runtime = target === 'api' ? { kind: 'api', connection } :
    target === 'codex' ? { kind: 'local', adapterType: 'codex_cli', codexRuntimeId: 'fixture-codex' } :
      { kind: 'local', adapterType: 'claude_code' };
  const stream = vi.fn<ApiProviderAdapter['stream']>(async function* () {
    yield { type: 'text.delta', text: '测试完成' };
    yield { type: 'finish', reason: 'stop' };
  });
  type Dependencies = Parameters<typeof createDelegationExecutor>[0];
  const extractDocument = vi.fn<NonNullable<Dependencies['extractDocument']>>(async () => ({
    text: '[第 2 页]\n合成 PDF 内容', partial: true, overflow: false,
  }));
  const recipient = {
    partnerId: 'recipient', sourceMode: target === 'api' ? 'api_partner' : 'local_cli', available: true,
    runtime, publicIdentity: { displayName: '测试伙伴' },
  };
  const apiConnections = { resolve: async () => connection } as unknown as Dependencies['apiConnections'];
  const conversationDeletions = { isDeleted: async () => false } as unknown as Dependencies['conversationDeletions'];
  const messageAttachments = {
    inspect: async (id: string) => {
      const file = materials.find(item => item.id === id)!;
      return { ...file, sizeBytes: file.bytes.length, availability: 'available', sends: [{ messageId: owner.messageId }] };
    },
    read: async (id: string) => materials.find(item => item.id === id)!.bytes,
  } as unknown as Dependencies['messageAttachments'];
  const studioRuntimeCatalog = {
    allPartners: () => [recipient], partner: () => recipient,
  } as unknown as Dependencies['studioRuntimeCatalog'];
  const executor = createDelegationExecutor({
    apiConnections,
    apiProviders: { normalizeConnection: () => ({ definition: { createAdapter: () => ({ stream }) }, endpoint: connection.endpoint, model: connection.model }) } as unknown as Dependencies['apiProviders'],
    configuredApiOptions: (async () => ({})) as unknown as Dependencies['configuredApiOptions'],
    conversationDeletions,
    credentials: {} as Dependencies['credentials'],
    diaryCatalog: {} as Dependencies['diaryCatalog'],
    ensureClaudeInstallation: (async () => ({ executablePath: 'fixture-claude', loggedIn: true })) as Dependencies['ensureClaudeInstallation'],
    ensureCodexInstallation: (async () => ({ runtimes: [{ runtimeId: 'fixture-codex', loggedIn: true, executablePath: 'fixture-codex' }] })) as unknown as Dependencies['ensureCodexInstallation'],
    extractDocument,
    messageAttachments,
    singleChatMessages: {} as Dependencies['singleChatMessages'],
    studioRuntimeCatalog,
    temporaryDirectory: () => directory,
  });
  const queue = new PartnerDelegation(path.join(directory, 'tasks.json'), executor.executeDelegation);
  const handler = createDelegationToolHandler({
    apiConnections, conversationDeletions, messageAttachments, studioRuntimeCatalog,
    artifacts: {} as Parameters<typeof createDelegationToolHandler>[0]['artifacts'],
    delegation: queue, delegationHandles: {},
    assertReviewThread: executor.assertReviewThread, existingReviewConnection: executor.existingReviewConnection,
    reviewClient: executor.reviewClient, reviewConnectionFingerprint: executor.reviewConnectionFingerprint,
  })({
    ...owner, protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'fixture-command',
    clientMessageId: 'test-turn', connectionSource: 'api_partner', content: { type: 'text', text: '请转交合成资料。' },
    sourceMessage: { messageId: owner.messageId, authorId: 'fixture-user', authorType: 'user', content: '请转交合成资料。', createdAt: '12:00' },
    attachments: materials.map(({ bytes, ...file }) => ({ ...file, sizeBytes: bytes.length })),
  });
  try {
    expect(JSON.parse(await handler('list_delegate_partners', {}, signal))[0].documentTextExtensions).toContain('pdf');
    await handler('delegate_tasks', { tasks: [task] }, signal, 'extract-success');
    await vi.waitFor(async () => expect((await queue.list(owner.conversationId))[0].tasks[0]).toMatchObject({
      status: 'succeeded', result: '测试完成',
    }));
    expect(extractDocument).toHaveBeenCalledExactlyOnceWith('pdf', materials[0].bytes, 40_000 - task.instruction.length, expect.any(AbortSignal));
    const received = target === 'api' ? stream.mock.calls[0][0].messages[1].content
      : target === 'codex' ? vi.mocked(generateCodexDelegation).mock.calls[0][0].source
        : vi.mocked(generateClaudeOneShot).mock.calls[0][0].source;
    expect(typeof received).toBe('string');
    expect(String(received).split('\n\n').slice(1).map(line => JSON.parse(line))).toEqual([
      { attachment: 'sample.pdf', text: '[第 2 页]\n合成 PDF 内容', partial: true },
      { attachment: 'sample.csv', text: '名称,数量\n合成,3\n' },
    ]);
    extractDocument.mockResolvedValueOnce({ text: '', partial: true, overflow: false });
    await handler('delegate_tasks', { tasks: [task] }, signal, 'extract-empty');
    await vi.waitFor(async () => expect((await queue.list(owner.conversationId))[1].tasks[0]).toMatchObject({
      status: 'failed', reason: 'DELEGATION_DOCUMENT_NO_TEXT',
    }));
    expect(stream.mock.calls.length + vi.mocked(generateCodexDelegation).mock.calls.length + vi.mocked(generateClaudeOneShot).mock.calls.length).toBe(1);
  } finally { queue.close(); await testRm(directory, { recursive: true, force: true }); }
});
