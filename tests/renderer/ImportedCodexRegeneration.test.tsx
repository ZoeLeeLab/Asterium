import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { PrototypeProvider } from '../../src/renderer/app/PrototypeProvider';
import { createTestState } from '../fixtures/applicationState';
import { STATE_KEY } from '../../src/renderer/app/persistence';
import { AGENT_PROTOCOL_VERSION, type RendererAgentEvent, type SendMessageCommand } from '../../src/shared/agentProtocol';

afterEach(() => { window.asteriumAgents = undefined; });

async function setup() {
  const state = createTestState(), partner = state.partners.find(item => item.id === 'fixture-local-a')!;
  Object.assign(partner, { sourceMode: 'local_cli', adapterType: 'codex_cli', connectionKind: 'local_codex', location: 'local', isPrototype: false,
    partnerRoot: 'K:\\fixture-default', partnerRootGrantId: 'fixture-default', codexRuntimeId: 'fixture-runtime', sessionMode: 'new' });
  state.partners = [partner]; state.projects = []; state.groupChats = []; state.activePartnerId = partner.id;
  state.conversations = [{ id: 'fixture-imported', partnerId: partner.id, title: '合成导入对话', updatedAt: '', sessionId: 'fixture-source', importedCodexThread: true,
    workspaceBinding: { version: 1, cwdGrantId: 'fixture-chat-cwd', directory: 'K:\\fixture-chat' }, messages: [] }];
  state.activeConversationId = 'fixture-imported'; localStorage.setItem(STATE_KEY, JSON.stringify(state));
  let listener: ((event: RendererAgentEvent) => void) | undefined;
  const send = vi.fn(async (_adapter: string, _partnerId: string, _grant: string | undefined, _extras: string[], command: SendMessageCommand) => ({ sessionId: 'fixture-fork', runId: 'fixture-new-run', command }));
  window.asteriumAgents = {
    detectClaude: vi.fn(), selectWorkspace: vi.fn(), sendClaudeMessage: vi.fn(), cancelRun: vi.fn(), resumeSession: vi.fn(),
    onEvent: next => { listener = next; return () => { listener = undefined; }; }, sendLocalCliMessage: send,
    codexImportedWorkspaceStatus: async () => ({ directory: 'K:\\fixture-chat', available: true }),
    readCodexHistory: async request => ({ turns: request.threadId === 'fixture-source' ? [
      { id: 'fixture-target', state: 'completed', items: [{ id: 'fixture-native-user', kind: 'user', text: '原生导入问题' }, { id: 'fixture-native-assistant', kind: 'assistant', text: '原生导入回复' }] },
      { id: 'fixture-previous', state: 'completed', items: [{ id: 'fixture-previous-user', kind: 'user', text: '前一轮问题' }, { id: 'fixture-previous-assistant', kind: 'assistant', text: '前一轮回复' }] },
    ] : [] }),
  };
  render(<MemoryRouter initialEntries={['/chat']}><PrototypeProvider><App /></PrototypeProvider></MemoryRouter>);
  await screen.findByText('原生导入回复');
  let sequence = 0;
  const emit = (type: RendererAgentEvent['type'], extra = {}) => {
    const command = send.mock.calls[0][4];
    listener?.({ protocolVersion: AGENT_PROTOCOL_VERSION, partnerId: partner.id, conversationId: 'fixture-imported', connectionSource: 'local_cli',
      clientMessageId: command.clientMessageId, sessionId: 'fixture-fork', runId: 'fixture-new-run', occurredAt: new Date(0).toISOString(), eventId: crypto.randomUUID(), sequence: ++sequence, type, ...extra } as RendererAgentEvent);
  };
  return { send, emit };
}

it('regenerates native-only imported history through the existing button without a visible-context handoff', async () => {
  const f = await setup(); fireEvent.click(screen.getByRole('button', { name: '重新生成' }));
  await waitFor(() => expect(f.send).toHaveBeenCalledTimes(1));
  expect(f.send.mock.calls[0][2]).toBe('fixture-chat-cwd');
  expect(f.send.mock.calls[0][4]).toMatchObject({ sessionId: 'fixture-source', codexRegenerate: { turnId: 'fixture-target' }, content: { text: '原生导入问题' } });
  expect(f.send.mock.calls[0][4].forkFromTurnId).toBeUndefined();
  act(() => f.emit('session.bound', { isNew: true }));
  act(() => f.emit('message.accepted'));
  act(() => f.emit('text.delta', { text: '新的原生回复' }));
  act(() => f.emit('run.completed', { finishReason: 'end_turn' }));
  expect(await screen.findByText('新的原生回复')).toBeInTheDocument();
  expect(screen.queryByText('原生导入回复')).not.toBeInTheDocument();
});

it('sends edited content as native replacement intent and restores the original reply on failure', async () => {
  const f = await setup(); fireEvent.click(screen.getByRole('button', { name: '编辑并重新生成' }));
  const editor = screen.getByDisplayValue('原生导入问题');
  fireEvent.change(editor, { target: { value: '修改后的问题' } });
  fireEvent.click(within(editor.parentElement!).getByRole('button', { name: '重新生成' }));
  await waitFor(() => expect(f.send).toHaveBeenCalledTimes(1));
  expect(f.send.mock.calls[0][4].codexRegenerate).toEqual({ turnId: 'fixture-target', replacementText: '修改后的问题' });
  expect(screen.queryByText('原生导入问题')).not.toBeInTheDocument();
  expect(screen.queryByText('原生导入回复')).not.toBeInTheDocument();
  expect(screen.getAllByText('修改后的问题')).toHaveLength(1);
  act(() => f.emit('session.bound', { isNew: true }));
  act(() => f.emit('run.failed', { error: { code: 'FIXTURE', message: 'synthetic', stage: 'adapter', retryable: true } }));
  expect(await screen.findByText('原生导入回复')).toBeInTheDocument();
  expect(f.send).toHaveBeenCalledTimes(1);
});
