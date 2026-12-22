import { describe, expect, it } from 'vitest';
import { createSettingsStore, parseSettings, settingsKey, themeOverride } from './settings';

function memory(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[settingsKey, initial]]);
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

describe('settings', () => {
  it('defaults to Bento with the screen kept awake', () => {
    expect(parseSettings(null)).toEqual({ statusTheme: 'bento', keepAwake: true });
    expect(createSettingsStore(undefined).get()).toEqual({ statusTheme: 'bento', keepAwake: true });
  });

  it('falls back field by field on corrupt or unknown values', () => {
    expect(parseSettings('not json')).toEqual({ statusTheme: 'bento', keepAwake: true });
    expect(parseSettings('[1,2]')).toEqual({ statusTheme: 'bento', keepAwake: true });
    expect(parseSettings('{"statusTheme":"orbit","keepAwake":false}')).toEqual({ statusTheme: 'bento', keepAwake: false });
    expect(parseSettings('{"statusTheme":"swimlanes","keepAwake":"yes","extra":1}')).toEqual({ statusTheme: 'swimlanes', keepAwake: true });
  });

  it('persists a change, ignores invalid ones and notifies subscribers', () => {
    const storage = memory();
    const store = createSettingsStore(storage);
    let calls = 0;
    store.subscribe(() => calls++);
    store.set('statusTheme', 'flight-log');
    expect(JSON.parse(storage.data.get(settingsKey)!)).toEqual({ statusTheme: 'flight-log', keepAwake: true });
    store.set('statusTheme', 'flight-log');
    store.set('statusTheme', 'orbit' as never);
    expect(store.get().statusTheme).toBe('flight-log');
    expect(calls).toBe(1);
    expect(createSettingsStore(storage).get().statusTheme).toBe('flight-log');
  });

  it('survives storage that throws', () => {
    const store = createSettingsStore({ getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } });
    expect(store.get().statusTheme).toBe('bento');
    store.set('keepAwake', false);
    expect(store.get().keepAwake).toBe(false);
  });

  it('follows other tabs through the storage event', () => {
    const storage = memory('{"statusTheme":"bento","keepAwake":true}');
    const events = new EventTarget();
    const store = createSettingsStore(storage, events);
    let calls = 0;
    store.subscribe(() => calls++);
    storage.data.set(settingsKey, '{"statusTheme":"swimlanes","keepAwake":true}');
    events.dispatchEvent(Object.assign(new Event('storage'), { key: 'other' }));
    expect(store.get().statusTheme).toBe('bento');
    events.dispatchEvent(Object.assign(new Event('storage'), { key: settingsKey }));
    expect(store.get().statusTheme).toBe('swimlanes');
    expect(calls).toBe(1);
  });

  it('falls back to Bento from the retired Observatory theme, keeping the other settings', () => {
    const store = createSettingsStore(memory('{"statusTheme":"observatory","keepAwake":false}'), new EventTarget());
    expect(store.get()).toEqual({ statusTheme: 'bento', keepAwake: false });
    expect(themeOverride('?theme=observatory')).toBeUndefined();
  });

  it('reads a one-load ?theme= override and ignores unknown ones', () => {
    expect(themeOverride('?theme=swimlanes')).toBe('swimlanes');
    expect(themeOverride('?scenario=tour&theme=flight-log')).toBe('flight-log');
    expect(themeOverride('?theme=orbit')).toBeUndefined();
    expect(themeOverride('')).toBeUndefined();
  });
});
