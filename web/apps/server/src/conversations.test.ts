import { describe, expect, it, vi } from 'vitest';
import { conversationPageSchema, conversationViewSchema } from '@kitbox/shared';
import { ConversationBusyError, ConversationCursorError, ConversationExpiredError, createConversationHandles, handleLifetimeMs,
  listConversations, listedRow, maxHandles, readConversation, resumedHistory } from './conversations.js';
import type { HermesGateway, HermesVoice } from './hermes.js';

const profile = '/fixture/kit';
const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'root-chat', session_id: 'tip-chat', resolved_id: 'tip-chat', title: 'SYNTHETIC-TITLE garden plans', source: 'gui',
  started_at: 1_700_000_000, message_count: 4, model: 'fixture-model', running: false,
  preview: 'SYNTHETIC-PREVIEW first prompt', cwd: '/home/fixture/private', workspace: 'private', git_branch: 'main',
  last_active_at: 1_700_000_100.5, pinned: false, last_reply: 'SYNTHETIC-LAST-REPLY', ...overrides,
});

function hermesWith(pages: Record<string, unknown>[]) {
  const request = vi.fn<HermesGateway['request']>(async () => pages.shift() ?? { sessions: [], next_cursor: null });
  const close = vi.fn();
  const hermes: HermesVoice = {
    profileHome: profile, connect: vi.fn(async () => ({ request, close })), negotiate: vi.fn(),
  };
  return { hermes, request, close };
}

describe('listed rows', () => {
  it('keeps local chats with messages and drops messaging lanes, cron, empty, hidden and archived rows', () => {
    for (const source of ['local', 'gui', 'desktop', 'cli', 'tui']) expect(listedRow(row({ source }))).toBeDefined();
    for (const dropped of [{ source: 'discord' }, { source: 'telegram' }, { source: 'cron' }, { source: undefined },
      { message_count: 0 }, { message_count: undefined }, { hidden: true }, { archived: true },
      { session_id: undefined, id: undefined }, { session_id: 'bad id with spaces', id: 7 },
      { last_active_at: null, started_at: null }]) {
      expect(listedRow(row(dropped)), JSON.stringify(dropped)).toBeUndefined();
    }
  });

  it('maps only the title, time, running and Talk label, never previews, replies or locations', () => {
    expect(listedRow(row())).toEqual({ sessionId: 'tip-chat', row: {
      title: 'SYNTHETIC-TITLE garden plans', lastActiveAt: 1_700_000_100_500, running: false, fromTalk: false } });
    expect(listedRow(row({ title: '  \n ', running: true, client: { name: 'kitbox-talk', kind: 'webapp' }, last_active_at: undefined }))?.row)
      .toEqual({ title: 'Untitled conversation', lastActiveAt: 1_700_000_000_000, running: true, fromTalk: true });
    expect(listedRow(row({ session_id: undefined }))?.sessionId).toBe('root-chat');
    expect(listedRow(row({ title: 'x'.repeat(300) }))?.row.title).toHaveLength(160);
    expect(JSON.stringify(listedRow(row())?.row)).not.toMatch(/PREVIEW|LAST-REPLY|private|fixture-model|chat/);
  });
});

describe('handles', () => {
  it('are random, single use, profile bound, expire after ten minutes and stay bounded', () => {
    let clock = 0;
    const handles = createConversationHandles(() => clock);
    const first = handles.chat('chat-a', profile);
    const second = handles.chat('chat-a', profile);
    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(first).not.toBe(second);
    expect(handles.takeChat(first, '/fixture/other')).toBeUndefined();
    expect(handles.takeChat(first, profile)).toBe('chat-a');
    expect(handles.takeChat(first, profile)).toBeUndefined();
    const cursor = handles.cursor('hermes-cursor', profile);
    expect(handles.takeChat(cursor, profile)).toBeUndefined();
    expect(handles.readCursor(cursor, profile)).toBe('hermes-cursor');
    expect(handles.readCursor(cursor, profile)).toBe('hermes-cursor');
    clock = handleLifetimeMs - 1;
    expect(handles.takeChat(second, profile)).toBe('chat-a');
    clock = handleLifetimeMs;
    expect(handles.readCursor(cursor, profile)).toBeUndefined();
    const oldest = handles.chat('oldest', profile);
    for (let index = 0; index < maxHandles; index++) handles.chat(`chat-${index}`, profile);
    expect(handles.size).toBe(maxHandles);
    expect(handles.takeChat(oldest, profile)).toBeUndefined();
  });
});

