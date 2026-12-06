import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { SingleChatHistoryStore } from '../../src/main/conversation/SingleChatHistoryStore';
import { SingleChatMessageStore } from '../../src/main/conversation/SingleChatMessageStore';
import { mergeLegacySingleChats } from '../../src/main/conversation/singleChatHistoryProjection';
import { PrototypeProvider, usePrototype } from '../../src/renderer/app/PrototypeProvider';
import { ChatPage } from '../../src/renderer/pages/ChatPage';
import { STATE_KEY } from '../../src/renderer/app/persistence';
import type { CodexHistoryRequest, CodexHistorySearchRequest } from '../../src/shared/codexHistory';
import type { ApiPartner, LocalCliPartner } from '../../src/renderer/types/domain';
import { AGENT_PROTOCOL_VERSION, type RendererAgentEvent, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { CODEX_THREAD_IN_USE } from '../../src/shared/codexThreadInUse';
import { SINGLE_CHAT_PAGE_SIZE } from '../../src/shared/singleChatHistory';
import { autoTestOutput } from '../helpers/autoTest.mjs';
import { createTestState } from '../fixtures/applicationState';

const partnerId = 'fixture-api';
const conversationId = 'fixture-history-chat';
const now = '2026-01-01T00:00:00.000Z';

afterEach(() => {
  window.asteriumConversations = undefined;
  window.asteriumAgents = undefined;
});

function seed() {
  const state = createTestState();
  const partner = state.partners.find(item => item.id === partnerId) as ApiPartner;
  state.partners = [{ ...partner, isPrototype: false, configured: true, endpoint: 'https://fixture.invalid', credentialRef: 'fixture' }];
  state.conversations = [{ id: conversationId, partnerId, title: '合成单聊', updatedAt: now, messages: [] }];
  state.activePartnerId = partnerId;
  state.activeConversationId = conversationId;
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

function connect(profile: string, stopNextUserWrite?: () => Promise<void>) {
  const history = new SingleChatHistoryStore(profile);
  const legacy = new SingleChatMessageStore(path.join(profile, 'single-chat-messages.v1.json'), history);
  const userSaved = deferred();
  const sent = deferred();
  const open = vi.fn((recent?: boolean) => recent ? history.openRecent() : history.open());
  const migrate = vi.fn(async (input, recent?: boolean) => {
    await history.initialize(async () => ({
      profile: input.profile,
      conversations: mergeLegacySingleChats(input.conversations, await legacy.listLegacy()),
      deletedConversationIds: [],
    }));
    return (await (recent ? history.openRecent() : history.open()))!;
  });
  const write = vi.fn<NonNullable<NonNullable<typeof window.asteriumConversations>['writeHistory']>>(async input => {
    const userWrite = input.changes.some(change => change.upsert.some(message => message.status === 'sending'));
    if (userWrite) await stopNextUserWrite?.();
    await history.write(input);
    if (userWrite) userSaved.resolve();
  });
  window.asteriumConversations = {
    delete: vi.fn(), listDeleted: vi.fn(async () => []),
    openHistory: open, migrateHistory: migrate, writeHistory: write,
    readHistoryPage: request => history.readPage(request), searchHistory: request => history.search(request),
    readToolOutput: vi.fn(request => history.readToolOutput(request)),
  };
  let listener: (event: RendererAgentEvent) => void = () => undefined;
  const send = vi.fn(async (_connection, command: SendMessageCommand) => {
    const saved = await history.readConversation(conversationId);
    expect(saved?.conversation.messages.some(message => message.id === command.messageId)).toBe(true);
    sent.resolve();
    return { runId: 'fixture-run', sessionId: 'fixture-session' };
  });
  window.asteriumAgents = {
    detectClaude: vi.fn(), selectWorkspace: vi.fn(), sendClaudeMessage: vi.fn(), cancelRun: vi.fn(),
    resumeSession: vi.fn(), sendApiMessage: send, onEvent: callback => { listener = callback; return () => { listener = () => undefined; }; },
  };
  const emit = (type: string, sequence: number, values = {}) => {
    const command = send.mock.calls[0][1];
    act(() => listener({
      protocolVersion: AGENT_PROTOCOL_VERSION, eventId: 'fixture-event-' + sequence,
      connectionSource: 'api_partner', partnerId, conversationId, clientMessageId: command.clientMessageId,
      runId: 'fixture-run', sessionId: 'fixture-session', occurredAt: now, sequence, type, ...values,
    } as RendererAgentEvent));
  };
  return { history, legacy, open, migrate, send, emit, emitRaw: (event: RendererAgentEvent) => act(() => listener(event)), userSaved: userSaved.promise, sent: sent.promise };
}

function RecentHistoryReady() {
  const { chatHistoryLoading } = usePrototype();
  return chatHistoryLoading ? null : <span hidden data-testid="recent-history-ready" />;
}

async function mount(fixture: ReturnType<typeof connect>) {
  const openIndex = fixture.open.mock.results.length, migrateIndex = fixture.migrate.mock.results.length;
  const view = render(<MemoryRouter initialEntries={['/chat']}><PrototypeProvider><RecentHistoryReady /><ChatPage /></PrototypeProvider></MemoryRouter>);
  // Await the real startup IO before the DOM assertions, including on a fresh mount after restart.
  await act(async () => {
    const existing = await fixture.open.mock.results[openIndex].value;
    if (!existing) await fixture.migrate.mock.results[migrateIndex].value;
  });
  return view;
}

async function sendPrompt(text: string, label = /给 测试伙伴 C 发送消息/) {
  await screen.findByTestId('recent-history-ready');
  const input = await screen.findByLabelText<HTMLTextAreaElement>(label);
  const form = input.form!;
  await act(async () => { fireEvent.change(input, { target: { value: text } }); });
  const send = await waitFor(() => {
    expect(input).toHaveValue(text);
    const button = within(form).getByRole('button', { name: '发送' });
    expect(button).toBeEnabled();
    return button;
  }, { container: form });
  fireEvent.click(send);
  return input;
}

it('saves an Antigravity model from the real chat card and forwards it through the ordinary send path', async () => {
  const state = createTestState();
  const partner = { ...state.partners[0], isPrototype: false, sourceMode: 'local_cli', adapterType: 'antigravity_acp', connectionKind: 'local_antigravity', partnerRootGrantId: 'fixture-root' } as LocalCliPartner;
  state.partners = [partner];
  state.conversations = [{ id: conversationId, partnerId: partner.id, title: '合成模型选择', updatedAt: now, messages: [] }];
  state.activePartnerId = partner.id; state.activeConversationId = conversationId;
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
  const fixture = connect(path.join(autoTestOutput(), 'antigravity-model'));
  const list = vi.fn(async () => ({ currentModel: 'fixture-high', models: [{ model: 'fixture-high', displayName: 'Fixture High' }, { model: 'fixture-low', displayName: 'Fixture Low' }] }));
  const send = vi.fn(async () => ({ runId: 'fixture-antigravity-run', sessionId: 'fixture-antigravity-session' }));
  window.asteriumAgents!.listAntigravityModels = list;
  window.asteriumAgents!.sendLocalCliMessage = send;
  await mount(fixture);
  await screen.findByTestId('recent-history-ready');
  expect(list).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: '拉取模型' })).not.toBeInTheDocument();
  fireEvent.focus(screen.getByRole('combobox', { name: '选择 Antigravity 模型' }));
  await screen.findByRole('option', { name: 'Fixture Low' });
  fireEvent.change(screen.getByRole('combobox', { name: '选择 Antigravity 模型' }), { target: { value: 'fixture-low' } });
  await sendPrompt('合成模型验收', /发送消息/);
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  const args = send.mock.calls[0] as unknown[];
  expect(args[0]).toBe('antigravity_acp');
  expect(args[4]).toMatchObject({ execution: { antigravityModel: { model: 'fixture-low' } } });
  expect(screen.getByRole('combobox', { name: '选择 Antigravity 模型' })).toBeDisabled();
  const eventBase = { protocolVersion: AGENT_PROTOCOL_VERSION, connectionSource: 'local_cli', partnerId: partner.id, conversationId,
    clientMessageId: (args[4] as SendMessageCommand).clientMessageId, runId: 'fixture-antigravity-run', sessionId: 'fixture-antigravity-session', occurredAt: now } as const;
  const event = (sequence: number, values: object) => fixture.emitRaw({ ...eventBase, sequence, eventId: 'fixture-runtime-' + sequence, ...values } as RendererAgentEvent);
  event(1, { type: 'session.bound', isNew: true, model: 'fixture-high', modelSource: 'runtime' });
  expect(screen.getByText('当前模型').parentElement).toHaveTextContent('fixture-high');
  event(2, { type: 'extension.event', namespace: 'asterium.runtime', name: 'model_observed', schemaVersion: 1, payload: { model: 'fixture-low', source: 'runtime' } });
  expect(screen.getByText('当前模型').parentElement).toHaveTextContent('fixture-low');
  event(3, { type: 'message.accepted' });
  event(4, { type: 'reasoning.started', reasoningId: 'thought-1', summary: '伙伴正在思考…' });
  event(5, { type: 'reasoning.delta', reasoningId: 'thought-1', text: '合成思考详情' });
  expect(screen.getByText('测试伙伴 A正在思考…')).toBeInTheDocument();
  expect(screen.queryByText('合成思考详情')).not.toBeInTheDocument();
  event(6, { type: 'reasoning.completed', reasoningId: 'thought-1', outcome: 'completed', truncated: false });
  event(7, { type: 'text.delta', text: '合成回复' });
  event(8, { type: 'run.completed', finishReason: 'end_turn' });
  await waitFor(() => expect(screen.getByRole('combobox', { name: '选择 Antigravity 模型' })).toBeEnabled());
  // Real filesystem checkpoints can queue behind earlier deltas during the full suite.
  await waitFor(async () => {
    const saved = (await fixture.history.readConversation(conversationId))?.conversation.messages.at(-1);
    expect(saved?.runState).toBe('completed');
    expect(saved?.timeline).toContainEqual(expect.objectContaining({ kind: 'reasoning', state: 'success', detail: '合成思考详情' }));
  }, { timeout: 5000 });
});

