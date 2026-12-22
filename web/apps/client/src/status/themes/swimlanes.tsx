// Swimlanes: one lane per chat and helper on a time axis that fits the live runs. With presence
// alone there is a single lane of the work this page observed.
import { useState } from 'react';
import { easternTime } from '@kitbox/shared';
import type { StatusHistoryTurn, StatusRun, StatusView } from '../model';
import { activeRuns, agent, easternHour, elapsed, hasHistory, hasSteps, headline, nowLine, sourceName, tally, todayTurns } from '../model';
import { ActiveChart, AgentMark, Clock, Facts, Glyph, LinkLine, Meter, PlanMeters, SourceChip, StateWord, StepMark, StepRow, runMark, seenSpans } from '../../components/status/parts';
import { compactDuration } from '../model';
import { detail, factsShown, stepsShown } from './detail';
import './swimlanes.css';

type Window = 'auto' | '10m' | '1h' | 'today';
const fitSteps = [2, 5, 10, 30, 60];

export default function Swimlanes({ view }: { view: StatusView }) {
  const [win, setWin] = useState<Window>('auto');
  const [picked, setPicked] = useState<string>();
  const h = headline(view);
  const runs = activeRuns(view);
  const all = view.runs ?? [];
  const level = detail(view);
  const observed = level === 0 && factsShown(view);
  const line = nowLine(view);
  const today = tally(view);
  // Auto fits the live runs (2 to 60 minutes) and falls back to today, or the last hour, when idle.
  const earliest = Math.min(...all.map(run => run.startedAt), ...(hasHistory(view) ? [] : (view.seen ?? []).filter(span => span.to === undefined).map(span => span.from)), view.now);
  const fitMin = fitSteps.find(m => m * 60_000 >= (view.now - earliest) * 1.3 + 20_000) ?? 60;
  const busy = all.length > 0 || earliest < view.now;
  const dayView = hasHistory(view) || observed;
  const effective = win === 'auto' ? (busy ? 'fit' : dayView ? 'today' : '1h') : win;
  const spanMs = effective === 'fit' ? fitMin * 60_000 : effective === '10m' ? 10 * 60_000 : 3600_000;
  const end = view.now + (effective === 'today' ? 15 * 60_000 : spanMs * .08);
  const history = todayTurns(view);
  const start = effective === 'today' ? Math.min(easternHour(view.now, 7), history[0]?.startedAt ?? Infinity, view.watchedSince ?? Infinity, view.now - 2 * 3600_000) : end - spanMs;
  const span = end - start;
  const x = (at: number) => `${Math.max(0, Math.min(1, (at - start) / span)) * 100}%`;
  const w = (a: number, b: number) => `max(2px, ${Math.max(0, (Math.min(b, end) - Math.max(a, start)) / span) * 100}%)`;
  const liveIds = new Set(all.map(run => run.startedAt));
  const past = history.filter(turn => turn.endedAt > start && !liveIds.has(turn.startedAt));
  // Without history the page's own stretches are the lanes. A stretch an open request already shows is not repeated.
  const covered = (span: { from: number; to?: number | undefined }) => all.some(run => span.from <= (run.endedAt ?? view.now) + 6000 && (span.to ?? view.now) >= run.startedAt - 6000);
  const seen = hasHistory(view) ? [] : seenSpans(view, start).filter(span => !covered(span));
  const seenLanes = effective === 'today' ? (seen.length ? [seen] : []) : [...seen].reverse().map(span => [span]);
  const selected = all.find(run => run.id === picked) ?? runs[0] ?? all.at(-1);
  const usage = selected?.usage;
  const ticks: number[] = [];
  const tickStep = effective === 'today' ? 3600_000 : spanMs <= 2 * 60_000 ? 15_000 : spanMs <= 5 * 60_000 ? 30_000 : spanMs <= 10 * 60_000 ? 60_000 : 10 * 60_000;
  for (let at = Math.ceil(start / tickStep) * tickStep; at < end; at += tickStep) ticks.push(at);
  // Past turns share lanes by source at "today" scale; otherwise each has its own.
  const pastLanes = new Map<string, StatusHistoryTurn[]>();
  for (const turn of past) {
    const key = effective === 'today' ? (turn.source ?? 'turns') : `${turn.startedAt}`;
    pastLanes.set(key, [...(pastLanes.get(key) ?? []), turn]);
  }
  const nothing = all.length === 0 && past.length === 0 && seen.length === 0;
  return (
    <div className="theme lanes" data-h={h} data-detail={level} data-observed={observed || undefined} data-steps={level === 0 && stepsShown(view) ? '' : undefined}>
      <div className="lanes-top">
        <AgentMark />
        <h2><StateWord view={view} /></h2>
        <p className="lanes-now" data-tone={line.tone}>{line.text}</p>
        <span className="lanes-right"><LinkLine view={view} /><Clock now={view.now} /></span>
      </div>

      <section className="lanes-board" aria-label="Lanes">
        <div className="lanes-axis">
          <span className="lanes-label" />
          <div className="lanes-track">
            {ticks.map(at => <span key={at} className="lanes-tick" style={{ left: x(at) }}><em className="num">{easternTime(at, tickStep < 60_000)}</em></span>)}
          </div>
          <div className="lanes-win" role="radiogroup" aria-label="Time window">
            {(['auto', '10m', '1h', ...(dayView ? ['today'] : [])] as Window[]).map(value => (
              <button key={value} role="radio" aria-checked={win === value} onClick={() => setWin(value)}>{value}</button>
            ))}
          </div>
        </div>
        <div className="lanes-lanes">
          {seenLanes.map(spans => (
            <div key={spans[0]!.from} className="lanes-lane past seen">
              <span className="lanes-label">
                <StepMark status={spans.at(-1)!.to === undefined ? 'running' : 'done'} />
                {effective === 'today'
                  ? <><span className="lanes-title">{agent.name} · seen on this page</span><span className="num">{spans.length}</span></>
                  : <><span className="lanes-title">{easternTime(spans[0]!.from)}{spans[0]!.active > 1 ? ` · peak ${spans[0]!.active}` : ''}</span>
                    <span className="num">{compactDuration((spans[0]!.to ?? view.now) - spans[0]!.from)}</span></>}
              </span>
              <div className="lanes-track">
                {spans.map(item => <span key={item.from} className="lanes-block" data-status={item.to === undefined ? 'running' : 'done'}
                  style={{ left: x(item.from), width: w(item.from, item.to ?? view.now) }} />)}
              </div>
            </div>
          ))}
          {all.map(run => <Lane key={run.id} run={run} view={view} x={x} w={w} selected={selected?.id === run.id} onPick={() => setPicked(run.id)} />)}
          {[...pastLanes.entries()].reverse().map(([key, turns]) => (
            <div key={key} className="lanes-lane past">
              <span className="lanes-label">
                {effective === 'today'
                  ? <><span className="chip" data-source={turns[0]!.source}>{turns[0]!.source ? sourceName[turns[0]!.source] : 'Turns'}</span><span className="num">{turns.length}</span></>
                  : <><StepMark status={turns[0]!.outcome === 'finished' ? 'done' : 'failed'} /><span className="lanes-title">{turns[0]!.title ?? 'A Hermes turn'}</span></>}
              </span>
              <div className="lanes-track">
                {turns.map(turn => <span key={turn.startedAt} className="lanes-block" data-outcome={turn.outcome}
                  style={{ left: x(turn.startedAt), width: w(turn.startedAt, turn.endedAt) }} />)}
              </div>
            </div>
          ))}
          {nothing && <p className="empty">No work in this window.</p>}
          <span className="lanes-nowline" style={{ left: `calc(var(--label) + (100% - var(--label)) * ${Math.max(0, Math.min(1, (view.now - start) / span))})` }} />
        </div>
      </section>

      <section className="lanes-detail">
        {stepsShown(view) && <section className="lanes-steps" aria-label="Steps">
          <h3 className="eyebrow">{selected ? <>{selected.title ?? 'Current turn'} <SourceChip source={selected.source} /></> : 'Steps'}</h3>
          <ol>
            {!selected && !view.lastRun && <li className="empty">Steps appear here as Kit uses tools.</li>}
            {!selected && view.lastRun?.steps.slice(-7).map(step => <StepRow key={step.id} step={step} now={view.now} dense />)}
            {selected?.steps.slice(-7).map(step => <StepRow key={step.id} step={step} now={view.now} dense />)}
            {selected?.helpers?.map(helper => (
              <li key={helper.id} className="step" data-status={helper.status} data-dense>
                <StepMark status={helper.status} /><Glyph category="agent" size={13} /><span className="step-label">{helper.goal}</span>
                <span className="num step-time">{elapsed(helper.startedAt, helper.endedAt ?? view.now)}</span>
              </li>
            ))}
          </ol>
        </section>}
        <div className="lanes-tele" aria-label="Telemetry">
          {observed && <>
            <Facts view={view} />
            <div className="lanes-chart"><ActiveChart view={view} /></div>
          </>}
          <dl className="lanes-stats" hidden={observed || undefined}>
            <div><dt>Active</dt><dd className="num">{h === 'unknown' ? '–' : view.presence.active}</dd></div>
            {hasHistory(view) && <>
              <div><dt>Turns today</dt><dd className="num">{today.turns}</dd></div>
              <div><dt>Busy</dt><dd className="num">{elapsed(0, today.busyMs)}</dd></div>
              <div><dt>Problems</dt><dd className="num" data-bad={today.problems > 0 || undefined}>{today.problems}</dd></div>
            </>}
            {!hasHistory(view) && view.observedAt !== undefined && <div><dt>Observed</dt><dd className="num small">{easternTime(view.observedAt, true)}</dd></div>}
          </dl>
          {(runs[0]?.model || usage) && <div className="lanes-meters">
            {runs[0]?.model && <p className="tokens num">{runs[0].model}</p>}
            {usage && <Meter label="Context" value={usage.contextPct} />}
          </div>}
          {view.owner?.plan && <div className="lanes-meters"><PlanMeters view={view} /></div>}
        </div>
      </section>
    </div>
  );
}

