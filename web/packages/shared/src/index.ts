import { z } from 'zod';

const id = z.string().min(1).max(80);
export const chatSchema = z.object({ id, title: z.string().min(1).max(160), completedTurns: z.number().int().nonnegative() }).strict();
export const chatsSchema = z.array(chatSchema).max(100);
export type Chat = z.infer<typeof chatSchema>;
export const presenceSchema = z.object({
  state: z.enum(['unknown', 'standing_by', 'working', 'finished', 'interrupted', 'failed']),
  connection: z.enum(['none', 'some', 'all']),
  tracking: z.enum(['unavailable', 'limited', 'current']),
  active: z.number().int().min(0).max(100),
}).strict();
export type Presence = z.infer<typeof presenceSchema>;
export const unavailablePresence: Presence = { state: 'unknown', connection: 'none', tracking: 'unavailable', active: 0 };
export const callPhaseSchema = z.enum(['listening', 'thinking', 'speaking', 'interrupted']);
export type CallPhase = z.infer<typeof callPhaseSchema>;
export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start'), callId: id, chatId: id, quota: z.boolean() }).strict(),
  z.object({ type: z.literal('end'), callId: id }).strict(),
  z.object({ type: z.literal('delegate'), callId: id, requestId: id }).strict(),
  z.object({ type: z.literal('interrupt'), callId: id }).strict(),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;
export const errorCodeSchema = z.enum(['busy', 'chat_unavailable', 'quota', 'invalid_request']);
export const serverMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('presence'), presence: presenceSchema }).strict(),
  z.object({ type: z.literal('phase'), callId: id, phase: callPhaseSchema }).strict(),
  z.object({ type: z.literal('result'), callId: id, requestId: id, text: z.string().max(300) }).strict(),
  z.object({ type: z.literal('error'), callId: id, code: errorCodeSchema }).strict(),
]);
export type ServerMessage = z.infer<typeof serverMessageSchema>;
