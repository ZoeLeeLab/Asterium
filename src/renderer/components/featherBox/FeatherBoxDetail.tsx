import { ArrowLeft, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

interface FeatherBoxDetailProps {
  children: ReactNode;
  busy: boolean;
  onBack: () => void;
}

export function FeatherBoxDetail({ children, busy, onBack }: FeatherBoxDetailProps) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);

  return <section className="feather-box-detail" aria-label="纸笺全文" onKeyDown={event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    if (!busy && !event.nativeEvent.isComposing) onBack();
  }}>
    <div className="feather-box-detail-top">
      <button ref={back} type="button" disabled={busy} onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />返回列表</button>
    </div>
    {children}
  </section>;
}

export function FeatherBoxRemove({ busy, onRemove }: { busy: boolean; onRemove: () => Promise<void> }) {
  const remove = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);

  const cancelRemove = () => {
    setConfirming(false);
    setFailed(false);
    window.requestAnimationFrame(() => remove.current?.focus({ preventScroll: true }));
  };
  const confirmRemove = async () => {
    setFailed(false);
    try { await onRemove(); }
    catch { setFailed(true); }
  };

  return <div className="feather-box-remove-control" onKeyDown={event => {
    if (event.key !== 'Escape' || !confirming) return;
    event.stopPropagation();
    if (!busy && !event.nativeEvent.isComposing) cancelRemove();
  }}>
    <button ref={remove} className="feather-box-remove" type="button" disabled={busy || confirming} onClick={() => setConfirming(true)}>
      <Trash2 size={15} aria-hidden="true" />删除收藏
    </button>
    {confirming && <div className="feather-box-remove-confirmation" role="group" aria-label="确认删除收藏">
      <p>删除这张纸笺及其标注？</p>
      {failed && <p data-feedback="error" className="feather-box-note-error" role="alert">删除未完成，请重试。</p>}
      <div>
        <button type="button" autoFocus disabled={busy} onClick={cancelRemove}>取消</button>
        <button className="feather-box-remove" type="button" disabled={busy} onClick={() => void confirmRemove()}>{busy ? '正在删除…' : '确认删除'}</button>
      </div>
    </div>}
  </div>;
}
