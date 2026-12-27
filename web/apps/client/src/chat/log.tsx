// The conversation. Things are only ever added at its end, in the order they happened, and a step settles in
// its own fixed-height line, so nothing above the end moves. It follows new text only from the bottom.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowDown, CircleStop, Square, TriangleAlert } from 'lucide-react';
import type { ChatEntry } from '@kitbox/shared';
import { compactDuration } from '../status/model';
import { Glyph, StepMark } from '../components/status/parts';
import type { ChatView } from './client';
import { CopyButton, Reply } from './markdown';

type Step = Extract<ChatEntry, { kind: 'step' }>;
type Block = { kind: 'steps'; id: string; steps: Step[] } | Exclude<ChatEntry, Step>;
export function blocksOf(entries: ChatEntry[]): Block[] {
  const blocks: Block[] = [];
  for (const entry of entries) {
    const last = blocks.at(-1);
    if (entry.kind !== 'step') blocks.push(entry);
    else if (last?.kind === 'steps') last.steps.push(entry);
    else blocks.push({ kind: 'steps', id: `g-${entry.id}`, steps: [entry] });
  }
  return blocks;
}

const shortLines = 12;
const shortLength = 1200;
const You = memo(function You({ text, unsent, clipped }: { text: string; unsent?: boolean; clipped?: boolean }) {
  const [all, setAll] = useState(false);
  const cut = useMemo(() => {
    const lines = text.split('\n');
    const start = lines.length > shortLines ? lines.slice(0, shortLines).join('\n') : text;
    return start.length > shortLength ? start.slice(0, shortLength) : start;
  }, [text]);
  const long = cut.length < text.length;
  return <article className="you" data-unsent={unsent || undefined} aria-label="You">
    <p>{long && !all ? `${cut.trimEnd()}…` : text}</p>
    {long && <button type="button" className="show-all" aria-expanded={all} onClick={() => setAll(value => !value)}>
      {all ? 'Show less' : `Show all ${text.length.toLocaleString()} characters`}</button>}
    {clipped && <p className="clip-note">The rest of this message is in Hermes Web.</p>}
  </article>;
});

const Kit = memo(function Kit({ text, clipped }: { text: string; clipped?: boolean }) {
  return <article className="kit" aria-label="Kit">
    <Reply text={text} />
    <CopyButton className="copy-reply" label="Copy reply" text={() => text} />
    {clipped && <p className="clip-note">The rest of this reply is in Hermes Web.</p>}
  </article>;
});

const stepTime = (ms: number) => ms < 1000 ? '<1s' : compactDuration(ms);
const StepLine = memo(function StepLine({ step, now }: { step: Step; now: number }) {
  return <li data-status={step.status}>
    {step.status === 'stopped' ? <Square className="mark stopped" width={12} height={12} role="img" aria-label="stopped" /> : <StepMark status={step.status} />}
    <Glyph category={step.agent ? 'agent' : step.category} size={14} />
    <span className="step-label" title={step.label}>{step.label}</span>
    <span className="num step-time">{stepTime((step.endedAt ?? now) - step.startedAt)}</span>
  </li>;
});
function Steps({ steps, now }: { steps: Step[]; now: number }) {
  const list = useRef<HTMLUListElement>(null);
  const tail = useRef(true);
  useLayoutEffect(() => { if (tail.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [steps.length]);
  const failed = steps.filter(step => step.status === 'failed').length;
  return <ul className="steps" ref={list} tabIndex={steps.length > 6 ? 0 : undefined}
    aria-label={`${steps.length} ${steps.length === 1 ? 'step' : 'steps'}${failed ? `, ${failed} failed` : ''}`}
    onScroll={() => { const it = list.current!; tail.current = it.scrollHeight - it.scrollTop - it.clientHeight < 14; }}>
    {steps.map(step => <StepLine key={step.id} step={step} now={step.endedAt === undefined ? now : 0} />)}
  </ul>;
}

export function ChatLog({ view, now, hidden, empty }: { view: ChatView; now: number; hidden: boolean; empty: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const position = useRef(0);
  const [away, setAway] = useState(false);
  const blocks = useMemo(() => blocksOf(view.entries), [view.entries]);
  const toEnd = () => { const it = scroller.current; if (it) { it.scrollTop = it.scrollHeight; position.current = it.scrollTop; } };
  const follow = () => { following.current = true; setAway(false); toEnd(); };
  // Opening a chat shows its latest message; so does sending one.
  useLayoutEffect(follow, [view.chatId, view.pending?.requestId]);
  useLayoutEffect(() => { if (following.current) toEnd(); else if (!hidden) scroller.current!.scrollTop = position.current; }, [blocks, view.status, hidden]);
  // The message box growing, the picker opening or a keyboard appearing all resize this.
  useEffect(() => {
    const observer = new ResizeObserver(() => { if (following.current) toEnd(); });
    observer.observe(scroller.current!);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);
  function onScroll() {
    const it = scroller.current!;
    if (hidden) return;
    const end = it.scrollHeight - it.scrollTop - it.clientHeight < 32;
    // Only a scroll up lets go of the end; text arriving never does.
    if (end) following.current = true;
    else if (it.scrollTop < position.current - 1) following.current = false;
    position.current = it.scrollTop;
    setAway(!following.current);
  }
  const { pending } = view;
  const bare = !blocks.length && !pending;
  return <div className="chat-log-frame" aria-hidden={hidden || undefined}>
    <div className="chat-log" ref={scroller} onScroll={onScroll} tabIndex={0} role="region" aria-label="Conversation" aria-busy={view.status === 'loading'}>
      <div className="chat-column" ref={content}>
        {view.trimmed && <p className="chat-note">Showing the latest messages. Earlier ones are in Hermes Web.</p>}
        {blocks.map(block => block.kind === 'steps' ? <Steps key={block.id} steps={block.steps} now={now} />
          : block.kind === 'you' ? <You key={block.id} text={block.text} clipped={block.clipped} />
          : block.kind === 'kit' ? <Kit key={block.id} text={block.text} clipped={block.clipped} />
          : <p key={block.id} className="chat-notice" data-notice={block.notice}>
            {block.notice === 'failed' ? <TriangleAlert size={14} aria-hidden="true" /> : <CircleStop size={14} aria-hidden="true" />}
            {block.notice === 'failed' ? 'Kit could not finish this one.' : 'Stopped here.'}</p>)}
        {pending && !blocks.some(block => block.id === `u-${pending.requestId}`) && <You key={`u-${pending.requestId}`} text={pending.text} unsent />}
        {bare && view.status === 'ready' && empty}
      </div>
    </div>
    {away && <button type="button" className="latest" onClick={follow}><ArrowDown size={15} aria-hidden="true" />Latest</button>}
  </div>;
}
