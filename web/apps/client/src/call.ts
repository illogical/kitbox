import { LiveVoiceSession } from './live-voice';
import type { ReplyCue, VoiceDiagnostic } from './live-voice';
import { openMeter } from './level';
import { TranscriptLog } from './transcript';
import type { TranscriptSink, WorkOutcome } from './transcript';
import { createStore } from 'zustand/vanilla';
import { finishCueMs, settleWork, startWork, stepCounts, stepLabel, stepWork, took } from './work-view';
import { ActivityLog } from './activity';
import type { WorkSummary } from './work-view';
import { activityStepLimit } from '@kitbox/shared';
import type { CallPhase, ClientMessage, ServerMessage } from '@kitbox/shared';

export type PermissionFixture = 'grant' | 'deny' | 'late';
export interface CallInput { dispose(): void; readLevel?(): number }
interface CallState {
  phase: 'idle' | 'permission' | 'connecting' | CallPhase;
  input: boolean;
  result: string;
  error: string;
  replyCue: ReplyCue;
  diagnostics: Record<VoiceDiagnostic, string>;
  // This call's Hermes request: while it runs, then its outcome. A success is shown for at most
  // 20 seconds and a newer request replaces it at once; a failure or cancellation stays until the
  // next request or End.
  work?: WorkSummary;
}
const initial: CallState = { phase: 'idle', input: false, result: '', error: '', replyCue: 'none', work: undefined, diagnostics: {
  connection: 'Preparing microphone.', input: 'No speech recognized yet.',
  request: 'No request sent to Hermes.', output: 'No output track yet.',
} };
const errors = {
  busy: 'A simulated call or request is already active.',
  chat_unavailable: 'The new fixture chat is unavailable.',
  quota: 'Simulated subscription quota refusal. Call ended.',
  invalid_request: 'The request was refused.',
  hermes_unavailable: 'Hermes could not authorize or complete the connection.',
  subscription_unavailable: 'GPT-Live requires the configured ChatGPT subscription.',
  voice_unavailable: 'GPT-Live could not start. Check subscription availability in Hermes.',
  resume_unavailable: 'That conversation can’t be continued here. Open it in Hermes Web.',
};

// This input exists only in memory. No media devices or provider APIs are used.
export function syntheticPermission(fixture: PermissionFixture): Promise<CallInput> {
  return new Promise((resolve, reject) => setTimeout(() => {
    if (fixture === 'deny') reject(new Error('denied'));
    else resolve({ dispose() {} });
  }, fixture === 'late' ? 1800 : 100));
}

