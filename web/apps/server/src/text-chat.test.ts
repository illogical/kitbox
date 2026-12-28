import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { chatServerMessageSchema } from '@kitbox/shared';
import type { ChatEntry, ChatServerMessage } from '@kitbox/shared';
import { createSealer, historyEntries } from './chat-history.js';
import { createConversationHandles } from './conversations.js';
import type { HermesGateway, HermesVoice } from './hermes.js';
import { createTextChats } from './text-chat.js';

type Frame = Record<string, unknown>;
const profile = '/fixture/kit';
const key = Buffer.alloc(32, 3);
const base: Frame = { session_id: 'real-hermes-id', subscription_id: 'sub', running: false, pending: [], prompts: [], message_count: 2, replay_epoch: 'e', last_sequence: 0,
  info: { source: 'local', title: 'Fixture title', client: null }, display_messages: [
    { role: 'user', text: 'PRIVATE-QUESTION', timestamp: 10, row_id: 1 }, { role: 'assistant', text: 'PRIVATE-ANSWER', timestamp: 12, row_id: 2 }] };

function fixture(options: { snapshot?: Frame; submit?: () => Promise<Frame>; inCall?: boolean; since?: Frame; receipt?: Frame } = {}) {
  let snapshot = options.snapshot ?? base;
  const sent: { socket: WebSocket; message: ChatServerMessage }[] = [];
  const events: ((frame: Frame) => void)[] = [];
  const losses: (() => void)[] = [];
  const submitted = Promise.withResolvers<Frame>();
  const receipt = { admission_id: 'adm', ref: { session_id: 'real-hermes-id', profile_id: profile }, status: 'started' };
  const request = vi.fn<HermesGateway['request']>(async (method, _params) => {
    if (method === 'session.create') return { session_id: 'real-hermes-id', subscription_id: 'sub', running: false, message_count: 0, pending: [], prompts: [] };
    if (method === 'session.resume') return structuredClone(snapshot);
    if (method === 'session.events.since') return options.since ?? { events: [], snapshot_required: true };
    if (method === 'prompt.submit') return options.submit ? options.submit() : submitted.promise;
    if (method === 'prompt.receipt') return options.receipt ?? {};
    return {};
  });
  const close = vi.fn();
  const hermes: HermesVoice = { profileHome: profile, sealKey: key, negotiate: vi.fn(),
    connect: vi.fn(async (_signal, event, lost) => { events.push(event); losses.push(lost); return { request, close }; }) };
  const log = vi.fn();
  const chats = createTextChats(hermes, (socket, message) => sent.push({ socket, message: chatServerMessageSchema.parse(structuredClone(message)) }),
    { handles: createConversationHandles(), log, lingerMs: 5, delays: [1, 1], inCall: () => options.inCall === true });
  const page = {} as WebSocket;
  const chatId = randomUUID();
  const ref = createSealer(key, profile).seal('real-hermes-id');
  let seq = 0;
  const emit = (type: string, payload: Frame = {}, extra: Frame = {}) => events.at(-1)!({ type, session_id: 'real-hermes-id', admission_id: 'adm', seq: ++seq, replay_epoch: 'e', payload, ...extra });
  const of = <T extends ChatServerMessage['type']>(type: T, socket = page) => sent.filter(item => item.socket === socket && item.message.type === type).map(item => item.message as Extract<ChatServerMessage, { type: T }>);
  // What a page shows: entries upserted by id, as the client does.
  function shown(socket = page) {
    let entries: ChatEntry[] = [];
    for (const { socket: to, message } of sent) {
      if (to !== socket) continue;
      if (message.type === 'chat-opened') entries = structuredClone(message.entries);
      if (message.type === 'chat-entry') { const at = entries.findIndex(entry => entry.id === message.entry.id); if (at < 0) entries.push(message.entry); else entries[at] = message.entry; }
      if (message.type === 'chat-delta') { const entry = entries.find(item => item.id === message.id); if (entry?.kind === 'kit') entry.text = entry.text.slice(0, message.offset) + message.text; else entries.push({ kind: 'kit', id: message.id, text: message.text }); }
    }
    return entries.map(entry => entry.kind === 'step' ? `${entry.label}:${entry.status}` : entry.kind === 'notice' ? entry.notice : `${entry.kind}:${entry.text}`);
  }
  const requestId = randomUUID();
  const send = (text = 'Hello Kit', id = requestId, withRef = false) => chats.command(page, { type: 'chat-send', chatId, requestId: id, text, ...(withRef ? { ref } : {}) });
  const start = async () => { send(); await expect.poll(() => request.mock.calls.some(([method]) => method === 'prompt.submit')).toBe(true); submitted.resolve(receipt); await expect.poll(() => of('chat-accepted').length).toBe(1); };
  return { chats, sent, request, close, hermes, log, page, chatId, ref, emit, of, shown, send, start, requestId, submitted, receipt, losses,
    methods: () => request.mock.calls.map(([method]) => method), setSnapshot: (next: Frame) => { snapshot = next; } };
}

