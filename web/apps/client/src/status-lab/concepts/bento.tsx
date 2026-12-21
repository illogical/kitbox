import { easternTime } from '@kitbox/shared';
import type { Snapshot } from '../model';
import { activeRuns, currentStep, elapsed, headline } from '../model';
import { Clock, Gated, Glyph, LinkLine, Ribbon, resetPhrase, SourceChip, StateWord, StepMark, StepRow, WaveBand, categoryTotals, nowLine, tally } from '../parts';

export function Bento({ snapshot }: { snapshot: Snapshot }) {
  const h = headline(snapshot);
  const runs = activeRuns(snapshot);
  const line = nowLine(snapshot);
  const today = tally(snapshot);
  const usage = runs.find(run => run.usage)?.usage;
  const steps = snapshot.runs.flatMap(run => run.steps.map(step => ({ step, run }))).slice(-10);
  const helpers = snapshot.runs.flatMap(run => run.helpers);
  const cats = categoryTotals(snapshot);
  const total = Math.max(1, cats.reduce((sum, [, n]) => sum + n, 0));
  const attention = runs.find(run => run.attention);
  const pace = snapshot.runs.reduce((sum, run) => sum + run.steps.filter(step => step.startedAt > snapshot.now - 600_000).length, 0);
  const day = new Date(snapshot.now).toLocaleDateString(undefined, { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <main className="c2" data-h={h}>
      <section className="tile t-state" data-level="1">
        <WaveBand snapshot={snapshot} />
        <span className="eyebrow agent-mark"><b>{snapshot.agent.monogram}</b>{snapshot.agent.name}</span>
        <h1><StateWord snapshot={snapshot} /></h1>
        <p className="t-now" data-tone={line.tone} data-level="2">{line.text}</p>
      </section>

      <section className="tile t-clock" data-level="4">
        <Clock now={snapshot.now} />
        <span className="t-date">{day}</span>
        <LinkLine snapshot={snapshot} />
      </section>

      <section className="tile t-focus" data-tone={attention ? 'attention' : runs.length ? 'live' : 'calm'} data-level="2">
        <h2 className="eyebrow">{attention ? 'Needs you' : runs.length ? 'Active' : 'Quiet'}</h2>
        {attention
          ? <><p className="big num">{elapsed(attention.attention!.since, snapshot.now)}</p><p>{attention.attention!.kind === 'approval' ? 'Approval' : 'Question'} waiting in Hermes Web</p></>
          : <><p className="big num">{snapshot.presence.active}</p><p>{snapshot.presence.active === 1 ? 'turn running' : 'turns running'}{snapshot.workingSince ? ` · ${elapsed(snapshot.workingSince, snapshot.now)}` : ''}</p></>}
      </section>

      <Gated need={1} tier={snapshot.tier} className="tile t-steps" label="Steps">
        <h2 className="eyebrow">Steps <span className="num">{snapshot.runs.reduce((sum, run) => sum + run.steps.length, 0)}</span></h2>
        <ol data-level="3">
          {steps.length === 0 && <li className="empty">Steps appear here as Kit uses tools.</li>}
          {steps.map(({ step }) => <StepRow key={step.id} step={step} now={snapshot.now} dense />)}
        </ol>
      </Gated>

      <Gated need={2} tier={snapshot.tier} className="tile t-chats" label="Chats">
        <h2 className="eyebrow">Chats</h2>
        <ul data-level="3">
          {runs.length === 0 && snapshot.history.slice(-3).reverse().map(turn => (
            <li key={turn.startedAt} className="past"><StepMark status={turn.outcome === 'finished' ? 'done' : 'failed'} /><SourceChip {...(turn.source ? { source: turn.source } : {})} /><span className="chat-title">{turn.title}</span><span className="num">{easternTime(turn.endedAt)}</span></li>
          ))}
          {runs.map(run => {
            const step = currentStep(run);
            return (
              <li key={run.id}>
                <StepMark status="running" /><SourceChip {...(run.source ? { source: run.source } : {})} />
                <span className="chat-title">{run.title}</span><span className="num">{elapsed(run.startedAt, snapshot.now)}</span>
                {step && <span className="chat-step"><Glyph category={step.category} size={13} />{step.label}</span>}
              </li>
            );
          })}
        </ul>
      </Gated>

      <Gated need={2} tier={snapshot.tier} className="tile t-helpers" label="Helpers">
        <h2 className="eyebrow">Helpers <span className="num">{helpers.filter(helper => helper.status === 'running').length}</span></h2>
        <ul data-level="3">
          {helpers.length === 0 && <li className="empty">No helper agents.</li>}
          {helpers.map(helper => (
            <li key={helper.id}><StepMark status={helper.status} /><span>{helper.goal}</span>
              <span className="num">{helper.tools !== undefined ? `${helper.tools}× ` : ''}{elapsed(helper.startedAt, helper.endedAt ?? snapshot.now)}</span></li>
          ))}
        </ul>
      </Gated>

      {(['5-hour', 'Weekly'] as const).map((label, index) => {
        const w = snapshot.plan?.windows.find(item => item.label === label);
        return (
          <Gated key={label} need={2} tier={snapshot.tier} className={`tile t-metric m${index + 1}`} label={label}>
            <h2 className="eyebrow">{label} left</h2>
            <Ring value={w ? 100 - w.usedPct : undefined} tone={w && w.usedPct >= 80 ? 'var(--coral)' : 'var(--peach)'} />
            <p className="num">{w ? `resets ${resetPhrase(w.resetsAt, snapshot.now)}` : ''}</p>
          </Gated>
        );
      })}
      <Gated need={1} tier={snapshot.tier} className="tile t-metric m3" label="Pace">
        <h2 className="eyebrow">Pace</h2>
        <p className="big num">{pace}<small> tools / 10 min</small></p>
        <p className="num">{runs[0]?.model ?? (usage ? `context ${usage.contextPct}%` : 'idle')}{usage && runs[0]?.model ? ` · context ${usage.contextPct}%` : ''}</p>
      </Gated>

      <Gated need={1} tier={snapshot.tier} className="tile t-cats" label="Tools">
        <h2 className="eyebrow">Tools today</h2>
        <div className="stack" data-level="4">
          {cats.map(([c, n]) => n > 0 && <span key={c} data-cat={c} style={{ flexGrow: n / total }} title={`${c} ${n}`} />)}
        </div>
        <ul className="legend" data-level="4">{cats.map(([c, n]) => <li key={c}><Glyph category={c} size={12} /><span className="num">{n}</span></li>)}</ul>
      </Gated>

      <Gated need={1} tier={snapshot.tier} className="tile t-today" label="Today">
        <div className="t-today-head" data-level="5">
          <h2 className="eyebrow">Today</h2>
          <span className="num">{today.turns} turns</span><span className="num">{today.steps} steps</span>
          <span className="num">busy {elapsed(0, today.busyMs)}</span>
          <span className="num" data-bad={today.problems > 0 || undefined}>{today.problems} problems</span>
        </div>
        <Ribbon snapshot={snapshot} />
      </Gated>
    </main>
  );
}

function Ring({ value, tone = 'var(--mint)' }: { value?: number | undefined; tone?: string }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <svg className="gauge" viewBox="0 0 64 64" aria-label={value === undefined ? 'no value' : `${value}%`}>
      <circle cx="32" cy="32" r={r} className="ring-track" />
      {value !== undefined && <circle cx="32" cy="32" r={r} className="ring-fill" stroke={tone} strokeDasharray={`${c * value / 100} ${c}`} />}
      <text x="32" y="37" textAnchor="middle" className="num">{value === undefined ? '—' : `${value}%`}</text>
    </svg>
  );
}
