// The Status page's view model: one StatusView, five themes. Every theme takes its headline, finish
// cue, staleness and day boundaries from these helpers, so they never disagree about Kit's state.
// Richer tiers are optional fields; a module whose field is absent is hidden, never explained.
import { activityLabel, displayState, easternTime, freshnessMs, hermesTimeZone, isObserved, linkDetail } from '@kitbox/shared';
import type { Presence, StatusCategory, StatusHistoryTurn, StatusRun, StatusSource, StatusStep, StatusView } from '@kitbox/shared';
import { applyFeeds, emptyFeeds } from './feeds';
import type { StatusFeeds } from './feeds';

export type { StatusView, StatusRun, StatusStep, StatusHistoryTurn, StatusCategory, StatusSource };
export type Category = StatusCategory | 'agent';

export const agent = { name: 'Kit', monogram: 'K' };
export { finishCueMs } from './feeds';
import { finishCueMs } from './feeds';
export const categories: StatusCategory[] = ['file', 'search', 'web', 'run', 'edit', 'generic'];
export const categoryCaption: Record<Category, string> = {
  file: 'Reading a file', search: 'Searching files', web: 'Using the web', run: 'Running a tool',
  edit: 'Editing a file', generic: 'Using a tool', agent: 'Helper agent',
};
export const sourceName: Record<StatusSource, string> = { web: 'Hermes Web', discord: 'Discord', cron: 'Cron', talk: 'Talk', desktop: 'Desktop' };

// What each module needs. Absent means hidden.
export const hasSteps = (view: StatusView) => view.runs !== undefined;
export const hasHistory = (view: StatusView) => view.history !== undefined;
// Chats are known (titles, sources, helpers): from the Hermes session feed, or the owner channel.
export const hasOwner = (view: StatusView) => view.owner !== undefined ||
  [...(view.runs ?? []), ...(view.lastRun ? [view.lastRun] : [])].some(run => run.title !== undefined || run.source !== undefined) ||
  (view.history ?? []).some(turn => turn.title !== undefined || turn.source !== undefined);

export const activeRuns = (view: StatusView) => (view.runs ?? []).filter(run => run.endedAt === undefined);
export const currentStep = (run: StatusRun) => [...run.steps].reverse().find(step => step.status === 'running');
export const helpersOf = (runs: StatusRun[]) => runs.flatMap(run => run.helpers ?? []);

