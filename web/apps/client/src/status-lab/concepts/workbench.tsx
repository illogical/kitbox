// 5 · Workbench: the dashboard as a blue-omarchy VS Code window. The state is the H1 of a live
// document, steps are task-list lines, today's turns fill the minimap and Timeline, failures go to
// Problems, and the status bar changes colour with the state, like VS Code's debug mode.
import type { ReactNode } from 'react';
import { easternTime } from '@kitbox/shared';
import type { HistoryTurn, Run, Snapshot, Source } from '../model';
import { activeRuns, currentStep, elapsed, headline, headlineText, sourceName } from '../model';
import { Gated, Glyph, StepMark, categoryTotals, nowLine, resetPhrase, tally } from '../parts';
import './workbench.css';

const sourceLetter: Record<Source, string> = { web: 'W', discord: 'D', cron: 'C', talk: 'T', desktop: 'K' };
const outcomeWord = { finished: 'done', failed: 'failed', interrupted: 'stopped' } as const;

export function Workbench({ snapshot }: { snapshot: Snapshot }) {
  const h = headline(snapshot);
  const tier = snapshot.tier;
  const runs = activeRuns(snapshot);
  const line = nowLine(snapshot);
  const today = tally(snapshot);
  const lead = runs[0] ?? snapshot.runs.at(-1);
  const resting = snapshot.runs.length === 0;
  const shown: Run[] = snapshot.runs.length ? snapshot.runs.slice(-3) : snapshot.lastRun ? [snapshot.lastRun] : [];
  const helpers = snapshot.runs.flatMap(run => run.helpers);
  const attention = runs.find(run => run.attention);
  const problems = snapshot.history.filter(turn => turn.outcome !== 'finished');
  const usage = runs.find(run => run.usage)?.usage;
  const crumbs = ['Kit', ...(lead?.source ? [sourceName[lead.source]] : []), lead?.title ?? 'status.md'];
  // Step budget: newest lines win, split across the shown runs.
  const budget = Math.max(3, Math.floor(11 / Math.max(1, shown.length)));
  const timer = snapshot.workingSince !== undefined && (h === 'working' || h === 'attention') ? elapsed(snapshot.workingSince, snapshot.now) : undefined;
  const tone = snapshot.notice?.outcome === 'interrupted' ? 'interrupted' : h;

  return (
    <main className="wb" data-h={h} data-tone={tone}>
      <header className="wb-title">
        <span className="wb-lights" aria-hidden="true"><i /><i /><i /></span>
        <span className="wb-command" data-level="2">
          {crumbs.map((crumb, index) => <span key={index}>{index > 0 && <em>›</em>}{crumb}</span>)}
        </span>
        <span className="wb-title-right num">{easternTime(snapshot.now)}</span>
      </header>

      <nav className="wb-activity" aria-label="Views">
        <span className="wb-act" data-on aria-hidden="true"><Glyph category="file" size={22} /></span>
        <span className="wb-act" aria-label={`${snapshot.presence.active} active`}><Glyph category="run" size={22} />
          {h === 'unknown' ? <b>?</b> : snapshot.presence.active > 0 && <b className="num">{snapshot.presence.active}</b>}</span>
        <span className="wb-act" aria-hidden="true"><Glyph category="search" size={22} /></span>
        <span className="wb-act" aria-hidden="true"><Glyph category="agent" size={22} />
          {helpers.some(helper => helper.status === 'running') && <b className="num">{helpers.filter(helper => helper.status === 'running').length}</b>}</span>
      </nav>

      <aside className="wb-side" data-level="3">
        <h2 className="wb-side-title">Explorer: {snapshot.agent.name}</h2>
        {tier === 0 && (
          <Section title="Presence">
            <Item mark={<i className="wb-dot" />} label={headlineText[h]} meta={snapshot.presence.active ? `${snapshot.presence.active} active` : ''} />
            <Item mark={<i className="wb-dot" data-ok={snapshot.link.feed === 'available' || undefined} />} label={snapshot.link.feed === 'available' ? 'Observer connected' : 'Feed unavailable'} />
            {snapshot.observedAt !== undefined && <Item mark={<i className="wb-dot" data-dim />} label="Observed" meta={easternTime(snapshot.observedAt, true)} />}
          </Section>
        )}
        <Gated need={1} tier={tier} className="wb-gate" label="Running">
          <Section title="Running" count={h === 'unknown' ? undefined : runs.length}>
            {snapshot.runs.length === 0 && <p className="wb-empty">{h === 'unknown' ? 'Not known while the feed is lost.' : 'Nothing running.'}</p>}
            {snapshot.runs.map((run, index) => {
              const step = currentStep(run);
              return (
                <div key={run.id}>
                  <Item mark={<StepMark status={run.endedAt === undefined ? 'running' : run.outcome === 'finished' ? 'done' : 'failed'} />}
                    label={run.title ?? `Turn ${index + 1}`} letter={run.source} meta={elapsed(run.startedAt, run.endedAt ?? snapshot.now)}
                    attention={!!run.attention} />
                  {step && <Item child mark={<Glyph category={step.category} size={13} />} label={step.label} />}
                </div>
              );
            })}
          </Section>
        </Gated>
        <Gated need={2} tier={tier} className="wb-gate" label="Helpers">
          {helpers.length > 0 && (
            <Section title="Helpers" count={helpers.filter(helper => helper.status === 'running').length}>
              {helpers.map(helper => <Item key={helper.id} mark={<StepMark status={helper.status} />} label={helper.goal} meta={elapsed(helper.startedAt, helper.endedAt ?? snapshot.now)} />)}
            </Section>
          )}
        </Gated>
        <Gated need={1} tier={tier} className="wb-gate wb-grow" label="Timeline">
          <Section title="Timeline" count={today.turns} grow>
            {[...snapshot.history].reverse().slice(0, 14).map(turn => (
              <Item key={turn.startedAt} mark={<i className="wb-dot" data-outcome={turn.outcome} />} label={turn.title ?? `${turn.steps} steps`}
                letter={turn.source} meta={easternTime(turn.endedAt)} dim />
            ))}
          </Section>
        </Gated>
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
            <div className="wb-line wb-h1" data-level="1">
              <span className="wb-mark" aria-hidden="true">#</span>
              <h1><span className="wb-state">{headlineText[h]}</span>{timer && <span className="wb-timer num">{timer}</span>}</h1>
            </div>
            <div className="wb-line" aria-hidden="true" />
            {attention ? (
              <div className="wb-line wb-callout" data-kind="warning" data-level="2">
                <span className="wb-mark" aria-hidden="true">&gt;</span>
                <p><b>[!WARNING] Needs you</b><span>{attention.attention!.kind === 'approval' ? 'Approval' : 'A question'} waiting in Hermes Web for <span className="num">{elapsed(attention.attention!.since, snapshot.now)}</span></span>
                  {attention.title && <small>{attention.title}{attention.source ? ` · ${sourceName[attention.source]}` : ''}</small>}</p>
              </div>
            ) : (
              <div className="wb-line wb-quote" data-tone={line.tone} data-kind={h === 'notice' ? 'caution' : h === 'unknown' ? 'note' : undefined} data-level="2">
                <span className="wb-mark" aria-hidden="true">&gt;</span>
                <p>{h === 'notice' && <b>[!CAUTION] {snapshot.notice?.outcome === 'interrupted' ? 'Interrupted' : 'Failed'}</b>}
                  {h === 'unknown' && <b>[!NOTE] Not idle: no data</b>}
                  {lead && currentStep(lead) && h === 'working' && <Glyph category={currentStep(lead)!.category} size={16} />}<span>{line.text}</span></p>
              </div>
            )}
            {lead?.title && h !== 'attention' && (
              <div className="wb-line wb-meta" data-level="2"><span className="wb-mark" aria-hidden="true" />
                <p><strong>{lead.title}</strong>{lead.source && <><em> · </em><span data-source={lead.source}>{sourceName[lead.source]}</span></>}
                  {runs.length > 1 && <em> · +{runs.length - 1} more</em>}{lead.model && <em> · {lead.model}</em>}</p>
              </div>
            )}
            <div className="wb-line" aria-hidden="true" />

            {tier === 0 ? <PresenceFence snapshot={snapshot} /> : (
              <div data-level="3">
                {shown.map((run, index) => (
                  <div key={run.id} className="wb-run" data-resting={resting || run.endedAt !== undefined || undefined}>
                    <div className="wb-line wb-h2">
                      <span className="wb-mark" aria-hidden="true">{shown.length > 1 ? '###' : '##'}</span>
                      <h2>{resting ? 'Last turn' : run.title ?? (shown.length > 1 ? `Turn ${index + 1}` : 'Steps')}
                        <em className="num"> · {run.steps.filter(step => step.status === 'done').length}/{run.steps.length}
                          {run.endedAt !== undefined ? ` · ${outcomeWord[run.outcome!]} ${easternTime(run.endedAt)}` : ` · ${elapsed(run.startedAt, snapshot.now)}`}</em></h2>
                    </div>
                    {run.steps.length > budget && <div className="wb-line wb-fold"><span className="wb-mark" aria-hidden="true" /><p>⋯ {run.steps.length - budget} earlier steps</p></div>}
                    {run.steps.length === 0 && <div className="wb-line wb-task"><span className="wb-mark" aria-hidden="true">-</span><p className="wb-dim">Waiting for the first step…</p></div>}
                    {run.steps.slice(-budget).map(step => (
                      <div key={step.id} className="wb-line wb-task" data-status={step.status}>
                        <span className="wb-mark" aria-hidden="true">-</span>
                        <span className="wb-box" aria-hidden="true">[{step.status === 'done' ? 'x' : step.status === 'failed' ? '!' : ' '}]</span>
                        <StepMark status={step.status} />
                        <Glyph category={step.category} size={14} />
                        <span className="wb-label">{step.label}</span>
                        <span className="wb-dur num">{elapsed(step.startedAt, step.endedAt ?? snapshot.now)}</span>
                      </div>
                    ))}
                    {run.attention && (
                      <div className="wb-line wb-task" data-status="attention"><span className="wb-mark" aria-hidden="true">-</span>
                        <span className="wb-box" aria-hidden="true">[?]</span><i className="wb-dot" data-attn /><span />
                        <span className="wb-label">waiting for you in Hermes Web</span><span className="wb-dur num">{elapsed(run.attention.since, snapshot.now)}</span></div>
                    )}
                  </div>
                ))}
                {shown.length === 0 && <div className="wb-line"><span className="wb-mark" aria-hidden="true" /><p className="wb-dim">{h === 'unknown' ? 'Steps return with the presence feed.' : 'No turns yet today.'}</p></div>}
              </div>
            )}
          </article>
          <Gated need={1} tier={tier} className="wb-minimap" label="Map">
            <Minimap snapshot={snapshot} />
          </Gated>
        </div>
      </section>

      <section className="wb-panel" data-level="4">
        <Gated need={1} tier={tier} className="wb-view" label="Problems">
          <h3 className="wb-view-title">Problems <b className="num" data-bad={problems.length > 0 || undefined}>{problems.length}</b></h3>
          {problems.length === 0
            ? <p className="wb-empty">No problems have been detected today.</p>
            : <ul className="wb-problems">{[...problems].reverse().slice(0, 5).map(turn => (
              <li key={turn.startedAt} data-outcome={turn.outcome}><span className="wb-x" aria-hidden="true">{turn.outcome === 'failed' ? '⊗' : '⚠'}</span>
                <span className="wb-label">{turn.title ?? `Turn · ${turn.steps} steps`}</span><em className="num">{turn.outcome} · {easternTime(turn.endedAt)}</em></li>
            ))}</ul>}
        </Gated>
        <Gated need={1} tier={tier} className="wb-view" label="Tools">
          <h3 className="wb-view-title">Tools today <b className="num">{categoryTotals(snapshot).reduce((sum, [, n]) => sum + n, 0)}</b></h3>
          <Tools snapshot={snapshot} />
        </Gated>
        <Gated need={2} tier={tier} className="wb-view" label="Codex plan">
          <h3 className="wb-view-title">{snapshot.plan?.name ?? 'Codex plan'}</h3>
          {snapshot.plan?.windows.map(w => (
            <div key={w.label} className="wb-plan">
              <span>{w.label} left</span><b className="num" data-low={w.usedPct >= 80 || undefined}>{100 - w.usedPct}%</b>
              <span className="wb-bar"><i style={{ width: `${100 - w.usedPct}%` }} data-low={w.usedPct >= 80 || undefined} /></span>
              <em className="num">resets {resetPhrase(w.resetsAt, snapshot.now)}</em>
            </div>
          ))}
        </Gated>
      </section>

      <footer className="wb-status" data-level="4">
        <span className="wb-remote">⌁ {snapshot.agent.name}</span>
        <span className="wb-sb-state">{h === 'working' || h === 'attention' ? <span className="wb-sb-spin" aria-hidden="true">⟳</span> : null}{headlineText[h]}{timer ? ` ${timer}` : ''}</span>
        <span className="num">{h === 'unknown' ? '?' : snapshot.presence.active} active</span>
        {tier >= 1 && <span className="num" data-bad={problems.length > 0 || undefined}>⊗ {problems.length}</span>}
        {tier >= 1 && <span className="num wb-hide-s">{today.turns} turns · busy {elapsed(0, today.busyMs)}</span>}
        <span className="wb-sb-gap" />
        {lead?.model && <span className="wb-hide-s">{lead.model}</span>}
        {usage && <span className="num wb-hide-s">context {usage.contextPct}%</span>}
        {snapshot.plan && <span className="num wb-hide-s">5h {100 - snapshot.plan.windows[0]!.usedPct}% · wk {100 - snapshot.plan.windows[1]!.usedPct}%</span>}
        <span className="num" data-bad={snapshot.link.feed !== 'available' || undefined}>
          {snapshot.link.feed === 'available' ? '✓ Observer' : '✕ Feed lost'}{snapshot.observedAt !== undefined ? ` · ${easternTime(snapshot.observedAt, true)}` : ''}</span>
        <span className="wb-hide-s">{snapshot.link.panel.toUpperCase()}</span>
      </footer>
    </main>
  );
}

