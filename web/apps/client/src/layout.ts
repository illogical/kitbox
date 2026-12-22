// Which of Talk's panels this device keeps open, and how tall the terminal is. Saved in localStorage
// under its own key: the server never needs it. Anything corrupt or missing falls back to defaults.
import { useSyncExternalStore } from 'react';

export const layoutKey = 'kitbox.layout.v1';
// The terminal's height is the owner's to set, within what keeps the stage usable.
export const terminalHeightRange = { min: 120, max: 900 } as const;
export interface Layout {
  // Absent: open unless the screen is phone-sized, like the side panel.
  terminal?: boolean;
  // Absent: open where the side panel fits beside the stage (from 900 px).
  side?: boolean;
  height?: number;
}
const defaults: Layout = {};

// Field by field: a bad value falls back to its default and never takes the others with it.
function valid(value: unknown): Layout {
  const raw = value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
  const { min, max } = terminalHeightRange;
  return {
    ...(typeof raw.terminal === 'boolean' ? { terminal: raw.terminal } : {}),
    ...(typeof raw.side === 'boolean' ? { side: raw.side } : {}),
    ...(Number.isInteger(raw.height) && (raw.height as number) >= min && (raw.height as number) <= max ? { height: raw.height as number } : {}),
  };
}

export function parseLayout(raw: string | null | undefined): Layout {
  if (raw == null) return { ...defaults };
  try { return valid(JSON.parse(raw)); } catch { return { ...defaults }; }
}

type Listener = () => void;
export function createLayoutStore(storage: Pick<Storage, 'getItem' | 'setItem'> | undefined) {
  let current: Layout;
  try { current = parseLayout(storage?.getItem(layoutKey)); } catch { current = { ...defaults }; }
  const listeners = new Set<Listener>();
  return {
    get: () => current,
    set(patch: Partial<Layout>) {
      const next = valid({ ...current, ...patch });
      if (JSON.stringify(next) === JSON.stringify(current)) return;
      current = next;
      try { storage?.setItem(layoutKey, JSON.stringify(current)); } catch { /* kept for this tab only */ }
      for (const listener of listeners) listener();
    },
    subscribe(listener: Listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
export type LayoutStore = ReturnType<typeof createLayoutStore>;

function browserStorage() {
  if (typeof window === 'undefined') return undefined;
  try { return window.localStorage; } catch { return undefined; }
}
export const layout = createLayoutStore(browserStorage());

export function useLayout(store: LayoutStore = layout): [Layout, (patch: Partial<Layout>) => void] {
  const value = useSyncExternalStore(store.subscribe, store.get);
  return [value, store.set];
}

// Phones: the terminal and the side panel share one sheet. The same query is in style.css.
export const sheetQuery = '(max-width: 599.98px), (max-width: 899.98px) and (max-height: 699.98px)';
export const wideQuery = '(min-width: 900px)';
export function useMedia(query: string) {
  return useSyncExternalStore(listener => {
    const list = matchMedia(query);
    list.addEventListener('change', listener);
    return () => list.removeEventListener('change', listener);
  }, () => matchMedia(query).matches);
}
