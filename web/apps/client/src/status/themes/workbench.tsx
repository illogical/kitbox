// Workbench: the dashboard as a blue-omarchy VS Code window. The state is the H1 of a live document,
// steps are task-list lines, today's turns fill the minimap and Timeline, failures go to Problems,
// and the status bar changes colour with the state, like VS Code's debug mode. With presence alone,
// the document shows the presence facts and the work spans this page observed.
import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { easternTime } from '@kitbox/shared';
import type { StatusRun, StatusSource, StatusView } from '../model';
import {
  activeRuns, agent, categoryTotals, currentStep, easternHour, elapsed, hasHistory, hasOwner, hasSteps, headline, headlineText,
  helpersOf, linkOk, linkText, nowLine, sourceName, tally, todayTurns,
} from '../model';
import { ActiveChart, Facts, Glyph, StateWord, StepMark, factItems, resetPhrase, runMark, seenSpans } from '../../components/status/parts';
import { detail, factsShown, stepsShown } from './detail';
import './workbench.css';

const sourceLetter: Record<StatusSource, string> = { web: 'W', discord: 'D', cron: 'C', talk: 'T', desktop: 'K' };
const outcomeWord = { finished: 'done', failed: 'failed', interrupted: 'stopped' } as const;

export default function Workbench({ view }: { view: StatusView }) {
  const h = headline(view);
  const runs = activeRuns(view);
  const all = view.runs ?? [];
  const line = nowLine(view);
  const today = tally(view);
  const level = detail(view);
  const steps = stepsShown(view);
  const observed = level === 0 && factsShown(view);
  const lead = runs[0] ?? all.at(-1);
  const resting = all.length === 0;
  // A request that has ended stays on the document as the last one, dim.
  const shown: StatusRun[] = all.length ? all.slice(-3) : view.lastRun ? [view.lastRun] : [];
  const helpers = helpersOf(all);
  const running = helpers.filter(helper => helper.status === 'running').length;
  const attention = runs.find(run => run.attention);
  const problems = todayTurns(view).filter(turn => turn.outcome !== 'finished');
  const usage = runs.find(run => run.usage)?.usage;
  const plan = view.owner?.plan;
  const feedOk = view.presence.feed === 'available' && h !== 'unknown';
  const crumbs = [agent.name, ...(lead?.source ? [sourceName[lead.source]] : []), lead?.title ?? 'status.md'];
  // Step budget: newest lines win, split across the shown runs.
  const budget = Math.max(3, Math.floor(11 / Math.max(1, shown.length)));
  const timer = view.workingSince !== undefined && (h === 'working' || h === 'attention') ? elapsed(view.workingSince, view.now) : undefined;
  const tone = h === 'notice' && view.notice?.outcome === 'interrupted' ? 'interrupted' : h;
  const step = lead && currentStep(lead);

  return (
    <div className="theme wb" data-h={h} data-tone={tone} data-detail={level} data-plan={plan ? true : undefined} data-facts={observed ? true : undefined}>
      <div className="wb-title">
        <span className="wb-lights" aria-hidden="true"><i /><i /><i /></span>
        <span className="wb-command">
          {crumbs.map((crumb, index) => <Fragment key={index}>{index > 0 && <em>›</em>}<span>{crumb}</span></Fragment>)}
        </span>
        <span className="wb-title-right num">{easternTime(view.now)}</span>
      </div>

      <nav className="wb-activity" aria-label="Views">
        <span className="wb-act" data-on aria-hidden="true"><Glyph category="file" size={22} /></span>
        <span className="wb-act" aria-label={h === 'unknown' ? 'Active turns unknown' : `${view.presence.active} active`}><Glyph category="run" size={22} />
          {h === 'unknown' ? <b>?</b> : view.presence.active > 0 && <b className="num">{view.presence.active}</b>}</span>
        <span className="wb-act" aria-hidden="true"><Glyph category="search" size={22} /></span>
        {hasOwner(view) && <span className="wb-act" aria-label={`${running} helpers running`}><Glyph category="agent" size={22} />
          {running > 0 && <b className="num">{running}</b>}</span>}
      </nav>

      <aside className="wb-side">
        <h2 className="wb-side-title">Explorer: {agent.name}</h2>
        {level === 0 && (
          <Section title="Presence">
            <Item mark={<i className="wb-dot" />} label={headlineText(view, h)} meta={h !== 'unknown' && view.presence.active ? `${view.presence.active} active` : ''} />
            <Item mark={<i className="wb-dot" data-ok={linkOk(view.presence) || undefined} />} label={linkText(view.presence)} />
            {view.observedAt !== undefined && <Item mark={<i className="wb-dot" data-dim />} label="Observed" meta={easternTime(view.observedAt, true)} />}
          </Section>
        )}
        {steps && (
          <Section title="Running" count={h === 'unknown' ? undefined : runs.length}>
            {all.length === 0 && <p className="wb-empty">{h === 'unknown' ? 'Not known while the feed is lost.' : 'Nothing running.'}</p>}
            {all.map((run, index) => {
              const now = currentStep(run);
              return (
                <div key={run.id}>
                  <Item mark={<StepMark status={runMark(run)} />} label={run.title ?? `Turn ${index + 1}`} letter={run.source}
                    meta={elapsed(run.startedAt, run.endedAt ?? view.now)} attention={!!run.attention} />
                  {now && <Item child mark={<Glyph category={now.category} size={13} />} label={now.label} />}
                </div>
              );
            })}
          </Section>
        )}
        {level === 0 && (
          <Section title="Seen on this page" count={view.seen?.length ?? 0} grow>
            {(view.seen ?? []).length === 0 && <p className="wb-empty">No work seen yet.</p>}
            {[...seenSpans(view, 0)].reverse().slice(0, 30).map(span => (
              <Item key={span.from} mark={<i className="wb-dot" data-outcome={span.to === undefined ? 'live' : 'finished'} />}
                label={span.to === undefined ? 'Working' : 'Worked'} meta={`${easternTime(span.from)} · ${elapsed(span.from, span.to ?? view.now)}`} dim={span.to !== undefined} />
            ))}
          </Section>
        )}
        {helpers.length > 0 && (
          <Section title="Helpers" count={running}>
            {helpers.map(helper => <Item key={helper.id} mark={<StepMark status={helper.status} />} label={helper.goal} meta={elapsed(helper.startedAt, helper.endedAt ?? view.now)} />)}
          </Section>
        )}
        {hasHistory(view) && (
          <Section title="Timeline" count={today.turns} grow>
            {[...todayTurns(view)].reverse().slice(0, 14).map(turn => (
              <Item key={turn.startedAt} mark={<i className="wb-dot" data-outcome={turn.outcome} />} label={turn.title ?? `${turn.steps} steps`}
                letter={turn.source} meta={easternTime(turn.endedAt)} dim />
            ))}
          </Section>
        )}
      </aside>

      <section className="wb-main">
        <div className="wb-tabs" role="tablist" aria-label="Open turns">
          <span className="wb-tab" data-on role="tab" aria-selected="true"><Glyph category="file" size={13} />kit.status.md</span>
          {runs.filter(run => run.title).map(run => (
            <span key={run.id} className="wb-tab" role="tab" aria-selected="false" data-attn={run.attention ? true : undefined}>
              {run.attention ? <i className="wb-dot" data-attn /> : <span className="spin" aria-hidden="true" />}{run.title}
            </span>
          ))}
        </div>
        <div className="wb-editor">
          <article className="wb-doc">
            <div className="wb-line wb-h1">
              <span className="wb-mark" aria-hidden="true">#</span>
              <h1><StateWord view={view} /></h1>
            </div>
            <div className="wb-line" aria-hidden="true" />
            {attention ? (
              <div className="wb-line wb-callout">
                <span className="wb-mark" aria-hidden="true">&gt;</span>
                <p><b>[!WARNING] Needs you</b><span>{line.text}</span>
                  {attention.title && <small>{attention.title}{attention.source ? ` · ${sourceName[attention.source]}` : ''}</small>}</p>
              </div>
            ) : (
              <div className="wb-line wb-quote" data-tone={line.tone} data-kind={h === 'notice' ? 'caution' : h === 'unknown' ? 'note' : undefined}>
                <span className="wb-mark" aria-hidden="true">&gt;</span>
                <p>{h === 'notice' && <b>[!CAUTION] {view.notice?.outcome === 'interrupted' ? 'Interrupted' : 'Failed'}</b>}
                  {h === 'unknown' && <b>[!NOTE] State unknown</b>}
                  {step && h === 'working' && <Glyph category={step.category} size={16} />}<span>{line.text}</span></p>
              </div>
            )}
            {lead?.title && h !== 'attention' && (
              <div className="wb-line wb-meta"><span className="wb-mark" aria-hidden="true" />
                <p><strong>{lead.title}</strong>{lead.source && <em> · <span data-source={lead.source}>{sourceName[lead.source]}</span></em>}
                  {runs.length > 1 && <em> · +{runs.length - 1} more</em>}{lead.model && <em> · {lead.model}</em>}</p>
              </div>
            )}
            <div className="wb-line" aria-hidden="true" />

            {observed && !steps && <ObservedLines view={view} />}
            {!steps && <PresenceFence view={view} />}
            {steps && <>
              {shown.map((run, index) => (
                <div key={run.id} className="wb-run" data-resting={resting || run.endedAt !== undefined || undefined}>
                  <div className="wb-line wb-h2">
                    <span className="wb-mark" aria-hidden="true">{shown.length > 1 ? '###' : '##'}</span>
                    <h2>{resting ? 'Last turn' : run.title ?? (shown.length > 1 ? `Turn ${index + 1}` : 'Steps')}
                      <em className="num"> · {run.steps.filter(item => item.status === 'done').length}/{run.steps.length}
                        {run.endedAt !== undefined && run.outcome ? ` · ${outcomeWord[run.outcome]} ${easternTime(run.endedAt)}` : ` · ${elapsed(run.startedAt, view.now)}`}</em></h2>
                  </div>
                  {run.steps.length > budget && <div className="wb-line wb-fold"><span className="wb-mark" aria-hidden="true" /><p>⋯ {run.steps.length - budget} earlier steps</p></div>}
                  {run.steps.length === 0 && <div className="wb-line"><span className="wb-mark" aria-hidden="true">-</span><p className="wb-dim">Waiting for the first step…</p></div>}
                  {run.steps.slice(-budget).map(item => (
                    <div key={item.id} className="wb-line wb-task" data-status={item.status}>
                      <span className="wb-mark" aria-hidden="true">-</span>
                      <span className="wb-box" aria-hidden="true">[{item.status === 'done' ? 'x' : item.status === 'failed' ? '!' : ' '}]</span>
                      <StepMark status={item.status} />
                      <Glyph category={item.category} size={14} />
                      <span className="wb-label">{item.label}</span>
                      <span className="wb-dur num">{elapsed(item.startedAt, item.endedAt ?? view.now)}</span>
                    </div>
                  ))}
                  {run.attention && (
                    <div className="wb-line wb-task" data-status="attention"><span className="wb-mark" aria-hidden="true">-</span>
                      <span className="wb-box" aria-hidden="true">[?]</span><i className="wb-dot" data-attn /><span />
                      <span className="wb-label">{run.attention.kind === 'approval' ? 'waiting for approval in Hermes Web' : 'waiting for your answer'}</span>
                      <span className="wb-dur num">{elapsed(run.attention.since, view.now)}</span></div>
                  )}
                </div>
              ))}
              {shown.length === 0 && <div className="wb-line"><span className="wb-mark" aria-hidden="true" /><p className="wb-dim">{h === 'unknown' ? 'Steps return with the presence feed.' : 'No turns yet today.'}</p></div>}
            </>}
            {observed && steps && <ObservedLines view={view} />}
          </article>
          <div className="wb-minimap"><Minimap view={view} /></div>
        </div>
      </section>

      {observed && (
        <section className="wb-panel" data-observed>
          <div className="wb-view">
            <h3 className="wb-view-title">Active turns <b className="num">{view.seen?.length ?? 0}</b></h3>
            <div className="wb-chart"><ActiveChart view={view} /></div>
          </div>
        </section>
      )}

      {level > 0 && steps && (
        <section className="wb-panel">
          <div className="wb-view">
            <h3 className="wb-view-title">Problems <b className="num" data-bad={problems.length > 0 || undefined}>{problems.length}</b></h3>
            {problems.length === 0
              ? <p className="wb-empty">No problems have been detected today.</p>
              : <ul className="wb-problems">{[...problems].reverse().slice(0, 5).map(turn => (
                <li key={turn.startedAt} data-outcome={turn.outcome}><span className="wb-x" aria-hidden="true">{turn.outcome === 'failed' ? '⊗' : '⚠'}</span>
                  <span className="wb-label">{turn.title ?? `Turn · ${turn.steps} steps`}</span><em className="num">{turn.outcome} · {easternTime(turn.endedAt)}</em></li>
              ))}</ul>}
          </div>
          <div className="wb-view">
            <h3 className="wb-view-title">Tools today <b className="num">{categoryTotals(view).reduce((sum, [, n]) => sum + n, 0)}</b></h3>
            <Tools view={view} />
          </div>
          {plan && (
            <div className="wb-view">
              <h3 className="wb-view-title">{plan.name}</h3>
              {plan.windows.map(window => (
                <div key={window.label} className="wb-plan">
                  <span>{window.label} left</span><b className="num" data-low={window.usedPct >= 80 || undefined}>{100 - window.usedPct}%</b>
                  <span className="wb-bar"><i style={{ width: `${100 - window.usedPct}%` }} data-low={window.usedPct >= 80 || undefined} /></span>
                  <em className="num">resets {resetPhrase(window.resetsAt, view.now)}</em>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <footer className="wb-status">
        <span className="wb-remote">⌁ {agent.name}</span>
        <span className="wb-sb-state">{h === 'working' || h === 'attention' ? <span className="wb-sb-spin" aria-hidden="true">⟳</span> : null}{headlineText(view, h)}{timer ? ` ${timer}` : ''}</span>
        <span className="num">{h === 'unknown' ? '?' : view.presence.active} active</span>
        {hasHistory(view) && <span className="num" data-bad={problems.length > 0 || undefined}>⊗ {problems.length}</span>}
        {hasHistory(view) && <span className="num wb-hide-s">{today.turns} turns · busy {elapsed(0, today.busyMs)}</span>}
        <span className="wb-sb-gap" />
        {lead?.model && <span className="wb-hide-s">{lead.model}</span>}
        {usage && <span className="num wb-hide-s">context {usage.contextPct}%</span>}
        {plan && <span className="num wb-hide-s">{plan.windows.map(window => `${window.label === 'Weekly' ? 'wk' : '5h'} ${100 - window.usedPct}%`).join(' · ')}</span>}
        <span className="num" data-bad={!feedOk || undefined}>
          {feedOk ? '✓ Observer' : '✕ Feed lost'}{view.observedAt !== undefined ? ` · ${easternTime(view.observedAt, true)}` : ''}</span>
      </footer>
    </div>
  );
}

function Section({ title, count, grow, children }: { title: string; count?: number | undefined; grow?: boolean; children: ReactNode }) {
  return (
    <section className="wb-sec" data-grow={grow || undefined}>
      <h3><span aria-hidden="true">⌄</span>{title}{count !== undefined && <b className="num">{count}</b>}</h3>
      <div className="wb-sec-body">{children}</div>
    </section>
  );
}

function Item({ mark, label, meta, letter, child, dim, attention }: {
  mark: ReactNode; label: string; meta?: string; letter?: StatusSource | undefined; child?: boolean; dim?: boolean; attention?: boolean;
}) {
  return (
    <div className="wb-item" data-child={child || undefined} data-dim={dim || undefined} data-attn={attention || undefined}>
      {mark}<span className="wb-label">{label}</span>
      {meta && <span className="wb-meta-t num">{meta}</span>}
      {letter && <b className="wb-letter" data-source={letter} title={sourceName[letter]}>{sourceLetter[letter]}</b>}
    </div>
  );
}

// What this page counted since it began watching, as a table in the document.
function ObservedLines({ view }: { view: StatusView }) {
  return (
    <div className="wb-observed">
      <div className="wb-line wb-h2"><span className="wb-mark" aria-hidden="true">##</span>
        <h2>Seen on this page<em className="num"> · since {easternTime(view.watchedSince!)}</em></h2></div>
      {factItems(view).map(item => (
        <div key={item.key} className="wb-line wb-fact">
          <span className="wb-mark" aria-hidden="true">|</span>
          <span className="wb-fact-label">{item.label}</span>
          <b className="num wb-fact-value">{item.value}</b>
          <span className="wb-dim wb-fact-sub">{item.sub}</span>
        </div>
      ))}
    </div>
  );
}

// Presence alone has no steps, so the document shows the presence facts as a highlighted fence.
function PresenceFence({ view }: { view: StatusView }) {
  const h = headline(view);
  const rows: [string, string | number][] = [
    ['state', h === 'unknown' ? 'unknown' : view.presence.state],
    ...(h === 'unknown' ? [] : [['active', view.presence.active] as [string, number]]),
    ['link', linkOk(view.presence) ? 'connected' : 'unavailable'],
    ...(view.observedAt !== undefined ? [['observed', easternTime(view.observedAt, true)] as [string, string]] : []),
    ...(view.workingSince !== undefined && h === 'working' ? [['seen working since', easternTime(view.workingSince, true)] as [string, string]] : []),
  ];
  return (
    <div className="wb-fence">
      <div className="wb-line wb-code"><span className="wb-mark" aria-hidden="true" /><code><i>```</i><u>json</u> <i>presence</i></code></div>
      <div className="wb-line wb-code"><span className="wb-mark" aria-hidden="true" /><code><i>{'{'}</i></code></div>
      {rows.map(([key, value], index) => (
        <div key={key} className="wb-line wb-code"><span className="wb-mark" aria-hidden="true" />
          <code>{'  '}<s>"{key}"</s><i>: </i>{typeof value === 'number' ? <u className="num">{value}</u> : <q>{value}</q>}{index < rows.length - 1 && <i>,</i>}</code></div>
      ))}
      <div className="wb-line wb-code"><span className="wb-mark" aria-hidden="true" /><code><i>{'}'}</i></code></div>
      <div className="wb-line wb-code"><span className="wb-mark" aria-hidden="true" /><code><i>```</i></code></div>
    </div>
  );
}

// Today as a vertical minimap: 7 AM Eastern at the top, now at the bottom, the viewport on now.
// It holds today's turns, or with presence alone the work spans this page saw.
function Minimap({ view }: { view: StatusView }) {
  const turns = todayTurns(view);
  const segments = hasHistory(view)
    ? [...turns.map(turn => ({ from: turn.startedAt, outcome: turn.outcome as string, size: turn.steps })),
      ...activeRuns(view).map(run => ({ from: run.startedAt, outcome: 'live', size: run.steps.length }))]
    : seenSpans(view, 0).map(span => ({ from: span.from, outcome: span.to === undefined ? 'live' : 'finished', size: Math.round((((span.to ?? view.now) - span.from) / 60_000)) }));
  const start = Math.min(easternHour(view.now, 7), segments[0]?.from ?? Infinity, view.now - 2 * 3600_000);
  const end = view.now + 6 * 60_000;
  const y = (at: number) => `${Math.max(0, (at - start) / (end - start)) * 100}%`;
  const hours: number[] = [];
  for (let at = easternHour(view.now, 0); at < end; at += 2 * 3600_000) if (at > start) hours.push(at);
  return (
    <div className="wb-map" role="img" aria-label={`Today: ${segments.length} turns`}>
      {hours.map(at => <span key={at} className="wb-map-hour" style={{ top: y(at) }}><em>{easternTime(at).replace(':00', '').replace(' ', '')}</em></span>)}
      {segments.map(segment => <span key={segment.from} className="wb-map-seg" data-outcome={segment.outcome}
        style={{ top: y(segment.from), width: `${Math.min(100, 30 + segment.size * 5)}%` }} />)}
      <span className="wb-map-view" style={{ top: `calc(${y(view.now)} - 22px)` }} />
    </div>
  );
}

function Tools({ view }: { view: StatusView }) {
  const cats = categoryTotals(view);
  const max = Math.max(1, ...cats.map(([, n]) => n));
  return (
    <ul className="wb-tools">
      {cats.map(([c, n]) => (
        <li key={c} data-cat={c}><Glyph category={c} size={13} /><span className="wb-bar"><i style={{ width: `${n / max * 100}%`, background: `var(--cat-${c})` }} /></span><span className="num">{n}</span></li>
      ))}
    </ul>
  );
}