const question = { prompt_id: 'SECRET-PROMPT', execution_generation: 7, question: 'Which fixture bed?', choices: ['North', 'South'], multi_select: false };
const approval = { prompt_id: 'SECRET-APPROVAL', execution_generation: 7, command: 'rm -r old', description: 'Deletes a folder', choices: ['once', 'deny', 'session', 'always'] };

describe('questions and approvals', () => {
  async function waiting(type: string, payload: Frame, result: Frame = { status: 'resolved' }) {
    const f = fixture();
    const inner = f.request.getMockImplementation()!;
    f.request.mockImplementation(async (method, params) => method.endsWith('.respond') ? result : inner(method, params));
    await f.start();
    f.emit('message.start', { turn_id: 't' });
    f.emit(type, payload, { admission_id: undefined }); // Hermes may not name the request
    return f;
  }
  const prompts = (f: ReturnType<typeof fixture>) => f.of('chat-prompts').at(-1)?.prompts ?? [];
  const responses = (f: ReturnType<typeof fixture>) => f.request.mock.calls.filter(([method]) => method.endsWith('.respond'));

  it('shows an approval without Hermes ids and sends the choice with them', async () => {
    const f = await waiting('approval.request', approval);
    const [prompt] = prompts(f);
    expect(prompt).toMatchObject({ kind: 'approval', command: 'rm -r old', choices: ['once', 'session', 'always', 'deny'] });
    expect(f.of('chat-turn').at(-1)!.turn).toMatchObject({ stage: 'attention', attention: 'approval' });
    expect(JSON.stringify(f.sent.map(item => item.message))).not.toMatch(/SECRET/);
    f.chats.command(f.page, { type: 'chat-answer', chatId: f.chatId, key: prompt!.key, choice: 'always' });
    await expect.poll(() => responses(f)).toEqual([['approval.respond', { session_id: 'real-hermes-id', execution_generation: 7, prompt_id: 'SECRET-APPROVAL', choice: 'always' }]]);
    await expect.poll(() => prompts(f)).toEqual([]);
    expect(f.of('chat-turn').at(-1)!.turn.stage).toBe('working');
    expect(JSON.stringify(f.log.mock.calls)).not.toMatch(/rm -r|folder|SECRET/);
  });

  it('refuses a choice Hermes did not offer, and an unknown key', async () => {
    const f = await waiting('approval.request', { ...approval, choices: ['once', 'deny'] });
    f.chats.command(f.page, { type: 'chat-answer', chatId: f.chatId, key: prompts(f)[0]!.key, choice: 'always' });
    f.chats.command(f.page, { type: 'chat-answer', chatId: f.chatId, key: 'nothing', choice: 'once' });
    await expect.poll(() => f.of('chat-error').map(message => message.code)).toEqual(['answer_failed', 'prompt_gone']);
    expect(responses(f)).toEqual([]);
  });

  it.each([
    ['one choice', question, ['South'], 'South'],
    ['a skip', question, [], ''],
    ['several choices', { ...question, multi_select: true }, ['North', 'Shed'], '["North","Shed"]'],
  ])('answers a question with %s', async (_name, payload, answers, answer) => {
    const f = await waiting('clarify.request', payload);
    f.chats.command(f.page, { type: 'chat-answer', chatId: f.chatId, key: prompts(f)[0]!.key, answers });
    await expect.poll(() => responses(f)).toEqual([['clarify.respond', { session_id: 'real-hermes-id', execution_generation: 7, prompt_id: 'SECRET-PROMPT', answer }]]);
  });

  it('says so when the request was already answered', async () => {
    const f = await waiting('clarify.request', question, { status: 'already_resolved' });
    f.chats.command(f.page, { type: 'chat-answer', chatId: f.chatId, key: prompts(f)[0]!.key, answers: ['North'] });
    await expect.poll(() => f.of('chat-error').map(message => message.code)).toEqual(['prompt_gone']);
    expect(prompts(f)).toEqual([]);
  });

  it('keeps a request open when the answer fails', async () => {
    const f = await waiting('clarify.request', question);
    const inner = f.request.getMockImplementation()!;
    let attempts = 0;
    f.request.mockImplementation(async (method, params) => { if (method === 'clarify.respond' && !attempts++) throw new Error('lost'); return inner(method, params); });
    const answer = { type: 'chat-answer' as const, chatId: f.chatId, key: prompts(f)[0]!.key, answers: ['North'] };
    f.chats.command(f.page, answer);
    await expect.poll(() => f.of('chat-error').map(message => message.code)).toEqual(['answer_failed']);
    f.chats.command(f.page, answer);
    await expect.poll(() => prompts(f)).toEqual([]);
  });

  it('drops one that Hermes settles, or that ran out of time once work carries on', async () => {
    const f = await waiting('clarify.request', question);
    f.emit('clarify.settled', { prompt_id: 'SECRET-PROMPT', execution_generation: 7 }, { admission_id: undefined });
    expect(prompts(f)).toEqual([]);
    f.emit('approval.request', { ...approval, deadline_at: 1 });
    expect(prompts(f)).toHaveLength(1);
    f.emit('tool.start', { tool_id: 'a', name: 'terminal', args: {} });
    expect(prompts(f)).toEqual([]);
    expect(f.of('chat-turn').at(-1)!.turn.stage).toBe('working');
  });

  it('shows the open request again to a page that opens the chat', async () => {
    const running = { ...base, running: true, pending: [{ admission_id: 'adm', status: 'started' }], prompts: [{ kind: 'clarify', ...question, remaining_s: 30 }] };
    const f = fixture({ snapshot: running });
    f.chats.command(f.page, { type: 'chat-open', chatId: f.chatId, ref: f.ref });
    await expect.poll(() => f.of('chat-opened').length).toBe(1);
    const opened = f.of('chat-opened')[0]!;
    expect(opened.turn).toMatchObject({ stage: 'attention', attention: 'clarify' });
    expect(opened.prompts).toMatchObject([{ kind: 'clarify', question: 'Which fixture bed?', choices: ['North', 'South'], multi: false }]);
    expect(opened.prompts![0]!.deadlineAt! - opened.now).toBeGreaterThan(25_000);
  });

  it('never offers to answer in a read-only chat', async () => {
    const f = fixture({ snapshot: { ...base, running: true, pending: [{ admission_id: 'adm', status: 'started' }], prompts: [{ kind: 'approval', ...approval }], info: { source: 'discord', title: 'T' } } });
    f.chats.command(f.page, { type: 'chat-open', chatId: f.chatId, ref: f.ref });
    await expect.poll(() => f.of('chat-opened').length).toBe(1);
    expect(f.of('chat-opened')[0]!.prompts).toBeUndefined();
  });
});

