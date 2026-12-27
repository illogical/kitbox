// Dictation audio and text, kept on this host for a week. Both are private: nothing here is logged, and
// nothing reaches presence or the panel. Transcription is a separate loopback service.
import { mkdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { dictationIdSchema, dictationInfoSchema, dictationMaxPassages, dictationPassageSchema, dictationPassageSeconds, dictationRate } from '@kitbox/shared';

export interface Transcript { text: string; model: string }
export type Transcribe = (wav: Buffer, signal: AbortSignal) => Promise<Transcript>;
export interface DictationOptions { directory: string; transcribe: Transcribe; keepFree?: number }

const passageLimit = dictationRate * 2 * (dictationPassageSeconds + 5) + 1024;

export function serviceTranscriber(address: string): Transcribe {
  const url = new URL('/transcribe', address);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw new Error('Transcription must be a loopback HTTP service.');
  return async (wav, signal) => {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(wav), signal });
    if (!response.ok) throw new Error('Transcription failed.');
    const body = await response.json() as { text?: unknown; model?: unknown };
    return { text: dictationPassageSchema.shape.text.parse(body.text), model: typeof body.model === 'string' ? body.model : 'unknown' };
  };
}

const isWav = (body: unknown): body is Buffer => Buffer.isBuffer(body) && body.length > 44 &&
  body.toString('latin1', 0, 4) === 'RIFF' && body.toString('latin1', 8, 12) === 'WAVE';

// Recordings stay until the owner deletes them, so that later models can be compared on the same audio.
export async function registerDictation(app: FastifyInstance, { directory, transcribe, keepFree = 10 * 1024 ** 3 }: DictationOptions) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const full = async (bytes: number) => { const disk = await statfs(directory); return disk.bavail * disk.bsize - bytes < keepFree; };

  app.addContentTypeParser('audio/wav', { parseAs: 'buffer' }, (_, body, done) => done(null, body));
  app.get('/api/dictation', async () => dictationInfoSchema.parse({ available: true }));

  app.put<{ Params: { id: string; passage: string } }>('/api/dictation/:id/passages/:passage', { bodyLimit: passageLimit }, async (request, reply) => {
    const id = dictationIdSchema.safeParse(request.params.id);
    const passage = /^\d{1,4}$/.test(request.params.passage) ? Number(request.params.passage) : -1;
    const wav = request.body;
    if (!id.success || passage < 0 || passage >= dictationMaxPassages || !isWav(wav)) return reply.code(400).send({ error: 'Invalid passage' });
    const folder = join(directory, id.data);
    const audio = join(folder, `${passage}.wav`), words = join(folder, `${passage}.txt`), measured = join(folder, `${passage}.json`);
    // A repeat of a passage already done answers from disk.
    const [saved, text] = await Promise.all([readFile(audio).catch(() => undefined), readFile(words, 'utf8').catch(() => undefined)]);
    if (saved?.equals(wav) && text !== undefined) return dictationPassageSchema.parse({ text });
    if (await full(wav.length)) return reply.code(507).send({ error: 'Dictation storage is full' });
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(join(folder, 'started'), '', { flag: 'wx', mode: 0o600 }).catch(() => undefined);
    await Promise.all([rm(words, { force: true }), rm(measured, { force: true })]);
    await writeFile(audio, wav, { mode: 0o600 });
    let result: Transcript;
    const began = performance.now();
    try { result = await transcribe(wav, AbortSignal.timeout(60_000)); }
    catch { return reply.code(503).send({ error: 'Transcription unavailable' }); }
    const tookMs = Math.round(performance.now() - began);
    const done = dictationPassageSchema.parse({ text: result.text.slice(0, 20_000) });
    // Deleted while it was being transcribed: do not bring it back.
    if (!await stat(audio).catch(() => undefined)) return reply.code(410).send({ error: 'Deleted' });
    // The text is as the model gave it, before any name correction.
    await writeFile(measured, JSON.stringify({ model: result.model, audioSeconds: (wav.length - 44) / (dictationRate * 2), tookMs, at: new Date().toISOString() }), { mode: 0o600 });
    await writeFile(words, done.text, { mode: 0o600 });
    return done;
  });

  app.delete<{ Params: { id: string } }>('/api/dictation/:id', async (request, reply) => {
    const id = dictationIdSchema.safeParse(request.params.id);
    if (!id.success) return reply.code(400).send({ error: 'Invalid recording' });
    await rm(join(directory, id.data), { recursive: true, force: true });
    return { deleted: true };
  });
}
