import { expect, it } from 'vitest';
import type { Presence } from '@kitbox/shared';
import { profileView } from './profile-view';
import { clock, elapsed, workTimes, stepCount, voiceLabel, workHeading, workStatus } from './work-view';

const running = { requestId: 'r', startedAt: 1_000, steps: [] };
const working: Presence = { state: 'working', connection: 'all', tracking: 'limited', active: 1, source: 'hermes', feed: 'available' };

it('formats elapsed time as m:ss', () => {
  expect([0, 999, 1000, 42_000, 72_000, 600_000, -5].map(elapsed)).toEqual(['0:00', '0:00', '0:01', '0:42', '1:12', '10:00', '0:00']);
});

it('words a running request and a settled outcome', () => {
  expect(workHeading(running, 43_000)).toBe('Kit is working · 0:42');
  const settled = { ...running, endedAt: 73_000, steps: Array.from({ length: 5 }, () => ({ kind: 'tool' as const, label: 'x', done: true })) };
  expect(workHeading({ ...settled, outcome: 'done' }, 99_000)).toBe('Worked 1:12 · 5 steps · done');
  expect(workHeading({ ...settled, steps: settled.steps.slice(0, 1), outcome: 'failed' }, 0)).toBe('Worked 1:12 · 1 step · failed');
  expect(workHeading({ ...settled, steps: [], outcome: 'cancelled' }, 0)).toBe('Worked 1:12 · cancelled');
  expect(stepCount(2)).toBe('2 steps');
});

it('shows the voice and Hermes work as separate facts', () => {
  expect(workStatus(undefined, 5_000)).toBeUndefined();
  expect(workStatus(1_000, 43_000)).toEqual({ work: 'Kit is working · 0:42', voice: 'You can keep talking.' });
  // GPT-Live reports "thinking" for the delegated request; the voice is still listening.
  expect(voiceLabel('Thinking', true)).toBe('Listening');
  expect(voiceLabel('Thinking', false)).toBe('Thinking');
  expect(voiceLabel('Speaking', true)).toBe('Speaking');
});

it('keeps the call state as the headline while this call’s own request runs', () => {
  // Without a request of this call, observed work still takes the headline.
  expect(profileView(working, 'Listening', false, 'Live mic')).toMatchObject({ headline: 'Working' });
  const view = profileView(working, 'Listening', false, 'Live mic', true);
  expect(view).toMatchObject({ headline: 'Listening', callIsHeadline: true, secondaryPresence: '', phaseDetail: 'Live mic' });
  // Hermes' own count and link detail stay; no coverage wording appears in any of it.
  expect(JSON.stringify([view, workStatus(0, 0), workHeading(running, 0)])).not.toMatch(/limited|coverage/i);
});

it('shows when work started and, once settled, when it finished', () => {
  const start = new Date(2026, 11, 20, 21, 7, 15).getTime();
  const work = { ...running, startedAt: start };
  expect(workTimes(work)).toBe(`Started ${clock(start)}`);
  const end = start + 14_000;
  expect(workTimes({ ...work, outcome: 'done', endedAt: end })).toBe(`Started ${clock(start)} · Finished ${clock(end)}`);
  // A settled row with no end time never invents one.
  expect(workTimes({ ...work, outcome: 'failed' })).toBe(`Started ${clock(start)}`);
});
