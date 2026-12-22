import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { activityLabelMax, activityStepLimit } from '@kitbox/shared';
import type { ClientMessage, LiveReport, ServerMessage } from '@kitbox/shared';
import { createConversationHandles, resumedHistory } from './conversations.js';
import type { ConversationHandles } from './conversations.js';
import { GatewayRefusal, VoiceError } from './hermes.js';
import type { HermesGateway, HermesVoice, VoiceErrorCode } from './hermes.js';
import { categoryOf, createTalkRuns } from './talk-run.js';
import type { TalkRuns } from './talk-run.js';

type Frame = Record<string, unknown>;
interface Turn {
  requestId: string;
  // This request in the Status relay (talk-run.ts).
  run: string;
  admissionId?: string;
  generation?: number;
  early: Frame[];
  controlling: boolean;
  pendingControl?: Extract<ClientMessage, { type: 'live-steer' | 'live-cancel' }>;
  // Work notes: labels only. `open` maps a step's internal key to its forwarded start.
  work: { steps: number; open: Map<string, number>; last?: { kind: string; label: string; at: number }; early: Frame[] };
}
interface Call {
  socket: WebSocket;
  id: string;
  lifetime: AbortController;
  // The gateway outlives the call's lifetime just long enough to detach a continued chat.
  link: AbortController;
  gateway?: HermesGateway;
  sessionId?: string;
  resumeId?: string;
  attached?: { sessionId: string; subscriptionId: string };
  // A continued chat that Talk itself created, so Talk may close it on End.
  ownChat?: boolean;
  turn?: Turn;
  requests: Set<string>;
  ready: boolean;
  progress: boolean;
  activity: boolean;
  stage: VoiceStage;
  startedAt: number;
  logCount: number;
}

type VoiceStage = 'connecting_hermes' | 'creating_chat' | 'negotiating' | 'ready' | 'submitting' | 'waiting_result' | 'controlling';
export type VoiceLog = { component: 'voice'; event: 'started' | 'progress' | 'settled' | 'failed' | 'ended' | 'client';
  stage: VoiceStage; elapsed_ms: number; category?: VoiceErrorCode; client_event?: LiveReport };

// Talk names itself on the chats it creates, so a viewer can tell where they came from.
export const talkClient = { name: 'kitbox-talk', kind: 'webapp' } as const;

const activityTypes = new Set(['tool.start', 'tool.complete', 'subagent.start', 'subagent.complete']);

// A label Hermes wrote for the call, else a plain tool name, else a generic phrase. At most 60 characters.
function activityLabel(kind: 'tool' | 'agent', payload: Frame) {
  if (kind === 'agent') return 'Helper agent';
  const labels = payload.labels;
  const text = Array.isArray(labels) && labels[0] && typeof labels[0] === 'object' ? (labels[0] as Frame).text : undefined;
  if (typeof text === 'string') {
    const clean = text.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
    if (clean) return clean.slice(0, activityLabelMax).replace(/[\ud800-\udbff]$/, '');
  }
  if (typeof payload.name === 'string' && /^[a-z0-9_.-]{1,64}$/.test(payload.name)) return payload.name.replaceAll('_', ' ');
  return 'a tool';
}

