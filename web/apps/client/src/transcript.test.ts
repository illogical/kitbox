import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClientMessage } from '@kitbox/shared';
import { CallController } from './call';
import { LiveVoiceSession } from './live-voice';
import { emptyTranscript, limits, reduceTranscript, segmentGapMs, silentSink, TranscriptLog } from './transcript';
import type { Transcript, TranscriptEvent, TranscriptSink } from './transcript';

const run = (...events: TranscriptEvent[]) => events.reduce(reduceTranscript, emptyTranscript);
const you = (text: string, at = 0) => ({ type: 'fragment', source: 'you', text, at }) as const;
const voice = (text: string, at = 0) => ({ type: 'fragment', source: 'voice', text, at }) as const;
const shape = (log: Transcript) => log.rows.map(({ source, text, state }) => [source, text, state]);

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('transcript rows', () => {
  it('keeps whitespace and repeats across chunks, and splits on speaker or pause', () => {
    expect(shape(run(you(' '), you('Ch'), you('eck'), you(' '), you('check'), voice('Sure.'), voice('Next.', segmentGapMs))))
      .toEqual([['you', 'Check check', 'settled'], ['voice', 'Sure.', 'settled'], ['voice', 'Next.', 'growing']]);
  });

  it('keeps an interrupted reply apart from later output', () => {
    expect(shape(run(voice('The answer is'), { type: 'interrupt' }, voice(' more'))))
      .toEqual([['voice', 'The answer is', 'interrupted'], ['voice', ' more', 'growing']]);
  });

  it('records replies, empty replies and resolved notices', () => {
    const log = run({ type: 'reply', text: 'Two failed.', at: 0 }, { type: 'reply', text: ' ', at: 0 },
      { type: 'notice', text: 'Kit needs approval in Hermes Web.', at: 0, attention: true }, { type: 'resolve' });
    expect(shape(log)).toEqual([['kit', 'Two failed.', 'settled'], ['kit', 'No written reply received', 'unavailable'],
      ['notice', 'Kit needs approval in Hermes Web.', 'settled']]);
    expect(log.rows[2]?.attention).toBe('resolved');
  });

  it('clips without splitting a surrogate pair and marks a possibly shortened reply', () => {
    const long = 'a'.repeat(limits.rowUnits - 1) + '🌎';
    for (const log of [run(you(long)), run({ type: 'reply', text: long, at: 0 })]) {
      expect(log.rows[0]?.text).toBe('a'.repeat(limits.rowUnits - 1));
      expect(log.rows[0]?.clipped).toBe(true);
    }
    expect(run({ type: 'reply', text: 'a'.repeat(limits.rowUnits), at: 0 }).rows[0]?.clipped).toBe(true);
  });

  it('evicts the oldest complete rows within both budgets', () => {
    let log = emptyTranscript;
    for (let i = 0; i <= limits.rows; i++) log = reduceTranscript(log, { type: 'reply', text: `${i}`, at: 0 });
    expect([log.rows.length, log.rows[0]?.text, log.trimmed]).toEqual([limits.rows, '1', true]);
    log = emptyTranscript;
    for (let i = 0; i < 9; i++) log = reduceTranscript(log, { type: 'reply', text: 'x'.repeat(limits.rowUnits - 1), at: 0 });
    expect(log.rows.reduce((sum, row) => sum + row.text.length, 0)).toBeLessThanOrEqual(limits.totalUnits);
    expect(log.trimmed).toBe(true);
  });
});

describe('transcript log', () => {
  it('batches updates, settles a quiet segment and goes dead after clearing', () => {
    vi.useFakeTimers();
    const log = new TranscriptLog();
    const first = log.open();
    const published = vi.fn();
    log.store.subscribe(published);
    first.fragment('voice', 'Hel');
    first.fragment('voice', 'lo');
    expect(published).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(published).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(segmentGapMs);
    expect(log.store.getState().rows[0]?.state).toBe('settled');
    first.fragment('you', 'pending batch');
    log.clear();
    expect(log.store.getState().rows).toEqual([]);
    first.reply('late');
    log.open().fragment('you', 'next call');
    first.fragment('you', 'stale');
    vi.advanceTimersByTime(100);
    expect(log.store.getState().rows.map(row => row.text)).toEqual(['next call']);
    log.setEnabled(false);
    expect(log.store.getState().rows).toEqual([]);
    log.open().reply('disabled');
    vi.advanceTimersByTime(100);
    expect(log.store.getState().rows).toEqual([]);
  });

  it('survives a failing view', () => {
    vi.useFakeTimers();
    const log = new TranscriptLog();
    log.store.subscribe(() => { throw new Error('render failed'); });
    log.open().reply('text');
    expect(() => { vi.advanceTimersByTime(100); log.clear(); }).not.toThrow();
  });
});

