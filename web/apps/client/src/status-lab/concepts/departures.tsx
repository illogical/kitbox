// 6 · Departures: a Solari split-flap station board. Each turn is a service, its steps are the
// calling points on a line diagram, finished turns move to Arrivals. One agent = one board row, so
// a multi-profile view is just more rows.
import { easternTime } from '@kitbox/shared';
import type { HistoryTurn, Run, Snapshot, Step } from '../model';
import { activeRuns, categoryCaption, elapsed, headline, sourceName } from '../model';
import { Gated, Glyph, categoryTotals, nowLine, resetPhrase, tally } from '../parts';
import './departures.css';

type Remark = 'progress' | 'attention' | 'arrived' | 'failed' | 'stopped' | 'none';
const remarkText: Record<Remark, string> = { progress: 'In progress', attention: 'Needs you', arrived: 'Arrived', failed: 'Failed', stopped: 'Stopped', none: '' };
const stateFlaps: Record<ReturnType<typeof headline>, string> = {
  working: 'WORKING', attention: 'NEEDS YOU', finished: 'FINISHED', notice: 'ACTIVITY ENDED',
  standing_by: 'STANDING BY', connecting: 'CONNECTING', unknown: 'NO INFORMATION',
};

function remark(run: Run): Remark {
  if (run.endedAt === undefined) return run.attention ? 'attention' : 'progress';
  return run.outcome === 'finished' ? 'arrived' : run.outcome === 'failed' ? 'failed' : 'stopped';
}

const rank = (run: Run) => run.endedAt !== undefined ? 2 : run.attention ? 0 : 1;

// Every character is a flap; a changed character remounts and flips.
function Flaps({ text, cells, className }: { text: string; cells?: number; className?: string }) {
  const chars = (cells ? text.padEnd(cells).slice(0, cells) : text).toUpperCase().split('');
  return (
    <span className={`dp-flaps ${className ?? ''}`} aria-label={text}>
      {chars.map((ch, index) => <span key={`${index}-${ch}`} className="dp-f" data-blank={ch === ' ' || undefined} aria-hidden="true">{ch}</span>)}
    </span>
  );
}

