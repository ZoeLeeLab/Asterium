import { ChevronDown, ChevronRight, Feather, Folder } from 'lucide-react';
import type { FeatherBoxCategory, FeatherBoxEntry } from '../../../shared/featherBox';
import { Avatar } from '../ui/Avatar';
import { FeatherBoxNote } from './FeatherBoxNote';
import { FeatherBoxRemove } from './FeatherBoxDetail';

export type FeatherBoxPattern = 'garden' | 'flowers' | 'moon';

interface FeatherBoxPaperProps {
  entry: FeatherBoxEntry;
  avatar?: { src?: string; accent?: string };
  categories: (FeatherBoxCategory & { tone: string })[];
  busy: boolean;
  pattern: FeatherBoxPattern;
  onAssign: (entryId: string, categoryId: string | null) => void;
  onNote: (entryId: string, note: string) => Promise<void>;
  onOpen?: (entryId: string) => void;
  onRemove?: () => Promise<void>;
}

const dateFormat = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

export function FeatherBoxPaper({ entry, avatar, categories, busy, pattern, onAssign, onNote, onOpen, onRemove }: FeatherBoxPaperProps) {
  const tone = categories.find(category => category.id === entry.categoryId)?.tone;
  const hasQuotes = /^[「“『].*[」”』]$/s.test(entry.text.trim());
  const PaperTag = onOpen ? 'li' : 'article';
  return <PaperTag className="feather-box-paper" data-pattern={pattern}>
    <div className="feather-box-paper-frame" aria-hidden="true" />
    <div className="feather-box-paper-quill" aria-hidden="true" />
    <div className="feather-box-avatar">
      {entry.author ? <Avatar name={entry.author.name} src={avatar?.src} accent={avatar?.accent} size="lg" />
        : <Feather size={25} strokeWidth={1.2} aria-hidden="true" />}
    </div>
    <div className="feather-box-paper-body">
      <div className="feather-box-paper-header">
        <div className="feather-box-byline">
          {entry.author && <strong>{entry.author.name}</strong>}
          {entry.savedAt && <time dateTime={entry.savedAt} title="收藏时间">{dateFormat.format(new Date(entry.savedAt))}</time>}
        </div>
        <div className="feather-box-paper-controls">
          <label className="feather-box-category-chip" data-tone={tone}>
            <Folder size={15} aria-hidden="true" />
            <select aria-label="纸笺分类" value={entry.categoryId ?? ''} disabled={busy} onChange={event => onAssign(entry.id, event.target.value || null)}>
              <option value="">未分类</option>
              {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </label>
          {onRemove && <FeatherBoxRemove busy={busy} onRemove={onRemove} />}
        </div>
      </div>
      {onOpen ? <button type="button" className="feather-box-paper-open" data-feather-box-entry={entry.id}
        aria-label={`打开纸笺 ${entry.text.trim().replace(/\s+/g, ' ').slice(0, 42)}`} title="打开全文" disabled={busy} onClick={() => onOpen(entry.id)}>
        <span className="feather-box-paper-text" data-quote-marks={!hasQuotes}>{entry.text}</span><ChevronRight size={17} aria-hidden="true" />
      </button> : <p className="feather-box-paper-text" data-quote-marks={!hasQuotes}>{entry.text}</p>}
    </div>
    <FeatherBoxNote note={entry.note} busy={busy} onSave={note => onNote(entry.id, note)} />
  </PaperTag>;
}
