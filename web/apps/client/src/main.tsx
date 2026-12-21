import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'zustand';
import { Mic, Square, SlidersHorizontal, X } from 'lucide-react';
import { PresenceWave } from './presence-wave';
import { chatSchema, displayState, freshnessMs, isObserved, observedLabel, serverMessageSchema, unavailablePresence } from '@kitbox/shared';
import type { ClientMessage, ConversationRow, Presence } from '@kitbox/shared';
import { CallController } from './call';
import type { PermissionFixture } from './call';
import { profileView } from './profile-view';
import { voiceLabel, workStatus } from './work-view';
import { TranscriptLog } from './transcript';
import { ConversationLog } from './components/conversation-log';
import { ConversationPicker } from './components/conversation-picker';
import { Button } from './components/ui/button';
import './style.css';

// Build with VITE_KITBOX_CONVERSATION_LOG=0 to stop collecting and showing call text.
const conversationLog = import.meta.env.VITE_KITBOX_CONVERSATION_LOG !== '0';
// Build with VITE_KITBOX_WORK_NOTES=0 to stop asking for step labels. The request is still shown with its times.
const workNotes = import.meta.env.VITE_KITBOX_WORK_NOTES !== '0';

async function createChat(signal: AbortSignal) {
  const response = await fetch('/api/chats', { method: 'POST', cache: 'no-store', signal });
  if (!response.ok) throw new Error('Fixture service unavailable');
  return chatSchema.parse(await response.json()).id;
}

