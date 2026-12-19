import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'zustand';
import { Mic, PhoneOff, Plus, Radio, FlaskConical } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { chatsSchema, chatSchema, serverMessageSchema, unavailablePresence } from '@kitbox/shared';
import type { ClientMessage, Presence } from '@kitbox/shared';
import { CallController } from './call';
import type { PermissionFixture } from './call';
import { Button } from './components/ui/button';
import './style.css';

async function fetchData(path: string, method = 'GET'): Promise<unknown> {
  const response = await fetch(path, { method, cache: 'no-store' });
  if (!response.ok) throw new Error('Fixture service unavailable');
  return response.json();
}

function useControl() {
  const cache = useQueryClient();
  const socket = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const controller = useMemo(() => new CallController((message: ClientMessage) => {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    socket.current.send(JSON.stringify(message));
    return true;
  }), []);
  useEffect(() => {
    let disposed = false;
    let retry: ReturnType<typeof setTimeout>;
    function connect() {
      if (disposed) return;
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/events`);
      socket.current = ws;
      ws.onopen = () => {
        if (disposed) return;
        setConnected(true);
        void cache.invalidateQueries({ queryKey: ['chats'] });
      };
      ws.onmessage = event => {
        if (disposed || socket.current !== ws) return;
        try {
          const parsed = serverMessageSchema.safeParse(JSON.parse(event.data));
          if (!parsed.success) return ws.close();
          if (parsed.data.type === 'presence') {
            cache.setQueryData(['presence'], parsed.data.presence);
            if (parsed.data.presence.state === 'finished') void cache.invalidateQueries({ queryKey: ['chats'] });
          }
          else controller.receive(parsed.data);
        } catch { ws.close(); }
      };
      ws.onclose = () => {
        if (disposed) return;
        socket.current = null;
        setConnected(false);
        cache.setQueryData(['presence'], unavailablePresence);
        controller.disconnect();
        retry = setTimeout(connect, 1000);
      };
      ws.onerror = () => ws.close();
    }
    function offline() { socket.current?.close(); controller.disconnect(); }
    function onHide() { if (document.hidden) controller.end(); }
    connect();
    window.addEventListener('offline', offline);
    window.addEventListener('pagehide', offline);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      disposed = true;
      clearTimeout(retry);
      controller.end();
      socket.current?.close();
      window.removeEventListener('offline', offline);
      window.removeEventListener('pagehide', offline);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [cache, controller]);
  return { controller, connected };
}

const phases = { idle: 'Ready', permission: 'Waiting for simulated permission', connecting: 'Connecting', listening: 'Listening (simulated)', thinking: 'Thinking', speaking: 'Speaking (simulated)', interrupted: 'Interrupted' };
const presenceLabels = { unknown: 'Unavailable', standing_by: 'Standing by', working: 'Working', finished: 'Reply ready', interrupted: 'Interrupted', failed: 'Failed' };

function Harness() {
  const cache = useQueryClient();
  const { controller, connected } = useControl();
  const call = useStore(controller.state);
  const [selected, setSelected] = useState('');
  const [fixture, setFixture] = useState<PermissionFixture | 'quota'>('grant');
  const reduced = useReducedMotion();
  const chats = useQuery({ queryKey: ['chats'], queryFn: async () => chatsSchema.parse(await fetchData('/api/chats')) });
  const presence = useQuery({ queryKey: ['presence'], enabled: false, initialData: unavailablePresence, queryFn: async (): Promise<Presence> => unavailablePresence });
  const create = useMutation({ mutationFn: async () => chatSchema.parse(await fetchData('/api/chats', 'POST')), onSuccess: chat => {
    cache.setQueryData(['chats'], (old: typeof chats.data) => [chat, ...(old ?? [])]);
    setSelected(chat.id);
  } });
  const active = call.phase !== 'idle';
  const chat = chats.data?.find(item => item.id === selected);
  const status = presence.data;

  return <main className="mx-auto max-w-4xl px-5 py-8 sm:px-10 sm:py-12">
    <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="text-3xl font-semibold tracking-tight">KitBox<span className="text-mint">.</span></h1><p className="text-sm text-muted">Kit · conversation lab</p></div>
      <span className="flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-200"><FlaskConical size={16} aria-hidden="true" /> Simulation</span>
    </header>
    <p className="mb-6 text-sm leading-relaxed text-muted">Fictional chats and synthetic call events. Microphone access and live Hermes calls are disabled in this harness.</p>
    <div className="grid gap-5 md:grid-cols-[1.6fr_1fr]">
      <section aria-labelledby="conversation" className="card space-y-6">
        <h2 id="conversation" className="text-lg font-semibold">Conversation</h2>
        <div className="space-y-2"><label htmlFor="chat" className="text-sm text-muted">Kit chat</label>
          <div className="flex flex-wrap gap-2"><select id="chat" className="min-w-0 flex-1" disabled={active || create.isPending || !connected} value={selected} onChange={event => setSelected(event.target.value)}>
            <option value="">Choose a chat</option>{chats.data?.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select><Button className="secondary" disabled={active || create.isPending || !connected || chats.isPending || chats.isError} onClick={() => create.mutate()}><Plus size={16} aria-hidden="true" /> New chat</Button></div>
          {(chats.isError || create.isError) && <p role="alert" className="text-amber-200 text-sm">Could not load or create a fixture chat.</p>}
        </div>
        <div className="flex flex-col items-center gap-4 py-5 text-center">
          <motion.div initial={false} animate={{ opacity: active ? 1 : 0.65 }} transition={{ duration: reduced ? 0 : 0.2 }} className="grid size-24 place-items-center rounded-full border border-mint/30 bg-mint/10 text-mint"><Radio size={44} strokeWidth={1.4} aria-hidden="true" /></motion.div>
          <p className="font-medium">{chat?.title ?? 'Select a chat to begin'}</p>
          <p role="status" className="text-xl text-mint">{phases[call.phase]}</p>
          <Button className={`w-full max-w-sm text-lg ${active ? 'end' : 'start'}`} disabled={!active && (!chat || !connected || create.isPending)} onClick={() => active ? controller.end() : chat && void controller.start(chat.id, fixture === 'quota' ? 'grant' : fixture, fixture === 'quota')}>
            {active ? <PhoneOff aria-hidden="true" /> : <Mic aria-hidden="true" />}{active ? 'End conversation' : 'Start conversation'}
          </Button>
          <p className="text-sm text-muted">Synthetic input {call.input ? 'active' : 'off'}</p>
          {call.error && <p role="alert" className="text-sm text-amber-200">{call.error}</p>}
        </div>
        <div className="flex flex-wrap gap-2"><Button className="secondary" disabled={!['listening', 'speaking', 'interrupted'].includes(call.phase)} onClick={() => controller.delegate()}>Delegate fixture task</Button><Button className="secondary" disabled={call.phase !== 'speaking'} onClick={() => controller.interrupt()}>Interrupt speech</Button></div>
        {call.result && <p role="status" className="rounded-lg bg-surface-light p-3 text-sm">{call.result}</p>}
      </section>
      <aside className="space-y-5">
        <section className="card space-y-4" aria-labelledby="profile"><h2 id="profile" className="text-lg font-semibold">Kit profile presence</h2>
          <div role="status" className="space-y-2"><p className="text-2xl text-mint">{presenceLabels[status.state]}</p><p className="text-sm text-muted">Observer coverage: {status.tracking}</p><p className="text-sm text-muted">Observer connection: {status.connection}</p><p className="text-sm text-muted">Activities in progress: {status.active}</p></div>
          <p className="text-sm text-muted">Profile activity spans all chats.</p>
        </section>
        <section className="card space-y-3"><h2 className="text-lg font-semibold">Fixture controls</h2><p className="text-sm text-muted">Control connection: {connected ? 'Connected' : 'Unavailable'}</p>
          <label className="block text-sm text-muted" htmlFor="fixture">Next call behavior</label><select id="fixture" className="w-full" disabled={active} value={fixture} onChange={event => setFixture(event.target.value as typeof fixture)}><option value="grant">Permission granted</option><option value="deny">Permission denied</option><option value="late">Delayed permission</option><option value="quota">Subscription quota refusal</option></select>
        </section>
      </aside>
    </div>
  </main>;
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><BrowserRouter><Routes><Route path="*" element={<Harness />} /></Routes></BrowserRouter></QueryClientProvider>);
