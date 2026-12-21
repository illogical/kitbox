// 7 · Kitfax: a Ceefax-style teletext page. Seven colours on black, blue only as a background,
// double-height headlines, mosaic block graphics, dotted index leaders and the Fastext row (a
// legend on wide screens, real subpage keys on a phone). When the feed is lost, the header hunts
// through page numbers like a set searching for a page.
import { useEffect, useState } from 'react';
import { easternTime } from '@kitbox/shared';
import type { Category, Run, Snapshot } from '../model';
import { activeRuns, elapsed, headline, sourceName } from '../model';
import { Gated, categoryTotals, nowLine, resetPhrase, tally } from '../parts';
import './kitfax.css';

type Ink = 'r' | 'g' | 'y' | 'b' | 'm' | 'c' | 'w' | 'k';
type View = 'steps' | 'chats' | 'today' | 'info';
const catInk: Record<Category, Ink> = { file: 'c', search: 'm', web: 'g', run: 'y', edit: 'r', generic: 'w', agent: 'g' };
const catShort: Record<Category, string> = { file: 'FILE', search: 'FIND', web: 'WEB', run: 'RUN', edit: 'EDIT', generic: 'TOOL', agent: 'HELP' };
const stateWord: Record<ReturnType<typeof headline>, string> = {
  working: 'WORKING', attention: 'NEEDS YOU', finished: 'FINISHED', notice: 'ACTIVITY ENDED',
  standing_by: 'STANDING BY', connecting: 'CONNECTING', unknown: 'NO PRESENCE',
};

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduced(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return reduced;
}

