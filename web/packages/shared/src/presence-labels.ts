// One presence vocabulary for every client, so Talk and Raycast describe the same
// snapshot with the same words. Coverage metadata is internal and never rendered.
import type { Presence } from './index.js';

export const freshnessMs = 5000;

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

export function activityLabel(state: Presence['state']) {
  return activityLabels[state];
}

export function isObserved(presence: Presence) {
  return (
    presence.feed === 'available' &&
    presence.connection !== 'none' &&
    presence.state !== 'unknown' &&
    presence.state !== 'initializing' &&
    presence.source !== 'pending'
  );
}

// The state a client may claim. Anything unobserved is unknown, never quiet.
export function displayState(presence: Presence): Presence['state'] {
  if (isObserved(presence)) return presence.state;
  return presence.feed === 'available' && presence.state === 'initializing' ? 'initializing' : 'unknown';
}

export function linkDetail(presence: Presence) {
  if (presence.feed === 'unavailable') return 'Presence feed unavailable';
  return { all: '', some: 'Partially connected', none: 'Observer disconnected' }[presence.connection];
}

// Time alone for today. Older observations carry their date.
export function compactObservationTime(at: number | undefined, now = Date.now()) {
  if (at === undefined) return undefined;
  const date = new Date(at);
  const today = date.toDateString() === new Date(now).toDateString();
  return date.toLocaleString(undefined, {
    ...(today ? {} : { month: 'numeric', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function observedLabel(at: number | undefined, now = Date.now()) {
  const time = compactObservationTime(at, now);
  return time === undefined ? '' : `Observed ${time}`;
}

// A conversation's last activity: time alone for today, the date otherwise.
export function compactActivityTime(at: number, now = Date.now()) {
  const date = new Date(at);
  const today = date.toDateString() === new Date(now).toDateString();
  return date.toLocaleString(undefined, today ? { hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric', ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) });
}
