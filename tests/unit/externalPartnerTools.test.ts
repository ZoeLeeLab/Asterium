// @vitest-environment node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { request as httpRequest } from 'node:http';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { autoTestOutput, spawnTestProcess } from '../helpers/autoTest.mjs';
import { SingleChatHistoryStore } from '../../src/main/conversation/SingleChatHistoryStore';
import { SingleChatMessageStore } from '../../src/main/conversation/SingleChatMessageStore';
import { createDelegationToolHandler } from '../../src/main/runtime/DelegationToolHandler';
import { AutomationAgentTools } from '../../src/main/automation/AutomationAgentTools';
import { ExternalPartnerTools } from '../../src/main/runtime/ExternalPartnerTools';
import { PartnerDelegation } from '../../src/main/runtime/PartnerDelegation';
import { ArtifactRegistry } from '../../src/main/security/ArtifactRegistry';
import { StudioMcpAccessStore } from '../../src/main/studio/StudioMcpAccessStore';
import { StudioMcpHost } from '../../src/main/studio/StudioMcpHost';
import type { StudioPartnerRecord } from '../../src/main/studio/StudioRuntimeCatalog';
import { AGENT_PROTOCOL_VERSION, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { ASTERIUM_USER_ID } from '../../src/shared/identity';
import { createInitialState } from '../../src/renderer/data/initialState';

const now = '2026-01-01T00:00:00.000Z';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf6sAAAAASUVORK5CYII=', 'base64');
const zip = Buffer.from('504b0506000000000000000000000000000000000000', 'hex');

async function setup() {
  const root = autoTestOutput();
  const partnerId = 'external-fixture', conversationId = 'fixture-chat', threadId = 'fixture-native-thread';
  let currentThread = threadId;
  const history = new SingleChatHistoryStore(root);
  const messages = new SingleChatMessageStore(path.join(root, 'legacy.json'), history);
  const { conversations: initialConversations, ...profile } = createInitialState();
  void initialConversations;
  await history.initialize(async () => ({
    profile: { ...profile, activeConversationId: conversationId, activePartnerId: partnerId },
    deletedConversationIds: [],
    conversations: [{
      id: conversationId, partnerId, sessionId: threadId, title: '合成单聊', updatedAt: now,
      messages: [{ id: 'user-message', authorId: ASTERIUM_USER_ID, content: '请测试委派', createdAt: '00:00', occurredAt: now }],
    }],
  }));
  const access = new StudioMcpAccessStore(path.join(root, 'access.json'), 0, true);
  const host = new StudioMcpHost(access, id => id === partnerId);
  const artifacts = new ArtifactRegistry({ storePath: path.join(root, 'artifacts.json'), cacheDirectory: path.join(root, 'cache') });
  const execute = vi.fn(async () => '合成任务结果');
  const delegation = new PartnerDelegation(path.join(root, 'delegation.json'), execute);
  const managed: StudioPartnerRecord = {
    partnerId: 'local-fixture', sourceMode: 'local_cli', available: true, fallbackModel: '',
    publicIdentity: { displayName: '合成本机伙伴', mentionName: '合成伙伴', introduction: '', expertise: '' },
    management: { userProfile: false, personality: false, memoryMode: 'self_managed' },
    runtime: { kind: 'local', adapterType: 'claude_code', workspaceGrantIds: [] },
    runtimeContext: { source: 'local_cli' },
  };
  const catalog = { allPartners: () => [managed] };
  const realHandler = createDelegationToolHandler({
    existingReviewConnection: () => undefined,
    conversationDeletions: { isDeleted: async () => false },
    delegation,
    delegationHandles: {},
    studioRuntimeCatalog: catalog,
  } as unknown as Parameters<typeof createDelegationToolHandler>[0]);
  const emit = vi.fn();
  let enabled = false;
  const partnerTools = new ExternalPartnerTools({
    automationEnabled: async () => enabled,
    history, messages, artifacts, delegation, emit, catalog,
    currentThread: () => currentThread,
    toolsFor: realHandler,
  });
  const confirm = vi.fn(async () => true);
  const mutate = vi.fn(async () => ({ automations: [] }));
  const get = vi.fn(async () => ({ automations: [], runs: [], targets: [{ target: {
    partnerId, conversationId, nativeThreadId: threadId, bindingGeneration: 1, sourceMode: 'existing_thread',
  }, label: 'test', available: true }] }));
  partnerTools.automation = new AutomationAgentTools({ get, mutate } as unknown as ConstructorParameters<typeof AutomationAgentTools>[0], confirm);
  host.partnerTools = partnerTools;
  const binding = await partnerTools.bind(partnerId);
  const single = await access.issue(partnerId, binding);
  const status = await host.configure({ enabled: true, port: 0, publicOrigin: '' });
  const origin = 'http://127.0.0.1:' + status.configuration.port;
  return {
    root, host, access, history, artifacts, delegation, execute, emit, partnerTools, origin, partnerId, conversationId, threadId, single,
    confirm, mutate, get, enable: (value: boolean) => { enabled = value; },
    changeThread: () => { currentThread = 'another-thread'; },
    close: async () => { delegation.close(); await host.dispose(); partnerTools.dispose(); await history.flush(); },
  };
}

it('delivers a PNG and a ZIP from the single-chat helper, persists the cards, and closes stale access', async () => {
  const s = await setup();
  const workspace = path.join(s.root, 'source-files');
  await mkdir(workspace);
  await writeFile(path.join(workspace, '合成图片.png'), png);
  await writeFile(path.join(workspace, '合成资料.zip'), zip);
  const child = spawnTestProcess(process.execPath, [path.resolve('tools/external-partner/asterium-partner-tools.cjs')], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ASTERIUM_PARTNER_TOOLS_ORIGIN: s.origin, ASTERIUM_PARTNER_TOOLS_TOKEN: s.single.token, ASTERIUM_PARTNER_TOOLS_FILE_ROOT: workspace },
  });
  const replies = createInterface({ input: child.stdout! })[Symbol.asyncIterator]();
  let sequence = 0;
  const rpc = async (method: string, params?: object) => {
    const id = ++sequence;
    child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const line = (await replies.next()).value;
    if (typeof line !== 'string') throw new Error('Expected MCP helper response');
    const reply = JSON.parse(line);
    expect(reply.id).toBe(id);
    return reply.result;
  };
  const deliver = (name: string, requestId: string) => rpc('tools/call', { name: 'deliver_file', arguments: { path: name, requestId } });
  try {
    expect((await rpc('tools/list')).tools.map((item: { name: string }) => item.name)).toEqual(['deliver_file', 'delegate_tasks', 'asterium_automation']);
    const list = () => rpc('tools/call', { name: 'asterium_automation', arguments: { action: 'list' } });
    expect((await list()).content[0].text).toBe('AUTOMATION_EXTERNAL_DISABLED');
    expect(s.get).not.toHaveBeenCalled();
    s.enable(true);
    expect((await list()).structuredContent.targets[0].conversationId).toBe(s.conversationId);
    expect(s.get).toHaveBeenCalledWith(s.partnerId);
    const image = (await deliver('合成图片.png', 'image')).structuredContent;
    const archive = (await deliver('合成资料.zip', 'zip')).structuredContent;
    expect((await deliver('合成资料.zip', 'zip')).structuredContent).toEqual(archive);
    expect((await s.artifacts.read(image.id)).dataUrl).toBe('data:image/png;base64,' + png.toString('base64'));
    expect(await readFile(await s.artifacts.pathFor(archive.id))).toEqual(zip);
    const saved = await s.history.readConversation(s.conversationId);
    expect(saved?.conversation.messages.flatMap(message => message.timeline ?? []).map(item => item.kind === 'file' && item.artifactId)).toEqual([image.id, archive.id]);
    expect(s.emit).toHaveBeenCalledWith(expect.objectContaining({ conversationId: s.conversationId, threadId: s.threadId, file: image }));
    const wrongScope = await fetch(s.origin + '/mcp', { method: 'POST', headers: { Authorization: 'Bearer ' + s.single.token } });
    expect(wrongScope.status).toBe(404);
    s.changeThread();
    expect((await deliver('合成资料.zip', 'stale')).content[0].text).toBe('PARTNER_TOOLS_BINDING_CHANGED');
    const snapshot = (await s.history.open())!;
    const { messages: previousMessages, ...metadata } = snapshot.conversations[0];
    void previousMessages;
    await s.history.write({ generation: snapshot.generation, changes: [{ conversationId: s.conversationId,
      metadata: { ...metadata, sessionId: 'another-thread' }, upsert: [], remove: [] }] });
    // Same credential, same desktop chat, now an agreed new native thread.
    expect((await deliver('合成图片.png', 'new-thread-image')).structuredContent.name).toBe('合成图片.png');
    const listed = await fetch(s.origin + '/partner-tools', { method: 'POST', headers: { Authorization: 'Bearer ' + s.single.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'list' }) });
    expect(listed.status).toBe(200);
    expect((await listed.json()).partners).toHaveLength(1);
    await s.access.revoke(s.single.credential.credentialId);
    expect((await deliver('合成资料.zip', 'revoked')).content[0].text).toBe('STUDIO_MCP_UNAUTHORIZED');
  } finally {
    child.stdin?.end();
    await replies.return?.();
    await s.close();
  }
});

