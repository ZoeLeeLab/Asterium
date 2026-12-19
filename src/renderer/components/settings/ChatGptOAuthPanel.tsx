import { feedbackToneForState } from '../../app/feedbackPresentation';
import { useEffect, useState, type ReactNode } from 'react';
import type { ChatGptOAuthSnapshot } from '../../../shared/chatGptOAuth';

export function ChatGptOAuthPanel({ accountId, snapshot, onChange, children }: { accountId?: string; snapshot: ChatGptOAuthSnapshot; onChange: (value: ChatGptOAuthSnapshot) => void; children: (usageAction?: ReactNode) => ReactNode }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const waiting = snapshot.phase === 'waiting' || snapshot.phase === 'exchanging';
  const account = snapshot.accounts.find(a => a.id === accountId);
  useEffect(() => {
    if (!waiting) return;
    let alive = true, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try { const next = await window.asteriumAgents!.chatGptOAuth!.status(); if (alive) { onChange(next); timer = setTimeout(tick, 1000); } }
      catch { if (alive) { setError('连接状态读取失败，请重新打开伙伴设置。'); timer = setTimeout(tick, 3000); } }
    };
    timer = setTimeout(tick, 1000);
    return () => { alive = false; clearTimeout(timer); };
  }, [waiting, onChange]);
  const run = async (work: () => Promise<ChatGptOAuthSnapshot>, showMessage = false) => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { const next = await work(); onChange(next); if (showMessage) setNotice(next.message ?? ''); } catch { setError('操作未完成，请检查网络后重试。'); } finally { setBusy(false); }
  };
  return <section className="chatgpt-oauth-panel" aria-label="ChatGPT 授权">
    <p className="chatgpt-oauth-description">使用你的 ChatGPT 套餐，实际可用模型和额度以官方授权为准。</p>
    <div className="chatgpt-oauth-login">
      {!waiting && <button type="button" className="primary-button" disabled={busy} data-oai-siwc-button onClick={() => void run(() => window.asteriumAgents!.chatGptOAuth!.begin(accountId))}>{busy ? '正在处理…' : 'Continue with ChatGPT'}</button>}
      {waiting && <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(() => window.asteriumAgents!.chatGptOAuth!.cancel())}>取消登录</button>}
    </div>
    <div className="chatgpt-oauth-account" aria-label="当前登录账号"><span>当前登录账号：</span><strong>{account?.label.replace(/^ChatGPT · /, '') ?? '未登录'}</strong>
      {account && <span className={`chatgpt-oauth-state${account.connected ? ' is-connected' : ''}`}>{account.connected ? '已连接' : '已退出'}</span>}
    </div>
    {(error || notice || waiting || snapshot.phase === 'failed' || snapshot.phase === 'cancelled') && <small data-feedback={error ? 'error' : feedbackToneForState(snapshot.phase)} role={error || snapshot.phase === 'failed' ? 'alert' : 'status'}>{error || notice || (waiting ? snapshot.phase === 'waiting' ? '请在系统浏览器完成官方登录和授权。' : '正在校验并保存授权…' : snapshot.message)}</small>}
    {children(account && <button type="button" className="secondary-button" disabled={busy || waiting} onClick={() => void run(() => window.asteriumAgents!.chatGptOAuth!.manageUsage())}>管理 ChatGPT 用量</button>)}
    {account?.connected && <footer className="chatgpt-oauth-footer">
      <button type="button" className="text-button chatgpt-oauth-signout" disabled={busy || waiting} onClick={() => void run(() => window.asteriumAgents!.chatGptOAuth!.signOut(account.id), true)}>退出此账号</button>
    </footer>}
  </section>;
}
