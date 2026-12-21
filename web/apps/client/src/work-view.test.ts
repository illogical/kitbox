import { expect, it } from 'vitest';
import { easternTime } from '@kitbox/shared';
import { clock, elapsed, hermesStatus, quietPhrase, quietPhrases, settleWork, startWork, stepCount, stepCounts, stepWork, took, voiceLabel, workHeading, workTimes } from './work-view';

const running = { requestId: 'r', startedAt: 1_000, steps: [] };

it('formats elapsed time as m:ss', () => {
  expect([0, 999, 1000, 42_000, 72_000, 600_000, -5].map(elapsed)).toEqual(['0:00', '0:00', '0:01', '0:42', '1:12', '10:00', '0:00']);
});

it('says how long a request took in words', () => {
  expect([0, 1_000, 23_400, 59_999, 60_000, 160_000, -5].map(took))
    .toEqual(['0 seconds', '1 second', '23 seconds', '59 seconds', '1:00 minutes', '2:40 minutes', '0 seconds']);
});

it('words a running request and a settled outcome in the log', () => {
  expect(workHeading(running, 43_000)).toBe('Kit is working · 0:42');
  const settled = { ...running, endedAt: 73_000, steps: Array.from({ length: 5 }, () => ({ kind: 'tool' as const, label: 'x', done: true })) };
  expect(workHeading({ ...settled, outcome: 'done' }, 99_000)).toBe('Worked 1:12 · 5 steps · done');
  expect(workHeading({ ...settled, steps: settled.steps.slice(0, 1), outcome: 'failed' }, 0)).toBe('Worked 1:12 · 1 step · failed');
  expect(workHeading({ ...settled, steps: [], outcome: 'cancelled' }, 0)).toBe('Worked 1:12 · cancelled');
  expect(stepCount(2)).toBe('2 steps');
});

it('shows Eastern times without a zone, whatever the device zone', () => {
  // 2026-12-21 02:41:12 UTC is 9:41:12 PM Eastern on Dec 20.
  const at = Date.UTC(2026, 11, 21, 2, 41, 12);
  expect(easternTime(at)).toMatch(/^9:41\s?PM$/);
  expect(clock(at)).toMatch(/^9:41:12\s?PM$/);
  expect(clock(at)).not.toMatch(/E[SD]T|GMT|UTC/);
});

it('shows when work started and, once settled, when it finished', () => {
  const start = Date.UTC(2026, 11, 21, 2, 7, 15);
  const work = { ...running, startedAt: start };
  expect(workTimes(work)).toBe(`Started ${clock(start)}`);
  const end = start + 14_000;
  expect(workTimes({ ...work, outcome: 'done', endedAt: end })).toBe(`Started ${clock(start)} · Finished ${clock(end)}`);
  // A settled row with no end time never invents one.
  expect(workTimes({ ...work, outcome: 'failed' })).toBe(`Started ${clock(start)}`);
});

it('fills the quiet start with a plain phrase only until the first step', () => {
  const work = startWork('r', 0);
  expect(quietPhrase(0)).toBe(quietPhrases[0]);
  expect(quietPhrase(3_000)).toBe(quietPhrases[1]);
  expect(quietPhrase(3_000 * quietPhrases.length)).toBe(quietPhrases[0]);
  expect(quietPhrase(-5)).toBe(quietPhrases[0]);
  expect(hermesStatus(work, 4_000).accent).toEqual([quietPhrases[1]]);
  // A step ends it, and so does the end of the request.
  expect(hermesStatus(stepWork(work, 'tool', 'terminal', 'start'), 4_000).accent).toEqual(['Now: terminal', '1 tool call']);
  expect(hermesStatus(settleWork(work, 'done', 4_000), 4_000).accent).toEqual([]);
  // No phrase names a step, a tool or a coverage state.
  expect(quietPhrases.join(' ')).not.toMatch(/tool|step|search|coverage|limited/i);
});

it('puts the request above the button: clock in the headline, start time, then the current step and counts', () => {
  const start = Date.UTC(2026, 11, 21, 2, 41, 12);
  let work = startWork('r', start);
  expect(hermesStatus(work, start + 5_000)).toEqual({
    headline: 'Kit is working · 0:05', spoken: 'Kit is working', detail: `Started at ${easternTime(start)}`, accent: [quietPhrase(5_000)], tone: 'work',
  });
  work = stepWork(work, 'tool', 'Search notes', 'start');
  work = stepWork(work, 'agent', 'Helper agent', 'start');
  work = stepWork(work, 'agent', 'Helper agent', 'end');
  expect(hermesStatus(work, start).accent).toEqual(['Now: Search notes', '1 tool call', '1 helper']);
  work = stepWork(work, 'tool', 'Search notes', 'end');
  work = stepWork(work, 'tool', 'terminal', 'start');
  expect(hermesStatus(work, start).accent).toEqual(['Now: terminal', '2 tool calls', '1 helper']);
  // The spoken words never carry the clock, so a screen reader is not told every second.
  expect(hermesStatus(work, start + 99_000).spoken).toBe('Kit is working');

  const done = settleWork(work, 'done', start + 23_000);
  expect(hermesStatus(done, start + 25_000)).toEqual({
    headline: 'Kit finished', spoken: 'Kit finished', detail: `Finished at ${easternTime(start + 23_000)} · Took 23 seconds`,
    accent: ['2 tool calls', '1 helper'], tone: 'work',
  });
  expect(settleWork(done, 'failed', 0)).toBe(done);
  expect(hermesStatus(settleWork(startWork('f', start), 'failed', start + 160_000), 0)).toMatchObject({
    headline: 'Kit’s request failed', detail: `Stopped at ${easternTime(start + 160_000)} · Took 2:40 minutes`,
    accent: ['Check Hermes Web for details'], tone: 'problem',
  });
  expect(hermesStatus(settleWork(startWork('c', start), 'cancelled', start + 1_000), 0)).toMatchObject({
    headline: 'Request cancelled', accent: [], tone: 'problem',
  });
  expect(JSON.stringify([hermesStatus(work, 0), hermesStatus(done, 0)])).not.toMatch(/limited|coverage|E[SD]T/i);
});

it('bounds steps like the log and marks a capped count', () => {
  let work = startWork('r', 0);
  for (let index = 0; index < 60; index++) work = stepWork(work, 'tool', `s${index}`, 'start');
  expect(work.steps).toHaveLength(50);
  expect(stepCounts(work)).toBe('50+ tool calls');
  expect(stepWork(work, 'tool', 'missing', 'end')).toBe(work);
  expect(stepWork(settleWork(work, 'done', 1), 'tool', 'late', 'start').steps).toHaveLength(50);
  expect(stepWork(startWork('r', 0), 'tool', 'x'.repeat(200), 'start').steps[0]!.label).toHaveLength(60);
});

it('keeps the voice listening while Hermes works', () => {
  // GPT-Live reports "thinking" for the delegated request; the voice is still listening.
  expect(voiceLabel('Thinking', true)).toBe('Listening');
  expect(voiceLabel('Thinking', false)).toBe('Thinking');
  expect(voiceLabel('Speaking', true)).toBe('Speaking');
});