// `talk` keeps the label-only shape of each request for the Status page. It is independent of the
// call's own `activity` opt-in, which only controls what this call's page shows.
export function createLiveCalls(hermes: HermesVoice, send: (socket: WebSocket, message: ServerMessage) => void,
  log: (event: VoiceLog) => void, handles: ConversationHandles = createConversationHandles(), talk: TalkRuns = createTalkRuns(() => {})) {
  let active: Call | undefined;
  function record(call: Call, event: VoiceLog['event'], category?: VoiceErrorCode, clientEvent?: LiveReport) {
    if (event !== 'failed' && event !== 'ended' && call.logCount >= 40) return;
    call.logCount++;
    log({ component: 'voice', event, stage: call.stage,
      elapsed_ms: Math.max(0, Math.round(performance.now() - call.startedAt)),
      ...(category ? { category } : {}), ...(clientEvent ? { client_event: clientEvent } : {}) });
  }
  function progress(call: Call, stage: 'connecting_hermes' | 'creating_chat' | 'negotiating' | 'request_accepted') {
    if (stage !== 'request_accepted') call.stage = stage;
    record(call, 'progress');
    if (call.progress) emit(call, { type: 'live-progress', callId: call.id, stage });
  }
  function emit(call: Call, message: ServerMessage) {
    if (active === call) send(call.socket, message);
  }
  function release(socket: WebSocket) {
    if (active?.socket !== socket) return;
    const call = active;
    record(call, 'ended');
    // A request still running when the call ends has no outcome we can observe.
    if (call.turn) talk.abandon(call.turn.run);
    active = undefined;
    call.lifetime.abort();
    const { gateway, attached } = call;
    // A chat Talk created stays "live" in Hermes, and out of its stored list, until Hermes reaps it
    // minutes later. Close it once the call has no request in flight so it is listed straight away.
    // A running request is never interrupted: that chat is simply reaped later.
    const closing = gateway && !attached && call.sessionId && !call.turn
      ? gateway.request('session.close', { session_id: call.sessionId }) : undefined;
    if (!gateway || (!attached && !closing)) {
      call.link.abort();
      gateway?.close();
      return;
    }
    // A continued chat is released by its subscription. Closing the socket ends the viewer anyway.
    // A continued chat Talk created is also closed once detached, so it is listed straight away. One
    // started elsewhere (Hermes Web, CLI) is only detached.
    const detach = closing ?? gateway.request('session.detach', { session_id: attached!.sessionId, subscription_id: attached!.subscriptionId })
      .then(() => call.ownChat && !call.turn ? gateway.request('session.close', { session_id: attached!.sessionId }) : undefined);
    void Promise.race([detach, new Promise(resolve => setTimeout(resolve, 3000))]).catch(() => {}).finally(() => {
      call.link.abort();
      gateway.close();
    });
  }
  function fail(call: Call, error: unknown) {
    if (active !== call) return;
    const category = error instanceof VoiceError ? error.code : 'hermes_unavailable';
    record(call, 'failed', category);
    emit(call, { type: 'error', callId: call.id, code: category });
    release(call.socket);
  }
  function notice(call: Call, turn: Turn, value: Extract<ServerMessage, { type: 'live-notice' }>['notice']) {
    emit(call, { type: 'live-notice', callId: call.id, requestId: turn.requestId, notice: value });
  }
  // Only a label, a kind and a phase leave here. Arguments, previews, context, results, summaries,
  // reasoning and interim text are never read.
  function activity(call: Call, turn: Turn, frame: Frame, payload: Frame) {
    const [kind, phase] = ({ 'tool.start': ['tool', 'start'], 'tool.complete': ['tool', 'end'],
      'subagent.start': ['agent', 'start'], 'subagent.complete': ['agent', 'end'] } as const)[frame.type as string] ?? [];
    if (!kind || !phase) return;
    const label = activityLabel(kind, payload);
    const identity = kind === 'tool' ? payload.tool_id : payload.subagent_id;
    const key = `${kind}:${typeof identity === 'string' && identity.length <= 120 ? identity : label}`;
    const work = turn.work;
    if (phase === 'start') {
      const now = Date.now();
      if (work.steps >= activityStepLimit || work.open.has(key)) return;
      // A burst of the same step collapses into one.
      if (work.last && work.last.kind === kind && work.last.label === label && now - work.last.at < 500) return;
      work.steps++;
      work.last = { kind, label, at: now };
      work.open.set(key, 1);
    } else if (!work.open.delete(key)) return;
    talk.step(turn.run, { key, kind, label, category: kind === 'tool' ? categoryOf(payload.name) : 'generic' }, phase,
      phase === 'end' && payload.is_error === true);
    if (call.activity) emit(call, { type: 'live-activity', callId: call.id, requestId: turn.requestId, kind, label, phase });
  }
  function event(call: Call, frame: Frame) {
    if (active !== call || !call.sessionId || frame.session_id !== call.sessionId) return;
    if (frame.type === 'session.replay_gap') return fail(call, new VoiceError('hermes_unavailable'));
    const turn = call.turn;
    if (!turn) return;
    const payload = frame.payload as Frame | undefined;
    if (!payload || typeof payload !== 'object') return;
    const admissionId = frame.admission_id ?? payload.admission_id;
    if (typeof admissionId !== 'string') return;
    if (!turn.admissionId) {
      if (activityTypes.has(String(frame.type)) && turn.work.early.length < 32) turn.work.early.push(frame);
      // The authority can publish a completion before the submit receipt arrives.
      if (['message.complete', 'approval.request', 'clarify.request', 'approval.settled', 'clarify.settled', 'message.start'].includes(String(frame.type))) {
        if (turn.early.length >= 32) return fail(call, new VoiceError('hermes_unavailable'));
        turn.early.push(frame);
      }
      return;
    }
    if (admissionId !== turn.admissionId) return;
    const generation = frame.execution_generation ?? payload.execution_generation;
    if (typeof generation === 'number') {
      if (turn.generation !== undefined && generation !== turn.generation) return;
      turn.generation = generation;
    }
    switch (frame.type) {
      case 'tool.start':
      case 'tool.complete':
      case 'subagent.start':
      case 'subagent.complete':
        activity(call, turn, frame, payload);
        break;
      case 'approval.request': talk.attention(turn.run, 'approval'); notice(call, turn, 'approval'); break;
      case 'clarify.request': talk.attention(turn.run, 'clarify'); notice(call, turn, 'clarification'); break;
      case 'approval.settled':
      case 'clarify.settled': talk.attention(turn.run, undefined); notice(call, turn, 'resolved'); break;
      case 'message.complete': {
        call.turn = undefined;
        call.stage = 'ready';
        record(call, 'settled');
        if (payload.outcome === 'cancelled' || payload.status === 'interrupted') {
          talk.settle(turn.run, 'interrupted');
          return notice(call, turn, 'cancelled');
        }
        if (payload.outcome !== 'completed' && payload.status !== 'complete') {
          talk.settle(turn.run, 'failed');
          return notice(call, turn, 'failed');
        }
        talk.settle(turn.run, 'finished');
        const text = typeof payload.text === 'string' ? payload.text : '';
        emit(call, { type: 'live-result', callId: call.id, requestId: turn.requestId, text: text.slice(0, 16000) });
        break;
      }
    }
  }
  // Continue a prior chat only when it is idle. Busy, missing or refused chats end the call:
  // there is no fallback to a new chat.
  async function resume(call: Call, gateway: HermesGateway, sessionId: string) {
    let snapshot: Frame;
    try {
      snapshot = await gateway.request('session.resume', { session_id: sessionId });
    } catch (error) { throw error instanceof GatewayRefusal ? new VoiceError('resume_unavailable') : error; }
    if (active !== call) return;
    const resumedId = typeof snapshot.session_id === 'string' && snapshot.session_id ? snapshot.session_id : undefined;
    if (resumedId && typeof snapshot.subscription_id === 'string' && snapshot.subscription_id) {
      call.attached = { sessionId: resumedId, subscriptionId: snapshot.subscription_id };
    }
    if (!resumedId || !call.attached || snapshot.running !== false || !Array.isArray(snapshot.pending) || snapshot.pending.length ||
        !Array.isArray(snapshot.prompts) || snapshot.prompts.length) {
      throw new VoiceError('resume_unavailable');
    }
    call.sessionId = resumedId;
    const info = snapshot.info as { client?: { name?: unknown } | null } | null | undefined;
    call.ownChat = info?.client?.name === 'kitbox-talk';
    return resumedHistory(snapshot.messages);
  }
  async function start(call: Call, sdp: string) {
    try {
      const signal = call.lifetime.signal;
      progress(call, 'connecting_hermes');
      const gateway = await hermes.connect(call.link.signal, frame => event(call, frame), () => fail(call, new VoiceError('hermes_unavailable')));
      if (active !== call) return gateway.close();
      call.gateway = gateway;
      // A fresh call creates its Hermes chat on the first request, so a call with none leaves no empty chat.
      const history = call.resumeId ? await resume(call, gateway, call.resumeId) : undefined;
      if (active !== call) return;
      progress(call, 'negotiating');
      const answer = await hermes.negotiate(sdp, signal, history?.voice ?? []);
      if (active !== call) return;
      call.ready = true;
      call.stage = 'ready';
      record(call, 'progress');
      if (history) emit(call, { type: 'live-history', callId: call.id, messages: history.display });
      const greeting = history ? ['Continuing your earlier conversation.', answer.greeting].filter(Boolean).join(' ').slice(0, 4000) : answer.greeting;
      emit(call, { type: 'live-answer', callId: call.id, sdp: answer.sdp, greeting });
    } catch (error) { fail(call, error); }
  }
  async function create(call: Call) {
    call.stage = 'creating_chat';
    record(call, 'progress');
    const session = await call.gateway!.request('session.create', { request_id: randomUUID(), source: 'gui', client: talkClient });
    if (active !== call) return false;
    if (typeof session.session_id !== 'string' || !session.session_id || session.running !== false ||
        !Array.isArray(session.pending) || session.pending.length || !Array.isArray(session.prompts) || session.prompts.length) {
      throw new Error('Fresh Hermes session unavailable');
    }
    call.sessionId = session.session_id;
    call.stage = 'submitting';
    return true;
  }
  async function delegate(call: Call, turn: Turn, text: string, context: string) {
    try {
      if (!call.sessionId && !await create(call)) return;
      if (active !== call || call.turn !== turn) return;
      const receipt = await call.gateway!.request('prompt.submit', {
        session_id: call.sessionId, submission_id: randomUUID(), text,
        surface: 'voice-live', voice_context: context,
      });
      if (active !== call || call.turn !== turn) return;
      const ref = receipt.ref as Frame | undefined;
      if (ref?.session_id !== call.sessionId || ref?.profile_id !== hermes.profileHome ||
          typeof receipt.admission_id !== 'string' || !['started', 'queued', 'terminal'].includes(String(receipt.status))) {
        throw new Error('Unconfirmed admission');
      }
      turn.admissionId = receipt.admission_id;
      if (typeof receipt.execution_generation === 'number') turn.generation = receipt.execution_generation;
      call.stage = 'waiting_result';
      progress(call, 'request_accepted');
      for (const early of turn.early) event(call, early);
      turn.early = [];
      for (const early of turn.work.early) event(call, early);
      turn.work.early = [];
      if (call.turn === turn && turn.pendingControl) {
        const pending = turn.pendingControl;
        turn.pendingControl = undefined;
        void control(call, turn, pending);
      }
      // A terminal receipt can arrive after completion. Obtain its durable result if no event was observed.
      if (call.turn === turn && receipt.status === 'terminal') {
        const settled = await call.gateway!.request('prompt.receipt', { session_id: call.sessionId,
          admission_id: turn.admissionId, include_result: true });
        if (active !== call || call.turn !== turn) return;
        if ((settled.ref as Frame | undefined)?.session_id !== call.sessionId || settled.admission_id !== turn.admissionId ||
            settled.status !== 'terminal') throw new Error('Unconfirmed settlement');
        const result = settled.result as Frame | undefined;
        event(call, { type: 'message.complete', session_id: call.sessionId, admission_id: turn.admissionId,
          payload: { outcome: settled.outcome, text: result?.final_response } });
      }
    } catch (error) { fail(call, error); }
  }
  async function control(call: Call, turn: Turn, message: Extract<ClientMessage, { type: 'live-steer' | 'live-cancel' }>) {
    if (turn.controlling) return;
    if (!turn.admissionId) {
      turn.pendingControl = message;
      return;
    }
    turn.controlling = true;
    call.stage = 'controlling';
    try {
      if (message.type === 'live-cancel') {
        // The authority cancels this exact admission, even if it is still queued.
        await call.gateway!.request('prompt.cancel', { session_id: call.sessionId, admission_id: turn.admissionId });
      } else if (turn.generation !== undefined) {
        const response = await call.gateway!.request('session.steer', { session_id: call.sessionId,
          execution_generation: turn.generation, text: message.text });
        if (call.turn === turn) notice(call, turn, response.status === 'queued' ? 'steered' : 'steer_failed');
      } else notice(call, turn, 'steer_failed');
    } catch (error) { fail(call, error); }
    finally {
      turn.controlling = false;
      if (active === call && call.turn === turn) call.stage = 'waiting_result';
    }
  }
  function command(socket: WebSocket, message: ClientMessage) {
    if (message.type === 'live-start') {
      if (active) return send(socket, { type: 'error', callId: message.callId, code: 'busy' });
      if (!message.sdp.startsWith('v=0')) return send(socket, { type: 'error', callId: message.callId, code: 'invalid_request' });
      // An unknown, expired, reused or other-profile handle never falls back to a new chat.
      const resumeId = message.resume === undefined ? undefined : handles.takeChat(message.resume, hermes.profileHome);
      if (message.resume !== undefined && !resumeId) return send(socket, { type: 'error', callId: message.callId, code: 'resume_unavailable' });
      const call: Call = { socket, id: message.callId, lifetime: new AbortController(), link: new AbortController(), requests: new Set(),
        ready: false, progress: message.progress === true, activity: message.activity === true, stage: 'connecting_hermes', startedAt: performance.now(), logCount: 0,
        ...(resumeId ? { resumeId } : {}) };
      active = call;
      record(call, 'started');
      void start(call, message.sdp);
      return;
    }
    const call = active;
    if (!call || call.socket !== socket || call.id !== message.callId) return;
    if (message.type === 'end') return release(socket);
    if (message.type === 'live-report') return record(call, 'client', undefined, message.event);
    if (!call.ready) return;
    if (message.type === 'live-delegate') {
      if (call.requests.has(message.requestId)) return;
      if (call.requests.size >= 200) return fail(call, new VoiceError('voice_unavailable'));
      call.requests.add(message.requestId);
      if (call.turn) {
        emit(call, { type: 'live-result', callId: call.id, requestId: message.requestId,
          text: 'A Hermes request is still in progress. Ask to change or cancel it first.' });
        return;
      }
      const turn: Turn = { requestId: message.requestId, run: talk.begin(), early: [], controlling: false,
        work: { steps: 0, open: new Map(), early: [] } };
      call.turn = turn;
      call.stage = 'submitting';
      void delegate(call, turn, message.text, message.context);
    } else if ((message.type === 'live-steer' || message.type === 'live-cancel') && call.turn?.requestId === message.requestId) {
      void control(call, call.turn, message);
    }
  }
  return { command, release };
}
