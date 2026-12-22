import { describe, expect, it } from 'vitest';
import { commentaryFrames, handoffContext, handoffFraction, handoffLimits, taskIntent } from './live-voice';

describe('GPT-Live subscription protocol', () => {
  it('uses frameless bidi context appends with UTF-8-bounded speakable chunks', () => {
    const text = 'Hello 🌎 '.repeat(150);
    const frames = commentaryFrames(text, 'delegation');
    expect(frames.length).toBeGreaterThan(1);
    expect(frames.map(frame => frame.content[0]!.text).join('')).toBe(text);
    for (const frame of frames) {
      expect(frame).toMatchObject({ type: 'delegation.context.append', delegation_item_id: 'delegation', channel: 'speakable' });
      expect(new TextEncoder().encode(frame.content[0]!.text).length).toBeLessThanOrEqual(500);
    }
    expect(commentaryFrames('Hello')).toEqual([{ type: 'session.context.append', channel: 'speakable',
      content: [{ type: 'input_text', text: 'Hello' }] }]);
  });
  it('distinguishes explicit task cancellation, correction and call end', () => {
    expect(taskIntent('Cancel that.')).toBe('cancel');
    expect(taskIntent('Actually, use Rome.')).toBe('steer');
    expect(taskIntent('Hang up.')).toBe('end');
    expect(taskIntent('Stop. Actually, check Rome.')).toBe('request');
    expect(taskIntent('Can you find a book?')).toBe('request');
  });
});

import { vi } from 'vitest';
import { LiveVoiceSession } from './live-voice';
import type { ClientMessage } from '@kitbox/shared';

