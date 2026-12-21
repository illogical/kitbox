// Synthetic, deterministic scenario scripts. snapshotAt(script, t) is a pure function of the
// scenario clock, so scrubbing and HMR always show the same picture for the same time.
import type { Presence } from '@kitbox/shared';
import type { Category, Helper, HistoryTurn, Outcome, Run, Snapshot, Source, Step, Tier } from './model';
import { categoryCaption } from './model';

interface ScriptStep { c: Category; label: string; d: number }
interface ScriptRun {
  id: string; at: number; source: Source; title: string; outcome: Outcome; steps: ScriptStep[];
  helpers?: { goal: string; at: number; d: number; tools: number; last: string }[];
  attention?: { at: number; d: number; kind: 'approval' | 'clarify' };
  model?: string;
}
export interface Script { id: string; name: string; blurb: string; length: number; runs: ScriptRun[]; feedLost?: [number, number] }

const s = (c: Category, label: string, d: number): ScriptStep => ({ c, label, d });
export const scripts: Script[] = [
  {
    id: 'tour', name: 'Tour', blurb: 'Quiet → a Web chat with a helper, an approval and a parallel cron run → finish cue → ambient', length: 100,
    runs: [
      { id: 'a', at: 6, source: 'web', title: 'Sketch five dashboard layouts', outcome: 'finished', model: 'gpt-5.5',
        steps: [s('file', 'Read docs/TASKS.md', 3), s('search', 'Search “presenceSchema”', 4), s('file', 'Read web/README.md', 3),
          s('web', 'Fetch Safari Wake Lock support', 6), s('run', 'Run pnpm typecheck', 11), s('edit', 'Edit status-lab/model.ts', 5),
          s('run', 'Run vitest', 6)],
        helpers: [{ goal: 'Survey Hermes gateway RPC methods', at: 14, d: 19, tools: 11, last: 'search_files' }],
        attention: { at: 28, d: 7, kind: 'approval' } },
      { id: 'b', at: 21, source: 'cron', title: 'Nightly backup check', outcome: 'finished', model: 'gpt-5.5-mini',
        steps: [s('run', 'Run systemctl status backup', 4), s('file', 'Read backup.log', 3), s('generic', 'Send summary', 2)] },
    ],
  },
  {
    id: 'parallel', name: 'Parallel chats', blurb: 'Four chats from Discord, Web, Cron and Talk overlap', length: 84,
    runs: [
      { id: 'p1', at: 2, source: 'discord', title: 'Recommend a weekend hike', outcome: 'finished', model: 'gpt-5.5',
        steps: [s('web', 'Search trail conditions', 6), s('web', 'Fetch weather forecast', 5), s('web', 'Fetch park alerts', 4), s('generic', 'Compose reply', 4)] },
      { id: 'p2', at: 5, source: 'web', title: 'Refactor observer tests', outcome: 'finished', model: 'gpt-5.5',
        steps: [s('file', 'Read observer.test.mjs', 3), s('search', 'Search “prompt_settled”', 3), s('edit', 'Edit observer.test.mjs', 8),
          s('run', 'Run node --test', 12), s('edit', 'Edit observer.mjs', 6), s('run', 'Run node --test', 10), s('run', 'Run make test', 9)],
        helpers: [{ goal: 'Find flaky PTY tests', at: 14, d: 22, tools: 14, last: 'terminal' },
          { goal: 'Review socket teardown', at: 20, d: 16, tools: 7, last: 'read_file' }] },
      { id: 'p3', at: 12, source: 'cron', title: 'Morning news digest', outcome: 'finished', model: 'gpt-5.5-mini',
        steps: [s('web', 'Fetch headlines', 5), s('web', 'Fetch tech feed', 5), s('generic', 'Write digest', 6)] },
      { id: 'p4', at: 33, source: 'talk', title: 'What’s on my calendar?', outcome: 'finished', model: 'gpt-5.5',
        steps: [s('generic', 'Read calendar', 4), s('generic', 'Check travel time', 4)] },
    ],
  },
  {
    id: 'attention', name: 'Needs you', blurb: 'An approval waits in Hermes Web for 40 seconds', length: 70,
    runs: [{ id: 'n', at: 3, source: 'web', title: 'Deploy the Talk refinement', outcome: 'finished', model: 'gpt-5.5',
      steps: [s('file', 'Read docs/DEPLOYMENT.md', 4), s('run', 'Run pnpm deploy:talk', 46), s('run', 'Verify readback', 5)],
      attention: { at: 9, d: 40, kind: 'approval' } }],
  },
  {
    id: 'failure', name: 'Failure', blurb: 'A test run fails; the notice is kept', length: 60,
    runs: [{ id: 'f', at: 3, source: 'web', title: 'Update Wi-Fi diagnostics', outcome: 'failed', model: 'gpt-5.5',
      steps: [s('file', 'Read wifi_test.c', 3), s('edit', 'Edit network.mjs', 5), s('run', 'Run make test', 12)] }],
  },
  {
    id: 'interrupt', name: 'Interrupted', blurb: 'A long run is stopped from Hermes Web', length: 50,
    runs: [{ id: 'i', at: 3, source: 'discord', title: 'Summarize this week’s commits', outcome: 'interrupted', model: 'gpt-5.5',
      steps: [s('run', 'Run git log', 4), s('file', 'Read CHANGELOG.md', 4), s('generic', 'Draft summary', 9)] }],
  },
  {
    id: 'stale', name: 'Feed lost', blurb: 'Presence drops mid-run, then recovers', length: 64, feedLost: [16, 34],
    runs: [{ id: 'l', at: 3, source: 'web', title: 'Plan Raycast widget refresh', outcome: 'finished', model: 'gpt-5.5',
      steps: [s('file', 'Read raycast README', 6), s('search', 'Search “useInterval”', 8), s('edit', 'Edit kit-status.tsx', 20), s('run', 'Run ray lint', 10)] }],
  },
  { id: 'ambient', name: 'Ambient', blurb: 'Long quiet: the always-on idle look', length: 60, runs: [] },
];

