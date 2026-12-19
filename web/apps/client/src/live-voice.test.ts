import { describe, expect, it } from 'vitest';
import { commentaryFrames, taskIntent } from './live-voice';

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
    expect(sent[0]).toEqual({ type: 'live-start', callId: 'call', sdp: 'v=0\r\n' });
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
