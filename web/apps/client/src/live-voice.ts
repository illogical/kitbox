import type { CallPhase, ClientMessage, LiveReport, ServerMessage } from '@kitbox/shared';
import { speechLevel } from './level';
import { silentSink } from './transcript';
import type { TranscriptSink } from './transcript';

type LiveMessage = Extract<ServerMessage, { type: 'live-answer' | 'live-result' | 'live-notice' | 'live-activity' }>;
type CallMedia = { stream: MediaStream; context: AudioContext };
export type Fragment = { speaker: 'user' | 'assistant'; text: string };
export type VoiceDiagnostic = 'connection' | 'input' | 'request' | 'output';

// The subscription WebRTC session speaks Hermes' GPT-Live frameless_bidi dialect.
// It limits each context append to 500 UTF-8 bytes.
export function commentaryFrames(text: string, delegationId?: string) {
  const encoder = new TextEncoder();
  const pieces: string[] = [];
  let piece = '';
  let bytes = 0;
  for (const character of text) {
    const size = encoder.encode(character).length;
    if (bytes + size > 500) { pieces.push(piece); piece = ''; bytes = 0; }
    piece += character;
    bytes += size;
  }
  if (piece) pieces.push(piece);
  return pieces.map(text => ({
    type: delegationId ? 'delegation.context.append' : 'session.context.append',
    ...(delegationId ? { delegation_item_id: delegationId } : {}),
    channel: 'speakable', content: [{ type: 'input_text', text }],
  }));
}

