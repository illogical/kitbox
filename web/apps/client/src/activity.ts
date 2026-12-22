// A running log of what Hermes was seen doing from this browser tab, shown in the bottom terminal.
// Display only: it lives in memory, survives End so work can be reviewed between calls, and is gone
// on reload or tab close. It holds presence states, call starts and ends, chat titles and sources,
// and the step labels the server already bounds. Spoken words, replies and chat text never go in here.
//
// A tool call is one line that changes in place: running, then done or failed with its duration.
// Lines with an `id` are updated by that id; the rest are appended.
import { createStore } from 'zustand/vanilla';
import { activityLabelMax } from '@kitbox/shared';
import type { StatusRun, StatusSource } from '@kitbox/shared';
import type { Category } from './status/model';
import { compactDuration } from './status/model';
import type { HermesFeed } from './status/feeds';

export type ActivityKind = 'call' | 'presence' | 'work' | 'step' | 'run' | 'done' | 'problem';
// `unknown`: the line was running when the feed lost sight of it, so how it ended is not known.
export type LineStatus = 'running' | 'done' | 'failed' | 'waiting' | 'unknown';
export interface ActivityLine {
  key: number; at: number; kind: ActivityKind; text: string;
  id?: string; status?: LineStatus; glyph?: Category; endedAt?: number;
  source?: StatusSource; run?: string; helper?: boolean; detail?: string;
}
export type LineFields = Omit<ActivityLine, 'key'>;
export interface ActivityState { lines: ActivityLine[]; nextKey: number; trimmed: boolean }

export const activityLimit = 500;
// A step line is a label and a short prefix, so it can never be longer than this.
const lineUnits = activityLabelMax + 80;
// Chat titles are up to 160 characters; a run line keeps them whole.
const titleUnits = 170;
export const emptyActivity: ActivityState = { lines: [], nextKey: 1, trimmed: false };
// While the session feed has spoken this recently, it is the source of step lines; Talk's own step
// frames would only repeat them.
export const feedFreshMs = 5000;

const cut = (text: string, units: number) => text.slice(0, units).replace(/[\ud800-\udbff]$/, '');
function clean(fields: LineFields): LineFields {
  return { ...fields, text: cut(fields.text, fields.kind === 'run' ? titleUnits : lineUnits),
    ...(fields.detail !== undefined ? { detail: cut(fields.detail, lineUnits) } : {}) };
}

function append(state: ActivityState, fields: LineFields): ActivityState {
  const lines = [...state.lines, { ...clean(fields), key: state.nextKey }];
  const over = lines.length - activityLimit;
  return { lines: over > 0 ? lines.slice(over) : lines, nextKey: state.nextKey + 1, trimmed: state.trimmed || over > 0 };
}

export function addActivity(state: ActivityState, kind: ActivityKind, text: string, at: number): ActivityState {
  return append(state, { kind, text, at });
}

const same = (line: ActivityLine, fields: LineFields) => {
  const next = clean(fields);
  const keys = new Set([...Object.keys(line), ...Object.keys(next)]);
  keys.delete('key');
  return [...keys].every(key => line[key as keyof ActivityLine] === next[key as keyof LineFields]);
};

// Many upserts at once: changed lines are replaced where they stand, new ones appended in time order.
export function upsertActivity(state: ActivityState, updates: LineFields[]): ActivityState {
  const index = new Map<string, number>();
  state.lines.forEach((line, at) => { if (line.id) index.set(line.id, at); });
  let lines: ActivityLine[] | undefined;
  const fresh: LineFields[] = [];
  for (const update of updates) {
    const at = update.id === undefined ? undefined : index.get(update.id);
    if (at === undefined) { fresh.push(update); continue; }
    const line = (lines ?? state.lines)[at]!;
    if (same(line, update)) continue;
    lines ??= [...state.lines];
    lines[at] = { ...clean(update), key: line.key };
  }
  let next = lines ? { ...state, lines } : state;
  for (const update of fresh.sort((a, b) => a.at - b.at)) next = append(next, update);
  return next;
}

