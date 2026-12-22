import { expect, it } from 'vitest';
import { createLayoutStore, layoutKey, parseLayout } from './layout';

it('falls back field by field, leaving the screen to decide what was never chosen', () => {
  expect(parseLayout(null)).toEqual({});
  expect(parseLayout('not json')).toEqual({});
  expect(parseLayout(JSON.stringify({ terminal: false, side: 'yes', height: 5 }))).toEqual({ terminal: false });
  expect(parseLayout(JSON.stringify({ terminal: 1, side: false, height: 300 }))).toEqual({ side: false, height: 300 });
});

it('saves changes and survives storage that throws', () => {
  const saved = new Map<string, string>();
  const store = createLayoutStore({ getItem: key => saved.get(key) ?? null, setItem: (key, value) => { saved.set(key, value); } });
  store.set({ side: false, height: 280 });
  expect(JSON.parse(saved.get(layoutKey)!)).toEqual({ side: false, height: 280 });
  const broken = createLayoutStore({ getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } });
  broken.set({ terminal: false });
  expect(broken.get()).toEqual({ terminal: false });
});
