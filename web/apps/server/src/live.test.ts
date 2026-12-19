import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type { ServerMessage } from '@kitbox/shared';
import { createLiveCalls } from './live.js';
import type { HermesGateway, HermesVoice } from './hermes.js';

function fixture() {
  const profileHome = '/fixture/kit';
  const messages: { socket: WebSocket; message: ServerMessage }[] = [];
  const first = {} as WebSocket;
  const other = {} as WebSocket;
  const admission = Promise.withResolvers<Record<string, unknown>>();
  let event: (frame: Record<string, unknown>) => void = () => {};
  const request = vi.fn<HermesGateway['request']>((method) => {
    if (method === 'session.create') return Promise.resolve({ session_id: 'new-hermes-chat', running: false, pending: [], prompts: [] });
    if (method === 'prompt.submit') return admission.promise;
    return Promise.resolve({ status: 'queued' });
  });
  const close = vi.fn();
  const log = vi.fn();
  const hermes: HermesVoice = {
    profileHome, connect: vi.fn(async (_signal, handler) => { event = handler; return { request, close }; }),
    negotiate: vi.fn(async () => ({ sdp: 'v=0\r\nfixture-answer\r\n', greeting: 'Hello' })),
  };
  const live = createLiveCalls(hermes, (socket, message) => messages.push({ socket, message }), log);
  const start = () => live.command(first, { type: 'live-start', callId: 'first', sdp: 'v=0\r\nfixture-offer\r\n', progress: true });
  const delegate = () => live.command(first, { type: 'live-delegate', callId: 'first', requestId: 'task',
    text: 'Check the time', context: 'User: Check the time' });
  const ready = async () => { start(); await expect.poll(() => messages.some(item => item.message.type === 'live-answer')).toBe(true); };
  const receipt = () => admission.resolve({ admission_id: 'admission', ref: { session_id: 'new-hermes-chat', profile_id: profileHome },
    status: 'started', execution_generation: 2 });
  const finish = (session_id = 'new-hermes-chat', admission_id = 'admission') => event({
    type: 'message.complete', session_id, admission_id, execution_generation: 2, payload: { outcome: 'completed', text: 'Actual fixture answer' },
  });
  return { first, other, messages, live, request, close, start, delegate, ready, receipt, finish, hermes, log };
}

