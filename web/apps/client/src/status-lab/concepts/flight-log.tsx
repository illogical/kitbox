import { easternTime } from '@kitbox/shared';
import type { Snapshot } from '../model';
import { activeRuns, elapsed, headline, sourceName } from '../model';
import { Clock, Gated, Glyph, LinkLine, Meter, Ribbon, StateWord, StepMark, categoryTotals, nowLine, tally } from '../parts';

export function FlightLog({ snapshot }: { snapshot: Snapshot }) {
  const h = headline(snapshot);
  const runs = activeRuns(snapshot);
  const line = nowLine(snapshot);
  const today = tally(snapshot);
  const usage = runs.find(run => run.usage)?.usage;
  const liveIds = new Set(snapshot.runs.map(run => run.startedAt));
  const past = snapshot.history.filter(turn => !liveIds.has(turn.startedAt)).slice(-12);
  const cats = categoryTotals(snapshot, true);
  return (
    <main className="c3" data-h={h}>
      <section className="c3-log" aria-label="Run log">
        <header className="c3-bar">
          <span className="c3-prompt">{snapshot.agent.name.toLowerCase()}@hermes <em>~/status</em></span>
          <span className="c3-live" data-on={snapshot.presence.feed === 'available' || undefined}><i className="dot" />{snapshot.presence.feed === 'available' ? 'live' : 'offline'}</span>
        </header>
        <Gated need={1} tier={snapshot.tier} className="c3-scroll" label="Run log">
          <div className="c3-tail" data-level="3">
            {past.map(turn => (
              <div key={turn.startedAt} className="c3-run past" data-outcome={turn.outcome}>
                <span className="c3-time num">{easternTime(turn.startedAt)}</span>
                <StepMark status={turn.outcome === 'finished' ? 'done' : 'failed'} />
                <span className="c3-src">{turn.source ? sourceName[turn.source] : 'turn'}</span>
                <span className="c3-title">{turn.title ?? `${turn.steps} steps`}</span>
                <span className="c3-dur num">{turn.steps} steps · {elapsed(turn.startedAt, turn.endedAt)}</span>
              </div>
            ))}
            {snapshot.runs.map(run => (
              <div key={run.id} className="c3-run" data-outcome={run.outcome ?? 'live'}>
                <div className="c3-head">
                  <span className="c3-time num">{easternTime(run.startedAt, true)}</span>
                  <StepMark status={run.endedAt === undefined ? 'running' : run.outcome === 'finished' ? 'done' : 'failed'} />
                  <span className="c3-src">{run.source ? sourceName[run.source] : 'turn'}</span>
                  <span className="c3-title">{run.title ?? 'A Hermes turn'}</span>
                  <span className="c3-dur num">{elapsed(run.startedAt, run.endedAt ?? snapshot.now)}</span>
                </div>
                <ol className="c3-tree">
                  {run.steps.map(step => (
                    <li key={step.id} data-status={step.status}>
                      <span className="branch" />
                      <StepMark status={step.status} />
                      <Glyph category={step.category} size={13} />
                      <span className="c3-label">{step.label}</span>
                      <span className="c3-dur num">{elapsed(step.startedAt, step.endedAt ?? snapshot.now)}</span>
                    </li>
                  ))}
                  {run.attention && (
                    <li data-status="attention"><span className="branch" /><span className="c3-wait">!</span>
                      <span className="c3-label">{run.attention.kind === 'approval' ? 'waiting for approval in Hermes Web' : 'waiting for your answer'}</span>
                      <span className="c3-dur num">{elapsed(run.attention.since, snapshot.now)}</span></li>
                  )}
                  {run.helpers.map(helper => (
                    <li key={helper.id} data-status={helper.status} className="c3-helper">
                      <span className="branch" />
                      <StepMark status={helper.status} />
                      <Glyph category="agent" size={13} />
                      <span className="c3-label">helper · {helper.goal}{helper.tools !== undefined && <em> · {helper.tools} tools, last {helper.lastTool}</em>}</span>
                      <span className="c3-dur num">{elapsed(helper.startedAt, helper.endedAt ?? snapshot.now)}</span>
                    </li>
                  ))}
                  {run.endedAt !== undefined && (
                    <li data-status={run.outcome === 'finished' ? 'done' : 'failed'} className="c3-end"><span className="branch end" />
                      <span className="c3-label">{run.outcome} · {run.steps.length} steps in {elapsed(run.startedAt, run.endedAt)}</span></li>
                  )}
                </ol>
              </div>
            ))}
            {runs.length === 0 && <p className="c3-cursor">{h === 'unknown' ? 'feed lost · waiting to reconnect' : 'standing by'}<span className="caret" /></p>}
          </div>
        </Gated>
      </section>

      <aside className="c3-rail">
        <div className="c3-id"><span className="eyebrow agent-mark"><b>{snapshot.agent.monogram}</b>{snapshot.agent.name}</span><Clock now={snapshot.now} /></div>
        <h1 className="c3-state" data-level="1"><StateWord snapshot={snapshot} /></h1>
        <p className="c3-now" data-tone={line.tone} data-level="2">{line.text}</p>
        <dl className="c3-stats" data-level="4">
          <div><dt>Active</dt><dd className="num">{snapshot.presence.active}</dd></div>
          <div><dt>Steps live</dt><dd className="num">{snapshot.tier ? runs.reduce((sum, run) => sum + run.steps.length, 0) : '—'}</dd></div>
          <div><dt>Helpers</dt><dd className="num">{snapshot.tier >= 2 ? runs.reduce((sum, run) => sum + run.helpers.filter(helper => helper.status === 'running').length, 0) : '—'}</dd></div>
          <div><dt>Today</dt><dd className="num">{snapshot.tier ? today.turns : '—'}</dd></div>
        </dl>
        <Gated need={1} tier={snapshot.tier} className="c3-cats" label="This turn">
          {cats.map(([c, n]) => <span key={c} data-cat={c} data-zero={n === 0 || undefined}><Glyph category={c} size={13} /><b className="num">{n}</b></span>)}
        </Gated>
        <Gated need={3} tier={snapshot.tier} className="c3-meters" label="Model">
          {usage ? <>
            <p className="model num">{usage.model} · {usage.tps} t/s</p>
            <Meter label="Context" value={usage.contextPct} />
            <Meter label="Cache" value={usage.cacheHit} tone="var(--violet)" />
          </> : <p className="empty">No turn running.</p>}
        </Gated>
        <Gated need={2} tier={snapshot.tier} className="c3-meters" label="Plan">
          {snapshot.plan && <Meter label={`Plan · ${snapshot.plan.window}`} value={snapshot.plan.usedPct} tone="var(--peach)" />}
        </Gated>
        <div className="c3-foot" data-level="5">
          <Gated need={1} tier={snapshot.tier} label="Today"><Ribbon snapshot={snapshot} compact /></Gated>
          <LinkLine snapshot={snapshot} />
        </div>
      </aside>
    </main>
  );
}
