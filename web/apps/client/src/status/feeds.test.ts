import { describe, expect, it } from 'vitest';
import type { ObservedStatusMessage, Presence, StatusRun, TalkStatusMessage } from '@kitbox/shared';
import { applyFeeds, dropLive, emptyFeeds, receiveObserved, receiveTalk } from './feeds';
import { cueShown, headline, initialTracker, liveView, nowLine, trackPresence } from './model';

const at = Date.UTC(2026, 11, 21, 21, 12); // 4:12 PM Eastern
const presence = (state: Presence['state'], extra: Partial<Presence> = {}): Presence =>
  ({ state, connection: 'all', tracking: 'limited', active: state === 'working' ? 1 : 0, source: 'hermes', feed: 'available', ...extra });
const step = (n: number, extra: Partial<StatusRun['steps'][number]> = {}) =>
  ({ id: `s${n}`, category: 'file' as const, kind: 'tool' as const, label: `Step ${n}`, startedAt: at - 20_000 + n * 1000, status: 'running' as const, ...extra });
const run = (extra: Partial<StatusRun> = {}): StatusRun => ({ id: 't1', startedAt: at - 30_000, source: 'talk', steps: [step(1)], ...extra });
const talk = (r?: StatusRun, now = at): TalkStatusMessage => ({ type: 'talk-status', now, ...(r ? { run: r } : {}) });

// A tracker that has watched a working turn and then its finish, like the page does.
function tracked(finishAt?: number) {
  let tracker = trackPresence(initialTracker(presence('quiet')), presence('quiet'), at - 60_000);
  tracker = trackPresence(tracker, presence('working'), at - 29_000);
  if (finishAt !== undefined) tracker = trackPresence(tracker, presence('finished'), finishAt);
  return tracker;
}

describe('Talk’s own calls on the Status page', () => {
  it('aligns the server’s times to this device’s clock', () => {
    // The device is 90 s fast: it receives a message the server stamped at `at` when its own clock reads at + 90 s.
    const feeds = receiveTalk(emptyFeeds, talk(run()), at + 90_000);
    expect(feeds.talk?.run?.startedAt).toBe(at - 30_000 + 90_000);
    expect(feeds.talk?.run?.steps[0]?.startedAt).toBe(at - 19_000 + 90_000);
  });

  it('lists the running request with its steps, and works a poll before presence says so', () => {
    const feeds = receiveTalk(emptyFeeds, talk(run()), at);
    const view = liveView(trackPresence(initialTracker(presence('quiet')), presence('quiet'), at - 2000), at, feeds);
    expect(view.runs).toHaveLength(1);
    expect(headline(view)).toBe('working');
    expect(nowLine(view)).toEqual({ text: 'Step 1', tone: 'live' });
    expect(view.workingSince).toBe(at - 30_000);
  });

  it('keeps a settled request as dim history after its 20 s listing, and lists it until then', () => {
    const done = run({ endedAt: at - 1000, outcome: 'finished', steps: [step(1, { status: 'done', endedAt: at - 2000 })] });
    const feeds = receiveTalk(emptyFeeds, talk(done), at);
    expect(liveView(tracked(), at, feeds).runs).toHaveLength(1);
    const later = liveView(tracked(), at + 25_000, feeds);
    expect(later.runs).toEqual([]);
    expect(later.lastRun?.id).toBe('t1');
  });

  it('gives the finish cue the actual completion and duration, for at most 20 s', () => {
    const done = run({ endedAt: at - 1000, outcome: 'finished' });
    const feeds = receiveTalk(emptyFeeds, talk(done), at);
    const tracker = tracked(at - 600);
    const view = liveView(tracker, at, feeds);
    expect(view.cue).toEqual({ endedAt: at - 1000, tookMs: 29_000 });
    expect(headline(view)).toBe('finished');
    expect(nowLine(view).text).toMatch(/^Finished at .* · took 29 seconds$/);
    // Presence keeps reporting the finish, so the only thing ending the cue is its 20 s.
    const watching = trackPresence(trackPresence(tracker, presence('finished'), at + 18_800), presence('finished'), at + 19_000);
    expect(cueShown(liveView(watching, at + 18_900, feeds))).toBe(true);
    expect(headline(liveView(watching, at + 18_900, feeds))).toBe('finished');
    expect(headline(liveView(watching, at + 19_100, feeds))).toBe('standing_by');
  });

  it('is replaced for good by fresh observed work, but not by the same request still reported for a poll', () => {
    const done = run({ endedAt: at - 1000, outcome: 'finished' });
    const feeds = receiveTalk(emptyFeeds, talk(done), at);
    let tracker = tracked(at - 600);
    // Presence still said working 1.5 s after the actual end: same request, the cue stands.
    const lagging = trackPresence(tracked(), presence('working'), at + 500);
    expect(headline(liveView(trackPresence(lagging, presence('finished'), at + 900), at + 1000, feeds))).toBe('finished');
    // Work seen well after the finish replaces it, and it never returns behind the work.
    tracker = trackPresence(tracker, presence('working'), at + 5000);
    expect(headline(liveView(tracker, at + 5000, feeds))).toBe('working');
    // When that work ends without a finish, the old Talk cue does not come back behind it.
    tracker = trackPresence(tracker, presence('quiet'), at + 8000);
    expect(headline(liveView(tracker, at + 9000, feeds))).toBe('standing_by');
  });

  it('does not claim another chat’s finish as Talk’s', () => {
    const done = run({ endedAt: at - 40_000, outcome: 'finished' });
    const view = liveView(tracked(at - 500), at, receiveTalk(emptyFeeds, talk(done), at));
    expect(view.cue).toEqual({ endedAt: at - 500 });
  });

  it('turns a failed or interrupted request into a notice and an approval into Needs you', () => {
    const failed = run({ endedAt: at - 1000, outcome: 'failed' });
    const view = liveView(tracked(), at, receiveTalk(emptyFeeds, talk(failed), at));
    expect(view.notice).toEqual({ outcome: 'failed', at: at - 1000 });
    expect(liveView(tracked(), at + 301_000, receiveTalk(emptyFeeds, talk(failed), at)).notice).toBeUndefined();
    const waiting = run({ attention: { kind: 'approval', since: at - 5000 } });
    expect(headline(liveView(trackPresence(tracked(), presence('working'), at - 100), at, receiveTalk(emptyFeeds, talk(waiting), at)))).toBe('attention');
  });

  it('forgets a running request when the control link drops, but keeps settled ones', () => {
    const live = receiveTalk(emptyFeeds, talk(run()), at);
    expect(dropLive(live).talk?.run).toBeUndefined();
    const done = receiveTalk(emptyFeeds, talk(run({ endedAt: at - 1000, outcome: 'finished' })), at);
    expect(dropLive(done).talk?.run?.outcome).toBe('finished');
    // A message with no request ends the live one but remembers the last settled.
    const after = receiveTalk(done, talk(), at + 1000);
    expect(after.talk?.run).toBeUndefined();
    expect(after.talk?.last?.outcome).toBe('finished');
  });

  it('leaves unknown presence unknown, whatever Talk says', () => {
    const view = liveView(initialTracker(presence('unknown', { feed: 'unavailable', connection: 'none' })), at, receiveTalk(emptyFeeds, talk(run()), at));
    expect(headline(view)).toBe('unknown');
  });

  it('counts helper agents apart from tool calls', () => {
    const feeds = receiveTalk(emptyFeeds, talk(run({ steps: [step(1), step(2, { kind: 'agent', category: 'generic', label: 'Helper agent' })] })), at);
    const view = liveView(trackPresence(initialTracker(presence('quiet')), presence('working'), at - 1000), at, feeds);
    expect(view.runs?.[0]?.steps.map(item => item.kind)).toEqual(['tool', 'agent']);
  });
});