it('cuts over once, preserves the old snapshot, and saves a plain reply at its end', async () => {
  seed();
  const profile = path.join(autoTestOutput(), 'plain');
  const original = localStorage.getItem(STATE_KEY);
  const writeStarted = deferred();
  const allowWrite = deferred();
  const fixture = connect(profile, () => {
    writeStarted.resolve();
    return allowWrite.promise;
  });
  const view = await mount(fixture);
  try {
    const input = await sendPrompt('纯文字问题');
    await writeStarted.promise;
    expect(input).toHaveValue('');
    const pending = screen.getByText('纯文字问题').closest('article')!;
    expect(within(pending).getByText('发送中')).toBeVisible();
    expect(fixture.send).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '下一条消息' } });
  } finally {
    allowWrite.resolve();
  }
  await act(async () => {
    await fixture.userSaved;
    await fixture.sent;
  });
  expect(fixture.send).toHaveBeenCalledOnce();
  expect(screen.getAllByText('纯文字问题')).toHaveLength(1);
  const inputAfterSend = within(view.container.querySelector('form.composer')!).getByRole('textbox');
  expect(inputAfterSend).toHaveValue('下一条消息');
  fireEvent.change(inputAfterSend, { target: { value: '' } });
  fixture.emit('session.bound', 1, { isNew: true });
  fixture.emit('text.delta', 2, { text: '纯文字回复完成' });
  await screen.findByText('纯文字回复完成');
  expect((await fixture.history.readConversation(conversationId))?.conversation.messages.map(message => message.content)).toEqual(['纯文字问题']);
  fixture.emit('run.completed', 3);
  await waitFor(async () => expect((await fixture.legacy.getConversation(conversationId))?.messages.map(message => message.content))
    .toEqual(['纯文字问题', '纯文字回复完成']));
  expect(localStorage.getItem(STATE_KEY)).toBe(original);
  view.unmount();

  localStorage.setItem(STATE_KEY, '{"stale":true}');
  const restarted = connect(profile);
  await mount(restarted);
  expect(await screen.findByText('纯文字回复完成')).toBeInTheDocument();
  expect(restarted.migrate).not.toHaveBeenCalled();
  expect(restarted.send).not.toHaveBeenCalled();
});