export function taskIntent(text: string): 'cancel' | 'steer' | 'end' | 'request' {
  const words = text.trim().toLowerCase().replace(/[.!?]+$/, '');
  if (/^(?:goodbye|bye|hang up|end (?:the |this )?call|end conversation)$/.test(words)) return 'end';
  if (/^(?:cancel|stop|abort)(?: (?:that|it|the task|the request|what you(?:'re| are) doing))?$/.test(words)) return 'cancel';
  if (/^(?:actually\b|instead\b|change\b|make that\b|use\b|correction\b|wait\b|no[, ]|also\b)/.test(words)) return 'steer';
  return 'request';
}

export type ReplyCue = 'none' | 'generated' | 'no-audio';

// What Hermes receives as a delegated turn's voice context: Talk keeps the newest fragments and
// Hermes keeps the newest characters of the labelled text (gateway/session_surface.py,
// _VOICE_CONTEXT_LIMIT, Hermes a6a705983d7). The cap is a temporary workaround; change it here.
export const handoffLimits = { fragments: 100, hermesChars: 6000, talkChars: 12000 };

const labelled = (fragment: Fragment) => `${fragment.speaker === 'user' ? 'User' : 'Voice'}: ${fragment.text}`;

// How full the handoff window is (0–1): the length of the labelled text handoffContext joins, or
// the fragment count, whichever is nearer its limit. Counts only; no text leaves here for it.
export function handoffFraction(fragments: readonly Fragment[]) {
  const chars = fragments.reduce((sum, fragment) => sum + labelled(fragment).length, Math.max(0, fragments.length - 1));
  return Math.min(1, Math.max(chars / handoffLimits.hermesChars, fragments.length / handoffLimits.fragments));
}

// The labelled text sent as a delegated turn's context.
export const handoffContext = (fragments: readonly Fragment[]) => fragments.map(labelled).join('\n').slice(-handoffLimits.talkChars);

export class LiveVoiceSession {
  private readonly peer = new RTCPeerConnection();
  private readonly events = this.peer.createDataChannel('oai-events');
  private readonly fragments: Fragment[] = [];
  private readonly seen = new Set<string>();
  private pendingId?: string;
  private activeId?: string;
  private utterance = '';
  private unclaimed?: { text: string; at: number };
  private lastVoiceAt = 0;
  private readingSince = 0;
  private settle?: ReturnType<typeof setTimeout>;
  private firstDelegationAt = 0;
  private started = false;
  private closed = false;
  private greeting = '';
  private remote?: MediaStreamAudioSourceNode;
  private output?: GainNode;
  private remoteAnalyser?: AnalyserNode;
  private replyLevel = 0;
  private replyCueTimer?: ReturnType<typeof setTimeout>;
  private replyCueUsed = false;
  private replyCue: ReplyCue = 'none';
  private silencedUntil = 0;
  private probe?: ReturnType<typeof setInterval>;
  private speaking = false;
  private queued: { text: string; id?: string }[] = [];
  private quietFrames = 0;
  private heardAudio = false;
  private measuredOutput = false;
  private sink?: HTMLAudioElement;
  private silentCheck?: ReturnType<typeof setTimeout>;
  private readonly reported = new Set<LiveReport>();
  private activity = false;

  constructor(private readonly media: CallMedia, private readonly callId: string,
    private readonly send: (message: ClientMessage) => boolean,
    private readonly phase: (phase: CallPhase) => void,
    private readonly onLost: (error: string) => void,
    private readonly notify: (text: string) => void,
    private readonly diagnostic: (field: VoiceDiagnostic, value: string) => void = () => {},
    private readonly onReplyCue: (cue: ReplyCue) => void = () => {},
    private readonly log: TranscriptSink = silentSink,
    private readonly onWindow: (fraction: number) => void = () => {}) {
    this.peer.addEventListener('track', event => {
      if (this.closed) { event.track.stop(); return; }
      try {
        event.track.addEventListener('ended', () => {
          if (!this.closed) this.lost('Voice playback track ended. Start again.');
        }, { once: true });
        this.remote?.disconnect();
        this.remoteAnalyser?.disconnect();
        this.output?.disconnect();
        clearInterval(this.probe);
        this.replyLevel = 0;
        const analyser = media.context.createAnalyser();
        analyser.fftSize = 512;
        const stream = new MediaStream([event.track]);
        // Chromium delivers silence from a remote WebRTC stream to Web Audio unless a media element also holds it.
        this.sink?.pause();
        if (typeof Audio === 'function') {
          this.sink = new Audio();
          this.sink.srcObject = stream;
          this.sink.muted = true;
          void this.sink.play().catch(() => {});
        }
        this.remote = media.context.createMediaStreamSource(stream);
        this.remote.connect(analyser);
        this.remoteAnalyser = analyser;
        this.output = media.context.createGain();
        analyser.connect(this.output);
        this.output.connect(media.context.destination);
        this.report('output_track');
        this.diagnostic('output', 'Output track connected; sound not yet detected.');
        const samples = new Float32Array(analyser.fftSize);
        this.probe = setInterval(() => {
          if (media.context.state !== 'running') return this.lost('Audio playback stopped. Start again.');
          analyser.getFloatTimeDomainData(samples);
          const loud = samples.some(sample => Math.abs(sample) > 0.035);
          if (loud && !this.heardAudio) {
            this.heardAudio = true;
            clearTimeout(this.silentCheck);
            this.report('audio_detected');
            this.diagnostic('output', 'Audio detected in browser; audible playback not confirmed.');
          }
          if (loud) this.lastVoiceAt = Date.now();
          this.quietFrames = loud ? 0 : this.quietFrames + 1;
          if (this.output && (this.quietFrames >= 4 || Date.now() >= this.silencedUntil)) this.output.gain.value = 1;
          this.replyLevel = speechLevel(samples);
          if (this.readReplyLevel()) {
            this.measuredOutput = true;
            this.replyCueUsed = true;
            this.setReplyCue('none');
          }
          const speaking = loud || (this.speaking && this.quietFrames < 4);
          if (speaking !== this.speaking) {
            this.speaking = speaking;
            if (this.started) this.phase(speaking ? 'speaking' : this.activeId ? 'thinking' : 'listening');
          }
          if (!speaking && this.quietFrames >= 7) this.flushSpeech();
        }, 100);
      } catch {
        this.report('playback_unavailable');
        this.lost('Could not start audio playback. Check your browser audio settings and try again.');
      }
    });
    this.peer.addEventListener('connectionstatechange', () => {
      if (this.closed) return;
      if (this.peer.connectionState === 'connected') this.report('peer_connected');
      if (['failed', 'disconnected', 'closed'].includes(this.peer.connectionState)) this.lost('Voice connection lost. Start again.');
    });
    this.events.addEventListener('open', () => this.report('channel_open'));
    this.events.addEventListener('close', () => { if (!this.closed) this.lost('Voice connection closed. Start again.'); });
    this.events.addEventListener('error', () => { if (!this.closed) this.lost('Voice connection failed. Start again.'); });
    this.events.addEventListener('message', event => this.receiveProvider(String(event.data)));
  }

  readReplyLevel() {
    if (this.closed || !this.output || this.output.gain.value === 0 || this.media.context.state !== 'running') return;
    return this.replyLevel;
  }

  private setReplyCue(cue: ReplyCue) {
    if (this.replyCue === cue) return;
    clearTimeout(this.replyCueTimer);
    this.replyCue = cue;
    this.onReplyCue(cue);
  }

  private lost(error: string) {
    if (error) this.report('lost');
    this.onLost(error);
  }
  // Each milestone is sent once per call, except request progress.
  private report(event: LiveReport) {
    if (this.closed) return;
    if (event !== 'request_sent' && event !== 'request_completed') {
      if (this.reported.has(event)) return;
      this.reported.add(event);
    }
    this.send({ type: 'live-report', callId: this.callId, event });
  }

  async start(signal: AbortSignal, resume?: string, activity = false) {
    this.activity = activity;
    for (const track of this.media.stream.getAudioTracks()) this.peer.addTrack(track, this.media.stream);
    await this.peer.setLocalDescription(await this.peer.createOffer());
    if (this.peer.iceGatheringState !== 'complete') {
      await new Promise<void>(resolve => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', done);
          this.peer.removeEventListener('icegatheringstatechange', changed);
          resolve();
        };
        const changed = () => { if (this.peer.iceGatheringState === 'complete') done(); };
        const timer = setTimeout(done, 5000);
        this.peer.addEventListener('icegatheringstatechange', changed);
        signal.addEventListener('abort', done, { once: true });
        if (signal.aborted || this.peer.iceGatheringState === 'complete') done();
      });
    }
    signal.throwIfAborted();
    const sdp = this.peer.localDescription?.sdp;
    if (!sdp || !this.send({ type: 'live-start', callId: this.callId, sdp, progress: true, ...(activity ? { activity: true } : {}), ...(resume ? { resume } : {}) })) {
      throw new Error('Voice setup failed');
    }
  }

  private wire(value: object) {
    if (this.closed) return;
    if (this.events.readyState !== 'open') return this.lost('Voice connection is not ready. Start again.');
    if (this.events.bufferedAmount > 64 * 1024) return this.lost('Voice connection stalled. Start again.');
    try { this.events.send(JSON.stringify(value)); }
    catch { if (!this.closed) this.lost('Voice connection lost. Start again.'); }
  }
  private speak(text: string, id?: string) {
    if (!text.trim()) return;
    // Give the voice one bounded result at a time. The whole reply remains in Hermes.
    const spoken = text.length > 4000 ? text.slice(0, 4000) + ' The full reply is available in Hermes.' : text;
    this.queued.push({ text: spoken, id });
    this.flushSpeech();
  }
  private flushSpeech() {
    if (this.speaking || this.utterance || !this.started || !this.queued.length ||
        Date.now() - this.lastVoiceAt < 700 || Date.now() - this.readingSince < 2500) return;
    const item = this.queued.shift()!;
    this.readingSince = Date.now();
    this.replyCueUsed = false;
    for (const frame of commentaryFrames(item.text, item.id)) this.wire(frame);
  }
  private append(speaker: Fragment['speaker'], text: string) {
    this.fragments.push({ speaker, text });
    if (this.fragments.length > handoffLimits.fragments) this.fragments.shift();
    // A display failure must never reach the voice path.
    try { this.onWindow(handoffFraction(this.fragments)); } catch { /* The meter goes without. */ }
  }
  private schedule() {
    clearTimeout(this.settle);
    // Match Hermes Web's utterance hold so a short pause does not truncate a request.
    const remaining = this.pendingId ? Math.max(0, 8000 - (Date.now() - this.firstDelegationAt)) : 1500;
    this.settle = setTimeout(() => this.finishUtterance(), Math.min(1500, remaining));
  }
  private finishUtterance() {
    const text = (this.utterance || (this.pendingId && this.unclaimed && Date.now() - this.unclaimed.at < 8000 ? this.unclaimed.text : '') || '').trim();
    const requestId = this.pendingId;
    this.utterance = '';
    this.pendingId = undefined;
    this.firstDelegationAt = 0;
    this.log.settle('you');
    if (this.closed || !text) return;
    this.unclaimed = undefined;
    const intent = taskIntent(text);
    if (intent === 'end' || (intent === 'cancel' && !this.activeId)) return this.lost('');
    if (this.activeId && intent === 'cancel') {
      this.queued = [];
      if (!this.send({ type: 'live-cancel', callId: this.callId, requestId: this.activeId })) this.lost('Control connection lost.');
      return;
    }
    if (this.activeId && intent === 'steer') {
      if (!this.send({ type: 'live-steer', callId: this.callId, requestId: this.activeId, text })) this.lost('Control connection lost.');
      return;
    }
    if (this.activeId && requestId) {
      this.speak('Kit is still working on your earlier request. You can ask to change or cancel it.', requestId);
      return;
    }
    if (!requestId) {
      this.unclaimed = { text, at: Date.now() };
      return this.flushSpeech();
    }
    this.unclaimed = undefined;
    this.activeId = requestId;
    const context = handoffContext(this.fragments);
    this.phase('thinking');
    this.report('request_sent');
    this.diagnostic('request', 'Sending request to Hermes.');
    if (!this.send({ type: 'live-delegate', callId: this.callId, requestId, text, context })) this.lost('Control connection lost.');
    else this.log.workStart(requestId);
  }

  private receiveProvider(raw: string) {
    if (this.closed || raw.length > 128 * 1024) return;
    let event: Record<string, unknown>;
    try { event = JSON.parse(raw); } catch { return; }
    if (!event || typeof event !== 'object') return;
    const item = event.item as Record<string, unknown> | undefined;
    switch (event.type) {
      case 'session.started':
        if (!this.started) {
          this.started = true;
          this.report('session_started');
          this.diagnostic('connection', 'Voice session started.');
          this.phase('listening');
          this.speak(this.greeting);
        }
        break;
      case 'input_transcript.added':
        if (typeof item?.text !== 'string') return;
        if (!item.text.trim()) return this.log.fragment('you', item.text);
        if (this.speaking) this.log.interrupt();
        this.log.fragment('you', item.text);
        this.report('speech_recognized');
        this.diagnostic('input', 'Provider recognized speech.');
        if (!this.utterance) {
          this.unclaimed = undefined;
          this.replyCueUsed = false;
        }
        this.setReplyCue('none');
        this.append('user', item.text.slice(0, 12000));
        this.utterance = (this.utterance + item.text).slice(0, 12000);
        if (this.speaking) {
          this.queued = [];
          // The provider handles barge-in; locally silence the interrupted reading
          // until its audio settles or the bounded hold expires.
          if (this.output) this.output.gain.value = 0;
          this.silencedUntil = Date.now() + 3000;
          this.phase('interrupted');
        }
        this.schedule();
        break;
      case 'output_transcript.added':
        if (typeof item?.text === 'string') {
          this.log.fragment('voice', item.text);
          if (item.text.trim() && this.replyCue === 'none' && !this.replyCueUsed && !this.readReplyLevel() && Date.now() >= this.silencedUntil) {
            this.replyCueUsed = true;
            this.setReplyCue('generated');
            this.replyCueTimer = setTimeout(() => this.setReplyCue('none'), 1800);
          }
          if (!this.heardAudio) this.diagnostic('output', 'Provider generated a response; sound not yet detected.');
          if (!this.reported.has('response_generated')) {
            this.report('response_generated');
            // A reply with no browser-side sound after this delay points at playback, not recognition.
            this.silentCheck = setTimeout(() => {
              if (this.closed || this.heardAudio) return;
              this.report('no_audio_after_response');
              this.diagnostic('output', 'Provider responded but no sound reached the browser.');
              if (!this.measuredOutput) this.setReplyCue('no-audio');
            }, 6000);
          }
          this.lastVoiceAt = Date.now();
          this.append('assistant', item.text.slice(0, 12000));
        }
        break;
      case 'delegation.created': {
        const id = item?.id;
        if (item?.type !== 'delegation' || item.target !== 'client' || typeof id !== 'string' || !id || id.length > 80 || this.seen.has(id)) return;
        if (this.seen.size >= 200) return this.lost('Voice session limit reached. Start again.');
        this.seen.add(id);
        if (!this.pendingId) this.firstDelegationAt = Date.now();
        this.pendingId = id;
        this.schedule();
        break;
      }
      case 'error': {
        const error = event.error as Record<string, unknown> | undefined;
        if (error?.code === 'context_injection_incomplete') {
          if (this.replyCue === 'generated') this.setReplyCue('none');
          this.report('provider_error');
          this.notify('The voice provider reported an incomplete context update. A response may be missing.');
        } else this.lost('GPT-Live reported a voice error. Start again.');
        break;
      }
      case 'session.closed': this.lost('GPT-Live session ended. Start again.'); break;
    }
  }

  async receive(message: LiveMessage) {
    if (this.closed) return;
    if (message.type === 'live-answer') {
      try {
        this.greeting = message.greeting;
        await this.peer.setRemoteDescription({ type: 'answer', sdp: message.sdp });
      } catch { if (!this.closed) this.lost('Could not connect GPT-Live audio.'); }
      return;
    }
    if (message.requestId !== this.activeId) return;
    if (message.type === 'live-activity') {
      // Labels only, and only for the request this call is waiting on.
      if (this.activity) this.log.workStep(message.requestId, message.kind, message.label, message.phase);
      return;
    }
    if (message.type === 'live-result') {
      this.activeId = undefined;
      this.log.workSettle(message.requestId, 'done');
      this.report('request_completed');
      this.diagnostic('request', 'Hermes completed the request.');
      this.notify('');
      this.log.reply(message.text);
      this.speak(message.text, message.requestId);
      if (!this.speaking) this.phase('listening');
      return;
    }
    const notes = {
      approval: 'Kit needs approval in Hermes Web.',
      clarification: 'Kit needs clarification in Hermes Web.',
      resolved: '',
      steered: 'Kit received your correction.',
      cancelled: 'Kit’s task was cancelled.',
      failed: 'Kit could not complete that operation. Check Hermes Web.',
      steer_failed: 'Kit could not apply that correction to its running task.',
    };
    const note = notes[message.notice];
    if (message.notice === 'approval' || message.notice === 'clarification') this.diagnostic('request', 'Action needed in Hermes Web.');
    if (message.notice === 'failed' || message.notice === 'cancelled') this.diagnostic('request', 'Hermes request ended without a reply.');
    this.notify(note);
    if (message.notice === 'resolved') this.log.resolve();
    else this.log.notice(note, message.notice === 'approval' || message.notice === 'clarification');
    if (message.notice === 'cancelled' || message.notice === 'failed') {
      this.log.workSettle(message.requestId, message.notice);
      this.activeId = undefined;
      this.phase('listening');
    }
    this.speak(note, message.requestId);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    // Best effort: closing the data channel must never delay releasing the media.
    try {
      if (this.events.readyState === 'open') this.events.send(JSON.stringify({ type: 'session.close' }));
    } catch { /* The peer may have already disconnected. */ }
    clearTimeout(this.settle);
    clearTimeout(this.silentCheck);
    clearTimeout(this.replyCueTimer);
    clearInterval(this.probe);
    this.remote?.disconnect();
    this.remoteAnalyser?.disconnect();
    this.output?.disconnect();
    if (this.sink) { this.sink.pause(); this.sink.srcObject = null; }
    for (const receiver of this.peer.getReceivers()) receiver.track?.stop();
    try { this.events.close(); } finally { this.peer.close(); }
    this.queued = [];
    this.fragments.length = 0;
    this.unclaimed = undefined;
    this.utterance = '';
  }
}
