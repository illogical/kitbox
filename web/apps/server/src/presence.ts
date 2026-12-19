import { isIPv4 } from 'node:net';
import { bridgePresenceSchema, unavailablePresence } from '@kitbox/shared';
import type { Presence } from '@kitbox/shared';

export const unavailableBridge: Presence = { ...unavailablePresence, source: 'hermes' };

// The existing bridge only serves loopback or its configured 192.168.7.x LAN address.
export function bridgeUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !isIPv4(url.hostname) ||
      (url.hostname !== '127.0.0.1' && !url.hostname.startsWith('192.168.7.')) ||
      url.port !== '18404' || url.pathname !== '/presence' ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('Expected the configured KitBox bridge HTTP /presence URL on port 18404.');
  }
  return url;
}

export function projectPresence(value: unknown): Presence {
  const parsed = bridgePresenceSchema.safeParse(value);
  if (!parsed.success) return unavailableBridge;
  const { state, observerConnection: connection, tracking, observedActive, activityStatus, overflow } = parsed.data;
  const base: Presence = { ...unavailableBridge, connection, feed: 'available' };
  if (connection === 'none') return base;
  if (tracking === 'initializing') return { ...base, state: 'initializing' };
  if (observedActive === undefined || (state === 'working' && observedActive === 0) ||
      (state !== 'working' && observedActive > 0)) return unavailableBridge;
  return {
    ...base,
    tracking: connection === 'some' || overflow ? 'limited' : tracking,
    active: observedActive,
    state: state === 'working' ? 'working' : state === 'finished' ? 'finished' : activityStatus ? 'notice' : 'quiet',
  };
}

const maxBytes = 16 * 1024;

export async function readPresence(url: URL, signal: AbortSignal, request = fetch): Promise<Presence> {
  try {
    const response = await request(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
      redirect: 'error', cache: 'no-store',
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      return unavailableBridge;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let json = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) return unavailableBridge;
        json += decoder.decode(value, { stream: true });
      }
      return projectPresence(JSON.parse(json + decoder.decode()));
    } finally {
      await reader.cancel();
    }
  } catch {
    return unavailableBridge;
  }
}

// Serial polling avoids overlapping reads, regardless of the number of clients.
export function pollPresence(read: (signal: AbortSignal) => Promise<Presence>, publish: (presence: Presence) => void) {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  async function poll() {
    const started = performance.now();
    const snapshot = await read(abort.signal).catch(() => unavailableBridge);
    if (abort.signal.aborted) return;
    publish(snapshot);
    timer = setTimeout(poll, Math.max(0, 1000 - (performance.now() - started)));
  }
  void poll();
  return () => {
    abort.abort();
    clearTimeout(timer);
  };
}