it('reopens at the last completed tool and does not replay the unsaved suffix', async () => {
  seed();
  const profile = path.join(autoTestOutput(), 'tool');
  const fixture = connect(profile);
  const view = await mount(fixture);
  await sendPrompt('工具测试');
  await act(async () => { await fixture.sent; });
  expect(fixture.send).toHaveBeenCalledOnce();
  fixture.emit('session.bound', 1, { isNew: true });
  fixture.emit('text.delta', 2, { text: '工具前已保存的文字' });
  const detail = '合成工具输出开始' + 'x'.repeat(70_000) + '合成工具输出结尾';
  fixture.emit('tool.completed', 3, { toolCallId: 'fixture-tool', summary: '示例工具结果', outcome: 'success', detail });
  await waitFor(async () => {
    const saved = await fixture.history.readConversation(conversationId);
    expect(saved?.conversation.messages.at(-1)?.timeline).toContainEqual(expect.objectContaining({ toolCallId: 'fixture-tool', state: 'success', detailRef: expect.anything() }));
  }, { timeout: 5000 });
  fixture.emit('text.delta', 4, { text: '这一段只在内存' });
  expect(await screen.findByText('这一段只在内存')).toBeInTheDocument();
  view.unmount();

  const restarted = connect(profile);
  await mount(restarted);
  expect(await screen.findByText('工具前已保存的文字')).toBeInTheDocument();
  expect(screen.getByText('回复中断')).toBeInTheDocument();
  expect(screen.queryByText('这一段只在内存')).not.toBeInTheDocument();
  expect(restarted.send).not.toHaveBeenCalled();
  expect(window.asteriumConversations?.readToolOutput).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: '查看工具输出' })).not.toBeInTheDocument();
  expect(screen.queryByText(/合成工具输出开始|合成工具输出结尾/)).not.toBeInTheDocument();
});