function Section({ title, count, grow, children }: { title: string; count?: number; grow?: boolean; children: ReactNode }) {
  return (
    <section className="wb-sec" data-grow={grow || undefined}>
      <h3><span aria-hidden="true">⌄</span>{title}{count !== undefined && <b className="num">{count}</b>}</h3>
      <div className="wb-sec-body">{children}</div>
    </section>
  );
}

function Item({ mark, label, meta, letter, child, dim, attention }: { mark: ReactNode; label: string; meta?: string; letter?: Source | undefined; child?: boolean; dim?: boolean; attention?: boolean }) {
  return (
    <div className="wb-item" data-child={child || undefined} data-dim={dim || undefined} data-attn={attention || undefined}>
      {mark}<span className="wb-label">{label}</span>
      {meta && <span className="wb-meta-t num">{meta}</span>}
      {letter && <b className="wb-letter" data-source={letter} title={sourceName[letter]}>{sourceLetter[letter]}</b>}
    </div>
  );
}

// Tier 0 has no steps, so the editor shows the presence facts as a syntax-highlighted fence.
function PresenceFence({ snapshot }: { snapshot: Snapshot }) {
  const p = snapshot.presence;
  const rows: [string, string | number][] = [
    ['state', headline(snapshot) === 'unknown' ? 'unknown' : p.state],
    ['active', p.active],
    ['link', snapshot.link.feed === 'available' ? 'connected' : 'unavailable'],
    ...(snapshot.observedAt !== undefined ? [['observed', easternTime(snapshot.observedAt, true)] as [string, string]] : []),
    ...(snapshot.workingSince !== undefined ? [['seen working since', easternTime(snapshot.workingSince, true)] as [string, string]] : []),
  ];
  return (
    <div className="wb-fence" data-level="3">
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

// Today's turns as a vertical minimap: 7 AM at the top, now at the bottom, the viewport slider on now.
function Minimap({ snapshot }: { snapshot: Snapshot }) {
  const day = new Date(snapshot.now); day.setHours(7, 0, 0, 0);
  const start = Math.min(day.getTime(), snapshot.history[0]?.startedAt ?? Infinity);
  const end = snapshot.now + 6 * 60_000;
  const y = (at: number) => `${Math.max(0, (at - start) / (end - start)) * 100}%`;
  const turns: (HistoryTurn | Run)[] = [...snapshot.history, ...activeRuns(snapshot)];
  const hours: number[] = [];
  for (let at = new Date(start).setMinutes(0, 0, 0) + 3600_000; at < end; at += 2 * 3600_000) hours.push(at);
  return (
    <div className="wb-map" data-level="5" aria-label="Today's turns">
      {hours.map(at => <span key={at} className="wb-map-hour" style={{ top: y(at) }}><em>{easternTime(at).replace(':00', '').replace(' ', '')}</em></span>)}
      {turns.map(turn => {
        const live = turn.endedAt === undefined;
        const outcome = live ? 'live' : (turn as HistoryTurn).outcome;
        const lines = typeof turn.steps === 'number' ? turn.steps : turn.steps.length;
        return <span key={turn.startedAt} className="wb-map-seg" data-outcome={outcome}
          style={{ top: y(turn.startedAt), width: `${Math.min(100, 30 + lines * 5)}%` }} />;
      })}
      <span className="wb-map-view" style={{ top: `calc(${y(snapshot.now)} - 22px)` }} />
    </div>
  );
}

function Tools({ snapshot }: { snapshot: Snapshot }) {
  const cats = categoryTotals(snapshot);
  const max = Math.max(1, ...cats.map(([, n]) => n));
  return (
    <ul className="wb-tools">
      {cats.map(([c, n]) => (
        <li key={c} data-cat={c}><Glyph category={c} size={13} /><span className="wb-bar"><i style={{ width: `${n / max * 100}%` }} /></span><span className="num">{n}</span></li>
      ))}
    </ul>
  );
}
