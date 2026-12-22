import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type { ServerMessage } from '@kitbox/shared';
import { createConversationHandles, handleLifetimeMs } from './conversations.js';
import { GatewayRefusal } from './hermes.js';
import { createLiveCalls } from './live.js';
import { createTalkRuns } from './talk-run.js';
import type { TalkRuns } from './talk-run.js';
import type { HermesGateway, HermesVoice } from './hermes.js';

const priorMessages = [
  { role: 'user', content: 'SYNTHETIC-PRIOR-QUESTION about the fixture garden', timestamp: 1, message_id: 'm1' },
  { role: 'assistant', content: '', tool_calls: [{ id: 'call' }] },
  { role: 'tool', content: 'SYNTHETIC-TOOL-OUTPUT secret arguments' },
  { role: 'assistant', content: [{ type: 'text', text: 'SYNTHETIC-PRIOR-ANSWER: plant the fixture tulips.' }] },
  { role: 'system', content: 'SYNTHETIC-SYSTEM-PROMPT' },
];
const idleSnapshot = { session_id: 'prior-hermes-chat', subscription_id: 'fixture-subscription', running: false, pending: [], prompts: [],
  execution_generation: 4, messages: priorMessages, info: { client: null } };

function fixture(snapshot: Record<string, unknown> | Error = idleSnapshot, now = () => Date.now(), talk?: TalkRuns) {
  const profileHome = '/fixture/kit';
  const messages: { socket: WebSocket; message: ServerMessage }[] = [];
  const first = {} as WebSocket;
  const other = {} as WebSocket;
  const admission = Promise.withResolvers<Record<string, unknown>>();
  let event: (frame: Record<string, unknown>) => void = () => {};
  const request = vi.fn<HermesGateway['request']>((method) => {
    if (method === 'session.create') return Promise.resolve({ session_id: 'new-hermes-chat', running: false, pending: [], prompts: [] });
    if (method === 'session.resume') return snapshot instanceof Error ? Promise.reject(snapshot) : Promise.resolve(snapshot);
    if (method === 'session.detach') return Promise.resolve({ detached: true });
    if (method === 'session.close') return Promise.resolve({ closed: true });
    if (method === 'prompt.submit') return admission.promise;
    return Promise.resolve({ status: 'queued' });
  });
  const close = vi.fn();
  const log = vi.fn();
  const hermes: HermesVoice = {
    profileHome, connect: vi.fn(async (_signal, handler) => { event = handler; return { request, close }; }),
    negotiate: vi.fn(async () => ({ sdp: 'v=0\r\nfixture-answer\r\n', greeting: 'Hello' })),
  };
  const handles = createConversationHandles(now);
  const live = createLiveCalls(hermes, (socket, message) => messages.push({ socket, message }), log, handles, talk);
  const start = (activity = false) => live.command(first, { type: 'live-start', callId: 'first', sdp: 'v=0\r\nfixture-offer\r\n', progress: true,
    ...(activity ? { activity: true as const } : {}) });
  const emit = (frame: Record<string, unknown>) => event(frame);
  const delegate = () => live.command(first, { type: 'live-delegate', callId: 'first', requestId: 'task',
    text: 'Check the time', context: 'User: Check the time' });
  const ready = async (activity = false) => { start(activity); await expect.poll(() => messages.some(item => item.message.type === 'live-answer')).toBe(true); };
  const receipt = () => admission.resolve({ admission_id: 'admission', ref: { session_id: 'new-hermes-chat', profile_id: profileHome },
    status: 'started', execution_generation: 2 });
  const finish = (session_id = 'new-hermes-chat', admission_id = 'admission') => event({
    type: 'message.complete', session_id, admission_id, execution_generation: 2, payload: { outcome: 'completed', text: 'Actual fixture answer' },
  });
  const resume = (handle: string) => live.command(first, { type: 'live-start', callId: 'first', sdp: 'v=0\r\nfixture-offer\r\n',
    progress: true, resume: handle });
  const methods = () => request.mock.calls.map(([method]) => method);
  return { first, other, messages, live, request, close, start, delegate, ready, receipt, finish, hermes, log, handles, resume, methods, emit };
}

