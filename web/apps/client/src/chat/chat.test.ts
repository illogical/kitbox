import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatClientMessageSchema, chatTextLimit } from '@kitbox/shared';
import type { ChatClientMessage, ChatEntry, ChatRow } from '@kitbox/shared';
import { ChatClient, uuid } from './client';
import { blocksOf } from './log';
import { nextPart, partsLeft, statusLine } from './model';
import { matching } from './picker';
import { createSaved, maxDrafts } from './saved';

const refA = 'A'.repeat(48);
const refB = 'B'.repeat(48);
function memory(limit = Infinity) {
  const data = new Map<string, string>();
  return { data, get length() { return data.size; }, key: (index: number) => [...data.keys()][index] ?? null, getItem: (key: string) => data.get(key) ?? null,
    setItem(key: string, value: string) { if (value.length > limit) throw new Error('QuotaExceededError'); data.set(key, value); }, removeItem: (key: string) => { data.delete(key); } };
}
function page(storage = memory()) {
  const sent: ChatClientMessage[] = [];
  const chat = new ChatClient(message => { sent.push(chatClientMessageSchema.parse(message)); return true; }, storage);
  chat.connection(true);
  chat.enter();
  const opened = (entries: ChatEntry[] = [], extra: object = {}) => chat.receive({ type: 'chat-opened', chatId: chat.view.chatId, ref: refA, now: Date.now(), title: 'Fixture', source: 'web', readOnly: false, trimmed: false, entries, ...extra });
  const accept = (ref = refA) => { const last = sent.findLast(message => message.type === 'chat-send')!; chat.receive({ type: 'chat-accepted', chatId: last.chatId, requestId: last.requestId, ref }); return last.requestId; };
  return { chat, sent, storage, opened, accept, sends: () => sent.filter(message => message.type === 'chat-send') };
}
beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

