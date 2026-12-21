import type { CSSProperties, ReactNode } from 'react';
import { Bot, Check, FileText, Globe, PencilLine, Search, SquareTerminal, Wrench, X } from 'lucide-react';
import { easternTime } from '@kitbox/shared';
import { PresenceWave } from '../presence-wave';
import type { Category, HistoryTurn, PlanWindow, Run, Snapshot, Source, Step, StepStatus, Tier } from './model';
import { activeRuns, elapsed, headline, headlineText, sourceName, tierNeeds } from './model';

const glyphs = { file: FileText, search: Search, web: Globe, run: SquareTerminal, edit: PencilLine, generic: Wrench, agent: Bot };
export function Glyph({ category, size = 15 }: { category: Category; size?: number }) {
  const Icon = glyphs[category];
  return <Icon className="glyph" data-cat={category} width={size} height={size} strokeWidth={1.9} aria-hidden="true" />;
}

export function StepMark({ status }: { status: StepStatus }) {
  if (status === 'running') return <span className="spin" role="img" aria-label="running" />;
  if (status === 'failed') return <X className="mark failed" width={15} height={15} strokeWidth={2.6} aria-label="failed" />;
  return <Check className="mark done" width={15} height={15} strokeWidth={2.6} aria-label="done" />;
}

// A module the chosen tier cannot supply: shown greyed with what it would take.
export function Gated({ need, tier, children, className, label, style }: {
  need: Tier; tier: Tier; children: ReactNode; className?: string; label?: string; style?: CSSProperties;
}) {
  if (tier >= need) return <div className={className} style={style}>{children}</div>;
  return (
    <div className={`${className ?? ''} gated`} style={style} data-need={need}>
      <span className="gate-tag">{label ? `${label} · ` : ''}{tierNeeds[need as Exclude<Tier, 0>]}</span>
    </div>
  );
}

export function Level({ n, children }: { n: 1 | 2 | 3 | 4 | 5; children: ReactNode }) {
  return <div data-level={n} style={{ display: 'contents' }}>{children}</div>;
}

export function SourceChip({ source }: { source?: Source }) {
  if (!source) return null;
  return <span className="chip" data-source={source}>{sourceName[source]}</span>;
}

export function Clock({ now, seconds = false }: { now: number; seconds?: boolean }) {
  const text = easternTime(now, seconds);
  const [time, period] = text.split(/\s(?=[AP]M)/);
  return <span className="clock num">{time}<small>{period}</small></span>;
}

export function StateWord({ snapshot, timer = true }: { snapshot: Snapshot; timer?: boolean }) {
  const h = headline(snapshot);
  const since = snapshot.workingSince;
  return (
    <span className="state-word" data-h={h}>
      <i className="dot" />{headlineText[h]}
      {timer && since !== undefined && (h === 'working' || h === 'attention') && <span className="num timer">{elapsed(since, snapshot.now)}</span>}
    </span>
  );
}

// One line under the state: what Kit is doing right now, at the best detail the tier allows.
export function nowLine(snapshot: Snapshot): { text: string; tone: 'calm' | 'live' | 'attention' | 'problem' | 'dim' } {
  const h = headline(snapshot);
  const runs = activeRuns(snapshot);
  if (h === 'unknown') return { text: snapshot.observedAt ? `Last observed ${easternTime(snapshot.observedAt, true)} · reconnecting` : 'Waiting for the presence feed', tone: 'dim' };
  if (h === 'attention') {
    const run = runs.find(item => item.attention)!;
    return { text: `${run.attention!.kind === 'approval' ? 'Approval' : 'A question'} waiting in Hermes Web · ${elapsed(run.attention!.since, snapshot.now)}`, tone: 'attention' };
  }
  if (h === 'finished' && snapshot.cue) return { text: `Finished at ${easternTime(snapshot.cue.endedAt)} · took ${Math.round(snapshot.cue.tookMs / 1000)} s`, tone: 'calm' };
  if (h === 'notice' && snapshot.notice) return { text: `${snapshot.notice.outcome === 'failed' ? 'Failed' : 'Interrupted'} at ${easternTime(snapshot.notice.at)}${snapshot.notice.title ? ` · ${snapshot.notice.title}` : ''}`, tone: 'problem' };
  if (h === 'working') {
    if (snapshot.tier === 0) return { text: snapshot.presence.active > 1 ? `${snapshot.presence.active} turns active` : 'One turn active', tone: 'live' };
    const step = runs.flatMap(run => run.steps).filter(item => item.status === 'running').at(-1);
    return { text: step ? step.label : 'Waiting for the first step…', tone: 'live' };
  }
  const last = snapshot.history.at(-1);
  return { text: last ? `Last turn ended ${easternTime(last.endedAt)}` : 'Nothing yet today', tone: 'calm' };
}

