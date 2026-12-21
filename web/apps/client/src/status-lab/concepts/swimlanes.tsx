import { useState } from 'react';
import { easternTime } from '@kitbox/shared';
import type { HistoryTurn, Run, Snapshot } from '../model';
import { activeRuns, elapsed, headline, sourceName } from '../model';
import { Clock, Gated, Glyph, LinkLine, Meter, SourceChip, StateWord, StepMark, StepRow, nowLine, tally } from '../parts';

type Window = 'auto' | '10m' | '1h' | 'today';
const fitSteps = [2, 5, 10, 30, 60];

export function Swimlanes({ snapshot }: { snapshot: Snapshot }) {
  const [win, setWin] = useState<Window>('auto');
  const [picked, setPicked] = useState<string>();
  const h = headline(snapshot);
  const runs = activeRuns(snapshot);
  const line = nowLine(snapshot);
  const today = tally(snapshot);
  // Auto fits the live runs (2, 5, 10, 30 or 60 minutes) and falls back to today when nothing is running.
  const earliest = Math.min(...snapshot.runs.map(run => run.startedAt), snapshot.now);
  const fitMin = fitSteps.find(m => m * 60_000 >= (snapshot.now - earliest) * 1.3 + 20_000) ?? 60;
  const effective = win === 'auto' ? (snapshot.runs.length ? 'fit' : 'today') : win;
  const spanMs = effective === 'fit' ? fitMin * 60_000 : effective === '10m' ? 10 * 60_000 : 3600_000;
  const end = snapshot.now + (effective === 'today' ? 15 * 60_000 : spanMs * .08);
  const dayStart = new Date(snapshot.now); dayStart.setHours(7, 0, 0, 0);
  const start = effective === 'today' ? Math.min(dayStart.getTime(), snapshot.history[0]?.startedAt ?? Infinity, snapshot.now - 2 * 3600_000) : end - spanMs;
  const span = end - start;
  const x = (at: number) => `${Math.max(0, Math.min(1, (at - start) / span)) * 100}%`;
  const w = (a: number, b: number) => `max(2px, ${Math.max(0, (Math.min(b, end) - Math.max(a, start)) / span) * 100}%)`;
  const liveIds = new Set(snapshot.runs.map(run => run.startedAt));
  const past = snapshot.history.filter(turn => turn.endedAt > start && !liveIds.has(turn.startedAt));
  const selected = snapshot.runs.find(run => run.id === picked) ?? runs[0] ?? snapshot.runs.at(-1);
  const usage = selected?.usage;
  const ticks: number[] = [];
  const tickStep = effective === 'today' ? 3600_000 : spanMs <= 2 * 60_000 ? 15_000 : spanMs <= 5 * 60_000 ? 30_000 : spanMs <= 10 * 60_000 ? 60_000 : 10 * 60_000;
  for (let at = Math.ceil(start / tickStep) * tickStep; at < end; at += tickStep) ticks.push(at);
  // Past turns share lanes by source; at "today" scale there are many.
  const pastLanes = new Map<string, HistoryTurn[]>();
  for (const turn of past) {
    const key = effective === 'today' ? (turn.source ?? 'turns') : `${turn.startedAt}`;
    pastLanes.set(key, [...(pastLanes.get(key) ?? []), turn]);
  }
  return (
    <main className="c5" data-h={h}>
      <header className="c5-top">
        <span className="eyebrow agent-mark"><b>{snapshot.agent.monogram}</b>{snapshot.agent.name}</span>
        <h1 data-level="1"><StateWord snapshot={snapshot} /></h1>
        <p className="c5-now" data-tone={line.tone} data-level="2">{line.text}</p>
        <span className="c5-right"><LinkLine snapshot={snapshot} /><Clock now={snapshot.now} /></span>
      </header>

      <Gated need={1} tier={snapshot.tier} className="c5-board" label="Lanes">
        <div className="c5-axis">
          <span className="c5-lane-label" />
          <div className="c5-track">
            {ticks.map(at => <span key={at} className="c5-tick" style={{ left: x(at) }}><em className="num">{easternTime(at, tickStep < 60_000)}</em></span>)}
          </div>
          <div className="c5-win" role="radiogroup" aria-label="Time window">
            {(['auto', '10m', '1h', 'today'] as Window[]).map(value => (
              <button key={value} role="radio" aria-checked={win === value} onClick={() => setWin(value)}>{value}</button>
            ))}
          </div>
        </div>
        <div className="c5-lanes" data-level="3">
          {snapshot.runs.map(run => <Lane key={run.id} run={run} snapshot={snapshot} x={x} w={w} selected={selected?.id === run.id} onPick={() => setPicked(run.id)} />)}
          {[...pastLanes.entries()].reverse().map(([key, turns]) => (
            <div key={key} className="c5-lane past">
              <span className="c5-lane-label">
                {effective === 'today'
                  ? <><span className="chip" data-source={turns[0]!.source}>{turns[0]!.source ? sourceName[turns[0]!.source] : 'Turns'}</span><span className="num">{turns.length}</span></>
                  : <><StepMark status={turns[0]!.outcome === 'finished' ? 'done' : 'failed'} /><span className="c5-title">{turns[0]!.title ?? 'Turn'}</span></>}
              </span>
              <div className="c5-track">
                {turns.map(turn => <span key={turn.startedAt} className="c5-block" data-outcome={turn.outcome} title={`${turn.title ?? 'Turn'} · ${easternTime(turn.startedAt)}`}
                  style={{ left: x(turn.startedAt), width: w(turn.startedAt, turn.endedAt) }} />)}
              </div>
            </div>
          ))}
          {snapshot.runs.length === 0 && past.length === 0 && <p className="empty">No turns in this window.</p>}
          <span className="c5-nowline" style={{ left: `calc(var(--label) + (100% - var(--label) - var(--win)) * ${Math.max(0, Math.min(1, (snapshot.now - start) / span))})` }} />
        </div>
      </Gated>

      <section className="c5-detail">
        <Gated need={1} tier={snapshot.tier} className="c5-steps" label="Steps">
          <h2 className="eyebrow">{selected ? <>{selected.title ?? 'Current turn'} <SourceChip {...(selected.source ? { source: selected.source } : {})} /></> : 'Steps'}</h2>
          <ol data-level="3">
            {!selected && <li className="empty">Select a lane to see its steps.</li>}
            {selected?.steps.slice(-7).map(step => <StepRow key={step.id} step={step} now={snapshot.now} dense />)}
            {selected?.helpers.map(helper => (
              <li key={helper.id} className="step" data-status={helper.status} data-dense>
                <StepMark status={helper.status} /><Glyph category="agent" size={13} /><span className="step-label">{helper.goal}</span>
                <span className="num step-time">{elapsed(helper.startedAt, helper.endedAt ?? snapshot.now)}</span>
              </li>
            ))}
          </ol>
        </Gated>
        <div className="c5-tele" data-level="4">
          <dl className="c5-stats">
            <div><dt>Active</dt><dd className="num">{snapshot.presence.active}</dd></div>
            <div><dt>Turns today</dt><dd className="num">{snapshot.tier ? today.turns : '—'}</dd></div>
            <div><dt>Busy</dt><dd className="num">{snapshot.tier ? elapsed(0, today.busyMs) : '—'}</dd></div>
            <div><dt>Problems</dt><dd className="num" data-bad={today.problems > 0 || undefined}>{snapshot.tier ? today.problems : '—'}</dd></div>
          </dl>
          <Gated need={3} tier={snapshot.tier} className="c5-meters" label="Model">
            {usage ? <><Meter label="Context" value={usage.contextPct} /><Meter label="Cache" value={usage.cacheHit} tone="var(--violet)" />
              <p className="tokens num">{usage.model} · {usage.tps} t/s</p></> : <p className="empty">No usage for this lane.</p>}
          </Gated>
          <Gated need={2} tier={snapshot.tier} className="c5-meters" label="Plan">
            {snapshot.plan && <Meter label={`Plan · ${snapshot.plan.window}`} value={snapshot.plan.usedPct} tone="var(--peach)" />}
          </Gated>
        </div>
      </section>
    </main>
  );
}