describe('chat client', () => {
  it('makes IDs the server accepts', () => { expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/); });

  it('keeps the text until Hermes confirms it, then shows it once', () => {
    const p = page();
    p.chat.write('Hello');
    expect(p.chat.submit()).toBe(true);
    expect(p.chat.view).toMatchObject({ draft: '', pending: { text: 'Hello', state: 'sending' } });
    expect([...p.storage.data.keys()]).toEqual(['kitbox.chat.v1.outbox.new']);
    p.chat.write('Next thought');
    p.chat.keepDraft();
    expect(p.chat.submit()).toBe(false);
    const id = p.accept();
    p.chat.receive({ type: 'chat-entry', chatId: p.chat.view.chatId, entry: { kind: 'you', id: `u-${id}`, text: 'Hello', at: 5 } });
    expect(p.chat.view.entries).toEqual([{ kind: 'you', id: `u-${id}`, text: 'Hello', at: 5 }]);
    expect(p.chat.view.pending).toBeUndefined();
    // The draft typed meanwhile now belongs to the named chat.
    expect([...p.storage.data.keys()].sort()).toEqual([`kitbox.chat.v1.draft.${refA}`, 'kitbox.chat.v1.last']);
  });

  it('repeats the same request after a lost connection, a reload or Retry, and never a new one', () => {
    const p = page();
    p.chat.write('Once');
    p.chat.submit();
    p.chat.connection(false);
    p.chat.connection(true);
    const again = page(p.storage);
    expect(again.chat.view.pending).toMatchObject({ text: 'Once', state: 'sending' });
    p.chat.receive({ type: 'chat-error', chatId: p.chat.view.chatId, requestId: p.sends()[0]!.requestId, code: 'unsent' });
    p.chat.retry();
    const all = [...p.sends(), ...again.sends()];
    expect(all).toHaveLength(4);
    expect(new Set(all.map(message => `${message.chatId} ${message.requestId}`)).size).toBe(1);
  });

  it('asks before repeating an old unconfirmed message', () => {
    const p = page();
    p.chat.write('Old');
    p.chat.submit();
    vi.advanceTimersByTime(11 * 60_000);
    const later = page(p.storage);
    expect(later.sends()).toEqual([]);
    expect(later.chat.view.pending?.state).toBe('failed');
    later.chat.edit();
    expect(later.chat.view).toMatchObject({ draft: 'Old', pending: undefined });
  });

  it('puts an unsent message back ahead of newer text', () => {
    const p = page();
    p.chat.write('First');
    p.chat.submit();
    p.chat.write('Second');
    p.chat.receive({ type: 'chat-error', chatId: p.chat.view.chatId, requestId: p.sends()[0]!.requestId, code: 'unsent' });
    p.chat.edit();
    expect(p.chat.view.draft).toBe('First\n\nSecond');
  });

  it('streams in small batches and reads the chat again after a gap', () => {
    const p = page();
    p.opened([{ kind: 'you', id: 'q', text: 'Hi' }], { turn: { stage: 'working', startedAt: 1 } });
    const { chatId } = p.chat.view;
    p.chat.receive({ type: 'chat-delta', chatId, id: 't-1', offset: 0, text: 'Hel' });
    p.chat.receive({ type: 'chat-delta', chatId, id: 't-1', offset: 3, text: 'lo' });
    expect(p.chat.view.entries).toHaveLength(1);
    vi.advanceTimersByTime(80);
    expect(p.chat.view.entries[1]).toEqual({ kind: 'kit', id: 't-1', text: 'Hello' });
    expect(statusLine(p.chat.view, true, 1000).stage).toBe('replying');
    p.chat.receive({ type: 'chat-delta', chatId, id: 't-1', offset: 50, text: 'lost' });
    vi.advanceTimersByTime(80);
    expect(p.sent.at(-1)).toMatchObject({ type: 'chat-open', ref: refA });
  });

  it('gives each chat its own draft and never stops one by looking at another', () => {
    const p = page();
    p.chat.open(refA);
    p.opened([], { turn: { stage: 'working', startedAt: 1 } });
    p.chat.write('Draft A');
    p.chat.open(refB);
    expect(p.chat.view.draft).toBe('');
    p.chat.write('Draft B');
    p.chat.open(refA);
    expect(p.chat.view.draft).toBe('Draft A');
    p.chat.fresh();
    expect(p.chat.view).toMatchObject({ draft: '', title: 'New chat' });
    expect(p.sent.map(message => message.type)).not.toContain('chat-stop');
    // After a reload, both are still there.
    const next = page(p.storage);
    next.chat.open(refB);
    expect(next.chat.view.draft).toBe('Draft B');
  });

  it('settles a message confirmed after the owner moved to another chat', () => {
    const p = page();
    p.chat.write('Go');
    p.chat.submit();
    const first = p.chat.view.chatId;
    p.chat.open(refB);
    p.accept(refA);
    expect(p.chat.store.getState().views[first]).toMatchObject({ ref: refA, pending: undefined });
    expect(p.storage.data.get('kitbox.chat.v1.last')).toBe(refB);
    expect(p.storage.data.has('kitbox.chat.v1.outbox.new')).toBe(false);
  });

  it('ignores other messages and survives a malformed one', () => {
    const p = page();
    expect(p.chat.receive({ type: 'heartbeat' })).toBe(false);
    expect(p.chat.receive({ type: 'chat-entry', chatId: 'bad' })).toBe(true);
  });
});

describe('kept drafts', () => {
  it('keeps the newest drafts and reports one that does not fit, without deleting others', () => {
    const storage = memory(5000);
    const saved = createSaved(storage);
    for (let index = 0; index < maxDrafts + 5; index++) expect(saved.saveDraft(`chat${index}`, { text: 'x', at: index })).toBe(true);
    expect(storage.data.size).toBe(maxDrafts);
    expect(saved.draft('chat0')).toBeUndefined();
    expect(saved.saveDraft('big', { text: 'x'.repeat(6000), at: 99 })).toBe(false);
    expect(storage.data.size).toBe(maxDrafts);
    storage.data.set('kitbox.chat.v1.draft.bad', '{');
    expect(saved.draft('bad')).toBeUndefined();
    expect(createSaved(undefined).draft('x')).toBeUndefined();
  });
});