export const elapsed = (from: number, to: number) => {
  const total = Math.max(0, Math.floor((to - from) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
export const tookPhrase = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} seconds` : `${elapsed(0, ms)} minutes`;
};

// A snapshot is stale once the page has not seen an observed one for the freshness window.
export const isStale = (view: StatusView) => view.observedAt === undefined || view.now - view.observedAt > freshnessMs;

// The finish cue lasts at most 20 s from the completion, and never outlives fresher work.
export function cueShown(view: StatusView) {
  const cue = view.cue;
  return !!cue && view.now >= cue.endedAt && view.now - cue.endedAt < finishCueMs && cue.endedAt >= (view.activeSeenAt ?? 0);
}

// The headline: attention outranks work, work outranks a finish, and anything unobserved or stale
// is unknown, never idle.
export type Headline = 'working' | 'attention' | 'finished' | 'notice' | 'standing_by' | 'connecting' | 'unknown';
export function headline(view: StatusView): Headline {
  const state = displayState(view.presence);
  if (state === 'unknown') return 'unknown';
  if (state === 'initializing') return 'connecting';
  if (isStale(view)) return 'unknown';
  if (activeRuns(view).some(run => run.attention)) return 'attention';
  // A request Talk itself is running is first-hand: it counts as work a poll before presence says so.
  if (state === 'working' || activeRuns(view).length > 0) return 'working';
  if (state === 'finished') return cueShown(view) ? 'finished' : 'standing_by';
  if (state === 'notice' || state === 'failed' || state === 'interrupted') return 'notice';
  return 'standing_by';
}
// Words from the shared presence vocabulary, so Status, Talk and Raycast say the same thing.
export function headlineText(view: StatusView, h = headline(view)) {
  if (h === 'attention') return 'Needs you';
  if (h === 'notice') {
    const outcome = view.notice?.outcome;
    return outcome ? activityLabel(outcome) : activityLabel(displayState(view.presence));
  }
  const state = { working: 'working', finished: 'finished', standing_by: 'standing_by', connecting: 'initializing', unknown: 'unknown' } as const;
  return activityLabel(state[h]);
}

export type Tone = 'calm' | 'live' | 'attention' | 'problem' | 'dim';
// One line under the state: what Kit is doing right now, at the best detail the data allows.
export function nowLine(view: StatusView): { text: string; tone: Tone } {
  const h = headline(view);
  const runs = activeRuns(view);
  if (h === 'unknown') return { text: view.observedAt ? `Last observed ${easternTime(view.observedAt, true)} · reconnecting` : 'Waiting for the presence feed', tone: 'dim' };
  if (h === 'connecting') return { text: 'Connecting to Hermes', tone: 'dim' };
  if (h === 'attention') {
    const attention = runs.find(item => item.attention)!.attention!;
    return { text: `${attention.kind === 'approval' ? 'Approval' : 'A question'} waiting in Hermes Web · ${elapsed(attention.since, view.now)}`, tone: 'attention' };
  }
  if (h === 'finished') {
    const cue = view.cue!;
    return { text: cue.tookMs !== undefined ? `Finished at ${easternTime(cue.endedAt)} · took ${tookPhrase(cue.tookMs)}` : 'A turn just finished', tone: 'calm' };
  }
  if (h === 'notice') {
    const notice = view.notice;
    if (!notice) return { text: 'The last turn did not finish', tone: 'problem' };
    return { text: `${notice.outcome === 'failed' ? 'Failed' : 'Interrupted'} at ${easternTime(notice.at)}${notice.title ? ` · ${notice.title}` : ''}`, tone: 'problem' };
  }
  if (h === 'working') {
    const step = runs.flatMap(run => run.steps).filter(item => item.status === 'running').at(-1);
    if (step) return { text: step.label, tone: 'live' };
    // Steps are known only for the requests listed; other work is just counted.
    if (runs.length > 0 && runs.length >= view.presence.active) return { text: 'Waiting for the first step…', tone: 'live' };
    return { text: view.presence.active > 1 ? `${view.presence.active} turns active` : 'One turn active', tone: 'live' };
  }
  const last = todayTurns(view).at(-1);
  if (last) return { text: `Last turn ended ${easternTime(last.endedAt)}`, tone: 'calm' };
  if (hasHistory(view)) return { text: 'Nothing yet today', tone: 'calm' };
  const span = view.seen?.findLast(item => item.to !== undefined);
  return { text: span ? `Last seen working ${easternTime(span.to!)}` : 'No work seen on this page yet', tone: 'calm' };
}

export function linkText(presence: Presence) {
  return linkDetail(presence) || 'Observer connected';
}
export const linkOk = (presence: Presence) => isObserved(presence) && presence.connection === 'all';

// Eastern calendar days: today's history resets at Hermes' midnight, not the viewer's.
export const dayKey = (at: number) => new Date(at).toLocaleDateString('en-CA', { timeZone: hermesTimeZone });
export function easternClock(at: number) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: hermesTimeZone, hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at);
  const part = (type: string) => Number(parts.find(item => item.type === type)?.value ?? 0);
  return { hour: part('hour'), minute: part('minute'), second: part('second') };
}
// Today at the given Eastern hour, as a timestamp.
export function easternHour(now: number, hour: number) {
  const { hour: h, minute, second } = easternClock(now);
  return now - ((h * 60 + minute) * 60 + second) * 1000 - (now % 1000) + hour * 3_600_000;
}
export const todayTurns = (view: StatusView) => (view.history ?? []).filter(turn => dayKey(turn.endedAt) === dayKey(view.now));

export function tally(view: StatusView) {
  const turns = todayTurns(view);
  return {
    turns: turns.length,
    finished: turns.filter(turn => turn.outcome === 'finished').length,
    problems: turns.filter(turn => turn.outcome !== 'finished').length,
    steps: turns.reduce((sum, turn) => sum + turn.steps, 0),
    busyMs: turns.reduce((sum, turn) => sum + (turn.endedAt - turn.startedAt), 0),
  };
}

// Tool counts by category: today's turns plus live ones, or live ones alone.
export function categoryTotals(view: StatusView, liveOnly = false): [StatusCategory, number][] {
  const totals: Partial<Record<StatusCategory, number>> = {};
  if (!liveOnly) for (const turn of todayTurns(view)) for (const [c, n] of Object.entries(turn.categories) as [StatusCategory, number][]) totals[c] = (totals[c] ?? 0) + n;
  for (const run of activeRuns(view)) for (const step of run.steps) if (step.kind !== 'agent') totals[step.category] = (totals[step.category] ?? 0) + 1;
  return categories.map(c => [c, totals[c] ?? 0]);
}
// Tools started in the last ten minutes.
export const pace = (view: StatusView) => (view.runs ?? []).reduce((sum, run) => sum + run.steps.filter(step => step.startedAt > view.now - 600_000).length, 0);

// ─── Tier 0: what the page itself can observe from presence ───────────────────────────────────
export interface PresenceTracker {
  presence: Presence;
  observedAt?: number;
  workingSince?: number;
  activeSeenAt?: number;
  finishedSince?: number;
  seen: { from: number; to?: number; active: number }[];
  // When the page first had an observed snapshot, and what it counted since.
  watchedSince?: number;
  seenTurns: number;
  // The active count at the last observed snapshot; unknown after an unobserved one.
  lastActive?: number;
  samples: { at: number; active: number }[];
}
export const initialTracker = (presence: Presence): PresenceTracker => ({ presence, seen: [], seenTurns: 0, samples: [] });
export const seenLimit = 200;
const sampleLimit = 400;

// Fold one presence snapshot, received at `at`, into what the page has seen.
export function trackPresence(previous: PresenceTracker, presence: Presence, at: number): PresenceTracker {
  const state = displayState(presence);
  const observed = isObserved(presence);
  const next: PresenceTracker = { ...previous, presence, seen: previous.seen };
  if (observed) {
    next.observedAt = at;
    next.watchedSince ??= at;
  }
  const open = previous.seen.at(-1)?.to === undefined ? previous.seen.at(-1) : undefined;
  // Turn starts the page saw: each rise of the active count. A feed gap forgets the baseline, so a
  // return at the same count is not a new turn.
  if (observed) {
    const active = state === 'working' ? presence.active : 0;
    const base = previous.lastActive ?? (open ? open.active : 0);
    next.seenTurns = previous.seenTurns + Math.max(0, active - base);
    next.lastActive = active;
    if (previous.samples.at(-1)?.active !== active) next.samples = [...previous.samples, { at, active }].slice(-sampleLimit);
  } else delete next.lastActive;
  if (state === 'working') {
    next.workingSince = previous.workingSince ?? at;
    next.activeSeenAt = at;
    next.seen = open
      ? [...previous.seen.slice(0, -1), { ...open, active: Math.max(open.active, presence.active) }]
      : [...previous.seen, { from: at, active: presence.active }].slice(-seenLimit);
  } else {
    // An unobserved snapshot proves nothing: the open span ends where the page last knew it was
    // working, and the timer only resets once presence reports something else.
    if (open) next.seen = [...previous.seen.slice(0, -1), { ...open, to: observed ? at : previous.activeSeenAt ?? open.from }];
    if (observed) delete next.workingSince;
  }
  if (state === 'finished') next.finishedSince = previous.finishedSince ?? at;
  else if (observed) delete next.finishedSince;
  return next;
}

// Totals from the spans the page has seen, for the layouts that have no history. They describe this
// page's own watching, never "today": the page cannot know what happened before it opened.
export interface ObservedFacts {
  since: number; turns: number; busyMs: number; stretches: number; peak: number;
  longest?: { ms: number; from: number };
  last?: { endedAt: number; ms: number };
}
export function observedFacts(view: StatusView): ObservedFacts | undefined {
  if (view.watchedSince === undefined) return undefined;
  const spans = view.seen ?? [];
  let busyMs = 0;
  let longest: ObservedFacts['longest'];
  let last: ObservedFacts['last'];
  for (const span of spans) {
    const ms = Math.max(0, (span.to ?? view.now) - span.from);
    busyMs += ms;
    if (!longest || ms > longest.ms) longest = { ms, from: span.from };
    if (span.to !== undefined && (!last || span.to >= last.endedAt)) last = { endedAt: span.to, ms };
  }
  return { since: view.watchedSince, turns: view.seenTurns ?? 0, busyMs, stretches: spans.length,
    peak: Math.max(0, ...spans.map(span => span.active)), ...(longest ? { longest } : {}), ...(last ? { last } : {}) };
}

// "38s", "4m 12s", "1h 05m": compact lengths for facts.
export function compactDuration(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  if (m < 60) return `${m}m ${String(total % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

// The live view. It starts from presence alone (tier 0) and adds what each feed has relayed.
export function liveView(tracker: PresenceTracker, now: number, feeds: StatusFeeds = emptyFeeds): StatusView {
  const observed = displayState(tracker.presence);
  const base: StatusView = {
    now, presence: tracker.presence, seen: tracker.seen,
    ...(tracker.watchedSince !== undefined ? { watchedSince: tracker.watchedSince, seenTurns: tracker.seenTurns, samples: tracker.samples } : {}),
    ...(tracker.observedAt !== undefined ? { observedAt: tracker.observedAt } : {}),
    ...(tracker.workingSince !== undefined && observed === 'working' ? { workingSince: tracker.workingSince } : {}),
    ...(tracker.activeSeenAt !== undefined ? { activeSeenAt: tracker.activeSeenAt } : {}),
    ...(tracker.finishedSince !== undefined && observed === 'finished' ? { cue: { endedAt: tracker.finishedSince } } : {}),
  };
  return applyFeeds(base, feeds);
}
