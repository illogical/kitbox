// The Chat page's messages: typed, turn-based work with Kit. They travel only on the owner-authenticated
// /events socket, only to a socket that opened a chat, and never through presence, the panel or logs.
// The server keeps each open chat's transcript; the client upserts entries by id, so a repeat is harmless.
import { z } from 'zod';
import { statusCategorySchema } from './status.js';

export const chatTextLimit = 100_000; // one message, about two hours of speech
export const chatHistoryMessages = 100;
const time = z.number().int().nonnegative();
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const text = z.string().max(chatTextLimit);
// A sealed reference to a Hermes chat. Only the server can open it, and it stays the same for a chat,
// so a reload or a server restart can return to it. A real Hermes ID never leaves the server.
export const chatRefSchema = z.string().regex(/^[A-Za-z0-9_-]{40,600}$/);
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

export const chatSourceSchema = z.enum(['kitbox', 'web', 'discord', 'desktop', 'terminal', 'local']);
export type ChatSource = z.infer<typeof chatSourceSchema>;

// How full Kit's context window is for one chat, as Hermes reports it. Numbers only.
export const chatContextSchema = z.object({ used: z.number().int().positive(), max: z.number().int().positive(),
  // Times older messages have been summarized to make room.
  compressions: z.number().int().nonnegative().optional(), estimated: z.literal(true).optional() }).strict();
export type ChatContext = z.infer<typeof chatContextSchema>;

export const chatEntrySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('you'), id, text, at: time.optional(), clipped: z.literal(true).optional() }).strict(),
  z.object({ kind: z.literal('kit'), id, text, at: time.optional(), clipped: z.literal(true).optional() }).strict(),
  // A label naming what a step works on, as on the Status page. Never its arguments or result.
  z.object({ kind: z.literal('step'), id, category: statusCategorySchema, label: z.string().min(1).max(60), agent: z.literal(true).optional(),
    status: z.enum(['running', 'done', 'failed', 'stopped']), startedAt: time, endedAt: time.optional() }).strict(),
  z.object({ kind: z.literal('notice'), id, notice: z.enum(['stopped', 'failed']), at: time.optional() }).strict(),
]);
export type ChatEntry = z.infer<typeof chatEntrySchema>;
export type ChatStep = Extract<ChatEntry, { kind: 'step' }>;

// Something Kit is waiting on the owner for. The key is this server's own: Hermes ids never leave it.
export const approvalChoiceSchema = z.enum(['once', 'session', 'always', 'deny']);
export type ApprovalChoice = z.infer<typeof approvalChoiceSchema>;
export const chatPromptTextLimit = 8000;
export const chatPromptSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('approval'), key: id, command: z.string().max(chatPromptTextLimit), description: z.string().max(chatPromptTextLimit),
    // A command too long to show whole can only be answered in Hermes Web.
    clipped: z.literal(true).optional(), choices: z.array(approvalChoiceSchema).min(1).max(4), deadlineAt: time.optional() }).strict(),
  z.object({ kind: z.literal('clarify'), key: id, question: z.string().max(chatPromptTextLimit), choices: z.array(z.string().min(1).max(2000)).max(20),
    multi: z.boolean(), deadlineAt: time.optional() }).strict(),
]);
export type ChatPrompt = z.infer<typeof chatPromptSchema>;
const chatPrompts = z.array(chatPromptSchema).max(10);

export const chatTurnSchema = z.object({
  // lost: Hermes could not be reached again, so the outcome is unknown.
  stage: z.enum(['waiting', 'working', 'attention', 'done', 'stopped', 'failed', 'lost']),
  startedAt: time, endedAt: time.optional(), attention: z.enum(['approval', 'clarify']).optional(),
}).strict();
export type ChatTurn = z.infer<typeof chatTurnSchema>;

