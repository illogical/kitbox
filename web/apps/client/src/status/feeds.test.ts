import { describe, expect, it } from 'vitest';
import type { HermesStatusMessage, Presence, StatusRun } from '@kitbox/shared';
import { dropLive, emptyFeeds, receiveHermes } from './feeds';
import { cueShown, headline, initialTracker, liveView, nowLine, trackPresence } from './model';

const at = Date.UTC(2026, 11, 21, 21, 12); // 4:12 PM Eastern
const presence = (state: Presence['state'], extra: Partial<Presence> = {}): Presence =>
  ({ state, connection: 'all', tracking: 'limited', active: state === 'working' ? 1 : 0, source: 'hermes', feed: 'available', ...extra });
const step = (n: number, extra: Partial<StatusRun['steps'][number]> = {}) =>
  ({ id: `s${n}`, category: 'file' as const, label: `Read file ${n}`, startedAt: at - 20_000 + n * 1000, status: 'running' as const, ...extra });
const run = (extra: Partial<StatusRun> = {}): StatusRun =>
  ({ id: 'h1', startedAt: at - 30_000, source: 'discord', title: 'Dashboard demo', steps: [step(1)], ...extra });
const hermes = (runs: StatusRun[], extra: Partial<HermesStatusMessage> = {}, now = at): HermesStatusMessage =>
  ({ type: 'hermes-status', now, runs, history: [], ...extra });
// A tracker that saw the state begin at `since` and still sees it now.
const watching = (state: Presence['state'] = 'working', since = at - 29_000) =>
  trackPresence(trackPresence(trackPresence(initialTracker(presence('quiet')), presence('quiet'), at - 60_000), presence(state), since), presence(state), at - 500);

describe('the Hermes session feed on the Status page', () => {
  it('aligns the server’s times to this device’s clock', () => {
    // The device is 90 s fast: it receives a message the server stamped at `at` when its own clock reads at + 90 s.
    const feeds = receiveHermes(emptyFeeds, hermes([run()]), at + 90_000);
    expect(feeds.hermes?.runs[0]?.startedAt).toBe(at - 30_000 + 90_000);
    expect(feeds.hermes?.runs[0]?.steps[0]?.startedAt).toBe(at - 19_000 + 90_000);
  });

  it('shows a Discord turn’s running step, title and start', () => {
    const view = liveView(watching(), at, receiveHermes(emptyFeeds, hermes([run()]), at));
    expect(view.runs).toHaveLength(1);
    expect(headline(view)).toBe('working');
    expect(nowLine(view)).toEqual({ text: 'Read file 1', tone: 'live' });
    expect(view.workingSince).toBe(at - 30_000);
    expect(view.runs?.[0]?.title).toBe('Dashboard demo');
  });

  it('cues a finish for at most 20 s from when Hermes recorded it, with how long it took', () => {
    const done = run({ endedAt: at - 1000, outcome: 'finished', steps: [step(1, { status: 'done', endedAt: at - 2000 })] });
    const feeds = receiveHermes(emptyFeeds, hermes([done], { lastRun: done }), at);
    const tracker = trackPresence(watching(), presence('finished'), at - 500);
    const view = liveView(tracker, at, feeds);
    expect(view.cue).toMatchObject({ endedAt: at - 1000, tookMs: 29_000, title: 'Dashboard demo' });
    expect(cueShown(view)).toBe(true);
    const later = liveView(trackPresence(tracker, presence('finished'), at + 18_900), at + 19_100, feeds);
    expect(cueShown(later)).toBe(false);
    expect(later.runs).toEqual([]);
    expect(later.lastRun?.id).toBe('h1');
  });

  it('never cues a success behind newer work, and keeps a failure as a notice', () => {
    const done = run({ id: 'old', endedAt: at - 1000, outcome: 'finished' });
    const busy = liveView(watching(), at, receiveHermes(emptyFeeds, hermes([done, run({ id: 'new', startedAt: at - 500 })], { lastRun: done }), at));
    expect(busy.cue).toBeUndefined();
    expect(headline(busy)).toBe('working');
    const failed = run({ endedAt: at - 1000, outcome: 'failed' });
    const notice = liveView(watching('quiet', at - 900), at, receiveHermes(emptyFeeds, hermes([failed], { lastRun: failed }), at));
    expect(notice.notice).toMatchObject({ outcome: 'failed', title: 'Dashboard demo' });
  });

  it('leaves unknown presence unknown, whatever the feed says', () => {
    const view = liveView(initialTracker(presence('unknown', { feed: 'unavailable', connection: 'none' })), at, receiveHermes(emptyFeeds, hermes([run()]), at));
    expect(headline(view)).toBe('unknown');
  });

  it('carries today’s history, and forgets running turns when the link drops', () => {
    const turn = { startedAt: at - 9e5, endedAt: at - 8e5, outcome: 'finished' as const, steps: 2, categories: { file: 2 }, source: 'discord' as const };
    const feeds = receiveHermes(emptyFeeds, hermes([run(), run({ id: 'done', endedAt: at - 1000, outcome: 'finished' })], { history: [turn] }), at);
    expect(liveView(watching(), at, feeds).history).toHaveLength(1);
    expect(dropLive(feeds).hermes?.runs.map(item => item.id)).toEqual(['done']);
  });
});
