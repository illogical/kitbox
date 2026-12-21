import { Component, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import type { Row, TranscriptLog } from '../transcript';

const labels = { you: 'You · recognized', voice: 'Voice · generated', kit: 'Kit · reply', notice: 'Notice' };
const previewUnits = 280;

function Entry({ row }: { row: Row }) {
  const [expanded, setExpanded] = useState(false);
  const long = row.source === 'kit' && row.text.length > previewUnits;
  const text = long && !expanded ? `${row.text.slice(0, previewUnits).replace(/[\ud800-\udbff]$/, '')}…` : row.text;
  const notes = [row.state === 'interrupted' && 'Interrupted', row.clipped && 'May be shortened',
    row.attention === 'resolved' && 'Resolved'].filter(Boolean).join(' · ');
  return <li data-source={row.source}>
    <h3>{labels[row.source]}</h3>
    {/* Plain text only: model output is never markup, a link or a control. */}
    <p>{text}</p>
    {notes && <small>{notes}</small>}
    {long && <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'Show more'}</button>}
  </li>;
}

function Log({ log }: { log: TranscriptLog }) {
  const { rows, trimmed, earlier } = useStore(log.store);
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [away, setAway] = useState(false);
  // Rows present when the view opens are history, not news.
  const [openedAt] = useState(() => log.store.getState().nextKey);
  const reply = rows.findLast(row => row.source === 'kit' && row.key >= openedAt);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [rows]);

  function onScroll() {
    const element = scroller.current!;
    following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 32;
    setAway(!following.current);
  }

  return <section id="conversation-log" className="log" aria-labelledby="conversation-title">
    <h2 id="conversation-title">Conversation</h2>
    <p className="log-note">Shown during this call only and erased when it ends. Spoken words are recognized or generated and may differ from what was said or heard. Only requests Kit handles are saved in Hermes; other voice talk is not.</p>
    <div className="log-scroll" ref={scroller} onScroll={onScroll} tabIndex={0} role="region" aria-label="Conversation text">
      {earlier.length > 0 && <section aria-labelledby="earlier-title" className="log-section">
        <h3 id="earlier-title" className="log-heading">Earlier in this chat · from Hermes</h3>
        <ol>{earlier.map((message, index) => <li key={index} data-source={message.role === 'kit' ? 'kit' : 'you'} data-earlier="">
          <h3>{message.role === 'kit' ? 'Kit' : 'You'}</h3>
          {/* Plain text only, as for this call's rows. */}
          <p>{message.text}</p>
        </li>)}</ol>
      </section>}
      {earlier.length > 0 && <h3 className="log-heading">This call</h3>}
      {trimmed && <p className="log-note">Earlier text from this call was removed.</p>}
      {rows.length ? <ol>{rows.map(row => <Entry key={row.key} row={row} />)}</ol> : <p className="log-note">Nothing yet.</p>}
    </div>
    {away && <button className="log-latest" onClick={() => {
      following.current = true;
      setAway(false);
      scroller.current!.scrollTop = scroller.current!.scrollHeight;
    }}>Jump to latest</button>}
    {/* Spoken rows are already audible, so only an added written reply is announced. */}
    <p className="sr-only" aria-live="polite">{reply && <span key={reply.key}>Kit reply added to the conversation.</span>}</p>
  </section>;
}

// A rendering failure must leave the call controls working.
export class ConversationLog extends Component<{ log: TranscriptLog }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render(): ReactNode {
    if (this.state.failed) return <section id="conversation-log" className="log"><p className="log-note">Conversation text is unavailable.</p></section>;
    return <Log log={this.props.log} />;
  }
}
