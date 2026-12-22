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
      .toEqual([['voice', 'The answer is', 'interrupted'], ['voice', 'more', 'growing']]);
  });

  it('never starts a row with a space or with punctuation alone', () => {
    expect(shape(run(you(' Please run it'), voice(' Got it'), { type: 'work-start', requestId: 'r', at: 0 }, voice('.'), voice(' …'))))
      .toEqual([['you', 'Please run it', 'settled'], ['voice', 'Got it', 'settled'], ['work', '', 'settled']]);
    // Punctuation still joins an open row.
    expect(shape(run(voice('Done'), voice('.')))).toEqual([['voice', 'Done.', 'growing']]);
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

async function session(sink: TranscriptSink, activity = false) {
  const wire: unknown[] = [];
  const sent: ClientMessage[] = [];
  const channel = Object.assign(new EventTarget(), {
    readyState: 'open', bufferedAmount: 0, send: (raw: string) => wire.push(JSON.parse(raw)), close() {},
  });
  const peer = Object.assign(new EventTarget(), { createDataChannel: () => channel, getReceivers: () => [], close() {},
    addTrack() {}, createOffer: async () => ({ type: 'offer', sdp: 'v=0\r\n' }), setLocalDescription: async () => {},
    localDescription: { type: 'offer', sdp: 'v=0\r\n' }, iceGatheringState: 'complete' });
  vi.stubGlobal('RTCPeerConnection', function () { return peer; });
  const voiceSession = new LiveVoiceSession({ stream: { getAudioTracks: () => [] } as unknown as MediaStream, context: {} as AudioContext }, 'call',
    message => { sent.push(message); return true; }, () => {}, () => {}, () => {}, undefined, undefined, sink);
  const event = (payload: object) => channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) }));
  await voiceSession.start(new AbortController().signal, undefined, activity);
  event({ type: 'session.started' });
  event({ type: 'input_transcript.added', item: { text: 'SYNTHETIC-MARKER' } });
  event({ type: 'input_transcript.added', item: { text: ' ' } });
  event({ type: 'input_transcript.added', item: { text: 'question' } });
  event({ type: 'delegation.created', item: { type: 'delegation', target: 'client', id: 'task' } });
  await vi.advanceTimersByTimeAsync(1600);
  event({ type: 'output_transcript.added', item: { text: 'SYNTHETIC-SPOKEN' } });
  // Work notes for this request and for another one. The second must never show.
  const step = (requestId: string, label: string, phase: 'start' | 'end') =>
    voiceSession.receive({ type: 'live-activity', callId: 'call', requestId, kind: 'tool', label, phase });
  await step('task', 'SYNTHETIC-STEP', 'start');
  await step('other-task', 'SYNTHETIC-OTHER', 'start');
  await step('task', 'SYNTHETIC-STEP', 'end');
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
    ['you', 'SYNTHETIC-MARKER question', 'settled'], ['work', '', 'settled'], ['voice', 'SYNTHETIC-SPOKEN', 'settled'],
    ['notice', 'Kit needs approval in Hermes Web.', 'settled'], ['kit', 'SYNTHETIC-REPLY', 'settled'],
  ]);
  // Spoken words reach Hermes only through the existing delegation path.
  const others = recorded.sent.filter(message => message.type !== 'live-delegate');
  expect(JSON.stringify(others)).not.toContain('SYNTHETIC');
});

it('keeps the text after the call ends, marked ended, until the next call replaces it', async () => {
  vi.useFakeTimers();
  const log = new TranscriptLog();
  const retained: Transcript[] = [];
  log.onRetain = transcript => retained.push(transcript);
  let id = 0;
  const controller = new CallController(() => true, async () => 'chat', async () => ({ dispose() {} }), () => `id${++id}`, log);
  await controller.start('grant');
  controller.receive({ type: 'phase', callId: 'id1', phase: 'listening' });
  controller.delegate();
  await vi.advanceTimersByTimeAsync(100);
  expect(log.store.getState().rows.length).toBe(2);
  controller.disconnect();
  const ended = log.store.getState();
  expect(ended.rows.map(row => [row.text, row.state])).toEqual([['Which fixture tests failed?', 'settled'], ['I’ll check with Kit.', 'settled']]);
  expect(ended.ended).toMatchObject({ complete: true });
  expect(retained).toEqual([ended]);
  // A repeated End, or the page hiding after it, leaves the ended call alone.
  controller.end();
  expect(log.store.getState()).toBe(ended);
  // A call that never says anything keeps the previous one.
  await controller.start('grant');
  expect(log.store.getState().rows).toEqual([]);
  controller.end();
  expect(log.store.getState()).toEqual(ended);
  expect(retained).toHaveLength(1);
  // A call with text replaces it.
  await controller.start('grant');
  controller.receive({ type: 'phase', callId: 'id4', phase: 'listening' });
  controller.delegate();
  await vi.advanceTimersByTimeAsync(100);
  controller.end();
  expect(retained).toHaveLength(2);
  expect(log.store.getState().ended!.at).toBeGreaterThanOrEqual(ended.ended!.at);
});