describe('text chats', () => {
  it('creates a chat on the first message, streams in order and settles parallel steps in any order', async () => {
    const f = fixture();
    await f.start();
    const [, submit] = f.request.mock.calls.find(([method]) => method === 'prompt.submit')!;
    expect(submit).toEqual({ session_id: 'real-hermes-id', submission_id: f.requestId, text: 'Hello Kit' });
    f.emit('message.start', { turn_id: 'turn' });
    f.emit('message.interim', { turn_id: 'turn', segment: 0, text: 'Checking.' });
    f.emit('tool.start', { tool_id: 'a', name: 'terminal', args: { command: 'make test\nsecond line', secret: 'NEVER' } });
    f.emit('tool.start', { tool_id: 'b', name: 'read_file', args: { path: '/tmp/x' } });
    f.emit('tool.complete', { tool_id: 'b', name: 'read_file', is_error: true, result: 'NEVER' });
    f.emit('tool.complete', { tool_id: 'a', name: 'terminal' });
    f.emit('message.delta', { turn_id: 'turn', segment: 1, offset: 0, text: 'All ' });
    f.emit('message.delta', { turn_id: 'turn', segment: 1, offset: 0, text: 'All ' });
    f.emit('message.delta', { turn_id: 'turn', segment: 1, offset: 9, text: 'done' });
    f.emit('message.complete', { text: 'All tests done.', outcome: 'completed' });
    expect(f.shown()).toEqual(['you:Hello Kit', 'kit:Checking.', 'Run make test:done', 'Read /tmp/x:failed', 'kit:All tests done.']);
    expect(f.of('chat-turn').map(message => message.turn.stage)).toEqual(['waiting', 'working', 'done']);
    expect(JSON.stringify(f.sent.map(item => item.message))).not.toMatch(/NEVER|real-hermes-id|"adm"/);
    expect(JSON.stringify(f.log.mock.calls)).not.toMatch(/Hello|tests|real-hermes-id/);
    // An idle chat holds no Hermes connection.
    await expect.poll(() => f.methods().includes('session.detach')).toBe(true);
    expect(f.methods()).not.toContain('prompt.cancel');
  });

  it('holds events that beat the receipt, and ignores other requests', async () => {
    const f = fixture();
    f.send();
    await expect.poll(() => f.methods()).toContain('prompt.submit');
    f.emit('message.start', { turn_id: 't' });
    f.emit('message.delta', { turn_id: 't', segment: 0, offset: 0, text: 'FOREIGN' }, { admission_id: 'other' });
    f.emit('message.complete', { text: 'Fast answer', outcome: 'completed' });
    expect(f.of('chat-accepted')).toEqual([]);
    f.submitted.resolve(f.receipt);
    await expect.poll(() => f.shown()).toEqual(['you:Hello Kit', 'kit:Fast answer']);
  });

  it('keeps Kit working after every page leaves, and shows the whole chat on return', async () => {
    const f = fixture();
    await f.start();
    f.emit('message.start', { turn_id: 't' });
    f.chats.release(f.page);
    f.emit('message.delta', { turn_id: 't', segment: 0, offset: 0, text: 'While away' });
    expect(f.methods()).not.toContain('prompt.cancel');
    expect(f.methods()).not.toContain('session.detach');
    const back = {} as WebSocket;
    f.chats.command(back, { type: 'chat-open', chatId: randomUUID(), ref: f.ref });
    await expect.poll(() => f.shown(back)).toEqual(['you:Hello Kit', 'kit:While away']);
    expect(f.hermes.connect).toHaveBeenCalledTimes(1);
    f.chats.release(back);
    f.emit('message.complete', { text: 'While away', outcome: 'completed' });
    await expect.poll(() => f.chats.size).toBe(0);
  });

  it('never sends one message twice, and reports an unconfirmed one as unsent', async () => {
    let attempts = 0;
    const receipt = { admission_id: 'adm', ref: { session_id: 'real-hermes-id', profile_id: profile }, status: 'started' };
    const f = fixture({ submit: () => ++attempts === 1 ? Promise.reject(new Error('lost')) : Promise.resolve(receipt), snapshot: { ...base, display_messages: [] } });
    f.send();
    await expect.poll(() => f.of('chat-error').map(message => message.code)).toEqual(['unsent']);
    f.send();
    await expect.poll(() => f.of('chat-accepted').length).toBe(1);
    const ids = f.request.mock.calls.filter(([method]) => method === 'prompt.submit').map(([, params]) => params.submission_id);
    expect(ids).toEqual([f.requestId, f.requestId]);
    f.send();
    await expect.poll(() => f.of('chat-accepted').length).toBe(2);
    expect(attempts).toBe(2);
    f.send('Another', randomUUID());
    await expect.poll(() => f.of('chat-error').at(-1)?.code).toBe('busy');
  });

  it('stops the exact request and settles running steps as stopped', async () => {
    const f = fixture();
    await f.start();
    f.emit('tool.start', { tool_id: 'a', name: 'terminal', args: { command: 'sleep' } });
    f.chats.command(f.page, { type: 'chat-stop', chatId: f.chatId });
    await expect.poll(() => f.request.mock.calls).toContainEqual(['prompt.cancel', { session_id: 'real-hermes-id', admission_id: 'adm' }]);
    f.emit('message.complete', { outcome: 'cancelled', status: 'interrupted' });
    expect(f.shown()).toEqual(['you:Hello Kit', 'Run sleep:stopped', 'stopped']);
  });

  it('shows Discord chats but refuses to send to them', async () => {
    const f = fixture({ snapshot: { ...base, info: { source: 'discord', title: 'From Discord' } } });
    f.chats.command(f.page, { type: 'chat-open', chatId: f.chatId, ref: f.ref });
    await expect.poll(() => f.of('chat-opened')[0]).toMatchObject({ readOnly: true, source: 'discord', title: 'From Discord' });
    f.send('Hi', f.requestId, true);
    await expect.poll(() => f.of('chat-error').map(message => message.code)).toEqual(['read_only']);
    expect(f.methods()).not.toContain('prompt.submit');
  });

  it('refuses a forged reference, another source and a chat in a voice call', async () => {
    const f = fixture({ snapshot: { ...base, info: { source: 'cron' } }, inCall: true });
    f.chats.command(f.page, { type: 'chat-open', chatId: f.chatId, ref: 'A'.repeat(60) });
    expect(f.of('chat-error').at(-1)?.code).toBe('missing');
    f.chats.command(f.page, { type: 'chat-open', chatId: f.chatId, ref: f.ref });
    await expect.poll(() => f.of('chat-error').at(-1)?.code).toBe('unavailable');
    f.send('Hi', f.requestId, true);
    await expect.poll(() => f.of('chat-error').at(-1)?.code).toBe('in_call');
  });

  it('rejoins a running request after losing Hermes, and learns the outcome if it ended', async () => {
    const f = fixture({ receipt: { status: 'terminal', outcome: 'completed' } });
    await f.start();
    f.setSnapshot({ ...base, display_messages: [{ role: 'user', text: 'Hello Kit', timestamp: 20, row_id: 5, display_metadata: { submission_id: f.requestId } },
      { role: 'assistant', text: 'Finished alone', timestamp: 30, row_id: 6 }] });
    f.losses.at(-1)!();
    await expect.poll(() => f.of('chat-link').map(message => message.ok)).toEqual([false, true]);
    expect(f.shown()).toEqual(['you:Hello Kit', 'kit:Finished alone']);
    expect(f.of('chat-opened').at(-1)?.turn?.stage).toBe('done');
  });

  it('gives up plainly when Hermes stays away', async () => {
    const f = fixture();
    await f.start();
    vi.mocked(f.hermes.connect).mockRejectedValue(new Error('down'));
    f.losses.at(-1)!();
    await expect.poll(() => f.of('chat-turn').at(-1)?.turn.stage).toBe('lost');
    expect(f.hermes.connect).toHaveBeenCalledTimes(3);
  });

  it('opens a chat mid-reply by replaying its events', async () => {
    const at = (seq: number, type: string, payload: Frame) => ({ type, session_id: 'real-hermes-id', admission_id: 'adm', seq, replay_epoch: 'e', payload });
    const f = fixture({ snapshot: { ...base, running: true, last_sequence: 4, pending: [{ admission_id: 'adm', status: 'started' }], display_messages: [{ role: 'user', text: 'Go', timestamp: 5, row_id: 9 }] },
      since: { events: [at(1, 'message.start', { turn_id: 't' }), at(2, 'message.delta', { turn_id: 't', segment: 0, offset: 0, text: 'Half ' })] } });
    f.chats.command(f.page, { type: 'chat-open', chatId: f.chatId, ref: f.ref });
    await expect.poll(() => f.shown()).toEqual(['you:Go', 'kit:Half ']);
    f.emit('message.delta', { turn_id: 't', segment: 0, offset: 5, text: 'way' }, { seq: 3 });
    expect(f.shown()).toEqual(['you:Go', 'kit:Half way']);
    expect(f.of('chat-opened')[0]?.turn).toMatchObject({ stage: 'working', startedAt: 5000 });
  });
});

