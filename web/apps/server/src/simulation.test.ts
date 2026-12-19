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
