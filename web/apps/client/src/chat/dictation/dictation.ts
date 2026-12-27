// Record, save, send, add. Audio is on the device before anything is uploaded, so a lost connection or a
// reload delays the text and never loses the recording. It adds to the message box and never sends.
import { createStore } from 'zustand/vanilla';
import { dictationMaxSeconds, dictationPassageSchema, dictationRate } from '@kitbox/shared';
import { uuid } from '../client';
import { createResampler, createSegmenter, loudness, wavFile } from './audio';
import type { Capture, StartCapture } from './capture';
import { correctNames } from './corrections';
import { chunkSamples } from './store';
import type { Recording, RecordingStore } from './store';

export interface Added { id: string; chatId: string; inserted: string; original: string; changed: string[]; note?: string }
export interface DictationState {
  capture: 'off' | 'starting' | 'recording' | 'stopping';
  recordingChat?: string;
  startedAt?: number;
  level: number;
  // The recording whose text is still to come, oldest first.
  queue?: { chatId: string; done: number; total: number; seconds: number; secondsLeft?: number; state: 'sending' | 'waiting' | 'failed'; reason?: string };
  problem?: string;
  lowSpace: boolean;
  added?: Added;
}
export interface Target {
  // Where recordings belong now, and how text goes in. Returns what was inserted.
  key: (chatId: string) => string;
  add: (chatId: string, chatKey: string, text: string) => string;
}

export type Claim = (id: string) => Promise<(() => void) | undefined>;
// Held for as long as this tab is working on a recording, and freed by the browser if the tab dies.
const browserClaim: Claim = id => {
  if (typeof navigator === 'undefined' || !navigator.locks) return Promise.resolve(() => undefined);
  return new Promise(resolve => {
    void navigator.locks.request(`kitbox-dictation-${id}`, { ifAvailable: true }, lock => {
      if (!lock) { resolve(undefined); return undefined; }
      return new Promise<void>(release => resolve(release));
    });
  });
};

const retryAfter = [2000, 5000, 10_000, 30_000];

export class Dictation {
  readonly store = createStore<DictationState>(() => ({ capture: 'off', level: 0, lowSpace: false }));
  private live: { recording: Recording; capture?: Capture; buffer: number[]; chunks: number; cuts: number[] } | undefined;
  private pending: Recording[] = [];
  private writes: Promise<unknown> = Promise.resolve();
  private sending = false;
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private speed = 0; // audio seconds transcribed per second waited
  private stopAsked = false;

  constructor(private readonly recordings: RecordingStore, private readonly target: Target, private readonly startCapture: StartCapture,
    private readonly request: typeof fetch = (...args) => fetch(...args), private readonly claim: Claim = browserClaim) {}

  private readonly held = new Map<string, () => void>();
  // Another tab may be recording or sending this one; it is left alone.
  private async hold(id: string) {
    const release = await this.claim(id);
    if (release) this.held.set(id, release);
    return !!release;
  }
  private async forget(id: string) {
    await this.recordings.remove(id);
    this.held.get(id)?.();
    this.held.delete(id);
  }

  // Anything left by a reload or a crash is finished off.
  async recover() {
    for (const recording of await this.recordings.list()) {
      if (this.held.has(recording.id) || !await this.hold(recording.id)) continue;
      if (!recording.closed) await this.close(recording, 'The page closed while recording');
      if (recording.samples) this.pending.push(recording);
      else await this.forget(recording.id);
    }
    void this.send();
  }

