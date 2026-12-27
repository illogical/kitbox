import { mkdtemp, readdir, readFile, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { serviceTranscriber } from './dictation.js';
import type { DictationOptions } from './dictation.js';
import { createSimulation } from './simulation.js';

const origin = 'http://127.0.0.1:5173';
const id = '11111111-2222-4333-8444-555555555555';
const wav = (fill = 0) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE'), Buffer.alloc(100, fill)]);
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });

async function server(change: Partial<DictationOptions> = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'kitbox-dictation-test-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  let calls = 0;
  const app = await createSimulation({ origin, dictation: { directory, transcribe: async () => ({ text: `words ${++calls}`, model: 'test-model' }), ...change } });
  cleanup.push(() => app.close());
  const headers = { host: '127.0.0.1:5173', origin };
  const put = (passage: number | string, body = wav(), recording = id) => app.inject({ method: 'PUT', url: `/api/dictation/${recording}/passages/${passage}`,
    headers: { ...headers, 'content-type': 'audio/wav' }, payload: body });
  return { app, directory, put, headers };
}

describe('dictation storage', () => {
  it('transcribes a passage once, keeps it, and deletes it on request', async () => {
    const { app, directory, put, headers } = await server();
    expect((await put(0)).json()).toEqual({ text: 'words 1' });
    expect((await put(0)).json()).toEqual({ text: 'words 1' });
    expect((await put(0, wav(1))).json()).toEqual({ text: 'words 2' });
    expect((await readdir(join(directory, id))).sort()).toEqual(['0.json', '0.txt', '0.wav', 'started']);
    expect((await app.inject({ method: 'DELETE', url: `/api/dictation/${id}`, headers })).statusCode).toBe(200);
    expect(await readdir(directory)).toEqual([]);
  });

  it('keeps the audio when transcription is down', async () => {
    const { directory, put } = await server({ transcribe: async () => { throw new Error('down'); } });
    expect((await put(0)).statusCode).toBe(503);
    expect(await readdir(join(directory, id))).toContain('0.wav');
  });

  it('refuses what it should', async () => {
    const { app, put, directory } = await server();
    expect((await put(0, Buffer.from('not audio'))).statusCode).toBe(400);
    expect((await put(1000)).statusCode).toBe(400);
    expect((await put(0, wav(), 'not-an-id')).statusCode).toBe(400);
    expect((await put(0, Buffer.concat([wav(), Buffer.alloc(2_000_000)]))).statusCode).toBe(413);
    const foreign = await app.inject({ method: 'DELETE', url: `/api/dictation/${id}`, headers: { host: '127.0.0.1:5173', origin: 'https://evil.example' } });
    expect(foreign.statusCode).toBe(403);
    expect(await readdir(directory)).toEqual([]);
    const crowded = await server({ keepFree: Number.MAX_SAFE_INTEGER });
    expect((await crowded.put(0)).statusCode).toBe(507);
    expect(await readdir(crowded.directory)).toEqual([]);
  });

  it('keeps a recording and its timing however old it is', async () => {
    const { directory, put } = await server();
    await put(0);
    const old = new Date(Date.now() - 400 * 24 * 60 * 60_000);
    await utimes(join(directory, id, 'started'), old, old);
    const again = await createSimulation({ origin, dictation: { directory, transcribe: async () => ({ text: '', model: 'test' }) } });
    await again.close();
    expect((await readdir(join(directory, id))).sort()).toEqual(['0.json', '0.txt', '0.wav', 'started']);
    const measured = JSON.parse(await readFile(join(directory, id, '0.json'), 'utf8'));
    expect(measured).toMatchObject({ model: 'test-model', audioSeconds: (112 - 44) / 32_000 });
    expect(measured.tookMs).toBeGreaterThanOrEqual(0);
  });

  it('only talks to a loopback transcription service', () => {
    expect(() => serviceTranscriber('http://example.com:17121')).toThrow();
    expect(() => serviceTranscriber('http://127.0.0.1:17121')).not.toThrow();
  });
});
