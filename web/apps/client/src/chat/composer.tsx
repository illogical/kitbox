// The message box. It grows with its text, can fill the chat area to review a long ramble, and never sends
// while a keyboard or dictation tool is still composing.
import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { ArrowUp, Maximize2, Mic, Minimize2, Square } from 'lucide-react';
import { chatTextLimit } from '@kitbox/shared';
import { isWorking } from './client';
import type { ChatClient, ChatView } from './client';
import { partsLeft } from './model';
import { ContextMeter } from './meter';
import { DictationNote } from './dictation/view';
import type { DictationHandle } from './dictation/view';

export function Composer({ chat, view, connected, expanded, onExpand, coarse, dictation }: {
  chat: ChatClient; view: ChatView; connected: boolean; expanded: boolean; onExpand: (expanded: boolean) => void; coarse: boolean; dictation: DictationHandle | undefined;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const working = isWorking(view);
  const { draft, part } = view;
  const over = !!part || draft.length > chatTextLimit;
  const total = over ? (part ?? 1) - 1 + partsLeft(draft) : 1;
  const blocked = view.readOnly || view.status !== 'ready';
  const said = dictation?.state;
  const recording = !!said && said.capture !== 'off';
  // Text still on its way to this box: sending now would leave it behind.
  const coming = (recording && said.recordingChat === view.chatId) || (said?.queue?.chatId === view.chatId && said.queue.state === 'sending');
  useEffect(() => {
    chat.caret = () => box.current?.selectionEnd;
    return () => { chat.caret = undefined; };
  }, [chat]);
  const canSend = !coming && !!draft.trim() && !view.pending && !working && !blocked && connected;
  // A chat opened with a mouse or keyboard is ready to type in; a touch keyboard should wait to be asked for.
  useEffect(() => { if (!coarse && !document.activeElement?.closest('[data-picker]')) box.current?.focus({ preventScroll: true }); }, [view.chatId, coarse]);
  function send() {
    if (!canSend || !chat.submit()) return;
    // Later parts are reviewed before they go, so the big box stays open for them.
    if (!chat.view.draft) onExpand(false);
    box.current?.focus({ preventScroll: true });
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === 'Escape' && expanded) { event.preventDefault(); event.stopPropagation(); return onExpand(false); }
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
    const command = event.metaKey || event.ctrlKey;
    if (!command && (event.shiftKey || event.altKey || coarse)) return;
    event.preventDefault();
    send();
  }
  const sendLabel = over ? `Send part ${part ?? 1} of ${total}` : 'Send';
  return <form className="composer" data-expanded={expanded || undefined} onSubmit={event => { event.preventDefault(); send(); }}>
    {dictation && <DictationNote dictation={dictation} chat={chat} chatId={view.chatId} draft={draft} />}
    {over && <p className="part-note" role="status">{part
      ? `Part ${part} of ${total} is ready. Send it once Kit has answered the last one.`
      : `${draft.length.toLocaleString()} characters is over the ${chatTextLimit.toLocaleString()} limit for one message. It will go in ${total} numbered parts; the rest stays here until you send it.`}</p>}
    {!view.draftKept && <p className="part-note" role="alert">This browser has no room to save this draft. Keep this page open until it is sent.</p>}
    <div className="box">
      {/* An invisible copy of the text sets the height, so typing never measures or moves the conversation. */}
      <div className="grow" data-text={expanded ? '' : `${draft.slice(0, 4000)} `}>
        <textarea ref={box} value={draft} rows={1} aria-label="Message Kit" disabled={view.readOnly}
          placeholder={view.readOnly ? 'Read-only here' : 'Message Kit'} enterKeyHint={coarse ? 'enter' : 'send'}
          onChange={event => chat.write(event.target.value)} onBlur={() => chat.keepDraft()} onKeyDown={onKey} />
      </div>
      <div className="box-actions">
        <button type="button" className="box-button" aria-label={expanded ? 'Shrink message box' : 'Expand message box'} aria-pressed={expanded}
          disabled={view.readOnly} onClick={() => { onExpand(!expanded); box.current?.focus({ preventScroll: true }); }}>
          {expanded ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}</button>
        {draft.length > chatTextLimit * .5 && <span className="num count">{draft.length.toLocaleString()}</span>}
        {view.context && <ContextMeter context={view.context} />}
        <span className="spacer" />
        {/* Its place is kept, so Send never moves under a finger. */}
        <button type="button" className="box-button stop" aria-label="Stop Kit" data-shown={working || undefined} disabled={!working || !connected || view.stopping}
          aria-hidden={!working} onClick={() => chat.stop()}><Square size={15} fill="currentColor" aria-hidden="true" /></button>
        {dictation && <button type="button" className="box-button mic" data-recording={recording || undefined}
          aria-label={recording ? 'Stop recording' : 'Record'} title={recording ? 'Stop recording' : 'Record dictation'}
          disabled={!recording && view.readOnly}
          onClick={() => void (recording ? dictation.recorder.stop() : dictation.recorder.start(view.chatId))}>
          {recording ? <Square size={15} fill="currentColor" aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}</button>}
        <button type="submit" className="box-button send" aria-label={sendLabel} title={coarse ? sendLabel : `${sendLabel} (Enter)`} disabled={!canSend}>
          <ArrowUp size={20} strokeWidth={2.4} aria-hidden="true" /></button>
      </div>
    </div>
  </form>;
}
