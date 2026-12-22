// What the owner's socket relays to the Status page beyond presence: the Hermes session feed, which
// says what every chat is doing (step labels, titles, sources, helpers, today's turns). Pure functions
// only. Everything arrives with the server's clock in `now`, so a device whose clock is off still
// lines up. Nothing here carries conversation text or tool results.
import type { HermesStatusMessage, StatusHistoryTurn, StatusRun, StatusStep, StatusView } from '@kitbox/shared';

// A finish cue lasts at most this long from the actual completion.
export const finishCueMs = 20_000;
// A failed or interrupted turn stays a notice for this long.
const noticeMs = 300_000;
// Presence trails the database by a poll or two; work seen inside this window is the same turn
// still being reported, not fresh work.
export const presenceLagMs = 3000;

export interface HermesFeed { runs: StatusRun[]; lastRun?: StatusRun; history: StatusHistoryTurn[] }
export interface StatusFeeds { hermes?: HermesFeed }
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

export function receiveHermes(previous: StatusFeeds, message: HermesStatusMessage, receivedAt: number): StatusFeeds {
  const skew = receivedAt - message.now;
  return { ...previous, hermes: {
    runs: message.runs.map(run => shiftRun(run, skew)),
    ...(message.lastRun ? { lastRun: shiftRun(message.lastRun, skew) } : {}),
    history: message.history.map(turn => ({ ...turn, startedAt: turn.startedAt + skew, endedAt: turn.endedAt + skew })),
  } };
}

// The control link dropped: a turn that was running may have settled unseen, so none is claimed.
// Ended turns are facts and stay.
export function dropLive(feeds: StatusFeeds): StatusFeeds {
  const { hermes } = feeds;
  return hermes ? { hermes: { ...hermes, runs: hermes.runs.filter(run => run.endedAt !== undefined) } } : {};
}

export function applyFeeds(base: StatusView, feeds: StatusFeeds): StatusView {
  const { hermes } = feeds;
  if (!hermes) return base;
  const now = base.now;
  const listed = (run: StatusRun) => run.endedAt === undefined || (now >= run.endedAt && now - run.endedAt < finishCueMs);
  const runs = hermes.runs.filter(listed);
  const lastRun = hermes.lastRun;
  const ended = [...runs, ...(lastRun ? [lastRun] : [])].filter(run => run.endedAt !== undefined)
    .sort((a, b) => a.endedAt! - b.endedAt!).at(-1);
  const view: StatusView = { ...base, runs, ...(lastRun ? { lastRun } : {}), history: hermes.history };
  const active = runs.filter(run => run.endedAt === undefined);
  if (active.length) view.workingSince = Math.min(view.workingSince ?? Infinity, ...active.map(run => run.startedAt));
  if (ended?.endedAt !== undefined) {
    // A success never waits behind newer work; a failure or interruption stays as a notice.
    if (ended.outcome === 'finished' && !active.length) {
      view.cue = { endedAt: ended.endedAt, tookMs: ended.endedAt - ended.startedAt, ...(ended.title ? { title: ended.title } : {}) };
      // Presence may report the same turn as working for a poll after it ended.
      if (view.activeSeenAt !== undefined && view.activeSeenAt <= ended.endedAt + presenceLagMs) view.activeSeenAt = Math.min(view.activeSeenAt, ended.endedAt);
    } else if (ended.outcome && ended.outcome !== 'finished' && now - ended.endedAt < noticeMs) {
      view.notice = { outcome: ended.outcome, at: ended.endedAt, ...(ended.title ? { title: ended.title } : {}) };
    }
  }
  return view;
}
