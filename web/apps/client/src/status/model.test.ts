import { describe, expect, it } from 'vitest';
import type { Presence, StatusView } from '@kitbox/shared';
import { unavailablePresence } from '@kitbox/shared';
import { categoryTotals, cueShown, headline, headlineText, initialTracker, liveView, nowLine, tally, todayTurns, trackPresence } from './model';

const at = Date.UTC(2026, 11, 21, 21, 12); // 4:12 PM Eastern
const presence = (state: Presence['state'], extra: Partial<Presence> = {}): Presence =>
  ({ state, connection: 'all', tracking: 'limited', active: state === 'working' ? 1 : 0, source: 'hermes', feed: 'available', ...extra });
const view = (extra: Partial<StatusView> = {}): StatusView => ({ now: at, presence: presence('quiet'), observedAt: at - 500, ...extra });
const run = (extra: Partial<NonNullable<StatusView['runs']>[number]> = {}) => ({ id: 'r', startedAt: at - 60_000, steps: [], ...extra });

describe('headline precedence', () => {
  it('ranks attention over work over a finish, and finished over standing by', () => {
    expect(headline(view({ presence: presence('working'), runs: [run({ attention: { kind: 'approval', since: at - 5000 } })] }))).toBe('attention');
    expect(headline(view({ presence: presence('working'), runs: [run()] }))).toBe('working');
    expect(headline(view({ presence: presence('finished'), cue: { endedAt: at - 3000 } }))).toBe('finished');
    expect(headline(view({ presence: presence('quiet') }))).toBe('standing_by');
    expect(headline(view({ presence: presence('notice') }))).toBe('notice');
    expect(headline(view({ presence: presence('initializing') }))).toBe('connecting');
  });

  it('never treats an ended run waiting on attention as attention', () => {
    expect(headline(view({ presence: presence('quiet'), runs: [run({ endedAt: at - 1000, outcome: 'finished', attention: { kind: 'clarify', since: at - 9000 } })] }))).toBe('standing_by');
  });

  it('uses the shared presence words', () => {
    expect(headlineText(view({ presence: presence('working') }))).toBe('Working');
    expect(headlineText(view({ presence: presence('unknown', { feed: 'unavailable', connection: 'none' }) }))).toBe('Presence unavailable');
    expect(headlineText(view({ presence: presence('failed') }))).toBe('Failed');
    expect(headlineText(view({ presence: presence('notice'), notice: { outcome: 'interrupted', at } }))).toBe('Interrupted');
    expect(headlineText(view({ presence: presence('working'), runs: [run({ attention: { kind: 'approval', since: at } })] }))).toBe('Needs you');
  });
});

describe('the finish cue', () => {
  it('lasts under 20 s from the actual completion', () => {
    const finished = (age: number) => view({ presence: presence('finished'), cue: { endedAt: at - age, tookMs: 23_000 } });
    expect(headline(finished(19_999))).toBe('finished');
    expect(nowLine(finished(5000)).text).toMatch(/^Finished at .* · took 23 seconds$/);
    expect(headline(finished(20_000))).toBe('standing_by');
    expect(cueShown(finished(60_000))).toBe(false);
  });

  it('is replaced at once by fresh work and never returns behind it', () => {
    expect(headline(view({ presence: presence('working'), cue: { endedAt: at - 2000 } }))).toBe('working');
    // An old cue after newer work is not queued back.
    expect(headline(view({ presence: presence('finished'), cue: { endedAt: at - 8000 }, activeSeenAt: at - 4000 }))).toBe('standing_by');
  });

  it('expires on presence alone too, from when the page first saw the finish', () => {
    let tracker = initialTracker(unavailablePresence);
    tracker = trackPresence(tracker, presence('working'), at - 30_000);
    tracker = trackPresence(tracker, presence('finished'), at - 25_000);
    for (let t = at - 24_000; t <= at; t += 1000) tracker = trackPresence(tracker, presence('finished'), t);
    expect(headline(liveView(tracker, at - 10_000))).toBe('finished');
    expect(headline(liveView(tracker, at))).toBe('standing_by');
    tracker = trackPresence(tracker, presence('working'), at + 1000);
    expect(headline(liveView(tracker, at + 1000))).toBe('working');
  });
});

