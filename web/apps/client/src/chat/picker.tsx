// The conversation picker. It slides down from the title and leaves the chat showing below, so arrow keys can
// look through chats. On a phone it fills the page and a tap opens one. Titles are never cut short.
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Check, LoaderCircle, Search, SquarePen, X } from 'lucide-react';
import { chatPageSchema, compactActivityTime } from '@kitbox/shared';
import type { ChatRow, ChatSource } from '@kitbox/shared';

export const sourceNames: Record<ChatSource, string> = { kitbox: 'KitBox', web: 'Web', discord: 'Discord', desktop: 'Desktop', terminal: 'Terminal', local: 'Local' };
const previewDelay = 180;

async function load(cursor: string | undefined, signal: AbortSignal) {
  const response = await fetch(`/api/chat/conversations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { cache: 'no-store', signal });
  if (!response.ok) throw new Error('unavailable');
  return chatPageSchema.parse(await response.json());
}

export function matching(rows: ChatRow[], text: string, source: ChatSource | 'all') {
  const words = text.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(row => (source === 'all' || row.source === source) && words.every(word => row.title.toLocaleLowerCase().includes(word)));
}

export function ChatPicker({ current, working, full, coarse, onView, onClose, onCancel, onNew }: {
  current?: string; working?: string; full: boolean; coarse: boolean;
  onView: (ref: string) => void; onClose: () => void; onCancel: () => void; onNew: () => void;
}) {
  const [text, setText] = useState('');
  const [source, setSource] = useState<ChatSource | 'all'>('all');
  const [active, setActive] = useState(current);
  const list = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const query = useInfiniteQuery({ queryKey: ['chat-list'], staleTime: 20_000, gcTime: 5 * 60_000, initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => load(pageParam, signal), getNextPageParam: page => page.nextCursor });
  const seen = new Set<string>();
  const rows = (query.data?.pages ?? []).flatMap(page => page.rows).filter(row => !seen.has(row.ref) && seen.add(row.ref));
  const shown = matching(rows, text, source);
  const sources = [...new Set(rows.map(row => row.source))];
  const at = shown.findIndex(row => row.ref === active);

  useEffect(() => {
    (coarse ? list.current : search.current)?.focus({ preventScroll: true });
    return () => clearTimeout(timer.current);
  }, []);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active, rows.length]);

  function move(to: number) {
    const row = shown[Math.max(0, Math.min(shown.length - 1, to))];
    if (!row) return;
    setActive(row.ref);
    clearTimeout(timer.current);
    // On a phone there is nothing to preview it in.
    if (!full) timer.current = setTimeout(() => onView(row.ref), previewDelay);
  }
  function choose(row: ChatRow) {
    clearTimeout(timer.current);
    setActive(row.ref);
    onView(row.ref);
    if (full) onClose();
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); clearTimeout(timer.current); return onCancel(); }
    if (event.nativeEvent.isComposing || event.target instanceof HTMLSelectElement || event.target instanceof HTMLButtonElement) return;
    const steps: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at < 0 ? shown.length - 1 : at - 1, PageDown: at + 6, PageUp: at - 6 };
    if (event.key in steps) { event.preventDefault(); return move(steps[event.key]!); }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const row = shown[at] ?? (text ? shown[0] : undefined);
    if (row && row.ref !== current) { clearTimeout(timer.current); onView(row.ref); }
    onClose();
  }
  return <section className="chat-picker" id="chat-picker" data-picker="" data-full={full || undefined} aria-label="Conversations" onKeyDown={onKey}>
    <div className="picker-bar">
      <label className="picker-search"><Search size={16} aria-hidden="true" />
        <input ref={search} type="search" value={text} onChange={event => setText(event.target.value)} placeholder="Find by title" aria-label="Find a chat by title"
          role="combobox" aria-expanded="true" aria-controls="chat-rows" aria-activedescendant={at >= 0 ? `chat-row-${at}` : undefined} autoComplete="off" /></label>
      <select aria-label="Source" value={source} onChange={event => setSource(event.target.value as typeof source)}>
        <option value="all">All sources</option>
        {sources.map(name => <option key={name} value={name}>{sourceNames[name]}</option>)}
      </select>
      <button type="button" className="picker-button" onClick={onNew}><SquarePen size={16} aria-hidden="true" /><span>New chat</span></button>
      <button type="button" className="picker-button icon" aria-label="Close conversations" onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </div>
    <div className="picker-list">
      <ul ref={list} id="chat-rows" role="listbox" aria-label="Chats" tabIndex={0}>
        {shown.map((row, index) => <li key={row.ref} id={`chat-row-${index}`} role="option" aria-selected={row.ref === active} onClick={() => choose(row)}
          onDoubleClick={() => onClose()}>
          <span className="row-mark" aria-hidden="true">{row.ref === working || row.running ? <LoaderCircle className="turning" size={15} /> : row.ref === current ? <Check size={15} /> : null}</span>
          <span className="row-title">{row.title}</span>
          <span className="source" data-source={row.source}>{sourceNames[row.source]}</span>
          <time dateTime={new Date(row.lastActiveAt).toISOString()}>{row.ref === working || row.running ? 'Working' : compactActivityTime(row.lastActiveAt)}</time>
        </li>)}
      </ul>
      {query.isPending && <p className="picker-note" role="status">Loading chats…</p>}
      {query.isError && <p className="picker-note" role="alert">Chats are unavailable right now. <button type="button" onClick={() => void query.refetch()}>Try again</button></p>}
      {query.isSuccess && !shown.length && <p className="picker-note">{text || source !== 'all' ? `No match in the ${rows.length} most recent chats.` : 'No earlier chats.'}</p>}
      {query.hasNextPage && <button type="button" className="more" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? 'Loading…' : 'Show older chats'}</button>}
    </div>
  </section>;
}