describe('live voice reservation and canonical delegation', () => {
  it('reserves before setup, creates one new session, and forwards only the matching result, including a fast completion', async () => {
    const f = fixture();
    f.start();
    f.live.command(f.other, { type: 'live-start', callId: 'other', sdp: 'v=0\r\n' });
    expect(f.messages).toContainEqual({ socket: f.other, message: { type: 'error', callId: 'other', code: 'busy' } });
    await expect.poll(() => f.messages.some(item => item.message.type === 'live-answer')).toBe(true);
    expect(f.hermes.negotiate).toHaveBeenCalledWith('v=0\r\nfixture-offer\r\n', expect.any(AbortSignal));
    f.delegate();
    f.delegate();
    f.finish('foreign-chat');
    f.finish('new-hermes-chat', 'foreign-admission');
    f.finish();
    f.receipt();
    await expect.poll(() => f.messages.filter(item => item.message.type === 'live-result')).toEqual([
      { socket: f.first, message: { type: 'live-result', callId: 'first', requestId: 'task', text: 'Actual fixture answer' } },
    ]);
    expect(f.request.mock.calls.filter(([method]) => method === 'prompt.submit')).toEqual([
      ['prompt.submit', { session_id: 'new-hermes-chat', submission_id: expect.any(String), text: 'Check the time',
        voice_context: 'User: Check the time', surface: 'voice-live' }],
    ]);
    f.live.release(f.first);
    expect(f.close).toHaveBeenCalledOnce();
    expect(f.messages.map(item => item.message)).toContainEqual({ type: 'live-progress', callId: 'first', stage: 'request_accepted' });
    expect(f.log.mock.calls.map(([entry]) => entry.event)).toContain('settled');
    expect(JSON.stringify(f.log.mock.calls)).not.toMatch(/first|task|admission|Check the time|fixture-answer/);
  });

  it('scopes steering and cancellation to the admitted turn and releases on end without cancelling work', async () => {
    const f = fixture();
    await f.ready();
    f.delegate();
    f.live.command(f.other, { type: 'live-cancel', callId: 'first', requestId: 'task' });
    f.live.command(f.first, { type: 'live-steer', callId: 'first', requestId: 'task', text: 'Actually tomorrow' });
    f.receipt();
    await expect.poll(() => f.request.mock.calls).toContainEqual(['session.steer', {
      session_id: 'new-hermes-chat', execution_generation: 2, text: 'Actually tomorrow',
    }]);
    await expect.poll(() => f.messages.some(item => item.message.type === 'live-notice')).toBe(true);
    f.live.command(f.first, { type: 'live-cancel', callId: 'first', requestId: 'task' });
    await expect.poll(() => f.request.mock.calls).toContainEqual(['prompt.cancel', {
      session_id: 'new-hermes-chat', admission_id: 'admission',
    }]);
    f.live.command(f.first, { type: 'end', callId: 'first' });
    f.finish();
    expect(f.close).toHaveBeenCalledOnce();
    expect(f.messages.some(item => item.message.type === 'live-result')).toBe(false);
    expect(f.request.mock.calls.filter(([method]) => method === 'prompt.cancel')).toHaveLength(1);
  });

  it('disposes a late gateway after hangup without creating a session', async () => {
    const f = fixture();
    const connection = Promise.withResolvers<HermesGateway>();
    vi.mocked(f.hermes.connect).mockReturnValue(connection.promise);
    f.start();
    f.live.release(f.first);
    connection.resolve({ request: f.request, close: f.close });
    await expect.poll(() => f.close).toHaveBeenCalledOnce();
    expect(f.request).not.toHaveBeenCalled();
    expect(f.hermes.negotiate).not.toHaveBeenCalled();
  });

  it('records only the failure category and setup stage, never the underlying error or input', async () => {
    const f = fixture();
    vi.mocked(f.hermes.negotiate).mockRejectedValue(new Error('private SDP or provider response'));
    f.start();
    await expect.poll(() => f.messages.some(item => item.message.type === 'error')).toBe(true);
    expect(f.log).toHaveBeenCalledWith(expect.objectContaining({
      component: 'voice', event: 'failed', stage: 'negotiating', category: 'hermes_unavailable', elapsed_ms: expect.any(Number),
    }));
    expect(JSON.stringify(f.log.mock.calls)).not.toMatch(/private|SDP|provider response|first|fixture-offer/);
    expect(f.close).toHaveBeenCalledOnce();
  });

  it('does not send new progress messages to clients that did not opt in', async () => {
    const f = fixture();
    f.live.command(f.first, { type: 'live-start', callId: 'older-client', sdp: 'v=0\r\n' });
    await expect.poll(() => f.messages.some(item => item.message.type === 'live-answer')).toBe(true);
    expect(f.messages.some(item => item.message.type === 'live-progress')).toBe(false);
    f.live.release(f.first);
  });

  it('logs bounded browser milestones for the active call only, without content', async () => {
    const f = fixture();
    f.start();
    await expect.poll(() => f.messages.some(item => item.message.type === 'live-answer')).toBe(true);
    f.live.command(f.first, { type: 'live-report', callId: 'other-call', event: 'audio_detected' });
    f.live.command(f.first, { type: 'live-report', callId: 'first', event: 'no_audio_after_response' });
    expect(f.log).toHaveBeenCalledWith(expect.objectContaining({
      component: 'voice', event: 'client', client_event: 'no_audio_after_response', stage: 'ready', elapsed_ms: expect.any(Number),
    }));
    expect(f.log.mock.calls.filter(([entry]) => entry.client_event === 'audio_detected')).toHaveLength(0);
    for (let index = 0; index < 100; index++) f.live.command(f.first, { type: 'live-report', callId: 'first', event: 'request_sent' });
    expect(f.log.mock.calls.length).toBeLessThanOrEqual(40);
    f.live.release(f.first);
  });
});