// A small seeded generator, so today's history is the same on every reload.
function seeded(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
}
const historyTitles: [Source, string][] = [
  ['cron', 'Morning news digest'], ['discord', 'Is the farmers market open?'], ['web', 'Review Panel Lab build'],
  ['talk', 'Set a reminder for the dentist'], ['web', 'Explain the KB4 handshake'], ['cron', 'Check disk usage'],
  ['discord', 'Find a ramen recipe'], ['web', 'Draft deployment notes'], ['talk', 'How long to the airport?'],
  ['web', 'Compare Wake Lock support'], ['cron', 'Nightly backup check'], ['discord', 'Movie times tonight'],
  ['web', 'Tidy the TASKS checklist'], ['talk', 'Read me the weather'],
];
const historyCats: Category[] = ['file', 'search', 'web', 'run', 'edit', 'generic'];
export function seedHistory(now: number): HistoryTurn[] {
  const random = seeded(20261221);
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  let at = day.getTime() + 7.2 * 3600_000;
  const turns: HistoryTurn[] = [];
  for (let i = 0; at < now - 6 * 60_000; i++) {
    const [source, title] = historyTitles[i % historyTitles.length]!;
    const steps = 1 + Math.floor(random() * 14);
    const duration = (15 + steps * (6 + random() * 18)) * 1000;
    const roll = random();
    const categories: HistoryTurn['categories'] = {};
    for (let n = 0; n < steps; n++) {
      const c = historyCats[Math.floor(random() * historyCats.length)]!;
      categories[c] = (categories[c] ?? 0) + 1;
    }
    turns.push({ startedAt: at, endedAt: at + duration, outcome: roll > .93 ? 'failed' : roll > .88 ? 'interrupted' : 'finished',
      title, source, steps, categories });
    at += duration + (8 + random() * 70) * 60_000;
  }
  return turns;
}

