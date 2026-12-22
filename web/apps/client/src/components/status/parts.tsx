// Shared Status pieces. Every theme builds from these, so a step, a chat or a meter reads the same
// way everywhere. They render only what the view holds; absent data renders nothing.
import { Bot, Check, FileText, Globe, PencilLine, Search, SquareTerminal, Wrench, X } from 'lucide-react';
import { easternTime, hermesTimeZone } from '@kitbox/shared';
import { PresenceWave } from '../../presence-wave';
import type { Category, StatusHistoryTurn, StatusRun, StatusSource, StatusStep, StatusView } from '../../status/model';
import { activeRuns, agent, compactDuration, easternHour, elapsed, headline, headlineText, linkOk, linkText, observedFacts, sourceName, todayTurns } from '../../status/model';

type StepStatus = StatusStep['status'];
const glyphs = { file: FileText, search: Search, web: Globe, run: SquareTerminal, edit: PencilLine, generic: Wrench, agent: Bot };
export function Glyph({ category, size = 15 }: { category: Category; size?: number }) {
  const Icon = glyphs[category];
  return <Icon className="glyph" data-cat={category} width={size} height={size} strokeWidth={1.9} aria-hidden="true" />;
}

export function StepMark({ status }: { status: StepStatus }) {
  if (status === 'running') return <span className="spin" role="img" aria-label="running" />;
  if (status === 'failed') return <X className="mark failed" width={15} height={15} strokeWidth={2.6} role="img" aria-label="failed" />;
  return <Check className="mark done" width={15} height={15} strokeWidth={2.6} role="img" aria-label="done" />;
}
export const runMark = (run: StatusRun): StepStatus => run.endedAt === undefined ? 'running' : run.outcome === 'finished' ? 'done' : 'failed';

export function AgentMark({ suffix }: { suffix?: string }) {
  return <span className="eyebrow agent-mark"><b aria-hidden="true">{agent.monogram}</b>{agent.name}{suffix}</span>;
}

export function SourceChip({ source }: { source?: StatusSource | undefined }) {
  if (!source) return null;
  return <span className="chip" data-source={source}>{sourceName[source]}</span>;
}

export function Clock({ now }: { now: number }) {
  const [time, period] = easternTime(now).split(/\s(?=[AP]M)/);
  return <span className="clock num">{time}{period && <small>{period}</small>}</span>;
}
export const longDate = (now: number) => new Date(now).toLocaleDateString(undefined, { timeZone: hermesTimeZone, weekday: 'long', month: 'long', day: 'numeric' });

// The state word and, while Kit works, its timer.
export function StateWord({ view, timer = true }: { view: StatusView; timer?: boolean }) {
  const h = headline(view);
  const since = view.workingSince;
  return (
    <span className="state-word" data-h={h}>
      <i className="dot" aria-hidden="true" />{headlineText(view, h)}
      {timer && since !== undefined && (h === 'working' || h === 'attention') && <span className="num timer">{elapsed(since, view.now)}</span>}
    </span>
  );
}

export function StepRow({ step, now, dense = false }: { step: StatusStep; now: number; dense?: boolean }) {
  return (
    <li className="step" data-status={step.status} data-dense={dense || undefined}>
      <StepMark status={step.status} />
      <Glyph category={step.kind === 'agent' ? 'agent' : step.category} size={dense ? 13 : 15} />
      <span className="step-label">{step.label}</span>
      <span className="num step-time">{elapsed(step.startedAt, step.endedAt ?? now)}</span>
    </li>
  );
}

export function RunHeader({ run, now }: { run: StatusRun; now: number }) {
  const done = run.steps.filter(step => step.status === 'done').length;
  return (
    <div className="run-head" data-outcome={run.outcome ?? 'live'}>
      <StepMark status={runMark(run)} />
      <span className="run-title">{run.title ?? (run.source === 'talk' ? 'Talk request' : 'A Hermes turn')}</span>
      <SourceChip source={run.source} />
      <span className="num run-meta">{done}/{run.steps.length} · {elapsed(run.startedAt, run.endedAt ?? now)}</span>
    </div>
  );
}