export function Departures({ snapshot }: { snapshot: Snapshot }) {
  const h = headline(snapshot);
  const tier = snapshot.tier;
  const runs = activeRuns(snapshot);
  const line = nowLine(snapshot);
  const today = tally(snapshot);
  const lead = runs.find(run => run.attention) ?? runs[0];
  const route = lead ?? snapshot.runs.at(-1) ?? snapshot.lastRun;
  const resting = !lead;
  const timer = snapshot.workingSince !== undefined && (h === 'working' || h === 'attention') ? elapsed(snapshot.workingSince, snapshot.now) : '';
  const [time, period] = easternTime(snapshot.now).split(/\s(?=[AP]M)/);
  const helpers = snapshot.runs.flatMap(run => run.helpers);
  const arrivals = [...snapshot.history].reverse();
  const tone = snapshot.notice?.outcome ?? h;

  return (
    <main className="dp" data-h={h} data-tone={tone}>
      <header className="dp-head">
        <div className="dp-station">
          <span className="dp-sign">{snapshot.agent.monogram}</span>
          <span><b>{snapshot.agent.name}</b><em>Status board</em></span>
        </div>
        <div className="dp-state" data-level="1">
          <Flaps text={stateFlaps[h]} className="dp-big" />
          {timer && <Flaps text={timer.padStart(5)} className="dp-big dp-timer" />}
        </div>
        <div className="dp-clock" aria-label={`Time ${time} ${period}`}>
          <Flaps text={(time ?? '').padStart(5)} className="dp-clockf" /><small>{period}</small>
        </div>
      </header>

      <p className="dp-led" data-tone={line.tone} data-level="2">
        <span className="dp-led-k">{h === 'attention' ? 'Attention' : h === 'unknown' ? 'Notice' : 'Now'}</span>
        <span className="dp-led-t">{line.text}{lead?.title ? ` · ${lead.title}` : ''}{lead?.source && h !== 'attention' ? ` · ${sourceName[lead.source]}` : ''}</span>
      </p>

      <section className="dp-board" data-level="3">
        <div className="dp-board-h">
          <h2>Departures</h2>
          {tier > 0 && h !== 'unknown' && <span className="dp-tally num">{runs.length} running{snapshot.runs.length > runs.length ? ` · ${snapshot.runs.length - runs.length} just arrived` : ''}</span>}
        </div>
        <div className="dp-cols" aria-hidden="true"><i>Time</i><i>Service</i><i className="dp-from">From</i><i className="dp-at">Now at</i><i>Remarks</i></div>
        <div className="dp-rows">
          {h === 'unknown' ? (
            <div className="dp-msg" data-kind="unknown"><b>Information not available</b>
              <span>{snapshot.observedAt ? `Last observed ${easternTime(snapshot.observedAt, true)} · reconnecting` : 'Waiting for the presence feed'}</span></div>
          ) : tier === 0 ? <PresenceRow snapshot={snapshot} /> : (
            <>
              {/* Needs you first, then running, then services that just arrived: the board never hides live work. */}
              {snapshot.runs.map((run, index) => ({ run, index })).sort((a, b) => rank(a.run) - rank(b.run))
                .map(({ run, index }) => <ServiceRow key={run.id} run={run} index={index} now={snapshot.now} lead={run === lead} />)}
              {snapshot.runs.length === 0 && (
                <div className="dp-msg"><b>No services running</b><span>{snapshot.history.at(-1) ? `Last arrival ${easternTime(snapshot.history.at(-1)!.endedAt)}` : 'First service of the day not yet run'}</span></div>
              )}
            </>
          )}
        </div>
        <Gated need={1} tier={tier} className="dp-route" label="Calling points">
          {route && h !== 'unknown'
            ? <Route run={route} now={snapshot.now} resting={resting} />
            : <p className="dp-route-empty">{h === 'unknown' ? 'Calling points return with the presence feed.' : 'Calling points appear when Kit starts a turn.'}</p>}
        </Gated>
      </section>

      <section className="dp-lower">
        <Gated need={1} tier={tier} className="dp-arrivals" label="Arrivals">
          <div className="dp-board-h"><h2>Arrivals</h2><span className="dp-tally num" data-level="5">{today.turns} today · busy {elapsed(0, today.busyMs)}{today.problems ? ` · ${today.problems} problems` : ''}</span></div>
          <ol className="dp-arr" data-level="5">
            {arrivals.length === 0 && <li className="dp-route-empty">No arrivals yet today.</li>}
            {arrivals.map(turn => <ArrivalRow key={turn.startedAt} turn={turn} />)}
          </ol>
        </Gated>
        <aside className="dp-info" data-level="4">
          <div className="dp-board-h"><h2>Station information</h2></div>
          <dl className="dp-facts">
            <div><dt>Services now</dt><dd className="num">{h === 'unknown' ? '?' : snapshot.presence.active}</dd></div>
            <div><dt>Signal</dt><dd data-bad={snapshot.link.feed !== 'available' || undefined}>{snapshot.link.feed === 'available' ? 'Observer OK' : 'Feed lost'}
              {snapshot.observedAt !== undefined && <small className="num"> {easternTime(snapshot.observedAt, true)}</small>}</dd></div>
            {tier >= 2 && lead?.model && <div><dt>Operated by</dt><dd>{lead.model}</dd></div>}
          </dl>
          <Gated need={1} tier={tier} className="dp-tools" label="Tools today">
            <h3>Tools today</h3>
            <div className="dp-toolgrid">
              {categoryTotals(snapshot).map(([c, n]) => (
                <span key={c} data-cat={c} data-zero={n === 0 || undefined} title={categoryCaption[c]}><Glyph category={c} size={13} /><Flaps text={String(n).padStart(3)} className="dp-small" /></span>
              ))}
            </div>
          </Gated>
          <Gated need={2} tier={tier} className="dp-plan" label="Codex plan">
            <h3>{snapshot.plan?.name ?? 'Plan'} · allowance left</h3>
            {snapshot.plan?.windows.map(w => (
              <p key={w.label} data-low={w.usedPct >= 80 || undefined}><span>{w.label}</span><Flaps text={`${100 - w.usedPct}%`.padStart(4)} className="dp-small" />
                <em className="num">resets {resetPhrase(w.resetsAt, snapshot.now)}</em></p>
            ))}
          </Gated>
          {tier >= 2 && helpers.length > 0 && (
            <div className="dp-conn">
              <h3>Connecting services</h3>
              {helpers.map(helper => (
                <p key={helper.id} data-status={helper.status}><i className="dp-lamp" data-status={helper.status} /><span>{helper.goal}</span>
                  <em className="num">{helper.status === 'running' ? elapsed(helper.startedAt, snapshot.now) : 'arrived'}</em></p>
              ))}
            </div>
          )}
        </aside>
      </section>
    </main>
  );
}

