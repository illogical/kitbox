import type { CallPhase, ClientMessage, ServerMessage } from '@kitbox/shared';

type LiveMessage = Extract<ServerMessage, { type: 'live-answer' | 'live-result' | 'live-notice' }>;
type CallMedia = { stream: MediaStream; context: AudioContext };
type Fragment = { speaker: 'user' | 'assistant'; text: string };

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
  private silencedUntil = 0;
  private probe?: ReturnType<typeof setInterval>;
  private speaking = false;
  private queued: { text: string; id?: string }[] = [];
  private quietFrames = 0;

  constructor(private readonly media: CallMedia, private readonly callId: string,
    private readonly send: (message: ClientMessage) => boolean,
    private readonly phase: (phase: CallPhase) => void,
    private readonly lost: (error: string) => void,
    private readonly notify: (text: string) => void) {
    this.peer.addEventListener('track', event => {
      if (this.closed) { event.track.stop(); return; }
      event.track.addEventListener('ended', () => {
        if (!this.closed) this.lost('Voice playback track ended. Start again.');
      }, { once: true });
      this.remote?.disconnect();
      this.remoteAnalyser?.disconnect();
      this.output?.disconnect();
      clearInterval(this.probe);
      const analyser = media.context.createAnalyser();
      analyser.fftSize = 512;
      this.remote = media.context.createMediaStreamSource(new MediaStream([event.track]));
      this.remote.connect(analyser);
      this.remoteAnalyser = analyser;
      this.output = media.context.createGain();
      analyser.connect(this.output);
      this.output.connect(media.context.destination);
      const samples = new Float32Array(analyser.fftSize);
      this.probe = setInterval(() => {
        if (media.context.state !== 'running') return this.lost('Audio playback stopped. Start again.');
        analyser.getFloatTimeDomainData(samples);
        const loud = samples.some(sample => Math.abs(sample) > 0.035);
        if (loud) this.lastVoiceAt = Date.now();
        this.quietFrames = loud ? 0 : this.quietFrames + 1;
        if (this.output && (this.quietFrames >= 4 || Date.now() >= this.silencedUntil)) this.output.gain.value = 1;
        const speaking = loud || (this.speaking && this.quietFrames < 4);
        if (speaking !== this.speaking) {
          this.speaking = speaking;
          if (this.started) this.phase(speaking ? 'speaking' : this.activeId ? 'thinking' : 'listening');
        }
        if (!speaking && this.quietFrames >= 7) this.flushSpeech();
      }, 100);
    });
    this.peer.addEventListener('connectionstatechange', () => {
      if (!this.closed && ['failed', 'disconnected', 'closed'].includes(this.peer.connectionState)) this.lost('Voice connection lost. Start again.');
    });
    this.events.addEventListener('close', () => { if (!this.closed) this.lost('Voice connection closed. Start again.'); });
    this.events.addEventListener('error', () => { if (!this.closed) this.lost('Voice connection failed. Start again.'); });
    this.events.addEventListener('message', event => this.receiveProvider(String(event.data)));
  }

  async start(signal: AbortSignal) {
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
    if (!sdp || !this.send({ type: 'live-start', callId: this.callId, sdp })) throw new Error('Voice setup failed');
  }

  private wire(value: object) {
    if (this.closed || this.events.readyState !== 'open') return;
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
    for (const frame of commentaryFrames(item.text, item.id)) this.wire(frame);
  }
  private append(speaker: Fragment['speaker'], text: string) {
    this.fragments.push({ speaker, text });
    if (this.fragments.length > 100) this.fragments.shift();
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
    const context = this.fragments.map(fragment => `${fragment.speaker === 'user' ? 'User' : 'Voice'}: ${fragment.text}`).join('\n').slice(-12000);
    this.phase('thinking');
    if (!this.send({ type: 'live-delegate', callId: this.callId, requestId, text, context })) this.lost('Control connection lost.');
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
          this.phase('listening');
          this.speak(this.greeting);
        }
        break;
      case 'input_transcript.added':
        if (typeof item?.text !== 'string' || !item.text.trim()) return;
        if (!this.utterance) this.unclaimed = undefined;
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
        if (error?.code !== 'context_injection_incomplete') this.lost('GPT-Live reported a voice error. Start again.');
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
    if (message.type === 'live-result') {
      this.activeId = undefined;
      this.notify('');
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
    this.notify(note);
    if (message.notice === 'cancelled' || message.notice === 'failed') {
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
    clearInterval(this.probe);
    this.remote?.disconnect();
    this.remoteAnalyser?.disconnect();
    this.output?.disconnect();
    for (const receiver of this.peer.getReceivers()) receiver.track?.stop();
    try { this.events.close(); } finally { this.peer.close(); }
    this.queued = [];
    this.fragments.length = 0;
    this.unclaimed = undefined;
    this.utterance = '';
  }
}