const outcomeColor = { finished: 'var(--mint)', failed: 'var(--coral)', interrupted: 'var(--peach)' };
// Today's turns on a strip from 7 AM Eastern (or the first turn) to now. History, never a cue.
export function Ribbon({ view, compact = false }: { view: StatusView; compact?: boolean }) {
  const history = todayTurns(view);
  const end = view.now + 4 * 60_000;
  const start = Math.min(easternHour(view.now, 7), history[0]?.startedAt ?? Infinity, view.now - 2 * 3600_000);
  const span = end - start;
  const x = (at: number) => `${Math.max(0, (at - start) / span) * 100}%`;
  const w = (a: number, b: number) => `max(3px, ${Math.max(0, (Math.min(b, end) - Math.max(a, start)) / span) * 100}%)`;
  const stepHours = span > 8 * 3600_000 ? 3 : span > 3 * 3600_000 ? 1 : 0.5;
  const ticks: number[] = [];
  for (let at = easternHour(view.now, 0); at < end; at += stepHours * 3600_000) if (at > start) ticks.push(at);
  const turns: (StatusHistoryTurn | StatusRun)[] = [...history.filter(turn => turn.endedAt > start), ...activeRuns(view)];
  return (
    <div className="ribbon" data-compact={compact || undefined} role="img" aria-label={`Today: ${history.length} turns`}>
      <div className="ribbon-track">
        {ticks.map(at => <span key={at} className="ribbon-tick" style={{ left: x(at) }}><em>{easternTime(at).replace(':00', '')}</em></span>)}
        {turns.map(turn => {
          const live = typeof turn.steps !== 'number';
          const to = turn.endedAt ?? view.now;
          return <span key={turn.startedAt} className="ribbon-seg" data-live={live || undefined}
            style={{ left: x(turn.startedAt), width: w(turn.startedAt, to),
              background: live ? 'var(--blue)' : outcomeColor[(turn as StatusHistoryTurn).outcome] }} />;
        })}
        <span className="ribbon-now" style={{ left: x(view.now) }} />
      </div>
    </div>
  );
}

export function Meter({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="meter">
      <span className="meter-label">{label}</span>
      <span className="num meter-value">{value}%</span>
      <span className="meter-bar"><span style={{ width: `${Math.min(100, Math.max(0, value))}%`, ...(tone ? { background: tone } : {}) }} /></span>
    </div>
  );
}

// ChatGPT Codex plan windows, shown as what is left, with the reset time.
export function resetPhrase(at: number, now: number) {
  const zone = { timeZone: hermesTimeZone } as const;
  const time = new Date(at).toLocaleTimeString(undefined, { ...zone, hour: 'numeric', minute: '2-digit' });
  return at - now < 20 * 3_600_000 ? time : `${new Date(at).toLocaleDateString(undefined, { ...zone, weekday: 'short' })} ${time}`;
}
export const planTone = (usedPct: number) => usedPct >= 80 ? 'var(--coral)' : usedPct >= 50 ? 'var(--gold)' : 'var(--peach)';
export function PlanMeters({ view }: { view: StatusView }) {
  const plan = view.owner?.plan;
  if (!plan) return null;
  return <>{plan.windows.map(window => (
    <div key={window.label} className="plan-meter">
      <Meter label={`${window.label} left`} value={100 - window.usedPct} tone={planTone(window.usedPct)} />
      <p className="tokens num">resets {resetPhrase(window.resetsAt, view.now)}</p>
    </div>
  ))}</>;
}

export function LinkLine({ view }: { view: StatusView }) {
  return (
    <span className="link-line" data-ok={linkOk(view.presence) || undefined}>
      <i className="dot" aria-hidden="true" />{linkText(view.presence)}
      {view.observedAt !== undefined && <span className="num"> · {easternTime(view.observedAt, true)}</span>}
    </span>
  );
}

// The Talk wave as a band. The canvas takes its color from CSS.
export function WaveBand({ view }: { view: StatusView }) {
  const h = headline(view);
  const state = h === 'attention' ? 'working' : h === 'unknown' ? 'unknown' : view.presence.state;
  return <div className="wave-band" data-h={h} aria-hidden="true"><PresenceWave state={state} active={false} /></div>;
}

// Work spans the page itself observed from presence: a lane of history when nothing richer exists.
export function seenSpans(view: StatusView, start: number) {
  return (view.seen ?? []).filter(span => (span.to ?? view.now) > start);
}

// The same strip as the ribbon, for work spans the page saw itself: the last two hours at least.
export function SeenRibbon({ view }: { view: StatusView }) {
  const end = view.now + 2 * 60_000;
  const start = Math.min(view.now - 2 * 3600_000, view.seen?.[0]?.from ?? Infinity);
  const span = end - start;
  const x = (at: number) => `${Math.max(0, (at - start) / span) * 100}%`;
  const spans = seenSpans(view, start);
  const ticks: number[] = [];
  const stepHours = span > 3 * 3600_000 ? 1 : 0.5;
  for (let at = easternHour(view.now, 0); at < end; at += stepHours * 3600_000) if (at > start) ticks.push(at);
  return (
    <div className="ribbon" role="img" aria-label={`Work seen on this page: ${spans.length} spans`}>
      <div className="ribbon-track">
        {ticks.map(at => <span key={at} className="ribbon-tick" style={{ left: x(at) }}><em>{easternTime(at).replace(':00', '')}</em></span>)}
        {spans.map(item => <span key={item.from} className="ribbon-seg" data-live={item.to === undefined || undefined}
          style={{ left: x(item.from), width: `max(3px, ${(Math.min(item.to ?? view.now, end) - Math.max(item.from, start)) / span * 100}%)`,
            background: item.to === undefined ? 'var(--blue)' : 'color-mix(in srgb, var(--blue) 55%, #0d1419)' }} />)}
        <span className="ribbon-now" style={{ left: x(view.now) }} />
      </div>
    </div>
  );
}