describe('chat history', () => {
  it('keeps speech between steps, marks failures and stops, and leaves reasoning and results out', () => {
    const { entries, trimmed } = historyEntries({
      messages: [{ role: 'tool', tool_call_id: 'c1', content: '{"exit_code":2,"output":"RESULT"}' }],
      display_messages: [
        { role: 'user', text: 'Hi', timestamp: 1, row_id: 1 },
        { role: 'assistant', text: '', reasoning: 'REASONING', timestamp: 2, row_id: 2, codex_message_items: [{ type: 'reasoning', content: [{ type: 'output_text', text: 'REASONING' }] },
          { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'On it.' }] }] },
        { role: 'tool', name: 'terminal', args: { command: 'false' }, tool_call_id: 'c1', timestamp: 4 },
        { role: 'assistant', text: '', display_kind: 'hidden', display_metadata: { interrupted: true }, timestamp: 5, row_id: 3 },
      ] });
    expect(trimmed).toBe(false);
    expect(entries.map(entry => entry.kind === 'step' ? [entry.label, entry.status, entry.endedAt! - entry.startedAt] : 'text' in entry ? entry.text : entry.kind))
      .toEqual(['Hi', 'On it.', ['Run false', 'failed', 2000], 'notice']);
    expect(JSON.stringify(entries)).not.toMatch(/REASONING|RESULT/);
  });

  it('keeps the newest messages, whole up to 100,000 characters', () => {
    const rows = Array.from({ length: 150 }, (_, index) => ({ role: 'user', text: `m${index}`, timestamp: index + 1, row_id: index }));
    const many = historyEntries({ display_messages: rows });
    expect(many.entries).toHaveLength(100);
    expect(many.trimmed).toBe(true);
    const long = historyEntries({ display_messages: [{ role: 'user', text: 'x'.repeat(100_000), row_id: 1 }] }).entries[0]!;
    expect(long.kind === 'you' && long.text.length === 100_000 && long.clipped === undefined).toBe(true);
  });
});
