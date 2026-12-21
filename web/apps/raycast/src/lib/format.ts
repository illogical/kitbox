import {
  activityLabel,
  compactObservationTime,
  displayState,
  freshnessMs,
  hermesTimeZone,
  isObserved,
  linkDetail,
} from '@kitbox/shared';
import type { PresenceView, Failure } from './presence';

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
        timeZone: hermesTimeZone,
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
  const state = presence
    ? displayState(presence)
    : !observation
      ? 'initializing'
      : 'unknown';
  const activity = activityLabel(state);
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
      : presence
        ? linkDetail(presence)
        : '';
  const lastObserved = observationTime(view.lastObservedAt);
  const lastCheckedAt =
    view.lastCheckedAt ??
    (observation?.ok ? observation.receivedAt : undefined);
  const checked = observationTime(lastCheckedAt);
  const cardTime = compactObservationTime(
    view.lastObservedAt ?? lastCheckedAt,
    now,
  );
  const dateLabel = view.lastObservedAt !== undefined ? 'Observed' : 'Checked';
  const isDemo =
    demo || (observation?.ok && observation.presence.source === 'fixture');
  return {
    state,
    activity,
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
    subtitle: cardTime
      ? `Last ${dateLabel.toLowerCase()} ${cardTime}`
      : 'No observation',
  };
}
