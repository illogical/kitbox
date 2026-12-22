// The text of the current call, for display only. It never feeds delegation context, presence or
// diagnostics. After End it stays on screen, and the latest call alone may be kept in this
// browser (last-call.ts) until the next call replaces it, the owner clears it or it expires.
import { createStore } from 'zustand/vanilla';
import { activityLabelMax, activityStepLimit } from '@kitbox/shared';
import type { HistoryMessage } from '@kitbox/shared';

export type RowSource = 'you' | 'voice' | 'kit' | 'notice' | 'work';
export type WorkOutcome = 'done' | 'failed' | 'cancelled';
// One Hermes request: when it began, the labelled steps it ran and how it ended. Display only.
export interface WorkStep { kind: 'tool' | 'agent'; label: string; done: boolean }
export interface Work { requestId: string; startedAt: number; endedAt?: number; outcome?: WorkOutcome; steps: WorkStep[] }
export type RowState = 'growing' | 'settled' | 'interrupted' | 'unavailable';
export interface Row {
  key: number;
  source: RowSource;
  text: string;
  state: RowState;
  at: number;
  clipped?: boolean;
  // A notice still waiting on the owner in Hermes Web, or one they have answered.
  attention?: 'pending' | 'resolved';
  work?: Work;
}
// earlier: recent text of a continued Hermes chat, read on demand and shown before this call's rows.
// window: how full the handoff to Kit is (0–1), only for a live call.
// ended: set once the call is over; complete is false for a call saved before it reached End.
export interface Transcript {
  rows: Row[]; trimmed: boolean; nextKey: number; earlier: HistoryMessage[];
  window?: number; ended?: { at: number; complete: boolean };
}

export const limits = { rows: 200, rowUnits: 16_000, totalUnits: 128_000 };
export const segmentGapMs = 4000;
const batchMs = 80;
export const emptyTranscript: Transcript = { rows: [], trimmed: false, nextKey: 1, earlier: [] };
const earlierLimit = 20;

export type TranscriptEvent =
  | { type: 'fragment'; source: 'you' | 'voice'; text: string; at: number }
  | { type: 'reply'; text: string; at: number }
  | { type: 'notice'; text: string; at: number; attention: boolean }
  | { type: 'settle'; source?: 'you' | 'voice' }
  | { type: 'interrupt' }
  | { type: 'resolve' }
  | { type: 'history'; messages: readonly HistoryMessage[] }
  | { type: 'window'; fraction: number }
  | { type: 'work-start'; requestId: string; at: number }
  | { type: 'work-step'; requestId: string; kind: WorkStep['kind']; label: string; phase: 'start' | 'end' }
  | { type: 'work-settle'; requestId: string; outcome: WorkOutcome; at: number };

// Never split a surrogate pair when cutting.
function clip(text: string, units: number) {
  if (text.length <= units) return text;
  const last = text.charCodeAt(units - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? units - 1 : units);
}

function bounded(state: Transcript): Transcript {
  let rows = state.rows;
  let total = rows.reduce((sum, row) => sum + row.text.length, 0);
  let trimmed = state.trimmed;
  while (rows.length > 1 && (rows.length > limits.rows || total > limits.totalUnits)) {
    const complete = rows.findIndex(row => row.state !== 'growing' && (!row.work || row.work.outcome));
    const index = complete < 0 ? 0 : complete;
    total -= rows[index]!.text.length;
    rows = rows.toSpliced(index, 1);
    trimmed = true;
  }
  return rows === state.rows ? state : { ...state, rows, trimmed };
}

const settle = (rows: Row[], source?: RowSource) => rows.map(row =>
  row.state === 'growing' && (!source || row.source === source) ? { ...row, state: 'settled' as const } : row);

function add(state: Transcript, row: Omit<Row, 'key'>): Transcript {
  return bounded({ ...state, rows: [...settle(state.rows), { ...row, key: state.nextKey }], nextKey: state.nextKey + 1 });
}

