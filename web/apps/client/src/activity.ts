// A terminal-style log of what Hermes was seen doing in this browser tab. Display only: it lives in
// memory, survives End so work can be reviewed between calls, and is gone on reload or tab close.
// It holds call and presence states, request times and outcomes, and the step labels the server
// already bounds. Spoken words, replies and chat text never go in here.
import { createStore } from 'zustand/vanilla';
import { activityLabelMax } from '@kitbox/shared';

export type ActivityKind = 'call' | 'presence' | 'work' | 'step' | 'done' | 'problem';
export interface ActivityLine { key: number; at: number; kind: ActivityKind; text: string }
export interface ActivityState { lines: ActivityLine[]; nextKey: number; trimmed: boolean }

export const activityLimit = 500;
// A step line is a label and a short prefix, so it can never be longer than this.
const lineUnits = activityLabelMax + 80;
export const emptyActivity: ActivityState = { lines: [], nextKey: 1, trimmed: false };

export function addActivity(state: ActivityState, kind: ActivityKind, text: string, at: number): ActivityState {
  const line = { key: state.nextKey, at, kind, text: text.slice(0, lineUnits).replace(/[\ud800-\udbff]$/, '') };
  const lines = [...state.lines, line];
  const over = lines.length - activityLimit;
  return { lines: over > 0 ? lines.slice(over) : lines, nextKey: state.nextKey + 1, trimmed: state.trimmed || over > 0 };
}

export class ActivityLog {
  readonly store = createStore<ActivityState>(() => emptyActivity);

  add(kind: ActivityKind, text: string, at = Date.now()) {
    // A broken view must never reach the call or presence path.
    try { this.store.setState(state => addActivity(state, kind, text, at), true); } catch { /* Shown without it. */ }
  }

  clear() {
    this.store.setState(emptyActivity, true);
  }
}