it('settles transcript fragments and late delegations, speaks the matching result and stops after hangup', async () => {
  vi.useFakeTimers();
  const wire: object[] = [];
  const sent: ClientMessage[] = [];
  const channel = Object.assign(new EventTarget(), {
    readyState: 'open', bufferedAmount: 0,
    send: (raw: string) => wire.push(JSON.parse(raw)),
    close: vi.fn(),
  });

  const peer = Object.assign(new EventTarget(), {
    createDataChannel: () => channel, createOffer: async () => ({ type: 'offer', sdp: 'v=0\r\n' }),
    localDescription: { type: 'offer', sdp: 'v=0\r\n' }, iceGatheringState: 'complete',
    addTrack: vi.fn(), setLocalDescription: vi.fn(async () => {}),
    setRemoteDescription: vi.fn(async () => {}), getReceivers: () => [], close: vi.fn(),
  });
  vi.stubGlobal('RTCPeerConnection', function () { return peer; });
  const event = (payload: object) => channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) }));
  const lost = vi.fn();
  const phase = vi.fn();
  const voice = new LiveVoiceSession({ stream: { getAudioTracks: () => [] } as unknown as MediaStream, context: {} as AudioContext },
    'call', message => { sent.push(message); return true; }, phase, lost, vi.fn());
  try {
    await voice.start(new AbortController().signal);
    expect(sent[0]).toEqual({ type: 'live-start', callId: 'call', sdp: 'v=0\r\n', progress: true });
    await voice.receive({ type: 'live-answer', callId: 'call', sdp: 'v=0\r\nanswer', greeting: '' });
    event({ type: 'session.started' });
    expect(phase).toHaveBeenLastCalledWith('listening');
    event({ type: 'input_transcript.added', item: { text: 'Check the' } });
    await vi.advanceTimersByTimeAsync(600);
    event({ type: 'input_transcript.added', item: { text: ' time' } });
    await vi.advanceTimersByTimeAsync(1700);
    // The provider may emit its delegation after the transcript's idle settle.
    const delegate = { type: 'delegation.created', item: { type: 'delegation', target: 'client', id: 'task' } };
    event(delegate);
    event(delegate);
    await vi.advanceTimersByTimeAsync(1500);
    expect(sent.filter(message => message.type === 'live-delegate')).toEqual([
      { type: 'live-delegate', callId: 'call', requestId: 'task', text: 'Check the time', context: 'User: Check the\nUser:  time' },
    ]);
    await voice.receive({ type: 'live-result', callId: 'call', requestId: 'other', text: 'wrong result' });
    await voice.receive({ type: 'live-result', callId: 'call', requestId: 'task', text: 'Correct result' });
    expect(wire).toEqual(commentaryFrames('Correct result', 'task'));
    voice.close();
    event({ type: 'input_transcript.added', item: { text: 'Late request' } });
    event({ type: 'delegation.created', item: { type: 'delegation', target: 'client', id: 'late' } });
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent.filter(message => message.type === 'live-delegate')).toHaveLength(1);
    expect(peer.close).toHaveBeenCalledOnce();
    expect(channel.close).toHaveBeenCalledOnce();
    expect(lost).not.toHaveBeenCalled();
  } finally {
    voice.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('distinguishes recognized input and response text from audio detected on the output track', async () => {
  vi.useFakeTimers();
  let level = 0;
  const channel = Object.assign(new EventTarget(), { readyState: 'open', bufferedAmount: 0, send: vi.fn(), close: vi.fn() });
  const peer = Object.assign(new EventTarget(), {
    createDataChannel: () => channel, getReceivers: () => [], close: vi.fn(),
  });
  const track = Object.assign(new EventTarget(), { stop: vi.fn() });
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const output = { connect: vi.fn(), disconnect: vi.fn(), gain: { value: 1 } };
  const analyser = { fftSize: 0, connect: vi.fn(), disconnect: vi.fn(),
    getFloatTimeDomainData: (samples: Float32Array) => samples.fill(level) };
  const context = { state: 'running', destination: {}, createAnalyser: () => analyser,
    createMediaStreamSource: () => source, createGain: () => output };
  vi.stubGlobal('RTCPeerConnection', function () { return peer; });
  vi.stubGlobal('MediaStream', function () { return {}; });
  const diagnostic = vi.fn();
  const lost = vi.fn();
  const notify = vi.fn();
  const replyCue = vi.fn();
  const send = vi.fn((_message: ClientMessage) => true);
  const voice = new LiveVoiceSession({ stream: {} as MediaStream, context: context as unknown as AudioContext },
    'call', send, vi.fn(), lost, notify, diagnostic, replyCue);
  const reports = () => send.mock.calls.map(([message]) => message).filter(message => message.type === 'live-report').map(message => message.event);
  const event = (payload: object) => channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) }));
  try {
    event({ type: 'session.started' });
    event({ type: 'input_transcript.added', item: { text: 'fixture' } });
    event({ type: 'output_transcript.added', item: { text: 'fixture response' } });
    expect(replyCue).toHaveBeenLastCalledWith('generated');
    expect(diagnostic).toHaveBeenCalledWith('input', 'Provider recognized speech.');
    expect(diagnostic).toHaveBeenCalledWith('output', 'Provider generated a response; sound not yet detected.');
    expect(diagnostic).not.toHaveBeenCalledWith('output', expect.stringContaining('Audio detected'));
    peer.dispatchEvent(Object.assign(new Event('track'), { track }));
    expect(source.connect).toHaveBeenCalledWith(analyser);
    expect(analyser.connect).toHaveBeenCalledWith(output);
    expect(output.connect).toHaveBeenCalledWith(context.destination);
    expect(diagnostic).toHaveBeenCalledWith('output', 'Output track connected; sound not yet detected.');
    await vi.advanceTimersByTimeAsync(200);
    expect(voice.readReplyLevel()).toBe(0);
    expect(diagnostic).not.toHaveBeenCalledWith('output', expect.stringContaining('Audio detected'));
    level = 0.02;
    await vi.advanceTimersByTimeAsync(100);
    const quiet = voice.readReplyLevel()!;
    expect(quiet).toBeGreaterThan(0);
    expect(replyCue).toHaveBeenLastCalledWith('none');
    level = 0.1;
    await vi.advanceTimersByTimeAsync(100);
    expect(voice.readReplyLevel()).toBeGreaterThan(quiet);
    expect(diagnostic).toHaveBeenCalledWith('output', 'Audio detected in browser; audible playback not confirmed.');
    expect(reports()).toEqual(['session_started', 'speech_recognized', 'response_generated', 'output_track', 'audio_detected']);
    expect(JSON.stringify(send.mock.calls)).not.toContain('fixture');
    await vi.advanceTimersByTimeAsync(6000);
    expect(reports()).not.toContain('no_audio_after_response');
    event({ type: 'input_transcript.added', item: { text: 'fixture interruption' } });
    expect(voice.readReplyLevel()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(100);
    expect(voice.readReplyLevel()).toBeUndefined();
    event({ type: 'error', error: { code: 'context_injection_incomplete' } });
    expect(notify).toHaveBeenCalledWith('The voice provider reported an incomplete context update. A response may be missing.');
    track.dispatchEvent(new Event('ended'));
    expect(lost).toHaveBeenCalledWith('Voice playback track ended. Start again.');
    context.createAnalyser = () => { throw new Error('private browser error'); };
    peer.dispatchEvent(Object.assign(new Event('track'), { track }));
    expect(lost).toHaveBeenCalledWith('Could not start audio playback. Check your browser audio settings and try again.');
  } finally {
    voice.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
  expect(source.disconnect).toHaveBeenCalled();
  expect(output.disconnect).toHaveBeenCalled();
  expect(voice.readReplyLevel()).toBeUndefined();
});