  async start(chatId: string) {
    if (this.store.getState().capture !== 'off') return;
    this.stopAsked = false;
    this.store.setState({ capture: 'starting', recordingChat: chatId, problem: undefined, added: undefined, lowSpace: false, level: 0 });
    const recording: Recording = { id: uuid(), chatId, chatKey: this.target.key(chatId), startedAt: Date.now(), samples: 0, cuts: [], texts: [], closed: false };
    const live = { recording, buffer: [] as number[], chunks: 0, cuts: [] as number[], capture: undefined as Capture | undefined };
    this.live = live;
    await this.hold(recording.id);
    let resample: ((input: Float32Array) => Int16Array) | undefined;
    const segment = createSegmenter();
    try {
      live.capture = await this.startCapture((input, rate) => {
        if (this.live !== live) return;
        const samples = (resample ??= createResampler(rate))(input);
        for (const sample of samples) live.buffer.push(sample);
        live.cuts.push(...segment(samples));
        this.store.setState({ level: Math.min(1, loudness(samples) * 6) });
        while (live.buffer.length >= chunkSamples) this.save(live, chunkSamples);
        if (recording.samples >= dictationMaxSeconds * dictationRate) void this.stop('Recording stopped at one hour');
      }, () => void this.stop('Recording was interrupted'));
    } catch (error) {
      this.live = undefined;
      this.held.get(recording.id)?.();
      this.held.delete(recording.id);
      const denied = error instanceof Error && ['NotAllowedError', 'SecurityError'].includes(error.name);
      this.store.setState({ capture: 'off', recordingChat: undefined, problem: denied ? 'Microphone permission was not given' : 'The microphone could not be started' });
      return;
    }
    this.store.setState({ capture: 'recording', startedAt: Date.now() });
    if (this.stopAsked) await this.stop();
    void this.checkSpace();
  }

  async stop(note?: string) {
    const live = this.live;
    if (!live) return;
    if (!live.capture) { this.stopAsked = true; return; }
    if (this.store.getState().capture !== 'recording') return;
    this.store.setState({ capture: 'stopping' });
    await live.capture.stop();
    if (live.buffer.length) this.save(live, live.buffer.length);
    await this.writes;
    if (this.live !== live) return;
    this.live = undefined;
    await this.close(live.recording, note);
    this.store.setState({ capture: 'off', recordingChat: undefined, startedAt: undefined, level: 0 });
    if (live.recording.samples) {
      if (!this.pending.includes(live.recording)) this.pending.push(live.recording);
      this.show();
      void this.send();
    } else {
      this.store.setState({ problem: 'No sound was recorded' });
      await this.forget(live.recording.id);
    }
  }

  // Throws the recording in progress away, or else the one waiting for its text.
  async discard() {
    const live = this.live;
    let id: string | undefined;
    if (live) {
      this.live = undefined;
      id = live.recording.id;
      await live.capture?.stop();
      this.store.setState({ capture: 'off', recordingChat: undefined, startedAt: undefined, level: 0 });
    } else id = this.pending[0]?.id;
    if (!id) return;
    await this.writes;
    this.pending = this.pending.filter(item => item.id !== id);
    await this.forget(id);
    this.show();
    await this.deleteKept(id);
    void this.send();
  }