export function reduceTranscript(state: Transcript, event: TranscriptEvent): Transcript {
  switch (event.type) {
    case 'fragment': {
      const last = state.rows.at(-1);
      if (last?.source === event.source && last.state === 'growing' && event.at - last.at < segmentGapMs) {
        if (last.clipped) return state;
        const text = last.text + event.text;
        const next = { ...last, text: clip(text, limits.rowUnits), at: event.at, clipped: text.length > limits.rowUnits };
        return bounded({ ...state, rows: state.rows.with(-1, next) });
      }
      // Whitespace or lone punctuation joins an open row but never starts one, and a new row never
      // starts with a space.
      if (!/[\p{L}\p{N}]/u.test(event.text)) return state;
      const text = event.text.trimStart();
      return add(state, { source: event.source, text: clip(text, limits.rowUnits), state: 'growing',
        at: event.at, clipped: text.length > limits.rowUnits });
    }
    case 'reply': {
      if (!event.text.trim()) return add(state, { source: 'kit', text: 'No written reply received', state: 'unavailable', at: event.at });
      // The server may already have cut a long reply at the same length, mid-pair.
      const text = clip(event.text, limits.rowUnits).replace(/[\ud800-\udbff]$/, '');
      return add(state, { source: 'kit', text, state: 'settled', at: event.at, clipped: event.text.length >= limits.rowUnits });
    }
    case 'notice':
      return add(state, { source: 'notice', text: event.text, state: 'settled', at: event.at,
        ...(event.attention ? { attention: 'pending' as const } : {}) });
    case 'settle':
      return { ...state, rows: settle(state.rows, event.source) };
    case 'interrupt': {
      const index = state.rows.findLastIndex(row => row.source === 'voice');
      if (index < 0 || state.rows[index]!.state === 'interrupted') return state;
      return { ...state, rows: state.rows.with(index, { ...state.rows[index]!, state: 'interrupted' }) };
    }
    case 'resolve':
      return { ...state, rows: state.rows.map(row => row.attention === 'pending' ? { ...row, attention: 'resolved' as const } : row) };
    case 'work-start':
      if (state.rows.some(row => row.work?.requestId === event.requestId)) return state;
      return add(state, { source: 'work', text: '', state: 'settled', at: event.at, work: { requestId: event.requestId, startedAt: event.at, steps: [] } });
    case 'work-step': {
      const index = state.rows.findLastIndex(row => row.work?.requestId === event.requestId && !row.work.outcome);
      if (index < 0) return state;
      const work = state.rows[index]!.work!;
      const label = clip(event.label, activityLabelMax);
      let steps = work.steps;
      if (event.phase === 'start') {
        if (steps.length >= activityStepLimit) return state;
        steps = [...steps, { kind: event.kind, label, done: false }];
      } else {
        const open = steps.findLastIndex(step => !step.done && step.kind === event.kind && step.label === label);
        if (open < 0) return state;
        steps = steps.with(open, { ...steps[open]!, done: true });
      }
      return { ...state, rows: state.rows.with(index, { ...state.rows[index]!, work: { ...work, steps } }) };
    }
    case 'work-settle': {
      const index = state.rows.findLastIndex(row => row.work?.requestId === event.requestId && !row.work.outcome);
      if (index < 0) return state;
      const work = state.rows[index]!.work!;
      const settled: Work = { ...work, outcome: event.outcome, endedAt: event.at, steps: work.steps.map(step => ({ ...step, done: true })) };
      return { ...state, rows: state.rows.with(index, { ...state.rows[index]!, work: settled, at: event.at }) };
    }
    case 'window': {
      // Whole percents, so the meter re-renders rarely. It never empties during a call.
      const fraction = Math.round(Math.min(1, Math.max(0, event.fraction)) * 100) / 100;
      return fraction === state.window ? state : { ...state, window: fraction };
    }
    case 'history':
      // Set once per call; a repeat cannot replace or grow it.
      if (state.earlier.length || !event.messages.length) return state;
      return { ...state, earlier: event.messages.slice(-earlierLimit).map(({ role, text }) => ({ role, text: clip(text, 4000) })) };
  }
}

export interface TranscriptSink {
  fragment(source: 'you' | 'voice', text: string): void;
  settle(source: 'you' | 'voice'): void;
  interrupt(): void;
  reply(text: string): void;
  notice(text: string, attention?: boolean): void;
  resolve(): void;
  history(messages: readonly HistoryMessage[]): void;
  window(fraction: number): void;
  workStart(requestId: string): void;
  workStep(requestId: string, kind: WorkStep['kind'], label: string, phase: 'start' | 'end'): void;
  workSettle(requestId: string, outcome: WorkOutcome): void;
}