async function session(sink: TranscriptSink) {
  const wire: unknown[] = [];
  const sent: ClientMessage[] = [];
  const channel = Object.assign(new EventTarget(), {
    readyState: 'open', bufferedAmount: 0, send: (raw: string) => wire.push(JSON.parse(raw)), close() {},
  });
  const peer = Object.assign(new EventTarget(), { createDataChannel: () => channel, getReceivers: () => [], close() {} });
  vi.stubGlobal('RTCPeerConnection', function () { return peer; });
  const voiceSession = new LiveVoiceSession({ stream: {} as MediaStream, context: {} as AudioContext }, 'call',
    message => { sent.push(message); return true; }, () => {}, () => {}, () => {}, undefined, undefined, sink);
  const event = (payload: object) => channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) }));
  event({ type: 'session.started' });
  event({ type: 'input_transcript.added', item: { text: 'SYNTHETIC-MARKER' } });
  event({ type: 'input_transcript.added', item: { text: ' ' } });
  event({ type: 'input_transcript.added', item: { text: 'question' } });
  event({ type: 'delegation.created', item: { type: 'delegation', target: 'client', id: 'task' } });
  await vi.advanceTimersByTimeAsync(1600);
  event({ type: 'output_transcript.added', item: { text: 'SYNTHETIC-SPOKEN' } });
  await voiceSession.receive({ type: 'live-notice', callId: 'call', requestId: 'task', notice: 'approval' });
  await voiceSession.receive({ type: 'live-notice', callId: 'call', requestId: 'task', notice: 'resolved' });
  await voiceSession.receive({ type: 'live-result', callId: 'call', requestId: 'task', text: 'SYNTHETIC-REPLY' });
  await voiceSession.receive({ type: 'live-result', callId: 'call', requestId: 'task', text: 'duplicate' });
  await vi.advanceTimersByTimeAsync(8000);
  voiceSession.close();
  return { wire, sent };
}

it('records a live call once without changing what is spoken or delegated', async () => {
  vi.useFakeTimers();
  const log = new TranscriptLog();
  const recorded = await session(log.open());
  const plain = await session(silentSink);
  expect(recorded).toEqual(plain);
  expect(shape(log.store.getState())).toEqual([
    ['you', 'SYNTHETIC-MARKER question', 'settled'], ['voice', 'SYNTHETIC-SPOKEN', 'settled'],
    ['notice', 'Kit needs approval in Hermes Web.', 'settled'], ['kit', 'SYNTHETIC-REPLY', 'settled'],
  ]);
  // Spoken words reach Hermes only through the existing delegation path.
  const others = recorded.sent.filter(message => message.type !== 'live-delegate');
  expect(JSON.stringify(others)).not.toContain('SYNTHETIC');
});

it('erases the text when the call ends', async () => {
  vi.useFakeTimers();
  const log = new TranscriptLog();
  const controller = new CallController(() => true, async () => 'chat', async () => ({ dispose() {} }), () => 'id', log);
  await controller.start('grant');
  controller.receive({ type: 'phase', callId: 'id', phase: 'listening' });
  controller.delegate();
  await vi.advanceTimersByTimeAsync(100);
  expect(log.store.getState().rows.length).toBe(2);
  controller.disconnect();
  expect(log.store.getState().rows).toEqual([]);
});

describe('earlier text from a continued chat', () => {
  it('is set once, bounded, kept apart from this call and erased with it', async () => {
    vi.useFakeTimers();
    const log = new TranscriptLog();
    const earlier = Array.from({ length: 25 }, (_, index) => ({ role: index % 2 ? 'kit' : 'you', text: `SYNTHETIC-EARLIER ${index}` }) as const);
    const sent: ClientMessage[] = [];
    const controller = new CallController(message => { sent.push(message); return true; }, async () => 'unused',
      async () => ({ dispose() {} }), () => 'id', log);
    await controller.start('grant', false, false, false, 'H'.repeat(22));
    expect(sent).toEqual([{ type: 'start', resume: 'H'.repeat(22), callId: 'id', quota: false }]);
    controller.receive({ type: 'live-history', callId: 'other', messages: earlier.slice(0, 1) });
    controller.receive({ type: 'live-history', callId: 'id', messages: earlier });
    controller.receive({ type: 'live-history', callId: 'id', messages: [{ role: 'you', text: 'replacement' }] });
    controller.receive({ type: 'phase', callId: 'id', phase: 'listening' });
    controller.delegate();
    await vi.advanceTimersByTimeAsync(100);
    const state = log.store.getState();
    expect(state.earlier).toHaveLength(20);
    expect(state.earlier[0]?.text).toBe('SYNTHETIC-EARLIER 5');
    expect(state.rows.map(row => row.text)).toEqual(['Which fixture tests failed?', 'I’ll check with Kit.']);
    controller.end();
    expect(log.store.getState()).toMatchObject({ rows: [], earlier: [] });
  });

  it('ignores history for a fresh call and explains a refused continuation without restarting', async () => {
    const log = new TranscriptLog();
    const sent: ClientMessage[] = [];
    const create = vi.fn(async () => 'fixture-new');
    const controller = new CallController(message => { sent.push(message); return true; }, create, async () => ({ dispose() {} }), () => 'id', log);
    await controller.start('grant');
    controller.receive({ type: 'live-history', callId: 'id', messages: [{ role: 'kit', text: 'SYNTHETIC-UNASKED' }] });
    expect(log.store.getState().earlier).toEqual([]);
    controller.end();
    await controller.start('grant', false, false, false, 'H'.repeat(22));
    expect(create).toHaveBeenCalledOnce();
    controller.receive({ type: 'error', callId: 'id', code: 'resume_unavailable' });
    expect(controller.state.getState()).toMatchObject({ phase: 'idle', error: 'That conversation can’t be continued here. Open it in Hermes Web.' });
    expect(sent.map(message => message.type)).toEqual(['start', 'end', 'start', 'end']);
  });
});
