import { useRef, useState } from 'react';
import type { AntigravitySessionList } from '../../../shared/antigravitySessions';

/** Remounted for each granted root, so an old asynchronous list cannot select another root. */
export function AntigravitySessionPicker({ workspaceGrantId, selected, disabled, onSelect }: {
  workspaceGrantId?: string; selected?: string; disabled: boolean; onSelect: (sessionId: string) => void;
}) {
  const [list, setList] = useState<AntigravitySessionList>();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const pending = useRef(false);
  const load = async (more = false) => {
    if (!workspaceGrantId || pending.current || !window.asteriumAgents?.listAntigravitySessions) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const next = await window.asteriumAgents.listAntigravitySessions({ workspaceGrantId, ...(more && list?.nextCursor ? { cursor: list.nextCursor } : {}) });
      setList(previous => more ? { ...next, sessions: [...(previous?.sessions ?? []), ...next.sessions].filter((session, index, all) => all.findIndex(value => value.sessionId === session.sessionId) === index).slice(0, 500) } : next);
    } catch { setError('未能读取官方会话，请检查 CLI 登录及连接后重试。'); }
    finally { pending.current = false; setBusy(false); }
  };
  return <div className="codex-thread-picker">
    <button className="secondary-button" type="button" disabled={disabled || busy || !workspaceGrantId} onClick={() => void load()}>{busy ? '读取会话中…' : '读取官方会话'}</button>
    <small>只列出当前已授权主工作目录的会话。选中后续接原会话，不复制登录资料。</small>
    {error && <p role="alert">{error}</p>}
    {list && !list.sessions.length && <p>此工作目录暂无可接回的官方会话。</p>}
    {list?.sessions.map(session => <button className={`secondary-button${selected === session.sessionId ? ' active' : ''}`} type="button" key={session.sessionId}
      disabled={disabled || busy || session.alreadyOpen} data-native-session-id={session.sessionId} aria-pressed={selected === session.sessionId} onClick={() => onSelect(session.sessionId)}>
      {session.title || 'Antigravity 会话'}{session.alreadyOpen ? ' · 已在星丛打开' : session.updatedAt ? ` · ${session.updatedAt}` : ''}
    </button>)}
    {list?.nextCursor && list.sessions.length < 500 && <button className="text-button" type="button" disabled={disabled || busy} onClick={() => void load(true)}>读取更多会话</button>}
  </div>;
}