export function StepRow({ step, now, dense = false }: { step: Step; now: number; dense?: boolean }) {
  return (
    <li className="step" data-status={step.status} data-dense={dense || undefined}>
      <StepMark status={step.status} />
      <Glyph category={step.category} size={dense ? 13 : 15} />
      <span className="step-label">{step.label}</span>
      <span className="num step-time">{elapsed(step.startedAt, step.endedAt ?? now)}</span>
    </li>
  );
}

export function RunHeader({ run, now }: { run: Run; now: number }) {
  const done = run.steps.filter(step => step.status === 'done').length;
  return (
    <div className="run-head" data-outcome={run.outcome ?? 'live'}>
      <StepMark status={run.endedAt === undefined ? 'running' : run.outcome === 'finished' ? 'done' : 'failed'} />
      <span className="run-title">{run.title ?? 'A Hermes turn'}</span>
      <SourceChip {...(run.source ? { source: run.source } : {})} />
      <span className="num run-meta">{done}/{run.steps.length} · {elapsed(run.startedAt, run.endedAt ?? now)}</span>
    </div>
  );
}

const outcomeColor = { finished: 'var(--mint)', failed: 'var(--coral)', interrupted: 'var(--peach)' };
// Today's turns on a time strip from the first turn (or 7 AM) to now. History, not a cue.
export function Ribbon({ snapshot, hours, compact = false }: { snapshot: Snapshot; hours?: number; compact?: boolean }) {
  const end = snapshot.now + 4 * 60_000;
  const day = new Date(snapshot.now); day.setHours(7, 0, 0, 0);
  const start = hours ? snapshot.now - hours * 3600_000 : Math.min(day.getTime(), snapshot.history[0]?.startedAt ?? Infinity, snapshot.now - 2 * 3600_000);
  const span = end - start;
  const x = (at: number) => `${Math.max(0, (at - start) / span) * 100}%`;
  const w = (a: number, b: number) => `max(3px, ${Math.max(0, (Math.min(b, end) - Math.max(a, start)) / span) * 100}%)`;
  const ticks: number[] = [];
  const tick = new Date(start); tick.setMinutes(0, 0, 0);
  const stepHours = span > 8 * 3600_000 ? 3 : span > 3 * 3600_000 ? 1 : 0.5;
  for (let at = tick.getTime() + 3600_000; at < end; at += stepHours * 3600_000) ticks.push(at);
  const turns: (HistoryTurn | Run)[] = [...snapshot.history.filter(turn => turn.endedAt > start), ...activeRuns(snapshot)];
  return (
    <div className="ribbon" data-compact={compact || undefined}>
      <div className="ribbon-track">
        {ticks.map(at => <span key={at} className="ribbon-tick" style={{ left: x(at) }}><em>{easternTime(at).replace(':00', '')}</em></span>)}
        {turns.map(turn => {
          const live = !('steps' in turn && typeof turn.steps === 'number');
          const to = turn.endedAt ?? snapshot.now;
          return <span key={turn.startedAt} className="ribbon-seg" data-live={live || undefined}
            title={`${turn.title ?? 'Turn'} · ${easternTime(turn.startedAt)}`}
            style={{ left: x(turn.startedAt), width: w(turn.startedAt, to),
              background: live ? 'var(--blue)' : outcomeColor[(turn as HistoryTurn).outcome] }} />;
        })}
        <span className="ribbon-now" style={{ left: x(snapshot.now) }} />
      </div>
    </div>
  );
}

