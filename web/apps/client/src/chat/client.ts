// The Chat page's state. It lives above the pages, so a reply keeps arriving while the owner looks at Talk
// or Status, and typed text is only let go once Hermes has confirmed it.
import { createStore } from 'zustand/vanilla';
import { chatServerMessageSchema, chatTextLimit } from '@kitbox/shared';
import type { ApprovalChoice, ChatClientMessage, ChatContext, ChatEntry, ChatErrorCode, ChatPrompt, ChatServerMessage, ChatSource, ChatTurn } from '@kitbox/shared';
import { insertText } from './dictation/corrections';
import { nextPart } from './model';
import { createSaved, newChatKey } from './saved';
import type { ChatStorage } from './saved';

export interface Pending { requestId: string; text: string; state: 'sending' | 'failed'; code?: ChatErrorCode }
export interface ChatView {
  chatId: string;
  ref?: string;
  title: string;
  source: ChatSource;
  readOnly: boolean;
  trimmed: boolean;
  entries: ChatEntry[];
  turn?: ChatTurn;
  context?: ChatContext;
  prompts: ChatPrompt[]; // what Kit is waiting on, never kept in the browser
  answering?: string; // the key of the answer on its way
  answerProblem?: 'failed' | 'gone';
  skew: number; // the server's clock minus this one
  status: 'loading' | 'ready' | 'missing' | 'unavailable';
  linked: boolean; // the server's connection to Hermes, while Kit works
  streaming?: string;
  pending?: Pending;
  draft: string;
  part?: number; // the next part's number, when a long message is being sent in parts
  draftKept: boolean;
  stopping?: boolean;
  stopFailed?: boolean;
}
export interface ChatState { views: Record<string, ChatView>; current: string; connected: boolean }

export const isWorking = (view: Pick<ChatView, 'turn'>) => !!view.turn && ['waiting', 'working', 'attention'].includes(view.turn.stage);
// getRandomValues, not randomUUID: it also works on a plain-HTTP address.
export function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6]! & 15 | 64;
  bytes[8] = bytes[8]! & 63 | 128;
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

const maxViews = 12;
const draftDelay = 300;
const resendWithin = 10 * 60_000;

export class ChatClient {
  readonly store = createStore<ChatState>(() => ({ views: {}, current: '', connected: false }));
  private readonly saved;
  private entered = false;
  private attached = false;
  private deltas: Extract<ChatServerMessage, { type: 'chat-delta' }>[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private draftTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly send: (message: ChatClientMessage) => boolean, storage?: ChatStorage) {
    this.saved = createSaved(storage);
    const first = this.blank();
    this.store.setState({ views: { [first.chatId]: first }, current: first.chatId });
  }

  get view(): ChatView { const { views, current } = this.store.getState(); return views[current]!; }

  // ─── Pages and connection ────────────────────────────────────────────────────────────────────────
  // The Chat page is showing. The first time, it returns to the chat this browser had open.
  enter() {
    if (!this.entered) {
      this.entered = true;
      const last = this.saved.last();
      if (last && !this.view.ref && !this.view.draft && !this.view.pending) return this.open(last);
    }
    if (!this.attached) this.attach();
  }
  connection(connected: boolean) {
    if (!connected) {
      this.flush(); this.attached = false; this.sentHere.clear();
      for (const view of Object.values(this.store.getState().views)) if (view.answering) this.patch(view.chatId, { answering: undefined, answerProblem: 'failed' });
    }
    if (connected === this.store.getState().connected) return;
    this.store.setState({ connected });
    if (connected && this.entered) this.attach();
  }
  private attach() {
    if (!this.store.getState().connected) return;
    this.attached = true;
    const view = this.view;
    if (view.ref) this.send({ type: 'chat-open', chatId: view.chatId, ref: view.ref });
    else this.resend(view);
    // A message left behind in another chat still has to arrive.
    for (const other of Object.values(this.store.getState().views)) if (other.chatId !== view.chatId && other.pending?.state === 'sending') this.fail(other.chatId, 'unsent');
  }

