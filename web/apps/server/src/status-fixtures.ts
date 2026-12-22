// Status page fixtures: the status lab's scenarios as deterministic StatusView snapshots, so every
// theme can be exercised at full richness before the bridge (S2) or the owner channel (S3) exist.
// Simulation only. Everything here is synthetic; nothing comes from Hermes.
import { hermesTimeZone, statusViewSchema } from '@kitbox/shared';
import type { Presence, StatusCategory, StatusHelper, StatusHistoryTurn, StatusOutcome, StatusRun, StatusScenario, StatusSource, StatusStep, StatusView } from '@kitbox/shared';

const caption: Record<StatusCategory, string> = {
  file: 'Reading a file', search: 'Searching files', web: 'Using the web', run: 'Running a tool', edit: 'Editing a file', generic: 'Using a tool',
};
interface ScriptStep { c: StatusCategory; label: string; d: number }
interface ScriptRun {
  id: string; at: number; source: StatusSource; title: string; outcome: StatusOutcome; steps: ScriptStep[];
  helpers?: { goal: string; at: number; d: number }[];
  attention?: { at: number; d: number; kind: 'approval' | 'clarify' };
  model?: string;
}
export interface Script { id: StatusScenario; length: number; runs: ScriptRun[]; feedLost?: [number, number] }

const s = (c: StatusCategory, label: string, d: number): ScriptStep => ({ c, label, d });
export const scripts: Script[] = [
  { id: 'tour', length: 100, runs: [
    { id: 'a', at: 6, source: 'web', title: 'Sketch five dashboard layouts', outcome: 'finished', model: 'gpt-5.5',
      steps: [s('file', 'Read docs/TASKS.md', 3), s('search', 'Search “presenceSchema”', 4), s('file', 'Read web/README.md', 3),
        s('web', 'Fetch Safari Wake Lock support', 6), s('run', 'Run pnpm typecheck', 11), s('edit', 'Edit status-lab/model.ts', 5), s('run', 'Run vitest', 6)],
      helpers: [{ goal: 'Survey Hermes gateway RPC methods', at: 14, d: 19 }], attention: { at: 28, d: 7, kind: 'approval' } },
    { id: 'b', at: 21, source: 'cron', title: 'Nightly backup check', outcome: 'finished', model: 'gpt-5.5-mini',
      steps: [s('run', 'Run systemctl status backup', 4), s('file', 'Read backup.log', 3), s('generic', 'Send summary', 2)] },
  ] },
  { id: 'parallel', length: 84, runs: [
    { id: 'p1', at: 2, source: 'discord', title: 'Recommend a weekend hike', outcome: 'finished', model: 'gpt-5.5',
      steps: [s('web', 'Search trail conditions', 6), s('web', 'Fetch weather forecast', 5), s('web', 'Fetch park alerts', 4), s('generic', 'Compose reply', 4)] },
    { id: 'p2', at: 5, source: 'web', title: 'Refactor observer tests', outcome: 'finished', model: 'gpt-5.5',
      steps: [s('file', 'Read observer.test.mjs', 3), s('search', 'Search “prompt_settled”', 3), s('edit', 'Edit observer.test.mjs', 8),
        s('run', 'Run node --test', 12), s('edit', 'Edit observer.mjs', 6), s('run', 'Run node --test', 10), s('run', 'Run make test', 9)],
      helpers: [{ goal: 'Find flaky PTY tests', at: 14, d: 22 }, { goal: 'Review socket teardown', at: 20, d: 16 }] },
    { id: 'p3', at: 12, source: 'cron', title: 'Morning news digest', outcome: 'finished', model: 'gpt-5.5-mini',
      steps: [s('web', 'Fetch headlines', 5), s('web', 'Fetch tech feed', 5), s('generic', 'Write digest', 6)] },
    { id: 'p4', at: 33, source: 'talk', title: 'What’s on my calendar?', outcome: 'finished', model: 'gpt-5.5',
      steps: [s('generic', 'Read calendar', 4), s('generic', 'Check travel time', 4)] },
  ] },
  { id: 'attention', length: 70, runs: [{ id: 'n', at: 3, source: 'web', title: 'Deploy the Talk refinement', outcome: 'finished', model: 'gpt-5.5',
    steps: [s('file', 'Read docs/DEPLOYMENT.md', 4), s('run', 'Run pnpm deploy:talk', 46), s('run', 'Verify readback', 5)],
    attention: { at: 9, d: 40, kind: 'approval' } }] },
  { id: 'failure', length: 60, runs: [{ id: 'f', at: 3, source: 'web', title: 'Update Wi-Fi diagnostics', outcome: 'failed', model: 'gpt-5.5',
    steps: [s('file', 'Read wifi_test.c', 3), s('edit', 'Edit network.mjs', 5), s('run', 'Run make test', 12)] }] },
  { id: 'interrupt', length: 50, runs: [{ id: 'i', at: 3, source: 'discord', title: 'Summarize this week’s commits', outcome: 'interrupted', model: 'gpt-5.5',
    steps: [s('run', 'Run git log', 4), s('file', 'Read CHANGELOG.md', 4), s('generic', 'Draft summary', 9)] }] },
  { id: 'stale', length: 64, feedLost: [16, 34], runs: [{ id: 'l', at: 3, source: 'web', title: 'Plan Raycast widget refresh', outcome: 'finished', model: 'gpt-5.5',
    steps: [s('file', 'Read raycast README', 6), s('search', 'Search “useInterval”', 8), s('edit', 'Edit kit-status.tsx', 20), s('run', 'Run ray lint', 10)] }] },
  { id: 'quiet', length: 60, runs: [] },
];