function useControl() {
  const cache = useQueryClient();
  const socket = useRef<WebSocket | null>(null);
  const [meter, setMeter] = useState(false);
  const [live, setLive] = useState(false);
  const [connected, setConnected] = useState(false);
  const [observedAt, setObservedAt] = useState<number>();
  const controller = useMemo(() => new CallController((message: ClientMessage) => {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    try {
      socket.current.send(JSON.stringify(message));
      return true;
    } catch { return false; }
  }, createChat, undefined, undefined, new TranscriptLog(conversationLog), workNotes), []);
  useEffect(() => {
    let disposed = false;
    let retry: ReturnType<typeof setTimeout>;
    let expiry: ReturnType<typeof setTimeout>;
    let heartbeat: ReturnType<typeof setTimeout>;
    let lastPresenceAt = 0;
    function clearPresence() {
      clearTimeout(expiry);
      cache.setQueryData<Presence>(['presence'], previous => ({
        ...unavailablePresence, source: previous?.source ?? 'pending',
      }));
    }
    function receivePresence(presence: Presence) {
      lastPresenceAt = Date.now();
      cache.setQueryData(['presence'], presence);
      if (isObserved(presence)) setObservedAt(lastPresenceAt);
      clearTimeout(expiry);
      expiry = setTimeout(clearPresence, freshnessMs);
    }
    function connect() {
      if (disposed) return;
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/events`);
      socket.current = ws;
      ws.onmessage = event => {
        if (disposed || socket.current !== ws) return;
        try {
          const parsed = serverMessageSchema.safeParse(JSON.parse(event.data));
          if (!parsed.success) return ws.close();
          if (parsed.data.type === 'live-mode' || parsed.data.type === 'heartbeat') {
            clearTimeout(heartbeat);
            heartbeat = setTimeout(() => {
              if (socket.current !== ws) return;
              controller.disconnect();
              setConnected(false);
              ws.close();
            }, 12000);
            if (parsed.data.type === 'live-mode') {
              setLive(true);
              setConnected(true);
            }
          } else if (parsed.data.type === 'meter') {
            setMeter(parsed.data.enabled);
            setConnected(true);
          } else if (parsed.data.type === 'presence') {
            receivePresence(parsed.data.presence);
            setConnected(true);
          }
          else controller.receive(parsed.data);
        } catch { ws.close(); }
      };
      ws.onclose = () => {
        if (disposed) return;
        socket.current = null;
        setConnected(false);
        setMeter(false);
        setLive(false);
        clearTimeout(heartbeat);
        clearPresence();
        controller.disconnect();
        retry = setTimeout(connect, 1000);
      };
      ws.onerror = () => ws.close();
    }
    function offline() { clearPresence(); socket.current?.close(); controller.disconnect(); }
    function onHide() {
      if (document.hidden) controller.end();
      else if (Date.now() - lastPresenceAt >= freshnessMs) clearPresence();
    }
    connect();
    window.addEventListener('offline', offline);
    window.addEventListener('pagehide', offline);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      disposed = true;
      clearTimeout(retry);
      clearTimeout(expiry);
      clearTimeout(heartbeat);
      controller.end();
      socket.current?.close();
      window.removeEventListener('offline', offline);
      window.removeEventListener('pagehide', offline);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [cache, controller]);
  return { controller, connected, meter, live, observedAt };
}

const phases = { idle: '', permission: 'Allow mic', connecting: 'Connecting', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', interrupted: 'Interrupted' };
// Hermes work is its own line, outside the status region, so its clock is never announced.
// Only the start and the finish are.
function WorkLine({ startedAt }: { startedAt?: number }) {
  const [now, setNow] = useState(() => Date.now());
  const [said, setSaid] = useState('');
  const was = useRef(false);
  useEffect(() => {
    if (startedAt === undefined) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  useEffect(() => {
    const running = startedAt !== undefined;
    if (running !== was.current) setSaid(running ? 'Kit started working. You can keep talking.' : 'Kit finished working.');
    was.current = running;
  }, [startedAt]);
  const line = workStatus(startedAt, now);
  return <>
    {line && <p className="work-line" data-testid="work-status"><span>{line.work}</span><span>{line.voice}</span></p>}
    <p className="sr-only" role="status">{said}</p>
  </>;
}

function Profile({ status, callLabel, setup, micNote, replyGenerated, observedAt, workStartedAt }: {
  status: Presence; callLabel: string; setup: boolean; micNote: string; replyGenerated: boolean; observedAt?: number; workStartedAt?: number;
}) {
  const { callIsHeadline, headline, phaseDetail, secondaryPresence, metadata } = profileView(status, callLabel, setup, micNote, workStartedAt !== undefined);
  // The timestamp sits outside the status region so each refresh is not announced.
  return <div className="profile">
    <section aria-label="Hermes presence" role="status">
      <h2><i aria-hidden="true" />{status.source === 'fixture' ? 'Simulated presence' : 'Hermes presence'}</h2>
      <p className="headline" id={callIsHeadline ? 'phase' : undefined} data-long={headline.length > 14 || undefined}>
        <span key={headline}>{headline}</span>
      </p>
      <div className="meta">
        {phaseDetail && <span id={callIsHeadline ? undefined : 'phase'}>{phaseDetail}</span>}
        {replyGenerated && <span className="reply-generated">Reply generated</span>}
        {secondaryPresence && <span>{secondaryPresence}</span>}
        {metadata && <span>{metadata}</span>}
      </div>
    </section>
    <WorkLine startedAt={workStartedAt} />
    <p className="observed">{observedLabel(observedAt)}</p>
  </div>;
}

function Conversation() {
  const { controller, connected, meter, live, observedAt } = useControl();
  const call = useStore(controller.state);
  const [fixture, setFixture] = useState<PermissionFixture | 'quota'>('grant');
  const settings = useRef<HTMLDialogElement>(null);
  const { data: status } = useQuery({ queryKey: ['presence'], enabled: false, initialData: unavailablePresence, queryFn: async (): Promise<Presence> => unavailablePresence });
  const active = call.phase !== 'idle';
  const starting = call.phase === 'permission' || call.phase === 'connecting';
  const useMeter = live || meter && fixture === 'grant';
  // Every call starts with its text collapsed.
  const [showLog, setShowLog] = useState(false);
  if (showLog && !active) setShowLog(false);
  const logOpen = showLog && active;
  // While idle the same panel slot holds the Conversations list. A call always closes it.
  const [showList, setShowList] = useState(false);
  if (showList && active) setShowList(false);
  const listOpen = showList && !active;
  const [chosen, setChosen] = useState<ConversationRow>();
  const confirm = useRef<HTMLDialogElement>(null);
  const action = starting ? 'Cancel setup' : active ? 'End conversation' : 'New conversation';
  const begin = (resume?: string) =>
    void controller.start(fixture === 'quota' ? 'grant' : fixture, fixture === 'quota', useMeter, live, resume);

  const shown = displayState(status);

  return <main data-presence={shown} data-log={logOpen || listOpen ? 'open' : undefined}>
    <header>
      <h1><svg viewBox="0 0 32 32" aria-hidden="true">
        <path d="M3 3h6v26H3zM12 12h6v8h-6zM20 3h8l-7 8h-8zM13 21h8l7 8h-8z"/>
      </svg>KitBox</h1>
      {!live && <button className="settings" onClick={() => settings.current?.showModal()} aria-haspopup="dialog">
        {status.source === 'hermes' ? 'Voice simulation' : 'Simulation'} <SlidersHorizontal size={16} aria-hidden="true" />
      </button>}
    </header>
    <div className="stage">
      <Profile status={status} setup={starting || !connected}
        callLabel={connected ? voiceLabel(phases[call.phase], call.workStartedAt !== undefined) : 'Reconnecting'}
        workStartedAt={call.workStartedAt}
        micNote={useMeter && active && !starting && call.input ? (live ? 'Live mic' : 'Local mic') : ''}
        replyGenerated={call.replyCue === 'generated'} observedAt={observedAt} />
      <div className="dial" data-mode={starting ? 'starting' : active ? 'active' : 'idle'}>
        <PresenceWave state={shown} active={active && !starting} readLevel={useMeter ? controller.readLevel : undefined}
          readReplyLevel={live ? controller.readReplyLevel : undefined} />
        <button className="toggle" aria-label={action} aria-describedby={active || !connected ? 'phase' : undefined} disabled={!active && !connected}
          onClick={() => active ? controller.end() : begin()}>
          <span className="face">
            <Mic className="start-icon" strokeWidth={1.8} aria-hidden="true" />
            <span className="setup-ring" aria-hidden="true" />
            <Square className="stop-icon" fill="currentColor" aria-hidden="true" />
          </span>
        </button>
        {(call.error || (live && call.result) || call.replyCue === 'no-audio') && <div className="call-notices">
          {call.error && <p role="alert">{call.error}</p>}
          {live && call.result && <p role="status">{call.result}</p>}
          {call.replyCue === 'no-audio' && <p role="alert">No reply audio reached this browser. Check your audio settings or try a new call.</p>}
        </div>}
      </div>
    </div>
    {conversationLog && active && <button className="log-toggle" aria-expanded={logOpen} aria-controls="conversation-log"
      onClick={() => setShowLog(!logOpen)}>{logOpen ? 'Hide Conversation' : 'Show Conversation'}</button>}
    {logOpen && <ConversationLog log={controller.transcript} />}
    {!active && <button className="log-toggle" aria-expanded={listOpen} aria-controls="conversations"
      onClick={() => setShowList(!listOpen)}>{listOpen ? 'Hide Conversations' : 'Conversations'}</button>}
    {listOpen && <ConversationPicker onSelect={row => { setChosen(row); confirm.current?.showModal(); }} />}
    <dialog ref={confirm} aria-labelledby="continue-title" aria-describedby="continue-note" onClose={() => setChosen(undefined)}>
      <div><h2 id="continue-title">Continue “{chosen?.title}”?</h2>
        <button aria-label="Close" onClick={() => confirm.current?.close()}><X /></button>
      </div>
      <p id="continue-note">Kit will read the recent messages from this Hermes chat for context. Requests you make by voice are added to the chat. Anything else you say isn’t saved.</p>
      <Button className="secondary primary" disabled={!chosen || !connected || active} onClick={() => {
        const handle = chosen?.handle;
        confirm.current?.close();
        if (handle) begin(handle);
      }}>Continue by voice</Button>
      <Button className="secondary" onClick={() => confirm.current?.close()}>Cancel</Button>
    </dialog>
    {!live && <dialog ref={settings} aria-labelledby="controls">
      <div><h2 id="controls">{status.source === 'hermes' ? 'Voice simulation' : 'Simulation'}</h2>
        <button aria-label="Close" onClick={() => settings.current?.close()}><X /></button>
      </div>
      <p>{meter ? 'Start uses your microphone for the wave on this device. Voice replies are simulated.' : 'Microphone and live Hermes voice are disabled.'}</p>
      <label htmlFor="fixture">Next call behavior</label>
      <select id="fixture" disabled={active} value={fixture} onChange={event => setFixture(event.target.value as typeof fixture)}>
        <option value="grant">{meter ? 'Local microphone' : 'Permission granted'}</option><option value="deny">Permission denied</option>
        <option value="late">Delayed permission</option><option value="quota">Subscription quota refusal</option>
      </select>
      <Button className="secondary" disabled={!['listening', 'speaking', 'interrupted'].includes(call.phase)}
        onClick={() => { controller.delegate(); settings.current?.close(); }}>Delegate fixture task</Button>
      <Button className="secondary" disabled={call.phase !== 'speaking'}
        onClick={() => { controller.interrupt(); settings.current?.close(); }}>Interrupt speech</Button>
      {call.result && <p role="status">{call.result}</p>}
    </dialog>}
  </main>;
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><BrowserRouter><Routes><Route path="*" element={<Conversation />} /></Routes></BrowserRouter></QueryClientProvider>);
