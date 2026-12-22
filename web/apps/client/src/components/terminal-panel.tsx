// The bottom terminal: every chat's tool calls as Kit runs them, plus presence changes and Talk's own
// calls. A tool call is one line that settles in place. Newest at the bottom; it follows the tail
// until the owner scrolls up. The presence area already announces what matters, so nothing here is
// a live region, and every label is plain text, never markup.
import { Component, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { useStore } from 'zustand';
import { AlertTriangle, CheckCheck, ChevronDown, CircleHelp, Phone, SquareTerminal } from 'lucide-react';
import type { ActivityLine, ActivityLog } from '../activity';
import { clock } from '../work-view';
import { compactDuration } from '../status/model';
import { Glyph, SourceChip, StepMark } from './status/parts';

const stepTime = (ms: number) => ms < 1000 ? '<1s' : compactDuration(ms);

function useTicking(running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

function Mark({ line }: { line: ActivityLine }) {
  if (line.status === 'waiting') return <span className="t-wait" role="img" aria-label="waiting">!</span>;
  if (line.status === 'unknown') return <CircleHelp className="mark unknown" width={15} height={15} role="img" aria-label="status unknown" />;
  if (line.status) return <StepMark status={line.status} />;
  if (line.kind === 'call') return <Phone className="mark" width={14} height={14} aria-hidden="true" />;
  if (line.kind === 'done') return <CheckCheck className="mark done" width={15} height={15} aria-hidden="true" />;
  if (line.kind === 'problem') return <AlertTriangle className="mark failed" width={14} height={14} aria-hidden="true" />;
  return <i className="t-dot" aria-hidden="true" />;
}

function Row({ line, now, longest }: { line: ActivityLine; now: number; longest: number }) {
  const time = <time dateTime={new Date(line.at).toISOString()}>{clock(line.at)}</time>;
  if (line.kind === 'run') return <li data-kind="run">
    {time}<SourceChip source={line.source} /><span className="t-title">{line.text}</span>
    {line.detail && <small className="t-model">{line.detail}</small>}
  </li>;
  const step = line.kind === 'step';
  const ms = (line.endedAt ?? now) - line.at;
  return <li data-kind={line.kind} data-status={line.status} data-helper={line.helper || undefined}>
    {time}
    <Mark line={line} />
    {step ? <Glyph category={line.glyph ?? 'generic'} size={13} /> : <span />}
    <span className="t-label">{line.helper && <em>Helper </em>}{line.text}</span>
    {step && line.status !== 'unknown' ? <span className="t-dur num">
      <i style={{ width: `${Math.min(100, ms / longest * 100)}%` }} />{stepTime(ms)}
    </span> : step ? <span className="t-dur num">unknown</span> : <span />}
  </li>;
}

// When steps of different chats interleave, a quiet line says whose the next steps are.
function Continued({ head }: { head: ActivityLine }) {
  return <li data-kind="run" data-cont=""><span /><SourceChip source={head.source} /><span className="t-title">{head.text}</span></li>;
}

function Panel({ log, onHide, onResize, height }: {
  log: ActivityLog; onHide?: () => void; onResize?: (height: number, done: boolean) => void; height?: number;
}) {
  const { lines, trimmed } = useStore(log.store);
  const scroller = useRef<HTMLOListElement>(null);
  const following = useRef(true);
  const [away, setAway] = useState(false);
  const running = lines.filter(line => line.status === 'running').length;
  const now = useTicking(running > 0 || lines.some(line => line.status === 'waiting'));

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [lines]);

  function onScroll() {
    const element = scroller.current!;
    following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 32;
    setAway(!following.current);
  }

  // The bar scale is per chat: its slowest step fills the bar.
  const heads = new Map<string, ActivityLine>();
  const longest = new Map<string, number>();
  for (const line of lines) {
    if (line.kind === 'run' && line.run) heads.set(line.run, line);
    if (line.kind === 'step') {
      const group = line.run ?? 'talk';
      longest.set(group, Math.max(longest.get(group) ?? 1000, (line.endedAt ?? now) - line.at));
    }
  }
  const rows: ReactNode[] = [];
  let group: string | undefined;
  for (const line of lines) {
    if (line.run && line.kind !== 'run' && line.run !== group && heads.has(line.run)) rows.push(<Continued key={`c${line.key}`} head={heads.get(line.run)!} />);
    if (line.kind === 'run' || line.run) group = line.run;
    else group = undefined;
    rows.push(<Row key={line.key} line={line} now={now} longest={longest.get(line.run ?? 'talk') ?? 1000} />);
  }

  // Resizing: drag the top edge, or focus it and use the arrow keys.
  const drag = useRef<{ y: number; height: number }>(null);
  const section = useRef<HTMLElement>(null);
  const current = () => height ?? section.current?.offsetHeight ?? 240;
  function down(event: PointerEvent) {
    if (!onResize) return;
    drag.current = { y: event.clientY, height: current() };
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    if (drag.current) onResize?.(drag.current.height + drag.current.y - event.clientY, false);
  }
  function up(event: PointerEvent) {
    if (!drag.current) return;
    onResize?.(drag.current.height + drag.current.y - event.clientY, true);
    drag.current = null;
  }
  function key(event: KeyboardEvent) {
    const step = { ArrowUp: 24, ArrowDown: -24, PageUp: 120, PageDown: -120 }[event.key];
    if (step === undefined || !onResize) return;
    event.preventDefault();
    onResize(current() + step, true);
  }

  return <section className="term" aria-labelledby="term-title" ref={section}>
    {onResize && <div className="term-grip" role="separator" aria-orientation="horizontal" aria-label="Resize Tools"
      aria-valuenow={Math.round(current())} tabIndex={0} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} />}
    <div className="term-bar">
      <h2 id="term-title"><SquareTerminal width={15} height={15} aria-hidden="true" />Tools</h2>
      {running > 0 && <span className="term-live num"><span className="spin" aria-hidden="true" />{running} running</span>}
      <span className="term-note">Seen in this tab; never saved.</span>
      <button className="term-action" disabled={!lines.length} onClick={() => { log.clear(); following.current = true; setAway(false); }}>Clear</button>
      {onHide && <button className="term-action icon" aria-label="Collapse Tools" onClick={onHide}><ChevronDown width={16} height={16} aria-hidden="true" /></button>}
    </div>
    <ol className="term-log" ref={scroller} onScroll={onScroll} tabIndex={0} aria-label="Activity log">
      {trimmed && <li className="term-empty">Older lines were removed.</li>}
      {lines.length ? rows : <li className="term-empty">Kit’s tool calls from every chat appear here as they run.</li>}
    </ol>
    {away && <button className="term-latest" onClick={() => {
      following.current = true;
      setAway(false);
      scroller.current!.scrollTop = scroller.current!.scrollHeight;
    }}>Jump to latest</button>}
  </section>;
}

// A rendering failure must leave the call controls working.
export class TerminalPanel extends Component<Parameters<typeof Panel>[0], { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render(): ReactNode {
    if (this.state.failed) return <section className="term"><p className="term-empty">Tools are unavailable.</p></section>;
    return <Panel {...this.props} />;
  }
}
