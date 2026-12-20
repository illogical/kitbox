import type { Presence } from '@kitbox/shared';
import { freshnessMs, isObserved } from './presence';
import type { PresenceView, Failure } from './presence';

const activityLabels = {
  unknown: 'Presence unavailable',
  standing_by: 'Standing by',
  working: 'Working',
  finished: 'Reply ready',
  interrupted: 'Interrupted',
  failed: 'Failed',
  quiet: 'Standing by',
  notice: 'Activity ended',
  initializing: 'Connecting',
} satisfies Record<Presence['state'], string>;

const failureLabels = {
  access: 'Check Talk access',
  network: 'Connection failed',
  timeout: 'Request timed out',
  invalid: 'Invalid presence response',
  configuration: 'Configure Talk origin',
} satisfies Record<Failure, string>;

export function observationTime(at: number | undefined) {
  return at === undefined
    ? 'Unknown'
    : new Date(at).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
}

export function formatPresence(
  view: PresenceView,
  now = Date.now(),
  demo = false,
) {
  const observation = view.observation;
  const stale =
    observation?.ok &&
    (now - observation.receivedAt >= freshnessMs ||
      now < observation.receivedAt);
  const presence = observation?.ok && !stale ? observation.presence : undefined;
  const observed = !!presence && isObserved(presence);
  const state = observed
    ? presence.state
    : presence?.feed === 'available' && presence.state === 'initializing'
      ? 'initializing'
      : !observation
        ? 'initializing'
        : 'unknown';
  const activity = activityLabels[state];
  const coverage = presence
    ? {
        current: 'Full coverage',
        limited: 'Limited coverage',
        unavailable: 'Coverage unavailable',
      }[presence.tracking]
    : 'Unknown';
  const observer = presence
    ? { all: 'Connected', some: 'Partially connected', none: 'Disconnected' }[
        presence.connection
      ]
    : 'Unknown';
  const feed = presence
    ? { available: 'Available', unavailable: 'Unavailable' }[presence.feed]
    : 'Unknown';
  const active = observed ? String(presence.active) : 'Unknown';
  const detail = stale
    ? 'Observation expired'
    : observation && !observation.ok
      ? failureLabels[observation.failure]
      : presence?.feed === 'unavailable'
        ? 'Feed unavailable'
        : presence?.connection === 'none'
          ? 'Observer disconnected'
          : coverage;
  const lastObserved = observationTime(view.lastObservedAt);
  const lastCheckedAt =
    view.lastCheckedAt ??
    (observation?.ok ? observation.receivedAt : undefined);
  const checked = observationTime(lastCheckedAt);
  const cardTime = compactObservationTime(view.lastObservedAt ?? lastCheckedAt);
  const dateLabel = view.lastObservedAt !== undefined ? 'Observed' : 'Checked';
  const isDemo =
    demo || (observation?.ok && observation.presence.source === 'fixture');
  return {
    state,
    activity,
    coverage,
    observer,
    feed,
    active,
    detail,
    lastObserved,
    checked,
    source: isDemo
      ? 'Demo'
      : presence?.source === 'hermes'
        ? 'Hermes'
        : 'Unknown',
    title: `${isDemo ? 'Demo · ' : 'Kit · '}${activity}`,
    subtitle: `${detail} · ${cardTime ? dateLabel + ' ' + cardTime : 'No observation'}`,
  };
}

function compactObservationTime(at: number | undefined) {
  if (at === undefined) return undefined;
  return new Date(at).toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}
