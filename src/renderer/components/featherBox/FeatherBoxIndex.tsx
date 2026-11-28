import { ChevronDown, ChevronRight, Folder, Pencil, Plus, Sparkles, Star, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Avatar } from '../ui/Avatar';

export type FeatherBoxFilter = { kind: 'author' | 'category'; id: string };
export type FeatherBoxAvatar = { src?: string; accent?: string };

interface FeatherBoxIndexProps {
  total: number;
  authors: { id: string; name: string; count: number }[];
  categories: { id: string; name: string; count: number; tone: string }[];
  avatars: Map<string, FeatherBoxAvatar>;
  filter?: FeatherBoxFilter;
  busy: boolean;
  onFilter: (filter?: FeatherBoxFilter) => void;
  onCreate: (name: string) => Promise<boolean>;
  onRename: (categoryId: string, name: string) => Promise<boolean>;
}

export function FeatherBoxIndex({ total, authors, categories, avatars, filter, busy, onFilter, onCreate, onRename }: FeatherBoxIndexProps) {
  const editTrigger = useRef<HTMLButtonElement>(null);
  const [showAuthors, setShowAuthors] = useState(true);
  const [draft, setDraft] = useState<{ categoryId?: string; name: string }>();
  const closeForm = () => {
    setDraft(undefined);
    editTrigger.current?.focus({ preventScroll: true });
  };
  const editor = draft && <form className="feather-box-category-form" onSubmit={async event => {
    event.preventDefault();
    const name = draft.name.trim();
    if (!busy && name && await (draft.categoryId ? onRename(draft.categoryId, name) : onCreate(name))) closeForm();
  }} onKeyDown={event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    if (!busy && !event.nativeEvent.isComposing) closeForm();
  }}>
    <input aria-label={draft.categoryId ? '收藏夹名称' : '分类名称'} placeholder="分类名称" value={draft.name} autoFocus maxLength={32}
      onChange={event => setDraft({ ...draft, name: event.target.value })} />
    <button type="submit" disabled={busy || !draft.name.trim()}>{draft.categoryId ? '保存' : '添加'}</button>
    <button type="button" disabled={busy} aria-label="取消改动" onClick={closeForm}><X size={13} /></button>
  </form>;

  return <nav className="feather-box-index-nav" aria-label="片羽匣分类">
    <button type="button" className="feather-box-filter feather-box-total" aria-pressed={!filter} onClick={() => onFilter()}>
      <Sparkles size={18} aria-hidden="true" /><span>全部片羽</span><span>{total}</span>
    </button>
    {authors.length > 0 && <section className="feather-box-index-section">
      <button className="feather-box-index-heading feather-box-index-toggle" type="button" aria-expanded={showAuthors} onClick={() => setShowAuthors(current => !current)}>
        <Star size={16} aria-hidden="true" /><span>按伙伴查看</span>{showAuthors ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
      </button>
      {showAuthors && authors.map(author => <button key={author.id} type="button" className="feather-box-filter feather-box-author-filter"
        aria-pressed={filter?.kind === 'author' && filter.id === author.id} onClick={() => onFilter({ kind: 'author', id: author.id })}>
        <Avatar name={author.name} src={avatars.get(author.id)?.src} accent={avatars.get(author.id)?.accent} size="sm" />
        <span>{author.name}</span><span>{author.count}</span>
      </button>)}
    </section>}
    <section className="feather-box-index-section">
      <div className="feather-box-index-heading">
        <Star size={16} aria-hidden="true" /><span>自定义收藏匣</span>
        <button className="icon-button" type="button" aria-label="新建分类" aria-disabled={busy} onClick={event => {
          if (!busy) { editTrigger.current = event.currentTarget; setDraft({ name: '' }); }
        }}><Plus size={15} /></button>
      </div>
      {!draft?.categoryId && editor}
      {categories.map(category => <div key={category.id}>
        <div className="feather-box-folder-row">
          <button type="button" className="feather-box-filter feather-box-folder-filter" data-tone={category.tone}
            aria-pressed={filter?.kind === 'category' && filter.id === category.id} onClick={() => onFilter({ kind: 'category', id: category.id })}>
            <Folder size={19} aria-hidden="true" /><span>{category.name}</span><span>{category.count}</span>
          </button>
          <button className="icon-button" type="button" aria-label={`重命名收藏夹 ${category.name}`} title="重命名收藏夹" aria-disabled={busy} onClick={event => {
            if (!busy) { editTrigger.current = event.currentTarget; setDraft({ categoryId: category.id, name: category.name }); }
          }}><Pencil size={13} /></button>
        </div>
        {draft?.categoryId === category.id && editor}
      </div>)}
    </section>
  </nav>;
}
