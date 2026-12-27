import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import type { WebSocket } from 'ws';
import {
  chatClientMessageSchema, chatPageSchema, chatServerMessageSchema, clientMessageSchema, chatsSchema, statusFixtureTierSchema, statusScenarioSchema, chatSchema, conversationHandleSchema, conversationPageSchema, conversationViewSchema, presenceSchema, serverMessageSchema,
} from '@kitbox/shared';
import { ConversationBusyError, ConversationCursorError, ConversationExpiredError, createConversationHandles, listConversations, readConversation } from './conversations.js';
import { createLiveCalls } from './live.js';
import { createTextChats } from './text-chat.js';
import { registerDictation } from './dictation.js';
import type { DictationOptions } from './dictation.js';
import { createChatFixture } from './chat-fixture.js';
import { createSessionFeed } from './hermes-sessions.js';
import { statusFixture } from './status-fixtures.js';
import type { HermesVoice } from './hermes.js';
import { pollPresence, unavailableBridge } from './presence.js';
import type { Chat, ChatServerMessage, ClientMessage, ConversationRow, HistoryMessage, Presence, ServerMessage } from '@kitbox/shared';

interface Options {
  origin: string;
  backendHost?: string;
  assets?: string;
  resultDelay?: number;
  liveVoice?: HermesVoice;
  livePresence?: { read: (signal: AbortSignal) => Promise<Presence>; owner: string; localMeter?: boolean };
  // Kit's Hermes session database, read-only, for the Status page (owner-only, with live presence).
  hermesState?: string;
  // Long dictation on the Chat page. With live presence, only the owner can reach it.
  dictation?: DictationOptions;
}
interface Call {
  socket: WebSocket;
  id: string;
  chatId: string;
  requests: Set<string>;
}