it('leaves a draft in place if the pre-send disk write fails', async () => {
  seed();
  const fixture = connect(path.join(autoTestOutput(), 'disk-full'), async () => { throw new Error('ENOSPC'); });
  const view = await mount(fixture);
  const input = await sendPrompt('保留合成草稿');
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('消息保存失败');
  expect(alert.querySelector('button')).toBeNull();
  expect(input).toHaveValue('保留合成草稿');
  expect(view.container.querySelector('.message-list')).not.toHaveTextContent('保留合成草稿');
  expect(fixture.send).not.toHaveBeenCalled();
});

it('keeps a newer draft when the preceding send needs to be retried', async () => {
  seed();
  const rejectWrite = deferred();
  const fixture = connect(path.join(autoTestOutput(), 'retry-with-newer-draft'), vi.fn()
    .mockImplementationOnce(async () => {
      await rejectWrite.promise;
      throw new Error('ENOSPC');
    })
    .mockResolvedValue(undefined));
  await mount(fixture);
  const input = await sendPrompt('需要重试的消息');
  fireEvent.change(input, { target: { value: '发送期间写的草稿' } });
  await act(async () => { rejectWrite.resolve(); });
  expect(input).toHaveValue('需要重试的消息');
  expect(fixture.send).not.toHaveBeenCalled();

  await sendPrompt('需要重试的消息');
  await act(async () => { await fixture.sent; });
  expect(input).toHaveValue('发送期间写的草稿');
  expect(screen.getAllByText('需要重试的消息')).toHaveLength(1);
  fireEvent.change(input, { target: { value: '' } });
});