  retry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    const queue = this.store.getState().queue;
    if (queue) this.store.setState({ queue: { ...queue, state: 'sending' } });
    void this.send();
  }

  async deleteNow() {
    const added = this.store.getState().added;
    if (!added) return;
    const deleted = await this.deleteKept(added.id);
    this.store.setState(deleted ? { added: undefined } : { problem: 'Could not delete the recording · it is still on KitBox' });
  }
  dismiss() { this.store.setState({ added: undefined, problem: undefined }); }
  undone() { const added = this.store.getState().added; if (added) this.store.setState({ added: { ...added, changed: [] } }); }

  private async deleteKept(id: string) {
    try { return (await this.request(`/api/dictation/${id}`, { method: 'DELETE' })).ok; } catch { return false; }
  }

  private save(live: NonNullable<Dictation['live']>, count: number) {
    const samples = Int16Array.from(live.buffer.splice(0, count));
    const index = live.chunks++;
    const recording = live.recording;
    recording.samples += samples.length;
    const ready = live.cuts.filter(cut => cut <= recording.samples);
    live.cuts = live.cuts.filter(cut => cut > recording.samples);
    this.writes = this.writes.then(async () => {
      await this.recordings.chunk(recording.id, index, samples);
      // A passage is offered for upload only once its audio is saved.
      recording.cuts.push(...ready);
      await this.recordings.put(recording);
      if (ready.length) {
        if (!this.pending.includes(recording)) this.pending.push(recording);
        this.show();
        void this.send();
      }
    }).catch(() => {
      this.store.setState({ problem: 'This device has no room to save more audio' });
      void this.stop('Recording stopped: no room left on this device');
    });
  }

  private async close(recording: Recording, note?: string) {
    recording.closed = true;
    if (note) recording.note = note;
    if (recording.samples > (recording.cuts.at(-1) ?? 0)) recording.cuts.push(recording.samples);
    await this.recordings.put(recording).catch(() => undefined);
  }

  private show(state: 'sending' | 'waiting' | 'failed' = 'sending', reason?: string) {
    const recording = this.pending[0];
    if (!recording) return this.store.setState({ queue: undefined });
    const done = recording.texts.length, total = recording.cuts.length;
    const left = recording.samples - (done ? recording.cuts[done - 1]! : 0);
    this.store.setState({ queue: { chatId: recording.chatId, done, total, seconds: Math.round(recording.samples / dictationRate), state,
      ...(reason ? { reason } : {}), ...(this.speed && done ? { secondsLeft: Math.ceil(left / dictationRate / this.speed) } : {}) } });
  }

  private async send() {
    if (this.sending || this.retryTimer) return;
    this.sending = true;
    try {
      for (let recording = this.pending[0]; recording; recording = this.pending[0]) {
        const passage = recording.texts.length;
        if (passage >= recording.cuts.length) {
          if (!recording.closed) break; // more is on its way
          await this.finish(recording);
          continue;
        }
        this.show();
        const start = passage ? recording.cuts[passage - 1]! : 0, end = recording.cuts[passage]!;
        const audio = await this.recordings.read(recording.id, start, end);
        const began = Date.now();
        let response: Response;
        try {
          response = await this.request(`/api/dictation/${recording.id}/passages/${passage}`, { method: 'PUT', headers: { 'Content-Type': 'audio/wav' },
            body: wavFile(audio), signal: AbortSignal.timeout(90_000) });
        } catch {
          if (this.pending[0] !== recording) continue;
          this.show('waiting');
          this.retryTimer = setTimeout(() => { this.retryTimer = undefined; void this.send(); }, retryAfter[Math.min(this.failures++, retryAfter.length - 1)]);
          break;
        }
        const body = response.ok ? dictationPassageSchema.safeParse(await response.json().catch(() => undefined)) : undefined;
        // Discarded meanwhile: the upload may have landed after the delete.
        if (this.pending[0] !== recording) { await this.deleteKept(recording.id); continue; }
        if (!body?.success) {
          this.show('failed', response.status === 503 ? 'Transcription is not running' : response.status === 507 ? 'KitBox has no room for more audio' : 'KitBox did not take the audio');
          break;
        }
        this.failures = 0;
        this.speed = (end - start) / dictationRate / Math.max(.2, (Date.now() - began) / 1000);
        recording.texts.push(body.data.text);
        await this.recordings.put(recording);
      }
    } finally { this.sending = false; }
  }

  private async finish(recording: Recording) {
    const original = recording.texts.map(text => text.trim()).filter(Boolean).join(' ');
    const { text, changed } = correctNames(original);
    const inserted = text ? this.target.add(recording.chatId, recording.chatKey, text) : '';
    this.pending.shift();
    await this.forget(recording.id);
    this.show();
    this.store.setState(text
      ? { added: { id: recording.id, chatId: recording.chatId, inserted, original: inserted.replace(text, original), changed, ...(recording.note ? { note: recording.note } : {}) } }
      : { problem: 'No speech was found in that recording' });
  }

  private async checkSpace() {
    try {
      const { quota, usage } = await navigator.storage.estimate();
      if (quota !== undefined && usage !== undefined && quota - usage < 150e6) this.store.setState({ lowSpace: true });
    } catch { /* not every browser says */ }
  }
}