// Fixture chats are in memory; live calls are delegated to the scoped Hermes adapter.
export async function createSimulation({ origin, backendHost, assets, resultDelay = 1200, livePresence, liveVoice, hermesState, dictation }: Options) {
  if (hermesState && !livePresence) throw new Error('The Hermes session feed requires the owner-only live service.');
  if (livePresence && (!livePresence.owner.trim() || new URL(origin).protocol !== 'https:' ||
      !backendHost?.startsWith('127.0.0.1:'))) throw new Error('Live presence requires a private HTTPS owner and loopback backend.');
  if (liveVoice && !livePresence) throw new Error('Live voice requires the owner-only HTTPS service.');
  const meter = livePresence?.localMeter === true || !!liveVoice;
  const microphone = meter || (!!dictation && !!livePresence);
  const app = Fastify({ logger: false, bodyLimit: 1024 });
  const chats: Chat[] = [
    { id: 'fixture-1', title: 'Morning planning', completedTurns: 0 },
    { id: 'fixture-2', title: 'Project notes', completedTurns: 0 },
  ];
  const sockets = new Set<WebSocket>();
  const jobs = new Map<string, ReturnType<typeof setTimeout>>();
  let activeCall: Call | undefined;
  let completed = false;
  let nextChat = 3;
  // Synthetic prior chats for the Conversations panel. Clearly fixture data, never Hermes content.
  const startedAt = Date.now();
  const fixtureConversations: { chatId: string; title: string; minutes: number; running?: boolean; fromTalk?: boolean; history: HistoryMessage[] }[] = [
    { chatId: 'fixture-1', title: 'Morning planning', minutes: 12, fromTalk: true, history: [
      { role: 'you', text: 'What is on the fixture calendar today?' },
      { role: 'kit', text: 'Fixture history: a design review at 10 and the SYNTHETIC-HISTORY-MARKER dentist visit at 3.' },
    ] },
    { chatId: 'fixture-busy', title: 'Fixture long task', minutes: 3, running: true, history: [] },
    { chatId: 'fixture-2', title: 'Project notes', minutes: 60 * 26, history: [
      { role: 'you', text: 'Summarize the fixture project notes.' },
      { role: 'kit', text: 'Fixture history: three open items.' },
    ] },
    { chatId: 'fixture-untitled', title: '', minutes: 60 * 30, history: [{ role: 'you', text: 'Fixture question without a title.' }] },
    ...Array.from({ length: 20 }, (_, index) => ({ chatId: `fixture-older-${index + 1}`, title: `Older fixture chat ${index + 1}`,
      minutes: 60 * 24 * (3 + index), history: [{ role: 'kit' as const, text: `Older fixture reply ${index + 1}.` }] })),
  ];
  const handles = createConversationHandles();
  const fixtureProfile = 'fixture';
    function fixturePage(offset: number) {
    const rows: ConversationRow[] = fixtureConversations.slice(offset, offset + 20).map(chat => ({
      handle: handles.chat(chat.chatId, fixtureProfile), title: chat.title || 'Untitled conversation',
      lastActiveAt: startedAt - chat.minutes * 60_000, running: chat.running === true, fromTalk: chat.fromTalk === true,
    }));
    const next = offset + 20 < fixtureConversations.length ? handles.cursor(String(offset + 20), fixtureProfile) : undefined;
    return conversationPageSchema.parse({ rows, ...(next ? { nextCursor: next } : {}) });
  }
  let listing = 0;

  let realPresence = unavailableBridge;
  function presence(): Presence {
    if (livePresence) return realPresence;
    return presenceSchema.parse({
      state: jobs.size ? 'working' : completed ? 'finished' : 'standing_by',
      connection: 'all', tracking: 'limited', active: jobs.size, source: 'fixture', feed: 'available',
    });
  }
  function send(socket: WebSocket, message: ServerMessage) {
    if (socket.readyState !== socket.OPEN) return;
    // A long chat being opened can still be on its way to this socket.
    if (socket.bufferedAmount > 8 * 1024 * 1024) return socket.terminate();
    socket.send(JSON.stringify(serverMessageSchema.parse(message)));
  }
  const live = liveVoice ? createLiveCalls(liveVoice, send, event => console.info(JSON.stringify(event)), handles) : undefined;
  // The Chat page. In simulation it talks to a scripted Hermes, through the same code as live.
  const hermesChats = liveVoice ?? (livePresence ? undefined : createChatFixture());
  const texts = hermesChats ? createTextChats(hermesChats, (socket, message: ChatServerMessage) => {
    if (socket.readyState !== socket.OPEN) return;
    if (socket.bufferedAmount > 8 * 1024 * 1024) return socket.terminate();
    socket.send(JSON.stringify(chatServerMessageSchema.parse(message)));
  }, { handles, ...(liveVoice ? { log: event => console.info(JSON.stringify(event)) } : {}), ...(live ? { inCall: live.using } : {}) }) : undefined;
  // What every Hermes chat is doing, for the Status page. Every socket here is the owner's (see the
  // identity check below). It polls only while one is open.
  let sessionFeed: ReturnType<typeof createSessionFeed> | undefined;
  function publishPresence() {
    for (const socket of sockets) send(socket, { type: 'presence', presence: presence() });
  }
  function release(socket: WebSocket) {
    live?.release(socket);
    if (activeCall?.socket === socket) activeCall = undefined;
  }
  function command(socket: WebSocket, message: ClientMessage) {
    if (live) return live.command(socket, message);
    if (message.type.startsWith('live-')) return;
    const error = (code: 'busy' | 'chat_unavailable' | 'quota' | 'invalid_request' | 'resume_unavailable') =>
      send(socket, { type: 'error', callId: message.callId, code });
    if (message.type === 'start') {
      if (activeCall) return error('busy');
      if ((message.chatId === undefined) === (message.resume === undefined)) return error('invalid_request');
      if (message.resume !== undefined) {
        // Like the live path: a used, unknown or busy chat is refused with no new chat instead.
        const chatId = handles.takeChat(message.resume, fixtureProfile);
        const chat = fixtureConversations.find(item => item.chatId === chatId);
        if (!chat || chat.running || jobs.has(chat.chatId)) return error('resume_unavailable');
        if (message.quota) return error('quota');
        activeCall = { socket, id: message.callId, chatId: chat.chatId, requests: new Set() };
        send(socket, { type: 'live-history', callId: message.callId, messages: chat.history });
        send(socket, { type: 'phase', callId: message.callId, phase: 'listening' });
        return;
      }
      const chatId = message.chatId!;
      if (!chats.some(chat => chat.id === chatId) || jobs.has(chatId)) return error('chat_unavailable');
      if (message.quota) return error('quota');
      activeCall = { socket, id: message.callId, chatId, requests: new Set() };
      send(socket, { type: 'phase', callId: message.callId, phase: 'listening' });
      return;
    }
    const call = activeCall;
    if (!call || call.socket !== socket || call.id !== message.callId) return;
    if (message.type === 'end') return release(socket);
    if (message.type === 'interrupt') {
      send(socket, { type: 'phase', callId: call.id, phase: 'interrupted' });
      return;
    }
    if (message.type !== 'delegate') return;
    if (call.requests.has(message.requestId)) return;
    if (jobs.has(call.chatId) || call.requests.size >= 100) return error('busy');
    call.requests.add(message.requestId);
    send(socket, { type: 'phase', callId: call.id, phase: 'thinking' });
    const timer = setTimeout(() => {
      jobs.delete(call.chatId);
      completed = true;
      const chat = chats.find(item => item.id === call.chatId);
      if (chat) chat.completedTurns++;
      if (!livePresence) publishPresence();
      if (activeCall !== call) return;
      send(socket, { type: 'result', callId: call.id, requestId: message.requestId, text: 'Fixture task completed in the new chat.' });
      send(socket, { type: 'phase', callId: call.id, phase: 'speaking' });
    }, resultDelay);
    jobs.set(call.chatId, timer);
    if (!livePresence) publishPresence();
  }

  // Simulation uses an explicit preview origin and rejects cross-origin writes/upgrades.
  const allowedHosts = new Set([new URL(origin).host]);
  if (backendHost) allowedHosts.add(backendHost);
  app.addHook('onRequest', async (request, reply) => {
    if (!allowedHosts.has(request.headers.host ?? '')) return reply.code(403).send({ error: 'Forbidden host' });
    if (livePresence && (request.ip !== '127.0.0.1' ||
        request.headers['tailscale-user-login'] !== livePresence.owner)) {
      return reply.code(403).send({ error: 'Forbidden identity' });
    }
    if ((request.method !== 'GET' || request.url === '/events') && request.headers.origin !== origin) {
      return reply.code(403).send({ error: 'Forbidden origin' });
    }
    reply.header('Cache-Control', 'no-store').header('Permissions-Policy', microphone ? 'microphone=(self), camera=()' : 'microphone=(), camera=()');
  });
  await app.register(websocket, { options: { maxPayload: 1024 * 1024 } });
  if (dictation) await registerDictation(app, dictation);
  if (!live) {
    app.get('/api/chats', async () => chatsSchema.parse(chats));
    app.post('/api/chats', async (_, reply) => {
      // Bound fixture history while preserving ongoing work and the current call.
      if (chats.length >= 100) {
        const oldest = chats.findLastIndex(chat => chat.id !== activeCall?.chatId && !jobs.has(chat.id));
        if (oldest < 0) return reply.code(409).send({ error: 'Fixture chat limit' });
        chats.splice(oldest, 1);
      }
      const chat = chatSchema.parse({ id: `fixture-${nextChat++}`, title: `New chat ${nextChat - 1}`, completedTurns: 0 });
      chats.unshift(chat);
      return reply.code(201).send(chat);
    });
  }
  // Owner-gated by the hook above in live modes. Rows carry only handles, titles, times and flags.
  app.get<{ Querystring: { cursor?: unknown } }>('/api/conversations', async (request, reply) => {
    const raw = request.query.cursor;
    if (raw !== undefined && !conversationHandleSchema.safeParse(raw).success) return reply.code(400).send({ error: 'Invalid cursor' });
    const cursor = raw as string | undefined;
    if (!liveVoice) {
      const offset = cursor === undefined ? 0 : Number(handles.readCursor(cursor, fixtureProfile));
      if (!Number.isInteger(offset)) return reply.code(410).send({ error: 'List expired' });
      return fixturePage(offset);
    }
    if (listing >= 2) return reply.code(429).send({ error: 'Busy' });
    listing++;
    try {
      return conversationPageSchema.parse(await listConversations(liveVoice, handles, cursor, AbortSignal.timeout(15000)));
    } catch (error) {
      if (error instanceof ConversationCursorError) return reply.code(410).send({ error: 'List expired' });
      return reply.code(503).send({ error: 'Conversations unavailable' });
    } finally { listing--; }
  });
  // Read one listed chat without a call. The handle stays usable; the reply adds a fresh one to read
  // again and a single-use one to continue.
  app.get<{ Params: { handle: string } }>('/api/conversations/:handle', async (request, reply) => {
    const handle = request.params.handle;
    if (!conversationHandleSchema.safeParse(handle).success) return reply.code(400).send({ error: 'Invalid conversation' });
    if (!liveVoice) {
      const chatId = handles.peekChat(handle, fixtureProfile);
      const chat = fixtureConversations.find(item => item.chatId === chatId);
      if (!chat) return reply.code(410).send({ error: 'List expired' });
      if (chat.running || jobs.has(chat.chatId)) return reply.code(409).send({ error: 'In use' });
      return conversationViewSchema.parse({ messages: chat.history,
        handle: handles.chat(chat.chatId, fixtureProfile), continueHandle: handles.chat(chat.chatId, fixtureProfile) });
    }
    if (listing >= 2) return reply.code(429).send({ error: 'Busy' });
    listing++;
    try {
      return conversationViewSchema.parse(await readConversation(liveVoice, handles, handle, AbortSignal.timeout(15000)));
    } catch (error) {
      if (error instanceof ConversationExpiredError) return reply.code(410).send({ error: 'List expired' });
      if (error instanceof ConversationBusyError) return reply.code(409).send({ error: 'In use' });
      return reply.code(503).send({ error: 'Conversation unavailable' });
    } finally { listing--; }
  });
  // The Chat page's list. Owner-gated like the rest; rows carry sealed references, never Hermes IDs.
  app.get<{ Querystring: { cursor?: unknown } }>('/api/chat/conversations', async (request, reply) => {
    const cursor = request.query.cursor;
    if (cursor !== undefined && !conversationHandleSchema.safeParse(cursor).success) return reply.code(400).send({ error: 'Invalid cursor' });
    if (!texts) return reply.code(503).send({ error: 'Conversations unavailable' });
    try {
      return chatPageSchema.parse(await texts.list(cursor as string | undefined, AbortSignal.timeout(15000)));
    } catch (error) {
      if (error instanceof ConversationCursorError) return reply.code(410).send({ error: 'List expired' });
      return reply.code(503).send({ error: 'Conversations unavailable' });
    }
  });
  app.get<{ Params: { handle: string } }>('/api/chat/ref/:handle', async (request, reply) => {
    if (!conversationHandleSchema.safeParse(request.params.handle).success) return reply.code(400).send({ error: 'Invalid conversation' });
    const ref = texts?.refFor(request.params.handle);
    return ref ? { ref } : reply.code(410).send({ error: 'List expired' });
  });
  app.get('/api/presence', async () => presence());
  // Status page fixtures, in pure simulation only: never beside live presence or voice.
  if (!livePresence && !liveVoice) {
    app.get<{ Querystring: { scenario?: unknown; tier?: unknown; at?: unknown; live?: unknown } }>('/api/status/fixture', async (request, reply) => {
      const scenario = statusScenarioSchema.safeParse(request.query.scenario);
      const tier = statusFixtureTierSchema.safeParse(request.query.tier ?? 2);
      const at = typeof request.query.at === 'string' && /^\d{1,5}(\.\d{1,3})?$/.test(request.query.at) ? Number(request.query.at) : 0;
      if (!scenario.success || !tier.success) return reply.code(400).send({ error: 'Invalid fixture' });
      return statusFixture(scenario.data, at, tier.data as 0 | 1 | 2, undefined, { live: request.query.live === '1' });
    });
  }
  app.get('/events', { websocket: true }, socket => {
    if (sockets.size >= 16) return socket.close(1013);
    sockets.add(socket);
    const lastStatus = sessionFeed?.message();
    if (lastStatus) send(socket, lastStatus);
    if (live) send(socket, { type: 'live-mode', enabled: true });
    else if (meter) send(socket, { type: 'meter', enabled: true });
    let alive = true;
    const heartbeat = setInterval(() => {
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
      if (live) send(socket, { type: 'heartbeat' });
    }, 5000);
    socket.on('pong', () => { alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      clearInterval(heartbeat);
      sockets.delete(socket);
      release(socket);
      texts?.release(socket);
    });
    socket.on('message', (raw, binary) => {
      if (binary) return socket.close(1003);
      try {
        const value: unknown = JSON.parse(raw.toString());
        const chat = chatClientMessageSchema.safeParse(value);
        if (chat.success) { texts?.command(socket, chat.data); return; }
        const parsed = clientMessageSchema.safeParse(value);
        if (!parsed.success) return socket.close(1008);
        command(socket, parsed.data);
      } catch {
        socket.close(1008);
      }
    });
    send(socket, { type: 'presence', presence: presence() });
  });
  if (assets) {
    await app.register(fastifyStatic, { root: assets, wildcard: true });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api') && !request.url.startsWith('/events') && !request.url.startsWith('/assets/') && request.headers.accept?.includes('text/html')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'Not found' });
    });
  }
  let stopPresence: (() => void) | undefined;
  app.addHook('onReady', async () => {
    if (livePresence) {
      stopPresence = pollPresence(livePresence.read, snapshot => {
        realPresence = snapshot;
        publishPresence();
      });
      if (hermesState) {
        sessionFeed = createSessionFeed({
          path: hermesState, presence, watching: () => sockets.size > 0, log: text => console.warn(text),
          publish: message => { for (const socket of sockets) send(socket, message); },
        });
      }
    } else {
      const interval = setInterval(publishPresence, 1000);
      stopPresence = () => clearInterval(interval);
    }
  });
  app.addHook('preClose', async () => {
    stopPresence?.();
    sessionFeed?.stop();
    texts?.close();
    for (const socket of sockets) socket.terminate();
    for (const timer of jobs.values()) clearTimeout(timer);
    jobs.clear();
  });
  return app;
}
