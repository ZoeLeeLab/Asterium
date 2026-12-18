import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { PrototypeProvider } from '../../src/renderer/app/PrototypeProvider';
import { createTestState } from '../fixtures/applicationState';
import type { SendMessageCommand } from '../../src/shared/agentProtocol';

function installWorkspaceMismatch() {
  const state = createTestState();
  const partner = state.partners.find((item) => item.id === 'fixture-local-a');
  const conversation = state.conversations.find((item) => item.id === 'conversation-a-1');
  if (!partner || partner.sourceMode !== 'local_cli' || !conversation) throw new Error('demo fixture is incomplete');

  Object.assign(partner, {
    isPrototype: false,
    location: 'local',
    connectionKind: 'local_codex',
    connectionLabel: '本机 Codex',
    codexRuntimeId: 'runtime-global',
    codexRuntime: {
      executableLabel: 'codex.exe',
      environment: 'desktop_app',
      environmentLabel: 'Codex 桌面应用',
      codexHome: 'C:\\Users\\fixture-user\\.codex',
      loggedIn: true,
      version: '0.159.2',
      authMethod: 'using ChatGPT',
    },
    partnerRootKind: 'imported',
    partnerRoot: 'D:\\current-cwd',
    partnerRootGrantId: 'grant-current',
    workspaceGrantIds: [],
  });
  Object.assign(conversation, {
    partnerRootKind: 'imported',
    partnerRoot: 'K:\\old-cwd',
    partnerRootGrantId: 'grant-old',
    workspaceGrantIds: [],
    sessionId: 'thread-old',
    nativeToolProtocolVersion: 1,
  });
  localStorage.setItem('asterium.prototype.v7', JSON.stringify(state));
}

function installAgentBridge() {
  const sendLocalCliMessage = vi.fn(async (
    _adapterType: import('../../src/shared/agentProtocol').LocalCliAdapterType,
    _partnerId: string,
    _partnerRootGrantId: string | undefined,
    _grantIds: string[],
    command: SendMessageCommand,
    _codexRuntimeId?: string,
    _codexRuntimeEnvironment?: 'global_cli' | 'desktop_app' | 'vscode_extension' | 'path',
  ) => {
    void _codexRuntimeId;
    void _codexRuntimeEnvironment;
    return { runId: 'run-next', sessionId: command.sessionId ?? 'thread-current' };
  });
  const syncPartnerWorkspace = vi.fn(async (partnerId: string, cwdGrantId: string | undefined, workspaceGrantIds: string[]) => ({
    partnerId,
    ...(cwdGrantId ? { cwd: { grantId: cwdGrantId, displayPath: 'K:\\old-root' } } : {}),
    workspaces: workspaceGrantIds.map((grantId) => ({ grantId, displayPath: grantId })),
    version: 1,
    unavailableGrantIds: [],
  }));
  window.asteriumAgents = {
    detectClaude: vi.fn(async () => ({ installed: false, loggedIn: false })),
    detectCodex: vi.fn(async () => ({ installed: true, loggedIn: true, runtimes: [] })),
    selectWorkspace: vi.fn(async () => null),
    syncPartnerWorkspace,
    sendClaudeMessage: vi.fn(),
    sendLocalCliMessage,
    cancelRun: vi.fn(async () => undefined),
    resumeSession: vi.fn(async () => undefined),
    resolveAuthorization: vi.fn(async () => undefined),
    onEvent: vi.fn(() => () => undefined),
  };
  return { sendLocalCliMessage, syncPartnerWorkspace };
}

function renderChat() {
  render(<MemoryRouter initialEntries={['/chat']}><PrototypeProvider><App /></PrototypeProvider></MemoryRouter>);
}

describe('conversation workspace switching', () => {
  afterEach(() => { window.asteriumAgents = undefined; window.asteriumAttachments = undefined; });

  it('continues an existing conversation in its saved directory and original thread without changing the partner', async () => {
    installWorkspaceMismatch();
    const { sendLocalCliMessage, syncPartnerWorkspace } = installAgentBridge();
    renderChat();
    const input = await screen.findByPlaceholderText(/给 .*发送消息/);
    fireEvent.change(input, { target: { value: '继续项目 A' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(sendLocalCliMessage).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog', { name: '这条对话绑定了另一个工作区' })).not.toBeInTheDocument();
    expect(syncPartnerWorkspace).not.toHaveBeenCalled();
    expect(sendLocalCliMessage.mock.calls[0][2]).toBe('grant-old');
    expect(sendLocalCliMessage.mock.calls[0][4]).toEqual(expect.objectContaining({ sessionId: 'thread-old' }));
  });

  it('changes only this conversation and resumes the same native thread', async () => {
    installWorkspaceMismatch();
    const { sendLocalCliMessage, syncPartnerWorkspace } = installAgentBridge();
    window.asteriumAgents!.selectWorkspace = vi.fn(async () => ({ grantId: 'grant-selected', displayPath: 'K:\\selected' }));
    const change = vi.fn(async () => ({ id: 'conversation-a-1', partnerId: 'fixture-local-a', title: '合成对话', updatedAt: '',
      sessionId: 'thread-old', workspaceBinding: { version: 1, cwdGrantId: 'grant-selected', directory: 'K:\\selected' } }));
    window.asteriumAgents!.changeConversationWorkspace = change;
    renderChat();
    fireEvent.click(await screen.findByRole('button', { name: '更换' }));
    fireEvent.click(screen.getByRole('button', { name: '选择其他文件夹…' }));
    await waitFor(() => expect(change).toHaveBeenCalledWith({ partnerId: 'fixture-local-a', conversationId: 'conversation-a-1', cwdGrantId: 'grant-selected', expectedVersion: 0 }));
    const input = screen.getByPlaceholderText(/给 .*发送消息/);
    fireEvent.change(input, { target: { value: '在新目录继续' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(sendLocalCliMessage).toHaveBeenCalledTimes(1));
    expect(sendLocalCliMessage.mock.calls[0][2]).toBe('grant-selected');
    expect(sendLocalCliMessage.mock.calls[0][4].sessionId).toBe('thread-old');
    expect(syncPartnerWorkspace).not.toHaveBeenCalled();
    expect(screen.getByText('伙伴配置来源')).toBeInTheDocument();
    expect(screen.getByText('仅可在伙伴设置中修改')).toBeInTheDocument();
  });
});