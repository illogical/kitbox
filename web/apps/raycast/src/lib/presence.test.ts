import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Presence } from '@kitbox/shared';
import { configure, openTalk, validateOrigin } from './config';
import { fixturePresence, readFixture } from './fixture';
import { formatPresence } from './format';
import { fetchPresence, freshnessMs, observePresence } from './presence';
import type { Observation, PresenceView } from './presence';

const origin = 'https://talk.example';
const live = { mode: 'live', origin } as const;
const now = 1_800_000_000_000;
const healthy: Presence = {
  ...fixturePresence,
  source: 'hermes',
  connection: 'all',
  tracking: 'current',
};
const sample = (
  presence: Presence = healthy,
  receivedAt = now,
): Observation => ({ ok: true, presence, receivedAt });
const view = (presence: Presence = healthy): PresenceView => ({
  loading: false,
  observation: sample(presence),
  lastObservedAt: now,
});
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
const signal = () => new AbortController().signal;
const readResponse = (value: Response) =>
  fetchPresence(
    live,
    signal(),
    async () => value,
    () => now,
  );

afterEach(() => vi.useRealTimers());

describe('HTTPS origin and fixture isolation', () => {
  it.each([
    'https://talk.example',
    'https://talk.example/',
    'https://talk.example:443',
  ])('accepts %s', (value) => {
    expect(validateOrigin(value)).toBe(origin);
  });

  it.each([
    '',
    'http://talk.example',
    'talk.example',
    'https://',
    'https://talk.example:1443',
    'https://user:pass@talk.example',
    'https://@talk.example',
    'https://talk.example/a',
    'https://talk.example/a/..',
    'https://talk.example/?',
    'https://talk.example/#',
    'https://talk.example?q=1',
    'https://talk.example#fragment',
    'https://talk.example\\foo',
    ' https://talk.example',
  ])('rejects %s', (value) => expect(() => validateOrigin(value)).toThrow());

  it('opens only the configured root and keeps demo local', async () => {
    const open = vi.fn<(url: string) => Promise<void>>(async () => {});
    await openTalk(configure({ talkOrigin: origin }, false), open);
    expect(open).toHaveBeenCalledWith(origin + '/');
    const demo = configure({ demo: true, talkOrigin: origin }, true);
    await openTalk(demo, open);
    expect(open).toHaveBeenLastCalledWith('http://127.0.0.1:5173/');
    expect(() =>
      configure({ demo: true, talkOrigin: origin }, false),
    ).toThrow();
    expect(await readFixture(() => now)).toEqual(sample(fixturePresence));
    expect(await readResponse(response(fixturePresence))).toEqual({
      ok: false,
      failure: 'invalid',
    });
  });
});

describe('presence formatting', () => {
  it.each([
    ['working', 'Working'],
    ['finished', 'Reply ready'],
    ['interrupted', 'Interrupted'],
    ['failed', 'Failed'],
    ['standing_by', 'Standing by'],
    ['quiet', 'Standing by'],
    ['notice', 'Activity ended'],
    ['initializing', 'Connecting'],
    ['unknown', 'Presence unavailable'],
  ] as const)('formats %s', (state, label) => {
    const result = formatPresence(
      view({ ...healthy, state, active: state === 'working' ? 2 : 0 }),
      now,
    );
    expect(result.activity).toBe(label);
  });

  it('preserves confirmed work under limited coverage', () => {
    const result = formatPresence(
      view({ ...healthy, connection: 'some', tracking: 'limited' }),
      now,
    );
    expect(result).toMatchObject({
      activity: 'Working',
      active: '2',
      observer: 'Partially connected',
      coverage: 'Limited coverage',
      feed: 'Available',
    });
    expect(result.subtitle).toContain('Limited coverage');
    expect(result.subtitle).toContain('Observed');
  });

  it('keeps feed and observer loss distinct from activity', () => {
    expect(
      formatPresence(view({ ...healthy, connection: 'none' }), now),
    ).toMatchObject({
      activity: 'Presence unavailable',
      feed: 'Available',
      observer: 'Disconnected',
      active: 'Unknown',
    });
    expect(
      formatPresence(view({ ...healthy, feed: 'unavailable' }), now),
    ).toMatchObject({
      activity: 'Presence unavailable',
      feed: 'Unavailable',
      active: 'Unknown',
    });
  });

  it('expires old and future-dated observations without asserting quiet', () => {
    for (const time of [now + freshnessMs, now - 1]) {
      expect(formatPresence(view(), time)).toMatchObject({
        activity: 'Presence unavailable',
        active: 'Unknown',
        observer: 'Unknown',
        detail: 'Observation expired',
      });
    }
    expect(formatPresence(view(), now + freshnessMs).lastObserved).not.toBe(
      'Unknown',
    );
  });

  it('labels fixtures and preserves the last observation through failure', () => {
    expect(formatPresence(view(fixturePresence), now).title).toBe(
      'Demo · Working',
    );
    const result = formatPresence(
      { ...view(), observation: { ok: false, failure: 'network' } },
      now,
    );
    expect(result).toMatchObject({
      activity: 'Presence unavailable',
      detail: 'Connection failed',
    });
    expect(result.lastObserved).not.toBe('Unknown');
    expect(formatPresence({ loading: true }, now, true).title).toBe(
      'Demo · Connecting',
    );
  });
});

