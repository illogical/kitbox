import { hkdfSync, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { isAbsolute, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { hermesObjectSchema as object, hermesVoiceStatusSchema as status, hermesVoiceAnswerSchema as answer, hermesReleaseSchema, hermesTicketSchema } from '@kitbox/shared';

type Json = Record<string, unknown>;
export type VoiceErrorCode = 'hermes_unavailable' | 'subscription_unavailable' | 'quota' | 'voice_unavailable' | 'resume_unavailable';
export class VoiceError extends Error {
  constructor(readonly code: VoiceErrorCode) { super(code); }
}
// Hermes answered the request with an error, as opposed to the connection failing.
export class GatewayRefusal extends VoiceError {
  constructor() { super('hermes_unavailable'); }
}
export interface HermesGateway {
  request(method: string, params: Json): Promise<Json>;
  close(): void;
}
export interface HermesVoice {
  profileHome: string;
  // Seals chat references for the browser. Derived from the private deployment token, so they outlive a restart.
  sealKey?: Buffer;
  // voice: false skips the subscription check, for a connection that only lists chats.
  connect(signal: AbortSignal, event: (event: Json) => void, lost: () => void, options?: { voice?: boolean }): Promise<HermesGateway>;
  negotiate(sdp: string, signal: AbortSignal, history?: readonly object[]): Promise<{ sdp: string; greeting: string }>;
}

// Only a file path is configured in the service environment. The token itself is never logged.
export async function readDeploymentToken(path: string) {
  const repo = await realpath(fileURLToPath(new URL('../../../../', import.meta.url)));
  if (!isAbsolute(path)) throw new Error('Hermes token must be an absolute private file path.');
  const resolved = await realpath(path);
  const inside = relative(repo, resolved);
  if (!inside || (!inside.startsWith('..' + '/') && inside !== '..')) {
    throw new Error('Hermes token file must be outside the repository.');
  }
  const file = await open(resolved, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0 || stat.size > 4096) {
      throw new Error('Hermes token file must be owned by the service user and private.');
    }
    const token = (await file.readFile('utf8')).trim();
    if (!/^[A-Za-z0-9_-]{43,256}$/.test(token)) throw new Error('Invalid Hermes deployment token format.');
    return token;
  } finally { await file.close(); }
}

interface Config { origin: string; port: number; profile: string; profileHome: string; token: string }
export function createHermesVoice(config: Config): HermesVoice {
  const publicUrl = new URL(config.origin);
  if (publicUrl.protocol !== 'https:' || publicUrl.origin !== config.origin || !publicUrl.hostname.endsWith('.ts.net') ||
      !Number.isInteger(config.port) || config.port < 1 || config.port > 65535 ||
      !/^[A-Za-z0-9_-]+$/.test(config.profile) || !isAbsolute(config.profileHome)) {
    throw new Error('Invalid private Hermes gateway configuration.');
  }
  const base = `http://127.0.0.1:${config.port}`;
  const profile = encodeURIComponent(config.profile);
  const headers = { Host: publicUrl.host, Authorization: `Bearer ${config.token}`, Origin: publicUrl.origin };
  async function http(path: string, signal: AbortSignal, body?: Json, timeout = 10000): Promise<unknown> {
    const response = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
    });
    // Never forward provider error bodies or secrets. Bound the response, including an unsuccessful one.
    const reader = response.body?.getReader();
    if (!reader) throw new VoiceError('hermes_unavailable');
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > 1024 * 1024) throw new VoiceError('hermes_unavailable');
        chunks.push(value);
      }
      const body = Buffer.concat(chunks).toString('utf8');
      if (!response.ok) {
        const quota = response.status === 429 || (response.status === 502 && /(?:quota|usage limit|rate limit|allowance|\b429\b)/i.test(body));
        throw new VoiceError(quota ? 'quota' : response.status === 401 || response.status === 403
          ? 'hermes_unavailable' : 'voice_unavailable');
      }
      return JSON.parse(body);
    } finally { await reader.cancel().catch(() => {}); }
  }
  async function requireSubscription(signal: AbortSignal) {
    const result = await http(`/api/audio/voice-live/status?profile=${profile}`, signal);
    if (!status.safeParse(result).success) throw new VoiceError('subscription_unavailable');
  }
  return {
    profileHome: config.profileHome,
    sealKey: Buffer.from(hkdfSync('sha256', config.token, '', 'kitbox-chat-ref', 32)),
    async connect(signal, event, lost, options) {
      const ticket = hermesTicketSchema.parse(
        await http(`/api/webapp/socket-ticket?socket=gateway&profile=${profile}`, signal, {})).ticket;
      signal.throwIfAborted();
      const socket = new WebSocket(`ws://127.0.0.1:${config.port}/api/ws?native_dial=browser&profile=${profile}`,
        ['hermes-gateway-v1', `hermes-gateway-ticket.${ticket}`], {
          headers: { Host: publicUrl.host, Origin: publicUrl.origin }, maxPayload: 4 * 1024 * 1024,
          handshakeTimeout: 10000,
        });
      const gateway = await gatewayConnection(socket, signal, event, lost);
      try {
        const runtime = await gateway.request('runtime.describe', {});
        if (runtime.profile_id !== config.profileHome) throw new Error('Unexpected Hermes profile');
        if (options?.voice !== false) await requireSubscription(signal);
        return gateway;
      } catch (error) { gateway.close(); throw error; }
    },
    async negotiate(sdp, signal, history = []) {
      // Check the auth selection immediately before every mint. Hermes owns provider credential selection.
      await requireSubscription(signal);
      const raw = await http(`/api/audio/voice-live/session?profile=${profile}`, signal,
        { engine: 'gpt-live', sdp, history }, 45000);
      const result = answer.safeParse(raw);
      if (!result.success) {
        // A release ID signifies a Nous-credits session. Release it if the profile changed during setup.
        const release = hermesReleaseSchema.safeParse(raw);
        if (release.success) await http(`/api/audio/voice-live/release?profile=${profile}`, AbortSignal.timeout(5000),
          { engine: 'gpt-live', release_id: release.data.release_id }).catch(() => {});
        throw new VoiceError('subscription_unavailable');
      }
      return { sdp: result.data.transport.sdp, greeting: result.data.greeting };
    },
  };
}

