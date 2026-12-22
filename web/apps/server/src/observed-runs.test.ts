import { describe, expect, it } from 'vitest';
import { observedStatusMessageSchema, bridgePresenceSchema } from '@kitbox/shared';
import type { BridgeDetail, ObservedStatusMessage } from '@kitbox/shared';
import { createObservedRuns } from './observed-runs.js';
import { projectDetail, projectPresence, unavailableBridge } from './presence.js';

const T0 = Date.UTC(2026, 11, 21, 17, 0, 0); // noon Eastern
const lane = 'a1b2c3d4e5f60718';
const turn = (extra: Partial<BridgeDetail['turns'][number]> = {}): BridgeDetail['turns'][number] => ({ lane, age: 0, tools: [], counts: {}, ...extra });

function harness() {
  let at = T0;
  const sent: ObservedStatusMessage[] = [];
  const runs = createObservedRuns(message => sent.push(message), () => at);
  return { runs, sent, tick: (ms: number) => { at += ms; }, at: () => at };
}

describe('S2 observed runs (against bridge-shaped fixtures)', () => {
  it('stays silent until the bridge sends detail', () => {
    const { runs, sent } = harness();
    runs.ingest(undefined);
    expect(sent).toEqual([]);
    expect(runs.message()).toBeUndefined();
  });

  it('builds a run from ages, accumulates steps across polls and settles with the bridge’s outcome', () => {
    const { runs, sent, tick } = harness();
    runs.ingest({ turns: [turn({ age: 5, tools: [{ n: 0, category: 'file', age: 4 }], counts: { file: 1 } })], outcomes: [] });
    tick(3000);
    runs.ingest({ turns: [turn({ age: 8, tools: [{ n: 0, category: 'file', age: 7, took: 2 }, { n: 1, category: 'run', age: 3 }], counts: { file: 1, run: 1 } })], outcomes: [] });
    const live = runs.message()!.runs[0]!;
    expect(live).toMatchObject({ id: `l${lane}`, startedAt: T0 - 5000, steps: [
      { id: `l${lane}-0`, category: 'file', label: 'Reading a file', startedAt: T0 - 4000, endedAt: T0 - 2000, status: 'done' },
      { id: `l${lane}-1`, category: 'run', label: 'Running a tool', startedAt: T0, status: 'running' },
    ] });
    tick(4000);
    runs.ingest({ turns: [], outcomes: [{ lane, outcome: 'finished', ended: 0, took: 12, counts: { file: 1, run: 1 } }] });
    const done = runs.message()!;
    expect(done.runs[0]).toMatchObject({ outcome: 'finished', endedAt: T0 + 7000 });
    expect(done.runs[0]!.steps.map(step => step.status)).toEqual(['done', 'done']);
    expect(done.history).toEqual([{ startedAt: T0 - 5000, endedAt: T0 + 7000, outcome: 'finished', steps: 2, categories: { file: 1, run: 1 } }]);
    expect(done.lastRun?.id).toBe(`l${lane}`);
    for (const message of sent) expect(observedStatusMessageSchema.safeParse(message).success).toBe(true);
  });

  it('shows an open prompt as attention and a failed outcome as failed steps', () => {
    const { runs, tick } = harness();
    runs.ingest({ turns: [turn({ age: 20, tools: [{ n: 0, category: 'run', age: 19 }], counts: { run: 1 }, prompt: { kind: 'approval', age: 9 } })], outcomes: [] });
    expect(runs.message()!.runs[0]!.attention).toEqual({ kind: 'approval', since: T0 - 9000 });
    tick(1000);
    runs.ingest({ turns: [turn({ age: 21, tools: [{ n: 0, category: 'run', age: 20 }], counts: { run: 1 } })], outcomes: [] });
    expect(runs.message()!.runs[0]!.attention).toBeUndefined();
    runs.ingest({ turns: [], outcomes: [{ lane, outcome: 'failed', ended: 0, counts: { run: 1 } }] });
    expect(runs.message()!.runs[0]).toMatchObject({ outcome: 'failed' });
    expect(runs.message()!.runs[0]!.steps[0]!.status).toBe('failed');
  });

  it('claims no outcome for a turn that disappears, or when the bridge cannot be read', () => {
    const { runs } = harness();
    runs.ingest({ turns: [turn({ age: 2 })], outcomes: [] });
    runs.ingest({ turns: [], outcomes: [] });
    expect(runs.message()!.runs).toEqual([]);
    expect(runs.message()!.history).toEqual([]);
    runs.ingest({ turns: [turn({ age: 2 })], outcomes: [] });
    runs.ingest(undefined);
    expect(runs.message()!.runs).toEqual([]);
  });

  it('records a turn seen only at its end from the outcome alone, and never twice', () => {
    const { runs } = harness();
    const outcome = { lane, outcome: 'interrupted' as const, ended: 4, took: 30, counts: { web: 2 } };
    runs.ingest({ turns: [], outcomes: [outcome] });
    runs.ingest({ turns: [], outcomes: [outcome] });
    expect(runs.message()!.history).toEqual([{ startedAt: T0 - 34_000, endedAt: T0 - 4000, outcome: 'interrupted', steps: 2, categories: { web: 2 } }]);
  });

  it('keeps today’s log bounded and resets at Eastern midnight', () => {
    const { runs, tick } = harness();
    for (let i = 0; i < 320; i++) {
      runs.ingest({ turns: [], outcomes: [{ lane: i.toString(16).padStart(8, '0'), outcome: 'finished', ended: 0, took: 5, counts: {} }] });
      tick(1000);
    }
    expect(runs.message()!.history).toHaveLength(300);
    tick(13 * 3_600_000); // past midnight Eastern
    expect(runs.message()!.history).toEqual([]);
  });

  it('publishes only when something changed', () => {
    const { runs, sent, tick } = harness();
    const detail: BridgeDetail = { turns: [turn({ age: 1 })], outcomes: [] };
    runs.ingest(detail);
    tick(1000);
    runs.ingest({ turns: [turn({ age: 2 })], outcomes: [] });
    expect(sent).toHaveLength(1);
  });
});