function Lane({ run, view, x, w, selected, onPick }: { run: StatusRun; view: StatusView; x: (at: number) => string;
  w: (a: number, b: number) => string; selected: boolean; onPick: () => void }) {
  const now = view.now;
  return (
    <>
      <button className="lanes-lane" data-selected={selected || undefined} data-outcome={run.outcome ?? 'live'} onClick={onPick} aria-pressed={selected}>
        <span className="lanes-label">
          <StepMark status={runMark(run)} />
          {run.source && <span className="chip" data-source={run.source}>{sourceName[run.source]}</span>}
          <span className="lanes-title">{run.title ?? 'A Hermes turn'}</span>
          <span className="num">{elapsed(run.startedAt, run.endedAt ?? now)}</span>
        </span>
        <span className="lanes-track">
          <span className="lanes-span" style={{ left: x(run.startedAt), width: w(run.startedAt, run.endedAt ?? now) }} />
          {run.steps.map(step => (
            <span key={step.id} className="lanes-block" data-cat={step.category} data-status={step.status}
              style={{ left: x(step.startedAt), width: w(step.startedAt, step.endedAt ?? now) }}>
              <Glyph category={step.category} size={11} /><em>{step.label}</em>
            </span>
          ))}
          {run.attention && <span className="lanes-attn" style={{ left: x(run.attention.since), width: w(run.attention.since, now) }}>{run.attention.kind === 'approval' ? 'approval' : 'question'}</span>}
        </span>
      </button>
      {(run.helpers ?? []).map(helper => (
        <div key={helper.id} className="lanes-lane helper">
          <span className="lanes-label"><Glyph category="agent" size={12} /><span className="lanes-title">{helper.goal}</span></span>
          <span className="lanes-track">
            <span className="lanes-block" data-cat="agent" data-status={helper.status} style={{ left: x(helper.startedAt), width: w(helper.startedAt, helper.endedAt ?? now) }}>
              <em>helper</em>
            </span>
          </span>
        </div>
      ))}
    </>
  );
}