export class CallController {
  readonly state = createStore<CallState>(() => initial);
  private callId?: string;
  private lifetime?: AbortController;
  private input?: CallInput;
  private live?: LiveVoiceSession;
  private requestId?: string;
  private timeout?: ReturnType<typeof setTimeout>;
  private text?: TranscriptSink;
  private resuming = false;
  private finishCue?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly send: (message: ClientMessage) => boolean,
    private readonly createChat: (signal: AbortSignal) => Promise<string>,
    private readonly permission = syntheticPermission,
    private readonly identifier: () => string = () =>
      Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''),
    readonly transcript = new TranscriptLog(),
    // Ask the server for work-note labels. Without them the request is still shown, with its times.
    private readonly activity = true,
    // What Hermes was seen doing in this tab. It outlives a call.
    readonly activityLog = new ActivityLog(),
  ) {}

  readonly readLevel = () => this.input?.readLevel?.() ?? 0;
  readonly readReplyLevel = () => this.live?.readReplyLevel();

  // resume: a Conversations handle. The call continues that Hermes chat or ends; it never falls back to a new one.
  async start(fixture: PermissionFixture, quota = false, localMeter = false, live = false, resume?: string) {
    if (this.callId) return;
    const callId = this.identifier();
    this.callId = callId;
    this.resuming = resume !== undefined;
    const text = this.text = this.transcript.open();
    this.state.setState({ ...initial, phase: 'permission' });
    this.activityLog.add('call', resume === undefined ? 'Voice call started' : 'Voice call started · continuing a chat');
    const lifetime = this.lifetime = new AbortController();
    let input: CallInput;
    try {
      input = localMeter || live
        ? await openMeter(lifetime.signal, () => {
            if (this.callId === callId) this.end('Microphone disconnected. Start again.');
          })
        : await this.permission(fixture);
    } catch {
      if (this.callId === callId) this.end(localMeter || live
        ? 'Microphone unavailable. Check your device and browser permissions.'
        : 'Simulated microphone permission denied. Try again.');
      return;
    }
    if (this.callId !== callId) return input.dispose();
    this.input = input;
    this.state.setState({ phase: 'connecting', input: true });
    this.timeout = setTimeout(() => this.end('Call setup timed out.'), live ? 90000 : 5000);
    if (live) {
      try {
        const media = input as Awaited<ReturnType<typeof openMeter>>;
        this.live = new LiveVoiceSession(media, callId, this.send, phase => {
          if (this.callId !== callId) return;
          clearTimeout(this.timeout);
          this.state.setState({ phase });
        }, error => { if (this.callId === callId) this.end(error); },
        result => { if (this.callId === callId) this.state.setState({ result }); },
        (field, value) => {
          if (this.callId === callId) this.state.setState(state => ({
            diagnostics: state.diagnostics[field] === value ? state.diagnostics : { ...state.diagnostics, [field]: value },
          }));
        }, replyCue => { if (this.callId === callId) this.state.setState({ replyCue }); }, this.workSink(text, callId),
        fraction => { if (this.callId === callId) text.window(fraction); });
        await this.live.start(lifetime.signal, resume, this.activity);
      } catch { if (this.callId === callId) this.end('Could not connect GPT-Live. Try again.'); }
      return;
    }
    try {
      if (resume !== undefined) {
        if (!this.send({ type: 'start', resume, callId, quota })) this.end('Control connection unavailable.');
        return;
      }
      const chatId = await this.createChat(lifetime.signal);
      if (this.callId !== callId) return;
      if (!this.send({ type: 'start', chatId, callId, quota })) this.end('Control connection unavailable.');
    } catch {
      if (this.callId === callId) this.end('Could not start a new conversation. Try again.');
    }
  }

  // The text log may be off or erased, but the status above Start and End still follows the request.
  // Display failures must never reach the media or control path.
  private workSink(text: TranscriptSink, callId: string): TranscriptSink {
    // Returns the new summary only when it changed.
    const update = (next: (work: WorkSummary | undefined) => WorkSummary | undefined) => {
      if (this.callId !== callId) return;
      try {
        const before = this.state.getState().work;
        const work = next(before);
        if (work === before) return;
        this.state.setState({ work });
        return work;
      } catch { /* The call continues without its status. */ }
    };
    const journal = this.activityLog;
    return { ...text,
      workStart: requestId => {
        text.workStart(requestId);
        clearTimeout(this.finishCue);
        if (update(() => startWork(requestId, Date.now()))) journal.add('work', 'Kit started working');
      },
      workStep: (requestId, kind, label, phase) => {
        text.workStep(requestId, kind, label, phase);
        // Only a step the summary took (this request, under the cap, a matching open step) is logged.
        const capped = this.state.getState().work?.capped;
        const work = update(work => work?.requestId === requestId ? stepWork(work, kind, label, phase) : work);
        if (work?.capped && !capped) journal.add('work', `More than ${activityStepLimit} steps; later steps are not listed`);
        else if (work) journal.talkStep(requestId, kind, stepLabel(label), phase);
      },
      workSettle: (requestId: string, outcome: WorkOutcome) => {
        text.workSettle(requestId, outcome);
        // Keep a copy in case the tab is discarded before End.
        this.transcript.checkpoint();
        const settled = update(work => work?.requestId === requestId ? settleWork(work, outcome, Date.now()) : work);
        if (settled) {
          const words = { done: 'Kit finished', failed: 'Kit’s request failed', cancelled: 'Request cancelled' }[outcome];
          journal.add(outcome === 'done' ? 'done' : 'problem',
            [words, `took ${took(settled.endedAt! - settled.startedAt)}`, stepCounts(settled)].filter(Boolean).join(' · '));
        }
        if (outcome !== 'done' || this.state.getState().work?.requestId !== requestId) return;
        clearTimeout(this.finishCue);
        this.finishCue = setTimeout(() => update(work => work?.requestId === requestId && work.outcome === 'done' ? undefined : work), finishCueMs);
      },
    };
  }

  end(error = '') {
    const callId = this.callId;
    this.callId = undefined;
    this.requestId = undefined;
    this.text = undefined;
    this.resuming = false;
    // The call's text and work steps stay on screen, marked ended, until the next call.
    if (callId) this.transcript.freeze();
    clearTimeout(this.timeout);
    clearTimeout(this.finishCue);
    const work = this.state.getState().work;
    // A lost call cannot tell how Kit's request ended; never imply it finished.
    if (error && work && !work.outcome) error = `${error} Kit was still working; check Hermes Web for the result.`;
    const live = this.live;
    this.live = undefined;
    this.lifetime?.abort();
    try { live?.close(); } catch { /* The call's local input has already been aborted. */ }
    this.lifetime = undefined;
    this.input?.dispose();
    this.input = undefined;
    const diagnostics = error ? this.state.getState().diagnostics : initial.diagnostics;
    this.state.setState({ ...initial, error, diagnostics });
    if (callId) {
      this.activityLog.add(error ? 'problem' : 'call', error ? `Voice call ended · ${error}` : 'Voice call ended');
      this.send({ type: 'end', callId });
    }
  }

  disconnect() {
    if (this.callId) this.end('Control connection lost. Start again when connected.');
  }

  delegate() {
    if (this.live) return;
    if (!this.callId || this.requestId || !['listening', 'speaking', 'interrupted'].includes(this.state.getState().phase)) return;
    this.requestId = this.identifier();
    this.text?.fragment('you', 'Which fixture tests failed?');
    this.text?.fragment('voice', 'I’ll check with Kit.');
    if (!this.send({ type: 'delegate', callId: this.callId, requestId: this.requestId })) this.disconnect();
  }

  interrupt() {
    if (this.live) return;
    if (this.callId && this.state.getState().phase === 'speaking') {
      if (!this.send({ type: 'interrupt', callId: this.callId })) this.disconnect();
    }
  }

  receive(message: ServerMessage) {
    // Status feeds belong to the Status page, not to the call.
    if (message.type === 'meter' || message.type === 'presence' || message.type === 'heartbeat' ||
        message.type === 'live-mode' || message.type === 'hermes-status' ||
        message.callId !== this.callId) return;
    if (message.type === 'live-progress') {
      const progress = {
        connecting_hermes: ['connection', 'Connecting to Hermes.'],
        creating_chat: ['connection', 'Creating a new Hermes chat.'],
        negotiating: ['connection', 'Negotiating voice connection.'],
        request_accepted: ['request', 'Hermes accepted the request.'],
      } as const;
      const [field, value] = progress[message.stage];
      this.state.setState(state => ({ diagnostics: { ...state.diagnostics, [field]: value } }));
      return;
    }
    if (message.type === 'live-history') {
      // Only a call that asked to continue a chat shows earlier text.
      if (this.resuming) this.text?.history(message.messages);
      return;
    }
    if (message.type === 'live-answer' || message.type === 'live-result' || message.type === 'live-notice' || message.type === 'live-activity') {
      void this.live?.receive(message);
      return;
    }
    if (message.type === 'error') {
      if (this.live && message.code === 'busy') return this.end('Another Talk call is already active.');
      if (this.live && message.code === 'quota') return this.end('ChatGPT subscription quota exhausted. Call ended.');
      return this.end(errors[message.code]);
    }
    if (message.type === 'phase') {
      clearTimeout(this.timeout);
      this.state.setState({ phase: message.phase });
      if (!this.live && message.phase === 'interrupted') this.text?.interrupt();
    } else if (message.requestId === this.requestId) {
      this.requestId = undefined;
      this.state.setState({ result: message.text });
      if (!this.live) {
        this.text?.reply(message.text);
        this.text?.fragment('voice', 'Kit finished the fixture task.');
      }
    }
  }
}