export const silentSink: TranscriptSink = {
  fragment() {}, settle() {}, interrupt() {}, reply() {}, notice() {}, resolve() {}, history() {}, window() {},
  workStart() {}, workStep() {}, workSettle() {},
};

export class TranscriptLog {
  readonly store = createStore<Transcript>(() => emptyTranscript);
  private current = emptyTranscript;
  private generation = 0;
  private batch?: ReturnType<typeof setTimeout>;
  private gap?: ReturnType<typeof setTimeout>;
  private live = false;
  // The previous call, kept while a new one has no rows yet, so a call that never got going
  // does not erase the one before it.
  private previous?: Transcript;
  // Called with the call to keep in this browser: at End, and as a checkpoint while it runs.
  onRetain?: (transcript: Transcript) => void;

  constructor(private enabled = true) {}

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  // Each call writes through its own sink. A sink goes dead once the log is cleared.
  open(): TranscriptSink {
    const previous = this.current.ended ? this.current : this.previous;
    this.clear();
    this.previous = previous;
    this.live = true;
    const generation = this.generation;
    const apply = (event: TranscriptEvent) => {
      if (!this.enabled || generation !== this.generation) return;
      // Display failures must never reach the media or control path.
      try {
        this.current = reduceTranscript(this.current, event);
        this.batch ??= setTimeout(() => this.publish(), batchMs);
        if (event.type === 'fragment') {
          clearTimeout(this.gap);
          this.gap = setTimeout(() => apply({ type: 'settle' }), segmentGapMs);
        }
      } catch { /* The conversation continues without its text. */ }
    };
    return {
      fragment: (source, text) => apply({ type: 'fragment', source, text, at: Date.now() }),
      settle: source => apply({ type: 'settle', source }),
      interrupt: () => apply({ type: 'interrupt' }),
      reply: text => apply({ type: 'reply', text, at: Date.now() }),
      notice: (text, attention = false) => apply({ type: 'notice', text, at: Date.now(), attention }),
      resolve: () => apply({ type: 'resolve' }),
      history: messages => apply({ type: 'history', messages }),
      window: fraction => apply({ type: 'window', fraction }),
      workStart: requestId => apply({ type: 'work-start', requestId, at: Date.now() }),
      workStep: (requestId, kind, label, phase) => apply({ type: 'work-step', requestId, kind, label, phase }),
      workSettle: (requestId, outcome) => apply({ type: 'work-settle', requestId, outcome, at: Date.now() }),
    };
  }

  clear() {
    this.stop();
    this.previous = undefined;
    this.current = emptyTranscript;
    if (this.store.getState() !== emptyTranscript) this.publish();
  }

  private stop() {
    this.generation++;
    this.live = false;
    clearTimeout(this.batch);
    clearTimeout(this.gap);
    this.batch = this.gap = undefined;
  }

  // The call is over: its sink goes dead and its rows stay as they are, marked ended. A call with
  // no rows leaves the previous call in place instead.
  freeze() {
    if (!this.live) return;
    this.stop();
    try {
      const rows = this.current.rows;
      if (!rows.length) this.current = this.previous ?? emptyTranscript;
      else this.current = { ...this.current, rows: settle(rows), ended: { at: Date.now(), complete: true } };
      this.previous = undefined;
      this.publish();
      if (rows.length) this.onRetain?.(this.current);
    } catch { /* A broken view must not block End. */ }
  }

  // A copy of the running call for storage, in case the tab is discarded before End.
  checkpoint() {
    if (!this.live || !this.current.rows.length) return;
    try { this.onRetain?.({ ...this.current, rows: settle(this.current.rows), ended: { at: Date.now(), complete: false } }); }
    catch { /* Storage is best effort. */ }
  }

  // A call kept from an earlier visit. Never replaces a call in progress or one already shown.
  restore(transcript: Transcript) {
    if (!this.enabled || this.live || this.current.rows.length || !transcript.ended) return;
    this.current = transcript;
    this.publish();
  }

  private publish() {
    this.batch = undefined;
    try { this.store.setState(this.current, true); } catch { /* A broken view must not block End. */ }
  }
}
