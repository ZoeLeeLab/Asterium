import { useRef, useState } from 'react';
import type { NativeSessionDiscovery } from '../../../shared/nativeSessionImport';

/** Lists only public CLI metadata. Directory authorization happens for the chosen session. */
export function AntigravitySessionPicker({ selected, disabled, onSelect }: {
  selected?: string; disabled: boolean; onSelect: (session: NativeSessionDiscovery['sessions'][number]) => void;
}) {
  const [list, setList] = useState<NativeSessionDiscovery>();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const pending = useRef(false);
  const load = async (more = false) => {
    if (pending.current || !window.asteriumAgents?.discoverAntigravitySessions) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const next = await window.asteriumAgents.discoverAntigravitySessions(more ? list?.nextCursor : undefined);
      setList(previous => more ? { ...next, sessions: [...(previous?.sessions ?? []), ...next.sessions].filter((session, index, all) => all.findIndex(value => value.sessionId === session.sessionId) === index).slice(0, 500) } : next);
    } catch { setError('未能读取官方会话，请检查 CLI 登录及连接后重试。'); }
    finally { pending.current = false; setBusy(false); }
  };
  return <div className="codex-thread-picker">
    <button className="secondary-button" type="button" disabled={disabled || busy} onClick={() => void load()}>{busy ? '读取会话中…' : '读取官方会话'}</button>
    <small>列出官方 CLI 可恢复的会话及原目录。导入后继续使用原目录，不复制登录资料。</small>
    {error && <p data-feedback="error" role="alert">{error}</p>}
    {list && !list.sessions.length && <p>暂无可接回的官方会话。</p>}
    {list?.sessions.map(session => <button className={`secondary-button${selected === session.sessionId ? ' active' : ''}`} type="button" key={session.sessionId}
      disabled={disabled || busy || session.alreadyOpen} data-native-session-id={session.sessionId} aria-pressed={selected === session.sessionId} onClick={() => onSelect(session)}>
      {session.title || 'Antigravity 会话'}{session.alreadyOpen ? ' · 已在星丛打开' : session.updatedAt ? ` · ${session.updatedAt}` : ''}
      <small>{session.cwd}</small>
    </button>)}
    {list?.nextCursor && list.sessions.length < 500 && <button className="text-button" type="button" disabled={disabled || busy} onClick={() => void load(true)}>读取更多会话</button>}
  </div>;
}
