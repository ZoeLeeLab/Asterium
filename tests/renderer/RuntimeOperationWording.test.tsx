import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AntigravityNativeEvents, type AntigravityEventPayload } from '../../src/main/adapters/AntigravityNativeEvents';
import { prototypeReducer } from '../../src/renderer/app/PrototypeProvider';
import { TurnTimeline } from '../../src/renderer/components/chat/TurnTimeline';
import { BuiltInCapabilityCard } from '../../src/renderer/components/settings/BuiltInCapabilityCard';
import type { Message } from '../../src/renderer/types/domain';
import { createTestState } from '../fixtures/applicationState';

function fixture() {
  let state = createTestState();
  const conversation = state.conversations[0];
  let sequence = 0;
  state.conversations = [{ ...conversation, sessionId: 'fixture-session', activeRun: { runId: 'wording-run', clientMessageId: 'wording-client' } }];
  return {
    emit(payload: AntigravityEventPayload) {
      sequence++;
      state = prototypeReducer(state, { type: 'agentEvent', event: {
        protocolVersion: 2, partnerId: conversation.partnerId, conversationId: conversation.id,
        connectionSource: 'local_cli', clientMessageId: 'wording-client', sessionId: 'fixture-session',
        runId: 'wording-run', occurredAt: '2026-01-01T00:00:00.000Z', eventId: `event-${sequence}`, sequence, ...payload,
      } });
    },
    // Saved timelines must show the same labels after reopening the conversation.
    message: () => JSON.parse(JSON.stringify(state.conversations[0].messages.find(message => message.runId === 'wording-run'))) as Message,
  };
}

const callbacks = () => ({ partnerName: '合成伙伴', onResolveAuthorization: vi.fn(), onResolveUserInput: vi.fn(), onOpenArtifact: vi.fn() });

