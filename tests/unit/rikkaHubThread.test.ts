// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { creationHostText, creationHostVisibleText, creationInstructions } from '../../src/main/runtime/PartnerCreationInstructions';
import { ExternalThreadAdapter } from '../../src/main/adapters/ExternalThreadAdapter';
import { normalizeExternalThreadUrl } from '../../src/main/adapters/ExternalThreadTransport';
import { RikkaHubClient } from '../../src/main/adapters/RikkaHubClient';
import { AGENT_PROTOCOL_VERSION, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { syncExternalThreadMessages } from '../../src/renderer/app/externalThreadHistory';
import { createInitialState } from '../../src/renderer/data/initialState';
import { ASTERIUM_USER_ID } from '../../src/shared/identity';
import type { ExistingThreadPartner, PrototypeState } from '../../src/renderer/types/domain';

const id = '00000000-0000-7000-8000-000000000001';
const when = '2026-01-01T00:00:00.000Z';
const body = (role: string, text: string) => ({ role, createdAt: when, parts: [{ type: 'text', text }] });
const first = { id: '00000000-0000-7000-8000-000000000002', selectIndex: 1, messages: [body('assistant', '旧分支'), body('assistant', '当前分支')] };
const sent = { id: '00000000-0000-7000-8000-000000000003', selectIndex: 0, messages: [body('user', '星丛的新消息')] };
const reply = { id: '00000000-0000-7000-8000-000000000004', selectIndex: 0, messages: [body('assistant', '同一条对话的回复')] };
const command: SendMessageCommand = {
  protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'synthetic', clientMessageId: 'synthetic',
  conversationId: 'test-chat', partnerId: 'test-rikkahub', connectionSource: 'existing_thread', sessionId: id,
  content: { type: 'text', text: '星丛的新消息' },
};

it('preserves raw prompts in history and offers the desktop card format only on eligible messages', () => {
  const desktop = { ...command, replyFormat: 'asterium' as const };
  expect(creationInstructions(command)).toBe('');
  expect(creationInstructions({ ...desktop, route: { scope: 'workspace', projectId: 'synthetic' } })).toBe('');
  expect(creationInstructions({ ...desktop, route: { scope: 'group', roomId: 'r', roundId: 'a', bindingGeneration: 1, inputThroughSeq: 2 } })).toBe('');
  for (const text of ['/compact', '/new', '/创作家', '', '好'.repeat(7900)]) {
    expect(creationHostText({ ...desktop, content: { type: 'text', text } }, false)).toBe(text);
  }
  for (const text of ['今天好累', '/创作 推荐一张卡片']) {
    const input = { ...desktop, content: { type: 'text' as const, text } };
    const framed = creationHostText(input, false);
    expect(framed).toContain('```asterium');
    expect(creationHostVisibleText(framed)).toBe(text);
    expect(creationHostText(input, true)).toBe(text.startsWith('/') ? framed : text);
  }
});

it('matches the decorated outbound text and uses the original message for subsequent sends', async () => {
  const messages: import('../../src/shared/externalThreads').ExternalThreadMessage[] = [];
  const client = {
    read: async () => ({ threadId: id, generating: false, messages: [...messages] }),
    send: async (_thread: string, text: string) => {
      messages.push({ id: String(messages.length), role: 'user', text, occurredAt: when });
      messages.push({ id: String(messages.length), role: 'assistant', text: '好呀', occurredAt: when });
    },
  };
  for (let i = 0; i < 2; i++) {
    const adapter = new ExternalThreadAdapter(client, id, 'RikkaHub');
    const events = [];
    for await (const event of adapter.sendMessage({ ...command, clientMessageId: 'turn-' + i, replyFormat: 'asterium' })) events.push(event);
    expect(events.at(-1)?.type).toBe('run.completed');
  }
  expect(messages[0].text).toContain('```asterium');
  expect(messages[2].text).toBe(command.content.text);
});

it('selects the RikkaHub branch and sends once to the same existing conversation', async () => {
  let posts = 0;
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === '/api/auth/token') {
      expect(JSON.parse(String(init?.body))).toEqual({ password: 'synthetic' });
      return Response.json({ token: 'synthetic-session', expiresAt: Date.now() + 120_000 });
    }
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer synthetic-session');
    expect(init?.redirect).toBe('error');
    if (path === '/api/conversations/paged') return Response.json({ items: [{ id, title: '示例旧对话' }] });
    if (path === '/api/conversations/' + id + '/messages') {
      posts += 1;
      expect(JSON.parse(String(init?.body))).toEqual({ parts: [{ type: 'text', text: '星丛的新消息' }] });
      return Response.json({ status: 'accepted' }, { status: 202 });
    }
    expect(path).toBe('/api/conversations/' + id);
    return Response.json({ id, messages: posts ? [first, sent, reply] : [first] });
  });
  const client = new RikkaHubClient('http://127.0.0.1:45678', 'synthetic', fetcher);
  expect(await client.list()).toEqual([{ id, title: '示例旧对话' }]);
  expect((await client.read(id)).messages.map(m => m.text)).toEqual(['当前分支']);
  const adapter = new ExternalThreadAdapter(client, id, 'RikkaHub');
  const events = [];
  for await (const event of adapter.sendMessage(command)) events.push(event);
  expect(posts).toBe(1);
  expect(events).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'message.accepted', sessionId: id }),
    expect.objectContaining({ type: 'text.delta', text: '同一条对话的回复' }),
    expect.objectContaining({ type: 'run.completed', sessionId: id }),
  ]));
  expect(() => normalizeExternalThreadUrl('http://www.example.com')).toThrow('EXTERNAL_THREAD_ADDRESS_INVALID');
  expect(() => normalizeExternalThreadUrl('http://user:pass@127.0.0.1')).toThrow('EXTERNAL_THREAD_ADDRESS_INVALID');
});

it('replaces the displayed send with the canonical remote history without duplicates', () => {
  const initial = createInitialState();
  const partner = { ...initial.partners[0], id: command.partnerId, sourceMode: 'existing_thread', serviceType: 'rikkahub', threadId: id } as ExistingThreadPartner;
  const state: PrototypeState = { ...initial, partners: [partner], conversations: [{
    id: command.conversationId, partnerId: partner.id, sessionId: id, title: '合成对话', updatedAt: when,
    permissionMode: 'manual', planMode: 'default', messages: [
      { id: 'star-pending', authorId: ASTERIUM_USER_ID, createdAt: '00:00', occurredAt: when, content: '星丛的新消息', status: 'delivered' },
    ],
  }] };
  const snapshot = { threadId: id, generating: false, messages: [
    { id: sent.id, role: 'user' as const, text: '星丛的新消息', occurredAt: when },
    { id: reply.id, role: 'assistant' as const, text: '同一条对话的回复', occurredAt: when },
  ] };
  const action = { type: 'externalThreadSnapshot' as const, partnerId: partner.id, conversationId: command.conversationId, provider: 'rikkahub' as const, snapshot };
  const settled = syncExternalThreadMessages(state, action);
  expect(settled.conversations[0].messages.map(m => m.content)).toEqual(['星丛的新消息', '同一条对话的回复']);
  expect(syncExternalThreadMessages(settled, action)).toBe(settled);
});
