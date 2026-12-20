import { expect, it } from 'vitest';
import { observedLabel, presenceSchema, unavailablePresence } from '@kitbox/shared';
import type { Presence } from '@kitbox/shared';
import { formatPresence } from '../../raycast/src/lib/format';
import { profileView } from './profile-view';

const now = 1_800_000_000_000;
const healthy: Presence = { state: 'working', connection: 'all', tracking: 'limited', active: 1, source: 'hermes', feed: 'available' };
const snapshots: Presence[] = [
  ...presenceSchema.shape.state.options.map(state => ({ ...healthy, state })),
  { ...healthy, connection: 'some' },
  { ...healthy, connection: 'none' },
  { ...healthy, feed: 'unavailable' },
  { ...healthy, source: 'pending' },
  unavailablePresence,
];

it.each(snapshots)('Talk and Raycast agree on $state, $connection, $feed, $source', presence => {
  const talk = profileView(presence, '', false, '');
  const raycast = formatPresence({ loading: false, observation: { ok: true, presence, receivedAt: now } }, now);
  expect(talk.headline).toBe(raycast.activity);
  expect(talk.metadata.replace(/\d+ observed active( · )?/, '')).toBe(raycast.detail);
  expect(`${talk.headline} ${talk.metadata}`).not.toMatch(/limited|coverage/i);
});

it('keeps the call phase as headline except while observed work runs', () => {
  expect(profileView({ ...healthy, state: 'finished', active: 0 }, 'Listening', false, 'Live mic'))
    .toMatchObject({ headline: 'Listening', secondaryPresence: 'Reply ready', phaseDetail: 'Live mic' });
  expect(profileView(healthy, 'Listening', false, 'Live mic'))
    .toMatchObject({ headline: 'Working', secondaryPresence: '', phaseDetail: 'Listening · Live mic' });
  expect(profileView({ ...healthy, connection: 'none' }, 'Listening', false, '').headline).toBe('Listening');
});

it('dates an observation only when it is not from today', () => {
  expect(observedLabel(undefined, now)).toBe('');
  expect(observedLabel(now, now).length).toBeLessThan(observedLabel(now - 3 * 86_400_000, now).length);
});
