import { describe, expect, it } from 'vitest';
import { lastCallExpiryMs, parseRecord, storable } from './last-call';
import { meterLevel } from './components/conversation-log';
import { emptyTranscript, limits } from './transcript';
import type { Transcript } from './transcript';

const call: Transcript = {
  ...emptyTranscript, nextKey: 3, window: 0.4, ended: { at: 1000, complete: true },
  rows: [
    { key: 1, source: 'you', text: 'Check the build', state: 'settled', at: 900 },
    { key: 2, source: 'work', text: '', state: 'settled', at: 950,
      work: { requestId: 'provider-delegation-id', startedAt: 910, endedAt: 950, outcome: 'done', steps: [{ kind: 'tool', label: 'terminal', done: true }] } },
  ],
};
const record = (transcript: unknown, savedAt = 1000) => ({ version: 1, savedAt, transcript });

describe('the kept last call', () => {
  it('stores no request identifier', () => {
    const kept = storable(call);
    expect(JSON.stringify(kept)).not.toContain('provider-delegation-id');
    expect(kept.rows[1]!.work!.requestId).toBe('request-2');
    expect(call.rows[1]!.work!.requestId).toBe('provider-delegation-id');
  });

  it('reads back a valid record', () => {
    expect(parseRecord(record(storable(call)), 2000)).toEqual(storable(call));
  });

  it('expires after 30 days', () => {
    expect(parseRecord(record(call), 1000 + lastCallExpiryMs)).toBeDefined();
    expect(parseRecord(record(call), 1001 + lastCallExpiryMs)).toBeUndefined();
  });

  it('discards stale, oversized or malformed records', () => {
    const bad: unknown[] = [
      undefined, null, 'text', { ...record(call), version: 2 },
      record({ ...call, ended: undefined }),
      record({ ...call, rows: [] }),
      record({ ...call, rows: [{ ...call.rows[0], source: 'script' }] }),
      record({ ...call, rows: [{ ...call.rows[0], text: 'x'.repeat(limits.rowUnits + 1) }] }),
      record({ ...call, rows: Array.from({ length: limits.rows + 1 }, (_, key) => ({ ...call.rows[0], key })) }),
      record({ ...call, rows: [{ ...call.rows[1], work: { ...call.rows[1]!.work, steps: [{ kind: 'tool', label: 'x'.repeat(61), done: true }] } }] }),
      record({ ...call, window: 2 }),
      record({ ...call, earlier: [{ role: 'system', text: 'x' }] }),
    ];
    for (const value of bad) expect(parseRecord(value, 2000)).toBeUndefined();
  });
});

describe('the handoff meter', () => {
  it('turns amber above 75% and red above 90%', () => {
    expect([0, 0.75, 0.76, 0.9, 0.91, 1].map(meterLevel)).toEqual(['ok', 'ok', 'filling', 'filling', 'full', 'full']);
  });
});
