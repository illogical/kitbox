import { presenceSchema } from '@kitbox/shared';
import type { Presence } from '@kitbox/shared';
import type { Configuration } from './config';

export const freshnessMs = 5000;
export const pollMs = 3000;
const maxBytes = 8 * 1024;
export type Failure =
  'access' | 'network' | 'timeout' | 'invalid' | 'configuration';
export type Observation =
  | { ok: true; presence: Presence; receivedAt: number }
  | { ok: false; failure: Failure };

export async function fetchPresence(
  config: Configuration & { mode: 'live' },
  signal: AbortSignal,
  request: typeof fetch = fetch,
  now = Date.now,
): Promise<Observation> {
  const timeout = AbortSignal.timeout(2000);
  const combined = AbortSignal.any([signal, timeout]);
  try {
    const response = await request(config.origin + '/api/presence', {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
      signal: combined,
    });
    if (response.status === 401 || response.status === 403) {
      void response.body?.cancel().catch(() => {});
      return { ok: false, failure: 'access' };
    }
    if (
      response.status !== 200 ||
      response.redirected ||
      response.headers
        .get('content-type')
        ?.split(';')[0]
        ?.trim()
        .toLowerCase() !== 'application/json' ||
      !response.body ||
      Number(response.headers.get('content-length')) > maxBytes
    ) {
      void response.body?.cancel().catch(() => {});
      return { ok: false, failure: 'invalid' };
    }
    const reader = response.body.getReader();
    let bytes = 0;
    let json = '';
    const decoder = new TextDecoder('utf-8', { fatal: true });
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) return { ok: false, failure: 'invalid' };
        json += decoder.decode(value, { stream: true });
      }
      const parsed = presenceSchema.safeParse(
        JSON.parse(json + decoder.decode()),
      );
      if (!parsed.success || parsed.data.source === 'fixture')
        return { ok: false, failure: 'invalid' };
      combined.throwIfAborted();
      return { ok: true, presence: parsed.data, receivedAt: now() };
    } catch {
      return {
        ok: false,
        failure: timeout.aborted
          ? 'timeout'
          : combined.aborted
            ? 'network'
            : 'invalid',
      };
    } finally {
      void reader.cancel().catch(() => {});
    }
  } catch {
    return { ok: false, failure: timeout.aborted ? 'timeout' : 'network' };
  }
}

export type PresenceView = {
  observation?: Observation;
  lastObservedAt?: number;
  lastCheckedAt?: number;
  loading: boolean;
};

export function isObserved(presence: Presence) {
  return (
    presence.feed === 'available' &&
    presence.connection !== 'none' &&
    presence.state !== 'unknown' &&
    presence.state !== 'initializing' &&
    presence.source !== 'pending'
  );
}

// Serial polling plus an explicit refresh that cancels superseded requests.
export function observePresence(
  read: (signal: AbortSignal) => Promise<Observation>,
  publish: (view: PresenceView) => void,
  continuous: boolean,
  now = Date.now,
) {
  let view: PresenceView = { loading: true };
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  async function refresh() {
    if (stopped) return;
    clearTimeout(timer);
    controller?.abort();
    const current = new AbortController();
    controller = current;
    const startedAt = now();
    view = { ...view, loading: true };
    publish(view);
    const observation = await read(current.signal).catch((): Observation => ({
      ok: false,
      failure: 'network',
    }));
    if (current.signal.aborted || stopped) return;
    clearTimeout(expiry);
    view = {
      observation,
      lastObservedAt:
        observation.ok && isObserved(observation.presence)
          ? observation.receivedAt
          : view.lastObservedAt,
      lastCheckedAt: observation.ok
        ? observation.receivedAt
        : view.lastCheckedAt,
      loading: false,
    };
    publish(view);
    if (!continuous) return;
    if (observation.ok) {
      expiry = setTimeout(
        () => publish({ ...view }),
        Math.max(0, observation.receivedAt + freshnessMs - now()),
      );
    }
    if (observation.ok || observation.failure !== 'access') {
      timer = setTimeout(
        () => void refresh(),
        Math.max(0, pollMs - (now() - startedAt)),
      );
    }
  }
  void refresh();
  return {
    refresh,
    stop() {
      stopped = true;
      controller?.abort();
      clearTimeout(timer);
      clearTimeout(expiry);
    },
  };
}