// chatId names this view of a chat. For a new chat it also makes creating it safe to retry.
export const chatClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('chat-open'), chatId: uuid, ref: chatRefSchema }).strict(),
  z.object({ type: z.literal('chat-send'), chatId: uuid, ref: chatRefSchema.optional(), requestId: uuid, text: text.min(1) }).strict(),
  z.object({ type: z.literal('chat-stop'), chatId: uuid }).strict(),
  z.object({ type: z.literal('chat-close'), chatId: uuid }).strict(),
  // choice answers an approval. answers answers a question: none skips it.
  z.object({ type: z.literal('chat-answer'), chatId: uuid, key: id, choice: approvalChoiceSchema.optional(),
    answers: z.array(z.string().min(1).max(4000)).max(21).optional() }).strict(),
]);
export type ChatClientMessage = z.infer<typeof chatClientMessageSchema>;

export const chatServerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('chat-opened'), chatId: uuid, ref: chatRefSchema, now: time, title: z.string().max(160), source: chatSourceSchema,
    readOnly: z.boolean(), trimmed: z.boolean(), entries: z.array(chatEntrySchema).max(1200), turn: chatTurnSchema.optional(), context: chatContextSchema.optional(), prompts: chatPrompts.optional() }).strict(),
  // Everything this chat is waiting on, each time that changes.
  z.object({ type: z.literal('chat-prompts'), chatId: uuid, now: time, prompts: chatPrompts }).strict(),
  z.object({ type: z.literal('chat-context'), chatId: uuid, context: chatContextSchema }).strict(),
  // Hermes confirmed the message. Until this arrives, the client keeps the text.
  z.object({ type: z.literal('chat-accepted'), chatId: uuid, requestId: uuid, ref: chatRefSchema }).strict(),
  z.object({ type: z.literal('chat-entry'), chatId: uuid, entry: chatEntrySchema }).strict(),
  z.object({ type: z.literal('chat-delta'), chatId: uuid, id, offset: z.number().int().nonnegative(), text }).strict(),
  z.object({ type: z.literal('chat-turn'), chatId: uuid, now: time, turn: chatTurnSchema }).strict(),
  z.object({ type: z.literal('chat-title'), chatId: uuid, title: z.string().min(1).max(160) }).strict(),
  z.object({ type: z.literal('chat-link'), chatId: uuid, ok: z.boolean() }).strict(),
  // unsent: retrying with the same requestId never sends twice.
  z.object({ type: z.literal('chat-error'), chatId: uuid, requestId: uuid.optional(), key: id.optional(),
    code: z.enum(['missing', 'unavailable', 'unsent', 'busy', 'read_only', 'in_call', 'stop_failed',
      // prompt_gone: answered elsewhere or out of time before this answer arrived.
      'answer_failed', 'prompt_gone']) }).strict(),
]);
export type ChatServerMessage = z.infer<typeof chatServerMessageSchema>;
export type ChatErrorCode = Extract<ChatServerMessage, { type: 'chat-error' }>['code'];

export const chatRowSchema = z.object({ ref: chatRefSchema, title: z.string().min(1).max(160), lastActiveAt: time,
  running: z.boolean(), source: chatSourceSchema, readOnly: z.boolean() }).strict();
export type ChatRow = z.infer<typeof chatRowSchema>;
export const chatPageSchema = z.object({ rows: z.array(chatRowSchema).max(50), nextCursor: z.string().max(64).optional() }).strict();
export type ChatPage = z.infer<typeof chatPageSchema>;

// Kept by the page in its own browser: a draft, and a message Hermes has not confirmed yet. Sending again
// with the same chatId and requestId never sends twice.
export const chatDraftSchema = z.object({ text: z.string(), at: z.number(), part: z.number().int().min(2).optional() });
export type ChatDraft = z.infer<typeof chatDraftSchema>;
export const chatOutboxSchema = z.object({ chatId: uuid, requestId: uuid, text: text.min(1), at: z.number() });
export type ChatOutbox = z.infer<typeof chatOutboxSchema>;