describe('unknown is never idle', () => {
  it('reports unobserved, disconnected or pending presence as unknown', () => {
    expect(headline(view({ presence: unavailablePresence }))).toBe('unknown');
    expect(headline(view({ presence: presence('quiet', { connection: 'none' }) }))).toBe('unknown');
    expect(headline(view({ presence: presence('quiet', { source: 'pending' }) }))).toBe('unknown');
    expect(headline(view({ presence: presence('working', { feed: 'unavailable' }) }))).toBe('unknown');
    expect(nowLine(view({ presence: unavailablePresence, observedAt: undefined })).text).toBe('Waiting for the presence feed');
  });

  it('marks a snapshot stale after the freshness window', () => {
    expect(headline(view({ presence: presence('quiet'), observedAt: at - 5000 }))).toBe('standing_by');
    expect(headline(view({ presence: presence('quiet'), observedAt: at - 5001 }))).toBe('unknown');
    expect(headline(view({ presence: presence('working'), observedAt: undefined }))).toBe('unknown');
    expect(nowLine(view({ presence: presence('quiet'), observedAt: at - 60_000 })).text).toMatch(/^Last observed .* · reconnecting$/);
  });

  it('keeps an observed span open through a lost feed only up to the last observation', () => {
    let tracker = initialTracker(unavailablePresence);
    tracker = trackPresence(tracker, presence('working'), at - 10_000);
    tracker = trackPresence(tracker, presence('working', { active: 3 }), at - 9000);
    tracker = trackPresence(tracker, unavailablePresence, at - 8000);
    expect(tracker.seen).toEqual([{ from: at - 10_000, to: at - 9000, active: 3 }]);
    expect(tracker.workingSince).toBe(at - 10_000);
    expect(liveView(tracker, at - 8000).workingSince).toBeUndefined();
    tracker = trackPresence(tracker, presence('quiet'), at - 7000);
    expect(tracker.workingSince).toBeUndefined();
    expect(tracker.observedAt).toBe(at - 7000);
  });

  it('bounds the observed spans', () => {
    let tracker = initialTracker(unavailablePresence);
    for (let i = 0; i < 80; i++) {
      tracker = trackPresence(tracker, presence('working'), at + i * 2000);
      tracker = trackPresence(tracker, presence('quiet'), at + i * 2000 + 1000);
    }
    expect(tracker.seen).toHaveLength(50);
    expect(tracker.seen.at(-1)).toEqual({ from: at + 79 * 2000, to: at + 79 * 2000 + 1000, active: 1 });
  });
});

describe('today', () => {
  const turn = (endedAt: number, outcome: 'finished' | 'failed' = 'finished') =>
    ({ startedAt: endedAt - 60_000, endedAt, outcome, steps: 2, categories: { file: 1, run: 1 } });

  it('rolls over at Eastern midnight, not the viewer’s', () => {
    const midnight = Date.UTC(2026, 11, 22, 5); // 12:00 AM Eastern on the 22nd
    const history = [turn(midnight - 120_000), turn(midnight - 1000, 'failed'), turn(midnight + 60_000)];
    const before = view({ now: midnight - 500, history });
    expect(todayTurns(before)).toHaveLength(2);
    expect(tally(before)).toMatchObject({ turns: 2, finished: 1, problems: 1, steps: 4 });
    const after = view({ now: midnight + 120_000, history, observedAt: midnight + 119_500 });
    expect(todayTurns(after)).toHaveLength(1);
    expect(categoryTotals(after)).toEqual([['file', 1], ['search', 0], ['web', 0], ['run', 1], ['edit', 0], ['generic', 0]]);
    expect(nowLine(view({ now: midnight + 120_000, observedAt: midnight + 119_500, history: [turn(midnight - 1000)] })).text).toBe('Nothing yet today');
  });

  it('counts live steps with today, or alone', () => {
    const live = view({ presence: presence('working'), history: [turn(at - 120_000)],
      runs: [run({ steps: [{ id: 's', category: 'web', label: 'Using the web', startedAt: at - 1000, status: 'running' }] })] });
    expect(categoryTotals(live).find(([c]) => c === 'web')![1]).toBe(1);
    expect(categoryTotals(live, true).find(([c]) => c === 'file')![1]).toBe(0);
    expect(nowLine(live).text).toBe('Using the web');
  });
});

describe('tier 0 lines', () => {
  it('describe presence alone without naming what is missing', () => {
    const lines = [
      nowLine(view({ presence: presence('working', { active: 2 }) })).text,
      nowLine(view({ presence: presence('quiet') })).text,
      nowLine(view({ presence: presence('notice') })).text,
      nowLine(view({ presence: presence('finished'), cue: { endedAt: at - 1000 } })).text,
    ];
    expect(lines).toEqual(['2 turns active', 'No work seen on this page yet', 'The last turn did not finish', 'A turn just finished']);
    for (const line of lines) expect(line).not.toMatch(/coverage|limited|needs|bridge|rpc/i);
  });
});