  // ─── Choosing a chat ─────────────────────────────────────────────────────────────────────────────
  open(ref: string) {
    const known = Object.values(this.store.getState().views).find(view => view.ref === ref);
    if (known) return this.show(known.chatId);
    const view = { ...this.blank(ref), status: 'loading' as const };
    this.store.setState(state => ({ views: { ...state.views, [view.chatId]: view } }));
    this.show(view.chatId);
  }
  // A new chat keeps whatever was typed for one before.
  fresh() {
    const unused = Object.values(this.store.getState().views).find(view => !view.ref);
    if (unused) return this.show(unused.chatId);
    const view = this.blank();
    this.store.setState(state => ({ views: { ...state.views, [view.chatId]: view } }));
    this.show(view.chatId);
  }
  show(chatId: string) {
    this.entered = true;
    this.flush();
    this.keepDraft();
    const { views, connected, current } = this.store.getState();
    const view = views[chatId];
    if (!view) return;
    const kept = Object.values(views).filter(item => item.chatId === chatId || item.chatId === current || item.pending || !item.ref || isWorking(item));
    const spare = Object.values(views).filter(item => !kept.includes(item)).slice(-Math.max(0, maxViews - kept.length));
    const next = Object.fromEntries([...spare, ...kept].map(item => [item.chatId, item]));
    next[chatId] = view.ref && view.status !== 'ready' ? { ...view, status: 'loading' } : view;
    this.store.setState({ views: next, current: chatId });
    this.saved.saveLast(view.ref);
    if (!connected) return;
    this.attached = true;
    if (view.ref) this.send({ type: 'chat-open', chatId, ref: view.ref });
    else {
      if (chatId !== current && views[current]?.ref) this.send({ type: 'chat-close', chatId: current });
      this.resend(view);
    }
  }
  reopen() { this.show(this.store.getState().current); }

