import { isIPv4 } from 'node:net';
import { bridgePresenceSchema, unavailablePresence } from '@kitbox/shared';
import type { Presence } from '@kitbox/shared';

export const unavailableBridge: Presence = { ...unavailablePresence, source: 'hermes' };

// A LAN bridge must be within the explicitly configured private /24.
function inConfiguredLan(address: string, subnet: string | undefined): boolean {
  if (!isIPv4(address) || !subnet?.endsWith('/24')) return false;
  const base = subnet.slice(0, -3);
  if (!isIPv4(base)) return false;
  const octets = base.split('.').map(Number);
  const [first, second, , last] = octets;
  if (last !== 0 || !(first === 10 || (first === 172 && second! >= 16 && second! <= 31) ||
      (first === 192 && second === 168))) return false;
  return address.split('.').slice(0, 3).join('.') === octets.slice(0, 3).join('.');
}

export function bridgeUrl(value: string, subnet = process.env.KITBOX_LAN_SUBNET): URL {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !isIPv4(url.hostname) ||
      (url.hostname !== '127.0.0.1' && !inConfiguredLan(url.hostname, subnet)) ||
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