describe('the ended call', () => {
  it('stops its sink, keeps work steps and lets a running request read as unknown', async () => {
    vi.useFakeTimers();
    const log = new TranscriptLog();
    const sink = log.open();
    sink.fragment('you', 'Check the build');
    sink.workStart('r1');
    sink.workStep('r1', 'tool', 'terminal', 'start');
    sink.window(0.42);
    log.freeze();
    sink.fragment('you', 'late text');
    sink.workSettle('r1', 'done');
    await vi.advanceTimersByTimeAsync(200);
    const state = log.store.getState();
    expect(state.rows.map(row => row.source)).toEqual(['you', 'work']);
    expect(state.rows[1]!.work!.outcome).toBeUndefined();
    expect(state.rows[1]!.work!.steps).toEqual([{ kind: 'tool', label: 'terminal', done: false }]);
    expect(state.window).toBe(0.42);
    expect(state.rows.every(row => row.state !== 'growing')).toBe(true);
  });

  it('checkpoints a running call as not complete, without changing what is shown', () => {
    const log = new TranscriptLog();
    const retained: Transcript[] = [];
    log.onRetain = transcript => retained.push(transcript);
    log.checkpoint();
    const sink = log.open();
    log.checkpoint();
    expect(retained).toEqual([]);
    sink.reply('Done');
    log.checkpoint();
    expect(retained[0]).toMatchObject({ ended: { complete: false }, rows: [{ text: 'Done' }] });
    expect(log.store.getState().ended).toBeUndefined();
  });

  it('restores a kept call only when nothing else is shown', () => {
    const kept: Transcript = { ...emptyTranscript, rows: [{ key: 1, source: 'kit', text: 'Kept', state: 'settled', at: 1 }], nextKey: 2, ended: { at: 1, complete: true } };
    const log = new TranscriptLog();
    log.restore({ ...kept, ended: undefined });
    expect(log.store.getState().rows).toEqual([]);
    const sink = log.open();
    log.restore(kept);
    expect(log.store.getState().rows).toEqual([]);
    sink.reply('Live');
    log.freeze();
    log.restore(kept);
    expect(log.store.getState().rows[0]!.text).toBe('Live');
    log.clear();
    log.restore(kept);
    expect(log.store.getState()).toBe(kept);
    const off = new TranscriptLog(false);
    off.restore(kept);
    expect(off.store.getState().rows).toEqual([]);
  });

  it('rounds the handoff window to whole percents and clamps it', () => {
    const state = run({ type: 'window', fraction: 0.004 }, { type: 'window', fraction: 0.756 }, { type: 'window', fraction: 3 });
    expect(state.window).toBe(1);
    const same = run({ type: 'window', fraction: 0.761 });
    expect(reduceTranscript(same, { type: 'window', fraction: 0.759 })).toBe(same);
  });
});