describe('live voice reservation and canonical delegation', () => {
  it('reserves before setup, creates one new session, and forwards only the matching result, including a fast completion', async () => {
    const f = fixture();
    f.start();
    f.live.command(f.other, { type: 'live-start', callId: 'other', sdp: 'v=0\r\n' });
    expect(f.messages).toContainEqual({ socket: f.other, message: { type: 'error', callId: 'other', code: 'busy' } });
    await expect.poll(() => f.messages.some(item => item.message.type === 'live-answer')).toBe(true);
    expect(f.hermes.negotiate).toHaveBeenCalledWith('v=0\r\nfixture-offer\r\n', expect.any(AbortSignal), []);
    expect(f.methods()).toEqual([]);
    f.delegate();
    f.delegate();
    // The chat is created on the first request; its completion can still beat the submit receipt.
    await expect.poll(() => f.methods()).toContain('prompt.submit');
    f.finish('foreign-chat');
    f.finish('new-hermes-chat', 'foreign-admission');
    f.finish();
    f.receipt();
    await expect.poll(() => f.messages.filter(item => item.message.type === 'live-result')).toEqual([
      { socket: f.first, message: { type: 'live-result', callId: 'first', requestId: 'task', text: 'Actual fixture answer' } },
    ]);
    expect(f.request.mock.calls.filter(([method]) => method === 'session.create')).toEqual([
      ['session.create', { request_id: expect.any(String), source: 'gui', client: { name: 'kitbox-talk', kind: 'webapp' } }],
    ]);
    expect(f.methods().slice(0, 2)).toEqual(['session.create', 'prompt.submit']);
    expect(f.request.mock.calls.filter(([method]) => method === 'prompt.submit')).toEqual([
      ['prompt.submit', { session_id: 'new-hermes-chat', submission_id: expect.any(String), text: 'Check the time',
        voice_context: 'User: Check the time', surface: 'voice-live' }],
    ]);
    f.live.release(f.first);
    // Talk's own finished chat is closed so Hermes lists it at once instead of after its orphan reap.
    expect(f.request).toHaveBeenLastCalledWith('session.close', { session_id: 'new-hermes-chat' });
    await expect.poll(() => f.close).toHaveBeenCalledOnce();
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
    // A request still running is never closed under; Hermes reaps that chat later.
    expect(f.methods()).not.toContain('session.close');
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

  it('creates no Hermes chat for a call with no request', async () => {
    const f = fixture();
    await f.ready();
    f.live.command(f.first, { type: 'end', callId: 'first' });
    expect(f.methods()).toEqual([]);
    expect(f.close).toHaveBeenCalledOnce();
  });
});

describe('continuing a prior chat', () => {
  it('resumes by handle, seeds bounded user and assistant text, never creates, and detaches on end', async () => {
    const f = fixture();
    const handle = f.handles.chat('prior-hermes-chat', '/fixture/kit');
    f.resume(handle);
    await expect.poll(() => f.messages.some(item => item.message.type === 'live-answer')).toBe(true);
    expect(f.request).toHaveBeenCalledWith('session.resume', { session_id: 'prior-hermes-chat' });
    const voiceHistory = vi.mocked(f.hermes.negotiate).mock.calls[0]![2];
    expect(voiceHistory).toEqual([
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'SYNTHETIC-PRIOR-QUESTION about the fixture garden' }] },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'SYNTHETIC-PRIOR-ANSWER: plant the fixture tulips.' }] },
    ]);
    const shown = f.messages.map(item => item.message);
    expect(shown).toContainEqual({ type: 'live-history', callId: 'first', messages: [
      { role: 'you', text: 'SYNTHETIC-PRIOR-QUESTION about the fixture garden' },
      { role: 'kit', text: 'SYNTHETIC-PRIOR-ANSWER: plant the fixture tulips.' },
    ] });
    expect(shown.findIndex(message => message.type === 'live-history')).toBeLessThan(shown.findIndex(message => message.type === 'live-answer'));
    expect(shown.find(message => message.type === 'live-answer')).toMatchObject({ greeting: 'Continuing your earlier conversation. Hello' });
    expect(JSON.stringify(shown)).not.toMatch(/SYNTHETIC-(TOOL|SYSTEM)|fixture-subscription|prior-hermes-chat/);
    f.delegate();
    await expect.poll(() => f.methods()).toContain('prompt.submit');
    expect(f.request).toHaveBeenCalledWith('prompt.submit', expect.objectContaining({ session_id: 'prior-hermes-chat' }));
    expect(f.methods()).not.toContain('session.create');
    f.live.command(f.first, { type: 'end', callId: 'first' });
    expect(f.request).toHaveBeenLastCalledWith('session.detach', { session_id: 'prior-hermes-chat', subscription_id: 'fixture-subscription' });
    await expect.poll(() => f.close).toHaveBeenCalledOnce();
    expect(JSON.stringify(f.log.mock.calls)).not.toMatch(/SYNTHETIC|prior-hermes-chat|fixture-subscription|first/);
  });

  it('closes a continued chat Talk created once it is detached and idle, but only detaches others', async () => {
    const own = fixture({ ...idleSnapshot, info: { client: { name: 'kitbox-talk' } } });
    own.resume(own.handles.chat('prior-hermes-chat', '/fixture/kit'));
    await expect.poll(() => own.messages.some(item => item.message.type === 'live-answer')).toBe(true);
    own.live.command(own.first, { type: 'end', callId: 'first' });
    await expect.poll(() => own.methods()).toEqual(['session.resume', 'session.detach', 'session.close']);
    expect(own.request).toHaveBeenLastCalledWith('session.close', { session_id: 'prior-hermes-chat' });

    const other = fixture();
    other.resume(other.handles.chat('prior-hermes-chat', '/fixture/kit'));
    await expect.poll(() => other.messages.some(item => item.message.type === 'live-answer')).toBe(true);
    other.live.command(other.first, { type: 'end', callId: 'first' });
    await expect.poll(() => other.close).toHaveBeenCalledOnce();
    expect(other.methods()).not.toContain('session.close');
  });

  for (const [name, snapshot] of [
    ['running', { ...idleSnapshot, running: true }],
    ['pending work', { ...idleSnapshot, pending: [{ admission_id: 'queued' }] }],
    ['open prompts', { ...idleSnapshot, prompts: [{ id: 'approval' }] }],
  ] as const) {
    it(`refuses a chat with ${name}, detaches, and starts no new chat or voice session`, async () => {
      const f = fixture(snapshot);
      f.resume(f.handles.chat('prior-hermes-chat', '/fixture/kit'));
      await expect.poll(() => f.messages.map(item => item.message)).toContainEqual({ type: 'error', callId: 'first', code: 'resume_unavailable' });
      expect(f.methods()).toEqual(['session.resume', 'session.detach']);
      expect(f.hermes.negotiate).not.toHaveBeenCalled();
      expect(f.messages.some(item => item.message.type === 'live-history')).toBe(false);
      await expect.poll(() => f.close).toHaveBeenCalledOnce();
    });
  }

  it('maps a not-found or permission refusal to resume_unavailable, with no fallback', async () => {
    const f = fixture(new GatewayRefusal());
    f.resume(f.handles.chat('deleted-hermes-chat', '/fixture/kit'));
    await expect.poll(() => f.messages.map(item => item.message)).toContainEqual({ type: 'error', callId: 'first', code: 'resume_unavailable' });
    expect(f.methods()).toEqual(['session.resume']);
    expect(f.hermes.negotiate).not.toHaveBeenCalled();
    expect(f.log).toHaveBeenCalledWith(expect.objectContaining({ event: 'failed', category: 'resume_unavailable' }));
  });

  it('rejects unknown, reused, other-profile and expired handles before connecting', async () => {
    let clock = 1_000_000;
    const f = fixture(idleSnapshot, () => clock);
    const reused = f.handles.chat('prior-hermes-chat', '/fixture/kit');
    expect(f.handles.takeChat(reused, '/fixture/kit')).toBe('prior-hermes-chat');
    const foreign = f.handles.chat('prior-hermes-chat', '/fixture/other-profile');
    const cursor = f.handles.cursor('hermes-cursor', '/fixture/kit');
    const expired = f.handles.chat('prior-hermes-chat', '/fixture/kit');
    clock += handleLifetimeMs;
    for (const handle of ['A'.repeat(22), reused, foreign, cursor, expired]) {
      f.messages.length = 0;
      f.resume(handle);
      expect(f.messages.map(item => item.message)).toEqual([{ type: 'error', callId: 'first', code: 'resume_unavailable' }]);
    }
    expect(f.hermes.connect).not.toHaveBeenCalled();
    expect(f.log).not.toHaveBeenCalled();
  });

  it('does not consume the handle when another call is active', async () => {
    const f = fixture();
    f.start();
    const handle = f.handles.chat('prior-hermes-chat', '/fixture/kit');
    f.live.command(f.other, { type: 'live-start', callId: 'other', sdp: 'v=0\r\n', resume: handle });
    expect(f.messages).toContainEqual({ socket: f.other, message: { type: 'error', callId: 'other', code: 'busy' } });
    expect(f.handles.takeChat(handle, '/fixture/kit')).toBe('prior-hermes-chat');
    f.live.release(f.first);
  });
});