it('keeps the latest model context when the reader is viewing a search hit in an older page', async () => {
  seed();
  const source = JSON.parse(localStorage.getItem(STATE_KEY)!);
  const count = SINGLE_CHAT_PAGE_SIZE + 3;
  const latest = `历史回复 ${count - 1}`;
  source.conversations[0].messages = Array.from({ length: count }, (_, index) => ({
    id: 'fixture-old-' + index, authorId: partnerId, createdAt: '00:00',
    content: index === 2 ? '远古索引唯一消息' : '历史回复 ' + index,
  }));
  localStorage.setItem(STATE_KEY, JSON.stringify(source));
  const fixture = connect(path.join(autoTestOutput(), 'search-context'));
  const { container } = await mount(fixture);
  await screen.findByTestId('recent-history-ready');
  const messages = within(container.querySelector<HTMLElement>('.message-list')!);
  expect(await messages.findByText(latest)).toBeInTheDocument();
  expect(messages.queryByText('远古索引唯一消息')).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('搜索当前对话'));
  fireEvent.change(screen.getByLabelText('搜索当前对话正文'), { target: { value: '远古索引' } });
  // Wait for the indexed page without formatting the entire old page on each missing-text poll.
  await waitFor(() => expect(container.querySelector('#chat-message-fixture-old-2')).toBeInTheDocument(), { container, timeout: 5000 });
  expect(messages.getByText('远古索引唯一消息')).toBeInTheDocument();
  expect(messages.queryByText(latest)).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('关闭当前对话搜索'));
  await sendPrompt('继续最后的任务');
  await act(async () => { await fixture.sent; });
  expect(fixture.send).toHaveBeenCalledOnce();
  const history = fixture.send.mock.calls[0][1].apiContext?.history;
  expect(history?.at(-1)?.content).toBe(latest);
  expect(history?.some(message => message.content.includes('远古索引'))).toBe(false);
});

it('reveals a native-only search result without replacing the latest local conversation', async () => {
  const state = createTestState();
  const partner = state.partners[0];
  if (partner.sourceMode !== 'local_cli') throw new Error('expected a local partner');
  state.partners[0] = {
    ...partner, isPrototype: false, connectionKind: 'local_codex', adapterType: 'codex_cli', codexRuntimeId: 'fixture-runtime',
  };
  const id = state.activeConversationId;
  const chat = state.conversations.find(item => item.id === id)!;
  chat.sessionId = 'fixture-original-thread';
  chat.messages = [{ id: 'fixture-latest', authorId: partner.id, createdAt: '00:00', content: '星丛本地当前记录' }];
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
  const fixture = connect(path.join(autoTestOutput(), 'native-search'));
  const read = vi.fn(async (request: CodexHistoryRequest) => ({
    turns: request.aroundTurnId ? [{
      id: request.aroundTurnId, state: 'completed' as const,
      items: [{ id: 'answer', kind: 'assistant' as const, text: request.aroundTurnId === 'older-turn' ? '原线程的下一条旧记录' : '仅在原线程的旧记录' }],
    }] : [],
  }));
  const search = vi.fn<(request: CodexHistorySearchRequest) => Promise<import('../../src/shared/codexHistory').CodexHistorySearchPage>>(async request => request.after ? {
    hits: [{ turnId: 'older-turn', messageId: 'codex-history:older-turn:assistant', pageCursor: 'next-fixture-cursor' }],
  } : {
    hits: [{ turnId: 'original-turn', messageId: 'codex-history:original-turn:assistant', pageCursor: 'older-fixture-cursor' }],
    next: { pageCursor: 'next-fixture-cursor', index: 0 },
  });
  Object.assign(window.asteriumAgents!, { readCodexHistory: read, searchCodexHistory: search });
  await mount(fixture);
  expect(await screen.findByText('星丛本地当前记录')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '搜索当前对话' }));
  const input = screen.getByRole('searchbox', { name: '搜索当前对话正文' });
  fireEvent.change(input, { target: { value: '旧记录' } });
  expect(await screen.findByText('仅在原线程的旧记录', {}, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.queryByText('星丛本地当前记录')).not.toBeInTheDocument();
  expect(search).toHaveBeenCalledWith(expect.objectContaining({ conversationId: id, threadId: chat.sessionId, query: '旧记录' }));
  expect(read).toHaveBeenCalledWith(expect.objectContaining({ threadId: chat.sessionId, cursor: 'older-fixture-cursor', aroundTurnId: 'original-turn' }));

  expect(screen.queryByRole('button', { name: '切换到星丛记录' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '更多匹配' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '下一条匹配' }));
  expect(await screen.findByText('原线程的下一条旧记录', {}, { timeout: 5000 })).toBeInTheDocument();
  expect(search).toHaveBeenCalledWith(expect.objectContaining({ after: { pageCursor: 'next-fixture-cursor', index: 0 } }));
  fireEvent.click(screen.getByRole('button', { name: '回到底部' }));
  expect(await screen.findByText('星丛本地当前记录')).toBeInTheDocument();

  fireEvent.change(input, { target: { value: '仅在原线程' } });
  expect(await screen.findByText('仅在原线程的旧记录', {}, { timeout: 5000 })).toBeInTheDocument();
  search.mockRejectedValueOnce(new Error('CODEX_HISTORY_UNAVAILABLE'));
  fireEvent.change(input, { target: { value: '本地当前记录' } });
  expect(await screen.findByText('星丛本地当前记录', {}, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.queryByText('仅在原线程的旧记录')).not.toBeInTheDocument();
});