describe('listing', () => {
  it('uses a short non-voice connection, fills a page across filtered Hermes pages and keeps the Hermes cursor on the host', async () => {
    const pages = [
      { sessions: [row({ message_count: 0 }), row({ source: 'discord' }), row({ session_id: 'kept-1' })], next_cursor: 'HERMES-CURSOR-1' },
      { sessions: Array.from({ length: 19 }, (_, index) => row({ session_id: `kept-${index + 2}` })), next_cursor: 'HERMES-CURSOR-2' },
    ];
    const { hermes, request, close } = hermesWith(pages);
    const handles = createConversationHandles();
    const page = conversationPageSchema.parse(await listConversations(hermes, handles, undefined, AbortSignal.timeout(1000)));
    expect(hermes.connect).toHaveBeenCalledWith(expect.any(AbortSignal), expect.any(Function), expect.any(Function), { voice: false });
    expect(request.mock.calls).toEqual([
      ['session.list', { scope: 'stored', picker: true, limit: 20 }],
      ['session.list', { scope: 'stored', picker: true, limit: 19, cursor: 'HERMES-CURSOR-1' }],
    ]);
    expect(page.rows).toHaveLength(20);
    expect(close).toHaveBeenCalledOnce();
    expect(JSON.stringify(page)).not.toMatch(/HERMES-CURSOR|kept-|PREVIEW|LAST-REPLY/);
    expect(handles.takeChat(page.rows[0]!.handle, profile)).toBe('kept-1');
    expect(handles.readCursor(page.nextCursor!, profile)).toBe('HERMES-CURSOR-2');

    const next = hermesWith([{ sessions: [row({ session_id: 'kept-21' })], next_cursor: null }]);
    const last = await listConversations(next.hermes, handles, page.nextCursor, AbortSignal.timeout(1000));
    expect(next.request).toHaveBeenCalledWith('session.list', { scope: 'stored', picker: true, limit: 20, cursor: 'HERMES-CURSOR-2' });
    expect(last.nextCursor).toBeUndefined();
    expect(last.rows).toHaveLength(1);
  });

  it('refuses an unknown or expired cursor without connecting, and closes the connection on failure', async () => {
    const { hermes } = hermesWith([]);
    await expect(listConversations(hermes, createConversationHandles(), 'A'.repeat(22), AbortSignal.timeout(1000)))
      .rejects.toBeInstanceOf(ConversationCursorError);
    expect(hermes.connect).not.toHaveBeenCalled();
    const failing = hermesWith([]);
    failing.request.mockRejectedValueOnce(new Error('refused'));
    await expect(listConversations(failing.hermes, createConversationHandles(), undefined, AbortSignal.timeout(1000))).rejects.toThrow();
    expect(failing.close).toHaveBeenCalledOnce();
  });
});

describe('resumed history', () => {
  it('keeps user and assistant text only, within the voice and display bounds', () => {
    const messages = [
      { role: 'tool', content: 'SYNTHETIC-TOOL' },
      ...Array.from({ length: 40 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `${index} ${'w '.repeat(1500)}` })),
      { role: 'assistant', content: null, tool_calls: [{}] },
      { role: 'assistant', content: [{ type: 'text', text: 'final answer' }, { type: 'image_url', url: 'x' }] },
    ];
    const { voice, display } = resumedHistory(messages);
    expect(voice.length).toBeLessThanOrEqual(24);
    expect(voice.reduce((sum, item) => sum + item.content[0]!.text.length, 0)).toBeLessThanOrEqual(6000);
    expect(voice.every(item => item.content[0]!.text.length <= 1200)).toBe(true);
    expect(voice.at(-1)).toEqual({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'final answer' }] });
    expect(voice.map(item => item.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'assistant']);
    expect(voice[0]?.content[0]?.type).toBe('input_text');
    expect(display).toHaveLength(20);
    expect(display.every(item => item.text.length <= 4000)).toBe(true);
    expect(display.at(-1)).toEqual({ role: 'kit', text: 'final answer' });
    expect(JSON.stringify({ voice, display })).not.toContain('SYNTHETIC-TOOL');
    expect(resumedHistory('not a list')).toEqual({ voice: [], display: [] });
  });
});

