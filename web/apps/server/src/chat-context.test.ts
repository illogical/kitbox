import { describe, expect, it } from 'vitest';
import { contextOf } from './chat-history.js';

describe('context figures from Hermes', () => {
  it('passes on the numbers and nothing else', () => {
    expect(contextOf({ context_used: 128_000, context_max: 272_000, compressions: 1, context_estimated: false, model: 'm', cost_usd: 3 }))
      .toEqual({ used: 128_000, max: 272_000, compressions: 1 });
    expect(contextOf({ context_used: 300, context_max: 200, context_estimated: true })).toEqual({ used: 200, max: 200, estimated: true });
  });
  it('shows nothing rather than a zero when a figure is missing', () => {
    for (const usage of [undefined, null, 'x', {}, { context_used: 0, context_max: 100 }, { context_used: 5 }, { context_used: -1, context_max: 100 }, { input: 4000 }]) {
      expect(contextOf(usage)).toBeUndefined();
    }
  });
});
