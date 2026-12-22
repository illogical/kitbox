// Bento: tiles that reflow by width and by what data exists. Each tile is a candidate card for a
// future all-agents view.
import { easternTime } from '@kitbox/shared';
import type { StatusView } from '../model';
import { activeRuns, categoryTotals, currentStep, elapsed, hasHistory, hasOwner, hasSteps, headline, helpersOf, nowLine, pace, tally, todayTurns } from '../model';
import { ActiveChart, AgentMark, Clock, Facts, Glyph, LinkLine, Ribbon, SourceChip, StateWord, StepMark, StepRow, WaveBand, longDate, planTone, resetPhrase } from '../../components/status/parts';
import { detail, factsShown, stepsShown } from './detail';
import './bento.css';

export default function Bento({ view }: { view: StatusView }) {
  const h = headline(view);
  const runs = activeRuns(view);
  const line = nowLine(view);
  const today = tally(view);
  const usage = runs.find(run => run.usage)?.usage;
  const all = view.runs ?? [];
  // Without a running request, the last one stays as dim history.
  const resting = all.length === 0 && view.lastRun !== undefined;
  const steps = (resting ? view.lastRun!.steps : all.flatMap(run => run.steps)).slice(-10);
  const showSteps = stepsShown(view);
  const level = detail(view);
  const helpers = helpersOf(all);
  const cats = categoryTotals(view);
  const total = Math.max(1, cats.reduce((sum, [, n]) => sum + n, 0));
  const attention = runs.find(run => run.attention)?.attention;
  const plan = view.owner?.plan;
  const model = [runs[0]?.model, usage && `context ${usage.contextPct}%`].filter(Boolean).join(' · ');
  return (
    <div className="theme bento" data-h={h} data-detail={level} data-plan={plan?.windows.length ? '' : undefined}
      data-facts={level === 0 && factsShown(view) ? '' : undefined} data-steps={level === 0 && showSteps ? '' : undefined}>
      <section className="tile t-state" aria-label="State">
        <WaveBand view={view} />
        <AgentMark />
        <h2><StateWord view={view} /></h2>
        <p className="t-now" data-tone={line.tone}>{line.text}</p>
      </section>

      <section className="tile t-clock" aria-label="Clock">
        <Clock now={view.now} />
        <span className="t-date">{longDate(view.now)}</span>
        <LinkLine view={view} />
      </section>

      <section className="tile t-focus" data-tone={attention ? 'attention' : runs.length || view.presence.active ? 'live' : 'calm'} aria-label="Focus">
        <h3 className="eyebrow">{attention ? 'Needs you' : h === 'working' ? 'Active' : 'Quiet'}</h3>
        {attention
          ? <><p className="big num">{elapsed(attention.since, view.now)}</p><p>{attention.kind === 'approval' ? 'Approval' : 'Question'} waiting in Hermes Web</p></>
          : <><p className="big num">{h === 'unknown' ? '–' : view.presence.active}</p>
            <p>{view.presence.active === 1 ? 'turn running' : 'turns running'}{view.workingSince !== undefined && h === 'working' ? ` · ${elapsed(view.workingSince, view.now)}` : ''}</p></>}
      </section>

      {level === 0 && factsShown(view) && <>
        <section className="tile t-facts" aria-label="Seen on this page"><Facts view={view} /></section>
        <section className="tile t-chart" aria-label="Active turns">
          <h3 className="eyebrow">Active turns <span className="num">since {easternTime(view.watchedSince!)}</span></h3>
          <div className="t-chart-body"><ActiveChart view={view} /></div>
        </section>
      </>}

      {showSteps && <section className="tile t-steps" aria-label="Steps">
        <h3 className="eyebrow">{resting ? `Last request · ended ${easternTime(view.lastRun!.endedAt ?? view.now)}` : 'Steps'} <span className="num">{resting ? view.lastRun!.steps.length : all.reduce((sum, run) => sum + run.steps.length, 0)}</span></h3>
        <ol data-resting={resting || undefined}>
          {steps.length === 0 && <li className="empty">Steps appear here as Kit uses tools.</li>}
          {steps.map(step => <StepRow key={step.id} step={step} now={view.now} dense />)}
        </ol>
      </section>}

      {hasOwner(view) && <section className="tile t-chats" aria-label="Chats">
        <h3 className="eyebrow">Chats</h3>
        <ul>
          {runs.length === 0 && todayTurns(view).slice(-3).reverse().map(turn => (
            <li key={turn.startedAt} className="past"><StepMark status={turn.outcome === 'finished' ? 'done' : 'failed'} /><SourceChip source={turn.source} />
              <span className="chat-title">{turn.title ?? 'A Hermes turn'}</span><span className="num">{easternTime(turn.endedAt)}</span></li>
          ))}
          {runs.map(run => {
            const step = currentStep(run);
            return (
              <li key={run.id}>
                <StepMark status="running" /><SourceChip source={run.source} />
                <span className="chat-title">{run.title ?? 'A Hermes turn'}</span><span className="num">{elapsed(run.startedAt, view.now)}</span>
                {step && <span className="chat-step"><Glyph category={step.category} size={13} />{step.label}</span>}
              </li>
            );
          })}
        </ul>
      </section>}

      {hasOwner(view) && <section className="tile t-helpers" aria-label="Helpers">
        <h3 className="eyebrow">Helpers <span className="num">{helpers.filter(helper => helper.status === 'running').length}</span></h3>
        <ul>
          {helpers.length === 0 && <li className="empty">No helper agents.</li>}
          {helpers.map(helper => (
            <li key={helper.id}><StepMark status={helper.status} /><span>{helper.goal}</span>
              <span className="num">{elapsed(helper.startedAt, helper.endedAt ?? view.now)}</span></li>
          ))}
        </ul>
      </section>}

      {plan?.windows.map((window, index) => (
        <section key={window.label} className={`tile t-metric m${index + 1}`} aria-label={`${window.label} left`}>
          <h3 className="eyebrow">{window.label} left</h3>
          <Ring value={100 - window.usedPct} tone={planTone(window.usedPct)} />
          <p className="num">resets {resetPhrase(window.resetsAt, view.now)}</p>
        </section>
      ))}

      {level > 0 && hasSteps(view) && <section className="tile t-metric m3" aria-label="Pace">
        <h3 className="eyebrow">Pace</h3>
        <p className="big num">{pace(view)}<small> tools / 10 min</small></p>
        {model && <p className="num">{model}</p>}
      </section>}

      {hasHistory(view) && <section className="tile t-cats" aria-label="Tools today">
        <h3 className="eyebrow">Tools today</h3>
        <div className="stack">
          {cats.map(([c, n]) => n > 0 && <span key={c} data-cat={c} style={{ flexGrow: n / total }} />)}
        </div>
        <ul className="legend">{cats.map(([c, n]) => <li key={c}><Glyph category={c} size={12} /><span className="num">{n}</span></li>)}</ul>
      </section>}

      {hasHistory(view) && <section className="tile t-today" aria-label="Today">
        <div className="t-today-head">
          <h3 className="eyebrow">Today</h3>
          <span className="num">{today.turns} turns</span><span className="num">{today.steps} steps</span>
          <span className="num">busy {elapsed(0, today.busyMs)}</span>
          <span className="num" data-bad={today.problems > 0 || undefined}>{today.problems} problems</span>
        </div>
        <Ribbon view={view} />
      </section>}
    </div>
  );
}

function Ring({ value, tone }: { value: number; tone: string }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <svg className="gauge" viewBox="0 0 64 64" role="img" aria-label={`${value}%`}>
      <circle cx="32" cy="32" r={r} className="ring-track" />
      <circle cx="32" cy="32" r={r} className="ring-fill" stroke={tone} strokeDasharray={`${c * value / 100} ${c}`} />
      <text x="32" y="37" textAnchor="middle" className="num">{value}%</text>
    </svg>
  );
}