// A small seeded generator, so today's history is the same on every request.
function seeded(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
}
const historyTitles: [StatusSource, string][] = [
  ['cron', 'Morning news digest'], ['discord', 'Is the farmers market open?'], ['web', 'Review Panel Lab build'],
  ['talk', 'Set a reminder for the dentist'], ['web', 'Explain the KB4 handshake'], ['cron', 'Check disk usage'],
  ['discord', 'Find a ramen recipe'], ['web', 'Draft deployment notes'], ['talk', 'How long to the airport?'],
  ['web', 'Compare Wake Lock support'], ['cron', 'Nightly backup check'], ['discord', 'Movie times tonight'],
  ['web', 'Tidy the TASKS checklist'], ['talk', 'Read me the weather'],
];
const historyCats: StatusCategory[] = ['file', 'search', 'web', 'run', 'edit', 'generic'];
export function seedHistory(midnight: number, now: number): StatusHistoryTurn[] {
  const random = seeded(20261221);
  let at = midnight + 7.2 * 3600_000;
  const turns: StatusHistoryTurn[] = [];
  for (let i = 0; at < now - 6 * 60_000; i++) {
    const [source, title] = historyTitles[i % historyTitles.length]!;
    const steps = 1 + Math.floor(random() * 14);
    const duration = Math.round((15 + steps * (6 + random() * 18)) * 1000);
    const roll = random();
    const categories: StatusHistoryTurn['categories'] = {};
    for (let n = 0; n < steps; n++) {
      const c = historyCats[Math.floor(random() * historyCats.length)]!;
      categories[c] = (categories[c] ?? 0) + 1;
    }
    turns.push({ startedAt: at, endedAt: at + duration, outcome: roll > .93 ? 'failed' : roll > .88 ? 'interrupted' : 'finished', title, source, steps, categories });
    at += duration + Math.round((8 + random() * 70) * 60_000);
  }
  return turns;
}

// Today's Eastern midnight. The fixture clock reads 4:12 PM Eastern at t = 0, so every theme has a
// day of history to show.
export function easternMidnight(now: number) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: hermesTimeZone, hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(now);
  const part = (type: string) => Number(parts.find(item => item.type === type)?.value ?? 0);
  return now - ((part('hour') * 60 + part('minute')) * 60 + part('second')) * 1000 - (now % 1000);
}
export const fixtureEpoch = (wall = Date.now()) => easternMidnight(wall) + (16 * 60 + 12) * 60_000;

const runEnd = (run: ScriptRun) => run.at + 1 + run.steps.reduce((sum, step) => sum + step.d, 0);

