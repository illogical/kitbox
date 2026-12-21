import { easternTime } from '@kitbox/shared';
import type { Snapshot } from '../model';
import { activeRuns, currentStep, elapsed, headline } from '../model';
import { Clock, Gated, Glyph, LinkLine, Meter, Ribbon, RunHeader, SourceChip, StateWord, StepMark, StepRow, WaveBand, categoryTotals, nowLine, tally } from '../parts';

export function Observatory({ snapshot }: { snapshot: Snapshot }) {
  const h = headline(snapshot);
  const runs = activeRuns(snapshot);
  const ambient = h === 'standing_by' || h === 'connecting' || (h === 'unknown' && !snapshot.workingSince);
  const line = nowLine(snapshot);
  const today = tally(snapshot);
  const lead = runs[0];
  const usage = runs.find(run => run.usage)?.usage;
  const shown = snapshot.runs.slice(-3);
  const helpers = snapshot.runs.flatMap(run => run.helpers.map(helper => ({ helper, run })));
  const cats = categoryTotals(snapshot);
  const maxCat = Math.max(1, ...cats.map(([, n]) => n));
  return (
    <main className="c1" data-h={h} data-mode={ambient ? 'ambient' : 'active'}>
      <header className="c1-top">
        <span className="eyebrow agent-mark"><b>{snapshot.agent.monogram}</b>{snapshot.agent.name} · Status</span>
        <LinkLine snapshot={snapshot} />
        <Clock now={snapshot.now} />
      </header>

      <section className="c1-hero" data-level="1">
        <WaveBand snapshot={snapshot} />
        <div className="c1-hero-text">
          <h1 className="c1-state"><StateWord snapshot={snapshot} /></h1>
          <p className="c1-now" data-tone={line.tone} data-level="2">
            {lead && currentStep(lead) && <Glyph category={currentStep(lead)!.category} size={18} />}
            <span>{line.text}</span>
          </p>
          {lead?.title && <p className="c1-chat" data-level="2"><SourceChip {...(lead.source ? { source: lead.source } : {})} />{lead.title}{runs.length > 1 && <em> + {runs.length - 1} more</em>}</p>}
          {ambient && snapshot.tier > 0 && (
            <dl className="c1-today" data-level="4">
              <div><dt>Turns today</dt><dd className="num">{today.turns}</dd></div>
              <div><dt>Steps</dt><dd className="num">{today.steps}</dd></div>
              <div><dt>Busy</dt><dd className="num">{elapsed(0, today.busyMs)}</dd></div>
              <div><dt>Problems</dt><dd className="num" data-bad={today.problems > 0 || undefined}>{today.problems}</dd></div>
            </dl>
          )}
        </div>
      </section>

      <section className="c1-cols">
        <Gated need={1} tier={snapshot.tier} className="panel c1-steps" label="Steps">
          <h2 className="eyebrow">Steps</h2>
          <div className="scroll" data-level="3">
            {shown.length === 0 && <p className="empty">No steps yet. They appear here as Kit uses tools.</p>}
            {shown.map(run => (
              <section key={run.id} className="run" data-ended={run.endedAt !== undefined || undefined}>
                <RunHeader run={run} now={snapshot.now} />
                <ol>{run.steps.slice(-8).map(step => <StepRow key={step.id} step={step} now={snapshot.now} />)}</ol>
                {run.steps.length > 8 && <p className="more">+ {run.steps.length - 8} earlier</p>}
              </section>
            ))}
          </div>
        </Gated>

        <div className="c1-mid">
          {runs.some(run => run.attention) && (
            <div className="panel attention" data-level="2">
              <h2 className="eyebrow">Needs you</h2>
              <p>{nowLine(snapshot).text}</p>
              <a href="#hermes" className="link-btn">Open Hermes Web</a>
            </div>
          )}
          <Gated need={2} tier={snapshot.tier} className="panel" label="Running chats">
            <h2 className="eyebrow">Running chats <span className="num">{runs.length}</span></h2>
            <ul className="chats" data-level="3">
              {runs.length === 0 && <li className="empty">None running.</li>}
              {runs.map(run => {
                const step = currentStep(run);
                return (
                  <li key={run.id}>
                    <SourceChip {...(run.source ? { source: run.source } : {})} />
                    <span className="chat-title">{run.title}</span>
                    <span className="num">{elapsed(run.startedAt, snapshot.now)}</span>
                    {step && <span className="chat-step"><Glyph category={step.category} size={13} />{step.label}</span>}
                  </li>
                );
              })}
            </ul>
          </Gated>
          <Gated need={2} tier={snapshot.tier} className="panel" label="Helpers">
            <h2 className="eyebrow">Helper agents <span className="num">{helpers.filter(item => item.helper.status === 'running').length}</span></h2>
            <ul className="helpers" data-level="3">
              {helpers.length === 0 && <li className="empty">No helpers this turn.</li>}
              {helpers.map(({ helper }) => (
                <li key={helper.id} data-status={helper.status}>
                  <StepMark status={helper.status} />
                  <span>{helper.goal}</span>
                  <span className="num">{elapsed(helper.startedAt, helper.endedAt ?? snapshot.now)}</span>
                  {helper.tools !== undefined && <small className="num">{helper.tools} tools · {helper.lastTool}</small>}
                </li>
              ))}
            </ul>
          </Gated>
        </div>

        <aside className="panel c1-tele" data-level="4">
          <h2 className="eyebrow">Telemetry</h2>
          <Gated need={1} tier={snapshot.tier} className="cats" label="Tools today">
            {cats.map(([c, n]) => (
              <div key={c} className="cat-row"><Glyph category={c} size={13} /><span className="cat-bar"><span data-cat={c} style={{ width: `${n / maxCat * 100}%` }} /></span><span className="num">{n}</span></div>
            ))}
          </Gated>
          <Gated need={3} tier={snapshot.tier} className="meters" label="Model">
            {usage && <>
              <p className="model num">{usage.model}</p>
              <Meter label="Context" value={usage.contextPct} />
              <Meter label="Cache hit" value={usage.cacheHit} tone="var(--violet)" />
              <Meter label="Speed" value={usage.tps} max={120} unit=" t/s" tone="var(--blue)" />
              <p className="tokens num">{(usage.tokensIn / 1000).toFixed(1)}k in · {(usage.tokensOut / 1000).toFixed(1)}k out</p>
            </>}
            {!usage && <p className="empty">Usage appears during a turn.</p>}
          </Gated>
          <Gated need={2} tier={snapshot.tier} className="meters" label="Plan">
            {snapshot.plan && <Meter label={`Plan · ${snapshot.plan.window}`} value={snapshot.plan.usedPct} tone="var(--peach)" />}
            {snapshot.plan && <p className="tokens num">resets in {Math.floor(snapshot.plan.resetsInMin / 60)}h {snapshot.plan.resetsInMin % 60}m · {snapshot.background} background</p>}
          </Gated>
          <p className="tokens num">Observed {snapshot.observedAt ? easternTime(snapshot.observedAt, true) : '—'} · panel {snapshot.link.panel}</p>
        </aside>
      </section>

      <footer className="c1-foot" data-level="5">
        <Gated need={1} tier={snapshot.tier} className="c1-ribbon" label="Today">
          <span className="eyebrow">Today <span className="num">{today.turns} turns · {today.finished} ✓ · {today.problems} ✕</span></span>
          <Ribbon snapshot={snapshot} />
        </Gated>
      </footer>
    </main>
  );
}