describe('the bridge’s presence detail', () => {
  const quiet = { agent: 'Kit', state: 'working', observerConnection: 'all', tracking: 'current', observedActive: 1 };
  const detail: BridgeDetail = { turns: [turn({ age: 3, tools: [{ n: 0, category: 'edit', age: 2 }], counts: { edit: 1 } })], outcomes: [] };

  it('is read only from a usable presence, and never leaks into presence itself', () => {
    expect(projectDetail({ ...quiet, detail })).toEqual(detail);
    expect(projectPresence({ ...quiet, detail })).toEqual(projectPresence(quiet));
    expect(projectDetail({ ...quiet, observerConnection: 'none', detail })).toBeUndefined();
    expect(projectDetail({ ...quiet, tracking: 'initializing', detail })).toBeUndefined();
    expect(projectDetail(quiet)).toBeUndefined();
  });

  it('drops a malformed or over-long detail without losing presence', () => {
    const hostile = [
      { turns: [{ ...turn(), lane: 'not hex' }], outcomes: [] },
      { turns: [{ ...turn(), tools: [{ n: 0, category: 'file', age: 1, name: 'read_file' }] }], outcomes: [] },
      { turns: [{ ...turn(), title: 'A chat title' }], outcomes: [] },
      { turns: Array.from({ length: 33 }, () => turn()), outcomes: [] },
      { turns: [], outcomes: [{ lane, outcome: 'done', ended: 0, counts: {} }] },
    ];
    for (const bad of hostile) {
      expect(bridgePresenceSchema.safeParse({ ...quiet, detail: bad }).success).toBe(true);
      expect(projectDetail({ ...quiet, detail: bad })).toBeUndefined();
      expect(projectPresence({ ...quiet, detail: bad })).toEqual(projectPresence(quiet));
    }
    expect(projectPresence({ ...quiet, detail })).not.toEqual(unavailableBridge);
  });
});
