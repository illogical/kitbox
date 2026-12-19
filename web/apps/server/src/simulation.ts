import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import type { WebSocket } from 'ws';
import {
  clientMessageSchema, chatsSchema, chatSchema, presenceSchema, serverMessageSchema,
} from '@kitbox/shared';
import { createLiveCalls } from './live.js';
import type { HermesVoice } from './hermes.js';
import { pollPresence, unavailableBridge } from './presence.js';
import type { Chat, ClientMessage, Presence, ServerMessage } from '@kitbox/shared';

interface Options {
  origin: string;
  backendHost?: string;
  assets?: string;
  resultDelay?: number;
  liveVoice?: HermesVoice;
  livePresence?: { read: (signal: AbortSignal) => Promise<Presence>; owner: string; localMeter?: boolean };
}
interface Call {
  socket: WebSocket;
  id: string;
  chatId: string;
  requests: Set<string>;
}

// Fixture chats are in memory; live calls are delegated to the scoped Hermes adapter.
export async function createSimulation({ origin, backendHost, assets, resultDelay = 1200, livePresence, liveVoice }: Options) {
  if (livePresence && (!livePresence.owner.trim() || new URL(origin).protocol !== 'https:' ||
      !backendHost?.startsWith('127.0.0.1:'))) throw new Error('Live presence requires a private HTTPS owner and loopback backend.');
  if (liveVoice && !livePresence) throw new Error('Live voice requires the owner-only HTTPS service.');
  const meter = livePresence?.localMeter === true || !!liveVoice;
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
    if (socket.bufferedAmount > (liveVoice ? 512 * 1024 : 16 * 1024)) return socket.terminate();
    socket.send(JSON.stringify(serverMessageSchema.parse(message)));
  }
  const live = liveVoice ? createLiveCalls(liveVoice, send, event => console.info(JSON.stringify(event))) : undefined;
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
    const error = (code: 'busy' | 'chat_unavailable' | 'quota' | 'invalid_request') =>
      send(socket, { type: 'error', callId: message.callId, code });
    if (message.type === 'start') {
      if (activeCall) return error('busy');
      if (!chats.some(chat => chat.id === message.chatId) || jobs.has(message.chatId)) return error('chat_unavailable');
      if (message.quota) return error('quota');
      activeCall = { socket, id: message.callId, chatId: message.chatId, requests: new Set() };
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
    reply.header('Cache-Control', 'no-store').header('Permissions-Policy', meter ? 'microphone=(self), camera=()' : 'microphone=(), camera=()');
  });
  await app.register(websocket, { options: { maxPayload: liveVoice ? 512 * 1024 : 2048 } });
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
  app.get('/api/presence', async () => presence());
  app.get('/events', { websocket: true }, socket => {
    if (sockets.size >= 16) return socket.close(1013);
    sockets.add(socket);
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
    });
    socket.on('message', (raw, binary) => {
      if (binary) return socket.close(1003);
      try {
        const parsed = clientMessageSchema.safeParse(JSON.parse(raw.toString()));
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
    } else {
      const interval = setInterval(publishPresence, 1000);
      stopPresence = () => clearInterval(interval);
    }
  });
  app.addHook('preClose', async () => {
    stopPresence?.();
    for (const socket of sockets) socket.terminate();
    for (const timer of jobs.values()) clearTimeout(timer);
    jobs.clear();
  });
  return app;
}
