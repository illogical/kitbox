// What the Chat page shows while dictating, and the one recorder that lives behind it.
import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { elapsed } from '../../status/model';
import type { ChatClient } from '../client';
import { microphoneAvailable, startMicrophone } from './capture';
import { Dictation } from './dictation';
import type { DictationState } from './dictation';
import { browserRecordings } from './store';

export interface DictationHandle { recorder: Dictation; state: DictationState }

const recorders = new WeakMap<ChatClient, Promise<Dictation | undefined>>();
// One per chat client, kept across visits to the page so text still arrives after a switch away.
function recorderFor(chat: ChatClient) {
  let made = recorders.get(chat);
  if (!made) {
    made = (async () => {
      if (!microphoneAvailable() || !(await fetch('/api/dictation', { cache: 'no-store' })).ok) return undefined;
      const recorder = new Dictation(await browserRecordings(), {
        key: chatId => chat.draftKey(chatId),
        add: (chatId, chatKey, text) => chat.addText(chatId, chatKey, text),
      }, startMicrophone);
      window.addEventListener('online', () => recorder.retry());
      return recorder;
    })().catch(() => { recorders.delete(chat); return undefined; });
    recorders.set(chat, made);
  }
  return made;
}

const nothing = { subscribe: () => () => undefined, getState: () => undefined, getInitialState: () => undefined };

export function useDictation(chat: ChatClient): DictationHandle | undefined {
  const [recorder, setRecorder] = useState<Dictation>();
  useEffect(() => {
    let gone = false;
    let found: Dictation | undefined;
    void recorderFor(chat).then(made => {
      if (gone || !made) return;
      found = made;
      setRecorder(made);
      void made.recover().catch(() => undefined);
    });
    // The microphone is never left open on a page that does not show it.
    return () => { gone = true; void found?.stop('Recording stopped when you left Chat'); };
  }, [chat]);
  const state = useStore((recorder?.store ?? nothing) as Dictation['store'], value => value);
  return recorder && state ? { recorder, state } : undefined;
}

// Asks twice: a long recording should not go with one stray tap.
function Discard({ onDiscard }: { onDiscard: () => void }) {
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), 4000);
    return () => clearTimeout(timer);
  }, [asked]);
  return <button type="button" onClick={() => asked ? onDiscard() : setAsked(true)}>{asked ? 'Discard it?' : 'Discard'}</button>;
}

export function DictationStatus({ dictation: { recorder, state }, now }: { dictation: DictationHandle; now: number }) {
  if (state.capture !== 'off') {
    const starting = state.capture === 'starting';
    return <div className="chat-status" data-stage="recording">
      <i className="dot" aria-hidden="true" />
      <span className="status-text" role="status">{starting ? 'Starting the microphone…' : state.capture === 'stopping' ? 'Saving…' : 'Recording'}</span>
      {!starting && <span className="level" aria-hidden="true"><i style={{ width: `${Math.round(state.level * 100)}%` }} /></span>}
      <span className="status-end">
        {state.startedAt !== undefined && <span className="num">{elapsed(state.startedAt, now)}</span>}
        {!starting && <Discard onDiscard={() => void recorder.discard()} />}
      </span>
    </div>;
  }
  const queue = state.queue!;
  const text = queue.state === 'waiting' ? 'Waiting for connection · recording is safe' : queue.state === 'failed' ? `${queue.reason} · recording is safe` : 'Transcribing';
  return <div className="chat-status" data-stage={queue.state === 'sending' ? 'transcribing' : queue.state === 'waiting' ? 'offline' : 'failed'}>
    {queue.state === 'sending' ? <span className="spin" aria-hidden="true" /> : <i className="dot" aria-hidden="true" />}
    <span className="status-text" role="status">{text}</span>
    {queue.state === 'sending' && queue.total > 1 && <>
      <progress className="status-progress" max={queue.total} value={queue.done} aria-label="Passages transcribed" />
      <span className="status-detail num">{queue.done} of {queue.total}{queue.secondsLeft ? ` · about ${queue.secondsLeft}s left` : ''}</span>
    </>}
    <span className="status-end">
      {queue.state !== 'sending' && <button type="button" onClick={() => recorder.retry()}>Retry</button>}
      {queue.state !== 'sending' && <Discard onDiscard={() => void recorder.discard()} />}
    </span>
  </div>;
}

export function DictationNote({ dictation: { recorder, state }, chat, chatId, draft }: { dictation: DictationHandle; chat: ChatClient; chatId: string; draft: string }) {
  const added = state.added?.chatId === chatId && draft ? state.added : undefined;
  return <>
    {state.lowSpace && <p className="part-note" role="alert">This device is low on storage. A long recording may stop early.</p>}
    {state.problem && <p className="dictation-note" role="alert"><strong>{state.problem}</strong><button type="button" onClick={() => recorder.dismiss()}>OK</button></p>}
    {added && <p className="dictation-note" role="status">
      {added.note && <strong>{added.note}. Everything up to then is here.</strong>}
      {added.changed.length > 0 && <>
        <span>Names corrected: {added.changed.join(', ')}</span>
        <button type="button" onClick={() => { chat.replaceText(chatId, added.inserted, added.original); recorder.undone(); }}>Undo</button>
      </>}
      <span>Saved on KitBox until you delete it</span>
      <button type="button" onClick={() => void recorder.deleteNow()}>Delete now</button>
      <button type="button" onClick={() => recorder.dismiss()}>Hide</button>
    </p>}
  </>;
}
