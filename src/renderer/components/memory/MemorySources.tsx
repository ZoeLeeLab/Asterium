import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { MemoryRecord, MemorySourceAnchor, MemorySourceReadResult } from '../../../shared/memoryArchive';
import type { Conversation, GroupChat, Project } from '../../types/domain';
import type { MemorySourceNavigationState } from '../../app/memorySourceNavigation';
import { evidenceLabel, sourceTime } from './memorySourcePresentation';

export function MemorySources({ record, conversations, groupChats, projects }: {
  record: MemoryRecord; conversations: Conversation[]; groupChats: GroupChat[]; projects: Project[];
}) {
  const navigate = useNavigate();
  const request = useRef(0);
  const [selected, setSelected] = useState<number>();
  const [result, setResult] = useState<MemorySourceReadResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => { request.current++; }, []);
  const title = (source: MemorySourceAnchor) => source.kind === 'imported_text' ? source.label
    : source.kind === 'single_chat' ? conversations.find(c => c.id === source.conversationId)?.title ?? '单聊 · 原对话不可用'
      : groupChats.find(g => g.id === source.roomId)?.name ?? '群聊 · 原群聊不可用';
  const read = async (index: number) => {
    const revision = ++request.current;
    setSelected(index); setResult(undefined); setBusy(true); setError('');
    try {
      if (!window.asteriumMemory) throw new Error('MEMORY_UNAVAILABLE');
      const results = await window.asteriumMemory.readSource({ partnerId: record.partnerId, memoryId: record.memoryId, sourceIndex: index });
      if (revision !== request.current) return;
      setResult(results.find(entry => entry.index === index)?.result);
    } catch {
      if (revision === request.current) setError('来源上下文暂时无法读取，请重试。');
    } finally { if (revision === request.current) setBusy(false); }
  };
  const open = (source: MemorySourceAnchor) => {
    if (result?.state !== 'live' || source.kind === 'imported_text') return;
    let target: MemorySourceNavigationState['memorySourceTarget'];
    if (source.kind === 'single_chat') {
      if (!conversations.some(c => c.id === source.conversationId && !c.isArchived)) return;
      target = { kind: 'single_chat', conversationId: source.conversationId, messageId: source.messageId };
    } else {
      const room = groupChats.find(g => g.id === source.roomId && !g.archivedAt);
      if (!room || !projects.some(p => p.id === room.projectId)) return;
      target = { kind: 'studio', roomId: room.id, projectId: room.projectId, messageId: source.messageId };
    }
    navigate(source.kind === 'single_chat' ? '/chat' : '/studio/discussion', { state: { from: '/settings/partners', memorySourceTarget: target } satisfies MemorySourceNavigationState });
  };
  const canOpen = (source: MemorySourceAnchor) => source.kind === 'single_chat'
    ? conversations.some(c => c.id === source.conversationId && !c.isArchived)
    : source.kind === 'studio' && groupChats.some(g => g.id === source.roomId && !g.archivedAt && projects.some(p => p.id === g.projectId));
  return <section className="memory-sources"><h3>记忆来源 · {record.sources.length} 条</h3>
    {!record.sources.length && <p className="memory-muted">这条记忆没有来源锚点。</p>}
    <div className="memory-source-cards">{record.sources.map((source, index) => {
      const message = source.kind === 'imported_text' ? undefined : source.frozenExcerpt?.messages.find(m => m.offset === 0);
      const snippet = source.kind === 'imported_text' ? source.excerpt : message?.content;
      return <article key={`${source.kind}-${source.kind === 'single_chat' ? source.conversationId : source.kind === 'studio' ? source.roomId : source.documentHash}-${source.messageId}-${index}`}>
        <strong>{title(source)}</strong>
        <small>{source.kind === 'imported_text' ? `导入文本 · 第 ${source.messageId} 段` : `${message?.authorType === 'user' ? '用户' : message?.authorType === 'partner' ? '伙伴' : '消息'} · ${sourceTime(message?.occurredAt ?? message?.createdAt)}`}</small>
        {snippet && <p className="memory-source-preview">{snippet.length > 320 ? snippet.slice(0, 320) + '…' : snippet}</p>}
        <button className="text-button" type="button" onClick={() => void read(index)}>{selected === index && busy ? '正在读取…' : '查看上下文'}</button>
        <details><summary>来源详情</summary><code>{source.messageId}</code></details>
        {selected === index && error && <p data-feedback="error" className="form-error" role="alert">{error}</p>}
        {selected === index && result && <div className="memory-source-evidence">
          <header><strong>{evidenceLabel(result)}</strong>{result.state === 'live' && canOpen(source) && <button className="secondary-button" type="button" onClick={() => open(source)}>打开原消息</button>}</header>
          {result.source.kind === 'imported_text' ? <blockquote>{result.source.excerpt}</blockquote> : result.messages.length ? <ol>{result.messages.map(m => <li key={`${m.offset}-${m.messageId}`} className={m.offset === 0 ? 'is-target' : ''}>
            <header><span>{m.authorType === 'user' ? '用户' : m.authorType === 'partner' ? '伙伴' : '系统'}</span><time>{sourceTime(m.occurredAt ?? m.createdAt)}</time></header><p>{m.content}</p>{m.offset === 0 && <small>来源消息</small>}
          </li>)}</ol> : <p className="memory-muted">没有可显示的上下文。</p>}
        </div>}
      </article>;
    })}</div>
  </section>;
}
