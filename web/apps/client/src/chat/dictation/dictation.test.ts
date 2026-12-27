import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatClient } from '../client';
import { createResampler, createSegmenter, wavFile } from './audio';
import type { StartCapture } from './capture';
import { correctNames, insertText } from './corrections';
import { Dictation } from './dictation';
import { joinChunks, memoryStore } from './store';

const rate = 16_000;
const tone = (seconds: number, level = .3) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, at) => Math.sin(at / 6) * level);
const quiet = (seconds: number) => tone(seconds, 0);

describe('audio', () => {
  it('brings any rate to 16 kHz without drifting', () => {
    for (const from of [48_000, 44_100, 16_000]) {
      const resample = createResampler(from);
      let length = 0;
      for (let block = 0; block < 100; block++) length += resample(new Float32Array(from / 100).fill(.5)).length;
      expect(Math.abs(length - rate)).toBeLessThanOrEqual(1);
    }
  });
  it('cuts at a pause once a passage is long enough, and never lets one pass the limit', () => {
    const toInt = (input: Float32Array) => createResampler(rate)(input);
    const segment = createSegmenter();
    expect(segment(toInt(tone(4)))).toEqual([]);
    expect(segment(toInt(quiet(1)))).toEqual([]);
    expect(segment(toInt(tone(8)))).toEqual([]);
    const [pause] = segment(toInt(quiet(1)));
    expect(pause! / rate).toBeCloseTo(13.3, 1);
    const cuts = [pause!, ...segment(toInt(tone(100)))];
    cuts.slice(1).forEach((cut, index) => {
      expect(cut - cuts[index]!).toBeLessThanOrEqual(30 * rate);
      expect(cut - cuts[index]!).toBeGreaterThanOrEqual(10 * rate);
    });
  });
  it('writes a WAV the service accepts and rejoins saved seconds', async () => {
    const bytes = new DataView(await wavFile(Int16Array.from([1, -2])).arrayBuffer());
    expect([bytes.byteLength, bytes.getUint32(24, true), bytes.getInt16(46, true)]).toEqual([48, rate, -2]);
    const chunks = [new Int16Array(rate).fill(1), new Int16Array(100).fill(2)];
    expect([...joinChunks(chunks, rate - 2, rate + 2)]).toEqual([1, 1, 2, 2]);
  });
});

describe('text', () => {
  it('corrects names and lists them, leaving ordinary words', () => {
    expect(correctNames('Save it to agent vault, then ask the LM API about resin eight and plaud.')).toEqual({
      text: 'Save it to AgentVault, then ask the LMApi about Resn8 and Plaud.', changed: ['AgentVault', 'LMApi', 'Resn8', 'Plaud'] });
    expect(correctNames('We read the memory API. A kit of boxes, an open window, AgentVault.')).toEqual({
      text: 'We read the MemoryAPI. A kit of boxes, an open window, AgentVault.', changed: ['MemoryAPI'] });
  });
  it('adds at the cursor without replacing anything', () => {
    expect(insertText('one three', 'two', 3)).toEqual({ draft: 'one two three', inserted: ' two' });
    expect(insertText('', 'two')).toEqual({ draft: 'two', inserted: 'two' });
    expect(insertText('one\n', 'two')).toEqual({ draft: 'one\ntwo', inserted: 'two' });
  });
});

describe('recording', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  function setup(recordings = memoryStore()) {
    let feed: (seconds: number, level?: number) => void = () => undefined;
    let lose = () => {};
    let stopped = 0;
    const start: StartCapture = async (onSamples, onLost) => {
      feed = (seconds, level) => onSamples(tone(seconds, level), rate);
      lose = onLost;
      return { async stop() { stopped++; } };
    };
    const server = { online: true, status: 200, puts: [] as string[], deletes: 0 };
    const request = (async (url: string, init: RequestInit) => {
      if (init.method === 'DELETE') { server.deletes++; return new Response('{}'); }
      if (!server.online) throw new TypeError('offline');
      server.puts.push(url.slice(url.lastIndexOf('/') + 1));
      return new Response(JSON.stringify({ text: `passage ${url.slice(url.lastIndexOf('/') + 1)} agent vault` }), { status: server.status });
    }) as typeof fetch;
    const chat = new ChatClient(() => true);
    const held = new Set<string>();
    const recorder = new Dictation(recordings, { key: id => chat.draftKey(id), add: (id, key, text) => chat.addText(id, key, text) }, start, request,
      async id => held.has(id) ? undefined : (held.add(id), () => held.delete(id)));
    const settle = () => new Promise<void>(resolve => setImmediate(resolve));
    return { recorder, chat, server, recordings, say: async (seconds: number) => { feed(seconds); await settle(); }, lose: () => lose(), settle, stopped: () => stopped };
  }

  it('uploads passages as it goes, then adds the corrected text once', async () => {
    const { recorder, chat, server, recordings, say, settle } = setup();
    chat.write('Before.');
    await recorder.start(chat.view.chatId);
    await say(31);
    await say(10);
    expect(server.puts).toEqual(['0']);
    expect(chat.view.draft).toBe('Before.');
    await recorder.stop();
    await settle();
    expect(server.puts).toEqual(['0', '1']);
    expect(chat.view.draft).toBe('Before. passage 0 AgentVault passage 1 AgentVault');
    const added = recorder.store.getState().added!;
    chat.replaceText(added.chatId, added.inserted, added.original);
    expect(chat.view.draft).toBe('Before. passage 0 agent vault passage 1 agent vault');
    expect(await recordings.list()).toEqual([]);
  });

  it('keeps the recording through a lost connection and sends it when it returns', async () => {
    const { recorder, chat, server, recordings, say, settle, stopped } = setup();
    server.online = false;
    await recorder.start(chat.view.chatId);
    await say(3);
    await recorder.stop();
    await settle();
    expect(stopped()).toBe(1);
    expect(recorder.store.getState().queue?.state).toBe('waiting');
    expect((await recordings.list())[0]).toMatchObject({ samples: 3 * rate, closed: true });
    server.online = true;
    recorder.retry();
    await settle();
    expect(chat.view.draft).toBe('passage 0 AgentVault');
  });

  it('says when transcription is down, and discards on request', async () => {
    const { recorder, chat, server, recordings, say, settle } = setup();
    server.status = 503;
    await recorder.start(chat.view.chatId);
    await say(2);
    await recorder.stop();
    await settle();
    expect(recorder.store.getState().queue).toMatchObject({ state: 'failed', reason: 'Transcription is not running' });
    await recorder.discard();
    expect(recorder.store.getState().queue).toBeUndefined();
    expect(await recordings.list()).toEqual([]);
    expect(server.deletes).toBe(1);
    expect(chat.view.draft).toBe('');
  });

  it('finishes a recording left by a closed page, losing at most the last second', async () => {
    const first = setup();
    await first.recorder.start(first.chat.view.chatId);
    await first.say(2.5); // the page dies here
    const second = setup(first.recordings);
    await second.recorder.recover();
    await second.settle();
    expect(second.chat.view.draft).toBe('passage 0 AgentVault');
    expect(second.recorder.store.getState().added?.note).toBe('The page closed while recording');
  });

  it('keeps what it has when the microphone is lost', async () => {
    const { recorder, chat, say, lose, settle } = setup();
    await recorder.start(chat.view.chatId);
    await say(2);
    lose();
    await settle();
    expect(recorder.store.getState().capture).toBe('off');
    expect(recorder.store.getState().added?.note).toBe('Recording was interrupted');
  });
});
