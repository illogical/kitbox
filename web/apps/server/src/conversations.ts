// Prior Hermes chats for Talk's Conversations panel. Real Hermes IDs and cursors stay in this
// process behind short-lived random handles; previews, replies, titles and history are never logged.
import { randomBytes } from 'node:crypto';
import type { ConversationPage, ConversationRow, ConversationView, HistoryMessage } from '@kitbox/shared';
import type { HermesVoice } from './hermes.js';

export const handleLifetimeMs = 10 * 60_000;
export const maxHandles = 500;
const pageSize = 20;
// The chats Hermes Web's sidebar shows. Messaging lanes (Discord and others) and cron stay out.
export const listedSources: ReadonlySet<string> = new Set(['local', 'gui', 'desktop', 'cli', 'tui']);
const sessionIdPattern = /^[A-Za-z0-9_.:-]{1,256}$/;

type Entry = { kind: 'chat' | 'cursor'; value: string; profile: string; expires: number };
export type ConversationHandles = ReturnType<typeof createConversationHandles>;

export function createConversationHandles(now: () => number = Date.now) {
  const entries = new Map<string, Entry>();
  function prune() {
    const at = now();
    for (const [handle, entry] of entries) if (entry.expires <= at) entries.delete(handle);
  }
  function issue(kind: Entry['kind'], value: string, profile: string) {
    prune();
    // Map order is issue order, so the oldest handle goes first.
    while (entries.size >= maxHandles) entries.delete(entries.keys().next().value!);
    const handle = randomBytes(16).toString('base64url');
    entries.set(handle, { kind, value, profile, expires: now() + handleLifetimeMs });
    return handle;
  }
  function find(handle: string, kind: Entry['kind'], profile: string) {
    prune();
    const entry = entries.get(handle);
    return entry?.kind === kind && entry.profile === profile ? entry : undefined;
  }
  return {
    chat: (sessionId: string, profile: string) => issue('chat', sessionId, profile),
    cursor: (cursor: string, profile: string) => issue('cursor', cursor, profile),
    // Reading a chat leaves its handle usable.
    peekChat: (handle: string, profile: string) => find(handle, 'chat', profile)?.value,
    // A chat handle continues one call, once.
    takeChat(handle: string, profile: string) {
      const entry = find(handle, 'chat', profile);
      if (entry) entries.delete(handle);
      return entry?.value;
    },
    readCursor: (handle: string, profile: string) => find(handle, 'cursor', profile)?.value,
    get size() { prune(); return entries.size; },
  };
}