export function Kitfax({ snapshot }: { snapshot: Snapshot }) {
  const [view, setView] = useState<View>('steps');
  const reduced = useReducedMotion();
  const h = headline(snapshot);
  const tier = snapshot.tier;
  const runs = activeRuns(snapshot);
  const line = nowLine(snapshot);
  const today = tally(snapshot);
  const lead = runs.find(run => run.attention) ?? runs[0];
  const shown: Run | undefined = lead ?? snapshot.runs.at(-1) ?? snapshot.lastRun;
  const resting = !lead && snapshot.runs.length === 0;
  const timer = snapshot.workingSince !== undefined && (h === 'working' || h === 'attention') ? elapsed(snapshot.workingSince, snapshot.now) : '';
  const tone = snapshot.notice?.outcome ?? h;
  const day = new Date(snapshot.now).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', day: '2-digit', month: 'short' }).replace(',', '');
  const clock = new Date(snapshot.now).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour12: false });
  // Searching: the page counter hunts while the feed is lost (steady when motion is reduced).
  const hunting = h === 'unknown' && !reduced;
  const pageNo = hunting ? (0x100 + Math.floor(snapshot.now / 260) % 0x6ff).toString(16).toUpperCase() : '100';
  const helpers = snapshot.runs.flatMap(run => run.helpers);
  const cats = categoryTotals(snapshot);
  const plan5 = snapshot.plan?.windows.find(w => w.label === '5-hour');

  return (
    <main className="tx" data-h={h} data-tone={tone} data-view={view}>
      <div className="tx-page">
        <header className="tx-row tx-header">
          <span className="w">P100</span>
          <span className="c">KITFAX</span>
          <span className={hunting ? 'g tx-hunt num' : 'w num'}>{pageNo}</span>
          <span className="w tx-hide-s">{day}</span>
          <span className="y num">{clock}</span>
        </header>

        <section className="tx-banner" data-level="1">
          <Mosaic bitmap={logo} ink={h === 'attention' || h === 'finished' ? 'k' : h === 'unknown' ? 'w' : 'y'} className="tx-logo" label={snapshot.agent.name} />
          <div className="tx-headline">
            <h1 className="tx-dh"><span className="tx-state">{stateWord[h]}</span>{timer && <span className="w num"> {timer}</span>}</h1>
          </div>
        </section>

        <p className="tx-row tx-now" data-tone={line.tone} data-level="2">
          <span className="tx-bullet" aria-hidden="true">{line.tone === 'attention' ? '!!' : line.tone === 'problem' ? 'XX' : line.tone === 'live' ? '>>' : '--'}</span>
          <span className="tx-now-t">{line.text.toUpperCase()}</span>
        </p>
        <p className="tx-row tx-chat" data-level="2">
          {lead?.title
            ? <><span className="g">{lead.title.toUpperCase()}</span>{lead.source && <span className="c"> ({sourceName[lead.source].toUpperCase()})</span>}{runs.length > 1 && <span className="w"> +{runs.length - 1} MORE</span>}</>
            : <span className="c">{h === 'unknown' ? 'THE PAGE WILL RETURN WHEN THE FEED DOES' : snapshot.workingSince !== undefined ? `${snapshot.agent.name.toUpperCase()} ON HERMES · SEEN WORKING SINCE ${easternTime(snapshot.workingSince, true)}` : `${snapshot.agent.name.toUpperCase()} ON HERMES · ${h === 'standing_by' ? 'ALL QUIET' : 'NO TURN ACTIVE'}`}</span>}
        </p>
        <Rule ink={h === 'attention' ? 'y' : h === 'notice' ? 'r' : 'b'} />

        <section className="tx-body">
          <div className="tx-col tx-steps" data-panel="steps" data-level="3">
            <h2 className="tx-row tx-title"><span className="tx-tbg">{tier === 0 ? ' TIME ' : resting && shown ? ' LAST TURN ' : ' STEPS '}</span>
              {shown && <span className="c num"> {shown.steps.filter(step => step.status === 'done').length}/{shown.steps.length}</span>}
              {shown?.endedAt !== undefined && <span className="w num"> ENDED {easternTime(shown.endedAt)}</span>}</h2>
            {tier === 0 ? <BigClock snapshot={snapshot} /> : (
              <Gated need={1} tier={tier} className="tx-list" label="Steps">
                {!shown && <p className="tx-row w">{h === 'unknown' ? 'STEPS RETURN WITH THE FEED' : 'NO TURNS YET TODAY'}</p>}
                {shown && shown.steps.length > 9 && <p className="tx-row tx-dim">... {shown.steps.length - 9} EARLIER STEPS</p>}
                {shown?.steps.slice(-9).map(step => (
                  <p key={step.id} className="tx-row tx-lead" data-status={step.status} data-resting={resting || undefined}>
                    <span className={`tx-cat ${catInk[step.category]}`}>{catShort[step.category]}</span>
                    <span className="tx-lbl">{step.label}</span>
                    <span className="tx-dots" aria-hidden="true" />
                    <span className="num tx-val">{elapsed(step.startedAt, step.endedAt ?? snapshot.now)}</span>
                    <span className="tx-mark" aria-label={step.status}>{step.status === 'done' ? 'OK' : step.status === 'failed' ? 'XX' : '>>'}</span>
                  </p>
                ))}
                {shown?.attention && (
                  <p className="tx-row tx-lead" data-status="attention"><span className="tx-cat y">WAIT</span><span className="tx-lbl">YOUR APPROVAL · HERMES WEB</span>
                    <span className="tx-dots" aria-hidden="true" /><span className="num tx-val">{elapsed(shown.attention.since, snapshot.now)}</span><span className="tx-mark">!!</span></p>
                )}
              </Gated>
            )}
          </div>

          <div className="tx-col tx-side">
            <div data-panel="chats" data-level="3">
              <h2 className="tx-row tx-title"><span className="tx-tbg" data-ink="g"> CHATS </span><span className="w num"> {h === 'unknown' ? '?' : tier ? runs.length : snapshot.presence.active} ON AIR</span></h2>
              {tier > 0 && <Gated need={1} tier={tier} className="tx-list" label="Chats">
                  {snapshot.runs.length === 0 && <p className="tx-row tx-dim">{h === 'unknown' ? 'NOT KNOWN' : 'NOTHING ON AIR'}</p>}
                  {snapshot.runs.map((run, index) => (
                    <p key={run.id} className="tx-row tx-lead" data-status={run.attention ? 'attention' : run.endedAt === undefined ? 'running' : run.outcome === 'finished' ? 'done' : 'failed'}>
                      <span className="tx-cat c">{run.source ? sourceName[run.source].replace('Hermes ', '').slice(0, 4).toUpperCase() : 'TURN'}</span>
                      <span className="tx-lbl">{run.title ?? `TURN ${index + 1}`}</span><span className="tx-dots" aria-hidden="true" />
                      <span className="num tx-val">{elapsed(run.startedAt, run.endedAt ?? snapshot.now)}</span>
                    </p>
                  ))}
                </Gated>}
              {tier >= 2 && helpers.map(helper => (
                <p key={helper.id} className="tx-row tx-lead" data-status={helper.status}>
                  <span className="tx-cat g">HELP</span><span className="tx-lbl">{helper.goal}</span><span className="tx-dots" aria-hidden="true" />
                  <span className="num tx-val">{elapsed(helper.startedAt, helper.endedAt ?? snapshot.now)}</span>
                </p>
              ))}
            </div>
            <div data-panel="info" data-level="4">
              <h2 className="tx-row tx-title"><span className="tx-tbg" data-ink="c"> TOOLS TODAY </span></h2>
              <Gated need={1} tier={tier} className="tx-tools" label="Tools">
                <ToolBars cats={cats} />
              </Gated>
              <h2 className="tx-row tx-title"><span className="tx-tbg" data-ink="m"> CODEX PLAN </span>{snapshot.plan && <span className="w"> {snapshot.plan.name.toUpperCase()}</span>}</h2>
              <Gated need={2} tier={tier} className="tx-plan" label="Codex plan">
                {snapshot.plan?.windows.map(w => (
                  <p key={w.label} className="tx-row tx-gauge">
                    <span className="w">{w.label === '5-hour' ? '5HR' : 'WEEK'}</span>
                    <BlockGauge pct={100 - w.usedPct} ink={w.usedPct >= 80 ? 'r' : 'c'} />
                    <span className="num y">{String(100 - w.usedPct).padStart(2)}%</span>
                    <span className="tx-dim num tx-hide-m">RESETS {resetPhrase(w.resetsAt, snapshot.now).toUpperCase()}</span>
                  </p>
                ))}
                {lead?.model && <p className="tx-row"><span className="w">MODEL </span><span className="c">{lead.model.toUpperCase()}</span></p>}
              </Gated>
            </div>
          </div>
        </section>

        <section className="tx-today" data-panel="today" data-level="5">
          <h2 className="tx-row tx-title"><span className="tx-tbg" data-ink="y"> TODAY </span>
            {tier > 0 && <span className="w num"> {today.turns} TURNS · BUSY {elapsed(0, today.busyMs)} · <span className={today.problems ? 'r' : 'g'}>{today.problems} PROBLEMS</span></span>}</h2>
          <Gated need={1} tier={tier} className="tx-hist" label="Today">
            <DayChart snapshot={snapshot} />
          </Gated>
        </section>

        <p className="tx-row tx-link" data-level="4">
          <span className={snapshot.link.feed === 'available' ? 'g' : 'r'}>{snapshot.link.feed === 'available' ? 'OBSERVER CONNECTED' : 'PRESENCE FEED LOST'}</span>
          {snapshot.observedAt !== undefined && <span className="w num"> · SEEN {easternTime(snapshot.observedAt, true)}</span>}
          <span className="c tx-hide-s"> · PANEL {snapshot.link.panel.toUpperCase()}</span>
        </p>

        <nav className="tx-row tx-fastext" aria-label="Fastext">
          {([['steps', 'r', tier ? `STEPS ${shown ? `${shown.steps.length}` : h === 'unknown' ? '?' : '0'}` : 'CLOCK'], ['chats', 'g', `CHATS ${h === 'unknown' ? '?' : tier ? runs.length : snapshot.presence.active}`],
            ['today', 'y', tier ? `TODAY ${today.turns}` : 'TODAY'], ['info', 'c', plan5 ? `PLAN ${100 - plan5.usedPct}%` : 'INFO']] as [View, Ink, string][]).map(([key, ink, text]) => (
            <button key={key} className={`tx-key ${ink}`} aria-pressed={view === key} onClick={() => setView(key)}>{text}</button>
          ))}
        </nav>
      </div>
    </main>
  );
}