async function gatewayConnection(socket: WebSocket, signal: AbortSignal, event: (event: Json) => void,
  lost: () => void): Promise<HermesGateway> {
  const pending = new Map<string, { resolve: (value: Json) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  const ready = Promise.withResolvers<void>();
  let closed = false;
  let connected = false;
  let alive = true;
  const deadline = setTimeout(() => close(true), 10000);
  const heartbeat = setInterval(() => {
    if (!alive || socket.readyState !== WebSocket.OPEN) return close(true);
    alive = false;
    socket.ping();
  }, 5000);
  function close(unexpected: boolean) {
    if (closed) return;
    closed = true;
    clearTimeout(deadline);
    clearInterval(heartbeat);
    signal.removeEventListener('abort', abort);
    ready.reject(new VoiceError('hermes_unavailable'));
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(new VoiceError('hermes_unavailable'));
    }
    pending.clear();
    socket.terminate();
    if (unexpected && connected) lost();
  }
  function abort() { close(false); }
  socket.on('error', () => close(true));
  socket.on('close', () => close(true));
  socket.on('pong', () => { alive = true; });
  socket.on('message', (raw, binary) => {
    try {
      if (binary) throw new Error('Unexpected binary frame');
      const frame = object.parse(JSON.parse(raw.toString()));
      if (frame.jsonrpc !== '2.0') throw new Error('Unexpected protocol');
      if (frame.method === 'event') {
        const params = object.parse(frame.params);
        if (params.type === 'gateway.ready') {
          if (object.parse(params.payload).session_authority !== true) throw new Error('Canonical gateway required');
          connected = true;
          clearTimeout(deadline);
          ready.resolve();
        } else if (connected) event(params);
      } else if (typeof frame.id === 'string') {
        const item = pending.get(frame.id);
        if (!item) return;
        pending.delete(frame.id);
        clearTimeout(item.timer);
        if (frame.error) item.reject(new GatewayRefusal());
        else if (!object.safeParse(frame.result).success) item.reject(new VoiceError('hermes_unavailable'));
        else item.resolve(object.parse(frame.result));
      }
    } catch { close(true); }
  });
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  await ready.promise;
  return {
    close: () => close(false),
    request(method, params) {
      if (closed || socket.readyState !== WebSocket.OPEN || pending.size >= 8) return Promise.reject(new VoiceError('hermes_unavailable'));
      const id = randomUUID();
      const promise = Promise.withResolvers<Json>();
      const timer = setTimeout(() => close(true), 30000);
      pending.set(id, { ...promise, timer });
      socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }), error => { if (error) close(true); });
      return promise.promise;
    },
  };
}