// Never split a surrogate pair when cutting.
export function clip(text: string, units: number) {
  if (text.length <= units) return text;
  const last = text.charCodeAt(units - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? units - 1 : units);
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function listedRow(row: unknown, wanted: ReadonlySet<string> = listedSources): { sessionId: string; row: Omit<ConversationRow, 'handle'> } | undefined {
  if (!record(row)) return;
  if (typeof row.source !== 'string' || !wanted.has(row.source)) return;
  if (typeof row.message_count !== 'number' || !(row.message_count > 0)) return;
  if (row.hidden === true || row.archived === true) return;
  const sessionId = [row.session_id, row.id].find(value => typeof value === 'string' && sessionIdPattern.test(value)) as string | undefined;
  if (!sessionId) return;
  const seconds = [row.last_active_at, row.started_at].find(value => typeof value === 'number' && Number.isFinite(value) && value > 0) as number | undefined;
  if (seconds === undefined) return;
  const title = typeof row.title === 'string' ? clip(row.title.replace(/\s+/g, ' ').trim(), 160) : '';
  return { sessionId, row: {
    title: title || 'Untitled conversation',
    lastActiveAt: Math.round(seconds * 1000),
    running: row.running === true,
    fromTalk: record(row.client) && row.client.name === 'kitbox-talk',
  } };
}

export class ConversationCursorError extends Error {}
export class ConversationExpiredError extends Error {}
export class ConversationBusyError extends Error {}

// One short gateway connection per page. Filtering can drop most of a Hermes page, so it reads
// on, asking only for what is still missing, until the page is full or Hermes has no more.
export async function listConversations(hermes: HermesVoice, handles: ConversationHandles, cursorHandle: string | undefined,
  signal: AbortSignal): Promise<ConversationPage> {
  let cursor: string | undefined;
  if (cursorHandle !== undefined) {
    cursor = handles.readCursor(cursorHandle, hermes.profileHome);
    if (cursor === undefined) throw new ConversationCursorError();
  }
  const gateway = await hermes.connect(signal, () => {}, () => {}, { voice: false });
  try {
    const rows: ConversationRow[] = [];
    for (let reads = 0; reads < 5 && rows.length < pageSize; reads++) {
      const result = await gateway.request('session.list', { scope: 'stored', picker: true, limit: pageSize - rows.length,
        ...(cursor === undefined ? {} : { cursor }) });
      const sessions = Array.isArray(result.sessions) ? result.sessions.slice(0, pageSize - rows.length) : [];
      for (const session of sessions) {
        const listed = listedRow(session);
        if (listed) rows.push({ handle: handles.chat(listed.sessionId, hermes.profileHome), ...listed.row });
      }
      cursor = typeof result.next_cursor === 'string' && result.next_cursor.length <= 2048 ? result.next_cursor : undefined;
      if (cursor === undefined) break;
    }
    return { rows, ...(cursor === undefined ? {} : { nextCursor: handles.cursor(cursor, hermes.profileHome) }) };
  } finally { gateway.close(); }
}

// Open one chat for reading, without a call. Hermes mounts a resumed chat read-only (an ended chat
// stays ended until a turn is admitted), so this attaches, takes the snapshot's messages and always
// detaches. A busy chat is refused, as for Continue. Nothing read here is logged or kept.
export async function readConversation(hermes: HermesVoice, handles: ConversationHandles, handle: string,
  signal: AbortSignal): Promise<ConversationView> {
  const sessionId = handles.peekChat(handle, hermes.profileHome);
  if (sessionId === undefined) throw new ConversationExpiredError();
  const gateway = await hermes.connect(signal, () => {}, () => {}, { voice: false });
  let attached: { sessionId: string; subscriptionId: string } | undefined;
  try {
    const snapshot = await gateway.request('session.resume', { session_id: sessionId });
    if (typeof snapshot.session_id === 'string' && snapshot.session_id && typeof snapshot.subscription_id === 'string' && snapshot.subscription_id) {
      attached = { sessionId: snapshot.session_id, subscriptionId: snapshot.subscription_id };
    }
    if (!attached || snapshot.running !== false || !Array.isArray(snapshot.pending) || snapshot.pending.length ||
        !Array.isArray(snapshot.prompts) || snapshot.prompts.length) throw new ConversationBusyError();
    return {
      messages: resumedHistory(snapshot.messages).display,
      handle: handles.chat(sessionId, hermes.profileHome),
      continueHandle: handles.chat(sessionId, hermes.profileHome),
    };
  } finally {
    try {
      if (attached) await gateway.request('session.detach', { session_id: attached.sessionId, subscription_id: attached.subscriptionId });
    } catch { /* Closing the connection below releases it too. */ }
    gateway.close();
  }
}

// Hermes desktop's toLiveHistory shape: text turns only, newest kept.
export interface LiveHistoryItem { type: 'message'; role: 'user' | 'assistant'; content: { type: 'input_text' | 'output_text'; text: string }[] }

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.slice(0, 64).map(part => record(part) && typeof part.text === 'string' &&
    ['text', 'input_text', 'output_text'].includes(String(part.type)) ? part.text : '').join('');
}

// Only user and assistant text; tool rows, tool calls and anything else are skipped.
export function resumedHistory(messages: unknown) {
  const turns: { role: 'user' | 'assistant'; text: string }[] = [];
  if (Array.isArray(messages)) {
    for (let index = messages.length - 1; index >= 0 && turns.length < 24; index--) {
      const message = messages[index];
      if (!record(message) || (message.role !== 'user' && message.role !== 'assistant')) continue;
      const text = clip(textOf(message.content), 16000).trim();
      if (text) turns.unshift({ role: message.role, text });
    }
  }
  const voice: LiveHistoryItem[] = [];
  let budget = 6000;
  for (const turn of turns.toReversed()) {
    const text = clip(turn.text.replace(/\s+/g, ' ').trim(), 1200);
    if (voice.length >= 24 || budget - text.length < 0) break;
    budget -= text.length;
    voice.unshift({ type: 'message', role: turn.role,
      content: [{ type: turn.role === 'assistant' ? 'output_text' : 'input_text', text }] });
  }
  const display: HistoryMessage[] = turns.slice(-20).map(turn => ({
    role: turn.role === 'user' ? 'you' : 'kit', text: clip(turn.text, 4000).trimEnd() }));
  return { voice, display };
}
