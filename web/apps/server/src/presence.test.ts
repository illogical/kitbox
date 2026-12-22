import { describe, expect, it, vi } from 'vitest';
import { bridgeUrl, pollPresence, projectPresence, readPresence, unavailableBridge } from './presence.js';

const quiet = {
  agent: 'Kit', state: 'unknown', observerConnection: 'all', tracking: 'limited', observedActive: 0,
};
const url = bridgeUrl('http://127.0.0.1:18404/presence');

describe('live presence projection', () => {
  it('distinguishes quiet, working, finished, notices, initializing and lost connection', () => {
    expect(projectPresence(quiet)).toMatchObject({ state: 'quiet', tracking: 'limited', source: 'hermes' });
    expect(projectPresence({ ...quiet, state: 'working', observedActive: 2, tracking: 'current', observerConnection: 'some' }))
      .toMatchObject({ state: 'working', active: 2, tracking: 'limited', connection: 'some' });
    expect(projectPresence({ ...quiet, state: 'finished', tracking: 'current', overflow: true }))
      .toMatchObject({ state: 'finished', tracking: 'limited' });
    expect(projectPresence({ ...quiet, activityStatus: 'notice' })).toMatchObject({ state: 'notice' });
    expect(projectPresence({ ...quiet, tracking: 'initializing', observedActive: undefined }))
      .toMatchObject({ state: 'initializing', tracking: 'unavailable' });
    expect(projectPresence({ ...quiet, observerConnection: 'none', state: 'working', observedActive: 1 }))
      .toMatchObject({ state: 'unknown', active: 0, feed: 'available' });
  });
  it('rejects wrong, simulated, malformed and inconsistent sources and strips other fields', () => {
    for (const input of [
      {}, { ...quiet, agent: 'Developer' }, { ...quiet, simulated: true },
      { ...quiet, observedActive: undefined }, { ...quiet, observedActive: -1 },
      { ...quiet, state: 'working' }, { ...quiet, observedActive: 1 },
    ]) expect(projectPresence(input)).toEqual(unavailableBridge);
    expect(projectPresence({ ...quiet, panel: { private: 'secret' }, current: 'caption', seconds: 99 }))
      .toEqual(projectPresence(quiet));
    expect(() => bridgeUrl('http://127.0.0.1:9120/presence')).toThrow();
    expect(() => bridgeUrl('http://example.com:18404/presence')).toThrow();
    expect(() => bridgeUrl('http://10.42.0.4:18404/presence', '')).toThrow();
    expect(() => bridgeUrl('http://10.42.1.4:18404/presence', '10.42.0.0/24')).toThrow();
    expect(() => bridgeUrl('http://10.42.0.4:18404/presence', '10.42.0.4/24')).toThrow();
    expect(bridgeUrl('http://10.42.0.4:18404/presence', '10.42.0.0/24').hostname).toBe('10.42.0.4');
  });
  it('bounds reads and fails closed on HTTP or JSON errors', async () => {
    const signal = new AbortController().signal;
    const request = vi.fn<typeof fetch>();
    request.mockResolvedValueOnce(new Response(JSON.stringify(quiet)));
    expect(await readPresence(url, signal, request)).toEqual(projectPresence(quiet));
    expect(request.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error', cache: 'no-store' });
    for (const response of [new Response('oops'), new Response('x'.repeat(17000)), new Response('', { status: 503 })]) {
      request.mockResolvedValueOnce(response);
      expect(await readPresence(url, signal, request)).toEqual(unavailableBridge);
    }
    request.mockRejectedValueOnce(new Error('timeout'));
    expect(await readPresence(url, signal, request)).toEqual(unavailableBridge);
  });
  it('uses one serial poll and recovers after failure, stopping without late publication', async () => {
    vi.useFakeTimers();
    const first = Promise.withResolvers<ReturnType<typeof projectPresence>>();
    const late = Promise.withResolvers<ReturnType<typeof projectPresence>>();
    const read = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(projectPresence(quiet))
      .mockReturnValueOnce(late.promise);
    const publish = vi.fn();
    const stop = pollPresence(read, publish);
    try {
      await vi.advanceTimersByTimeAsync(3000);
      expect(read).toHaveBeenCalledTimes(1);
      first.resolve(projectPresence({ ...quiet, state: 'working', observedActive: 1 }));
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(2001);
      expect(publish.mock.calls.map(([snapshot]) => snapshot.state)).toEqual(['working', 'unknown', 'quiet']);
      await vi.advanceTimersByTimeAsync(1000);
      stop();
      late.resolve(projectPresence(quiet));
      await vi.advanceTimersByTimeAsync(2000);
      expect(publish).toHaveBeenCalledTimes(3);
    } finally {
      stop();
      vi.useRealTimers();
    }
  });
});