describe('status line', () => {
  const p = () => { const it = page(); it.opened(); return it.chat.view; };
  const turn = (stage: string, extra: object = {}) => ({ ...p(), turn: { stage, startedAt: 0, ...extra } }) as Parameters<typeof statusLine>[0];
  const step = (id: string, status: 'running' | 'done', label: string): ChatEntry => ({ kind: 'step', id, category: 'file', label, status, startedAt: 1 });
  it('names every stage', () => {
    expect(statusLine({ ...p(), pending: { requestId: 'x', text: 'x', state: 'sending' } }, true, 0).text).toBe('Sending…');
    expect(statusLine(turn('waiting'), true, 0).text).toBe('Kit has it · waiting to start');
    expect(statusLine({ ...turn('working'), entries: [step('1', 'running', 'Read a'), step('2', 'done', 'Read b'), step('3', 'running', 'Run c')] }, true, 0).detail).toBe('2 steps running · Run c');
    expect(statusLine(turn('attention', { attention: 'approval' }), true, 0).text).toMatch(/approval/);
    expect(statusLine(turn('working'), false, 0).text).toBe('Reconnecting · Kit may still be working');
    expect(statusLine({ ...turn('working'), linked: false }, true, 0).text).toBe('Reconnecting · Kit may still be working');
    expect(statusLine({ ...turn('working'), stopping: true }, true, 0).text).toBe('Stopping…');
    expect(statusLine(turn('stopped', { endedAt: 4000 }), true, 1e9).text).toBe('Stopped after 4s');
    expect(statusLine(turn('failed', { endedAt: 4000 }), true, 1e9).stage).toBe('failed');
    expect(statusLine(turn('lost', { endedAt: 4000 }), true, 1e9).actions).toEqual(['reopen']);
  });
  it('drops the success cue 20 seconds after the real end, whatever this device’s clock says', () => {
    const view = { ...turn('done', { startedAt: 1000, endedAt: 9000 }), skew: 5000 };
    expect(statusLine(view, true, 4000 + 19_000).text).toBe('Finished in 8s');
    expect(statusLine(view, true, 4000 + 20_000).stage).toBe('idle');
  });
});

describe('long messages', () => {
  it('sends 100,000 characters whole, and divides more without losing any', () => {
    expect(nextPart('x'.repeat(chatTextLimit))).toEqual({ text: 'x'.repeat(chatTextLimit), rest: '' });
    const draft = Array.from({ length: 24_000 }, (_, index) => `word${index}`).join(' ');
    const total = partsLeft(draft);
    expect(total).toBe(3);
    let rest = draft;
    let part: number | undefined;
    let joined = '';
    for (let index = 1; index <= total; index++) {
      const next = nextPart(rest, part);
      expect(next.text.startsWith(`[Part ${index} of ${total} of one long message.`)).toBe(true);
      expect(next.text.length).toBeLessThanOrEqual(chatTextLimit);
      joined += next.text.slice(next.text.indexOf(']\n\n') + 3);
      ({ rest, part } = next);
    }
    expect(joined).toBe(draft);
    expect(part).toBeUndefined();
    expect(nextPart('😀'.repeat(60_000)).text.isWellFormed()).toBe(true);
  });
});

it('groups steps where they happened, and filters titles by every word', () => {
  const step = (id: string): ChatEntry => ({ kind: 'step', id, category: 'run', label: id, status: 'done', startedAt: 1 });
  expect(blocksOf([step('a'), step('b'), { kind: 'kit', id: 'k', text: 'x' }, step('c')]).map(block => block.id)).toEqual(['g-a', 'k', 'g-c']);
  const row = (title: string, source: ChatRow['source']): ChatRow => ({ ref: title, title, source, lastActiveAt: 1, running: false, readOnly: false });
  const rows = [row('Plan the garden', 'web'), row('Garden notes', 'discord')];
  expect(matching(rows, 'garden PLAN', 'all').map(item => item.title)).toEqual(['Plan the garden']);
  expect(matching(rows, '', 'discord')).toHaveLength(1);
});
