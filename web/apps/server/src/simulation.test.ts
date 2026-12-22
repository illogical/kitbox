import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSimulation } from './simulation.js';
import type { Socket } from 'node:net';
import type { FastifyInstance } from 'fastify';
import type { ServerMessage } from '@kitbox/shared';

const origin = 'http://127.0.0.1:5173';
const headers = { host: '127.0.0.1:5173', origin };
let app: FastifyInstance;
afterEach(async () => { await app?.close(); });

describe('fixture server', () => {
  it('rejects foreign host, missing origin and wrong origin', async () => {
    app = await createSimulation({ origin });
    expect((await app.inject({ url: '/api/chats' })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/chats', headers: { host: headers.host } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/chats', headers: { ...headers, origin: 'https://wrong.invalid' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/chats', headers })).statusCode).toBe(201);
    await expect(app.injectWS('/events', { headers: { host: headers.host } })).rejects.toThrow();
    await expect(app.injectWS('/events', { headers: { ...headers, origin: 'https://wrong.invalid' } })).rejects.toThrow();
    const response = await app.inject({ url: '/api/chats', headers });
    expect(response.headers['permissions-policy']).toBe('microphone=(), camera=()');
    expect(response.json()).toHaveLength(3);
  });
  it('keeps only the most recent 100 inactive fixture chats', async () => {
    app = await createSimulation({ origin });
    for (let i = 0; i < 101; i++) {
      expect((await app.inject({ method: 'POST', url: '/api/chats', headers })).statusCode).toBe(201);
    }
    const chats = (await app.inject({ url: '/api/chats', headers })).json();
    expect(chats).toHaveLength(100);
    expect(chats[0].id).toBe('fixture-103');
    expect(chats.at(-1).id).toBe('fixture-4');
  });
  it('accepts the configured HTTPS proxy origin and rejects a different origin', async () => {
    const httpsOrigin = 'https://talk.example.ts.net';
    const proxyHeaders = { host: 'talk.example.ts.net', origin: httpsOrigin };
    app = await createSimulation({ origin: httpsOrigin, backendHost: '127.0.0.1:17117' });
    expect((await app.inject({ url: '/api/chats', headers: proxyHeaders })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/chats', headers: proxyHeaders })).statusCode).toBe(201);
    expect((await app.inject({ method: 'POST', url: '/api/chats', headers: { ...proxyHeaders, origin } })).statusCode).toBe(403);
    await expect(app.injectWS('/events', { headers: { ...proxyHeaders, origin } })).rejects.toThrow();
    const socket = await app.injectWS('/events', { headers: proxyHeaders });
    socket.close();
  });
  it('rejects competing calls, preserves delegated work after hangup, and scopes results', async () => {
    const simulation = await createSimulation({ origin, resultDelay: 100 });
    app = simulation;
    await app.ready();
    const first = await simulation.injectWS('/events', { headers });
    const second = await simulation.injectWS('/events', { headers });
    const messages: ServerMessage[] = [];
    const other: ServerMessage[] = [];
    first.on('message', raw => messages.push(JSON.parse(raw.toString())));
    second.on('message', raw => other.push(JSON.parse(raw.toString())));
    const send = (socket: typeof first, value: object) => socket.send(JSON.stringify(value));
    send(first, { type: 'start', callId: 'first', chatId: 'fixture-1', quota: false });
    await expect.poll(() => messages.some(m => m.type === 'phase' && m.phase === 'listening')).toBe(true);
    send(second, { type: 'start', callId: 'second', chatId: 'fixture-2', quota: false });
    await expect.poll(() => other.some(m => m.type === 'error' && m.code === 'busy')).toBe(true);
    send(first, { type: 'delegate', callId: 'first', requestId: 'job' });
    send(first, { type: 'end', callId: 'first' });
    await expect.poll(() => other.some(m => m.type === 'presence' && m.presence.state === 'finished')).toBe(true);
    expect(messages.some(m => m.type === 'result')).toBe(false);
    expect(other.some(m => m.type === 'result')).toBe(false);
    expect((await app.inject({ url: '/api/chats', headers })).json()).toEqual([
      { id: 'fixture-1', title: 'Morning planning', completedTurns: 1 },
      { id: 'fixture-2', title: 'Project notes', completedTurns: 0 },
    ]);
    first.close(); second.close();
  });
});

describe('live presence preview', () => {
  it('sends the Hermes session feed to owner sockets only, and refuses it without live presence', async () => {
    const { fakeHermes, secret } = await import('./hermes-db.fixture.js');
    const hermes = fakeHermes();
    const now = Date.now();
    hermes.session('d', 'discord', now - 4000, { title: 'Dashboard demo' });
    hermes.user('d', now - 4000);
    hermes.calls('d', now - 3000, [hermes.call('c', 'terminal', { command: 'sleep 10' })]);
    await expect(createSimulation({ origin, hermesState: hermes.path })).rejects.toThrow(/live service/);
    const owner = 'owner@example.test';
    const liveOrigin = 'https://talk.example.ts.net';
    const ownerHeaders = { host: 'talk.example.ts.net', origin: liveOrigin, 'tailscale-user-login': owner };
    const socket = { remoteAddress: '127.0.0.1' } as Socket;
    const working = { state: 'working', connection: 'all', tracking: 'limited', active: 1, source: 'hermes', feed: 'available' } as const;
    app = await createSimulation({ origin: liveOrigin, backendHost: '127.0.0.1:17117', hermesState: hermes.path,
      livePresence: { owner, read: async () => working } });
    await app.ready();
    await expect(app.injectWS('/events', { headers: { ...ownerHeaders, 'tailscale-user-login': 'other@example.test' }, socket })).rejects.toThrow();
    const messages: ServerMessage[] = [];
    const ws = await app.injectWS('/events', { headers: ownerHeaders, socket }, { onInit: client => { client.on('message', raw => messages.push(JSON.parse(raw.toString()))); } });
    await expect.poll(() => messages.some(m => m.type === 'hermes-status' && m.runs.length === 1), { timeout: 3000 }).toBe(true);
    const status = messages.find(m => m.type === 'hermes-status')!;
    expect(status.type === 'hermes-status' && status.runs[0]).toMatchObject({ title: 'Dashboard demo', source: 'discord', steps: [{ label: 'Run sleep 10', status: 'running' }] });
    expect(JSON.stringify(messages)).not.toContain(secret);
    expect(JSON.stringify(messages.filter(m => m.type === 'presence'))).not.toMatch(/Dashboard demo|sleep/);
    ws.close();
  });
  it('gates HTTP and sockets by owner and sends shared presence independently of voice', async () => {
    const { projectPresence } = await import('./presence.js');
    const real = projectPresence({
      agent: 'Kit', state: 'working', observerConnection: 'some', tracking: 'limited', observedActive: 3,
    });
    const owner = 'owner@example.test';
    const origin = 'https://talk.example.ts.net';
    const headers = { host: 'talk.example.ts.net', origin, 'tailscale-user-login': owner };
    const socket = { remoteAddress: '127.0.0.1' } as Socket;
    const read = vi.fn(async () => real);
    app = await createSimulation({
      origin, backendHost: '127.0.0.1:17117', livePresence: { owner, read, localMeter: true }, resultDelay: 20,
    });
    for (const identity of [undefined, 'other@example.test']) {
      const denied = { host: headers.host, origin, ...(identity ? { 'tailscale-user-login': identity } : {}) };
      expect((await app.inject({ url: '/api/presence', headers: denied })).statusCode).toBe(403);
      await expect(app.injectWS('/events', { headers: denied, socket })).rejects.toThrow();
    }
    expect((await app.inject({ url: '/api/presence', headers: { ...headers, host: 'foreign.test' } })).statusCode).toBe(403);
    await expect(app.injectWS('/events', { headers: { ...headers, origin: 'https://foreign.test' }, socket })).rejects.toThrow();
    const authorized = await app.inject({ url: '/api/presence', headers });
    expect(authorized.headers['permissions-policy']).toBe('microphone=(self), camera=()');
    expect(authorized.json()).toEqual(real);
    const first = await app.injectWS('/events', { headers, socket });
    const second = await app.injectWS('/events', { headers, socket });
    const messages: ServerMessage[] = [];
    first.on('message', raw => messages.push(JSON.parse(raw.toString())));
    const send = (value: object) => first.send(JSON.stringify(value));
    send({ type: 'start', chatId: 'fixture-1', callId: 'call', quota: false });
    await expect.poll(() => messages.some(m => m.type === 'phase' && m.phase === 'listening')).toBe(true);
    send({ type: 'delegate', callId: 'call', requestId: 'job' });
    await expect.poll(() => messages.some(m => m.type === 'result')).toBe(true);
    expect((await app.inject({ url: '/api/presence', headers })).json()).toEqual(real);
    expect(messages.filter(m => m.type === 'presence').every(m => m.presence.state === 'working')).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
    first.close(); second.close();
  });
});

it('serves newly published asset names without returning the SPA HTML for missing assets', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const assets = await mkdtemp(join(tmpdir(), 'kitbox-assets-'));
  try {
    await mkdir(join(assets, 'assets'));
    await writeFile(join(assets, 'index.html'), '<html><body>fixture app</body></html>');
    app = await createSimulation({ origin, assets });
    await app.ready();
    // A new fingerprinted asset may appear after Fastify starts.
    await writeFile(join(assets, 'assets', 'new.js'), 'console.log("fixture");');
    const asset = await app.inject({ url: '/assets/new.js', headers: { ...headers, accept: 'text/html' } });
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['content-type']).toMatch(/javascript/);
    expect(asset.body).toBe('console.log("fixture");');
    expect((await app.inject({ url: '/assets/missing.js', headers: { ...headers, accept: 'text/html' } })).statusCode).toBe(404);
    expect((await app.inject({ url: '/conversation', headers: { ...headers, accept: 'text/html' } })).body).toContain('fixture app');
    expect((await app.inject({ url: '/api/missing', headers: { ...headers, accept: 'text/html' } })).statusCode).toBe(404);
  } finally {
    await app?.close();
    await rm(assets, { recursive: true, force: true });
  }
});

describe('conversations route', () => {
  it('pages fixture chats by 20 with opaque handles, continues one once, and refuses busy or reused chats', async () => {
    const simulation = await createSimulation({ origin, resultDelay: 50 });
    app = simulation;
    await app.ready();
    const first = await app.inject({ url: '/api/conversations', headers });
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    const page = first.json();
    expect(page.rows).toHaveLength(20);
    expect(page.rows.slice(0, 4).map((row: { title: string; running: boolean; fromTalk: boolean }) => [row.title, row.running, row.fromTalk]))
      .toEqual([['Morning planning', false, true], ['Fixture long task', true, false], ['Project notes', false, false],
        ['Untitled conversation', false, false]]);
    expect(JSON.stringify(page)).not.toMatch(/fixture-1|fixture-busy|SYNTHETIC/);
    const second = (await app.inject({ url: `/api/conversations?cursor=${page.nextCursor}`, headers })).json();
    expect(second.rows).toHaveLength(4);
    expect(second.nextCursor).toBeUndefined();
    expect((await app.inject({ url: '/api/conversations?cursor=bad', headers })).statusCode).toBe(400);
    expect((await app.inject({ url: `/api/conversations?cursor=${'A'.repeat(22)}`, headers })).statusCode).toBe(410);

    const socket = await simulation.injectWS('/events', { headers });
    const messages: ServerMessage[] = [];
    socket.on('message', raw => messages.push(JSON.parse(raw.toString())));
    const send = (value: object) => socket.send(JSON.stringify(value));
    send({ type: 'start', callId: 'busy', resume: page.rows[1].handle, quota: false });
    await expect.poll(() => messages).toContainEqual({ type: 'error', callId: 'busy', code: 'resume_unavailable' });
    send({ type: 'start', callId: 'both', chatId: 'fixture-1', resume: page.rows[0].handle, quota: false });
    await expect.poll(() => messages).toContainEqual({ type: 'error', callId: 'both', code: 'invalid_request' });
    send({ type: 'start', callId: 'continued', resume: page.rows[0].handle, quota: false });
    await expect.poll(() => messages.some(m => m.type === 'phase' && m.callId === 'continued')).toBe(true);
    expect(messages).toContainEqual({ type: 'live-history', callId: 'continued', messages: [
      { role: 'you', text: 'What is on the fixture calendar today?' },
      { role: 'kit', text: expect.stringContaining('SYNTHETIC-HISTORY-MARKER') },
    ] });
    send({ type: 'end', callId: 'continued' });
    send({ type: 'start', callId: 'again', resume: page.rows[0].handle, quota: false });
    await expect.poll(() => messages).toContainEqual({ type: 'error', callId: 'again', code: 'resume_unavailable' });
    // Continuing never adds a fixture chat.
    expect((await app.inject({ url: '/api/chats', headers })).json()).toHaveLength(2);
    socket.close();
  });

  it('opens a fixture chat for reading without a call, keeps its handle usable and refuses busy or unknown chats', async () => {
    app = await createSimulation({ origin, resultDelay: 50 });
    await app.ready();
    const page = (await app.inject({ url: '/api/conversations', headers })).json();
    const first = await app.inject({ url: `/api/conversations/${page.rows[0].handle}`, headers });
    expect([first.statusCode, first.headers['cache-control']]).toEqual([200, 'no-store']);
    const view = first.json();
    expect(view.messages[0]).toEqual({ role: 'you', text: 'What is on the fixture calendar today?' });
    expect(view.handle).not.toBe(page.rows[0].handle);
    expect(JSON.stringify(view)).not.toMatch(/fixture-1/);
    // Reading again with the listed or the returned handle still works.
    for (const handle of [page.rows[0].handle, view.handle]) {
      expect((await app.inject({ url: `/api/conversations/${handle}`, headers })).statusCode).toBe(200);
    }
    expect((await app.inject({ url: `/api/conversations/${page.rows[1].handle}`, headers })).statusCode).toBe(409);
    expect((await app.inject({ url: `/api/conversations/${'A'.repeat(22)}`, headers })).statusCode).toBe(410);
    expect((await app.inject({ url: '/api/conversations/bad', headers })).statusCode).toBe(400);
    // No chat is created by reading.
    expect((await app.inject({ url: '/api/chats', headers })).json()).toHaveLength(2);
  });

  it('serves live rows only to the owner, without previews or IDs, and logs nothing about them', async () => {
    const owner = 'owner@example.test';
    const httpsOrigin = 'https://talk.example.ts.net';
    const ownerHeaders = { host: 'talk.example.ts.net', origin: httpsOrigin, 'tailscale-user-login': owner };
    const request = vi.fn(async () => ({ sessions: [
      { session_id: 'SYNTHETIC-HERMES-ID', title: 'SYNTHETIC-LIVE-TITLE', source: 'local', message_count: 2, last_active_at: 1_700_000_000,
        running: false, preview: 'SYNTHETIC-PREVIEW', last_reply: 'SYNTHETIC-REPLY' },
      { session_id: 'discord-lane', title: 'Discord', source: 'discord', message_count: 9, last_active_at: 1_700_000_000 },
    ], next_cursor: null }));
    const close = vi.fn();
    const liveVoice = { profileHome: '/fixture/kit', connect: vi.fn(async () => ({ request, close })), negotiate: vi.fn() };
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const logged = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      app = await createSimulation({ origin: httpsOrigin, backendHost: '127.0.0.1:17117', liveVoice,
        livePresence: { owner, read: async () => { throw new Error('offline'); } } });
      for (const identity of [undefined, 'other@example.test']) {
        const denied = { host: ownerHeaders.host, origin: httpsOrigin, ...(identity ? { 'tailscale-user-login': identity } : {}) };
        expect((await app.inject({ url: '/api/conversations', headers: denied, remoteAddress: '127.0.0.1' })).statusCode).toBe(403);
        expect((await app.inject({ url: `/api/conversations/${'A'.repeat(22)}`, headers: denied, remoteAddress: '127.0.0.1' })).statusCode).toBe(403);
      }
      expect(liveVoice.connect).not.toHaveBeenCalled();
      const response = await app.inject({ url: '/api/conversations', headers: ownerHeaders, remoteAddress: '127.0.0.1' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const page = response.json();
      expect(page.rows).toEqual([{ handle: expect.any(String), title: 'SYNTHETIC-LIVE-TITLE', lastActiveAt: 1_700_000_000_000,
        running: false, fromTalk: false }]);
      expect(response.body).not.toMatch(/SYNTHETIC-(HERMES-ID|PREVIEW|REPLY)|Discord/);
      expect(close).toHaveBeenCalledOnce();
      request.mockRejectedValueOnce(new Error('SYNTHETIC-PRIVATE-FAILURE'));
      const failed = await app.inject({ url: '/api/conversations', headers: ownerHeaders, remoteAddress: '127.0.0.1' });
      expect([failed.statusCode, failed.body]).toEqual([503, JSON.stringify({ error: 'Conversations unavailable' })]);
      expect(JSON.stringify([...info.mock.calls, ...logged.mock.calls])).not.toMatch(/SYNTHETIC/);
    } finally { info.mockRestore(); logged.mockRestore(); }
  });
});