export function tally(snapshot: Snapshot) {
  const h = snapshot.history;
  return {
    turns: h.length,
    finished: h.filter(turn => turn.outcome === 'finished').length,
    problems: h.filter(turn => turn.outcome !== 'finished').length,
    steps: h.reduce((sum, turn) => sum + turn.steps, 0),
    busyMs: h.reduce((sum, turn) => sum + (turn.endedAt - turn.startedAt), 0),
  };
}

export function categoryTotals(snapshot: Snapshot, live = false): [Category, number][] {
  const totals: Partial<Record<Category, number>> = {};
  if (!live) for (const turn of snapshot.history) for (const [c, n] of Object.entries(turn.categories)) totals[c as Category] = (totals[c as Category] ?? 0) + n;
  for (const run of activeRuns(snapshot)) for (const step of run.steps) totals[step.category] = (totals[step.category] ?? 0) + 1;
  return (['file', 'search', 'web', 'run', 'edit', 'generic'] as Category[]).map(c => [c, totals[c] ?? 0]);
}

export function Meter({ label, value, max = 100, unit = '%', tone }: { label: string; value: number; max?: number; unit?: string; tone?: string }) {
  return (
    <div className="meter">
      <span className="meter-label">{label}</span>
      <span className="num meter-value">{value}{unit}</span>
      <span className="meter-bar"><span style={{ width: `${Math.min(100, value / max * 100)}%`, ...(tone ? { background: tone } : {}) }} /></span>
    </div>
  );
}

// ChatGPT Codex plan windows, shown as what is left (like ChatGPT's own usage view), with the reset time.
export function resetPhrase(at: number, now: number) {
  const zone = { timeZone: 'America/New_York' } as const;
  const time = new Date(at).toLocaleTimeString(undefined, { ...zone, hour: 'numeric', minute: '2-digit' });
  return at - now < 20 * 3_600_000 ? time : `${new Date(at).toLocaleDateString(undefined, { ...zone, weekday: 'short' })} ${time}`;
}
export function PlanMeters({ snapshot, only }: { snapshot: Snapshot; only?: PlanWindow['label'] }) {
  if (!snapshot.plan) return null;
  return <>{snapshot.plan.windows.filter(w => !only || w.label === only).map(w => (
    <div key={w.label} className="plan-meter">
      <Meter label={`${w.label} left`} value={100 - w.usedPct} tone={w.usedPct >= 80 ? 'var(--coral)' : w.usedPct >= 50 ? 'var(--gold)' : 'var(--peach)'} />
      <p className="tokens num">resets {resetPhrase(w.resetsAt, snapshot.now)}</p>
    </div>
  ))}</>;
}

export function LinkLine({ snapshot }: { snapshot: Snapshot }) {
  const ok = snapshot.link.feed === 'available' && snapshot.link.observer === 'all';
  return (
    <span className="link-line" data-ok={ok || undefined}>
      <i className="dot" />{snapshot.link.feed === 'unavailable' ? 'Presence feed unavailable' : snapshot.link.observer === 'some' ? 'Partially connected' : 'Observer connected'}
      {snapshot.observedAt !== undefined && <span className="num"> · {easternTime(snapshot.observedAt, true)}</span>}
    </span>
  );
}

// The Talk wave, as a band. The canvas takes its color from CSS.
export function WaveBand({ snapshot, className }: { snapshot: Snapshot; className?: string }) {
  const h = headline(snapshot);
  const state = h === 'attention' ? 'working' : snapshot.presence.state;
  return <div className={`wave-band ${className ?? ''}`} data-h={h}><PresenceWave state={state} active={false} /></div>;
}
