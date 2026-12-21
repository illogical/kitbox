import { easternTime } from '@kitbox/shared';
import type { Run, Snapshot } from '../model';
import { activeRuns, currentStep, elapsed, headline } from '../model';
import { Clock, Gated, Glyph, LinkLine, Meter, SourceChip, StateWord, StepMark, WaveBand, nowLine, tally } from '../parts';

const C = 200;
function point(r: number, turn: number) {
  const a = (turn - .25) * 2 * Math.PI;
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
}
function arc(r: number, from: number, to: number) {
  const span = Math.min(.9999, Math.max(.002, to - from));
  const [x1, y1] = point(r, from);
  const [x2, y2] = point(r, from + span);
  return `M ${x1} ${y1} A ${r} ${r} 0 ${span > .5 ? 1 : 0} 1 ${x2} ${y2}`;
}
const catColor = (c: string) => `var(--cat-${c})`;

function RunRing({ run, r, now }: { run: Run; r: number; now: number }) {
  // The ring is a stepped window: one lap is 1, 2, 5, 10, 30 or 60 minutes, whichever first fits the run with room to grow.
  const run_ms = now - run.startedAt;
  const total = ([1, 2, 5, 10, 30, 60].find(m => m * 60_000 >= run_ms * 1.15 + 5_000) ?? 120) * 60_000;
  const f = (at: number) => (at - run.startedAt) / total;
  const tick = total <= 10 * 60_000 ? (total <= 2 * 60_000 ? 15_000 : 60_000) : 5 * 60_000;
  const minutes = Math.round(total / tick) - 1;
  return (
    <g className="orbit-run">
      <circle cx={C} cy={C} r={r} className="orbit-track" />
      {Array.from({ length: minutes }, (_, i) => {
        const [x1, y1] = point(r - 5, (i + 1) * tick / total);
        const [x2, y2] = point(r + 5, (i + 1) * tick / total);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className="orbit-tick" />;
      })}
      {run.steps.map(step => (
        <path key={step.id} d={arc(r, f(step.startedAt) + .003, f(step.endedAt ?? now) - .003)} className="orbit-step"
          data-status={step.status} stroke={step.status === 'failed' ? 'var(--coral)' : catColor(step.category)} />
      ))}
      {r === 168 && <text x={C} y={C - r - 14} textAnchor="middle" className="orbit-scale">{total / 60_000} MIN LAP</text>}
      {run.attention && <path d={arc(r + 13, f(run.attention.since), f(now))} className="orbit-attn" />}
      {(() => { const [x, y] = point(r, f(now)); return <circle cx={x} cy={y} r={5} className="orbit-head" />; })()}
      {run.helpers.map((helper, i) => {
        const [x, y] = point(r + 24 + i * 9, f(helper.startedAt));
        return <circle key={helper.id} cx={x} cy={y} r={helper.status === 'running' ? 5 : 3.5} className="orbit-sat" data-status={helper.status} />;
      })}
    </g>
  );
}

function DayFace({ snapshot }: { snapshot: Snapshot }) {
  const day = new Date(snapshot.now); day.setHours(0, 0, 0, 0);
  const f = (at: number) => (at - day.getTime()) / 86_400_000;
  const r = 168;
  return (
    <g className="orbit-day">
      <circle cx={C} cy={C} r={r} className="orbit-track" />
      {Array.from({ length: 24 }, (_, i) => {
        const [x1, y1] = point(r - (i % 6 ? 5 : 11), i / 24);
        const [x2, y2] = point(r + 5, i / 24);
        const [tx, ty] = point(r - 26, i / 24);
        return <g key={i}><line x1={x1} y1={y1} x2={x2} y2={y2} className="orbit-tick" data-major={i % 6 === 0 || undefined} />
          {i % 6 === 0 && <text x={tx} y={ty + 4} textAnchor="middle" className="orbit-hour">{i === 0 ? '12a' : i === 12 ? '12p' : i > 12 ? `${i - 12}p` : `${i}a`}</text>}</g>;
      })}
      {snapshot.history.map(turn => (
        <path key={turn.startedAt} d={arc(r, f(turn.startedAt), f(turn.endedAt) + .002)} className="orbit-turn" data-outcome={turn.outcome} />
      ))}
      {(() => { const [x, y] = point(r + 16, f(snapshot.now)); const [x0, y0] = point(r - 40, f(snapshot.now)); return <line x1={x0} y1={y0} x2={x} y2={y} className="orbit-hand" />; })()}
    </g>
  );
}

