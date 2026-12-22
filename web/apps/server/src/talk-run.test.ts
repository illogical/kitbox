import { describe, expect, it, vi } from 'vitest';
import { talkStatusMessageSchema } from '@kitbox/shared';
import { categoryOf, createTalkRuns } from './talk-run.js';

const own = { kind: 'tool' as const, category: 'file' as const };
describe('Talk run relay', () => {
  it('maps tool names with the observer’s allowlist and treats anything else as generic', () => {
    expect(['read_file', 'search_files', 'web_search', 'terminal', 'patch', 'write_file'].map(categoryOf))
      .toEqual(['file', 'search', 'web', 'run', 'edit', 'edit']);
    for (const name of ['constructor', '__proto__', 'toString', 'rm -rf', undefined, 42]) expect(categoryOf(name)).toBe('generic');
  });

  it('produces messages the shared schema accepts, and bounds labels and steps', () => {
    let at = 5000;
    const sent: unknown[] = [];
    const runs = createTalkRuns(message => sent.push(message), () => at);
    const run = runs.begin();
    for (let i = 0; i < 70; i++) runs.step(run, { ...own, key: `k${i}`, label: 'x'.repeat(100) }, 'start');
    const message = runs.message();
    expect(talkStatusMessageSchema.safeParse(message).success).toBe(true);
    expect(message.run?.steps).toHaveLength(50);
    expect(message.run?.steps[0]?.label).toHaveLength(60);
    runs.settle(run, 'finished');
    expect(talkStatusMessageSchema.safeParse(runs.message()).success).toBe(true);
    at += 1;
    expect(sent.length).toBeGreaterThan(0);
  });

  it('coalesces a burst of steps into one message, and sends the ends of a request at once', () => {
    vi.useFakeTimers();
    try {
      const sent: unknown[] = [];
      const runs = createTalkRuns(message => sent.push(message));
      const run = runs.begin();
      expect(sent).toHaveLength(1);
      for (let i = 0; i < 5; i++) runs.step(run, { ...own, key: `k${i}`, label: `Step ${i}` }, 'start');
      expect(sent).toHaveLength(1);
      vi.advanceTimersByTime(200);
      expect(sent).toHaveLength(2);
      runs.settle(run, 'finished');
      expect(sent).toHaveLength(3);
      runs.stop();
    } finally { vi.useRealTimers(); }
  });

  it('ignores steps and outcomes for a request that is no longer current, and never settles twice', () => {
    const runs = createTalkRuns(() => {});
    const first = runs.begin();
    const second = runs.begin();
    runs.step(first, { ...own, key: 'a', label: 'Late' }, 'start');
    expect(runs.message().run?.steps).toEqual([]);
    runs.settle(second, 'failed');
    runs.settle(second, 'finished');
    runs.attention(second, 'approval');
    expect(runs.message().run).toMatchObject({ outcome: 'failed' });
    expect(runs.message().run?.attention).toBeUndefined();
  });
});
