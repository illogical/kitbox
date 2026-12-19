import { openMeter } from './level';
import { createStore } from 'zustand/vanilla';
import type { CallPhase, ClientMessage, ServerMessage } from '@kitbox/shared';

export type PermissionFixture = 'grant' | 'deny' | 'late';
export interface CallInput { dispose(): void; readLevel?(): number }
interface CallState {
  phase: 'idle' | 'permission' | 'connecting' | CallPhase;
  input: boolean;
  result: string;
  error: string;
}
const initial: CallState = { phase: 'idle', input: false, result: '', error: '' };
const errors = {
  busy: 'A simulated call or request is already active.',
  chat_unavailable: 'The new fixture chat is unavailable.',
  quota: 'Simulated subscription quota refusal. Call ended.',
  invalid_request: 'The simulated request was refused.',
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
  private requestId?: string;
  private timeout?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly send: (message: ClientMessage) => boolean,
    private readonly createChat: (signal: AbortSignal) => Promise<string>,
    private readonly permission = syntheticPermission,
    private readonly identifier: () => string = () =>
      Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''),
  ) {}

  readonly readLevel = () => this.input?.readLevel?.() ?? 0;

  async start(fixture: PermissionFixture, quota = false, localMeter = false) {
    if (this.callId) return;
    const callId = this.identifier();
    this.callId = callId;
    this.state.setState({ ...initial, phase: 'permission' });
    const lifetime = this.lifetime = new AbortController();
    let input: CallInput;
    try {
      input = localMeter
        ? await openMeter(lifetime.signal, () => {
            if (this.callId === callId) this.end('Microphone disconnected. Start again.');
          })
        : await this.permission(fixture);
    } catch {
      if (this.callId === callId) this.end(localMeter
        ? 'Microphone unavailable. Check your device and browser permissions.'
        : 'Simulated microphone permission denied. Try again.');
      return;
    }
    if (this.callId !== callId) return input.dispose();
    this.input = input;
    this.state.setState({ phase: 'connecting', input: true });
    this.timeout = setTimeout(() => this.end('Simulated call setup timed out.'), 5000);
    try {
      const chatId = await this.createChat(lifetime.signal);
      if (this.callId !== callId) return;
      if (!this.send({ type: 'start', chatId, callId, quota })) this.end('Control connection unavailable.');
    } catch {
      if (this.callId === callId) this.end('Could not start a new conversation. Try again.');
    }
  }

  end(error = '') {
    const callId = this.callId;
    this.callId = undefined;
    this.requestId = undefined;
    clearTimeout(this.timeout);
    this.lifetime?.abort();
    this.lifetime = undefined;
    this.input?.dispose();
    this.input = undefined;
    this.state.setState({ ...initial, error });
    if (callId) this.send({ type: 'end', callId });
  }

  disconnect() {
    if (this.callId) this.end('Control connection lost. Start again when connected.');
  }

  delegate() {
    if (!this.callId || this.requestId || !['listening', 'speaking', 'interrupted'].includes(this.state.getState().phase)) return;
    this.requestId = this.identifier();
    if (!this.send({ type: 'delegate', callId: this.callId, requestId: this.requestId })) this.disconnect();
  }

  interrupt() {
    if (this.callId && this.state.getState().phase === 'speaking') {
      if (!this.send({ type: 'interrupt', callId: this.callId })) this.disconnect();
    }
  }

  receive(message: ServerMessage) {
    if (message.type === 'meter' || message.type === 'presence' || message.callId !== this.callId) return;
    if (message.type === 'error') return this.end(errors[message.code]);
    if (message.type === 'phase') {
      clearTimeout(this.timeout);
      this.state.setState({ phase: message.phase });
    } else if (message.requestId === this.requestId) {
      this.requestId = undefined;
      this.state.setState({ result: message.text });
    }
  }
}
