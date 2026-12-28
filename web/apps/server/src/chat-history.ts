// Turns what Hermes returns into the Chat page's entries: messages, step labels and stop marks. Reasoning,
// tool arguments and tool results are never copied out; a step's label is the one the Status page shows.
import { createCipheriv, createDecipheriv, createHash, createHmac } from 'node:crypto';
import { chatHistoryMessages, chatTextLimit } from '@kitbox/shared';
import type { ChatEntry, ChatSource, ChatContext } from '@kitbox/shared';
import { clip } from './conversations.js';
import { categoryOf, stepLabel } from './hermes-sessions.js';
import type { CallInput } from './hermes-sessions.js';

type Frame = Record<string, unknown>;
// Hermes sends these with a resumed chat, while Kit works and with each finished reply. Nothing else in
// its usage report (model, costs, allowance) is passed on.
export function contextOf(usage: unknown): ChatContext | undefined {
  if (typeof usage !== 'object' || !usage) return undefined;
  const { context_used: used, context_max: max, compressions, context_estimated: estimated } = usage as Record<string, unknown>;
  const whole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  if (!whole(used) || !whole(max) || !used || !max) return undefined;
  return { used: Math.min(used, max), max, ...(whole(compressions) ? { compressions } : {}), ...(estimated === true ? { estimated: true as const } : {}) };
}

export const record = (value: unknown): value is Frame => !!value && typeof value === 'object' && !Array.isArray(value);
const short = (value: string) => createHash('sha256').update(value).digest('base64url').slice(0, 20);
// The page made this ID itself, so it can match its own unconfirmed message to the saved one.
export const userEntryId = (submissionId: string) => /^[0-9a-f-]{36}$/.test(submissionId) ? `u-${submissionId}` : `u-${short(submissionId)}`;
export const stepEntryId = (toolId: string) => `s-${short(toolId)}`;
export const textEntryId = (turnId: unknown, segment: unknown) => `t-${short(String(turnId ?? ''))}-${Number.isInteger(segment) ? segment : 0}`;

// ─── Sealed references ───────────────────────────────────────────────────────────────────────────
// AES-GCM with a nonce derived from the content, so one chat always has the same reference.
export function createSealer(key: Buffer, profile: string) {
  return {
    seal(sessionId: string) {
      const nonce = createHmac('sha256', key).update(`${profile}\0${sessionId}`).digest().subarray(0, 12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(profile));
      const body = Buffer.concat([cipher.update(sessionId, 'utf8'), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64url');
    },
    open(ref: string) {
      try {
        const raw = Buffer.from(ref, 'base64url');
        const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12)).setAAD(Buffer.from(profile)).setAuthTag(raw.subarray(12, 28));
        return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
      } catch { return undefined; }
    },
  };
}

// ─── Sources ─────────────────────────────────────────────────────────────────────────────────────
// Discord chats can be read here. Sending to one could post in Discord, so that is refused.
export const writableSources: ReadonlySet<string> = new Set(['local', 'gui', 'desktop', 'cli', 'tui']);
export const chatSources: ReadonlySet<string> = new Set([...writableSources, 'discord']);
export function sourceOf(source: unknown, client: unknown): ChatSource {
  if (source === 'discord') return 'discord';
  if (record(client) && client.name === 'kitbox-talk') return 'kitbox';
  return source === 'gui' ? 'web' : source === 'desktop' ? 'desktop' : source === 'cli' || source === 'tui' ? 'terminal' : 'local';
}

// ─── Steps ───────────────────────────────────────────────────────────────────────────────────────
export function describeTool(name: unknown, args: unknown) {
  const input = record(args) ? args : {};
  const text = (value: unknown) => typeof value === 'string' && value ? value.slice(0, 200) : undefined;
  const pick = (key: string, value: string | undefined) => value === undefined ? {} : { [key]: value };
  const tool = typeof name === 'string' && name ? name : 'tool';
  const call: CallInput = { id: '', name: tool, ...pick('path', text(input.path) ?? text(input.file_path)), ...pick('command', text(input.command)),
    ...pick('query', text(input.query)), ...pick('pattern', text(input.pattern)), ...pick('skill', text(input.name)),
    ...pick('url', text(Array.isArray(input.urls) ? input.urls[0] : input.url)),
    ...(Array.isArray(input.tasks) ? { tasks: input.tasks.length } : {}) };
  return { label: stepLabel(call), category: categoryOf(tool) };
}