it.each(['rollover', 'revoke'] as const)('rejects an in-flight upload when authority changes: %s', async change => {
  const s = await setup();
  let entered!: () => void;
  const bindingRead = new Promise<void>(resolve => { entered = resolve; });
  const original = s.history.readMetadata.bind(s.history);
  vi.spyOn(s.history, 'readMetadata').mockImplementation(async id => { const value = await original(id); entered(); return value; });
  let upload!: ReturnType<typeof httpRequest>;
  const response = new Promise<{ status: number; error: string }>((resolve, reject) => {
    upload = httpRequest(s.origin + '/partner-tools', { method: 'POST', headers: { Authorization: 'Bearer ' + s.single.token, 'Content-Type': 'application/octet-stream', 'Content-Length': png.length, 'X-Asterium-File-Name': Buffer.from('fixture.png').toString('base64url'), 'X-Asterium-Request-Id': 'fixture-upload-race' } }, reply => {
      const parts: Buffer[] = []; reply.on('data', part => parts.push(Buffer.from(part))); reply.on('end', () => resolve({ status: reply.statusCode!, error: JSON.parse(Buffer.concat(parts).toString()).error }));
    });
    upload.on('error', reject); upload.write(png.subarray(0, 8));
  });
  try {
    await bindingRead;
    if (change === 'revoke') await s.access.revoke(s.single.credential.credentialId);
    else {
      s.changeThread();
      const snapshot = (await s.history.open())!;
      const { messages, ...metadata } = snapshot.conversations[0]; void messages;
      await s.history.write({ generation: snapshot.generation, changes: [{ conversationId: s.conversationId, metadata: { ...metadata, sessionId: 'another-thread' }, upsert: [], remove: [] }] });
    }
    upload.end(png.subarray(8));
    expect(await response).toMatchObject(change === 'revoke' ? { status: 401, error: 'STUDIO_MCP_UNAUTHORIZED' } : { status: 409, error: 'PARTNER_TOOLS_BINDING_CHANGED' });
    expect(s.emit).not.toHaveBeenCalled();
  } finally { upload.destroy(); await s.close(); }
});