it('reopens a refused Codex send and retries the same saved message on the original thread', async () => {
  const state = createTestState();
  const partner = state.partners[0];
  if (partner.sourceMode !== 'local_cli') throw new Error('expected a local partner');
  state.partners[0] = { ...partner, isPrototype: false, connectionKind: 'local_codex', adapterType: 'codex_cli', codexRuntimeId: 'fixture-runtime' };
  const id = state.activeConversationId;
  const chat = state.conversations.find(item => item.id === id)!;
  chat.sessionId = 'fixture-original-thread';
  chat.messages = [];
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
  const fixture = connect(path.join(autoTestOutput(), 'codex-occupied'));
  const { history, migrate } = fixture;
  const send = vi.fn<NonNullable<NonNullable<typeof window.asteriumAgents>['sendLocalCliMessage']>>(async (_adapter, _partner, _grant, _grants, command) => {
    const messages = (await history.readConversation(id))!.conversation.messages;
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: command.messageId, clientMessageId: command.clientMessageId, status: 'sending' });
    if (send.mock.calls.length === 1) throw new Error('Error invoking remote method: Error: ' + CODEX_THREAD_IN_USE);
    return { runId: 'fixture-retry-run', sessionId: 'fixture-original-thread' };
  });
  window.asteriumAgents!.sendLocalCliMessage = send;
  const view = await mount(fixture);
  await sendPrompt('保留这条发送记录', /发送消息/);
  const initialRetry = await screen.findByRole('button', { name: '重试' });
  await waitFor(() => expect(initialRetry).toBeEnabled());
  expect((await history.readConversation(id))?.conversation.messages[0]).toMatchObject({
    status: 'failed', error: { code: CODEX_THREAD_IN_USE },
  });
  view.unmount();
  await mount(fixture);
  const restoredRetry = await screen.findByRole('button', { name: '重试' });
  await waitFor(() => {
    expect(restoredRetry).toBeEnabled();
    fireEvent.click(restoredRetry);
  });
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  const [first, second] = send.mock.calls.map(call => call[4]);
  expect(second).toMatchObject({
    sessionId: first.sessionId, messageId: first.messageId, sourceMessage: first.sourceMessage, content: first.content,
  });
  expect(second.clientMessageId).not.toBe(first.clientMessageId);
  await waitFor(() => expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument());
  expect(screen.getAllByText('保留这条发送记录')).toHaveLength(1);
  expect(migrate).toHaveBeenCalledOnce();
});