describe('earlier text from a continued chat', () => {
  it('is set once, bounded, kept apart from this call and cleared with it', async () => {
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
    expect(log.store.getState().earlier).toHaveLength(20);
    log.clear();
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

describe('work notes in the call text', () => {
  it('sends identical speech frames and delegation context with activity on and off', async () => {
    vi.useFakeTimers();
    const log = new TranscriptLog();
    const on = await session(log.open(), true);
    const off = await session(silentSink, false);
    expect(on.wire).toEqual(off.wire);
    // Only the opt-in flag on live-start may differ; every other message is identical.
    expect(on.sent[0]).toEqual({ ...off.sent[0], activity: true });
    expect(on.sent.slice(1)).toEqual(off.sent.slice(1));
    expect(on.sent.filter(message => message.type === 'live-delegate')).toHaveLength(1);
    // Step labels never reach the voice or the delegation context.
    expect(JSON.stringify([on.wire, on.sent])).not.toMatch(/SYNTHETIC-(STEP|OTHER)/);
  });

  it('shows one settled row per request with its steps, and ignores steps of another request', async () => {
    vi.useFakeTimers();
    const log = new TranscriptLog();
    await session(log.open(), true);
    const rows = log.store.getState().rows.filter(row => row.work);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.work).toMatchObject({ requestId: 'task', outcome: 'done', steps: [{ kind: 'tool', label: 'SYNTHETIC-STEP', done: true }] });
    expect(JSON.stringify(log.store.getState())).not.toContain('SYNTHETIC-OTHER');
  });

  it('keeps the row, with its times and outcome but no steps, when activity is off', async () => {
    vi.useFakeTimers();
    const log = new TranscriptLog();
    await session(log.open(), false);
    const work = log.store.getState().rows.find(row => row.work)!.work!;
    expect(work).toMatchObject({ requestId: 'task', outcome: 'done', steps: [] });
    expect(work.endedAt).toBeGreaterThanOrEqual(work.startedAt);
  });

  it('settles as failed or cancelled and then ignores late steps', async () => {
    const start = (requestId: string) => run({ type: 'work-start', requestId, at: 1000 });
    for (const outcome of ['failed', 'cancelled'] as const) {
      let log = start('r');
      log = reduceTranscript(log, { type: 'work-step', requestId: 'r', kind: 'agent', label: 'Helper agent', phase: 'start' });
      log = reduceTranscript(log, { type: 'work-settle', requestId: 'r', outcome, at: 73_000 });
      log = reduceTranscript(log, { type: 'work-step', requestId: 'r', kind: 'tool', label: 'late', phase: 'start' });
      expect(log.rows).toHaveLength(1);
      expect(log.rows[0]!.work).toMatchObject({ outcome, endedAt: 73_000, steps: [{ label: 'Helper agent', done: true }] });
    }
  });

  it('caps steps at 50, ignores an end with no open step and never adds a second row for a request', () => {
    let log = run({ type: 'work-start', requestId: 'r', at: 0 }, { type: 'work-start', requestId: 'r', at: 5 });
    for (let index = 0; index < 70; index++) log = reduceTranscript(log, { type: 'work-step', requestId: 'r', kind: 'tool', label: `s${index}`, phase: 'start' });
    log = reduceTranscript(log, { type: 'work-step', requestId: 'r', kind: 'tool', label: 'unknown', phase: 'end' });
    expect(log.rows).toHaveLength(1);
    expect(log.rows[0]!.work!.steps).toHaveLength(50);
    expect(log.rows[0]!.work!.steps.every(step => !step.done)).toBe(true);
  });

  it('never evicts a request that is still running', () => {
    let log = run({ type: 'work-start', requestId: 'r', at: 0 });
    for (let i = 0; i <= limits.rows + 5; i++) log = reduceTranscript(log, { type: 'reply', text: `${i}`, at: 0 });
    expect(log.rows.some(row => row.work?.requestId === 'r')).toBe(true);
    expect(log.rows.length).toBeLessThanOrEqual(limits.rows);
  });

  it('drives the call status even when the text log is off: steps, a 20-second success, a kept failure and End', async () => {
    vi.useFakeTimers();
    const log = new TranscriptLog(false);
    const controller = new CallController(() => true, async () => 'chat', async () => ({ dispose() {} }), () => 'id', log, false);
    await controller.start('grant');
    controller.receive({ type: 'phase', callId: 'id', phase: 'listening' });
    const sink = controller['workSink'](controller['text']!, 'id');
    const work = () => controller.state.getState().work;
    expect(work()).toBeUndefined();
    sink.workStart('r');
    sink.workStep('r', 'tool', 'Search notes', 'start');
    sink.workStep('other', 'tool', 'Never counted', 'start');
    expect(work()).toMatchObject({ requestId: 'r', steps: [{ label: 'Search notes', done: false }] });
    sink.workSettle('r', 'done');
    expect(work()).toMatchObject({ outcome: 'done', steps: [{ done: true }] });
    vi.advanceTimersByTime(19_999);
    expect(work()?.outcome).toBe('done');
    vi.advanceTimersByTime(1);
    expect(work()).toBeUndefined();
    // A newer request replaces a success at once, and its expiry timer cannot clear the newer one.
    sink.workStart('a');
    sink.workSettle('a', 'done');
    sink.workStart('b');
    expect(work()).toMatchObject({ requestId: 'b' });
    vi.advanceTimersByTime(30_000);
    expect(work()).toMatchObject({ requestId: 'b' });
    sink.workSettle('b', 'failed');
    vi.advanceTimersByTime(60_000);
    expect(work()).toMatchObject({ requestId: 'b', outcome: 'failed' });
    expect(log.store.getState().rows).toEqual([]);
    sink.workStart('r2');
    controller.end();
    expect(work()).toBeUndefined();
    // A sink from the ended call can no longer start the status.
    sink.workStart('late');
    expect(work()).toBeUndefined();
  });

  it('says so when the call is lost while Kit is still working', async () => {
    const controller = new CallController(() => true, async () => 'chat', async () => ({ dispose() {} }), () => 'id', new TranscriptLog(false), false);
    await controller.start('grant');
    controller['workSink'](controller['text']!, 'id').workStart('r');
    controller.disconnect();
    expect(controller.state.getState().error).toMatch(/Control connection lost.*Kit was still working; check Hermes Web/);
  });
});