  // ─── Writing and sending ─────────────────────────────────────────────────────────────────────────
  write(text: string) {
    const { chatId, part } = this.view;
    this.patch(chatId, { draft: text, ...(part && !text ? { part: undefined } : {}) });
    clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => this.keepDraft(), draftDelay);
  }
  keepDraft() {
    clearTimeout(this.draftTimer);
    const { chatId, draft, part, draftKept } = this.view;
    const kept = this.saved.saveDraft(this.key(this.view), { text: draft, at: Date.now(), ...(part ? { part } : {}) });
    if (kept !== draftKept) this.patch(chatId, { draftKept: kept });
  }
  // ─── Dictation ───────────────────────────────────────────────────────────────────────────────────
  // Where the cursor is in the message box, while the box is showing.
  caret: (() => number | undefined) | undefined;
  draftKey(chatId: string) { const view = this.store.getState().views[chatId]; return view ? this.key(view) : newChatKey; }
  // Dictated text goes to the chat it was recorded in, even after a reload. Returns what was inserted.
  addText(chatId: string, chatKey: string, text: string): string {
    const view = this.find(chatId, chatKey);
    if (!view) {
      const kept = this.saved.draft(chatKey);
      const added = insertText(kept?.text ?? '', text);
      this.saved.saveDraft(chatKey, { text: added.draft, at: Date.now(), ...(kept?.part ? { part: kept.part } : {}) });
      return added.inserted;
    }
    const added = insertText(view.draft, text, view.chatId === this.store.getState().current ? this.caret?.() : undefined);
    this.setDraft(view.chatId, added.draft);
    return added.inserted;
  }
  replaceText(chatId: string, from: string, to: string) {
    const view = this.store.getState().views[chatId];
    const at = view ? view.draft.lastIndexOf(from) : -1;
    if (at < 0) return false;
    this.setDraft(chatId, view!.draft.slice(0, at) + to + view!.draft.slice(at + from.length));
    return true;
  }
  private find(chatId: string, chatKey: string) {
    const { views } = this.store.getState();
    return views[chatId] ?? Object.values(views).find(view => this.key(view) === chatKey);
  }
  private setDraft(chatId: string, draft: string) {
    this.patch(chatId, { draft });
    const view = this.store.getState().views[chatId]!;
    const kept = this.saved.saveDraft(this.key(view), { text: draft, at: Date.now(), ...(view.part ? { part: view.part } : {}) });
    this.patch(chatId, { draftKept: kept });
  }

  get canSend() {
    const view = this.view;
    return !!view.draft.trim() && !view.pending && !isWorking(view) && !view.readOnly && view.status === 'ready' && this.store.getState().connected;
  }
  submit() {
    if (!this.canSend) return false;
    const view = this.view;
    const { text, rest, part } = nextPart(view.draft, view.part);
    const pending: Pending = { requestId: uuid(), text, state: 'sending' };
    // The unconfirmed copy is written before the draft is cleared.
    this.saved.saveOutbox(this.key(view), { chatId: view.chatId, requestId: pending.requestId, text, at: Date.now() });
    this.patch(view.chatId, { pending, draft: rest, part, turn: undefined, stopFailed: undefined, prompts: [], answering: undefined, answerProblem: undefined });
    this.keepDraft();
    this.resend(this.view);
    return true;
  }
  // The same request again. Hermes recognizes its ID, so this can never send twice.
  retry() {
    const { chatId, pending } = this.view;
    if (!pending) return;
    this.patch(chatId, { pending: { requestId: pending.requestId, text: pending.text, state: 'sending' } });
    this.resend(this.view);
  }
  // Put an unsent message back in the box, ahead of anything typed since.
  edit() {
    const view = this.view;
    if (view.pending?.state !== 'failed') return;
    this.saved.clearOutbox(this.key(view));
    this.patch(view.chatId, { pending: undefined, part: undefined, draft: [view.pending.text, view.draft].filter(Boolean).join('\n\n') });
    this.keepDraft();
  }
  stop() {
    const view = this.view;
    if (!isWorking(view) || view.stopping) return;
    const sent = this.send({ type: 'chat-stop', chatId: view.chatId });
    this.patch(view.chatId, { stopping: sent, stopFailed: !sent });
  }

  // ─── Answering Kit ───────────────────────────────────────────────────────────────────────────────
  // The card stays until Hermes confirms.
  answer(key: string, answer: { choice: ApprovalChoice } | { answers: string[] }) {
    const view = this.view;
    if (view.answering || view.readOnly || !view.prompts.some(prompt => prompt.key === key)) return;
    const sent = this.send({ type: 'chat-answer', chatId: view.chatId, key, ...answer });
    this.patch(view.chatId, { answering: sent ? key : undefined, answerProblem: sent ? undefined : 'failed' });
  }

  // ─── From the server ─────────────────────────────────────────────────────────────────────────────
  // Returns whether this was a chat message, valid or not.
  receive(value: unknown): boolean {
    if (!value || typeof value !== 'object' || !('type' in value) || typeof value.type !== 'string' || !value.type.startsWith('chat-')) return false;
    const parsed = chatServerMessageSchema.safeParse(value);
    if (!parsed.success) return true;
    const message = parsed.data;
    if (message.type === 'chat-delta') {
      this.deltas.push(message);
      // Long replies are re-read as Markdown each time, so they update a little less often.
      const length = this.store.getState().views[message.chatId]?.entries.at(-1);
      this.flushTimer ??= setTimeout(() => this.flush(), Math.max(80, length?.kind === 'kit' ? length.text.length / 200 : 0));
      return true;
    }
    this.flush();
    const view = this.store.getState().views[message.chatId];
    if (!view) return true;
    const patch = (change: Partial<ChatView>) => this.patch(view.chatId, change);
    switch (message.type) {
      case 'chat-opened': {
        const { ref, title, source, readOnly, trimmed, entries, turn, now, context, prompts = [] } = message;
        this.adopt(view, ref);
        patch({ ...(context ? { context } : {}), title, source, readOnly, trimmed, entries, turn, skew: now - Date.now(), status: 'ready', linked: true, streaming: undefined,
          prompts, answering: undefined,
          ...(turn && isWorking({ turn }) ? {} : { stopping: undefined }) });
        const { pending } = this.store.getState().views[view.chatId]!;
        if (pending && entries.some(entry => entry.id === `u-${pending.requestId}`)) this.confirm(view.chatId, pending.requestId);
        else if (pending && !this.sentHere.has(pending.requestId)) this.resend(this.store.getState().views[view.chatId]!);
        break;
      }
      case 'chat-accepted':
        this.adopt(view, message.ref);
        this.confirm(view.chatId, message.requestId);
        patch({ status: 'ready' });
        break;
      case 'chat-entry': {
        const at = view.entries.findLastIndex(entry => entry.id === message.entry.id);
        const entries = at < 0 ? [...view.entries, message.entry] : view.entries.with(at, message.entry);
        patch({ entries, streaming: undefined });
        break;
      }
      case 'chat-turn':
        patch({ turn: message.turn, skew: message.now - Date.now(), streaming: undefined, ...(isWorking(message) ? {} : { stopping: undefined, stopFailed: undefined, linked: true }) });
        break;
      case 'chat-prompts': {
        const still = message.prompts.some(prompt => prompt.key === view.answering);
        patch({ prompts: message.prompts, skew: message.now - Date.now(), ...(still ? {} : { answering: undefined }),
          // A new request starts clean; "gone" stays readable once the card has left.
          ...(message.prompts.some(prompt => !view.prompts.some(old => old.key === prompt.key)) ? { answerProblem: undefined } : {}) });
        break;
      }
      case 'chat-title': patch({ title: message.title }); break;
      case 'chat-context': patch({ context: message.context }); break;
      case 'chat-link': patch({ linked: message.ok }); break;
      case 'chat-error':
        if (message.key) patch({ answering: undefined, answerProblem: message.code === 'prompt_gone' ? 'gone' : 'failed' });
        else if (message.code === 'stop_failed') patch({ stopping: undefined, stopFailed: true });
        else if (message.requestId) { if (view.pending?.requestId === message.requestId) this.fail(view.chatId, message.code); }
        else patch({ status: message.code === 'missing' ? 'missing' : 'unavailable' });
        break;
    }
    return true;
  }

  // Requests sent on this connection, so opening a chat again does not repeat them needlessly.
  private readonly sentHere = new Set<string>();
  private resend(view: ChatView) {
    if (view.pending?.state !== 'sending' || !this.store.getState().connected) return;
    const { requestId, text } = view.pending;
    this.sentHere.add(requestId);
    this.send({ type: 'chat-send', chatId: view.chatId, ...(view.ref ? { ref: view.ref } : {}), requestId, text });
  }
  private fail(chatId: string, code: ChatErrorCode) {
    const pending = this.store.getState().views[chatId]?.pending;
    if (pending) this.patch(chatId, { pending: { ...pending, state: 'failed', code } });
  }
  private confirm(chatId: string, requestId: string) {
    const view = this.store.getState().views[chatId]!;
    if (view.pending?.requestId !== requestId) return;
    this.saved.clearOutbox(this.key(view));
    // Shown at once, so the message stays put between its confirmation and its entry.
    const id = `u-${requestId}`;
    const entries = view.entries.some(entry => entry.id === id) ? view.entries : [...view.entries, { kind: 'you' as const, id, text: view.pending.text }];
    this.patch(chatId, { pending: undefined, entries });
  }
  // A new chat gets its reference: what was kept under "new" now belongs to it.
  private adopt(view: ChatView, ref: string) {
    if (view.ref === ref) return;
    const from = this.key(view);
    const current = this.store.getState().views[view.chatId]!;
    const outbox = this.saved.outbox(from);
    this.saved.saveDraft(from, { text: '', at: 0 });
    this.saved.clearOutbox(from);
    if (current.draft) this.saved.saveDraft(ref, { text: current.draft, at: Date.now(), ...(current.part ? { part: current.part } : {}) });
    if (outbox && current.pending) this.saved.saveOutbox(ref, outbox);
    this.patch(view.chatId, { ref });
    if (this.store.getState().current === view.chatId) this.saved.saveLast(ref);
  }
  private flush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    const waiting = this.deltas;
    this.deltas = [];
    for (const chatId of new Set(waiting.map(delta => delta.chatId))) {
      const view = this.store.getState().views[chatId];
      if (!view) continue;
      let entries = view.entries;
      let gap = false;
      for (const { id, offset, text } of waiting.filter(delta => delta.chatId === chatId)) {
        const at = entries.findLastIndex(entry => entry.id === id);
        const entry = entries[at];
        const have = entry?.kind === 'kit' ? entry.text : '';
        if (offset > have.length) { gap = true; continue; }
        const next = { kind: 'kit' as const, id, text: (have.slice(0, offset) + text).slice(0, chatTextLimit) };
        entries = at < 0 ? [...entries, next] : entries.with(at, { ...entry, ...next });
      }
      this.patch(chatId, { entries, streaming: waiting.findLast(delta => delta.chatId === chatId)!.id });
      if (gap && view.ref && chatId === this.store.getState().current) this.send({ type: 'chat-open', chatId, ref: view.ref });
    }
  }

  private key(view: ChatView) { return view.ref ?? newChatKey; }
  private patch(chatId: string, change: { [K in keyof ChatView]?: ChatView[K] | undefined }) {
    this.store.setState(state => {
      const view = state.views[chatId];
      return view ? { views: { ...state.views, [chatId]: { ...view, ...change } as ChatView } } : state;
    });
  }
  private blank(ref?: string): ChatView {
    const key = ref ?? newChatKey;
    const draft = this.saved.draft(key);
    const outbox = this.saved.outbox(key);
    return { chatId: outbox?.chatId ?? uuid(), ...(ref ? { ref } : {}), title: ref ? 'Opening chat…' : 'New chat', source: 'kitbox', readOnly: false, trimmed: false, entries: [], prompts: [],
      skew: 0, status: 'ready', linked: true, draft: draft?.text ?? '', draftKept: true, ...(draft?.part ? { part: draft.part } : {}),
      // An unconfirmed message from before a reload goes again, unless it is old enough to ask first.
      ...(outbox ? { pending: { requestId: outbox.requestId, text: outbox.text, ...(Date.now() - outbox.at < resendWithin ? { state: 'sending' as const } : { state: 'failed' as const, code: 'unsent' as const }) } } : {}) };
  }
}