describe('work notes', () => {
  const hostile = ['SYNTHETIC-ARGS', 'SYNTHETIC-PREVIEW', 'SYNTHETIC-CONTEXT', 'SYNTHETIC-RESULT', 'SYNTHETIC-SUMMARY',
    'SYNTHETIC-REASONING', 'SYNTHETIC-INTERIM', 'SYNTHETIC-GOAL', 'SYNTHETIC-LABEL-PREVIEW', 'SYNTHETIC-DIFF'];
  const base = { session_id: 'new-hermes-chat', admission_id: 'admission', execution_generation: 2 };
  const tool = (type: string, id: string, payload: Record<string, unknown> = {}, frame: Record<string, unknown> = {}) => ({
    type, ...base, ...frame, payload: { tool_id: id, name: 'search_files', args: { secret: 'SYNTHETIC-ARGS' }, args_text: 'SYNTHETIC-ARGS',
      preview: 'SYNTHETIC-PREVIEW', context: 'SYNTHETIC-CONTEXT', result: 'SYNTHETIC-RESULT', summary: 'SYNTHETIC-SUMMARY',
      result_text: 'SYNTHETIC-RESULT', inline_diff: 'SYNTHETIC-DIFF', reasoning: 'SYNTHETIC-REASONING', ...payload },
  });
  const activity = (f: ReturnType<typeof fixture>) => f.messages.map(item => item.message).filter(message => message.type === 'live-activity');
  async function admitted(opts: { activity?: boolean } = {}) {
    const f = fixture();
    await f.ready(opts.activity ?? true);
    f.delegate();
    f.receipt();
    await expect.poll(() => f.messages.some(item => item.message.type === 'live-progress' && item.message.stage === 'request_accepted')).toBe(true);
    return f;
  }

  it('forwards labels only, never arguments, previews, context, results, reasoning or interim text', async () => {
    const f = await admitted();
    f.emit(tool('tool.start', 't1', { labels: [{ kind: 'connector', app: 'Mail', action: 'Search', emoji: 'x', text: 'Search mail', name: 'mail', preview: 'SYNTHETIC-LABEL-PREVIEW' }] }));
    f.emit(tool('tool.complete', 't1', { labels: [{ text: 'Search mail', preview: 'SYNTHETIC-LABEL-PREVIEW' }] }));
    f.emit({ type: 'subagent.start', ...base, payload: { goal: 'SYNTHETIC-GOAL', subagent_id: 's1', summary: 'SYNTHETIC-SUMMARY', text: 'SYNTHETIC-INTERIM' } });
    f.emit({ type: 'subagent.complete', ...base, payload: { goal: 'SYNTHETIC-GOAL', subagent_id: 's1', summary: 'SYNTHETIC-SUMMARY' } });
    f.emit({ type: 'message.interim', ...base, payload: { text: 'SYNTHETIC-INTERIM' } });
    f.emit({ type: 'reasoning.delta', ...base, payload: { text: 'SYNTHETIC-REASONING' } });
    expect(activity(f)).toEqual([
      { type: 'live-activity', callId: 'first', requestId: 'task', kind: 'tool', label: 'Search mail', phase: 'start' },
      { type: 'live-activity', callId: 'first', requestId: 'task', kind: 'tool', label: 'Search mail', phase: 'end' },
      { type: 'live-activity', callId: 'first', requestId: 'task', kind: 'agent', label: 'Helper agent', phase: 'start' },
      { type: 'live-activity', callId: 'first', requestId: 'task', kind: 'agent', label: 'Helper agent', phase: 'end' },
    ]);
    const text = JSON.stringify([f.messages.map(item => item.message), f.log.mock.calls]);
    for (const marker of hostile) expect(text).not.toContain(marker);
  });

  it('builds labels from a sanitized tool name or a generic phrase and bounds them to 60 characters', async () => {
    const f = await admitted();
    f.emit(tool('tool.start', 'a'));
    f.emit(tool('tool.start', 'b', { name: 'Bad Name; rm -rf SYNTHETIC-ARGS', labels: [] }));
    f.emit(tool('tool.start', 'c', { labels: [{ text: ` \u0007\n${'x'.repeat(100)}\u202e` }] }));
    f.emit(tool('tool.start', 'd', { labels: [{ text: '🌎'.repeat(40) }] }));
    const labels = activity(f).map(message => message.label);
    expect(labels.slice(0, 2)).toEqual(['search files', 'a tool']);
    expect(labels[2]).toBe('x'.repeat(60));
    expect(labels[3]!.length).toBeLessThanOrEqual(60);
    expect(labels[3]).not.toMatch(/[\ud800-\udbff]$/);
    expect(JSON.stringify(labels)).not.toContain('SYNTHETIC-ARGS');
  });

  it('caps a request at 50 steps and only closes steps it opened', async () => {
    const f = await admitted();
    for (let index = 0; index < 80; index++) f.emit(tool('tool.start', `id-${index}`, { name: `tool_${index}` }));
    for (let index = 0; index < 80; index++) f.emit(tool('tool.complete', `id-${index}`, { name: `tool_${index}` }));
    f.emit(tool('tool.complete', 'never-started'));
    const messages = activity(f);
    expect(messages.filter(message => message.phase === 'start')).toHaveLength(50);
    expect(messages.filter(message => message.phase === 'end')).toHaveLength(50);
    expect(messages.at(-1)).toMatchObject({ label: 'tool 49', phase: 'end' });
  });

  it('coalesces a burst of the same step within 500 ms', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const f = await admitted();
      f.emit(tool('tool.start', 'one'));
      f.emit(tool('tool.start', 'two'));
      vi.advanceTimersByTime(600);
      f.emit(tool('tool.start', 'three'));
      f.emit(tool('tool.complete', 'two'));
      expect(activity(f).map(message => `${message.phase}:${message.label}`)).toEqual(['start:search files', 'start:search files']);
    } finally { vi.useRealTimers(); }
  });

  it('ignores events from another session, admission or generation', async () => {
    const f = await admitted();
    f.emit(tool('tool.start', 'x1', {}, { session_id: 'foreign-chat' }));
    f.emit(tool('tool.start', 'x2', {}, { admission_id: 'foreign-admission' }));
    f.emit(tool('tool.start', 'x3', {}, { execution_generation: 9 }));
    f.emit({ ...tool('tool.start', 'x4'), admission_id: undefined });
    expect(activity(f)).toEqual([]);
    f.emit(tool('tool.start', 'ok'));
    expect(activity(f)).toHaveLength(1);
  });

  it('replays steps that arrive before the submit receipt, but only for the admitted request', async () => {
    const f = fixture();
    await f.ready(true);
    f.delegate();
    await expect.poll(() => f.methods()).toContain('prompt.submit');
    f.emit(tool('tool.start', 'early'));
    f.emit(tool('tool.start', 'other', {}, { admission_id: 'foreign-admission' }));
    expect(activity(f)).toEqual([]);
    f.receipt();
    await expect.poll(() => activity(f)).toHaveLength(1);
  });

  it('sends nothing to a client that did not opt in, and stops after the request settles', async () => {
    const quiet = await admitted({ activity: false });
    quiet.emit(tool('tool.start', 't1'));
    expect(activity(quiet)).toEqual([]);
    const f = await admitted();
    f.finish();
    f.emit(tool('tool.start', 'late'));
    expect(activity(f)).toEqual([]);
  });
});

