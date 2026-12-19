import { ChevronRight, Search } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AsteriumFeatherBoxApi, FeatherBoxCategorization, FeatherBoxSnapshot } from '../../../shared/featherBox';
import { usePrototype } from '../../app/PrototypeProvider';
import { ASTERIUM_LOGO_DATA_URL } from '../../assets/asteriumLogoData';
import { FeatherBoxPaper, type FeatherBoxPattern } from './FeatherBoxPaper';
import { FeatherBoxIndex, type FeatherBoxFilter } from './FeatherBoxIndex';
import { FeatherBoxDetail } from './FeatherBoxDetail';
import { Modal } from '../ui/Modal';
import '../../styles/feather-box.css';

const folderTones = ['rose', 'lavender', 'sage', 'peach'];
const featherBoxPatterns: readonly FeatherBoxPattern[] = ['garden', 'flowers', 'moon'];

export function FeatherBoxLauncher({ onOpen }: { onOpen: () => void }) {
  return <button className="feather-box-launcher" type="button" aria-haspopup="dialog" onClick={onOpen}>
    <span className="feather-box-launcher-quill" aria-hidden="true" />
    <span>片羽匣</span>
    <ChevronRight size={16} aria-hidden="true" />
  </button>;
}

export function FeatherBoxModal({ bridge, revision, onClose }: { bridge: AsteriumFeatherBoxApi; revision: number; onClose: () => void }) {
  const { state } = usePrototype();
  const readingPane = useRef<HTMLDivElement>(null);
  const writing = useRef(false);
  const listScroll = useRef(0);
  const returnEntry = useRef<string>(undefined);
  const [snapshot, setSnapshot] = useState<FeatherBoxSnapshot>();
  const [readFailed, setReadFailed] = useState(false);
  const [filter, setFilter] = useState<FeatherBoxFilter>();
  const [query, setQuery] = useState('');
  const [openEntryId, setOpenEntryId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [categoryError, setCategoryError] = useState('');

  useEffect(() => {
    let active = true;
    void bridge.list().then(value => {
      if (!active) return;
      setSnapshot(value);
      setReadFailed(false);
    }, () => { if (active) setReadFailed(true); });
    return () => { active = false; };
  }, [bridge, revision]);
  useLayoutEffect(() => {
    const pane = readingPane.current;
    if (!pane) return;
    if (openEntryId) pane.scrollTop = 0;
    else if (returnEntry.current) {
      const trigger = pane.querySelector<HTMLElement>(`[data-feather-box-entry="${CSS.escape(returnEntry.current)}"]`);
      returnEntry.current = undefined;
      pane.scrollTop = listScroll.current;
      (trigger ?? pane).focus({ preventScroll: true });
    }
  }, [openEntryId]);

  const avatars = new Map(state.partners.map(partner => [partner.id, { src: partner.publicIdentity.avatarDataUrl, accent: partner.accent }]));
  avatars.set(state.userProfile.id, { src: state.userProfile.avatarDataUrl ?? ASTERIUM_LOGO_DATA_URL, accent: '#91a9cf' });
  const categoryCounts = new Map<string, number>();
  const authors = new Map<string, { id: string; name: string; count: number }>();
  for (const { author, categoryId } of snapshot?.entries ?? []) {
    if (categoryId) categoryCounts.set(categoryId, (categoryCounts.get(categoryId) ?? 0) + 1);
    if (!author) continue;
    const existing = authors.get(author.id);
    if (existing) existing.count += 1;
    else authors.set(author.id, { ...author, count: 1 });
  }
  const categories = snapshot?.categories.map((category, index) => ({ ...category,
    count: categoryCounts.get(category.id) ?? 0, tone: folderTones[index % folderTones.length],
  })) ?? [];
  const needle = query.trim().normalize('NFKC').toLocaleLowerCase();
  const visibleEntries = snapshot?.entries.filter(entry => {
    const matchesFilter = !filter || (filter.kind === 'author' ? entry.author?.id : entry.categoryId) === filter.id;
    return matchesFilter && (!needle || [entry.text, entry.note, entry.author?.name].some(value => value?.normalize('NFKC').toLocaleLowerCase().includes(needle)));
  });
  const openEntry = snapshot?.entries.find(entry => entry.id === openEntryId);
  const patterns = new Map(snapshot?.entries.map((entry, index) => [entry.id, featherBoxPatterns[index % featherBoxPatterns.length]]));

  const browse = () => {
    setOpenEntryId(undefined);
    readingPane.current?.scrollTo(0, 0);
  };
  const openPaper = (entryId: string) => {
    listScroll.current = readingPane.current?.scrollTop ?? 0;
    setOpenEntryId(entryId);
  };
  const closePaper = () => {
    returnEntry.current = openEntryId;
    setOpenEntryId(undefined);
  };
  const saveChange = async (commit: () => Promise<FeatherBoxSnapshot>) => {
    if (writing.current) throw new Error('FEATHER_BOX_BUSY');
    writing.current = true;
    setBusy(true);
    try { setSnapshot(await commit()); }
    finally { writing.current = false; setBusy(false); }
  };
  const categorize = async (input: FeatherBoxCategorization) => {
    setCategoryError('');
    try {
      await saveChange(() => bridge.categorize(input));
      return true;
    } catch (error) {
      setCategoryError(String(error).includes('FEATHER_BOX_CATEGORY_EXISTS') ? '已有同名分类。' : '分类未保存，请重试。');
      return false;
    }
  };
  const assignCategory = (entryId: string, categoryId: string | null) => void categorize({ kind: 'assign', entryId, categoryId });
  const updateNote = (entryId: string, note: string) => saveChange(() => bridge.updateNote({ entryId, note }));

  return <div className="feather-box-modal">
    <Modal title="片羽匣" size="lg" onClose={onClose} initialFocusRef={readingPane}>
      <div className="feather-box-interior">
        <div className="feather-box-window-motifs" aria-hidden="true" />
        <div className="feather-box-index-paper" aria-hidden="true"><span /></div>
        <div className="feather-box-index">
          {snapshot && !readFailed && <>
            <FeatherBoxIndex total={snapshot.entries.length} avatars={avatars} authors={[...authors.values()]} categories={categories}
              filter={filter} busy={busy} onFilter={next => { setFilter(next); browse(); }}
              onCreate={name => categorize({ kind: 'create', name })}
              onRename={(categoryId, name) => categorize({ kind: 'rename', categoryId, name })} />
            <label className="feather-box-search"><Search size={16} aria-hidden="true" />
              <input type="search" aria-label="搜索片羽" placeholder="搜索片羽" value={query}
                onChange={event => { setQuery(event.target.value); browse(); }} onKeyDown={event => {
                  if (event.key !== 'Escape' || (!query && !event.nativeEvent.isComposing)) return;
                  event.stopPropagation();
                  if (!event.nativeEvent.isComposing) { setQuery(''); browse(); }
                }} />
            </label>
          </>}
        </div>
        <div ref={readingPane} className="feather-box-scroll" role="region" aria-label="收藏的文字" tabIndex={0} onKeyDown={event => {
          if (event.key === 'Escape' && openEntry) {
            event.stopPropagation();
            if (!busy && !event.nativeEvent.isComposing) closePaper();
          }
        }}>
          {categoryError && <p data-feedback="error" className="feather-box-category-error" role="alert">{categoryError}</p>}
          {readFailed ? <p data-feedback="error" className="feather-box-empty" role="alert">片羽匣暂时打不开，请关闭后重试。</p>
            : !snapshot || !visibleEntries ? <p className="feather-box-empty" role="status">正在打开片羽匣…</p>
            : openEntry ? <FeatherBoxDetail key={openEntry.id} busy={busy} onBack={closePaper}>
              <FeatherBoxPaper entry={openEntry} avatar={openEntry.author && avatars.get(openEntry.author.id)}
                categories={categories} busy={busy} pattern={patterns.get(openEntry.id) ?? 'garden'} onAssign={assignCategory} onNote={updateNote}
                onRemove={async () => {
                  await saveChange(() => bridge.removeEntry({ entryId: openEntry.id }));
                  closePaper();
                }} />
            </FeatherBoxDetail>
            : visibleEntries.length === 0 ? <p className="feather-box-empty">{needle ? '没有找到符合搜索的纸笺。' : filter ? '这里还没有纸笺。' : '还没有收藏。遇到想留的一句，点一下「收藏」。'}</p>
            : <ul className="feather-box-papers">{visibleEntries.map(entry => <FeatherBoxPaper key={entry.id} entry={entry}
              avatar={entry.author && avatars.get(entry.author.id)} categories={categories} busy={busy} pattern={patterns.get(entry.id) ?? 'garden'}
              onAssign={assignCategory} onNote={updateNote} onOpen={openPaper} />)}</ul>}
        </div>
      </div>
    </Modal>
  </div>;
}
