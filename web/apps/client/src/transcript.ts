// The text of the current call, for display only. It lives in memory, is erased when
// the call ends and never feeds delegation context, presence, diagnostics or storage.
import { createStore } from 'zustand/vanilla';
import type { HistoryMessage } from '@kitbox/shared';

export type RowSource = 'you' | 'voice' | 'kit' | 'notice';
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
}
// earlier: recent text of a continued Hermes chat, read on demand and shown before this call's rows.
export interface Transcript { rows: Row[]; trimmed: boolean; nextKey: number; earlier: HistoryMessage[] }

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
  | { type: 'history'; messages: readonly HistoryMessage[] };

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
    const complete = rows.findIndex(row => row.state !== 'growing');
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
      // Whitespace joins an open row but never starts one.
      if (!event.text.trim()) return state;
      return add(state, { source: event.source, text: clip(event.text, limits.rowUnits), state: 'growing',
        at: event.at, clipped: event.text.length > limits.rowUnits });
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
}

export const silentSink: TranscriptSink = {
  fragment() {}, settle() {}, interrupt() {}, reply() {}, notice() {}, resolve() {}, history() {},
};

export class TranscriptLog {
  readonly store = createStore<Transcript>(() => emptyTranscript);
  private current = emptyTranscript;
  private generation = 0;
  private batch?: ReturnType<typeof setTimeout>;
  private gap?: ReturnType<typeof setTimeout>;

  constructor(private enabled = true) {}

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  // Each call writes through its own sink. A sink goes dead once the log is cleared.
  open(): TranscriptSink {
    this.clear();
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
    };
  }

  clear() {
    this.generation++;
    clearTimeout(this.batch);
    clearTimeout(this.gap);
    this.batch = this.gap = undefined;
    this.current = emptyTranscript;
    if (this.store.getState() !== emptyTranscript) this.publish();
  }

  private publish() {
    this.batch = undefined;
    try { this.store.setState(this.current, true); } catch { /* A broken view must not block End. */ }
  }
}
