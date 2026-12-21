// Shared Status pieces. Every theme builds from these, so a step, a chat or a meter reads the same
// way everywhere. They render only what the view holds; absent data renders nothing.
import { Bot, Check, FileText, Globe, PencilLine, Search, SquareTerminal, Wrench, X } from 'lucide-react';
import { easternTime, hermesTimeZone } from '@kitbox/shared';
import { PresenceWave } from '../../presence-wave';
import type { Category, StatusHistoryTurn, StatusRun, StatusSource, StatusStep, StatusView } from '../../status/model';
import { activeRuns, agent, easternHour, elapsed, headline, headlineText, linkOk, linkText, sourceName, todayTurns } from '../../status/model';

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
      <Glyph category={step.category} size={dense ? 13 : 15} />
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
      <span className="run-title">{run.title ?? 'A Hermes turn'}</span>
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