describe('read-only transport', () => {
  it('requests the owner route with no credentials, redirects or cache', async () => {
    const request = vi.fn(async () => response(healthy));
    expect(await fetchPresence(live, signal(), request, () => now)).toEqual(
      sample(),
    );
    expect(request).toHaveBeenCalledWith(
      origin + '/api/presence',
      expect.objectContaining({
        method: 'GET',
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
        headers: { Accept: 'application/json' },
      }),
    );
  });

  it.each([401, 403])('handles access refusal %s', async (status) => {
    expect(
      await readResponse(response({ private: 'ignored' }, status)),
    ).toEqual({ ok: false, failure: 'access' });
  });

  it('rejects invalid, non-JSON, oversized and redirect responses', async () => {
    const responses = [
      response({ ...healthy, extra: 'invalid' }),
      response({ ...healthy, active: -1 }),
      response({ ...healthy, state: 'idle' }),
      new Response('invalid', {
        headers: { 'content-type': 'application/json' },
      }),
      new Response(JSON.stringify(healthy)),
      response(healthy, 201),
      new Response('x'.repeat(8193), {
        headers: { 'content-type': 'application/json' },
      }),
      new Response('{}', {
        headers: {
          'content-type': 'application/json',
          'content-length': '8193',
        },
      }),
      new Response(null, { status: 302 }),
    ];
    for (const invalid of responses) {
      expect(await readResponse(invalid)).toEqual({
        ok: false,
        failure: 'invalid',
      });
    }
  });

  it('handles a network failure without falling back to fixtures', async () => {
    expect(
      await fetchPresence(live, signal(), async () => {
        throw new Error('private error');
      }),
    ).toEqual({ ok: false, failure: 'network' });
  });

  it('aborts a timed out request', async () => {
    const request: typeof fetch = async (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(init.signal?.reason),
          { once: true },
        );
      });
    expect(await fetchPresence(live, signal(), request)).toEqual({
      ok: false,
      failure: 'timeout',
    });
  }, 4000);
});

describe('refresh and recovery', () => {
  it('recovers after network loss and stops after access denial', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const publish = vi.fn<(view: PresenceView) => void>();
    const read = vi
      .fn<(signal: AbortSignal) => Promise<Observation>>()
      .mockResolvedValueOnce(sample())
      .mockResolvedValueOnce({ ok: false, failure: 'network' })
      .mockResolvedValueOnce(sample(healthy, now + 6000))
      .mockResolvedValueOnce({ ok: false, failure: 'access' });
    const watcher = observePresence(read, publish, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(formatPresence(publish.mock.lastCall![0], Date.now()).activity).toBe(
      'Working',
    );
    await vi.advanceTimersByTimeAsync(3000);
    expect(formatPresence(publish.mock.lastCall![0], Date.now()).activity).toBe(
      'Presence unavailable',
    );
    await vi.advanceTimersByTimeAsync(3000);
    expect(formatPresence(publish.mock.lastCall![0], Date.now()).activity).toBe(
      'Working',
    );
    await vi.advanceTimersByTimeAsync(9000);
    expect(read).toHaveBeenCalledTimes(4);
    expect(formatPresence(publish.mock.lastCall![0], Date.now()).detail).toBe(
      'Check Talk access',
    );
    watcher.stop();
  });

  it('expires status during a pending refresh and ignores superseded results and unload', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const publish = vi.fn<(view: PresenceView) => void>();
    const pending: Array<{
      signal: AbortSignal;
      resolve: (value: Observation) => void;
    }> = [];
    const read = vi
      .fn<(signal: AbortSignal) => Promise<Observation>>()
      .mockResolvedValueOnce(sample())
      .mockImplementation(
        (signal) => new Promise((resolve) => pending.push({ signal, resolve })),
      );
    const watcher = observePresence(read, publish, true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(formatPresence(publish.mock.lastCall![0], Date.now()).detail).toBe(
      'Observation expired',
    );
    void watcher.refresh();
    expect(pending[0]?.signal.aborted).toBe(true);
    pending[0]?.resolve(sample(healthy, Date.now()));
    await vi.advanceTimersByTimeAsync(0);
    expect(formatPresence(publish.mock.lastCall![0], Date.now()).detail).toBe(
      'Observation expired',
    );
    watcher.stop();
    expect(pending[1]?.signal.aborted).toBe(true);
    const count = publish.mock.calls.length;
    pending[1]?.resolve(sample(healthy, Date.now()));
    await vi.advanceTimersByTimeAsync(9000);
    expect(publish).toHaveBeenCalledTimes(count);
  });

  it('loads a widget once and completes on failure', async () => {
    vi.useFakeTimers();
    const publish = vi.fn<(view: PresenceView) => void>();
    const read = vi.fn(async (): Promise<Observation> => ({
      ok: false,
      failure: 'timeout',
    }));
    const watcher = observePresence(read, publish, false);
    await vi.advanceTimersByTimeAsync(9000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(publish.mock.lastCall![0].loading).toBe(false);
    watcher.stop();
  });
});
