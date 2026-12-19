import { Feather, Pencil } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { FEATHER_BOX_NOTE_LIMIT } from '../../../shared/featherBox';

interface FeatherBoxNoteProps {
  note?: string;
  busy: boolean;
  onSave: (note: string) => Promise<void>;
}

export function FeatherBoxNote({ note, busy, onSave }: FeatherBoxNoteProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState(false);

  const closeEditor = () => {
    setDraft(undefined);
    setError(false);
    window.requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draft === undefined || busy) return;
    setError(false);
    try {
      await onSave(draft);
      closeEditor();
    } catch {
      setError(true);
    }
  };

  if (draft !== undefined) return <form className="feather-box-note feather-box-note-editor" onSubmit={save} onKeyDown={event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    if (!busy && !event.nativeEvent.isComposing) closeEditor();
  }}>
    <label><span><Feather size={15} aria-hidden="true" />我的标注</span>
      <textarea autoFocus aria-label="我的标注" value={draft} maxLength={FEATHER_BOX_NOTE_LIMIT} rows={2} disabled={busy}
        onChange={event => setDraft(event.target.value)} />
    </label>
    {error && <p data-feedback="error" className="feather-box-note-error" role="alert">标注保存失败，请重试。</p>}
    <div className="feather-box-note-actions">
      <button type="button" disabled={busy} onClick={closeEditor}>取消</button>
      <button type="submit" disabled={busy}>{busy ? '正在保存…' : '保存标注'}</button>
    </div>
  </form>;

  return <div className="feather-box-note">
    {note ? <div className="feather-box-note-read">
      <Feather size={15} aria-hidden="true" />
      <p><strong>我的标注</strong><span>{note}</span></p>
      <button ref={trigger} className="icon-button" type="button" aria-label="编辑标注" title="编辑标注" disabled={busy} onClick={() => setDraft(note)}><Pencil size={14} /></button>
    </div> : <button ref={trigger} className="feather-box-note-add" type="button" disabled={busy} onClick={() => setDraft('')}>
      <Feather size={15} aria-hidden="true" />添加标注
    </button>}
  </div>;
}
