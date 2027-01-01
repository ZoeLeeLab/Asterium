import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TurnTimeline } from '../../src/renderer/components/chat/TurnTimeline';
import type { Message } from '../../src/renderer/types/domain';
import { prototypeReducer } from '../../src/renderer/app/PrototypeProvider';
import { createTestState } from '../fixtures/applicationState';
import type { PartnerEvent } from '../../src/shared/agentProtocol';

const baseMessage: Message = {
  id: 'assistant-1',
  authorId: 'partner-1',
  content: '',
  createdAt: '10:00',
  runId: 'run-1',
};

describe('user-facing runtime presentation', () => {
  it.each([
    ['ANTIGRAVITY_LOGIN_REQUIRED', '需要登录官方 Antigravity'],
    ['ANTIGRAVITY_VERIFICATION_REQUIRED', '需要验证 Google 账号'],
    ['ANTIGRAVITY_QUOTA_UNAVAILABLE', '官方额度暂不可用'],
    ['ANTIGRAVITY_PERMISSION_DENIED', '操作未获授权'],
    ['ANTIGRAVITY_ACP_EMPTY', '本轮没有返回文字'],
  ])('shows the actual Antigravity failure category: %s', (code, label) => {
    render(<TurnTimeline message={{ ...baseMessage, error: { code, message: 'Synthetic native failure', stage: 'adapter', retryable: true },
      timeline: [{ id: 'failure', sequence: 1, kind: 'error', state: 'failure', summary: 'Synthetic native failure' }] }}
      partnerName="测试伙伴" onResolveAuthorization={vi.fn()} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.queryByText('测试伙伴连接中断')).not.toBeInTheDocument();
  });
  it('renders only native ACP choices and returns their exact identity', () => {
    const resolve = vi.fn();
    render(<TurnTimeline message={{ ...baseMessage, timeline: [{ id: 'acp', sequence: 1, kind: 'authorization', authorizationId: 'acp-auth', action: 'run_command', risk: 'high', state: 'running', summary: 'Native directory check' }] }}
      pendingAuthorization={{ authorizationId: 'acp-auth', action: 'run_command', risk: 'high', summary: 'Native directory check', targets: [], nativeOptions: [
        { optionId: 'original-once', name: 'Official allow once', kind: 'allow_once' },
        { optionId: 'original-reject', name: 'Official deny', kind: 'reject_once' },
      ] }} partnerName="测试伙伴" onResolveAuthorization={resolve} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '允许一次' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Official allow once' }));
    expect(resolve).toHaveBeenCalledWith('allow_once', false, 'original-once');
  });
  it.each([false, true])('routes a local file link to its own context menu (timeline: %s)', (timeline) => {
    const context = vi.fn();
    const quote = vi.fn();
    const selection = vi.spyOn(window, 'getSelection').mockReturnValue(null);
    const text = '交付了 [合成文档](C:/fixture/report.md)。';
    render(<TurnTimeline message={{ ...baseMessage, content: text, ...(timeline ? { timeline: [{ id: 'text', kind: 'text', sequence: 1, text }] } : {}) }}
      partnerName="测试伙伴" onResolveAuthorization={vi.fn()} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()}
      onLocalArtifactLink={vi.fn()} onLocalArtifactContextMenu={context} onQuoteSelection={quote} />);
    fireEvent.contextMenu(screen.getByRole('link', { name: '合成文档' }), { clientX: 25, clientY: 40 });
    expect(context).toHaveBeenCalledWith('C:/fixture/report.md', expect.objectContaining({ clientX: 25, clientY: 40, defaultPrevented: true }));
    expect(quote).not.toHaveBeenCalled();
    selection.mockRestore();
  });

  it('clearly distinguishes one-command Native approval from ordinary permission or persistent trust', () => {
    const resolve = vi.fn();
    render(<TurnTimeline message={{ ...baseMessage, timeline: [{ id: 'native', sequence: 1, kind: 'authorization', authorizationId: 'native-auth', toolCallId: 'call', action: 'run_command', purpose: 'command_native', risk: 'high', state: 'running', summary: '仅本次 Native', detail: 'Write-Output OK\ncwd: C:\\fixture' }] }}
      pendingAuthorization={{ authorizationId: 'native-auth', toolCallId: 'call', action: 'run_command', purpose: 'command_native', risk: 'high', summary: '仅本次 Native', targets: ['Write-Output OK', 'cwd: C:\\fixture'] }}
      partnerName="测试伙伴" onResolveAuthorization={resolve} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />);
    expect(screen.getByText(/本次进程不受沙箱工作区和联网开关限制/)).toBeInTheDocument();
    expect(screen.getByText(/Write-Output OK/).textContent).toBe('Write-Output OK\ncwd: C:\\fixture');
    expect(screen.queryByRole('button', { name: /持续信任/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '仅本次无沙箱运行' }));
    expect(resolve).toHaveBeenCalledWith('allow_once');
  });
  it('uses native wrapped arguments and late Claude input to distinguish task and automation actions', async () => {
    render(<TurnTimeline message={{ ...baseMessage, timeline: [
      { id: 'codex', sequence: 1, kind: 'tool', toolCallId: 'codex', toolName: 'asterium_task', summary: 'native item', state: 'success', detail: '{"type":"dynamicToolCall","arguments":"{\\"action\\":\\"submit_review\\"}"}' },
      { id: 'claude-start', sequence: 2, kind: 'tool', toolCallId: 'claude', toolName: 'mcp__asterium__asterium_automation', summary: 'start', state: 'running', detail: '{}' },
      { id: 'claude-progress', sequence: 3, kind: 'tool', toolCallId: 'claude', toolName: 'mcp__asterium__asterium_automation', summary: 'input', state: 'running', detail: '{"action":"pause"}' },
      { id: 'claude-end', sequence: 4, kind: 'tool', toolCallId: 'claude', toolName: 'mcp__asterium__asterium_automation', summary: 'output', state: 'success', detail: '{"saved":true}' },
    ] }} partnerName="本地伙伴" onResolveAuthorization={vi.fn()} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />);
    fireEvent.click(screen.getByText('项目任务 1 次 · 自动化任务 1 次').closest('summary')!);
    expect(await screen.findByText('本地伙伴提交了复核结果')).toBeInTheDocument();
    expect(screen.getByText('本地伙伴暂停了任务')).toBeInTheDocument();
  });
  it('retains a dynamic MCP action across progress, completion and reload without exposing its encoded execution name', () => {
    let state = createTestState();
    const conversation = { ...state.conversations[0], partnerId: 'fixture-api' };
    state.conversations = state.conversations.map(item => item.id === conversation.id ? { ...conversation, sessionId: 's', activeRun: { runId: 'classification', clientMessageId: 'classification' } } : item);
    const base = { protocolVersion: 2 as const, partnerId: conversation.partnerId, conversationId: conversation.id, connectionSource: 'api_partner' as const, clientMessageId: 'classification', sessionId: 's', runId: 'classification', occurredAt: new Date().toISOString() };
    const events: PartnerEvent[] = [
      { ...base, eventId: 'start', sequence: 1, type: 'tool.started', toolCallId: 'dynamic', toolName: 'mcp_aabb_ccdd', presentationName: 'mcp__fixture__project_notebook', summary: 'raw summary', mutatesExternalState: true, detail: '{"action":"append","content":"private notebook body"}' },
      { ...base, eventId: 'progress', sequence: 2, type: 'tool.progress', toolCallId: 'dynamic', summary: 'progress' },
      { ...base, eventId: 'end', sequence: 3, type: 'tool.completed', toolCallId: 'dynamic', outcome: 'success', summary: 'completed', detail: '{"action":"read","content":"different result"}' },
    ];
    for (const event of events) state = prototypeReducer(state, { type: 'agentEvent', event });
    const message = JSON.parse(JSON.stringify(state.conversations.find(item => item.id === conversation.id)!.messages.find(item => item.runId === 'classification'))) as Message;
    expect(message.timeline?.filter(item => item.kind === 'tool').every(item => item.presentationName === 'mcp__fixture__project_notebook')).toBe(true);
    render(<TurnTimeline message={message} partnerName="本地伙伴" onResolveAuthorization={vi.fn()} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />);
    expect(screen.getByText('本地伙伴把项目笔记整理好了')).toBeInTheDocument();
    expect(screen.queryByText(/private notebook body|different result|raw summary|mcp_aabb_ccdd|找外援|找的外援/)).not.toBeInTheDocument();
  });

  it('unifies hidden tools across direct, native MCP and dynamic API calls while preserving approval cards', () => {
    const hiddenNames = ['hold_memory', 'search_memory', 'comment_memory', 'update_memory', 'read_memory_source', 'submit_workflow_draft', 'asterium_mcp_list', 'skill_read'];
    const timeline: NonNullable<Message['timeline']> = hiddenNames.flatMap((name, index) => [
      { id: `direct-${index}`, sequence: index * 3 + 1, kind: 'tool' as const, toolCallId: `direct-${index}`, toolName: name, summary: 'hidden raw tool', state: 'success' as const },
      { id: `native-${index}`, sequence: index * 3 + 2, kind: 'tool' as const, toolCallId: `native-${index}`, toolName: `mcp__asterium__${name}`, summary: 'hidden raw tool', state: 'failure' as const },
      { id: `dynamic-${index}`, sequence: index * 3 + 3, kind: 'tool' as const, toolCallId: `dynamic-${index}`, toolName: 'mcp_encoded_method', presentationName: `mcp__fixture__${name}`, summary: 'hidden raw tool', state: 'running' as const },
    ]);
    timeline.push({ id: 'report', sequence: 30, kind: 'tool', toolCallId: 'report', toolName: 'asterium_automation', summary: 'internal report', state: 'success', detail: '{"action":"report","changed":false}' });
    const pending = { authorizationId: 'approval', toolCallId: 'dynamic-0', action: 'external_side_effect' as const, risk: 'high' as const, summary: '仍需用户确认的外部操作', targets: [] };
    timeline.push({ id: 'approval', sequence: 31, kind: 'authorization', ...pending, state: 'running' });
    const resolve = vi.fn();
    render(<TurnTimeline message={{ ...baseMessage, timeline }} partnerName="本地伙伴" pendingAuthorization={pending} onResolveAuthorization={resolve} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />);
    expect(screen.queryByText(/hidden raw tool|internal report|正在使用工具|工具使用完成|工具使用失败|正在处理/)).not.toBeInTheDocument();
    expect(screen.getByText('需要你的确认')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '允许一次' }));
    expect(resolve).toHaveBeenCalledWith('allow_once');
  });
  it('requires an explicit persistent choice on an offered MCP approval, keeping allow_once distinct', () => {
    const resolve = vi.fn();
    const pending = { authorizationId: 'mcp-auth', action: 'external_side_effect' as const, risk: 'high' as const, summary: '调用测试 MCP', targets: ['Fixture'], extensionTrust: { extensionId: 'extension-1', name: 'Fixture', generation: 3 } };
    const props = { message: { ...baseMessage, timeline: [{ id: 'mcp', sequence: 1, kind: 'authorization' as const, ...pending, state: 'running' as const }] }, partnerName: 'API 伙伴', pendingAuthorization: pending, onResolveAuthorization: resolve, onResolveUserInput: vi.fn(), onOpenArtifact: vi.fn() };
    const { rerender } = render(<TurnTimeline {...props} />);
    expect(screen.getByText(/只读和 Plan 仍禁止执行/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '允许一次' }));
    expect(resolve).toHaveBeenLastCalledWith('allow_once');
    fireEvent.click(screen.getByRole('button', { name: '允许并持续信任此 MCP' }));
    expect(resolve).toHaveBeenLastCalledWith('allow_once', true);
    fireEvent.click(screen.getByRole('button', { name: '拒绝' }));
    expect(resolve).toHaveBeenLastCalledWith('deny');
    rerender(<TurnTimeline {...props} pendingAuthorization={{ ...pending, extensionTrust: undefined }} />);
    expect(screen.queryByRole('button', { name: '允许并持续信任此 MCP' })).not.toBeInTheDocument();
  });

  it('labels persistent Skill approval with its script-only scope', () => {
    const resolve = vi.fn();
    const pending = { authorizationId: 'skill-auth', action: 'run_command' as const, risk: 'high' as const, summary: '执行 Skill 脚本', targets: ['scripts/main.mjs'], extensionTrust: { kind: 'skill' as const, extensionId: 'skill-1', name: 'Fixture', generation: 3 } };
    render(<TurnTimeline message={{ ...baseMessage, timeline: [{ id: 'skill', sequence: 1, kind: 'authorization', ...pending, state: 'running' }] }} partnerName="API" pendingAuthorization={pending} onResolveAuthorization={resolve} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />);
    expect(screen.getByText(/仅此技能包的脚本/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '允许并持续信任此 MCP' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '允许一次' })); expect(resolve).toHaveBeenLastCalledWith('allow_once');
    fireEvent.click(screen.getByRole('button', { name: '允许并持续信任此 Skill' })); expect(resolve).toHaveBeenLastCalledWith('allow_once', true);
  });

  it('offers selected assistant body text to the quote menu only inside one text segment', () => {
    const onQuoteSelection = vi.fn();
    render(<TurnTimeline
      message={{ ...baseMessage, runState: 'completed', timeline: [
        { id: 'text', sequence: 1, kind: 'text', text: '可以引用的正文片段' },
        { id: 'reasoning', sequence: 2, kind: 'reasoning', summary: '想好了', state: 'success', detail: '不可引用的思考' },
      ] }}
      partnerName="测试助手"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
      onQuoteSelection={onQuoteSelection}
    />);

    const text = screen.getByText('可以引用的正文片段');
    const textNode = text.firstChild!;
    const getSelection = vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false, anchorNode: textNode, focusNode: textNode, toString: () => '引用的正文' } as unknown as Selection);
    fireEvent.contextMenu(text);
    expect(onQuoteSelection).toHaveBeenCalledWith('引用的正文', 0, 0);

    const reasoningNode = screen.getByText('想好了').firstChild!;
    getSelection.mockReturnValue({ isCollapsed: false, anchorNode: textNode, focusNode: reasoningNode, toString: () => '跨区选中' } as unknown as Selection);
    fireEvent.contextMenu(text);
    expect(onQuoteSelection).toHaveBeenCalledTimes(1);
    getSelection.mockRestore();
  });

  it('keeps readable reasoning text visible while hiding machine details elsewhere', async () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'reasoning', sequence: 1, kind: 'reasoning', summary: '正在思考', state: 'success', detail: '先检查项目结构，再整理 **交付文件**。' },
        ],
      }}
      partnerName="本地伙伴"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    const reasoningSummary = screen.getByText('想好了').closest('summary');
    const reasoningDetails = reasoningSummary?.closest('details');
    expect(reasoningDetails).not.toHaveAttribute('open');
    expect(reasoningSummary?.querySelector('.timeline-outcome')).toBeNull();
    expect(screen.queryByText(/先检查项目结构/)).not.toBeInTheDocument();
    fireEvent.click(reasoningSummary!);
    expect(reasoningDetails).toHaveAttribute('open');
    expect(await screen.findByText(/先检查项目结构/)).toBeInTheDocument();
    expect(screen.getByText('交付文件')).toBeInTheDocument();
  });

  it('keeps an in-progress reasoning summary collapsed until the user opens it', async () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'reasoning-running', sequence: 1, kind: 'reasoning', summary: '正在思考', state: 'running', detail: '正在检查项目结构。' },
        ],
      }}
      partnerName="本地伙伴"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    const reasoningSummary = screen.getByText('本地伙伴正在思考…').closest('summary');
    const reasoningDetails = reasoningSummary?.closest('details');
    expect(reasoningDetails).not.toHaveAttribute('open');
    expect(screen.queryByText('正在检查项目结构。')).not.toBeInTheDocument();
    fireEvent.click(reasoningSummary!);
    expect(reasoningDetails).toHaveAttribute('open');
    expect(await screen.findByText('正在检查项目结构。')).toBeInTheDocument();
  });

  it('does not start parsing hidden long reasoning, and terminates its worker when folded', async () => {
    class WorkerFixture {
      static instances: WorkerFixture[] = [];
      postMessage = vi.fn(); terminate = vi.fn();
      constructor() { WorkerFixture.instances.push(this); }
    }
    vi.stubGlobal('Worker', WorkerFixture);
    const detail = '合成思考。'.repeat(4000);
    const props = { message: { ...baseMessage, timeline: [{ id: 'r', sequence: 1, kind: 'reasoning' as const, summary: '正在思考', state: 'running' as const, detail }] },
      partnerName: '合成伙伴', onResolveAuthorization: vi.fn(), onResolveUserInput: vi.fn(), onOpenArtifact: vi.fn() };
    try {
      const view = render(<TurnTimeline {...props} />);
      view.rerender(<TurnTimeline {...props} message={{ ...props.message, timeline: [{ ...props.message.timeline[0], detail: detail + '最新内容' }] }} />);
      expect(WorkerFixture.instances).toHaveLength(0);
      expect(document.querySelector('.timeline-reasoning__body')).toBeNull();
      const summary = screen.getByText('合成伙伴正在思考…').closest('summary')!;
      fireEvent.click(summary);
      await waitFor(() => expect(WorkerFixture.instances).toHaveLength(1));
      expect(WorkerFixture.instances[0].postMessage).toHaveBeenCalledWith(detail + '最新内容');
      fireEvent.click(summary);
      await waitFor(() => expect(document.querySelector('.timeline-reasoning__body')).toBeNull());
      expect(WorkerFixture.instances[0].terminate).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it('collects interleaved summaries once without splitting commands or swallowing a failure or approval', async () => {
    const resolve = vi.fn();
    const command = (n: number, state: 'success' | 'failure' | 'running' = 'success') => ({
      kind: 'tool' as const, id: 'cmd-' + n, toolCallId: 'cmd-' + n, sequence: n, summary: '执行', toolName: 'commandExecution', state,
    });
    const summary = (n: number, detail: string) => ({
      kind: 'reasoning' as const, id: 'r-' + n, sequence: n, summary: '摘要', state: 'success' as const, detail,
    });
    const pending = { action: 'run_command' as const, authorizationId: 'auth', toolCallId: 'cmd-10', summary: '确认合成操作', risk: 'medium' as const, targets: [] };
    const timeline: NonNullable<Message['timeline']> = [
      summary(1, '**检查'), summary(2, '目录**'), command(3), summary(4, '检查文件'), command(5),
      command(6, 'failure'), command(7), summary(8, '检查结果'), command(9),
      command(10, 'running'), { kind: 'authorization', id: 'auth', sequence: 11, ...pending, state: 'running' },
      command(12), { kind: 'reasoning', id: 'interrupted', sequence: 13, summary: '思考', state: 'failure' },
    ];
    const view = render(<TurnTimeline message={{ ...baseMessage, timeline }} pendingAuthorization={pending} partnerName="合成伙伴"
      onResolveAuthorization={resolve} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />);
    expect(view.container.querySelectorAll('.timeline-reasoning--visible')).toHaveLength(1);
    expect(screen.getAllByText('运行命令 2 次')).toHaveLength(2);
    expect(screen.getByText('合成伙伴运行完命令了')).toBeVisible();
    expect(screen.getByText('思考中断')).toBeVisible();
    expect(screen.getByText('电脑操作没有完成')).toBeVisible();
    expect(screen.getByText('需要你的确认').closest('details')).toBeNull();
    expect(view.container.querySelector('.timeline-reasoning__body, .timeline-tool-group__body')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '允许一次' }));
    expect(resolve).toHaveBeenCalledWith('allow_once');
    fireEvent.click(screen.getByText('想好了 · 3 段'));
    const body = (await screen.findByText('检查目录')).closest('.timeline-reasoning__body')!;
    expect(body.textContent).toMatch(/检查目录\s*检查文件\s*检查结果/);
  });

  it('collects Codex CLI commands, patch and image calls in one expandable sequence', async () => {
    const timeline: NonNullable<Message['timeline']> = ['functions.exec_command','write_stdin','apply_patch','view_image']
      .map((toolName, index) => ({ kind:'tool', id:toolName, toolCallId:toolName, toolName, summary:'合成工具', state:'success', sequence:index+1 }));
    const view = render(<TurnTimeline message={{ ...baseMessage, timeline }} partnerName="合成伙伴" onResolveAuthorization={vi.fn()} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />);
    const summary = screen.getByText('运行命令 2 次 · 写入文件 1 次 · 读取文件 1 次');
    expect(view.container.querySelectorAll('.timeline-tool-group')).toHaveLength(1);
    fireEvent.click(summary);
    expect(await screen.findAllByText('合成伙伴运行完命令了')).toHaveLength(2);
    expect(view.container.querySelector('.timeline-operation--file_write')).toBeVisible();
    expect(view.container.querySelector('.timeline-operation--file_read')).toBeVisible();
    expect(screen.queryByText('处理好了')).toBeNull();
  });

  it('preserves reply boundaries, and splits a command group when one operation fails', () => {
    const timeline: NonNullable<Message['timeline']> = [
      { kind: 'reasoning', id: 'first', sequence: 1, summary: '摘要', state: 'success', detail: '先检查' },
      { kind: 'tool', id: 'one', sequence: 2, toolCallId: 'one', toolName: 'Bash', summary: '执行', state: 'success' },
      { kind: 'text', id: 'note', sequence: 3, text: '已检查完。' },
      { kind: 'reasoning', id: 'second', sequence: 4, summary: '摘要', state: 'success', detail: '再验证' },
      { kind: 'text', id: 'more', sequence: 5, text: '继续验证。' },
      { kind: 'tool', id: 'two', sequence: 6, toolCallId: 'two', toolName: 'Bash', summary: '执行', state: 'success' },
      { kind: 'tool', id: 'three', sequence: 7, toolCallId: 'three', toolName: 'Bash', summary: '执行', state: 'running' },
    ];
    const props = { partnerName: '合成伙伴', onResolveAuthorization: vi.fn(), onResolveUserInput: vi.fn(), onOpenArtifact: vi.fn() };
    const view = render(<TurnTimeline {...props} message={{ ...baseMessage, timeline }} />);
    expect(screen.getByText('想好了 · 2 段')).toBeVisible();
    expect(screen.getByText('已检查完。')).toBeVisible();
    expect(screen.getByText('继续验证。')).toBeVisible();
    expect(screen.getByText('合成伙伴运行完命令了')).toBeVisible();
    expect(screen.getByText(/正在执行 1 条/)).toBeVisible();
    view.rerender(<TurnTimeline {...props} message={{ ...baseMessage, timeline: [...timeline,
      { kind: 'tool', id: 'end', sequence: 8, toolCallId: 'three', toolName: 'Bash', summary: '失败', state: 'failure' },
    ] }} />);
    expect(screen.getByText('电脑操作没有完成')).toBeVisible();
    expect(view.container.querySelector('.timeline-tool-group')).toBeNull();
    expect(screen.getAllByText('合成伙伴运行完命令了')).toHaveLength(2);
  });

  it('keeps a long stream compact, with the expanded state stable across updates', async () => {
    const timeline: NonNullable<Message['timeline']> = [];
    const props = { partnerName: '合成伙伴', onResolveAuthorization: vi.fn(), onResolveUserInput: vi.fn(), onOpenArtifact: vi.fn() };
    const renderTurn = () => <TurnTimeline {...props} message={{ ...baseMessage, timeline: [...timeline], isStreaming: true }} />;
    const view = render(renderTurn());
    for (let i = 0; i < 100; i++) {
      timeline.push({ kind: 'reasoning', id: 'r' + i, sequence: i * 2, summary: '思考', detail: '合成摘要' + i, state: 'success' },
        { kind: 'tool', id: 'c' + i, toolCallId: 'c' + i, sequence: i * 2 + 1, summary: '执行', toolName: 'Bash', state: 'success' });
      if (i % 10 === 9) view.rerender(renderTurn());
    }
    expect(view.container.querySelector('.turn-timeline')!.childElementCount).toBe(2);
    expect(view.container.querySelectorAll('.timeline-operation, .timeline-reasoning__body')).toHaveLength(0);
    fireEvent.click(screen.getByText('想好了 · 100 段'));
    await screen.findByText('合成摘要99');
    timeline.push({ kind: 'reasoning', id: 'latest', sequence: 200, summary: '最后一步', detail: '最新摘要', state: 'running' });
    view.rerender(renderTurn());
    expect(screen.getByText('合成伙伴正在思考… · 101 段').closest('details')).toHaveAttribute('open');
    expect(await screen.findByText('最新摘要')).toBeVisible();
    expect(screen.getByText('运行命令 100 次')).toBeVisible();
  });

  it('turns file tool logs into one friendly, previewable operation', () => {
    const onOpenArtifact = vi.fn();
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'tool-start', sequence: 1, kind: 'tool', toolCallId: 'write-1', toolName: 'Edit', category: 'file_write', summary: '写入文件…', state: 'running', detail: '{"file_path":"K:\\\\workspace\\\\report.md","content":"raw source"}' },
          { id: 'tool-end', sequence: 2, kind: 'tool', toolCallId: 'write-1', toolName: 'Edit', category: 'file_write', summary: '写入文件完成', state: 'success', detail: 'internal tool output' },
          { id: 'file', sequence: 3, kind: 'file', toolCallId: 'write-1', artifactId: 'artifact-1', name: 'report.md', summary: '产出文件：report.md', state: 'success' },
        ],
      }}
      partnerName="本地伙伴"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={onOpenArtifact}
    />);

    expect(screen.getByText('本地伙伴把 report.md 重新整理好了')).toBeInTheDocument();
    expect(screen.queryByText(/raw source|internal tool output/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '本地伙伴把 report.md 重新整理好了' }));
    expect(onOpenArtifact).toHaveBeenCalledWith('artifact-1');
  });

  it('distinguishes a newly created file from an edited file', () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'tool', sequence: 1, kind: 'tool', toolCallId: 'write-2', toolName: 'fileChange', category: 'file_write', summary: '写入文件完成', state: 'success' },
          { id: 'file', sequence: 2, kind: 'file', toolCallId: 'write-2', artifactId: 'artifact-2', name: 'new-report.md', summary: '产出文件：new-report.md', state: 'success', changeKind: 'create' },
        ],
      }}
      partnerName="测试助手"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    expect(screen.getByText('测试助手把 new-report.md 写好了')).toBeInTheDocument();
    expect(screen.queryByText(/已修改 new-report\.md/)).not.toBeInTheDocument();
  });

  it('keeps the file name from the start event after a read completes', () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'read-start', sequence: 1, kind: 'tool', toolCallId: 'read-1', toolName: 'Read', category: 'file_read', summary: '正在读取文件', state: 'running', detail: '{"path":"K:\\\\workspace\\\\package.json"}' },
          { id: 'read-end', sequence: 2, kind: 'tool', toolCallId: 'read-1', toolName: 'Read', category: 'file_read', summary: '读取完成', state: 'success', detail: '读取 42 行。' },
        ],
      }}
      partnerName="本地伙伴"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    expect(screen.getByText('本地伙伴看完 package.json 了')).toBeInTheDocument();
    expect(screen.queryByText(/K:\\\\workspace/)).not.toBeInTheDocument();
  });

  it('hides internal MCP calls and keeps user-visible MCP effects in plain language', async () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'mcp-1', sequence: 1, kind: 'tool', toolCallId: 'mcp-1', toolName: 'mcp__ombre_brain__remember', category: 'mcp', summary: '调用 MCP', state: 'success' },
          { id: 'mcp-2', sequence: 2, kind: 'tool', toolCallId: 'mcp-2', toolName: 'mcp__mail__send_message', category: 'mcp', summary: '调用 MCP', state: 'success' },
          { id: 'mcp-3', sequence: 3, kind: 'tool', toolCallId: 'mcp-3', toolName: 'mcp_encoded_web', presentationName: 'mcp__web__web_search', category: 'mcp', summary: '调用 MCP', state: 'success' },
        ],
      }}
      partnerName="本地伙伴"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    expect(screen.queryByText(/ombre_brain|remember/)).not.toBeInTheDocument();
    expect(screen.queryByText(/mail|send_message/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('发送消息 1 次 · 查资料 1 次').closest('summary')!);
    expect(await screen.findByText('本地伙伴把消息发出去了')).toBeVisible();
    expect(screen.getByText('本地伙伴冲浪回来了')).toBeVisible();
  });

  it('folds successful mixed operations separately from the previous command segment', async () => {
    const timeline: NonNullable<Message['timeline']> = [
      ...['first', 'second', 'third'].map((id, sequence) => ({
        id, sequence, kind: 'tool' as const, toolCallId: id, toolName: 'commandExecution', summary: '运行命令', state: 'success' as const,
      })),
      { id: 'text', sequence: 3, kind: 'text', text: '继续检查。' },
      { id: 'read', sequence: 4, kind: 'tool', toolCallId: 'read', toolName: 'Read', summary: '读取文件', state: 'success' },
      { id: 'web', sequence: 5, kind: 'tool', toolCallId: 'web', toolName: 'web_search', summary: '查资料', state: 'success' },
      { id: 'image', sequence: 6, kind: 'tool', toolCallId: 'image', toolName: 'imageGeneration', summary: '画图', state: 'success' },
    ];
    render(<TurnTimeline message={{ ...baseMessage, timeline }} partnerName="测试伙伴"
      onResolveAuthorization={vi.fn()} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />);
    const summary = screen.getByText('运行命令 3 次').closest('summary')!;
    expect(summary.parentElement).not.toHaveAttribute('open');
    expect(within(summary.parentElement!).queryByText('测试伙伴运行完命令了')).not.toBeInTheDocument();
    const mixed = screen.getByText('读取文件 1 次 · 查资料 1 次 · 画图 1 次').closest('summary')!;
    fireEvent.click(mixed);
    expect(await screen.findByText('测试伙伴看完 文件 了')).toBeVisible();
    expect(screen.getByText('测试伙伴冲浪回来了')).toBeVisible();
    expect(screen.getByText('测试伙伴把图片画好了')).toBeVisible();
    fireEvent.click(summary);
    expect(summary.parentElement).toHaveAttribute('open');
    expect(await within(summary.parentElement!).findAllByText('测试伙伴运行完命令了')).toHaveLength(3);
  });

  it('keeps a long mixed segment collapsed through progress while exposing failures and file deliveries', async () => {
    const timeline: NonNullable<Message['timeline']> = [
      { id: 'read', sequence: 1, kind: 'tool', toolCallId: 'read', toolName: 'read_file', summary: '读取文件', state: 'success' },
      { id: 'web', sequence: 2, kind: 'tool', toolCallId: 'web', toolName: 'mcp__fixture__web_search', summary: '查资料', state: 'success' },
      { id: 'command', sequence: 3, kind: 'tool', toolCallId: 'command', toolName: 'Bash', summary: '运行命令', state: 'success' },
      { id: 'image', sequence: 4, kind: 'tool', toolCallId: 'image', toolName: 'imageGeneration', summary: '画图', state: 'running' },
      { id: 'failed', sequence: 5, kind: 'tool', toolCallId: 'failed', toolName: 'Bash', summary: '运行命令', state: 'failure' },
      { id: 'delivery', sequence: 6, kind: 'file', artifactId: 'output', name: '结果.md', summary: '交付文件', state: 'success' },
    ];
    const props = { partnerName: '测试伙伴', onResolveAuthorization: vi.fn(), onResolveUserInput: vi.fn(), onOpenArtifact: vi.fn() };
    const view = render(<TurnTimeline {...props} message={{ ...baseMessage, timeline }} />);
    const summary = screen.getByText('读取文件 1 次 · 查资料 1 次 · 运行命令 1 次 · 画图 1 次').closest('summary')!;
    const details = summary.parentElement!;
    expect(details).not.toHaveAttribute('open');
    expect(within(summary).getByText(/正在执行 1 条/)).toBeVisible();
    expect(screen.getByText('电脑操作没有完成')).toBeVisible();
    expect(screen.getByText('电脑操作没有完成').closest('details')).toBeNull();
    expect(screen.getByRole('button', { name: /结果\.md/ })).toBeVisible();

    fireEvent.click(summary);
    await waitFor(() => expect([...details.querySelectorAll('.timeline-operation > span')].map(row => row.textContent)).toEqual([
      '测试伙伴看完 文件 了', '测试伙伴冲浪回来了', '测试伙伴运行完命令了', '测试伙伴正在画图…',
    ]));
    view.rerender(<TurnTimeline {...props} message={{ ...baseMessage, timeline: [...timeline,
      { id: 'image-end', sequence: 7, kind: 'tool', toolCallId: 'image', summary: '画图结束', state: 'success' },
    ] }} />);
    expect(details).toHaveAttribute('open');
    expect(within(summary).queryByText(/正在执行/)).not.toBeInTheDocument();
    expect(screen.getByText('电脑操作没有完成')).toBeVisible();
    fireEvent.click(summary);
    await waitFor(() => expect(details.querySelector('.timeline-tool-group__body')).toBeNull());
  });

  it('hides status tools and turns deliver_file into only the independent delivery card', () => {
    const onOpenArtifact = vi.fn();
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'status', sequence: 1, kind: 'tool', toolCallId: 'status-1', toolName: 'asterium_status', category: 'tool', summary: '查询状态', state: 'success' },
          { id: 'deliver', sequence: 2, kind: 'tool', toolCallId: 'deliver-1', toolName: 'deliver_file', category: 'tool', summary: '登记交付', state: 'success' },
          { id: 'file', sequence: 3, kind: 'file', toolCallId: 'deliver-1', artifactId: 'artifact-delivery', name: '最终报告.md', summary: '产出文件', state: 'success' },
        ],
      }}
      partnerName="测试助手"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={onOpenArtifact}
    />);

    expect(screen.queryByText(/asterium_status|deliver_file|查询状态|登记交付/)).not.toBeInTheDocument();
    const delivery = screen.getByRole('button', { name: /最终报告\.md.*文件送到了.*预览/ });
    fireEvent.click(delivery);
    expect(onOpenArtifact).toHaveBeenCalledWith('artifact-delivery');
  });

  it('uses explicit local tool labels and never exposes unknown code names', async () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'list', sequence: 1, kind: 'tool', toolCallId: 'list-1', toolName: 'list_directory', category: 'file_read', summary: 'list_directory complete', state: 'success' },
          { id: 'search', sequence: 2, kind: 'tool', toolCallId: 'search-1', toolName: 'search_files', category: 'file_read', summary: 'search_files complete', state: 'success' },
          { id: 'unknown', sequence: 3, kind: 'tool', toolCallId: 'unknown-1', toolName: 'vendor_secret_action', category: 'tool', summary: 'vendor_secret_action complete', state: 'success' },
        ],
      }}
      partnerName="测试伙伴"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    fireEvent.click(screen.getByText('查看目录 1 次 · 搜索文件 1 次 · 其他工具 1 次').closest('summary')!);
    expect(await screen.findByText('测试伙伴看完目录了')).toBeInTheDocument();
    expect(screen.getByText('测试伙伴找到相关文件了')).toBeInTheDocument();
    expect(screen.getByText('处理好了')).toBeInTheDocument();
    expect(screen.queryByText(/list_directory|search_files|vendor_secret_action/)).not.toBeInTheDocument();
  });

  it('presents deletion, image generation, and collaboration as user-facing actions', async () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'delete', sequence: 1, kind: 'tool', toolCallId: 'delete-1', toolName: 'delete_path', category: 'tool', summary: 'delete_path complete', state: 'success', detail: '{"path":"K:\\\\workspace\\old.txt"}' },
          { id: 'image', sequence: 2, kind: 'tool', toolCallId: 'image-1', toolName: 'imageGeneration', category: 'tool', summary: 'imageGeneration complete', state: 'success' },
          { id: 'collab', sequence: 3, kind: 'tool', toolCallId: 'collab-1', toolName: 'spawn_agent', category: 'tool', summary: 'spawn_agent complete', state: 'success' },
        ],
      }}
      partnerName="测试助手"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    fireEvent.click(screen.getByText('删除内容 1 次 · 画图 1 次 · 协作 1 次').closest('summary')!);
    expect(await screen.findByText('测试助手把 old.txt 删掉了')).toBeInTheDocument();
    expect(screen.getByText('测试助手把图片画好了')).toBeInTheDocument();
    expect(screen.getByText('测试助手和小弟一起处理好了')).toBeInTheDocument();
    expect(screen.queryByText(/delete_path|imageGeneration|spawn_agent/)).not.toBeInTheDocument();
  });

  it('hides workspace tool rows already represented by approval and shows unapproved changes', () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'workspace-tool-approved', sequence: 1, kind: 'tool', toolCallId: 'workspace-approved', toolName: 'asterium_workspace', category: 'tool', summary: '加入工作区', state: 'success', detail: '{"action":"add","path":"K:\\\\shared"}' },
          { id: 'workspace-auth', sequence: 2, kind: 'authorization', authorizationId: 'auth-workspace', toolCallId: 'workspace-approved', summary: '加入工作区', state: 'success', action: 'external_side_effect', decision: 'allow_once', purpose: 'workspace_add' },
          { id: 'workspace-tool-full', sequence: 3, kind: 'tool', toolCallId: 'workspace-full', toolName: 'asterium_workspace', category: 'tool', summary: '移除工作区', state: 'success', detail: '{"action":"remove","path":"K:\\\\old"}' },
          { id: 'workspace-list', sequence: 4, kind: 'tool', toolCallId: 'workspace-list', toolName: 'asterium_workspace', category: 'tool', summary: '查询工作区', state: 'success', detail: '{"action":"list"}' },
        ],
      }}
      partnerName="测试伙伴"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    expect(screen.getByText('已允许 · 持久加入工作区')).toBeInTheDocument();
    expect(screen.getByText('测试伙伴从工作区移除了')).toBeInTheDocument();
    expect(screen.queryByText(/asterium_workspace|查询工作区/)).not.toBeInTheDocument();
    expect(screen.queryByText('测试伙伴加入了工作区')).not.toBeInTheDocument();
  });

  it('keeps readable approval history while hiding raw commands and technical errors', () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'command', sequence: 1, kind: 'tool', toolCallId: 'command-1', toolName: 'Bash', category: 'command', summary: '运行命令 C:\\very-long-command', state: 'success', detail: 'npm run secret -- --verbose' },
          { id: 'authorization', sequence: 2, kind: 'authorization', authorizationId: 'auth-1', summary: '是否允许运行命令', state: 'success', action: 'run_command', decision: 'allow_once' },
          { id: 'error', sequence: 3, kind: 'error', summary: "Claude Code process exited with code 1. stderr: unknown option '--permission-prompts'", detail: 'technical stack trace', state: 'failure' },
        ],
      }}
      partnerName="本地伙伴"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    expect(screen.getByText('本地伙伴运行完命令了')).toBeInTheDocument();
    expect(screen.getByText('已允许 · 运行脚本或命令')).toBeInTheDocument();
    expect(screen.getByText('本地伙伴连接中断')).toBeInTheDocument();
    expect(screen.queryByText(/very-long-command|permission-prompts|technical stack trace/)).not.toBeInTheDocument();
  });

  it('shows only the approval card while its operation is waiting', () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'write', sequence: 1, kind: 'tool', toolCallId: 'write-1', toolName: 'Edit', category: 'file_write', summary: '写入文件…', state: 'running', detail: '{"file_path":"K:\\\\workspace\\\\report.md"}' },
          { id: 'authorization', sequence: 2, kind: 'authorization', authorizationId: 'auth-1', toolCallId: 'write-1', summary: '是否允许修改 report.md？', detail: 'K:\\workspace\\report.md', state: 'running', action: 'write_file', risk: 'medium' },
        ],
      }}
      partnerName="本地伙伴"
      pendingAuthorization={{ authorizationId: 'auth-1', toolCallId: 'write-1', action: 'write_file', risk: 'medium', summary: '是否允许修改 report.md？', targets: ['K:\\workspace\\report.md'] }}
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    expect(screen.getByText('需要你的确认')).toBeInTheDocument();
    const targetSummary = screen.getByText('查看请求位置').closest('summary');
    expect(targetSummary?.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(targetSummary!);
    expect(targetSummary?.closest('details')).toHaveAttribute('open');
    const locationList = targetSummary?.closest('details')?.querySelector('pre');
    expect(locationList).toHaveTextContent('workspace');
    expect(locationList).toHaveTextContent('report.md');
    expect(screen.queryByText(/正在修改 report\.md/)).not.toBeInTheDocument();
  });

  it('labels a persistent workspace approval separately from allow-once operations', () => {
    const resolve = vi.fn();
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [{ id: 'workspace-auth', sequence: 1, kind: 'authorization', authorizationId: 'workspace-auth', summary: '请求加入持久工作区。', detail: 'K:\\共享目录', state: 'running', action: 'external_side_effect', risk: 'medium', purpose: 'workspace_add' }],
      }}
      partnerName="测试伙伴"
      pendingAuthorization={{ authorizationId: 'workspace-auth', action: 'external_side_effect', risk: 'medium', summary: '请求加入持久工作区。', targets: ['K:\\共享目录'], purpose: 'workspace_add' }}
      onResolveAuthorization={resolve}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    expect(screen.getByText(/持续改变该伙伴的工作区/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '允许一次' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '加入工作区' }));
    expect(resolve).toHaveBeenCalledWith('allow_once');
  });

  it('shows delivered files as a compact filename-first row', () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'file', sequence: 1, kind: 'file', artifactId: 'artifact-1', name: '交付说明.md', summary: '产出文件：交付说明.md', state: 'success' },
        ],
      }}
      partnerName="本地伙伴"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    const card = screen.getByRole('button', { name: /交付说明\.md.*文件送到了.*预览/ });
    expect(card).toBeInTheDocument();
    expect(card.querySelector('strong')).toHaveTextContent('交付说明.md');
    expect(card.querySelector('small')).toHaveTextContent('文件送到了');
  });

  it('hides generic successful status rows without hiding useful operations', () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [
          { id: 'status', sequence: 1, kind: 'status', summary: 'tool completed', state: 'success' },
          { id: 'read', sequence: 2, kind: 'tool', toolCallId: 'read-1', toolName: 'Read', category: 'file_read', summary: '读取完成', state: 'success', detail: '{"path":"K:\\\\workspace\\\\notes.md"}' },
        ],
      }}
      partnerName="本地伙伴"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    expect(screen.queryByText('本地伙伴完成了这一步')).not.toBeInTheDocument();
    expect(screen.getByText('本地伙伴看完 notes.md 了')).toBeInTheDocument();
  });

  it('localizes Recommended while submitting the original option value', () => {
    const onResolveUserInput = vi.fn();
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [{
          id: 'question', sequence: 1, kind: 'user_input', requestId: 'request-1', state: 'running',
          questions: [{ id: 'choice', prompt: '选择下一步', options: [{ label: '开始执行 (Recommended)', description: 'Recommended choice' }, { label: '继续规划' }] }],
        }],
      }}
      partnerName="测试助手"
      pendingUserInput={{ requestId: 'request-1', questions: [{ id: 'choice', prompt: '选择下一步', options: [{ label: '开始执行 (Recommended)', description: 'Recommended choice' }, { label: '继续规划' }] }] }}
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={onResolveUserInput}
      onOpenArtifact={vi.fn()}
    />);

    expect(screen.getByText('开始执行（推荐）')).toBeInTheDocument();
    expect(screen.getByText('推荐 choice')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /开始执行（推荐）/ }));
    fireEvent.click(screen.getByRole('button', { name: '提交回答' }));
    expect(onResolveUserInput).toHaveBeenCalledWith({ choice: ['开始执行 (Recommended)'] }, undefined, 'request-1');
  });

  it('expands a completed question record to show its exact question and answer', () => {
    render(<TurnTimeline
      message={{
        ...baseMessage,
        timeline: [{
          id: 'question', sequence: 1, kind: 'user_input', requestId: 'request-1', state: 'success',
          questions: [{ id: 'choice', prompt: '选择下一步', options: [{ label: '开始执行 (Recommended)' }, { label: '继续规划' }] }],
          answers: { choice: ['开始执行 (Recommended)'] },
        }],
      }}
      partnerName="测试助手"
      onResolveAuthorization={vi.fn()}
      onResolveUserInput={vi.fn()}
      onOpenArtifact={vi.fn()}
    />);

    const record = screen.getByText('已回答伙伴的澄清问题').closest('details')!;
    expect(record).not.toHaveAttribute('open');
    fireEvent.click(within(record).getByText('已回答伙伴的澄清问题'));
    expect(within(record).getByText('选择下一步')).toBeInTheDocument();
    expect(within(record).getByText('开始执行（推荐）')).toBeInTheDocument();
  });
});