export function Orbit({ snapshot }: { snapshot: Snapshot }) {
  const h = headline(snapshot);
  const runs = activeRuns(snapshot);
  const line = nowLine(snapshot);
  const today = tally(snapshot);
  const usage = runs.find(run => run.usage)?.usage;
  const radii = [168, 132, 96];
  const lead = runs[0];
  const step = lead ? currentStep(lead) : undefined;
  return (
    <main className="c4" data-h={h}>
      <WaveBand snapshot={snapshot} className="c4-wave" />
      <div className="c4-corner tl">
        <span className="eyebrow agent-mark"><b>{snapshot.agent.monogram}</b>{snapshot.agent.name} · Status</span>
        <LinkLine snapshot={snapshot} />
      </div>
      <div className="c4-corner tr"><Clock now={snapshot.now} /></div>

      <div className="c4-dial">
        <svg viewBox="0 0 400 400" aria-hidden="true" data-level="3">
          {runs.length > 0 && snapshot.tier > 0
            ? runs.slice(0, 3).map((run, i) => <RunRing key={run.id} run={run} r={radii[i]!} now={snapshot.now} />)
            : snapshot.tier > 0 ? <DayFace snapshot={snapshot} />
              : <g><circle cx={C} cy={C} r={168} className="orbit-track" />
                {snapshot.workingSince !== undefined && <path d={arc(168, 0, ((snapshot.now - snapshot.workingSince) / 1000 % 60) / 60)} className="orbit-step" data-status="running" stroke="var(--blue)" />}</g>}
        </svg>
        <div className="c4-center">
          <h1 data-level="1"><StateWord snapshot={snapshot} timer={false} /></h1>
          {snapshot.workingSince !== undefined && (h === 'working' || h === 'attention')
            ? <p className="c4-timer num" data-level="1">{elapsed(snapshot.workingSince, snapshot.now)}</p>
            : <p className="c4-timer num dim" data-level="1">{easternTime(snapshot.now)}</p>}
          <p className="c4-now" data-tone={line.tone} data-level="2">{step && <Glyph category={step.category} size={15} />}{line.text}</p>
        </div>
      </div>

      <div className="c4-corner bl" data-level="2">
        <Gated need={2} tier={snapshot.tier} label="Chats">
          {runs.length > 0 ? runs.slice(0, 3).map((run, i) => (
            <p key={run.id} className="c4-chat"><span className="c4-ring-key" data-i={i} /><SourceChip {...(run.source ? { source: run.source } : {})} /><span>{run.title}</span><span className="num">{elapsed(run.startedAt, snapshot.now)}</span></p>
          )) : snapshot.history.slice(-3).reverse().map(turn => (
            <p key={turn.startedAt} className="c4-chat past"><StepMark status={turn.outcome === 'finished' ? 'done' : 'failed'} /><span>{turn.title}</span><span className="num">{easternTime(turn.endedAt)}</span></p>
          ))}
          {runs.flatMap(run => run.helpers).filter(helper => helper.status === 'running').map(helper => (
            <p key={helper.id} className="c4-chat helper"><Glyph category="agent" size={13} /><span>{helper.goal}</span><span className="num">{elapsed(helper.startedAt, snapshot.now)}</span></p>
          ))}
        </Gated>
      </div>
      <div className="c4-corner br" data-level="4">
        <Gated need={1} tier={snapshot.tier} label="Today">
          <dl className="c4-stats">
            <div><dt>Turns</dt><dd className="num">{today.turns}</dd></div>
            <div><dt>Steps</dt><dd className="num">{today.steps}</dd></div>
            <div><dt>Busy</dt><dd className="num">{elapsed(0, today.busyMs)}</dd></div>
          </dl>
        </Gated>
        <Gated need={3} tier={snapshot.tier} label="Model">
          {usage ? <><Meter label="Context" value={usage.contextPct} /><p className="tokens num">{usage.model} · {usage.tps} t/s · {usage.cacheHit}% cache</p></> : null}
        </Gated>
        <Gated need={2} tier={snapshot.tier} label="Plan">
          {snapshot.plan && <Meter label={`Plan · ${snapshot.plan.window}`} value={snapshot.plan.usedPct} tone="var(--peach)" />}
        </Gated>
      </div>
    </main>
  );
}
