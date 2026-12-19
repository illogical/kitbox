import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'zustand';
import { Mic, MicOff, Square, SlidersHorizontal, X, Signal, SignalMedium, SignalZero } from 'lucide-react';
import { PresenceWave } from './presence-wave';
import { chatSchema, serverMessageSchema, unavailablePresence } from '@kitbox/shared';
import type { ClientMessage, Presence } from '@kitbox/shared';
import { CallController } from './call';
import type { PermissionFixture } from './call';
import { Button } from './components/ui/button';
import './style.css';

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
  const controller = useMemo(() => new CallController((message: ClientMessage) => {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    try {
      socket.current.send(JSON.stringify(message));
      return true;
    } catch { return false; }
  }, createChat), []);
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
      clearTimeout(expiry);
      expiry = setTimeout(clearPresence, 5000);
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
      else if (Date.now() - lastPresenceAt >= 5000) clearPresence();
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
  return { controller, connected, meter, live };
}

const phases = { idle: 'Mic off', permission: 'Requesting permission', connecting: 'Connecting', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', interrupted: 'Interrupted' };
const presenceLabels = { unknown: 'Unavailable', standing_by: 'Standing by', working: 'Working', finished: 'Reply ready', interrupted: 'Interrupted', failed: 'Failed', quiet: 'No observed activity', notice: 'Activity ended', initializing: 'Connecting to observer' };

function Profile({ status, onDismiss }: { status: Presence; onDismiss: () => void }) {
  const coverage = { limited: '', unavailable: 'Coverage unavailable', current: 'Full coverage' };
  const link = { all: '', some: 'Partial connection', none: 'Observer offline' };
  const detail = status.feed === 'unavailable' ? 'Presence feed unavailable' : link[status.connection];
  const coverageLabel = status.tracking === 'unavailable' && status.feed === 'unavailable' ? '' : coverage[status.tracking];
  const Icon = status.connection === 'none' ? SignalZero : status.tracking === 'current' ? Signal : SignalMedium;
  return <section aria-label="Hermes presence" role="status" className="profile">
    <h2><i />{status.source === 'fixture' ? 'Simulated presence' : 'Hermes presence'}</h2>
    <p key={status.state}>
      {status.state === 'finished' ? (
        <button className="reply" aria-label="Dismiss Reply ready" title="Dismiss" onClick={onDismiss}>
          Reply ready
        </button>
      ) : presenceLabels[status.state]}
    </p>
    <div className="meta"><Icon size={18} aria-hidden="true" />
      {[status.active > 0 && `${status.active} observed active`, detail, coverageLabel].filter(Boolean).join(' · ')}
    </div>
  </section>;
}

function Conversation() {
  const { controller, connected, meter, live } = useControl();
  const call = useStore(controller.state);
  const [fixture, setFixture] = useState<PermissionFixture | 'quota'>('grant');
  const settings = useRef<HTMLDialogElement>(null);
  const { data: snapshot } = useQuery({ queryKey: ['presence'], enabled: false, initialData: unavailablePresence, queryFn: async (): Promise<Presence> => unavailablePresence });
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (snapshot.state !== 'finished') setDismissed(false);
  }, [snapshot.state]);
  // Acknowledge this continuous reply locally, including repeated socket snapshots.
  const status: Presence = dismissed && snapshot.state === 'finished'
    ? { ...snapshot, state: snapshot.source === 'fixture' ? 'standing_by' : 'quiet' }
    : snapshot;
  const active = call.phase !== 'idle';
  const useMeter = live || meter && fixture === 'grant';
  const action = active ? 'End conversation' : 'New conversation';

  return <main data-presence={status.state}>
    <header>
      <h1><svg viewBox="0 0 32 32" aria-hidden="true">
        <path d="M3 3h6v26H3zM12 12h6v8h-6zM20 3h8l-7 8h-8zM13 21h8l7 8h-8z"/>
      </svg>KitBox</h1>
      {!live && <button className="settings" onClick={() => settings.current?.showModal()} aria-haspopup="dialog">
        {status.source === 'hermes' ? 'Voice simulation' : 'Simulation'} <SlidersHorizontal size={16} aria-hidden="true" />
      </button>}
    </header>
    <div className="stage">
      <Profile status={status} onDismiss={() => setDismissed(true)} />
      <div className="dial" data-active={active}>
        <PresenceWave state={status.state} active={active} readLevel={useMeter ? controller.readLevel : undefined} />
        <button className="toggle" aria-label={action} aria-describedby="phase" disabled={!active && !connected}
          onClick={() => active ? controller.end() : void controller.start(fixture === 'quota' ? 'grant' : fixture, fixture === 'quota', useMeter, live)}>
          <span className="face">
            {active ? <Square fill="currentColor" aria-hidden="true" /> : <Mic strokeWidth={1.8} aria-hidden="true" />}
          </span>
          <span className="action">{active && action}</span>
        </button>
        <p role="status" id="phase" className="meta" hidden={!active && connected}>
          {call.input ? <i /> : <MicOff size={16} aria-hidden="true" />}
          {connected ? phases[call.phase] : 'Reconnecting'}
          {useMeter && call.input && (live ? ' · Live mic' : ' · Local mic')}
        </p>
        {call.error && <p role="alert">{call.error}</p>}
        {live && call.result && <p role="status">{call.result}</p>}
        {live && (active || call.error) && <div className="call-details" aria-label="Call details" role="status">
          <p>{call.diagnostics.connection}</p>
          <p>{call.diagnostics.input}</p>
          <p>{call.diagnostics.request}</p>
          <p>{call.diagnostics.output}</p>
        </div>}
        {live && !active && <p className="meta">Voice and conversation context are shared with ChatGPT via Hermes.</p>}
      </div>
    </div>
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