// ─── What this page itself has observed (tier 0) ─────────────────────────────────────────────────
// The facts the page can count from presence alone. They describe the time it has been watching, so
// each says "since" rather than "today", and nothing is claimed for the time before it opened.
export interface Fact { key: string; label: string; value: string; sub: string }
export function factItems(view: StatusView): Fact[] {
  const facts = observedFacts(view);
  if (!facts) return [];
  const since = `since ${easternTime(facts.since)}`;
  return [
    { key: 'turns', label: 'Turns seen', value: String(facts.turns), sub: since },
    { key: 'busy', label: 'Busy', value: compactDuration(facts.busyMs), sub: `${facts.stretches} ${facts.stretches === 1 ? 'stretch' : 'stretches'}` },
    { key: 'longest', label: 'Longest stretch', value: facts.longest ? compactDuration(facts.longest.ms) : '–', sub: facts.longest ? `from ${easternTime(facts.longest.from)}` : 'none yet' },
    { key: 'last', label: 'Last finish', value: facts.last ? easternTime(facts.last.endedAt) : '–', sub: facts.last ? `took ${compactDuration(facts.last.ms)}` : 'none yet' },
    { key: 'peak', label: 'Most at once', value: String(facts.peak), sub: facts.peak === 1 ? 'turn' : 'turns' },
  ];
}

export function Facts({ view, only }: { view: StatusView; only?: string[] }) {
  const items = factItems(view).filter(item => !only || only.includes(item.key));
  if (items.length === 0) return null;
  return (
    <dl className="facts">
      {items.map(item => <div key={item.key} data-fact={item.key}><dt>{item.label}</dt><dd className="num">{item.value}</dd><small>{item.sub}</small></div>)}
    </dl>
  );
}

// How many turns were active, as a step line over the time the page has watched (at least the last
// half hour, at most six hours). Before the page began watching, the strip is hatched: unobserved
// time is never drawn as quiet.
export function ActiveChart({ view }: { view: StatusView }) {
  const since = view.watchedSince;
  if (since === undefined) return null;
  const samples = view.samples ?? [];
  const end = view.now;
  const start = Math.max(end - 6 * 3600_000, Math.min(since, end - 30 * 60_000));
  const span = end - start;
  const watched = Math.max(start, since);
  const peak = Math.max(2, ...samples.map(sample => sample.active));
  const X = (at: number) => Math.max(0, Math.min(1000, (at - start) / span * 1000));
  const Y = (value: number) => 96 - value / peak * 84;
  let value = 0;
  for (const sample of samples) if (sample.at <= watched) value = sample.active;
  const points: [number, number][] = [[X(watched), Y(value)]];
  for (const sample of samples) {
    if (sample.at <= watched || sample.at > end) continue;
    points.push([X(sample.at), Y(value)], [X(sample.at), Y(sample.active)]);
    value = sample.active;
  }
  points.push([X(end), Y(value)]);
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${points[0]![0].toFixed(1)},96 ${line} ${X(end).toFixed(1)},96`;
  const ticks: number[] = [];
  const stepHours = span > 4 * 3600_000 ? 1 : 0.5;
  for (let at = easternHour(end, 0); at < end; at += stepHours * 3600_000) if (at > start) ticks.push(at);
  const levels = Array.from({ length: Math.min(peak, 6) }, (_, index) => Math.round((index + 1) * peak / Math.min(peak, 6)));
  const id = `achart-${view.watchedSince}`;
  return (
    <div className="achart" role="img" aria-label={`Active turns since ${easternTime(watched)}: most at once ${Math.max(0, ...samples.map(sample => sample.active))}`}>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><pattern id={id} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="10" /></pattern></defs>
        {watched > start && <rect className="unwatched" x="0" y="0" width={X(watched)} height="96" fill={`url(#${id})`} />}
        {levels.map(level => <line key={level} className="grid" x1="0" x2="1000" y1={Y(level)} y2={Y(level)} />)}
        <line className="base" x1="0" x2="1000" y1="96" y2="96" />
        <polygon className="area" points={area} />
        <polyline className="line" points={line} />
      </svg>
      {levels.map(level => <span key={level} className="achart-y num" style={{ top: `${Y(level)}%` }}>{level}</span>)}
      {ticks.map(at => <span key={at} className="achart-x num" style={{ left: `${X(at) / 10}%` }}>{easternTime(at).replace(':00', '')}</span>)}
    </div>
  );
}

// The stretches of work this page saw, newest first.
export function Stretches({ view, limit = 8 }: { view: StatusView; limit?: number }) {
  const spans = [...(view.seen ?? [])].reverse().slice(0, limit);
  if (spans.length === 0) return null;
  return (
    <ol className="stretches">
      {spans.map(span => (
        <li key={span.from} data-live={span.to === undefined || undefined}>
          <StepMark status={span.to === undefined ? 'running' : 'done'} />
          <span className="num">{easternTime(span.from)}{span.to !== undefined && ` – ${easternTime(span.to)}`}</span>
          <span className="num stretch-dur">{compactDuration((span.to ?? view.now) - span.from)}</span>
          <small>{span.active > 1 ? `${span.active} at once` : 'one turn'}</small>
        </li>
      ))}
    </ol>
  );
}