const runEnd = (run: ScriptRun) => run.at + 1 + run.steps.reduce((sum, step) => sum + step.d, 0);

export const agentKit = { name: 'Kit', monogram: 'K', hue: 165 };

// t is scenario seconds; epoch is the wall time of t = 0.
export function snapshotAt(script: Script, t: number, tier: Tier, epoch: number, seed: HistoryTurn[]): Snapshot {
  const now = epoch + t * 1000;
  const wall = (sec: number) => epoch + sec * 1000;
  const lost = script.feedLost && t >= script.feedLost[0] && t < script.feedLost[1];
  const runs: Run[] = [];
  const history: HistoryTurn[] = [...seed];
  let lastEnd: { run: ScriptRun; end: number } | undefined;
  let lastRun: Run | undefined;
  for (const run of script.runs) {
    if (t < run.at) continue;
    const end = runEnd(run);
    const ended = t >= end;
    const steps: Step[] = [];
    let cursor = run.at + 1;
    const counts: HistoryTurn['categories'] = {};
    for (const [index, step] of run.steps.entries()) {
      if (t < cursor) break;
      const stepEnd = cursor + step.d;
      const last = index === run.steps.length - 1;
      // A failed or interrupted run ends on its last step.
      const status = t < stepEnd ? 'running' : last && run.outcome !== 'finished' ? 'failed' : 'done';
      const realLabel = tier >= 3 || (tier >= 2 && run.source === 'talk');
      steps.push({ id: `${run.id}-${index}`, category: step.c, label: realLabel ? step.label : categoryCaption[step.c],
        startedAt: wall(cursor), ...(status !== 'running' ? { endedAt: wall(stepEnd) } : {}), status });
      counts[step.c] = (counts[step.c] ?? 0) + 1;
      cursor = stepEnd;
    }
    const helpers: Helper[] = (run.helpers ?? []).filter(helper => t >= helper.at).map((helper, index) => {
      const done = t >= helper.at + helper.d;
      const progress = Math.min(1, (t - helper.at) / helper.d);
      return { id: `${run.id}-h${index}`, goal: helper.goal, status: done ? 'done' : 'running', startedAt: wall(helper.at),
        ...(done ? { endedAt: wall(helper.at + helper.d) } : {}),
        ...(tier >= 3 ? { tools: Math.max(1, Math.round(helper.tools * progress)), lastTool: helper.last } : {}) };
    });
    const attention = run.attention && t >= run.attention.at && t < run.attention.at + run.attention.d
      ? { kind: run.attention.kind, since: wall(run.attention.at) } : undefined;
    const done = steps.filter(step => step.status !== 'running').length;
    const live: Run = {
      id: run.id, startedAt: wall(run.at), steps,
      helpers: tier >= 2 ? helpers : [],
      ...(tier >= 2 ? { title: run.title, source: run.source, model: run.model ?? 'gpt-5.5' } : {}),
      ...(ended ? { endedAt: wall(end), outcome: run.outcome } : {}),
      ...(attention ? { attention } : {}),
      ...(tier >= 3 || (tier >= 2 && run.source === 'talk') ? { usage: { contextPct: Math.min(92, 9 + done * 6 + Math.round((t - run.at) * .4)),
        tokensIn: 4200 + Math.round((t - run.at) * 1830) } } : {}),
    };
    if (ended) {
      history.push({ startedAt: wall(run.at), endedAt: wall(end), outcome: run.outcome, title: run.title, source: run.source,
        steps: run.steps.length, categories: counts });
      if (!lastEnd || end > lastEnd.end) { lastEnd = { run, end }; lastRun = live; }
      // Ended runs stay listed briefly so a ladder can settle with its final check marks.
      if (t - end < 20) runs.push(live);
    } else runs.push(live);
  }
  const active = runs.filter(run => run.endedAt === undefined);
  // Before any scripted turn has ended, the last seeded turn stands in, its steps spread evenly.
  const prior = seed.filter(turn => turn.endedAt <= now).at(-1);
  if (!lastRun && prior) {
    const cats = Object.entries(prior.categories).flatMap(([c, n]) => Array<Category>(n).fill(c as Category));
    const each = (prior.endedAt - prior.startedAt) / Math.max(1, cats.length);
    lastRun = { id: 'prior', startedAt: prior.startedAt, endedAt: prior.endedAt, outcome: prior.outcome, helpers: [],
      ...(tier >= 2 && prior.title && prior.source ? { title: prior.title, source: prior.source } : {}),
      steps: cats.map((c, i) => ({ id: `prior-${i}`, category: c, label: categoryCaption[c], startedAt: prior.startedAt + i * each,
        endedAt: prior.startedAt + (i + 1) * each, status: i === cats.length - 1 && prior.outcome !== 'finished' ? 'failed' : 'done' })) };
  }
  // Presence: the bridge projection, with the 20 s success cue and its immediate replacement.
  let state: Presence['state'] = 'quiet';
  let cue: Snapshot['cue'];
  let notice: Snapshot['notice'];
  if (active.length) state = 'working';
  else if (lastEnd) {
    const since = t - lastEnd.end;
    if (lastEnd.run.outcome === 'finished' && since < 20) {
      state = 'finished';
      cue = { endedAt: wall(lastEnd.end), tookMs: (lastEnd.end - lastEnd.run.at) * 1000, ...(tier >= 2 ? { title: lastEnd.run.title } : {}) };
    } else if (lastEnd.run.outcome !== 'finished' && since < 300) {
      state = 'notice';
      notice = { outcome: lastEnd.run.outcome as 'failed' | 'interrupted', at: wall(lastEnd.end), ...(tier >= 2 ? { title: lastEnd.run.title } : {}) };
    }
  }
  const presence: Presence = lost
    ? { state: 'unknown', connection: 'none', tracking: 'unavailable', active: 0, source: 'hermes', feed: 'unavailable' }
    : { state, connection: 'all', tracking: 'limited', active: active.length, source: 'hermes', feed: 'available' };
  const workingSince = active.length ? Math.min(...active.map(run => run.startedAt)) : undefined;
  const observedAt = lost ? wall(script.feedLost![0]) : now - (Math.floor(t * 1000) % 1000);
  const stepsToday = history.reduce((sum, turn) => sum + turn.steps, 0) + active.reduce((sum, run) => sum + run.steps.length, 0);
  return {
    now, tier, presence, observedAt,
    ...(workingSince !== undefined && !lost ? { workingSince } : {}),
    runs: lost || tier === 0 ? [] : runs,
    ...(lastRun && tier > 0 && !lost ? { lastRun } : {}),
    ...(cue && !lost ? { cue } : {}),
    ...(notice && !lost ? { notice } : {}),
    history: tier === 0 ? [] : history.map(turn => tier >= 2 ? turn : { ...turn, title: undefined, source: undefined } as HistoryTurn),
    ...(tier >= 2 ? { plan: { name: 'ChatGPT Pro', windows: [
      { label: '5-hour', usedPct: Math.min(99, 31 + Math.floor(stepsToday / 9)), resetsAt: epoch + 132 * 60_000 },
      { label: 'Weekly', usedPct: Math.min(99, 18 + Math.floor(stepsToday / 40)), resetsAt: epoch + 3 * 86_400_000 + 5 * 3_600_000 },
    ] } } : {}),
    background: tier >= 2 ? active.reduce((sum, run) => sum + run.steps.filter(step => step.status === 'running' && step.category === 'run').length, 0) : 0,
    link: { observer: presence.connection, feed: presence.feed, panel: 'usb' },
    agent: agentKit,
  };
}
