import { expect, it } from 'vitest';
import type { StatusRun } from '@kitbox/shared';
import { ActivityLog, feedFreshMs } from './activity';
import type { HermesFeed } from './status/feeds';

const t0 = 1_766_000_000_000;
const run = (over: Partial<StatusRun> = {}): StatusRun => ({
  id: 'r1', title: 'Fix the header', source: 'discord', startedAt: t0, steps: [
    { id: 's1', category: 'file', label: 'read web/apps/client/src/main.tsx', startedAt: t0 + 1000, endedAt: t0 + 1500, status: 'done' },
    { id: 's2', category: 'run', label: 'pnpm typecheck', startedAt: t0 + 2000, status: 'running' },
  ], ...over,
});
const feed = (...runs: StatusRun[]): HermesFeed => ({ runs, history: [] });
const lines = (log: ActivityLog) => log.store.getState().lines;

it('turns a feed snapshot into a chat line and one line per step, in time order', () => {
  const log = new ActivityLog();
  log.syncFeed(feed(run()), t0 + 3000);
  expect(lines(log).map(line => [line.kind, line.text, line.status])).toEqual([
    ['run', 'Fix the header', undefined], ['step', 'read web/apps/client/src/main.tsx', 'done'], ['step', 'pnpm typecheck', 'running'],
  ]);
  expect(lines(log)[0]).toMatchObject({ source: 'discord' });
  expect(lines(log)[1]).toMatchObject({ glyph: 'file', endedAt: t0 + 1500 });
});

it('settles a step in place and adds nothing when a snapshot repeats', () => {
  const log = new ActivityLog();
  log.syncFeed(feed(run()), t0 + 3000);
  const before = log.store.getState();
  log.syncFeed(feed(run()), t0 + 3500);
  expect(log.store.getState()).toBe(before);
  const steps = run().steps.map(step => step.id === 's2' ? { ...step, endedAt: t0 + 9000, status: 'failed' as const } : step);
  log.syncFeed(feed(run({ steps, endedAt: t0 + 9500, outcome: 'failed' })), t0 + 9600);
  const after = lines(log);
  expect(after).toHaveLength(4);
  expect(after[2]).toMatchObject({ key: before.lines[2]!.key, status: 'failed', endedAt: t0 + 9000 });
  expect(after[3]).toMatchObject({ kind: 'problem', text: 'Failed · took 10s · 2 steps · 1 failed' });
});

it('shows helpers and a waiting prompt, and ends the wait when it is answered', () => {
  const log = new ActivityLog();
  const helpers = [{ id: 'h1', goal: 'Survey the CSS', status: 'running' as const, startedAt: t0 + 2500 }];
  log.syncFeed(feed(run({ helpers, attention: { kind: 'approval', since: t0 + 2600 } })), t0 + 3000);
  expect(lines(log).slice(-2).map(line => [line.text, line.status, line.helper])).toEqual([
    ['Survey the CSS', 'running', true], ['Waiting for approval in Hermes Web', 'waiting', undefined],
  ]);
  log.syncFeed(feed(run({ helpers })), t0 + 8000);
  expect(lines(log).at(-1)).toMatchObject({ status: 'done', endedAt: t0 + 8000 });
});

it('never claims a step finished when the feed loses sight of it', () => {
  const log = new ActivityLog();
  log.syncFeed(feed(run()), t0 + 3000);
  log.syncFeed(feed(), t0 + 4000, false);
  expect(lines(log).find(line => line.text === 'pnpm typecheck')).toMatchObject({ status: 'unknown' });
  expect(lines(log).find(line => line.text.startsWith('read'))).toMatchObject({ status: 'done' });
});

it('keeps Talk step frames out while the feed reports the same work', () => {
  const log = new ActivityLog();
  log.talkStep('q', 'tool', 'Search notes', 'start', t0);
  expect(lines(log)).toHaveLength(1);
  log.syncFeed(feed(), t0 + 1000);
  log.talkStep('q', 'tool', 'Other step', 'start', t0 + 2000);
  expect(lines(log)).toHaveLength(1);
  log.talkStep('q', 'tool', 'Later step', 'start', t0 + 1000 + feedFreshMs);
  expect(lines(log)).toHaveLength(2);
});

it('does not bring cleared lines back, but follows what happens after', () => {
  const log = new ActivityLog();
  log.syncFeed(feed(run()), t0 + 3000);
  log.clear(t0 + 3000);
  log.syncFeed(feed(run()), t0 + 3500);
  expect(lines(log)).toHaveLength(0);
  const steps = [...run().steps, { id: 's3', category: 'edit' as const, label: 'edit style.css', startedAt: t0 + 4000, status: 'running' as const }];
  log.syncFeed(feed(run({ steps })), t0 + 4100);
  expect(lines(log).map(line => line.text)).toEqual(['edit style.css']);
});
