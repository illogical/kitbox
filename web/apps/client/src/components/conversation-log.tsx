import { Component, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { ArrowLeft } from 'lucide-react';
import { compactActivityTime } from '@kitbox/shared';
import type { Row, Transcript, TranscriptLog } from '../transcript';
import { stepCount, workHeading, workTimes } from '../work-view';

const labels = { you: 'You · recognized', voice: 'Voice · generated', kit: 'Kit · reply', notice: 'Notice', work: 'Work' };
const previewUnits = 280;

// The clock is local to the row. Nothing announces it, so it ticking never reaches a screen reader.
function useNow(running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

// One grouped row per Hermes request: live while it runs, a short outcome line afterwards.
function Work({ row, callEnded }: { row: Row; callEnded?: number }) {
  const work = row.work!;
  const now = useNow(!work.outcome && callEnded === undefined);
  const unknown = !work.outcome && callEnded !== undefined;
  // Steps start open. Only the owner's own choice closes them, and it holds as new steps arrive.
  const [collapsed, setCollapsed] = useState(false);
  const listId = `work-steps-${row.key}`;
  return <li data-source="work" data-outcome={work.outcome ?? (unknown ? 'unknown' : 'running')}>
    <h3>{labels.work}</h3>
    {/* Plain text only: a step label is never markup. */}
    <p>{workHeading(work, now, callEnded)}</p>
    <small>{workTimes(work)}</small>
    {work.steps.length > 0 && <>
      <button className="work-toggle" aria-expanded={!collapsed} aria-controls={listId} onClick={() => setCollapsed(!collapsed)}>
        {collapsed ? 'Show' : 'Hide'} {stepCount(work.steps.length)}
      </button>
      <ol id={listId} hidden={collapsed}>{work.steps.map((step, index) => <li key={index} data-done={step.done || undefined}>
        <span aria-hidden="true">{step.done ? '✓' : unknown ? '?' : '…'}</span> {step.kind === 'agent' ? 'Agent' : 'Tool'} · {step.label}
      </li>)}</ol>
    </>}
  </li>;
}

function Entry({ row, callEnded }: { row: Row; callEnded?: number }) {
  if (row.work) return <Work row={row} callEnded={callEnded} />;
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

// How full the handoff to Kit is: what a request sent now would carry. Colour is never the only
// cue, and no percentage is shown or announced; the count is a rough estimate.
export const meterLevel = (fraction: number) => fraction > .9 ? 'full' : fraction > .75 ? 'filling' : 'ok';
const meterWords = { ok: '', filling: 'Getting full', full: 'Full — older talk is being dropped' };

function HandoffMeter({ fraction }: { fraction: number }) {
  const level = meterLevel(fraction);
  return <div className="handoff" data-level={level}>
    <div role="meter" aria-label="Handoff to Kit" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}
      aria-valuetext={meterWords[level] || 'Room to spare'} className="handoff-track">
      <span className="handoff-fill" style={{ inlineSize: `${Math.round(fraction * 100)}%` }} />
    </div>
    <p className="handoff-label" aria-hidden="true"><span>Handoff to Kit</span>{meterWords[level] && <span>{meterWords[level]}</span>}</p>
  </div>;
}

function endedTitle(ended: NonNullable<Transcript['ended']>) {
  return `${ended.complete ? 'Ended call' : 'Interrupted call'} · ${compactActivityTime(ended.at)}`;
}

export interface EndedActions { onBack: () => void; onClear: () => void }

function Log({ log, ended: actions }: { log: TranscriptLog; ended?: EndedActions }) {
  const { rows, trimmed, earlier, window, ended } = useStore(log.store);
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

  return <section id="conversation-log" className="panel-section" aria-labelledby="conversation-title">
    {ended && actions ? <div className="reader-head">
      <button className="back" aria-label="Back to conversations" onClick={actions.onBack}><ArrowLeft aria-hidden="true" /></button>
      <div><h2 id="conversation-title" className="reader-title">{endedTitle(ended)}</h2></div>
      <button className="log-clear" onClick={actions.onClear}>Clear call</button>
    </div> : <h2 id="conversation-title" className="sr-only">Conversation</h2>}
    <p className="log-note">{ended
      ? `${ended.complete ? '' : 'This call was saved before it ended. '}Kept in this browser only, until your next call, Clear or 30 days. Hermes keeps only the requests Kit handled; open the chat in Conversations for its saved text.`
      : 'Kept in this browser after the call ends, until your next call, Clear or 30 days. Spoken words are recognized or generated and may differ from what was said or heard. Only requests Kit handles are saved in Hermes; other voice talk is not.'}</p>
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
      {rows.length ? <ol>{rows.map(row => <Entry key={row.key} row={row} callEnded={ended?.at} />)}</ol> : <p className="log-note">Nothing yet.</p>}
    </div>
    {away && <button className="log-latest" onClick={() => {
      following.current = true;
      setAway(false);
      scroller.current!.scrollTop = scroller.current!.scrollHeight;
    }}>Jump to latest</button>}
    {window !== undefined && <HandoffMeter fraction={window} />}
    {/* Spoken rows are already audible, so only an added written reply is announced. */}
    <p className="sr-only" aria-live="polite">{reply && <span key={reply.key}>Kit reply added to the conversation.</span>}</p>
  </section>;
}

// A rendering failure must leave the call controls working.
export class ConversationLog extends Component<{ log: TranscriptLog; ended?: EndedActions }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render(): ReactNode {
    if (this.state.failed) return <section id="conversation-log" className="panel-section"><p className="log-note">Conversation text is unavailable.</p></section>;
    return <Log log={this.props.log} ended={this.props.ended} />;
  }
}
