import { z } from 'zod';

export * from './presence-labels.js';

const id = z.string().min(1).max(80);
export const chatSchema = z.object({ id, title: z.string().min(1).max(160), completedTurns: z.number().int().nonnegative() }).strict();
export const chatsSchema = z.array(chatSchema).max(100);
export type Chat = z.infer<typeof chatSchema>;
export const presenceSchema = z.object({
  state: z.enum(['unknown', 'standing_by', 'working', 'finished', 'interrupted', 'failed', 'quiet', 'notice', 'initializing']),
  connection: z.enum(['none', 'some', 'all']),
  tracking: z.enum(['unavailable', 'limited', 'current']),
  active: z.number().int().min(0).max(4096),
  source: z.enum(['fixture', 'hermes', 'pending']),
  feed: z.enum(['available', 'unavailable']),
}).strict();
export const bridgePresenceSchema = z.object({
  agent: z.literal('Kit'),
  state: z.enum(['unknown', 'working', 'finished']),
  observerConnection: z.enum(['none', 'some', 'all']),
  tracking: z.enum(['initializing', 'limited', 'current']),
  observedActive: z.number().int().min(0).max(4096).optional(),
  activityStatus: z.literal('notice').optional(),
  overflow: z.boolean().optional(),
  simulated: z.literal(false).optional(),
});
export type Presence = z.infer<typeof presenceSchema>;
export const unavailablePresence: Presence = { state: 'unknown', connection: 'none', tracking: 'unavailable', active: 0, source: 'pending', feed: 'unavailable' };
export const callPhaseSchema = z.enum(['listening', 'thinking', 'speaking', 'interrupted']);
export type CallPhase = z.infer<typeof callPhaseSchema>;
// Coarse browser-side milestones for the server log. They never carry content.
export const liveReportSchema = z.enum(['peer_connected', 'channel_open', 'session_started', 'speech_recognized',
  'output_track', 'response_generated', 'audio_detected', 'no_audio_after_response', 'request_sent', 'request_completed',
  'provider_error', 'playback_unavailable', 'lost']);
export type LiveReport = z.infer<typeof liveReportSchema>;
export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start'), callId: id, chatId: id, quota: z.boolean() }).strict(),
  z.object({ type: z.literal('end'), callId: id }).strict(),
  z.object({ type: z.literal('delegate'), callId: id, requestId: id }).strict(),
  z.object({ type: z.literal('interrupt'), callId: id }).strict(),
  z.object({ type: z.literal('live-start'), callId: id, sdp: z.string().min(1).max(262144),
    progress: z.literal(true).optional() }).strict(),
  z.object({ type: z.literal('live-delegate'), callId: id, requestId: id, text: z.string().min(1).max(12000),
    context: z.string().max(12000) }).strict(),
  z.object({ type: z.literal('live-steer'), callId: id, requestId: id, text: z.string().min(1).max(12000) }).strict(),
  z.object({ type: z.literal('live-cancel'), callId: id, requestId: id }).strict(),
  z.object({ type: z.literal('live-report'), callId: id, event: liveReportSchema }).strict(),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;
export const errorCodeSchema = z.enum(['busy', 'chat_unavailable', 'quota', 'invalid_request', 'hermes_unavailable', 'subscription_unavailable', 'voice_unavailable']);
export const serverMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('meter'), enabled: z.boolean() }).strict(),
  z.object({ type: z.literal('live-mode'), enabled: z.literal(true) }).strict(),
  z.object({ type: z.literal('heartbeat') }).strict(),
  z.object({ type: z.literal('live-progress'), callId: id,
    stage: z.enum(['connecting_hermes', 'creating_chat', 'negotiating', 'request_accepted']) }).strict(),
  z.object({ type: z.literal('live-answer'), callId: id, sdp: z.string().min(1).max(262144), greeting: z.string().max(4000) }).strict(),
  z.object({ type: z.literal('live-result'), callId: id, requestId: id, text: z.string().max(16000) }).strict(),
  z.object({ type: z.literal('live-notice'), callId: id, requestId: id, notice: z.enum(['approval', 'clarification', 'resolved', 'steered', 'steer_failed', 'cancelled', 'failed']) }).strict(),
  z.object({ type: z.literal('presence'), presence: presenceSchema }).strict(),
  z.object({ type: z.literal('phase'), callId: id, phase: callPhaseSchema }).strict(),
  z.object({ type: z.literal('result'), callId: id, requestId: id, text: z.string().max(300) }).strict(),
  z.object({ type: z.literal('error'), callId: id, code: errorCodeSchema }).strict(),
]);
export type ServerMessage = z.infer<typeof serverMessageSchema>;

export const hermesObjectSchema = z.record(z.string(), z.unknown());
export const hermesVoiceStatusSchema = z.object({
  ok: z.literal(true), selected: z.literal('gpt-live'), mode: z.literal('gpt-live'), available: z.literal(true),
  engines: z.object({ 'gpt-live': z.object({
    available: z.literal(true), auth: z.literal('subscription'), source: z.literal('ChatGPT subscription'),
    credentials: z.object({ subscription: z.literal(true) }),
  }) }),
});
export const hermesVoiceAnswerSchema = z.object({
  ok: z.literal(true), engine: z.literal('gpt-live'), protocol: z.literal('frameless_bidi'),
  transport: z.object({ type: z.literal('webrtc'), sdp: z.string().startsWith('v=0').max(262144) }),
  greeting: z.string().max(4000).default(''), auth_fallback: z.null().optional(), release_id: z.never().optional(),
});
export const hermesReleaseSchema = z.object({ release_id: z.string().min(1).max(2048) });
export const hermesTicketSchema = z.object({ ticket: z.string().min(1).max(2048) });
