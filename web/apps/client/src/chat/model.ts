// What the Chat page says about a chat: the one status line, and how an over-long message is divided.
import { chatTextLimit } from '@kitbox/shared';
import type { ChatErrorCode } from '@kitbox/shared';
import { compactDuration } from '../status/model';
import type { ChatView } from './client';

export const doneCueMs = 20_000;
export type StatusAction = 'retry' | 'edit' | 'reopen';
export interface StatusLine {
  stage: 'idle' | 'opening' | 'sending' | 'waiting' | 'working' | 'replying' | 'attention' | 'done' | 'stopped' | 'failed' | 'reconnecting' | 'note';
  text: string;
  detail?: string; // changes often, so it is not announced
  since?: number; // shows a running clock from here, in this device's time
  actions?: StatusAction[];
}

const unsent: Partial<Record<ChatErrorCode, string>> = {
  busy: 'Not sent · Kit is still on the last message',
  read_only: 'Not sent · this chat is read-only here',
  in_call: 'Not sent · this chat is in a voice call',
  missing: 'Not sent · this chat could not be found',
};

export function statusLine(view: ChatView, connected: boolean, now: number): StatusLine {
  const { turn, pending } = view;
  const working = !!turn && ['waiting', 'working', 'attention'].includes(turn.stage);
  const since = turn && turn.startedAt - view.skew;
  if (!connected) return { stage: 'reconnecting', text: working ? 'Reconnecting · Kit may still be working' : pending?.state === 'sending' ? 'Reconnecting · your message will be sent' : 'Reconnecting' };
  if (pending?.state === 'failed') return { stage: 'failed', text: unsent[pending.code ?? 'unsent'] ?? 'Not confirmed · Hermes did not answer', actions: ['retry', 'edit'] };
  if (view.status === 'loading') return { stage: 'opening', text: 'Opening chat…' };
  if (view.status !== 'ready') return { stage: 'failed', text: view.status === 'missing' ? 'This chat could not be found' : 'This chat could not be opened', actions: ['reopen'] };
  if (pending) return { stage: 'sending', text: 'Sending…' };
  if (turn && working) {
    if (view.stopFailed) return { stage: 'failed', text: 'Could not stop Kit. Try again', since };
    if (view.stopping) return { stage: 'working', text: 'Stopping…', since };
    if (!view.linked) return { stage: 'reconnecting', text: 'Reconnecting · Kit may still be working', since };
    if (turn.stage === 'waiting') return { stage: 'waiting', text: 'Kit has it · waiting to start', since };
    if (turn.stage === 'attention') return { stage: 'attention', since,
      text: `${turn.attention === 'approval' ? 'Kit needs your approval' : 'Kit has a question'} · ${view.prompts.length ? 'answer above' : 'open Hermes Web'}` };
    const running = view.entries.filter(entry => entry.kind === 'step' && entry.status === 'running');
    const latest = running.at(-1);
    if (latest?.kind === 'step') return { stage: 'working', text: 'Kit is working', since, detail: `${running.length} ${running.length === 1 ? 'step' : 'steps'} running · ${latest.label}` };
    return view.streaming ? { stage: 'replying', text: 'Replying…', since } : { stage: 'working', text: 'Kit is working', since };
  }
  if (view.readOnly) return { stage: 'note', text: 'Read-only here · answer Kit in Discord' };
  if (!turn) return { stage: 'idle', text: '' };
  const took = turn.endedAt === undefined ? '' : ` after ${compactDuration(turn.endedAt - turn.startedAt)}`;
  // A failure stays until the next message. Success is a short cue, from when it really ended.
  if (turn.stage === 'failed') return { stage: 'failed', text: `Kit could not finish${took && ` · failed${took}`}` };
  if (turn.stage === 'stopped') return { stage: 'stopped', text: `Stopped${took}` };
  if (turn.stage === 'lost') return { stage: 'failed', text: 'Lost contact with Hermes · the outcome is unknown', actions: ['reopen'] };
  const age = turn.endedAt === undefined ? Infinity : now + view.skew - turn.endedAt;
  return age < doneCueMs ? { stage: 'done', text: `Finished in ${compactDuration(turn.endedAt! - turn.startedAt)}` } : { stage: 'idle', text: '' };
}

// ─── Messages over the limit ─────────────────────────────────────────────────────────────────────
const headerRoom = 200;
const room = chatTextLimit - headerRoom;
// The last natural break in reach: a paragraph, a line, a sentence, a word. Never inside a character.
function cut(text: string) {
  if (text.length <= room) return text.length;
  const reach = text.slice(0, room);
  for (const mark of ['\n\n', '\n', '. ', ' ']) {
    const at = reach.lastIndexOf(mark);
    if (at > room * .8) return at + mark.length;
  }
  return /[\uD800-\uDBFF]$/.test(reach) ? room - 1 : room;
}
export function partsLeft(text: string) {
  let count = 1;
  for (let rest = text; cut(rest) < rest.length; count++) rest = rest.slice(cut(rest));
  return count;
}
// What Send sends now. A text over the limit goes in numbered parts, one per Send, and the rest stays in the box.
export function nextPart(draft: string, part?: number): { text: string; rest: string; part?: number } {
  if (!part && draft.length <= chatTextLimit) return { text: draft, rest: '' };
  const number = part ?? 1;
  const total = number - 1 + partsLeft(draft);
  const at = cut(draft);
  const more = number < total;
  const head = `[Part ${number} of ${total} of one long message.${more ? ' More follows; wait for the last part before acting on it.' : ' This is the last part.'}]\n\n`;
  return { text: head + draft.slice(0, at), rest: draft.slice(at), ...(more ? { part: number + 1 } : {}) };
}
