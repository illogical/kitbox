// Typed chats with Kit for the Chat page. The server keeps each open chat's transcript, so a page that
// reloads, sleeps or loses its connection picks up where it was, and several pages can watch one chat.
// - Hermes is contacted only to open a chat, to send, and while Kit works. An idle chat holds no connection.
// - Closing a page never stops Kit. Only Stop does.
// - Chat text goes to the sockets that opened the chat and nowhere else; the log gets stages and times.
import { randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { ChatClientMessage, ChatContext, ChatEntry, ChatErrorCode, ChatPage, ChatServerMessage, ChatSource, ChatTurn } from '@kitbox/shared';
import { chatTextLimit } from '@kitbox/shared';
import { promptOf } from './chat-prompts.js';
import type { HeldPrompt } from './chat-prompts.js';
import { chatSources, contextOf, createSealer, describeTool, historyEntries, record, sourceOf, stepEntryId, textEntryId, userEntryId, writableSources } from './chat-history.js';
import { clip, ConversationCursorError, listedRow } from './conversations.js';
import type { ConversationHandles } from './conversations.js';
import type { HermesGateway, HermesVoice } from './hermes.js';
import { talkClient } from './live.js';
import { admissionOf, confirmAdmission, outcomeOf } from './turns.js';

type Frame = Record<string, unknown>;
interface Turn extends ChatTurn { requestId?: string; admissionId?: string; sealed: Set<string>; prefix?: string; stopping?: boolean }
interface Chat {
  key: string; // the chatId that created it, until Hermes names it
  sessionId?: string;
  title: string;
  source: ChatSource;
  readOnly: boolean;
  entries: ChatEntry[];
  trimmed: boolean;
  turn?: Turn;
  context?: ChatContext;
  prompts: Map<string, HeldPrompt>; // open questions and approvals, by the key the page knows
  viewers: Map<WebSocket, string>;
  gateway?: HermesGateway;
  subscription?: string;
  link?: AbortController;
  // Frames held while a snapshot or a receipt is on its way. seq drops what a snapshot or replay already covered.
  held?: Frame[];
  seq: number;
  epoch?: string;
  busy?: Promise<unknown>; // opening or sending; one at a time
  linger?: ReturnType<typeof setTimeout>;
}
export type ChatLog = { component: 'chat'; event: 'opened' | 'sent' | 'answered' | 'settled' | 'failed' | 'lost' | 'rejoined'; outcome?: string; elapsed_ms?: number };

const maxChats = 12;
const maxHeld = 4000;
const pageSize = 30;
const retryDelays = [1000, 2000, 4000, 8000, 15000, 30000];

export function createTextChats(hermes: HermesVoice, send: (socket: WebSocket, message: ChatServerMessage) => void, options: {
  log?: (event: ChatLog) => void; handles: ConversationHandles; inCall?: (sessionId: string) => boolean;
  now?: () => number; lingerMs?: number; delays?: readonly number[];
}) {
  const { log = () => {}, handles, inCall = () => false, now = Date.now, lingerMs = 6000, delays = retryDelays } = options;
  const sealer = createSealer(hermes.sealKey ?? randomBytes(32), hermes.profileHome);
  const chats = new Set<Chat>();
  let listing = 0;

  const working = (chat: Chat) => !!chat.turn && ['waiting', 'working', 'attention'].includes(chat.turn.stage);
  type Body = ChatServerMessage extends infer M ? M extends { chatId: string } ? Omit<M, 'chatId'> : never : never;
  function emit(chat: Chat, message: Body) {
    for (const [socket, chatId] of chat.viewers) send(socket, { ...message, chatId } as ChatServerMessage);
  }
  const publicTurn = (turn: Turn): ChatTurn => ({ stage: turn.stage, startedAt: turn.startedAt,
    ...(turn.endedAt === undefined ? {} : { endedAt: turn.endedAt }), ...(turn.attention ? { attention: turn.attention } : {}) });
  function opened(chat: Chat, only?: WebSocket) {
    const message: Body = { type: 'chat-opened', ref: sealer.seal(chat.sessionId!), now: now(), title: chat.title, source: chat.source,
      readOnly: chat.readOnly, trimmed: chat.trimmed, entries: chat.entries.slice(-1200), ...(chat.turn ? { turn: publicTurn(chat.turn) } : {}), ...(chat.context ? { context: chat.context } : {}),
      ...(chat.prompts.size ? { prompts: publicPrompts(chat) } : {}) };
    if (!only) return emit(chat, message);
    const chatId = chat.viewers.get(only);
    if (chatId) send(only, { ...message, chatId } as ChatServerMessage);
  }
  const setTurn = (chat: Chat, change: Partial<Turn>) => {
    if (!chat.turn) return;
    Object.assign(chat.turn, change);
    emit(chat, { type: 'chat-turn', now: now(), turn: publicTurn(chat.turn) });
  };
  function put(chat: Chat, entry: ChatEntry, quiet = false) {
    const index = chat.entries.findLastIndex(item => item.id === entry.id);
    if (index < 0) chat.entries.push(entry); else chat.entries[index] = entry;
    if (!quiet) emit(chat, { type: 'chat-entry', entry });
  }

  // A report without the figures keeps the last ones.
  function measure(chat: Chat, usage: unknown, quiet = false) {
    const context = contextOf(usage);
    if (!context || JSON.stringify(context) === JSON.stringify(chat.context)) return;
    chat.context = context;
    if (!quiet) emit(chat, { type: 'chat-context', context });
  }

  // ─── Questions and approvals ───────────────────────────────────────────────────────────────────
  const publicPrompts = (chat: Chat) => [...chat.prompts.values()].slice(0, 10).map(held => held.prompt);
  function keep(prompts: Map<string, HeldPrompt>, payload: Frame, kind: unknown, known = prompts) {
    const prior = [...known.values()].find(held => held.promptId === payload.prompt_id);
    const held = promptOf(payload, kind, prior?.prompt.key ?? randomBytes(9).toString('base64url'), now());
    if (held) prompts.set(held.prompt.key, { ...held, ...(prior?.sending ? { sending: true } : {}) });
    return !!held;
  }
  // The status follows what is open: waiting on the owner, or working again.
  function prompted(chat: Chat, quiet: boolean) {
    if (!quiet) emit(chat, { type: 'chat-prompts', now: now(), prompts: publicPrompts(chat) });
    if (!chat.turn || !working(chat)) return;
    const first = publicPrompts(chat)[0];
    const change: Partial<Turn> | undefined = first ? { stage: 'attention', attention: first.kind }
      : chat.turn.stage === 'attention' ? { stage: 'working', attention: undefined } : undefined;
    if (!change || (chat.turn.stage === change.stage && chat.turn.attention === change.attention)) return;
    if (quiet) Object.assign(chat.turn, change); else setTurn(chat, change);
  }
  // Hermes does not always say when time runs out, so work carrying on is the sign.
  function expire(chat: Chat, quiet: boolean) {
    const gone = [...chat.prompts].filter(([, held]) => held.prompt.deadlineAt !== undefined && held.prompt.deadlineAt <= now() && !held.sending);
    for (const [key] of gone) chat.prompts.delete(key);
    if (gone.length) prompted(chat, quiet);
  }
  async function answer(chat: Chat, socket: WebSocket, chatId: string, message: Extract<ChatClientMessage, { type: 'chat-answer' }>) {
    const { key, choice, answers = [] } = message;
    const no = (code: ChatErrorCode) => send(socket, { type: 'chat-error', chatId, code, key });
    const held = chat.prompts.get(key);
    if (chat.readOnly) return no('read_only');
    if (!held) return no('prompt_gone');
    if (held.sending) return;
    const { prompt } = held;
    if (prompt.kind === 'approval' ? !choice || !prompt.choices.includes(choice) || (prompt.clipped && choice !== 'deny') : !prompt.multi && answers.length > 1) return no('answer_failed');
    const gateway = chat.gateway;
    if (!gateway) return no('answer_failed');
    held.sending = true;
    try {
      const result = await gateway.request(prompt.kind === 'approval' ? 'approval.respond' : 'clarify.respond', {
        session_id: chat.sessionId, execution_generation: held.generation, prompt_id: held.promptId,
        ...(prompt.kind === 'approval' ? { choice } : { answer: !answers.length ? '' : prompt.multi ? JSON.stringify(answers) : answers[0] }) });
      if (result.status === 'already_resolved') no('prompt_gone');
      else log({ component: 'chat', event: 'answered', outcome: prompt.kind });
      if (chat.prompts.delete(key)) prompted(chat, false);
    } catch {
      // It stays open, so the owner can try again. A refresh may have replaced the object.
      const current = chat.prompts.get(key);
      if (current) delete current.sending;
      no('answer_failed');
    }
  }

  // ─── Hermes connection ─────────────────────────────────────────────────────────────────────────
  function drop(chat: Chat) {
    clearTimeout(chat.linger);
    const { gateway, subscription, link, sessionId } = chat;
    chat.gateway = undefined; chat.subscription = undefined; chat.link = undefined; chat.held = undefined;
    if (!gateway) return;
    const close = () => { link?.abort(); gateway.close(); };
    if (!subscription || !sessionId) return close();
    const detach = gateway.request('session.detach', { session_id: sessionId, subscription_id: subscription });
    void Promise.race([detach, new Promise(resolve => setTimeout(resolve, 3000))]).catch(() => {}).finally(close);
  }
  // Let go of Hermes once Kit is done, and forget the chat once nobody is looking.
  function settle(chat: Chat) {
    if (working(chat) || chat.busy) return;
    if (!chat.viewers.size) { drop(chat); chats.delete(chat); return; }
    if (!chat.gateway) return;
    clearTimeout(chat.linger);
    // A short wait catches the title Hermes writes just after a first reply.
    chat.linger = setTimeout(() => { if (!working(chat) && !chat.busy) drop(chat); }, lingerMs);
    chat.linger.unref?.();
  }
  async function connect(chat: Chat) {
    clearTimeout(chat.linger);
    if (chat.gateway) return chat.gateway;
    const link = chat.link = new AbortController();
    const gateway = await hermes.connect(link.signal, frame => { if (chat.link === link) receive(chat, frame); },
      () => { if (chat.link === link) void lost(chat); }, { voice: false });
    if (chat.link !== link) { gateway.close(); throw new Error('Superseded'); }
    return chat.gateway = gateway;
  }
  // Read the chat, and follow it if Kit is already working there.
  async function mount(chat: Chat) {
    const gateway = await connect(chat);
    chat.held = [];
    const snapshot = await gateway.request('session.resume', { session_id: chat.sessionId, display_projection: true });
    if (typeof snapshot.session_id !== 'string' || !snapshot.session_id) throw new Error('No chat');
    chat.sessionId = snapshot.session_id;
    chat.subscription = typeof snapshot.subscription_id === 'string' ? snapshot.subscription_id : undefined;
    await adopt(chat, gateway, snapshot);
  }
  async function adopt(chat: Chat, gateway: HermesGateway, snapshot: Frame) {
    const info = record(snapshot.info) ? snapshot.info : {};
    if (typeof info.source === 'string') {
      if (!chatSources.has(info.source)) throw new Error('Unlisted source');
      chat.readOnly = !writableSources.has(info.source);
      chat.source = sourceOf(info.source, info.client);
    }
    if (typeof info.title === 'string' && info.title.trim()) chat.title = clip(info.title.replace(/\s+/g, ' ').trim(), 160);
    measure(chat, info.usage, true); // opened() carries it
    const before = chat.entries;
    ({ entries: chat.entries, trimmed: chat.trimmed } = historyEntries(snapshot));
    chat.epoch = typeof snapshot.replay_epoch === 'string' ? snapshot.replay_epoch : undefined;
    chat.seq = typeof snapshot.last_sequence === 'number' ? snapshot.last_sequence : 0;
    const pending = Array.isArray(snapshot.pending) ? snapshot.pending.filter(record) : [];
    const current = pending.find(item => item.status === 'started') ?? pending[0];
    if (!chat.readOnly && (snapshot.running === true || current) && typeof current?.admission_id === 'string') {
      const asked = chat.entries.findLast(entry => entry.kind === 'you');
      const prior = chat.turn?.admissionId === current.admission_id ? chat.turn : undefined;
      chat.turn = { stage: snapshot.running === true ? 'working' : 'waiting', startedAt: prior?.startedAt ?? (asked && 'at' in asked ? asked.at : undefined) ?? now(),
        admissionId: current.admission_id, sealed: new Set(), ...(prior?.requestId ? { requestId: prior.requestId } : {}), ...(prior?.stopping ? { stopping: true } : {}) };
      // Text still being written is not in the snapshot. Replay this request's events when Hermes still has them all.
      const replay = await gateway.request('session.events.since', { session_id: chat.sessionId, replay_epoch: chat.epoch, last_sequence: 0 }).catch(() => ({} as Frame));
      const frames = Array.isArray(replay.events) ? replay.events.filter(record) : [];
      const from = frames.findIndex(frame => frame.type === 'message.start' && admissionOf(frame, record(frame.payload) ? frame.payload : {}) === current.admission_id);
      if (from >= 0) {
        const last = chat.entries.findLastIndex(entry => entry.kind === 'you');
        const timed = new Map([...before, ...chat.entries].flatMap(entry => entry.kind === 'step' ? [[entry.id, entry]] : []));
        chat.entries = chat.entries.slice(0, last + 1);
        chat.seq = 0;
        for (const frame of frames.slice(from)) apply(chat, frame, true);
        // Replayed events carry no times, so keep the ones already known.
        chat.entries = chat.entries.map(entry => {
          const known = entry.kind === 'step' ? timed.get(entry.id) : undefined;
          return entry.kind === 'step' && known ? { ...entry, startedAt: known.startedAt, ...(entry.endedAt !== undefined && known.endedAt !== undefined ? { endedAt: known.endedAt } : {}) } : entry;
        });
      }
    } else if (chat.turn && working(chat)) {
      // It ended while nobody was connected. Ask Hermes how, rather than guess.
      const { admissionId } = chat.turn;
      const receipt: Frame = admissionId ? await gateway.request('prompt.receipt', { session_id: chat.sessionId, admission_id: admissionId }).catch(() => ({} as Frame)) : {};
      chat.turn = { ...chat.turn, attention: undefined, stage: receipt.status === 'terminal' ? outcomeOf(receipt) : 'lost', endedAt: now() };
    }
    // The snapshot is the authority on what is still open, over anything replayed above.
    const known = chat.prompts;
    chat.prompts = new Map();
    const open = !chat.readOnly && working(chat) && Array.isArray(snapshot.prompts) ? snapshot.prompts.filter(record) : [];
    for (const prompt of open) keep(chat.prompts, prompt, prompt.kind, known);
    const first = publicPrompts(chat)[0];
    if (chat.turn && first) Object.assign(chat.turn, { stage: 'attention', attention: first.kind });
    // A replayed question whose end was never published is not still waiting.
    else if (chat.turn?.stage === 'attention' && !open.length) Object.assign(chat.turn, { stage: 'working', attention: undefined });
    release(chat);
  }
  function release(chat: Chat) {
    const held = chat.held ?? [];
    chat.held = undefined;
    for (const frame of held) apply(chat, frame);
  }
  async function lost(chat: Chat) {
    chat.gateway = undefined; chat.subscription = undefined; chat.link = undefined; chat.held = undefined;
    if (chat.busy || !working(chat)) return;
    log({ component: 'chat', event: 'lost' });
    emit(chat, { type: 'chat-link', ok: false });
    await exclusive(chat, async () => {
      for (const delay of delays) {
        await new Promise(resolve => setTimeout(resolve, delay).unref?.());
        if (!chats.has(chat)) return;
        try { await mount(chat); } catch { drop(chat); continue; }
        log({ component: 'chat', event: 'rejoined' });
        emit(chat, { type: 'chat-link', ok: true });
        return opened(chat);
      }
      setTurn(chat, { stage: 'lost', endedAt: now(), attention: undefined });
      emit(chat, { type: 'chat-link', ok: true });
    });
  }
  async function exclusive<T>(chat: Chat, action: () => Promise<T>): Promise<T> {
    const work = action();
    chat.busy = work;
    try { return await work; } finally {
      if (chat.busy === work) chat.busy = undefined;
      // The connection may have gone while this ran.
      if (!chat.gateway && working(chat) && chats.has(chat)) void lost(chat);
      settle(chat);
    }
  }

  // ─── Events ────────────────────────────────────────────────────────────────────────────────────
  function receive(chat: Chat, frame: Frame) {
    if (!chat.sessionId || frame.session_id !== chat.sessionId) return;
    if (frame.type === 'session.replay_gap') { drop(chat); void lost(chat); return; }
    if (chat.held) {
      if (chat.held.length < maxHeld) chat.held.push(frame);
      return;
    }
    apply(chat, frame);
  }
  function apply(chat: Chat, frame: Frame, quiet = false) {
    if (typeof frame.seq === 'number') {
      if (frame.replay_epoch === chat.epoch && frame.seq <= chat.seq) return;
      chat.seq = frame.seq;
      if (typeof frame.replay_epoch === 'string') chat.epoch = frame.replay_epoch;
    }
    const payload = record(frame.payload) ? frame.payload : {};
    if (frame.type === 'session.info' && typeof payload.title === 'string') {
      const title = clip(payload.title.replace(/\s+/g, ' ').trim(), 160);
      if (title && title !== chat.title) { chat.title = title; if (!quiet) emit(chat, { type: 'chat-title', title }); }
    }
    if (frame.type === 'session.usage') measure(chat, payload.usage, quiet);
    // Prompts come before the request check: Hermes may not say which request they belong to.
    const asked = /^(approval|clarify)\.(request|settled)$/.exec(String(frame.type));
    if (asked) {
      if (chat.readOnly) return;
      const [, kind, what] = asked;
      if (what === 'settled') {
        const held = [...chat.prompts].find(([, item]) => item.promptId === payload.prompt_id);
        if (held) chat.prompts.delete(held[0]);
        prompted(chat, quiet);
      } else if (keep(chat.prompts, payload, kind)) prompted(chat, quiet);
      // Nothing to show a card for, but Kit is still waiting: Hermes Web has it.
      else if (chat.turn && working(chat)) {
        const change = { stage: 'attention' as const, attention: kind as 'approval' | 'clarify' };
        if (quiet) Object.assign(chat.turn, change); else setTurn(chat, change);
      }
      return;
    }
    const turn = chat.turn;
    if (!turn || !working(chat) || admissionOf(frame, payload) !== turn.admissionId || !turn.admissionId) return;
    const stage = (change: Partial<Turn>) => { if (quiet) Object.assign(turn, change); else setTurn(chat, change); };
    const resumeWork = () => { if (turn.stage !== 'working' && !chat.prompts.size) stage({ stage: 'working', attention: undefined }); };
    if (/^(tool\.|message\.delta)/.test(String(frame.type))) expire(chat, quiet);
    switch (frame.type) {
      case 'message.start': resumeWork(); break;
      case 'message.delta': {
        if (typeof payload.text !== 'string' || !payload.text) return;
        if (turn.stage === 'waiting') resumeWork();
        const id = textEntryId(payload.turn_id, payload.segment);
        if (turn.sealed.has(id)) return;
        turn.prefix = id.slice(0, id.lastIndexOf('-') + 1);
        const entry = chat.entries.findLast(item => item.id === id);
        const have = entry?.kind === 'kit' ? entry.text : '';
        const offset = typeof payload.offset === 'number' ? Math.min(payload.offset, have.length) : have.length;
        if (have.slice(offset, offset + payload.text.length) === payload.text) return; // a repeat
        const next = clip(have.slice(0, offset) + payload.text, chatTextLimit);
        if (entry?.kind === 'kit') entry.text = next; else chat.entries.push({ kind: 'kit', id, text: next, at: now() });
        if (!quiet) emit(chat, { type: 'chat-delta', id, offset, text: next.slice(offset) });
        break;
      }
      case 'message.interim': {
        const id = textEntryId(payload.turn_id, payload.segment);
        turn.sealed.add(id);
        if (typeof payload.text === 'string' && payload.text.trim()) put(chat, { kind: 'kit', id, text: clip(payload.text.trim(), chatTextLimit), at: now() }, quiet);
        break;
      }
      case 'tool.start': case 'tool.complete': case 'subagent.start': case 'subagent.complete': {
        const agent = String(frame.type).startsWith('subagent');
        const done = String(frame.type).endsWith('complete');
        const identity = agent ? payload.subagent_id : payload.tool_id;
        if (typeof identity !== 'string' || !identity) return;
        const id = stepEntryId(identity);
        const prior = chat.entries.findLast(item => item.id === id);
        if (prior && !done) return;
        const about = prior?.kind === 'step' ? { label: prior.label, category: prior.category }
          : agent ? { label: 'Helper agent', category: 'generic' as const } : describeTool(payload.name, payload.args);
        const failed = payload.is_error === true || (agent && ['failed', 'error'].includes(String(payload.status)));
        put(chat, { kind: 'step', id, ...about, ...(agent ? { agent: true as const } : {}), status: done ? failed ? 'failed' : 'done' : 'running',
          startedAt: prior?.kind === 'step' ? prior.startedAt : now(), ...(done ? { endedAt: now() } : {}) }, quiet);
        if (turn.stage === 'waiting') resumeWork();
        break;
      }
      case 'message.complete': finish(chat, turn, payload, quiet); break;
    }
  }
  function finish(chat: Chat, turn: Turn, payload: Frame, quiet: boolean) {
    const outcome = outcomeOf(payload);
    const at = now();
    measure(chat, payload.usage, quiet);
    if (chat.prompts.size) { chat.prompts.clear(); if (!quiet) emit(chat, { type: 'chat-prompts', now: at, prompts: [] }); }
    for (const entry of [...chat.entries]) {
      if (entry.kind === 'step' && entry.status === 'running') put(chat, { ...entry, status: outcome === 'done' ? 'done' : 'stopped', endedAt: at }, quiet);
    }
    // The final text replaces what was streamed, so a missed piece corrects itself.
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (text && outcome === 'done') {
      const open = turn.prefix ? chat.entries.findLast(entry => entry.kind === 'kit' && entry.id.startsWith(turn.prefix!) && !turn.sealed.has(entry.id)) : undefined;
      const last = chat.entries.findLast(entry => entry.kind === 'kit');
      const clipped = text.length > chatTextLimit ? { clipped: true as const } : {};
      if (open || last?.kind !== 'kit' || last.text.trim() !== text) {
        put(chat, { kind: 'kit', id: open?.id ?? `f-${stepEntryId(turn.admissionId!).slice(2)}`, text: clip(text, chatTextLimit), at, ...clipped }, quiet);
      }
    }
    if (outcome !== 'done') put(chat, { kind: 'notice', id: `x-${stepEntryId(turn.admissionId!).slice(2)}`, notice: outcome, at }, quiet);
    if (quiet) Object.assign(turn, { stage: outcome, endedAt: at, attention: undefined });
    else setTurn(chat, { stage: outcome, endedAt: at, attention: undefined });
    log({ component: 'chat', event: 'settled', outcome, elapsed_ms: Math.max(0, at - turn.startedAt) });
    settle(chat);
  }

  // ─── Commands ──────────────────────────────────────────────────────────────────────────────────
  function leave(socket: WebSocket, except?: Chat) {
    for (const chat of [...chats]) if (chat !== except && chat.viewers.delete(socket)) settle(chat);
  }
  const refuse = (socket: WebSocket, chatId: string, code: ChatErrorCode, requestId?: string) =>
    send(socket, { type: 'chat-error', chatId, code, ...(requestId ? { requestId } : {}) });

  async function open(socket: WebSocket, chatId: string, ref: string) {
    const sessionId = sealer.open(ref);
    let chat = sessionId ? [...chats].find(item => item.sessionId === sessionId) : undefined;
    leave(socket, chat);
    if (!sessionId) return refuse(socket, chatId, 'missing');
    if (chat) {
      const waiting = chat.busy;
      chat.viewers.set(socket, chatId);
      if (waiting) await waiting.catch(() => {});
      if (chats.has(chat)) return opened(chat, socket);
      if (chat.viewers.get(socket) !== chatId) return;
      return refuse(socket, chatId, 'unavailable');
    }
    if (chats.size >= maxChats) return refuse(socket, chatId, 'unavailable');
    chat = { key: chatId, sessionId, title: 'Untitled conversation', source: 'local', readOnly: false, entries: [], trimmed: false, prompts: new Map(), viewers: new Map([[socket, chatId]]), seq: 0 };
    chats.add(chat);
    const mounted = chat;
    await exclusive(mounted, async () => {
      try {
        await mount(mounted);
        // Nothing is running, so there is nothing to follow.
        if (!working(mounted)) drop(mounted);
        log({ component: 'chat', event: 'opened' });
        opened(mounted);
      } catch {
        drop(mounted);
        chats.delete(mounted);
        for (const [viewer, id] of mounted.viewers) refuse(viewer, id, 'unavailable');
      }
    });
  }

  async function submit(socket: WebSocket, message: Extract<ChatClientMessage, { type: 'chat-send' }>) {
    const { chatId, requestId, text } = message;
    const no = (code: ChatErrorCode) => refuse(socket, chatId, code, requestId);
    const sessionId = message.ref === undefined ? undefined : sealer.open(message.ref);
    if (message.ref !== undefined && !sessionId) return no('missing');
    const find = () => [...chats].find(item => sessionId ? item.sessionId === sessionId : item.key === chatId);
    let chat = find();
    if (chat?.busy) { await chat.busy.catch(() => {}); chat = find(); }
    if (chat?.busy) return no('busy');
    if (!chat) {
      if (chats.size >= maxChats) return no('unavailable');
      chat = { key: chatId, ...(sessionId ? { sessionId } : {}), title: 'New chat', source: 'kitbox', readOnly: false, entries: [], trimmed: false, prompts: new Map(), viewers: new Map(), seq: 0 };
      chats.add(chat);
    }
    leave(socket, chat);
    chat.viewers.set(socket, chatId);
    const target = chat;
    if (target.readOnly) return no('read_only');
    // A retry of a message Hermes already has is only confirmed again.
    const known = () => target.entries.some(entry => entry.id === userEntryId(requestId));
    const accept = () => {
      const accepted = { type: 'chat-accepted' as const, requestId, ref: sealer.seal(target.sessionId!) };
      emit(target, accepted);
      // The page may have moved to another chat meanwhile. It still needs to know this one was sent.
      if (!target.viewers.has(socket)) send(socket, { ...accepted, chatId });
    };
    if (known()) { accept(); return opened(target); }
    if (working(target)) return no('busy');
    if (target.sessionId && inCall(target.sessionId)) return no('in_call');
    await exclusive(target, async () => {
      try {
        const mine = target.entries.filter(entry => entry.kind === 'you').at(-1)?.id;
        let fresh = false;
        if (!target.sessionId) {
          const gateway = await connect(target);
          // The page's own id makes this safe to repeat: Hermes answers with the same chat.
          const created = await gateway.request('session.create', { request_id: chatId, source: 'gui', client: talkClient });
          if (typeof created.session_id !== 'string' || !created.session_id) throw new Error('No chat');
          target.sessionId = created.session_id;
          target.subscription = typeof created.subscription_id === 'string' ? created.subscription_id : undefined;
          fresh = !(Number(created.message_count) > 0) && created.running !== true;
        }
        if (!fresh) await mount(target);
        // Someone may have used the chat elsewhere since this page read it.
        if (!fresh && target.entries.filter(entry => entry.kind === 'you').at(-1)?.id !== mine) opened(target);
        if (target.readOnly) return no('read_only');
        if (known()) { accept(); return opened(target); }
        if (working(target)) { opened(target); return no('busy'); }
        const gateway = await connect(target);
        target.held = [];
        target.turn = undefined;
        target.prompts.clear();
        const receipt = await gateway.request('prompt.submit', { session_id: target.sessionId, submission_id: requestId, text });
        const admissionId = confirmAdmission(receipt, target.sessionId, hermes.profileHome);
        const at = now();
        target.turn = { stage: 'waiting', startedAt: at, requestId, admissionId, sealed: new Set() };
        accept();
        put(target, { kind: 'you', id: userEntryId(requestId), text, at });
        setTurn(target, {});
        log({ component: 'chat', event: 'sent' });
        release(target);
        // It can finish before its receipt arrives, with its events already gone.
        if (receipt.status === 'terminal' && working(target)) { await mount(target); opened(target); }
      } catch {
        log({ component: 'chat', event: 'failed' });
        const sent = working(target);
        drop(target);
        if (!sent) no('unsent');
      }
    });
  }
  async function stop(chat: Chat, socket: WebSocket, chatId: string) {
    const { turn, gateway } = chat;
    if (!turn || !working(chat) || turn.stopping) return;
    if (!gateway || !turn.admissionId) return refuse(socket, chatId, 'stop_failed');
    turn.stopping = true;
    // Hermes answers with message.complete, which settles the turn.
    try { await gateway.request('prompt.cancel', { session_id: chat.sessionId, admission_id: turn.admissionId }); }
    catch { refuse(socket, chatId, 'stop_failed'); }
    finally { turn.stopping = false; }
  }

  function command(socket: WebSocket, message: ChatClientMessage) {
    if (message.type === 'chat-open') return void open(socket, message.chatId, message.ref);
    if (message.type === 'chat-send') return void submit(socket, message);
    const chat = [...chats].find(item => item.viewers.get(socket) === message.chatId);
    if (!chat) {
      if (message.type === 'chat-answer') send(socket, { type: 'chat-error', chatId: message.chatId, code: 'answer_failed', key: message.key });
      return;
    }
    if (message.type === 'chat-stop') return void stop(chat, socket, message.chatId);
    if (message.type === 'chat-answer') return void answer(chat, socket, message.chatId, message);
    chat.viewers.delete(socket);
    settle(chat);
  }

  // One short connection per page of the list.
  async function list(cursorHandle: string | undefined, signal: AbortSignal): Promise<ChatPage> {
    let cursor = cursorHandle === undefined ? undefined : handles.readCursor(cursorHandle, hermes.profileHome);
    if (cursorHandle !== undefined && cursor === undefined) throw new ConversationCursorError();
    if (listing >= 2) throw new Error('Busy');
    listing++;
    let gateway: HermesGateway | undefined;
    try {
      gateway = await hermes.connect(signal, () => {}, () => {}, { voice: false });
      const rows: ChatPage['rows'] = [];
      // Hermes leaves a chat out of this list while it is open here, so those come first.
      if (cursorHandle === undefined) for (const chat of chats) {
        if (!chat.sessionId || !chat.gateway || !chat.entries.length) continue;
        rows.push({ ref: sealer.seal(chat.sessionId), title: chat.title, lastActiveAt: now(), running: working(chat), source: chat.source, readOnly: chat.readOnly });
      }
      for (let reads = 0; reads < 4 && rows.length < pageSize; reads++) {
        const result = await gateway.request('session.list', { scope: 'stored', picker: true, limit: Math.max(1, pageSize - rows.length), ...(cursor === undefined ? {} : { cursor }) });
        for (const session of Array.isArray(result.sessions) ? result.sessions : []) {
          const listed = listedRow(session, chatSources);
          if (!listed || rows.length >= 50) continue;
          const ref = sealer.seal(listed.sessionId);
          if (rows.some(row => row.ref === ref)) continue;
          const source = record(session) ? session.source : undefined;
          rows.push({ ref, title: listed.row.title, lastActiveAt: listed.row.lastActiveAt, running: listed.row.running,
            source: sourceOf(source, record(session) ? session.client : undefined), readOnly: !writableSources.has(String(source)) });
        }
        cursor = typeof result.next_cursor === 'string' && result.next_cursor.length <= 2048 ? result.next_cursor : undefined;
        if (cursor === undefined) break;
      }
      return { rows, ...(cursor === undefined ? {} : { nextCursor: handles.cursor(cursor, hermes.profileHome) }) };
    } finally { listing--; gateway?.close(); }
  }
  // From a chat open in Talk's Conversations panel to its Chat page reference.
  const refFor = (handle: string) => { const id = handles.peekChat(handle, hermes.profileHome); return id === undefined ? undefined : sealer.seal(id); };
  function close() { for (const chat of [...chats]) { chat.viewers.clear(); drop(chat); } chats.clear(); }
  return { command, release: (socket: WebSocket) => leave(socket), list, refFor, close, get size() { return chats.size; } };
}