// ─── The Hermes session feed as lines ───────────────────────────────────────────────────────────
const sourceWords: Record<StatusSource, string> = { web: 'Hermes Web', discord: 'Discord', cron: 'Cron', talk: 'Talk', desktop: 'Desktop' };
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Every line one run stands for, each with an id that stays the same from snapshot to snapshot.
export function runLines(run: StatusRun): LineFields[] {
  const base = `feed:${run.id}`;
  const shared = { run: base, ...(run.source ? { source: run.source } : {}) };
  const lines: LineFields[] = [{
    id: `${base}:start`, kind: 'run', at: run.startedAt, text: run.title ?? 'A Hermes chat', ...shared,
    ...(run.model ? { detail: run.model } : {}),
  }];
  for (const step of run.steps) lines.push({
    id: `${base}:step:${step.id}`, kind: 'step', at: step.startedAt, text: step.label, status: step.status,
    glyph: step.kind === 'agent' ? 'agent' : step.category, ...(step.endedAt !== undefined ? { endedAt: step.endedAt } : {}), ...shared,
  });
  for (const helper of run.helpers ?? []) lines.push({
    id: `${base}:helper:${helper.id}`, kind: 'step', at: helper.startedAt, text: helper.goal, status: helper.status, glyph: 'agent', helper: true,
    ...(helper.endedAt !== undefined ? { endedAt: helper.endedAt } : {}), ...shared,
  });
  if (run.attention && run.endedAt === undefined) lines.push({
    id: `${base}:attention:${run.attention.since}`, kind: 'step', at: run.attention.since, status: 'waiting', ...shared,
    text: run.attention.kind === 'approval' ? 'Waiting for approval in Hermes Web' : 'Waiting for your answer in Hermes Web',
  });
  if (run.endedAt !== undefined) {
    const outcome = run.outcome ?? 'finished';
    const words = { finished: 'Finished', failed: 'Failed', interrupted: 'Interrupted' }[outcome];
    const failed = run.steps.filter(step => step.status === 'failed').length;
    lines.push({
      id: `${base}:end`, kind: outcome === 'finished' ? 'done' : 'problem', at: run.endedAt, ...shared,
      text: [words, `took ${compactDuration(run.endedAt - run.startedAt)}`, plural(run.steps.length, 'step'),
        failed ? `${failed} failed` : ''].filter(Boolean).join(' · '),
    });
  }
  return lines;
}

// One snapshot of the feed into line updates. A feed line that was running or waiting and that the
// feed no longer describes is settled honestly: a wait ended, a step became unknown, never done.
export function feedUpdates(state: ActivityState, feed: HermesFeed | undefined, now: number): LineFields[] {
  const runs = feed ? [...feed.runs, ...(feed.lastRun && !feed.runs.some(run => run.id === feed.lastRun!.id) ? [feed.lastRun] : [])] : [];
  const updates = runs.flatMap(runLines);
  const described = new Set(updates.map(update => update.id));
  for (const line of state.lines) {
    if (!line.id?.startsWith('feed:') || described.has(line.id)) continue;
    const { key: _key, ...fields } = line;
    if (line.status === 'running') updates.push({ ...fields, status: 'unknown' });
    else if (line.status === 'waiting') updates.push({ ...fields, status: 'done', endedAt: now });
  }
  return updates;
}

export class ActivityLog {
  readonly store = createStore<ActivityState>(() => emptyActivity);
  private feedAt = -Infinity;
  private clearedAt = -Infinity;
  private talkSteps = 0;

  add(kind: ActivityKind, text: string, at = Date.now()) {
    // A broken view must never reach the call or presence path.
    try { this.store.setState(state => addActivity(state, kind, text, at), true); } catch { /* Shown without it. */ }
  }

  upsert(updates: LineFields[]) {
    if (!updates.length) return;
    try { this.store.setState(state => upsertActivity(state, updates), true); } catch { /* Shown without it. */ }
  }

  // The session feed each time it arrives. `live` is false when the control link dropped: what is
  // left is only the ended turns, and anything still running becomes unknown.
  syncFeed(feed: HermesFeed | undefined, now = Date.now(), live = true) {
    if (live && feed) this.feedAt = now;
    try {
      const state = this.store.getState();
      const known = new Set(state.lines.map(line => line.id));
      // Clear empties the log for good: what happened before it is not brought back.
      this.upsert(feedUpdates(state, feed, now).filter(update => known.has(update.id) || update.at >= this.clearedAt));
    } catch { /* Shown without it. */ }
  }

  feedLive(now = Date.now()) { return now - this.feedAt < feedFreshMs; }

  // Talk's own step frames: one line per step, settled in place. Skipped while the feed reports the
  // same work with better detail.
  talkStep(requestId: string, kind: 'tool' | 'agent', label: string, phase: 'start' | 'end', at = Date.now()) {
    if (this.feedLive(at)) return;
    const prefix = `talk:${requestId}:`;
    if (phase === 'start') {
      this.upsert([{ id: `${prefix}${this.talkSteps++}`, kind: 'step', at, text: label, status: 'running', glyph: kind === 'agent' ? 'agent' : 'generic', source: 'talk' }]);
      return;
    }
    const open = this.store.getState().lines.find(line => line.id?.startsWith(prefix) && line.status === 'running' && line.text === cut(label, lineUnits));
    if (open) { const { key: _key, ...fields } = open; this.upsert([{ ...fields, status: 'done', endedAt: at }]); }
  }

  clear(now = Date.now()) {
    this.clearedAt = now;
    this.store.setState(emptyActivity, true);
  }
}