describe('runtime wording through native events and persisted timelines', () => {
  it.each([
    ['mail_list_accounts', '正在看看有哪些邮箱…', '看过邮箱列表了'],
    ['mail_search', '正在翻找邮件…', '查完邮件了'],
    ['mail_read', '正在翻看邮件…', '看完邮件了'],
  ])('uses the same %s wording for direct calls and both MCP wrappers without exposing mail data', async (method, running, completed) => {
    const f = fixture();
    const names = [method, `mcp__asterium__${method}`, 'mcp_encoded_method'];
    names.forEach((toolName, index) => f.emit({ type: 'tool.started', toolCallId: `mail-${index}`, toolName,
      ...(index === 2 ? { presentationName: `mcp__fixture__${method}` } : {}), summary: 'raw mail operation', mutatesExternalState: false,
      detail: '{"subject":"PRIVATE_SYNTHETIC_MAIL","body":"DO_NOT_DISPLAY"}' }));
    const props = callbacks();
    const view = render(<TurnTimeline {...props} message={f.message()} />);
    const group = screen.getByText(/3 次/).closest('details')!;
    fireEvent.click(within(group).getByText(/3 次/));
    expect(await within(group).findAllByText(`合成伙伴${running}`)).toHaveLength(3);
    names.forEach((_, index) => f.emit({ type: 'tool.completed', toolCallId: `mail-${index}`, outcome: 'success', summary: 'raw result', detail: '{"messages":[]}' }));
    view.rerender(<TurnTimeline {...props} message={f.message()} />);
    expect(screen.getAllByText(`合成伙伴${completed}`)).toHaveLength(3);
    expect(screen.queryByText(/PRIVATE_SYNTHETIC_MAIL|DO_NOT_DISPLAY|raw result|mcp_encoded|找到新邮件/)).not.toBeInTheDocument();
  });

  it.each(['run_command', 'Bash', 'commandExecution', 'exec_command', 'functions.write_stdin'])('keeps %s distinct from actual desktop operations throughout progress and completion', async toolName => {
    const f = fixture();
    f.emit({ type: 'tool.started', toolCallId: 'command', toolName, summary: 'raw command', mutatesExternalState: true });
    f.emit({ type: 'tool.started', toolCallId: 'desktop', toolName: 'mcp__desktop__click', summary: 'raw desktop', mutatesExternalState: true });
    const props = callbacks(), view = render(<TurnTimeline {...props} message={f.message()} />);
    expect(screen.getByText('合成伙伴正在敲命令…').closest('.timeline-operation')).toHaveClass('timeline-operation--command');
    expect(screen.getByText('合成伙伴正在电脑里捣鼓…').closest('.timeline-operation')).toHaveClass('timeline-operation--computer');
    for (const toolCallId of ['command', 'desktop']) {
      f.emit({ type: 'tool.progress', toolCallId, summary: 'progress' });
      f.emit({ type: 'tool.completed', toolCallId, summary: 'complete', outcome: 'success' });
    }
    view.rerender(<TurnTimeline {...props} message={f.message()} />);
    fireEvent.click(screen.getByText('运行命令 1 次 · 电脑操作 1 次').closest('summary')!);
    expect(await screen.findByText('合成伙伴运行完命令了')).toBeInTheDocument();
    expect(screen.getByText('合成伙伴从电脑里忙完回来了')).toBeInTheDocument();
  });

  it.each([
    ['execute', '正在敲命令…', '运行完命令了'],
    ['delete', '正在删除…', '把这项内容删掉了'],
    ['search', '正在搜索资料…', '查完资料了'],
  ])('recognizes ACP %s using official kind metadata even with an opaque native tool name', (kind, running, completed) => {
    const f = fixture(), mapper = new AntigravityNativeEvents();
    const send = (update: Record<string, unknown>) => mapper.update(update).forEach(f.emit);
    send({ sessionUpdate: 'tool_call', toolCallId: 'acp', name: 'opaque-fixture-method', title: 'Native operation', kind, status: 'pending' });
    const props = callbacks(), view = render(<TurnTimeline {...props} message={f.message()} />);
    expect(screen.getByText(`合成伙伴${running}`)).toBeInTheDocument();
    send({ sessionUpdate: 'tool_call_update', toolCallId: 'acp', status: 'completed' });
    view.rerender(<TurnTimeline {...props} message={f.message()} />);
    expect(screen.getByText(`合成伙伴${completed}`)).toBeInTheDocument();
    expect(screen.queryByText(/opaque-fixture|Native operation|找到相关文件/)).not.toBeInTheDocument();
  });

  it('keeps ACP and mailbox failures visible without opening a group', () => {
    const f = fixture(), mapper = new AntigravityNativeEvents();
    for (const kind of ['execute', 'delete', 'search']) mapper.update({ sessionUpdate: 'tool_call', toolCallId: kind, title: 'Native failure', kind, status: 'failed' }).forEach(f.emit);
    f.emit({ type: 'tool.started', toolCallId: 'mail-direct', toolName: 'mail_search', summary: 'mail', mutatesExternalState: false });
    f.emit({ type: 'tool.completed', toolCallId: 'mail-direct', summary: 'mail failed', outcome: 'failure' });
    f.emit({ type: 'tool.started', toolCallId: 'mail-mcp', toolName: 'mcp__asterium__mail_read', summary: 'mail', mutatesExternalState: false });
    f.emit({ type: 'tool.completed', toolCallId: 'mail-mcp', summary: 'mail failed', outcome: 'failure' });
    render(<TurnTimeline {...callbacks()} message={f.message()} />);
    expect(document.querySelector('.timeline-tool-group')).toBeNull();
    expect(screen.getAllByText('没有处理好')).toHaveLength(4);
    expect(screen.getByText('工具使用失败')).toBeVisible();
  });

  it('keeps mixed command/desktop groups folded and counts them separately', async () => {
    const f = fixture();
    ['Bash', 'computer', 'commandExecution', 'browser_control'].forEach((toolName, index) => f.emit({ type: 'tool.started', toolCallId: `mixed-${index}`, toolName, summary: 'raw', mutatesExternalState: true }));
    render(<TurnTimeline {...callbacks()} message={f.message()} />);
    const summary = screen.getByText('运行命令 2 次 · 电脑操作 2 次').closest('summary')!;
    expect(summary.parentElement).not.toHaveAttribute('open');
    expect(screen.queryByText('合成伙伴正在敲命令…')).not.toBeInTheDocument();
    fireEvent.click(summary);
    expect(await screen.findAllByText('合成伙伴正在敲命令…')).toHaveLength(2);
    expect(screen.getAllByText('合成伙伴正在电脑里捣鼓…')).toHaveLength(2);
  });

  it('uses identical mailbox examples in the capability card while preserving its failure example', () => {
    render(<BuiltInCapabilityCard card={{ id: 'fixture-mail', title: '合成邮箱能力', summary: '合成说明', detail: '合成条件', toolNames: ['mcp__asterium__mail_read'] }} />);
    fireEvent.click(screen.getByText('合成邮箱能力'));
    expect(screen.getByText('伙伴正在翻看邮件…')).toBeVisible();
    expect(screen.getByText('伙伴看完邮件了')).toBeVisible();
    expect(screen.getByText('工具使用失败')).toBeVisible();
  });
});
