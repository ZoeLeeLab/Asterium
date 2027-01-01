import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { loadCreationProgress } from '../../../app/creationProgress';
import { CreationScene, Drawing } from './CreationScene';
import { initialProgress, interact, parseCreation, responseText, validProgress, type Creation, type Paper, type Progress } from './creationSpec';
import './creation.css';

interface Props { scope: string; slot: number; source: string; fallback: ReactNode }

export function PartnerCreation({ scope, slot, source, fallback }: Props) {
  const card = useMemo(() => parseCreation(source), [source]);
  if (!card) return <details className="creation-invalid"><summary>这张卡片没能显示，查看原文</summary>{fallback}</details>;
  return <div className="partner-creation">
    {card.blocks.map((block, i) => 'columns' in block
      ? <div className="creation-columns" key={i}>{block.columns.map((paper,j) => <Note key={j} paper={paper} />)}</div>
      : <Note key={i} paper={block} />)}
    {(card.title || card.text || card.scene || card.art || card.meters.length || card.buttons.length) &&
      <Activity key={JSON.stringify([scope, slot, source])} card={card} scope={scope} slot={slot} source={source} />}
  </div>;
}

function Note({ paper }: { paper: Paper }) {
  return <div className={`creation-note creation-note--${paper.shape ?? 'bubble'}`} style={{
    backgroundColor: paper.bg, color: paper.ink ?? (paper.bg ? '#344267' : undefined),
    borderColor: paper.border, textAlign: paper.align,
  }}>
    {paper.icon && <span className="creation-stamp">{paper.icon}</span>}
    <div>{paper.art && <Drawing paths={paper.art} />}{paper.title && <strong>{paper.title}</strong>}{paper.text}{paper.sign && <small>{paper.sign}</small>}</div>
  </div>;
}

function Activity({ card, scope, slot, source }: Omit<Props, 'fallback'> & {card: Creation}) {
  const [progress, setProgress] = useState(() => initialProgress(card));
  const [status, setStatus] = useState<'opening' | 'ready' | 'temporary'>(card.buttons.length ? 'opening' : 'ready');
  const save = useRef<Awaited<ReturnType<typeof loadCreationProgress>>['save']>(undefined);
  useEffect(() => {
    if (!card.buttons.length) return;
    let disposed = false;
    void loadCreationProgress(scope, slot, source).then(result => {
      if (disposed) return;
      save.current = result.save;
      if (validProgress(card, result.saved)) setProgress(result.saved);
      setStatus('ready');
    }).catch(() => { if (!disposed) setStatus('temporary'); });
    return () => { disposed = true; };
  }, [scope, slot, source, card]);

  function update(next: Progress) {
    setProgress(next);
    void save.current?.(next).catch(() => setStatus('temporary'));
  }
  const text = responseText(card, progress);
  const icon = card.buttons[progress.last]?.icon ?? card.icon;
  return <section className="creation-activity" aria-label={card.title || '互动卡片'}>
    <CreationScene key={progress.counts.join('-')} card={card} happy={progress.last !== -1} />
    <div className="creation-info">
      {(card.title || icon || !!card.buttons.length) && <div className="creation-heading">
        <strong>{icon && <span>{icon} </span>}{card.title}</strong>
        {!!card.buttons.length && <button type="button" disabled={progress.last < 0 || status === 'opening'} title="重新开始" aria-label="重新开始" onClick={() => update(initialProgress(card))}><RotateCcw size={14} /></button>}
      </div>}
      <div aria-live="polite" className="creation-response">{text}</div>
      {!!card.meters.length && <div className="creation-meters">{card.meters.map((m,i) =>
        <div key={i}><div>{m.name}<span>{progress.values[i]}/100</span></div>
          <div role="meter" aria-label={m.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.values[i]}>
            <div style={{ width: progress.values[i] + '%', backgroundColor: m.color }} />
          </div>
        </div>)}</div>}
      {!!card.buttons.length && <div className="creation-options">{card.buttons.map((b,i) =>
        <button type="button" key={i} disabled={status === 'opening'} onClick={() => update(interact(card, progress, i))}>{b.label}</button>)}</div>}
      {status === 'temporary' && <small role="status">进度暂时无法保存，离开后可能重置。</small>}
    </div>
  </section>;
}
