import { useEffect, useRef, useState } from 'react';
import { compactActivityTime, conversationPageSchema } from '@kitbox/shared';
import type { ConversationRow } from '@kitbox/shared';

// The list is read when the panel opens and lives only in this component's memory. Handles are
// opaque and short-lived; nothing here is cached, stored or put in the address bar.
export async function fetchConversations(cursor: string | undefined, signal: AbortSignal) {
  const response = await fetch(`/api/conversations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { cache: 'no-store', signal });
  if (!response.ok) throw new Error(response.status === 410 ? 'expired' : 'unavailable');
  return conversationPageSchema.parse(await response.json());
}

type Status = 'loading' | 'ready' | 'failed';

// lastCall: the latest call kept in this browser, pinned above the Hermes list.
export function ConversationPicker({ onSelect, load = fetchConversations, lastCall, onOpenLast }: {
  onSelect: (row: ConversationRow) => void;
  load?: typeof fetchConversations;
  lastCall?: { at: number; complete: boolean };
  onOpenLast?: () => void;
}) {
  const [rows, setRows] = useState<ConversationRow[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [status, setStatus] = useState<Status>('loading');
  const [attempt, setAttempt] = useState(0);
  const lifetime = useRef<AbortController>(null);

  async function read(next: string | undefined, append: boolean) {
    lifetime.current?.abort();
    const controller = lifetime.current = new AbortController();
    setStatus('loading');
    try {
      const page = await load(next, controller.signal);
      if (controller.signal.aborted) return;
      setRows(previous => append ? [...previous, ...page.rows] : page.rows);
      setCursor(page.nextCursor);
      setStatus('ready');
    } catch {
      if (!controller.signal.aborted) setStatus('failed');
    }
  }

  useEffect(() => {
    void read(undefined, false);
    return () => lifetime.current?.abort();
    // Read once per opening, and again on an explicit retry.
  }, [attempt]);

  return <section id="conversations" className="panel-section" aria-labelledby="conversations-title">
    <h2 id="conversations-title" className="sr-only">Conversations</h2>
    <p className="log-note">Local Hermes chats, most recent first. Open one to read it; you can then continue it by voice.</p>
    <div className="log-scroll" role="region" aria-label="Conversation list" tabIndex={0} aria-busy={status === 'loading'}>
      {lastCall && onOpenLast && <ul className="picker" aria-label="Kept in this browser"><li data-last-call="">
        <button onClick={onOpenLast}>
          <span className="picker-title">{lastCall.complete ? 'Last call' : 'Interrupted call'}</span>
          <span className="picker-meta">
            <time dateTime={new Date(lastCall.at).toISOString()}>{compactActivityTime(lastCall.at)}</time>
            <span className="picker-tag">This browser</span>
          </span>
        </button>
      </li></ul>}
      {rows.length > 0 && <ul className="picker">{rows.map(row => <li key={row.handle}>
        <button disabled={row.running} onClick={() => onSelect(row)}>
          <span className="picker-title">{row.title}</span>
          <span className="picker-meta">
            <time dateTime={new Date(row.lastActiveAt).toISOString()}>{compactActivityTime(row.lastActiveAt)}</time>
            {row.fromTalk && <span className="picker-tag">Talk</span>}
            {row.running && <span className="picker-tag">In use</span>}
          </span>
        </button>
      </li>)}</ul>}
      {status === 'loading' && <p className="log-note" role="status">Loading conversations…</p>}
      {status === 'ready' && !rows.length && <p className="log-note">No earlier conversations.</p>}
      {status === 'failed' && <p className="log-note" role="alert">Conversations are unavailable right now.</p>}
      {status === 'failed' && <button className="log-latest" onClick={() => {
        setRows([]);
        setCursor(undefined);
        setAttempt(value => value + 1);
      }}>Try again</button>}
      {status === 'ready' && cursor && <button className="log-latest" onClick={() => void read(cursor, true)}>Show more</button>}
    </div>
  </section>;
}