function toolFailed(content: unknown) {
  if (typeof content !== 'string' || !content.startsWith('{')) return false;
  try {
    const value: unknown = JSON.parse(content);
    return record(value) && ((value.error !== undefined && value.error !== null) || (Number.isInteger(value.exit_code) && value.exit_code !== 0));
  } catch { return false; }
}

// ─── History ─────────────────────────────────────────────────────────────────────────────────────
function plain(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => record(part) && typeof part.text === 'string' && ['text', 'input_text', 'output_text'].includes(String(part.type)) ? part.text : '').join('');
}
// What Kit said between steps is saved apart from the reply text, as finished output messages.
function spoken(message: Frame) {
  const text = plain(message.text ?? message.content);
  if (text.trim() || !Array.isArray(message.codex_message_items)) return text;
  return message.codex_message_items.filter(item => record(item) && item.type === 'message' && item.role === 'assistant')
    .map(item => plain((item as Frame).content)).join('\n\n');
}

const totalUnits = 600_000;
const maxEntries = 1000;

// snapshot: session.resume with display_projection, whose rows leave out summaries only the model reads.
export function historyEntries(snapshot: Frame): { entries: ChatEntry[]; trimmed: boolean } {
  const raw = Array.isArray(snapshot.messages) ? snapshot.messages.filter(record) : [];
  const rows = Array.isArray(snapshot.display_messages) ? snapshot.display_messages.filter(record) : raw;
  const failed = new Set(raw.filter(row => row.role === 'tool' && toolFailed(row.content)).map(row => row.tool_call_id));
  const entries: ChatEntry[] = [];
  let askedAt = 0;
  rows.forEach((row, index) => {
    const at = typeof row.timestamp === 'number' && row.timestamp > 0 ? Math.round(row.timestamp * 1000) : undefined;
    const meta = record(row.display_metadata) ? row.display_metadata : {};
    const key = Number.isInteger(row.row_id) ? `m-${String(row.row_id)}` : `n-${index}`;
    const stamp = at === undefined ? {} : { at };
    if (row.role === 'tool') {
      const step = describeTool(row.name ?? row.tool_name, row.args);
      const end = at ?? askedAt;
      entries.push({ kind: 'step', id: typeof row.tool_call_id === 'string' ? stepEntryId(row.tool_call_id) : key, ...step,
        status: failed.has(row.tool_call_id) ? 'failed' : 'done', startedAt: Math.min(askedAt || end, end), endedAt: end });
      askedAt = end;
      return;
    }
    if (row.role !== 'user' && row.role !== 'assistant') return;
    if (at !== undefined) askedAt = at;
    if (row.finish_reason === 'interrupted' || meta.interrupted === true) {
      const text = spoken(row).trim();
      if (text && row.display_kind !== 'hidden') entries.push({ kind: 'kit', id: `${key}-t`, text: clip(text, chatTextLimit), ...stamp });
      entries.push({ kind: 'notice', id: key, notice: 'stopped', ...stamp });
      return;
    }
    if (row.display_kind === 'hidden') return;
    const text = spoken(row).trim();
    if (!text) return;
    const clipped = text.length > chatTextLimit ? { clipped: true as const } : {};
    const id = row.role === 'user' && typeof meta.submission_id === 'string' ? userEntryId(meta.submission_id) : key;
    entries.push({ kind: row.role === 'user' ? 'you' : 'kit', id, text: clip(text, chatTextLimit), ...stamp, ...clipped });
  });
  // Newest first until a limit is reached; what is left out is said on the page.
  let units = 0, messages = 0, start = entries.length;
  while (start > 0 && entries.length - start < maxEntries) {
    const entry = entries[start - 1]!;
    if (entry.kind === 'you' || entry.kind === 'kit') {
      if (messages >= chatHistoryMessages || (messages > 0 && units + entry.text.length > totalUnits)) break;
      messages++;
      units += entry.text.length;
    }
    start--;
  }
  return { entries: entries.slice(start), trimmed: start > 0 };
}
