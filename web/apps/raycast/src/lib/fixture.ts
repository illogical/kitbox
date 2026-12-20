import type { Presence } from '@kitbox/shared';
import type { Observation } from './presence';

export const fixturePresence: Presence = {
  state: 'working',
  connection: 'some',
  tracking: 'limited',
  active: 2,
  source: 'fixture',
  feed: 'available',
};

export async function readFixture(now = Date.now): Promise<Observation> {
  return { ok: true, presence: fixturePresence, receivedAt: now() };
}