function Lane({ run, snapshot, x, w, selected, onPick }: { run: Run; snapshot: Snapshot; x: (at: number) => string;
  w: (a: number, b: number) => string; selected: boolean; onPick: () => void }) {
  const now = snapshot.now;
  return (
    <>
      <button className="c5-lane" data-selected={selected || undefined} data-outcome={run.outcome ?? 'live'} onClick={onPick}>
        <span className="c5-lane-label">
          <StepMark status={run.endedAt === undefined ? 'running' : run.outcome === 'finished' ? 'done' : 'failed'} />
          {run.source && <span className="chip" data-source={run.source}>{sourceName[run.source]}</span>}
          <span className="c5-title">{run.title ?? 'A Hermes turn'}</span>
          <span className="num">{elapsed(run.startedAt, run.endedAt ?? now)}</span>
        </span>
        <span className="c5-track">
          <span className="c5-span" style={{ left: x(run.startedAt), width: w(run.startedAt, run.endedAt ?? now) }} />
          {run.steps.map(step => (
            <span key={step.id} className="c5-block" data-cat={step.category} data-status={step.status}
              style={{ left: x(step.startedAt), width: w(step.startedAt, step.endedAt ?? now) }}>
              <Glyph category={step.category} size={11} /><em>{step.label}</em>
            </span>
          ))}
          {run.attention && <span className="c5-attn" style={{ left: x(run.attention.since), width: w(run.attention.since, now) }}>approval</span>}
        </span>
      </button>
      {run.helpers.map(helper => (
        <div key={helper.id} className="c5-lane helper">
          <span className="c5-lane-label"><Glyph category="agent" size={12} /><span className="c5-title">{helper.goal}</span></span>
          <span className="c5-track">
            <span className="c5-block" data-cat="agent" data-status={helper.status} style={{ left: x(helper.startedAt), width: w(helper.startedAt, helper.endedAt ?? now) }}>
              <em>{helper.tools !== undefined ? `${helper.tools} tools · ${helper.lastTool}` : 'helper'}</em>
            </span>
          </span>
        </div>
      ))}
    </>
  );
}