function ServiceRow({ run, index, now, lead }: { run: Run; index: number; now: number; lead: boolean }) {
  const r = remark(run);
  const step = [...run.steps].reverse().find(item => item.status === 'running') ?? run.steps.at(-1);
  return (
    <div className="dp-row" data-remark={r} data-lead={lead || undefined}>
      <span className="dp-t num">{easternTime(run.startedAt).replace(/\s[AP]M/, '')}</span>
      <span className="dp-svc">{run.title ?? `Turn ${index + 1}`}</span>
      <span className="dp-from">{run.source ? sourceName[run.source] : '—'}</span>
      <span className="dp-at">{step ? <><Glyph category={step.category} size={13} />{step.label}</> : 'Boarding'}</span>
      <span className="dp-remark"><i className="dp-lamp" data-remark={r} />
        <span>{remarkText[r]}</span><em className="num">{r === 'arrived' || r === 'failed' || r === 'stopped' ? easternTime(run.endedAt!).replace(/\s[AP]M/, '') : elapsed(r === 'attention' ? run.attention!.since : run.startedAt, now)}</em></span>
    </div>
  );
}

// Tier 0 knows only the state and how many turns are active: one honest summary row.
function PresenceRow({ snapshot }: { snapshot: Snapshot }) {
  const active = snapshot.presence.active;
  if (!active) return <div className="dp-msg"><b>No services running</b><span>Standing by{snapshot.observedAt ? ` · observed ${easternTime(snapshot.observedAt, true)}` : ''}</span></div>;
  return (
    <div className="dp-row" data-remark="progress" data-lead>
      <span className="dp-t num">{snapshot.workingSince ? easternTime(snapshot.workingSince).replace(/\s[AP]M/, '') : '—'}</span>
      <span className="dp-svc">{active === 1 ? 'One turn' : `${active} turns`}</span>
      <span className="dp-from">Hermes</span>
      <span className="dp-at">Not announced</span>
      <span className="dp-remark"><i className="dp-lamp" data-remark="progress" /><span>In progress</span>
        <em className="num">{snapshot.workingSince ? elapsed(snapshot.workingSince, snapshot.now) : ''}</em></span>
    </div>
  );
}

function ArrivalRow({ turn }: { turn: HistoryTurn }) {
  const r: Remark = turn.outcome === 'finished' ? 'arrived' : turn.outcome === 'failed' ? 'failed' : 'stopped';
  return (
    <li className="dp-row dp-arow" data-remark={r}>
      <span className="dp-t num">{easternTime(turn.endedAt).replace(/\s[AP]M/, '')}</span>
      <span className="dp-svc">{turn.title ?? `Turn · ${turn.steps} steps`}</span>
      <span className="dp-from">{turn.source ? sourceName[turn.source] : ''}</span>
      <span className="dp-remark"><span>{r === 'arrived' ? `${elapsed(turn.startedAt, turn.endedAt)}` : remarkText[r]}</span></span>
    </li>
  );
}

// The line diagram: stops are steps, the train sits on the running one.
function Route({ run, now, resting }: { run: Run; now: number; resting: boolean }) {
  const max = 7;
  const hidden = Math.max(0, run.steps.length - max);
  const stops: Step[] = run.steps.slice(-max);
  const ended = run.endedAt !== undefined;
  return (
    <div className="dp-line" data-resting={resting || undefined}>
      <p className="dp-route-h">
        <b>{resting ? 'Last service' : 'Calling at'}</b> {run.title ?? 'this turn'}
        <em className="num"> · {run.steps.filter(step => step.status === 'done').length}/{run.steps.length} stops
          {ended ? ` · ${run.outcome === 'finished' ? 'arrived' : run.outcome} ${easternTime(run.endedAt!)}` : ` · ${elapsed(run.startedAt, now)}`}</em>
      </p>
      <ol className="dp-stops">
        {hidden > 0 && <li className="dp-stop" data-status="hidden"><i /><span className="dp-stop-l">{hidden} earlier</span></li>}
        {stops.map(step => (
          <li key={step.id} className="dp-stop" data-status={step.status} data-cat={step.category}>
            <em className="num">{elapsed(step.startedAt, step.endedAt ?? now)}</em>
            <i aria-label={step.status} />
            <span className="dp-stop-l"><Glyph category={step.category} size={12} />{step.label}</span>
          </li>
        ))}
        {run.attention && <li className="dp-stop" data-status="attention"><em className="num">{elapsed(run.attention.since, now)}</em><i /><span className="dp-stop-l">Held: waiting for you in Hermes Web</span></li>}
        {!ended && !run.attention && <li className="dp-stop" data-status="next"><em /><i /><span className="dp-stop-l">Next stop not announced</span></li>}
        {ended && <li className="dp-stop" data-status={run.outcome === 'finished' ? 'terminus' : run.outcome === 'failed' ? 'failed' : 'stopped'}><em /><i /><span className="dp-stop-l">{run.outcome === 'finished' ? 'Terminus' : run.outcome === 'failed' ? 'Failed here' : 'Stopped here'}</span></li>}
      </ol>
    </div>
  );
}
