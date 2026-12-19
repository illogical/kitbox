import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHermesVoice, readDeploymentToken } from './hermes.js';

const config = { origin: 'https://hermes.example.ts.net', port: 9120, profile: 'default', profileHome: '/fixture/kit', token: 'fixture-token' };
const subscription = { ok: true, selected: 'gpt-live', mode: 'gpt-live', available: true,
  engines: { 'gpt-live': { available: true, auth: 'subscription', source: 'ChatGPT subscription', credentials: { subscription: true } } } };
afterEach(() => vi.unstubAllGlobals());

describe('Hermes authenticated subscription adapter', () => {
  it('requires the subscription configuration and preserves exact SDP, exposing only the answer', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(subscription))
      .mockResolvedValueOnce(Response.json({ ok: true, engine: 'gpt-live', protocol: 'frameless_bidi',
        transport: { type: 'webrtc', sdp: 'v=0\r\nanswer\r\n' }, greeting: 'Hello', session: { id: 'private' } }));
    vi.stubGlobal('fetch', fetch);
    const signal = new AbortController().signal;
    expect(await createHermesVoice(config).negotiate('v=0\r\noffer\r\n', signal))
      .toEqual({ sdp: 'v=0\r\nanswer\r\n', greeting: 'Hello' });
    expect(fetch.mock.calls[0]![0]).toBe('http://127.0.0.1:9120/api/audio/voice-live/status?profile=default');
    expect(fetch.mock.calls[1]![0]).toBe('http://127.0.0.1:9120/api/audio/voice-live/session?profile=default');
    expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({ engine: 'gpt-live', sdp: 'v=0\r\noffer\r\n', history: [] });
    expect(fetch.mock.calls[1]![1].headers.Authorization).toBe('Bearer fixture-token');
    expect(fetch.mock.calls[1]![1].redirect).toBe('error');
  });
  it('refuses auto fallback before minting, and maps a wrapped quota refusal without exposing its body', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({
      ...subscription, engines: { 'gpt-live': { ...subscription.engines['gpt-live'], auth: 'auto' } },
    }));
    vi.stubGlobal('fetch', fetch);
    const voice = createHermesVoice(config);
    const signal = new AbortController().signal;
    await expect(voice.negotiate('v=0\r\n', signal)).rejects.toThrow('subscription_unavailable');
    expect(fetch).toHaveBeenCalledOnce();
    fetch.mockResolvedValueOnce(Response.json(subscription))
      .mockResolvedValueOnce(Response.json({ detail: 'ChatGPT usage limit reached; private fixture' }, { status: 502 }));
    await expect(voice.negotiate('v=0\r\n', signal)).rejects.toThrow('quota');
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it('accepts a separate private token file and rejects broad file permissions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'kitbox-token-fixture-'));
    const file = join(directory, 'token');
    try {
      await writeFile(file, 'f'.repeat(43), { mode: 0o600 });
      expect(await readDeploymentToken(file)).toBe('f'.repeat(43));
      await chmod(file, 0o644);
      await expect(readDeploymentToken(file)).rejects.toThrow('private');
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
