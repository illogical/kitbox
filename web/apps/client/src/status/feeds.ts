// What the owner's socket relays to the Status page beyond presence: Talk's own calls (labels, times
// and outcomes of the requests it submitted) and, from S2, the bridge's per-turn detail. Pure
// functions only. Everything arrives with the server's clock in `now`, so a device whose clock is off
// still lines up. Nothing here carries conversation text, arguments or results.
import type { ObservedStatusMessage, StatusHistoryTurn, StatusRun, StatusStep, StatusView, TalkStatusMessage } from '@kitbox/shared';

// A finish cue lasts at most this long from the actual completion.
export const finishCueMs = 20_000;
// A failed or interrupted request stays a notice for this long.
const noticeMs = 300_000;
// Presence trails the server's own result by a poll or two; work seen inside this window is the same
// request still being reported, not fresh work.
export const presenceLagMs = 3000;
// Requests that started this close together are the same turn seen from two sides.
const joinMs = 10_000;

export interface TalkFeed { run?: StatusRun; last?: StatusRun }
export interface ObservedFeed { runs: StatusRun[]; lastRun?: StatusRun; history: StatusHistoryTurn[] }
export interface StatusFeeds { talk?: TalkFeed; observed?: ObservedFeed }
export const emptyFeeds: StatusFeeds = {};

const shiftStep = (step: StatusStep, skew: number): StatusStep => ({
  ...step, startedAt: step.startedAt + skew, ...(step.endedAt !== undefined ? { endedAt: step.endedAt + skew } : {}),
});
function shiftRun(run: StatusRun, skew: number): StatusRun {
  return {
    ...run, startedAt: run.startedAt + skew, steps: run.steps.map(step => shiftStep(step, skew)),
    ...(run.endedAt !== undefined ? { endedAt: run.endedAt + skew } : {}),
    ...(run.attention ? { attention: { ...run.attention, since: run.attention.since + skew } } : {}),
    ...(run.helpers ? { helpers: run.helpers.map(helper => ({ ...helper, startedAt: helper.startedAt + skew,
      ...(helper.endedAt !== undefined ? { endedAt: helper.endedAt + skew } : {}) })) } : {}),
  };
}

export function receiveTalk(previous: StatusFeeds, message: TalkStatusMessage, receivedAt: number): StatusFeeds {
  const skew = receivedAt - message.now;
  const run = message.run ? shiftRun(message.run, skew) : undefined;
  const last = run?.endedAt !== undefined ? run : previous.talk?.last;
  return { ...previous, talk: { ...(run ? { run } : {}), ...(last ? { last } : {}) } };
}

export function receiveObserved(previous: StatusFeeds, message: ObservedStatusMessage, receivedAt: number): StatusFeeds {
  const skew = receivedAt - message.now;
  return { ...previous, observed: {
    runs: message.runs.map(run => shiftRun(run, skew)),
    ...(message.lastRun ? { lastRun: shiftRun(message.lastRun, skew) } : {}),
    history: message.history.map(turn => ({ ...turn, startedAt: turn.startedAt + skew, endedAt: turn.endedAt + skew })),
  } };
}

// The control link dropped: a request that was running may have settled unseen, so none is claimed.
// Ended requests are facts and stay.
export function dropLive(feeds: StatusFeeds): StatusFeeds {
  const { talk, observed } = feeds;
  return {
    ...(talk ? { talk: { ...(talk.run?.endedAt !== undefined ? { run: talk.run } : {}), ...(talk.last ? { last: talk.last } : {}) } } : {}),
    ...(observed ? { observed: { ...observed, runs: observed.runs.filter(run => run.endedAt !== undefined) } } : {}),
  };
}

const sameTurn = (a: StatusRun, b: StatusRun) => Math.abs(a.startedAt - b.startedAt) <= joinMs;

// Talk's own request replaces the observed lane for the same turn, because it carries the real
// labels. Several lanes starting together are ambiguous, so none is replaced.
function mergeTalk(runs: StatusRun[] | undefined, own: StatusRun): StatusRun[] {
  if (!runs) return [own];
  const matches = runs.filter(run => sameTurn(run, own));
  if (matches.length === 0) return [...runs, own];
  if (matches.length > 1) return runs;
  const [match] = matches;
  return runs.map(run => run === match ? { ...own, ...(own.attention || !match!.attention ? {} : { attention: match!.attention }) } : run);
}

export function applyFeeds(base: StatusView, feeds: StatusFeeds, finishedSince: number | undefined): StatusView {
  const { talk, observed } = feeds;
  if (!talk && !observed) return base;
  const now = base.now;
  const listed = (run: StatusRun) => run.endedAt === undefined || (now >= run.endedAt && now - run.endedAt < finishCueMs);
  let runs = observed?.runs.filter(listed);
  if (talk?.run && listed(talk.run)) runs = mergeTalk(runs, talk.run);
  runs ??= [];
  // The latest ended request, preferring Talk's own because its steps carry real labels.
  let lastRun = observed?.lastRun;
  if (talk?.last && (!lastRun || sameTurn(lastRun, talk.last) || (talk.last.endedAt ?? 0) >= (lastRun.endedAt ?? 0))) lastRun = talk.last;
  const ended = [...runs, ...(lastRun ? [lastRun] : [])].filter(run => run.endedAt !== undefined)
    .sort((a, b) => a.endedAt! - b.endedAt!).at(-1);
  const view: StatusView = { ...base, runs, ...(lastRun ? { lastRun } : {}), ...(observed ? { history: observed.history } : {}) };
  const active = runs.filter(run => run.endedAt === undefined);
  if (active.length) view.workingSince = Math.min(view.workingSince ?? Infinity, ...active.map(run => run.startedAt));
  if (ended?.endedAt !== undefined) {
    // From the bridge the finish is authoritative; from Talk alone it must be the finish presence reports.
    const matches = observed !== undefined || (finishedSince !== undefined && Math.abs(finishedSince - ended.endedAt) <= 2 * presenceLagMs);
    if (ended.outcome === 'finished' && matches) {
      view.cue = { endedAt: ended.endedAt, tookMs: ended.endedAt - ended.startedAt, ...(ended.title ? { title: ended.title } : {}) };
      // Presence may report the same request as working for a poll after it ended.
      if (view.activeSeenAt !== undefined && view.activeSeenAt <= ended.endedAt + presenceLagMs) view.activeSeenAt = Math.min(view.activeSeenAt, ended.endedAt);
    } else if (ended.outcome && ended.outcome !== 'finished' && now - ended.endedAt < noticeMs) {
      view.notice = { outcome: ended.outcome, at: ended.endedAt, ...(ended.title ? { title: ended.title } : {}) };
    }
  }
  return view;
}