describe('the Status relay for Talk’s own calls', () => {
  const base = { session_id: 'new-hermes-chat', admission_id: 'admission', execution_generation: 2 };
  const hostile = ['SYNTHETIC-ARGS', 'SYNTHETIC-PREVIEW', 'SYNTHETIC-CONTEXT', 'SYNTHETIC-RESULT', 'SYNTHETIC-SUMMARY', 'SYNTHETIC-REASONING', 'SYNTHETIC-GOAL', 'SYNTHETIC-ANSWER', 'SYNTHETIC-TOOL-ID'];
  const tool = (type: string, id: string, payload: Record<string, unknown> = {}) => ({
    type, ...base, payload: { tool_id: id, name: 'read_file', args: { secret: 'SYNTHETIC-ARGS' }, preview: 'SYNTHETIC-PREVIEW',
      context: 'SYNTHETIC-CONTEXT', result: 'SYNTHETIC-RESULT', summary: 'SYNTHETIC-SUMMARY', reasoning: 'SYNTHETIC-REASONING', ...payload },
  });
  async function relayed(activity = false) {
    let clock = 1_000_000;
    const published: unknown[] = [];
    const talk = createTalkRuns(message => published.push(message), () => clock);
    const f = fixture(idleSnapshot, () => Date.now(), talk);
    await f.ready(activity);
    f.delegate();
    f.receipt();
    await expect.poll(() => f.messages.some(item => item.message.type === 'live-progress' && item.message.stage === 'request_accepted')).toBe(true);
    return { f, talk, published, tick: (ms: number) => { clock += ms; } };
  }

  it('relays labels, categories, times and the outcome, even when the call did not ask for work notes', async () => {
    const { f, talk, published, tick } = await relayed(false);
    f.emit(tool('tool.start', 'SYNTHETIC-TOOL-ID-1', { labels: [{ text: 'Read docs/TASKS.md' }] }));
    tick(3000);
    f.emit(tool('tool.complete', 'SYNTHETIC-TOOL-ID-1'));
    f.emit(tool('tool.start', 'SYNTHETIC-TOOL-ID-2', { name: 'terminal', labels: [{ text: 'Run pnpm test' }] }));
    tick(4000);
    f.emit({ type: 'subagent.start', ...base, payload: { goal: 'SYNTHETIC-GOAL', subagent_id: 'h1' } });
    tick(2000);
    expect(talk.message()).toMatchObject({ type: 'talk-status', now: 1_009_000, run: { id: 't1', startedAt: 1_000_000, source: 'talk', steps: [
      { id: 's1', category: 'file', kind: 'tool', label: 'Read docs/TASKS.md', startedAt: 1_000_000, endedAt: 1_003_000, status: 'done' },
      { id: 's2', category: 'run', kind: 'tool', label: 'Run pnpm test', startedAt: 1_003_000, status: 'running' },
      { id: 's3', category: 'generic', kind: 'agent', label: 'Helper agent', startedAt: 1_007_000, status: 'running' },
    ] } });
    f.finish();
    const message = talk.message();
    expect(message.run).toMatchObject({ endedAt: 1_009_000, outcome: 'finished' });
    expect(message.run?.steps.map(step => step.status)).toEqual(['done', 'done', 'done']);
    // The call itself was never told about the steps, but the owner's sockets were.
    expect(f.messages.some(item => item.message.type === 'live-activity')).toBe(false);
    const text = JSON.stringify([published, f.messages.map(item => item.message), f.log.mock.calls]);
    for (const marker of hostile) expect(text).not.toContain(marker);
  });

  it('maps cancelled and failed requests to interrupted and failed, and an errored tool to a failed step', async () => {
    const cancelled = await relayed();
    cancelled.f.emit(tool('tool.start', 't1'));
    cancelled.f.emit(tool('tool.complete', 't1', { is_error: true }));
    cancelled.f.emit(tool('tool.start', 't2', { name: 'terminal' }));
    cancelled.f.emit({ type: 'message.complete', ...base, payload: { outcome: 'cancelled' } });
    const run = cancelled.talk.message().run!;
    expect(run.outcome).toBe('interrupted');
    expect(run.steps.map(step => step.status)).toEqual(['failed', 'failed']);
    const failed = await relayed();
    failed.f.emit({ type: 'message.complete', ...base, payload: { outcome: 'error' } });
    expect(failed.talk.message().run?.outcome).toBe('failed');
  });

  it('tracks an open approval or question, and clears it when settled', async () => {
    const { f, talk, tick } = await relayed();
    f.emit({ type: 'approval.request', ...base, payload: { text: 'SYNTHETIC-ANSWER' } });
    tick(1500);
    expect(talk.message().run?.attention).toEqual({ kind: 'approval', since: 1_000_000 });
    f.emit({ type: 'approval.settled', ...base, payload: {} });
    expect(talk.message().run?.attention).toBeUndefined();
    f.emit({ type: 'clarify.request', ...base, payload: {} });
    expect(talk.message().run?.attention).toMatchObject({ kind: 'clarify' });
  });

  it('claims no outcome when the call ends while the request is still running', async () => {
    const { f, talk, published } = await relayed();
    f.emit(tool('tool.start', 't1'));
    expect(talk.message().run?.endedAt).toBeUndefined();
    f.live.release(f.first);
    expect(talk.message().run).toBeUndefined();
    expect(published.at(-1)).toMatchObject({ type: 'talk-status' });
    expect(JSON.stringify(published.at(-1))).not.toContain('"run"');
  });

  it('keeps the settled request after the call ends, until the next one begins', async () => {
    const { f, talk } = await relayed();
    f.emit(tool('tool.start', 't1'));
    f.finish();
    f.live.release(f.first);
    expect(talk.message().run).toMatchObject({ id: 't1', outcome: 'finished' });
  });
});
