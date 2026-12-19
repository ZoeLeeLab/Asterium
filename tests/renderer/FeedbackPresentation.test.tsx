import { useEffect } from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFeedbackState } from '../../src/renderer/app/useFeedbackState';
import { feedbackToneForState } from '../../src/renderer/app/feedbackPresentation';
import { MailAccountEditor } from '../../src/renderer/components/settings/mail/MailAccountEditor';
import { QQBotEditor } from '../../src/renderer/components/settings/qq/QQBotEditor';
import { ChatGptOAuthPanel } from '../../src/renderer/components/settings/ChatGptOAuthPanel';
import { SessionCommandNotice } from '../../src/renderer/components/chat/SessionCommandNotice';
import type { AsteriumMailApi } from '../../src/shared/mail';
import type { ChatGptOAuthSnapshot } from '../../src/shared/chatGptOAuth';

afterEach(() => vi.unstubAllGlobals());

describe('feedback categories preserve messages and operations', () => {
  it('keeps mailbox validation, rejected connection and a successful retry distinct while retaining the draft', async () => {
    const testAccount = vi.fn().mockResolvedValueOnce({ ok: false, message: '登录失败，请确认已开启 IMAP，并使用有效的客户端授权码。' })
      .mockResolvedValueOnce({ ok: true, message: '连接成功，可以只读访问收件箱。' });
    const save = vi.fn();
    render(<MailAccountEditor partners={[]} api={{ testAccount } as unknown as AsteriumMailApi} busy={false}
      view={{ targets: [], briefings: [], backgroundEnabled: true }} onDirtyChange={vi.fn()} onSave={save} onRemove={vi.fn()} onResync={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '连接并保存' }));
    const validation = document.querySelector('[data-feedback="warning"]');
    expect(validation).not.toBeNull();
    expect(testAccount).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('邮箱地址'), { target: { value: 'fixture-qq-mail@qq.com' } });
    fireEvent.change(screen.getByLabelText('客户端授权码'), { target: { value: 'synthetic-secret-not-for-output' } });
    fireEvent.click(screen.getByRole('button', { name: '检测连接' }));
    expect(await screen.findByText('登录失败，请确认已开启 IMAP，并使用有效的客户端授权码。')).toHaveAttribute('data-feedback', 'error');
    expect(screen.getByLabelText('客户端授权码')).toHaveValue('synthetic-secret-not-for-output');
    expect(screen.queryByText('synthetic-secret-not-for-output')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '检测连接' }));
    expect(await screen.findByText('连接成功，可以只读访问收件箱。')).toHaveAttribute('data-feedback', 'success');
    expect(screen.queryByText('登录失败，请确认已开启 IMAP，并使用有效的客户端授权码。')).not.toBeInTheDocument();
    expect(testAccount).toHaveBeenCalledTimes(2);
    expect(save).not.toHaveBeenCalled();
  });

  it('treats incomplete QQ setup as a prerequisite instead of attempting a save', () => {
    const save = vi.fn();
    render(<QQBotEditor view={{ accounts: [], targets: [], statuses: {}, jobs: [], backgroundEnabled: true }} busy={false} onDirtyChange={vi.fn()} onSave={save} />);
    fireEvent.click(screen.getByRole('button', { name: '保存并连接' }));
    expect(document.querySelector('[data-feedback="warning"]')).not.toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps OAuth cancellation neutral and a real failure red without calling the provider', () => {
    const change = vi.fn();
    const snapshot = { phase: 'cancelled', accounts: [], message: '登录已取消。' } as ChatGptOAuthSnapshot;
    const view = render(<ChatGptOAuthPanel snapshot={snapshot} onChange={change}>{() => null}</ChatGptOAuthPanel>);
    expect(screen.getByText('登录已取消。')).toHaveAttribute('data-feedback', 'info');
    view.rerender(<ChatGptOAuthPanel snapshot={{ ...snapshot, phase: 'failed', message: '授权未完成。' }} onChange={change}>{() => null}</ChatGptOAuthPanel>);
    expect(screen.getByText('授权未完成。')).toHaveAttribute('data-feedback', 'error');
    expect(screen.getByText('授权未完成。')).toHaveAttribute('role', 'alert');
    expect(change).not.toHaveBeenCalled();
  });

  it('keeps the same session-command text and controls while its confirmed outcome changes', () => {
    const dismiss = vi.fn();
    const view = render(<SessionCommandNotice result={{ state: 'error', message: '原始会话反馈' }} onDismiss={dismiss} />);
    expect(screen.getByText('原始会话反馈')).toHaveAttribute('data-feedback', 'error');
    view.rerender(<SessionCommandNotice result={{ state: 'success', message: '原始会话反馈' }} onDismiss={dismiss} />);
    expect(screen.getByText('原始会话反馈')).toHaveAttribute('data-feedback', 'success');
    fireEvent.click(screen.getByRole('button', { name: '收起会话指令结果' }));
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it('updates text and category together without causing callback-dependent reads to run again', async () => {
    const read = vi.fn();
    function Fixture() {
      const [message, setError, tone, setFeedback] = useFeedbackState();
      useEffect(() => { read(); }, [setError, setFeedback]);
      return <><p data-feedback={tone}>{message}</p><button onClick={() => setError('保留的原文')}>失败</button><button onClick={() => setFeedback('保留的原文', 'info')}>取消</button></>;
    }
    render(<Fixture />);
    fireEvent.click(screen.getByText('失败'));
    expect(screen.getByText('保留的原文')).toHaveAttribute('data-feedback', 'error');
    fireEvent.click(screen.getByText('取消'));
    expect(screen.getByText('保留的原文')).toHaveAttribute('data-feedback', 'info');
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
  });

  it('keeps acknowledgement-required outcomes distinct from failure and cancellation', () => {
    // These outcomes are used by mail, QQ, automation and native workflow histories.
    expect(feedbackToneForState('uncertain', 'error')).toBe('warning');
    expect(feedbackToneForState('interrupted', 'error')).toBe('warning');
    expect(feedbackToneForState('cancelled', 'error')).toBe('info');
    expect(feedbackToneForState('failed', 'info')).toBe('error');
    expect(feedbackToneForState('unrecognized-provider-state', 'error')).toBe('error');
  });

  it('avoids additional renders for repeated identical feedback', () => {
    const renderCount = vi.fn();
    const hook = renderHook(() => { renderCount(); return useFeedbackState(); });
    act(() => hook.result.current[1]('同一个错误'));
    const before = renderCount.mock.calls.length;
    act(() => hook.result.current[1]('同一个错误'));
    // React may perform a bailout render, but the stable callbacks do not change.
    const setter = hook.result.current[1], update = hook.result.current[3];
    act(() => hook.result.current[3]('同一个错误', 'warning'));
    expect(hook.result.current[1]).toBe(setter);
    expect(hook.result.current[3]).toBe(update);
    expect(hook.result.current[2]).toBe('warning');
    expect(renderCount.mock.calls.length).toBeLessThanOrEqual(before + 2);
  });
});