describe('S2: the bridge’s detail beside Talk’s own', () => {
  const observed = (runs: StatusRun[], extra: Partial<ObservedStatusMessage> = {}): ObservedStatusMessage =>
    ({ type: 'observed-status', now: at, runs, history: [], ...extra });
  const lane = (extra: Partial<StatusRun> = {}): StatusRun => ({ id: 'lab12', startedAt: at - 29_000, steps: [{ id: 'lab12-0', category: 'file', label: 'Reading a file', startedAt: at - 5000, status: 'running' }], ...extra });

  it('lists every observed lane, with history, and detail follows the day log', () => {
    const feeds = receiveObserved(emptyFeeds, observed([lane(), lane({ id: 'other' })], { history: [{ startedAt: at - 9e5, endedAt: at - 8e5, outcome: 'finished', steps: 2, categories: { file: 2 } }] }), at);
    const view = liveView(trackPresence(initialTracker(presence('quiet')), presence('working', { active: 2 }), at - 500), at, feeds);
    expect(view.runs).toHaveLength(2);
    expect(view.history).toHaveLength(1);
    expect(nowLine(view).text).toBe('Reading a file');
  });

  it('shows Talk’s own request instead of the lane it matches, so its steps carry real labels', () => {
    const feeds = receiveTalk(receiveObserved(emptyFeeds, observed([lane(), lane({ id: 'other', startedAt: at - 400_000 })]), at), talk(run()), at);
    const view = applyFeeds({ now: at, presence: presence('working', { active: 2 }), observedAt: at }, feeds, undefined);
    expect(view.runs?.map(item => item.id)).toEqual(['t1', 'other']);
    expect(view.runs?.[0]?.steps[0]?.label).toBe('Step 1');
  });

  it('keeps both when several lanes started together, rather than guess', () => {
    const feeds = receiveTalk(receiveObserved(emptyFeeds, observed([lane(), lane({ id: 'twin', startedAt: at - 28_000 })]), at), talk(run()), at);
    const view = applyFeeds({ now: at, presence: presence('working', { active: 2 }), observedAt: at }, feeds, undefined);
    expect(view.runs?.map(item => item.id)).toEqual(['lab12', 'twin']);
  });

  it('forgets running lanes when the link drops', () => {
    const feeds = dropLive(receiveObserved(emptyFeeds, observed([lane(), lane({ id: 'done', endedAt: at - 1000, outcome: 'finished' })]), at));
    expect(feeds.observed?.runs.map(item => item.id)).toEqual(['done']);
  });
});