it('reports when the provider responds but no sound reaches the browser', async () => {
  vi.useFakeTimers();
  const channel = Object.assign(new EventTarget(), { readyState: 'open', bufferedAmount: 0, send: vi.fn(), close: vi.fn() });
  const peer = Object.assign(new EventTarget(), { createDataChannel: () => channel, getReceivers: () => [], close: vi.fn() });
  vi.stubGlobal('RTCPeerConnection', function () { return peer; });
  const diagnostic = vi.fn();
  const replyCue = vi.fn();
  const send = vi.fn((_message: ClientMessage) => true);
  const voice = new LiveVoiceSession({ stream: {} as MediaStream, context: {} as AudioContext },
    'call', send, vi.fn(), vi.fn(), vi.fn(), diagnostic, replyCue);
  try {
    const fragment = () => channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'output_transcript.added', item: { text: 'private reply' } }) }));
    fragment();
    expect(replyCue.mock.calls).toEqual([['generated']]);
    await vi.advanceTimersByTimeAsync(1800);
    fragment();
    expect(replyCue.mock.calls).toEqual([['generated'], ['none']]);
    await vi.advanceTimersByTimeAsync(4200);
    expect(replyCue).toHaveBeenLastCalledWith('no-audio');
    expect(send).toHaveBeenCalledWith({ type: 'live-report', callId: 'call', event: 'no_audio_after_response' });
    expect(diagnostic).toHaveBeenCalledWith('output', 'Provider responded but no sound reached the browser.');
    expect(JSON.stringify(send.mock.calls)).not.toContain('private');
  } finally {
    voice.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('asks to continue a chat only with its opaque handle', async () => {
  const sent: ClientMessage[] = [];
  const channel = Object.assign(new EventTarget(), { readyState: 'open', bufferedAmount: 0, send() {}, close() {} });
  const peer = Object.assign(new EventTarget(), {
    createDataChannel: () => channel, createOffer: async () => ({ type: 'offer', sdp: 'v=0\r\n' }),
    localDescription: { type: 'offer', sdp: 'v=0\r\n' }, iceGatheringState: 'complete',
    addTrack() {}, setLocalDescription: async () => {}, getReceivers: () => [], close() {},
  });
  vi.stubGlobal('RTCPeerConnection', function () { return peer; });
  const voice = new LiveVoiceSession({ stream: { getAudioTracks: () => [] } as unknown as MediaStream, context: {} as AudioContext },
    'call', message => { sent.push(message); return true; }, () => {}, () => {}, () => {});
  try {
    await voice.start(new AbortController().signal, 'H'.repeat(22));
    expect(sent).toEqual([{ type: 'live-start', callId: 'call', sdp: 'v=0\r\n', progress: true, resume: 'H'.repeat(22) }]);
  } finally { voice.close(); vi.unstubAllGlobals(); }
});

describe('handoff window', () => {
  const you = (text: string) => ({ speaker: 'user', text }) as const;
  const kit = (text: string) => ({ speaker: 'assistant', text }) as const;

  it('counts the labelled text that is sent as context, including labels and line breaks', () => {
    const fragments = [you('Check the'), kit('Sure')];
    const context = handoffContext(fragments);
    expect(context).toBe('User: Check the\nVoice: Sure');
    expect(handoffFraction(fragments)).toBeCloseTo(Math.max(context.length / handoffLimits.hermesChars, 2 / handoffLimits.fragments));
    expect(handoffFraction([])).toBe(0);
  });

  it('fills on characters or fragments, whichever bites first, and clamps at full', () => {
    expect(handoffFraction([you('x'.repeat(4494))])).toBeCloseTo(0.75);
    expect(handoffFraction(Array.from({ length: 80 }, () => you('a')))).toBe(0.8);
    expect(handoffFraction([you('x'.repeat(20000))])).toBe(1);
    const many = Array.from({ length: 100 }, (_, index) => you(`fragment ${index}`));
    expect(handoffFraction(many)).toBe(1);
  });

  it('keeps Talk’s own 12,000-unit cut on the context it sends', () => {
    expect(handoffContext([you('x'.repeat(20000))])).toHaveLength(handoffLimits.talkChars);
  });
});