it.each(['rollover', 'revoke'] as const)('rechecks authority after asynchronous artifact registration: %s', async change => {
  const s = await setup();
  const register = s.artifacts.register.bind(s.artifacts);
  vi.spyOn(s.artifacts, 'register').mockImplementation(async (...args) => {
    const artifact = await register(...args);
    if (change === 'revoke') await s.access.revoke(s.single.credential.credentialId);
    else s.changeThread();
    return artifact;
  });
  try {
    const response = await fetch(s.origin + '/partner-tools', { method: 'POST', headers: {
      Authorization: 'Bearer ' + s.single.token, 'Content-Type': 'application/octet-stream',
      'X-Asterium-File-Name': Buffer.from('fixture.png').toString('base64url'), 'X-Asterium-Request-Id': 'register-race',
    }, body: png });
    expect(response.status).toBe(change === 'revoke' ? 401 : 409);
    expect(s.emit).not.toHaveBeenCalled();
    expect((await s.history.readConversation(s.conversationId))?.conversation.messages).toHaveLength(1);
  } finally { await s.close(); }
});

it('uses the bound user turn and existing queue to return scoped task results', async () => {
  const s = await setup();
  const command: SendMessageCommand = {
    type: 'message.send', protocolVersion: AGENT_PROTOCOL_VERSION, commandId: 'fixture-turn', clientMessageId: 'fixture-turn',
    conversationId: s.conversationId, partnerId: s.partnerId, sessionId: s.threadId, connectionSource: 'existing_thread',
    content: { type: 'text', text: '请测试委派' },
    sourceMessage: { messageId: 'user-message', authorType: 'user', authorId: ASTERIUM_USER_ID, content: '请测试委派', createdAt: '00:00' },
  };
  const call = (input: object) => fetch(s.origin + '/partner-tools', { method: 'POST',
    headers: { Authorization: 'Bearer ' + s.single.token, 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  const submit = { action: 'submit', requestId: 'one-task', tasks: [{ targetPartnerId: 'local-fixture', instruction: '合成只读任务' }] };
  try {
    expect(await (await call({ action: 'list' })).json()).toEqual({ partners: [{ id: 'local-fixture', name: '合成本机伙伴' }] });
    expect((await call(submit)).status).toBe(409);
    s.partnerTools.observeUserTurn(command, s.threadId, 'accepted');
    const started = await (await call(submit)).json();
    expect(started).toMatchObject({ tasks: [{ targetPartnerId: 'local-fixture' }] });
    expect((await (await call(submit)).json()).id).toBe(started.id);
    expect((await call({ ...submit, requestId: 'second-batch' })).status).toBe(409);
    s.partnerTools.observeUserTurn(command, s.threadId, 'ended');
    expect((await call({ ...submit, requestId: 'after-turn' })).status).toBe(409);
    await vi.waitFor(async () => {
      const result = await (await call({ action: 'result', batchId: started.id })).json();
      expect(result).toMatchObject({ tasks: [{ status: 'succeeded', result: '合成任务结果' }] });
    });
    expect(s.execute).toHaveBeenCalledOnce();
    expect((await s.delegation.list(s.conversationId))[0]).toMatchObject({ messageId: 'user-message', partnerId: s.partnerId });
    s.changeThread();
    const snapshot = (await s.history.open())!;
    const { messages, ...metadata } = snapshot.conversations[0]; void messages;
    await s.history.write({ generation: snapshot.generation, changes: [{ conversationId: s.conversationId, metadata: { ...metadata, sessionId: 'another-thread' },
      upsert: [{ id: 'new-user-message', authorId: ASTERIUM_USER_ID, content: '请再次测试委派', createdAt: '00:01', occurredAt: now }], remove: [] }] });
    const next = { ...command, commandId: 'next-turn', clientMessageId: 'next-turn', sessionId: 'another-thread', sourceMessage: { ...command.sourceMessage!, messageId: 'new-user-message' } };
    s.partnerTools.observeUserTurn(next, 'another-thread', 'accepted');
    expect((await call({ ...submit, requestId: 'after-rollover' })).status).toBe(200);
    expect((await (await call({ action: 'result', batchId: started.id })).json()).tasks[0].status).toBe('succeeded');
  } finally {
    await s.close();
  }
});

it.each(['approve', 'decline', 'switch', 'revoke', 'disable'] as const)('rechecks single-chat automation authority during confirmation (%s)', async scenario => {
  const s = await setup();
  try {
    s.enable(true);
    s.confirm.mockImplementationOnce(async () => {
      if (scenario === 'switch') s.changeThread();
      if (scenario === 'revoke') await s.access.revoke(s.single.credential.credentialId);
      if (scenario === 'disable') s.enable(false);
      return scenario !== 'decline';
    });
    const send = (input: object) => fetch(s.origin + '/partner-tools', {
      method: 'POST', headers: { Authorization: 'Bearer ' + s.single.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'automation', input }),
    });
    expect((await send({ action: 'list', partnerId: 'someone-else' })).status).toBe(400);
    const result = await send({
      action: 'create', requestId: 'fixture-automation', name: 'fixture', instructions: 'fixture',
      conversationId: s.conversationId, timezone: 'UTC', schedule: { type: 'daily', time: '09:00' },
    });
    const body = await result.json();
    expect(s.confirm).toHaveBeenCalledOnce();
    if (scenario === 'approve') {
      expect(body).toMatchObject({ saved: true });
      expect(s.mutate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ action: 'create' }), s.partnerId);
    } else {
      expect(body).toMatchObject({ error: {
        decline: 'AUTOMATION_USER_DECLINED', switch: 'PARTNER_TOOLS_BINDING_CHANGED',
        revoke: 'STUDIO_MCP_UNAUTHORIZED', disable: 'AUTOMATION_EXTERNAL_DISABLED',
      }[scenario] });
      expect(s.mutate).not.toHaveBeenCalled();
    }
  } finally { await s.close(); }
});

it('cancels pending external automation confirmation when the helper disconnects', async () => {
  const s = await setup();
  try {
    s.enable(true);
    const cancelled = vi.fn();
    const confirm = vi.fn<ConstructorParameters<typeof AutomationAgentTools>[1]>(async (_request, owner) =>
      new Promise<boolean>(resolve => owner.signal!.addEventListener('abort', () => { cancelled(); resolve(false); }, { once: true })));
    s.partnerTools.automation = new AutomationAgentTools({ get: s.get, mutate: s.mutate } as unknown as ConstructorParameters<typeof AutomationAgentTools>[0], confirm);
    const controller = new AbortController();
    const pending = fetch(s.origin + '/partner-tools', {
      method: 'POST', signal: controller.signal, headers: { Authorization: 'Bearer ' + s.single.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'automation', input: {
        action: 'create', requestId: 'fixture-cancel', name: 'fixture', instructions: 'fixture',
        conversationId: s.conversationId, timezone: 'UTC', schedule: { type: 'daily', time: '09:00' },
      } }),
    });
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    controller.abort();
    await expect(pending).rejects.toThrow();
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
    expect(s.mutate).not.toHaveBeenCalled();
  } finally { await s.close(); }
});