function Rule({ ink }: { ink: Ink }) {
  return <div className="tx-rule" data-ink={ink} aria-hidden="true" />;
}

// A sixel-style mosaic: each "#" is one block, drawn as separated graphics.
function Mosaic({ bitmap, ink, className, label }: { bitmap: string[]; ink: Ink; className?: string; label?: string }) {
  const width = Math.max(...bitmap.map(row => row.length));
  return (
    <div className={`tx-mosaic ${className ?? ''}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      style={{ gridTemplateColumns: `repeat(${width}, 1fr)`, gridTemplateRows: `repeat(${bitmap.length}, 1fr)`, aspectRatio: `${width * 3} / ${bitmap.length * 4}` }}>
      {bitmap.flatMap((row, y) => row.padEnd(width, '.').split('').map((px, x) => <i key={`${x}-${y}`} className={px === '#' ? `bg-${ink}` : undefined} />))}
    </div>
  );
}

// Tier 0 has nothing for the steps panel, so it carries a big mosaic clock instead.
function BigClock({ snapshot }: { snapshot: Snapshot }) {
  const text = easternTime(snapshot.now).replace(/\s?[AP]M/, '');
  const rows = Array.from({ length: 5 }, (_, y) => text.split('').map(ch => (digits[ch] ?? digits[' ']!)[y]).join('.'));
  return (
    <div className="tx-bigclock">
      <Mosaic bitmap={rows} ink="w" label={`Time ${easternTime(snapshot.now)}`} />
    </div>
  );
}

function BlockGauge({ pct, ink }: { pct: number; ink: Ink }) {
  const cells = 12;
  const full = Math.round(pct / 100 * cells);
  return <span className="tx-blocks" aria-hidden="true">{Array.from({ length: cells }, (_, i) => <i key={i} className={i < full ? `bg-${ink}` : 'bg-off'} />)}</span>;
}

function ToolBars({ cats }: { cats: [Category, number][] }) {
  const max = Math.max(1, ...cats.map(([, n]) => n));
  return (
    <div className="tx-toolgrid">{cats.map(([c, n]) => (
      <p key={c} className="tx-row tx-gauge">
        <span className={catInk[c]}>{catShort[c].padEnd(4)}</span>
        <BlockGauge pct={n / max * 100} ink={catInk[c]} />
        <span className="w num">{String(n).padStart(3)}</span>
      </p>
    ))}</div>
  );
}

// Turns per half hour from 7 AM, as mosaic columns: green finished, red with a problem, cyan live.
function DayChart({ snapshot }: { snapshot: Snapshot }) {
  const day = new Date(snapshot.now); day.setHours(7, 0, 0, 0);
  const bin = 30 * 60_000;
  const count = Math.max(1, Math.ceil((snapshot.now - day.getTime()) / bin));
  const bins = Array.from({ length: count }, () => ({ steps: 0, bad: false, live: false }));
  for (const turn of snapshot.history) {
    const i = Math.floor((turn.startedAt - day.getTime()) / bin);
    if (i >= 0 && i < count) { bins[i]!.steps += turn.steps; bins[i]!.bad ||= turn.outcome !== 'finished'; }
  }
  for (const run of activeRuns(snapshot)) { const b = bins[count - 1]!; b.live = true; b.steps += Math.max(1, run.steps.length); }
  const max = Math.max(1, ...bins.map(b => b.steps));
  const height = 9;
  const hours = bins.map((_, i) => i % 2 === 0 ? new Date(day.getTime() + i * bin).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric' }).replace(' ', '').replace('M', '') : '');
  return (
    <div className="tx-chart" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
      {bins.map((b, i) => {
        const fill = b.steps ? Math.max(1, Math.round(b.steps / max * height)) : 0;
        const ink = b.live ? 'c' : b.bad ? 'r' : 'g';
        return (
          <div key={i} className="tx-bar" title={`${b.steps} steps`}>
            {Array.from({ length: height }, (_, y) => <i key={y} className={height - y <= fill ? `bg-${ink}` : undefined} />)}
            <em>{hours[i]}</em>
          </div>
        );
      })}
    </div>
  );
}

const logo = [
  '#...#.###.#####',
  '#..#...#....#..',
  '#.#....#....#..',
  '##.....#....#..',
  '#.#....#....#..',
  '#..#...#....#..',
  '#...#.###...#..',
];
const digits: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'], '1': ['.#.', '##.', '.#.', '.#.', '###'], '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '.##', '..#', '###'], '4': ['#.#', '#.#', '###', '..#', '..#'], '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'], '7': ['###', '..#', '.#.', '.#.', '.#.'], '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'], ':': ['.', '#', '.', '#', '.'], ' ': ['...', '...', '...', '...', '...'],
};
