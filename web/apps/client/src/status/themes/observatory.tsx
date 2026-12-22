// Observatory: a hero state over the wave, then steps | now | telemetry, with today's ribbon below.
// It has no ambient view: while idle the last turn's steps stay as dim, timestamped history.
import { easternTime } from '@kitbox/shared';
import type { StatusView } from '../model';
import { activeRuns, categoryTotals, currentStep, elapsed, hasHistory, hasOwner, hasSteps, headline, helpersOf, nowLine, tally } from '../model';
import { ActiveChart, AgentMark, Clock, Facts, Glyph, LinkLine, Meter, PlanMeters, Ribbon, RunHeader, SeenRibbon, SourceChip, StateWord, StepMark, StepRow, Stretches, WaveBand } from '../../components/status/parts';
import { detail, factsShown, stepsShown } from './detail';
import './observatory.css';

export default function Observatory({ view }: { view: StatusView }) {
  const h = headline(view);
  const runs = activeRuns(view);
  const line = nowLine(view);
  const today = tally(view);
  const lead = runs[0];
  const leadStep = lead && currentStep(lead);
  const usage = runs.find(run => run.usage)?.usage;
  const all = view.runs ?? [];
  const shown = all.length ? all.slice(-3) : view.lastRun ? [view.lastRun] : [];
  const resting = all.length === 0 && shown.length > 0;
  const helpers = helpersOf(all);
  const cats = categoryTotals(view);
  const maxCat = Math.max(1, ...cats.map(([, n]) => n));
  const attention = runs.some(run => run.attention);
  const level = detail(view);
  const model = lead?.model;
  const showSteps = stepsShown(view);
  const stepsPanel = showSteps && <section className="panel obs-steps" aria-label="Steps">
    <h3 className="eyebrow">{resting ? `Last turn · ended ${easternTime(shown[0]!.endedAt!)}` : 'Steps'}</h3>
    <div className="scroll">
      {shown.length === 0 && <p className="empty">No steps yet. They appear here as Kit uses tools.</p>}
      {shown.map(run => (
        <section key={run.id} className="run" data-ended={run.endedAt !== undefined || undefined} data-resting={resting || undefined}>
          <RunHeader run={run} now={view.now} />
          <ol>{run.steps.slice(-8).map(step => <StepRow key={step.id} step={step} now={view.now} />)}</ol>
          {run.steps.length > 8 && <p className="more">+ {run.steps.length - 8} earlier</p>}
        </section>
      ))}
    </div>
  </section>;
  return (
    <div className="theme obs" data-h={h} data-detail={level}>
      <div className="obs-top">
        <AgentMark suffix=" · Status" />
        <LinkLine view={view} />
        <Clock now={view.now} />
      </div>

      <section className="obs-hero" aria-label="State">
        <WaveBand view={view} />
        <div className="obs-hero-text">
          <h2 className="obs-state"><StateWord view={view} /></h2>
          <p className="obs-now" data-tone={line.tone}>
            {leadStep && <Glyph category={leadStep.category} size={18} />}
            <span>{line.text}</span>
          </p>
          {lead?.title && <p className="obs-chat"><SourceChip source={lead.source} />{lead.title}{runs.length > 1 && <em> + {runs.length - 1} more</em>}</p>}
        </div>
      </section>

      {level === 0 ? (factsShown(view) ? <section className="obs-observed" data-steps={showSteps || undefined}>
        {stepsPanel}
        <div className="obs-facts"><Facts view={view} /></div>
        <section className="panel obs-chart" aria-label="Active turns">
          <h3 className="eyebrow">Active turns <span className="num">since {easternTime(view.watchedSince!)}</span></h3>
          <div className="obs-chart-body"><ActiveChart view={view} /></div>
        </section>
        {!showSteps && <section className="panel obs-stretches" aria-label="Seen on this page">
          <h3 className="eyebrow">Seen on this page <span className="num">{view.seen?.length ?? 0}</span></h3>
          <Stretches view={view} limit={10} />
        </section>}
      </section> : <>
        {stepsPanel && <section className="obs-observed" data-steps>{stepsPanel}</section>}
        {!showSteps && <section className="panel obs-seen" aria-label="Seen on this page">
          <div className="obs-seen-head">
            <h3 className="eyebrow">Seen on this page</h3>
            <span className="num">{h === 'unknown' ? '–' : view.presence.active} active</span>
            <span className="tokens num">Observed {view.observedAt !== undefined ? easternTime(view.observedAt, true) : '–'}</span>
          </div>
          <SeenRibbon view={view} />
        </section>}
      </>) : <section className="obs-cols">
        {hasSteps(view) && stepsPanel}

        {(hasOwner(view) || attention) && <div className="obs-mid">
          {attention && (
            <div className="panel attention">
              <h3 className="eyebrow">Needs you</h3>
              <p>{line.text}</p>
            </div>
          )}
          {hasOwner(view) && <section className="panel" aria-label="Running chats">
            <h3 className="eyebrow">Running chats <span className="num">{runs.length}</span></h3>
            <ul className="chats">
              {runs.length === 0 && <li className="empty">None running.</li>}
              {runs.map(run => {
                const step = currentStep(run);
                return (
                  <li key={run.id}>
                    <SourceChip source={run.source} />
                    <span className="chat-title">{run.title ?? 'A Hermes turn'}</span>
                    <span className="num">{elapsed(run.startedAt, view.now)}</span>
                    {step && <span className="chat-step"><Glyph category={step.category} size={13} />{step.label}</span>}
                  </li>
                );
              })}
            </ul>
          </section>}
          {hasOwner(view) && <section className="panel" aria-label="Helper agents">
            <h3 className="eyebrow">Helper agents <span className="num">{helpers.filter(helper => helper.status === 'running').length}</span></h3>
            <ul className="helpers">
              {helpers.length === 0 && <li className="empty">No helpers this turn.</li>}
              {helpers.map(helper => (
                <li key={helper.id} data-status={helper.status}>
                  <StepMark status={helper.status} />
                  <span>{helper.goal}</span>
                  <span className="num">{elapsed(helper.startedAt, helper.endedAt ?? view.now)}</span>
                </li>
              ))}
            </ul>
          </section>}
        </div>}

        <aside className="panel obs-tele" aria-label="Telemetry">
          <h3 className="eyebrow">Telemetry</h3>
          {hasHistory(view) && <div className="cats">
            {cats.map(([c, n]) => (
              <div key={c} className="cat-row" data-cat={c}><Glyph category={c} size={13} /><span className="cat-bar"><span style={{ width: `${n / maxCat * 100}%` }} /></span><span className="num">{n}</span></div>
            ))}
          </div>}
          {(model || usage || (view.owner?.background ?? 0) > 0) && <div className="meters">
            <p className="model num">{[model, view.owner?.background ? `${view.owner.background} background` : ''].filter(Boolean).join(' · ')}</p>
            {usage && <Meter label="Context" value={usage.contextPct} />}
          </div>}
          {view.owner?.plan && <div className="meters"><PlanMeters view={view} /></div>}
          <p className="tokens num">Observed {view.observedAt !== undefined ? easternTime(view.observedAt, true) : '–'}</p>
        </aside>
      </section>}

      {hasHistory(view) && <footer className="obs-foot">
        <span className="eyebrow">Today <span className="num">{today.turns} turns · {today.finished} ✓ · {today.problems} ✕</span></span>
        <Ribbon view={view} />
      </footer>}
    </div>
  );
}