describe('reading a chat without a call', () => {
  const snapshot = (overrides: Record<string, unknown> = {}) => ({
    session_id: 'tip-chat', subscription_id: 'sub-1', running: false, pending: [], prompts: [], info: { client: null },
    messages: [{ role: 'user', content: 'SYNTHETIC-ASK' }, { role: 'tool', content: 'SYNTHETIC-TOOL-ROW' },
      { role: 'assistant', content: [{ type: 'output_text', text: 'SYNTHETIC-ANSWER' }] }], ...overrides,
  });

  it('resumes, returns display text only with fresh handles, and always detaches without using up the handle', async () => {
    const handles = createConversationHandles();
    const handle = handles.chat('tip-chat', profile);
    const { hermes, request, close } = hermesWith([snapshot(), {}]);
    const view = await readConversation(hermes, handles, handle, AbortSignal.timeout(1000));
    expect(conversationViewSchema.parse(view).messages).toEqual([{ role: 'you', text: 'SYNTHETIC-ASK' }, { role: 'kit', text: 'SYNTHETIC-ANSWER' }]);
    expect(JSON.stringify(view)).not.toMatch(/tip-chat|sub-1|SYNTHETIC-TOOL-ROW/);
    expect(new Set([handle, view.handle, view.continueHandle]).size).toBe(3);
    expect(request.mock.calls).toEqual([['session.resume', { session_id: 'tip-chat' }],
      ['session.detach', { session_id: 'tip-chat', subscription_id: 'sub-1' }]]);
    expect(hermes.connect).toHaveBeenCalledWith(expect.anything(), expect.any(Function), expect.any(Function), { voice: false });
    expect(close).toHaveBeenCalledOnce();
    // Reading never uses up a handle; each returned one still works for its purpose.
    expect([handles.peekChat(handle, profile), handles.peekChat(view.handle, profile), handles.takeChat(view.continueHandle, profile)])
      .toEqual(['tip-chat', 'tip-chat', 'tip-chat']);
  });

  it('refuses busy chats after detaching, and unknown handles without connecting', async () => {
    for (const busy of [{ running: true }, { pending: [{}] }, { prompts: [{}] }, { running: undefined }]) {
      const handles = createConversationHandles();
      const { hermes, request, close } = hermesWith([snapshot(busy), {}]);
      await expect(readConversation(hermes, handles, handles.chat('tip-chat', profile), AbortSignal.timeout(1000)))
        .rejects.toBeInstanceOf(ConversationBusyError);
      expect(request.mock.calls.at(-1)?.[0]).toBe('session.detach');
      expect(close).toHaveBeenCalledOnce();
    }
    const { hermes } = hermesWith([]);
    await expect(readConversation(hermes, createConversationHandles(), 'A'.repeat(22), AbortSignal.timeout(1000)))
      .rejects.toBeInstanceOf(ConversationExpiredError);
    expect(hermes.connect).not.toHaveBeenCalled();
  });

  it('closes the connection when the resume itself fails', async () => {
    const handles = createConversationHandles();
    const { hermes, request, close } = hermesWith([]);
    request.mockRejectedValueOnce(new Error('refused'));
    await expect(readConversation(hermes, handles, handles.chat('tip-chat', profile), AbortSignal.timeout(1000))).rejects.toThrow('refused');
    expect(request).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });
});