// t is scenario seconds (wrapped to the script's length); tier is 0 (presence), 1 (bridge) or 2 (owner channel).
// With `talk`, tier 0 also carries the first scripted run as a call Talk itself made: its steps with real
// labels and nothing else, which is all the owner's socket relays for it.
export function statusFixture(id: StatusScenario, seconds: number, tier: 0 | 1 | 2, epoch = fixtureEpoch(), options: { talk?: boolean } = {}): StatusView {
  const script = scripts.find(item => item.id === id)!;
  const t = Math.max(0, seconds) % script.length;
  const wall = (sec: number) => Math.round(epoch + sec * 1000);
  const now = wall(t);
  const lost = !!script.feedLost && t >= script.feedLost[0] && t < script.feedLost[1];
  const seed = seedHistory(easternMidnight(epoch), epoch);
  const runs: StatusRun[] = [];
  const history: StatusHistoryTurn[] = [...seed];
  let lastEnd: { run: ScriptRun; end: number } | undefined;
  let lastRun: StatusRun | undefined;
  const talkRuns: StatusRun[] = [];
  for (const run of script.runs) {
    if (t < run.at) continue;
    const end = runEnd(run);
    const ended = t >= end;
    const steps: StatusStep[] = [];
    let cursor = run.at + 1;
    const counts: StatusHistoryTurn['categories'] = {};
    // Real labels exist only for Talk's own calls; every other chat shows the category caption.
    const talkCall = options.talk === true && tier === 0 && run === script.runs[0];
    const realLabel = (tier >= 2 && run.source === 'talk') || talkCall;
    for (const [index, step] of run.steps.entries()) {
      if (t < cursor) break;
      const stepEnd = cursor + step.d;
      const last = index === run.steps.length - 1;
      const status = t < stepEnd ? 'running' : last && run.outcome !== 'finished' ? 'failed' : 'done';
      steps.push({ id: `${run.id}-${index}`, category: step.c, label: realLabel ? step.label : caption[step.c],
        startedAt: wall(cursor), ...(status !== 'running' ? { endedAt: wall(stepEnd) } : {}), status });
      counts[step.c] = (counts[step.c] ?? 0) + 1;
      cursor = stepEnd;
    }
    const helpers: StatusHelper[] = (run.helpers ?? []).filter(helper => t >= helper.at).map((helper, index) => {
      const done = t >= helper.at + helper.d;
      return { id: `${run.id}-h${index}`, goal: helper.goal, status: done ? 'done' : 'running', startedAt: wall(helper.at),
        ...(done ? { endedAt: wall(helper.at + helper.d) } : {}) };
    });
    const attention = run.attention && t >= run.attention.at && t < run.attention.at + run.attention.d
      ? { kind: run.attention.kind, since: wall(run.attention.at) } : undefined;
    const done = steps.filter(step => step.status !== 'running').length;
    const live: StatusRun = {
      id: run.id, startedAt: wall(run.at), steps,
      ...(tier >= 2 ? { title: run.title, source: run.source, model: run.model ?? 'gpt-5.5', helpers } : {}),
      ...(ended ? { endedAt: wall(end), outcome: run.outcome } : {}),
      ...(attention ? { attention } : {}),
      ...(tier >= 2 && run.source === 'talk' ? { usage: { contextPct: Math.min(92, 9 + done * 6 + Math.round((t - run.at) * .4)) } } : {}),
    };
    if (talkCall) {
      talkRuns.push(live);
    }
    if (ended) {
      history.push({ startedAt: wall(run.at), endedAt: wall(end), outcome: run.outcome, title: run.title, source: run.source, steps: run.steps.length, categories: counts });
      if (!lastEnd || end > lastEnd.end) { lastEnd = { run, end }; lastRun = live; }
      // Ended runs stay listed briefly so a ladder settles with its final marks.
      if (t - end < 20) runs.push(live);
    } else runs.push(live);
  }
  const active = runs.filter(run => run.endedAt === undefined);
  // Before any scripted turn ends, the last seeded turn stands in, its steps spread evenly.
  const prior = seed.filter(turn => turn.endedAt <= now).at(-1);
  if (!lastRun && prior) {
    const cats = Object.entries(prior.categories).flatMap(([c, n]) => Array<StatusCategory>(n).fill(c as StatusCategory));
    const each = (prior.endedAt - prior.startedAt) / Math.max(1, cats.length);
    lastRun = { id: 'prior', startedAt: prior.startedAt, endedAt: prior.endedAt, outcome: prior.outcome,
      ...(tier >= 2 && prior.title && prior.source ? { title: prior.title, source: prior.source, helpers: [] } : {}),
      steps: cats.map((c, i) => ({ id: `prior-${i}`, category: c, label: caption[c], startedAt: Math.round(prior.startedAt + i * each),
        endedAt: Math.round(prior.startedAt + (i + 1) * each), status: i === cats.length - 1 && prior.outcome !== 'finished' ? 'failed' : 'done' })) };
  }
  // Presence as the bridge projects it, with the 20 s success cue and its immediate replacement.
  let state: Presence['state'] = 'quiet';
  let cue: StatusView['cue'];
  let notice: StatusView['notice'];
  if (active.length) state = 'working';
  else if (lastEnd) {
    const since = t - lastEnd.end;
    if (lastEnd.run.outcome === 'finished' && since < 20) {
      state = 'finished';
      cue = { endedAt: wall(lastEnd.end), ...(tier >= 1 ? { tookMs: (lastEnd.end - lastEnd.run.at) * 1000 } : {}), ...(tier >= 2 ? { title: lastEnd.run.title } : {}) };
    } else if (lastEnd.run.outcome !== 'finished' && since < 300) {
      state = 'notice';
      notice = { outcome: lastEnd.run.outcome as 'failed' | 'interrupted', at: wall(lastEnd.end), ...(tier >= 2 ? { title: lastEnd.run.title } : {}) };
    }
  }
  const presence: Presence = lost
    ? { state: 'unknown', connection: 'none', tracking: 'unavailable', active: 0, source: 'fixture', feed: 'unavailable' }
    : { state, connection: 'all', tracking: 'limited', active: active.length, source: 'fixture', feed: 'available' };
  const workingSince = active.length ? Math.min(...active.map(run => run.startedAt)) : undefined;
  const activeSeenAt = active.length ? now : lastEnd ? wall(lastEnd.end) : undefined;
  const observedAt = lost ? wall(script.feedLost![0]) : now - (Math.floor(t * 1000) % 1000);
  const stepsToday = history.reduce((sum, turn) => sum + turn.steps, 0) + active.reduce((sum, run) => sum + run.steps.length, 0);
  // Tier 0: the work spans a page open since t = 0 would have seen from presence alone.
  const seen: NonNullable<StatusView['seen']> = [];
  for (const run of [...script.runs].sort((x, y) => x.at - y.at)) {
    if (t < run.at) continue;
    const to = runEnd(run);
    const open = seen.at(-1);
    if (open && (open.to === undefined || open.to >= wall(run.at))) {
      open.active++;
      if (open.to !== undefined) { if (t < to) delete open.to; else open.to = Math.max(open.to, wall(to)); }
    } else seen.push({ from: wall(run.at), ...(t >= to ? { to: wall(to) } : {}), active: 1 });
  }
  const openSpan = seen.at(-1);
  if (lost && openSpan && openSpan.to === undefined) openSpan.to = wall(script.feedLost![0]);
  // Tier 0 also keeps what the page counted since it began watching (8 AM): the day's earlier turns
  // are the stretches it saw, then the scripted work.
  const watchedSince = easternMidnight(epoch) + 8 * 3600_000;
  const earlier = seed.filter(turn => turn.startedAt >= watchedSince && turn.endedAt <= wall(0));
  const events: [number, number][] = earlier.flatMap(turn => [[turn.startedAt, 1], [turn.endedAt, -1]] as [number, number][]);
  for (const run of script.runs) if (t >= run.at) {
    events.push([wall(run.at), 1]);
    if (t >= runEnd(run)) events.push([wall(runEnd(run)), -1]);
  }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const samples: { at: number; active: number }[] = [{ at: watchedSince, active: 0 }];
  let level = 0;
  for (const [moment, delta] of events) {
    level += delta;
    if (samples.at(-1)!.active === level) continue;
    if (samples.at(-1)!.at === moment) samples[samples.length - 1] = { at: moment, active: level };
    else samples.push({ at: moment, active: level });
  }
  const earlierSpans = earlier.map(turn => ({ from: turn.startedAt, to: turn.endedAt, active: 1 }));
  const seenTurns = earlier.length + script.runs.filter(run => t >= run.at).length;
  const view: StatusView = {
    now, presence, observedAt,
    ...(tier === 0 ? { seen: [...earlierSpans, ...seen], watchedSince, seenTurns, samples } : {}),
    ...(tier === 0 && options.talk ? {
      runs: talkRuns.filter(run => run.endedAt === undefined || now - run.endedAt < 20_000),
      ...(talkRuns.find(run => run.endedAt !== undefined) ? { lastRun: talkRuns.find(run => run.endedAt !== undefined)! } : {}),
    } : {}),
    ...(workingSince !== undefined && !lost ? { workingSince } : {}),
    ...(activeSeenAt !== undefined ? { activeSeenAt } : {}),
    ...(cue && !lost ? { cue } : {}),
    ...(tier >= 1 ? {
      runs: lost ? [] : runs,
      ...(lastRun && !lost ? { lastRun } : {}),
      ...(notice && !lost ? { notice } : {}),
      history: history.map(turn => tier >= 2 ? turn : { startedAt: turn.startedAt, endedAt: turn.endedAt, outcome: turn.outcome, steps: turn.steps, categories: turn.categories }),
    } : {}),
    ...(tier >= 2 ? { owner: {
      background: active.reduce((sum, run) => sum + run.steps.filter(step => step.status === 'running' && step.category === 'run').length, 0),
      plan: { name: 'ChatGPT Pro', windows: [
        { label: '5-hour', usedPct: Math.min(99, 31 + Math.floor(stepsToday / 9)), resetsAt: epoch + 132 * 60_000 },
        { label: 'Weekly', usedPct: Math.min(99, 18 + Math.floor(stepsToday / 40)), resetsAt: epoch + 3 * 86_400_000 + 5 * 3_600_000 },
      ] },
    } } : {}),
  };
  return statusViewSchema.parse(view);
}
