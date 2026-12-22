// Bento: tiles that reflow by width and by what data exists. Each tile is a candidate card for a
// future all-agents view.
import { easternTime } from '@kitbox/shared';
import { useLayoutEffect, useRef, useState } from 'react';
import type { StatusRun, StatusView } from '../model';
import { activeRuns, categoryTotals, compactDuration, currentStep, elapsed, hasHistory, hasOwner, hasSteps, headline, nowLine, pace, tally, todayTurns } from '../model';
import { ActiveChart, AgentMark, Clock, Facts, Glyph, LinkLine, Ribbon, SourceChip, StateWord, StepMark, WaveBand, runMark, longDate, planTone, resetPhrase } from '../../components/status/parts';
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
  const shownRuns = runsToShow(all, resting ? view.lastRun : undefined);
  const showSteps = stepsShown(view);
  const level = detail(view);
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
        <h3 className="eyebrow">{resting ? 'Last turn' : 'Steps'} <span className="num">{resting ? '' : all.reduce((sum, run) => sum + run.steps.length, 0)}</span></h3>
        <div className="b-runs">
          {shownRuns.length === 0 && <p className="empty">Steps appear here as Kit uses tools.</p>}
          {shownRuns.map(({ run, open }) => <BentoRun key={run.id} run={run} now={view.now} open={open} resting={resting} />)}
        </div>
      </section>}

      {hasOwner(view) && <section className="tile t-chats" aria-label="Chats">
        <h3 className="eyebrow">Chats{runs.length > 0 && <span className="num">{runs.length} running</span>}</h3>
        <ul>
          {runs.map(run => {
            const step = currentStep(run);
            const helping = (run.helpers ?? []).filter(helper => helper.status === 'running').length;
            return (
              <li key={run.id}>
                <StepMark status="running" /><SourceChip source={run.source} />
                <span className="chat-title">{run.title ?? 'A Hermes turn'}</span><span className="num">{elapsed(run.startedAt, view.now)}</span>
                {(step || helping > 0) && <span className="chat-step">{step && <><Glyph category={step.category} size={13} /><span>{step.label}</span></>}
                  {helping > 0 && <em>{helping === 1 ? '1 helper' : `${helping} helpers`}</em>}</span>}
              </li>
            );
          })}
          {todayTurns(view).slice(-12).reverse().map(turn => (
            <li key={turn.startedAt} className="past"><StepMark status={turn.outcome === 'finished' ? 'done' : 'failed'} /><SourceChip source={turn.source} />
              <span className="chat-title">{turn.title ?? 'A Hermes turn'}</span><span className="num">{easternTime(turn.endedAt)}</span></li>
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

      {hasHistory(view) && <section className="tile t-cats" aria-label="Tools today">
        <h3 className="eyebrow">Tools today</h3>
        <div className="stack">
          {cats.map(([c, n]) => n > 0 && <span key={c} data-cat={c} style={{ flexGrow: n / total }} />)}
        </div>
        <ul className="legend">{cats.map(([c, n]) => <li key={c}><Glyph category={c} size={12} /><span className="num">{n}</span></li>)}</ul>
        {hasSteps(view) && <p className="t-pace num"><b>{pace(view)}</b> tools in the last 10 min{model && ` · ${model}`}</p>}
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

// Which chats the step list shows. Running chats are open, oldest first; while any runs, the three
// latest ended ones fold to a line each above them. With nothing running, the latest one stays open.
function runsToShow(all: StatusRun[], last?: StatusRun) {
  if (last) return [{ run: last, open: true }];
  const running = all.filter(run => run.endedAt === undefined);
  const ended = all.filter(run => run.endedAt !== undefined).slice(running.length ? -3 : -4);
  const latest = running.length ? undefined : ended.at(-1);
  const byStart = (a: StatusRun, b: StatusRun) => a.startedAt - b.startedAt;
  return [...ended.sort(byStart), ...running.sort(byStart)].map(run => ({ run, open: run.endedAt === undefined || run === latest }));
}

const stepTime = (ms: number) => ms < 1000 ? '<1s' : compactDuration(ms);

// One chat's steps, newest at the bottom: as many as fit, with a count of the earlier ones it hides.
// Helpers and a waiting prompt sit inline at the time they began.
function BentoRun({ run, now, open, resting }: { run: StatusRun; now: number; open: boolean; resting: boolean }) {
  const list = useRef<HTMLOListElement>(null);
  const [hidden, setHidden] = useState(0);
  const [full, setFull] = useState(false);
  // Steps start at the top while they fit; once they overflow, the newest stay in view.
  useLayoutEffect(() => {
    const ol = list.current;
    if (!ol) { if (hidden) setHidden(0); return; }
    // scrollHeight misses what clips at the top once the list is end-aligned, so add up the rows.
    let used = 0;
    for (const li of ol.children) used += (li as HTMLElement).offsetHeight;
    const over = used > ol.clientHeight + 1;
    if (over !== full) setFull(over);
    const top = ol.getBoundingClientRect().top - 1;
    let count = 0;
    if (over) for (const li of ol.children) if (li.getBoundingClientRect().top < top) count++;
    if (count !== hidden) setHidden(count);
  });
  const done = run.steps.filter(step => step.status === 'done').length;
  const rows = [
    ...run.steps.map(step => ({ key: step.id, at: step.startedAt, status: step.status, glyph: step.kind === 'agent' ? 'agent' as const : step.category,
      label: step.label, ms: (step.endedAt ?? now) - step.startedAt, helper: false })),
    ...(run.helpers ?? []).map(helper => ({ key: helper.id, at: helper.startedAt, status: helper.status, glyph: 'agent' as const,
      label: helper.goal, ms: (helper.endedAt ?? now) - helper.startedAt, helper: true })),
  ].sort((a, b) => a.at - b.at);
  const longest = Math.max(1000, ...rows.map(row => row.ms));
  return (
    <section className="b-run" data-open={open || undefined} data-ended={run.endedAt !== undefined || undefined} data-resting={resting || undefined}>
      <div className="b-run-head">
        <StepMark status={runMark(run)} />
        <SourceChip source={run.source} />
        <span className="b-run-title">{run.title ?? 'A Hermes turn'}</span>
        <span className="num b-run-meta">{open && hidden > 0 && <em>+{hidden} earlier · </em>}{done}/{run.steps.length} · {elapsed(run.startedAt, run.endedAt ?? now)}</span>
      </div>
      {open && <ol ref={list} data-full={full || undefined}>
        {rows.map(row => (
          <li key={row.key} className="b-step" data-status={row.status} data-helper={row.helper || undefined}>
            <StepMark status={row.status} />
            <Glyph category={row.glyph} size={13} />
            <span className="b-label">{row.helper ? <><em>Helper</em> {row.label}</> : row.label}</span>
            <span className="b-dur num"><i style={{ width: `${Math.min(100, row.ms / longest * 100)}%` }} />{stepTime(row.ms)}</span>
          </li>
        ))}
        {run.attention && run.endedAt === undefined && (
          <li className="b-step" data-status="attention"><span className="b-wait" aria-hidden="true">!</span><span />
            <span className="b-label">{run.attention.kind === 'approval' ? 'Waiting for approval in Hermes Web' : 'Waiting for your answer in Hermes Web'}</span>
            <span className="b-dur num">{stepTime(now - run.attention.since)}</span></li>
        )}
      </ol>}
    </section>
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
