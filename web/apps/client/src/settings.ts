// Per-device settings in localStorage. The server never needs them, so they are not a cookie and
// never ride on requests. Values are validated field by field: anything unknown, corrupt or missing
// falls back to its default. Other tabs on this origin follow along through the storage event.
import { useSyncExternalStore } from 'react';
import { clientSettingsSchema, defaultClientSettings, statusThemeSchema } from '@kitbox/shared';
import type { ClientSettings, StatusTheme } from '@kitbox/shared';

export const settingsKey = 'kitbox.settings.v1';
export type SettingKey = keyof ClientSettings;
type Listener = () => void;

export function parseSettings(raw: string | null | undefined): ClientSettings {
  if (raw == null) return { ...defaultClientSettings };
  try { return clientSettingsSchema.parse(JSON.parse(raw)); } catch { return { ...defaultClientSettings }; }
}

export interface SettingsStore {
  get(): ClientSettings;
  set<K extends SettingKey>(key: K, value: ClientSettings[K]): void;
  subscribe(listener: Listener): () => void;
}

// storage may be missing or throw (private modes, disabled storage): settings then last for the tab.
export function createSettingsStore(storage: Pick<Storage, 'getItem' | 'setItem'> | undefined, events?: EventTarget): SettingsStore {
  const read = () => { try { return parseSettings(storage?.getItem(settingsKey)); } catch { return { ...defaultClientSettings }; } };
  let current = read();
  const listeners = new Set<Listener>();
  const notify = () => { for (const listener of listeners) listener(); };
  events?.addEventListener('storage', event => {
    const key = (event as StorageEvent).key;
    if (key !== null && key !== settingsKey) return;
    current = read();
    notify();
  });
  return {
    get: () => current,
    set(key, value) {
      const parsed = clientSettingsSchema.parse({ ...current, [key]: value });
      if (parsed[key] !== value || current[key] === value) return;
      current = parsed;
      try { storage?.setItem(settingsKey, JSON.stringify(current)); } catch { /* kept for this tab only */ }
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function browserStorage() {
  if (typeof window === 'undefined') return undefined;
  try { return window.localStorage; } catch { return undefined; }
}
export const settings = createSettingsStore(browserStorage(), typeof window === 'undefined' ? undefined : window);

export function useSetting<K extends SettingKey>(key: K, store: SettingsStore = settings): [ClientSettings[K], (value: ClientSettings[K]) => void] {
  const value = useSyncExternalStore(store.subscribe, () => store.get()[key]);
  return [value, next => store.set(key, next)];
}

// ?theme=<id> shows a theme for one load, without saving it.
export function themeOverride(search: string): StatusTheme | undefined {
  const parsed = statusThemeSchema.safeParse(new URLSearchParams(search).get('theme'));
  return parsed.success ? parsed.data : undefined;
}
