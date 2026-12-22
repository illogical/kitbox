// Flight log: a live tree of runs, steps and helpers, like a CI log, with a slim status rail.
// With presence alone, the log lists the work spans this page observed.
import { easternTime } from '@kitbox/shared';
import type { StatusView } from '../model';
import { activeRuns, agent, categoryTotals, elapsed, hasHistory, hasOwner, hasSteps, headline, nowLine, sourceName, tally, todayTurns } from '../model';
import { ActiveChart, AgentMark, Clock, Facts, Glyph, LinkLine, Meter, PlanMeters, Ribbon, StateWord, StepMark, runMark, seenSpans } from '../../components/status/parts';
import { detail, factsShown, stepsShown } from './detail';
import './flight-log.css';

export default function FlightLog({ view }: { view: StatusView }) {
  const h = headline(view);
  const runs = activeRuns(view);
  const line = nowLine(view);
  const today = tally(view);
  const usage = runs.find(run => run.usage)?.usage;
  const all = view.runs ?? [];
  const liveIds = new Set(all.map(run => run.startedAt));
  const past = todayTurns(view).filter(turn => !liveIds.has(turn.startedAt)).slice(-12);
  const cats = categoryTotals(view, true);
  const level = detail(view);
  // Without history, the log lists what this page saw. A stretch a listed request already explains is not repeated.
  const resting = level === 0 && all.length === 0 && view.lastRun ? [view.lastRun] : [];
  const listed = [...all, ...resting];
  const explained = (span: { from: number; to?: number | undefined }) => listed.some(run =>
    span.from <= (run.endedAt ?? view.now) + 6000 && (span.to ?? view.now) >= run.startedAt - 6000);
  const seen = hasHistory(view) ? [] : seenSpans(view, 0).filter(span => !explained(span)).slice(-30);
  const live = view.presence.feed === 'available' && h !== 'unknown';
  return (
    <div className="theme flog" data-h={h} data-detail={level}>
      <section className="flog-log" aria-label="Run log">
        <div className="flog-bar">
          <span className="flog-prompt">{agent.name.toLowerCase()}@hermes <em>~/status</em></span>
          <span className="flog-live" data-on={live || undefined}><i className="dot" aria-hidden="true" />{live ? 'live' : 'offline'}</span>
        </div>
        <div className="flog-scroll">
          <div className="flog-tail">
            {seen.map(span => (
              <div key={span.from} className="flog-run past" data-outcome={span.to === undefined ? 'live' : 'seen'}>
                <span className="flog-time num">{easternTime(span.from, true)}</span>
                <StepMark status={span.to === undefined ? 'running' : 'done'} />
                <span className="flog-src">presence</span>
                <span className="flog-title">{span.to === undefined ? 'working' : 'worked'}{span.active > 1 ? ` · peak ${span.active}` : ''}</span>
                <span className="flog-dur num">{elapsed(span.from, span.to ?? view.now)}</span>
              </div>
            ))}
            {past.map(turn => (
              <div key={turn.startedAt} className="flog-run past" data-outcome={turn.outcome}>
                <span className="flog-time num">{easternTime(turn.startedAt)}</span>
                <StepMark status={turn.outcome === 'finished' ? 'done' : 'failed'} />
                <span className="flog-src">{turn.source ? sourceName[turn.source] : 'turn'}</span>
                <span className="flog-title">{turn.title ?? `${turn.steps} steps`}</span>
                <span className="flog-dur num">{turn.steps} steps · {elapsed(turn.startedAt, turn.endedAt)}</span>
              </div>
            ))}
            {listed.map(run => (
              <div key={run.id} className="flog-run" data-outcome={run.outcome ?? 'live'}>
                <div className="flog-head">
                  <span className="flog-time num">{easternTime(run.startedAt, true)}</span>
                  <StepMark status={runMark(run)} />
                  <span className="flog-src">{run.source ? sourceName[run.source] : 'turn'}</span>
                  <span className="flog-title">{run.title ?? 'A Hermes turn'}</span>
                  <span className="flog-dur num">{elapsed(run.startedAt, run.endedAt ?? view.now)}</span>
                </div>
                <ol className="flog-tree">
                  {run.steps.map(step => (
                    <li key={step.id} data-status={step.status}>
                      <span className="branch" aria-hidden="true" />
                      <StepMark status={step.status} />
                      <Glyph category={step.kind === 'agent' ? 'agent' : step.category} size={13} />
                      <span className="flog-label">{step.label}</span>
                      <span className="flog-dur num">{elapsed(step.startedAt, step.endedAt ?? view.now)}</span>
                    </li>
                  ))}
                  {run.attention && (
                    <li data-status="attention"><span className="branch" aria-hidden="true" /><span className="flog-wait" aria-hidden="true">!</span>
                      <span className="flog-label">{run.attention.kind === 'approval' ? 'waiting for approval in Hermes Web' : 'waiting for your answer'}</span>
                      <span className="flog-dur num">{elapsed(run.attention.since, view.now)}</span></li>
                  )}
                  {(run.helpers ?? []).map(helper => (
                    <li key={helper.id} data-status={helper.status} className="flog-helper">
                      <span className="branch" aria-hidden="true" />
                      <StepMark status={helper.status} />
                      <Glyph category="agent" size={13} />
                      <span className="flog-label">helper · {helper.goal}</span>
                      <span className="flog-dur num">{elapsed(helper.startedAt, helper.endedAt ?? view.now)}</span>
                    </li>
                  ))}
                  {run.endedAt !== undefined && (
                    <li data-status={run.outcome === 'finished' ? 'done' : 'failed'} className="flog-end"><span className="branch end" aria-hidden="true" />
                      <span className="flog-label">{run.outcome} · {run.steps.length} steps in {elapsed(run.startedAt, run.endedAt)}</span></li>
                  )}
                </ol>
              </div>
            ))}
            {runs.length === 0 && h !== 'working' && <p className="flog-cursor">{h === 'unknown' ? 'feed lost · waiting to reconnect' : 'standing by'}<span className="caret" aria-hidden="true" /></p>}
          </div>
        </div>
      </section>

      <aside className="flog-rail" aria-label="Status">
        <div className="flog-id"><AgentMark /><Clock now={view.now} /></div>
        <h2 className="flog-state"><StateWord view={view} /></h2>
        <p className="flog-now" data-tone={line.tone}>{line.text}</p>
        <dl className="flog-stats">
          <div><dt>Active</dt><dd className="num">{h === 'unknown' ? '–' : view.presence.active}</dd></div>
          {stepsShown(view) && <div><dt>Steps live</dt><dd className="num">{runs.reduce((sum, run) => sum + run.steps.length, 0)}</dd></div>}
          {hasOwner(view) && <div><dt>Helpers</dt><dd className="num">{runs.reduce((sum, run) => sum + (run.helpers ?? []).filter(helper => helper.status === 'running').length, 0)}</dd></div>}
          {hasHistory(view) && <div><dt>Today</dt><dd className="num">{today.turns}</dd></div>}
        </dl>
        {level === 0 && factsShown(view) && <div className="flog-observed">
          <Facts view={view} />
          <div className="flog-chart"><ActiveChart view={view} /></div>
        </div>}
        {stepsShown(view) && <div className="flog-cats" aria-label="Tools this turn">
          {cats.map(([c, n]) => <span key={c} data-cat={c} data-zero={n === 0 || undefined}><Glyph category={c} size={13} /><b className="num">{n}</b></span>)}
        </div>}
        {(runs[0]?.model || usage || view.owner?.plan) && <div className="flog-meters">
          {runs[0]?.model && <p className="model num">{runs[0].model}{view.owner?.background ? ` · ${view.owner.background} bg` : ''}</p>}
          {usage && <Meter label="Context" value={usage.contextPct} />}
          <PlanMeters view={view} />
        </div>}
        <div className="flog-foot">
          {hasHistory(view) && <Ribbon view={view} compact />}
          <LinkLine view={view} />
        </div>
      </aside>
    </div>
  );
}
