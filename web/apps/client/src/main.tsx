import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'zustand';
import { Mic, PanelBottomClose, PanelBottomOpen, PanelRightClose, PanelRightOpen, Square, SlidersHorizontal, X } from 'lucide-react';
import { AppHeader } from './components/app-header';
import { SettingsContent } from './components/settings-panel';
import { initialTracker, trackPresence } from './status/model';
import { dropLive, emptyFeeds, receiveObserved, receiveTalk } from './status/feeds';
import type { StatusFeeds } from './status/feeds';
import { PresenceWave } from './presence-wave';
import { activityLabel, chatSchema, displayState, freshnessMs, isObserved, linkDetail, observedLabel, serverMessageSchema, unavailablePresence } from '@kitbox/shared';
import type { ClientMessage, ConversationRow, Presence } from '@kitbox/shared';
import { CallController } from './call';
import type { PermissionFixture } from './call';
import { profileView } from './profile-view';
import { hermesStatus, voiceLabel } from './work-view';
import type { WorkSummary } from './work-view';
import { TranscriptLog } from './transcript';
import { ConversationLog } from './components/conversation-log';
import { ConversationPicker } from './components/conversation-picker';
import { ActivityPanel } from './components/activity-panel';
import { canContinue, ConversationReader, fetchConversation } from './components/conversation-view';
import type { OpenChat } from './components/conversation-view';
import { Button } from './components/ui/button';
import './style.css';

// The Status page is its own chunk; Talk never downloads it.
const StatusPage = lazy(() => import('./status/page'));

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
  // What the owner's socket relays to the Status page: Talk's own calls and, later, the bridge's detail.
  const [feeds, setFeeds] = useState<StatusFeeds>(emptyFeeds);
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
    // The Activity log gets a line each time what presence says changes; never coverage.
    let lastLine = '';
    function notePresence(presence: Presence) {
      const line = [activityLabel(displayState(presence)), linkDetail(presence)].filter(Boolean).join(' · ');
      if (line !== lastLine) controller.activityLog.add('presence', `Hermes: ${line}`);
      lastLine = line;
    }
    function clearPresence() {
      clearTimeout(expiry);
      cache.setQueryData<Presence>(['presence'], previous => ({
        ...unavailablePresence, source: previous?.source ?? 'pending',
      }));
      if (lastLine) notePresence(unavailablePresence);
    }
    function receivePresence(presence: Presence) {
      lastPresenceAt = Date.now();
      cache.setQueryData(['presence'], presence);
      notePresence(presence);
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
          } else if (parsed.data.type === 'talk-status') {
            const message = parsed.data;
            setFeeds(previous => receiveTalk(previous, message, Date.now()));
          } else if (parsed.data.type === 'observed-status') {
            const message = parsed.data;
            setFeeds(previous => receiveObserved(previous, message, Date.now()));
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
        setFeeds(dropLive);
        controller.disconnect();
        retry = setTimeout(connect, 1000);
      };
      ws.onerror = () => ws.close();
    }
    function offline() { clearPresence(); setFeeds(dropLive); socket.current?.close(); controller.disconnect(); }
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
  return { controller, connected, meter, live, observedAt, feeds };
}

const phases = { idle: '', permission: 'Allow mic', connecting: 'Connecting', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', interrupted: 'Interrupted' };

// A one-second clock, only while something is counting.
function useNow(running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

// Presence lags a moment behind Talk's own result, so only work it reports after this grace
// period counts as fresh.
const presenceLagMs = 3000;

// Everything above Start and End is Hermes. This call's request, when there is one, is the headline;
// otherwise the profile's own state is. The voice has its own line under the button.
function Profile({ status, inCall, observedAt, work }: {
  status: Presence; inCall: boolean; observedAt?: number; work?: WorkSummary;
}) {
  const now = useNow(!!work && !work.outcome);
  // Fresh observed work permanently replaces a finished request's cue.
  const [superseded, setSuperseded] = useState<string>();
  const state = displayState(status);
  if (work?.outcome === 'done' && superseded !== work.requestId && state === 'working' && observedAt !== undefined &&
      work.endedAt !== undefined && observedAt > work.endedAt + presenceLagMs) setSuperseded(work.requestId);
  const shown = work && !(work.outcome === 'done' && superseded === work.requestId) ? hermesStatus(work, now) : undefined;
  const { headline, secondaryPresence, metadata } = profileView(status, inCall, !!shown);
  const meta = shown ? [shown.detail, secondaryPresence, metadata] : [metadata];
  // Only the headline's words sit in the status region. The request's clock, start time and steps
  // stay outside it, so their changes are never announced.
  return <div className="profile" data-own-work={shown ? shown.tone : undefined}>
    <section aria-label="Hermes presence" role="status">
      <h2><i aria-hidden="true" />{status.source === 'fixture' ? 'Simulated presence' : 'Hermes presence'}</h2>
      {shown ? <p className="sr-only">{shown.spoken}</p> : <p className="headline" data-long={headline.length > 14 || undefined}>
        <span key={headline}>{headline}</span>
      </p>}
      {!shown && <div className="meta">{metadata && <span>{metadata}</span>}</div>}
    </section>
    {shown && <>
      <p className="headline" data-long="" data-testid="work-headline"><span key={shown.spoken}>{shown.headline}</span></p>
      <div className="meta" data-testid="work-detail">{meta.filter(Boolean).map(text => <span key={text}>{text}</span>)}</div>
    </>}
    {/* Always kept in place, so a call starting or a step appearing never moves the button. */}
    {<p className="accent" data-tone={shown?.tone} data-testid="work-accent">
      {shown?.accent.map((part, index) => <span key={index}>{index > 0 && ' · '}{part}</span>)}
    </p>}
    <p className="observed">{observedLabel(observedAt)}</p>
  </div>;
}

// The voice, under the button: only while a call is open or the control link is down.
function VoiceLine({ label, replyGenerated }: { label: string; replyGenerated: boolean }) {
  if (!label) return null;
  return <p className="voice-line" id="phase">
    <span>{label}</span>
    {replyGenerated && <span className="reply-generated">Reply generated</span>}
  </p>;
}

type IdleTab = 'activity' | 'conversations';
type CallTab = 'conversation' | 'activity';
type Tab = IdleTab | CallTab | 'settings';
const tabNames: Record<Tab, string> = { activity: 'Activity', conversations: 'Conversations', conversation: 'Conversation', settings: 'Settings' };

// The one panel slot: the right column from 900 px, a bottom sheet below that. Tabs follow the
// ARIA tab pattern; Escape closes the panel and returns focus to its toggle.
function SidePanel({ tabs, tab, onTab, onClose, children }: {
  tabs: Tab[]; tab: Tab; onTab: (tab: Tab) => void; onClose: () => void; children: (tab: Tab) => ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const selected = tabs.includes(tab) ? tab : tabs[0]!;
  function move(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1, Home: -tabs.length, End: tabs.length }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const index = Math.min(tabs.length - 1, Math.max(0, tabs.indexOf(selected) + step));
    onTab(tabs[index]!);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
  }
  return <aside id="side-panel" className="log" aria-label="Side panel"
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    {tabs.length > 1 ? <div className="tabs" role="tablist" aria-label="Panel" ref={list} onKeyDown={move}>
      {tabs.map(name => <button key={name} role="tab" id={`tab-${name}`} aria-selected={name === selected}
        aria-controls="tab-panel" tabIndex={name === selected ? 0 : -1} onClick={() => onTab(name)}>{tabNames[name]}</button>)}
    </div> : <h2 className="panel-title">{tabNames[selected]}</h2>}
    <div className="panel-body" id="tab-panel" role={tabs.length > 1 ? 'tabpanel' : undefined}
      aria-labelledby={tabs.length > 1 ? `tab-${selected}` : undefined}>{children(selected)}</div>
  </aside>;
}

type Control = ReturnType<typeof useControl>;

function Conversation({ control, status }: { control: Control; status: Presence }) {
  const { controller, connected, meter, live, observedAt } = control;
  const call = useStore(controller.state);
  const [fixture, setFixture] = useState<PermissionFixture | 'quota'>('grant');
  const settings = useRef<HTMLDialogElement>(null);
  const active = call.phase !== 'idle';
  const starting = call.phase === 'permission' || call.phase === 'connecting';
  const useMeter = live || meter && fixture === 'grant';
  // One panel slot with tabs. It starts open where it fits beside the stage and closed on narrow
  // screens, where it is a bottom sheet. The owner's choice then holds for the tab, across calls.
  const [panelOpen, setPanelOpen] = useState(() => matchMedia('(min-width: 900px)').matches);
  const [idleTab, setIdleTab] = useState<IdleTab>('activity');
  const [callTab, setCallTab] = useState<CallTab>(conversationLog ? 'conversation' : 'activity');
  // Every call opens on its own text.
  const [wasActive, setWasActive] = useState(active);
  // Settings share the panel slot. The gear shows them; the panel's tabs return when they close.
  const [showSettings, setShowSettings] = useState(false);
  if (wasActive !== active) {
    setWasActive(active);
    if (active) setShowSettings(false);
    if (active && conversationLog) setCallTab('conversation');
  }
  const panelToggle = useRef<HTMLButtonElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  function toggleSettings() {
    if (showSettings && panelOpen) {
      setShowSettings(false);
      return;
    }
    setShowSettings(true);
    setPanelOpen(true);
  }
  // A prior chat open for reading in the Conversations tab. Opening one never starts a call; the
  // big button continues it. After that call ends it is read again, so its saved text can be reviewed.
  const [openChat, setOpenChat] = useState<OpenChat>();
  const reading = useRef<AbortController>(null);
  function readChat(row: ConversationRow, handle = row.handle) {
    reading.current?.abort();
    const lifetime = reading.current = new AbortController();
    setOpenChat(chat => ({ row, status: 'loading', view: chat?.row.handle === row.handle ? chat.view : undefined }));
    fetchConversation(handle, lifetime.signal).then(view => {
      if (!lifetime.signal.aborted) setOpenChat({ row, status: 'ready', view });
    }, (error: unknown) => {
      if (lifetime.signal.aborted) return;
      const status = error instanceof Error && (error.message === 'busy' || error.message === 'expired') ? error.message : 'failed';
      setOpenChat(chat => ({ row, status, view: chat?.view, continued: true }));
    });
  }
  function closeChat() {
    reading.current?.abort();
    setOpenChat(undefined);
  }
  useEffect(() => () => reading.current?.abort(), []);
  // A continued chat is read again once its call ends, so what Hermes saved can be reviewed.
  useEffect(() => {
    if (active || !openChat?.continued || openChat.status !== 'ready' || !openChat.view) return;
    setIdleTab('conversations');
    readChat(openChat.row, openChat.view.handle);
    // Only the end of a call triggers this.
  }, [active]);
  const continuing = !active && connected && canContinue(openChat);
  const action = starting ? 'Cancel setup' : active ? 'End conversation' : continuing ? 'Continue this conversation' : 'New conversation';
  const begin = (resume?: string) =>
    void controller.start(fixture === 'quota' ? 'grant' : fixture, fixture === 'quota', useMeter, live, resume);
  function startOrEnd() {
    if (active) return controller.end();
    if (continuing && openChat?.view) {
      setOpenChat({ ...openChat, continued: true });
      return begin(openChat.view.continueHandle);
    }
    begin();
  }

  const shown = displayState(status);

  return <main data-presence={shown} data-log={panelOpen ? 'open' : undefined}>
    <AppHeader page="talk" phase={call.phase} settingsOpen={panelOpen && showSettings} onSettings={toggleSettings} gear={gear}>
      {!live && <button className="settings" onClick={() => settings.current?.showModal()} aria-haspopup="dialog"
        aria-label={status.source === 'hermes' ? 'Voice simulation' : 'Simulation'}>
        <span className="settings-label">{status.source === 'hermes' ? 'Voice simulation' : 'Simulation'}</span> <SlidersHorizontal size={16} aria-hidden="true" />
      </button>}
      <button ref={panelToggle} className="panel-toggle" aria-label={panelOpen ? 'Hide panel' : 'Show panel'} aria-expanded={panelOpen}
        aria-controls="side-panel" onClick={() => { setPanelOpen(!panelOpen); setShowSettings(false); }}>
        <span className="wide" aria-hidden="true">{panelOpen ? <PanelRightClose /> : <PanelRightOpen />}</span>
        <span className="narrow" aria-hidden="true">{panelOpen ? <PanelBottomClose /> : <PanelBottomOpen />}</span>
      </button>
    </AppHeader>
    <div className="stage">
      <Profile status={status} inCall={active} observedAt={observedAt} work={call.work} />
      <div className="dial" data-mode={starting ? 'starting' : active ? 'active' : 'idle'}>
        <PresenceWave state={shown} active={active && !starting} readLevel={useMeter ? controller.readLevel : undefined}
          readReplyLevel={live ? controller.readReplyLevel : undefined} />
        <button className="toggle" aria-label={action} aria-describedby={active || !connected ? 'phase' : continuing ? 'continue-hint' : undefined}
          disabled={!active && !connected} onClick={startOrEnd}>
          <span className="face">
            <Mic className="start-icon" strokeWidth={1.8} aria-hidden="true" />
            <span className="setup-ring" aria-hidden="true" />
            <Square className="stop-icon" fill="currentColor" aria-hidden="true" />
          </span>
        </button>
        <VoiceLine label={connected ? voiceLabel(phases[call.phase], !!call.work && !call.work.outcome) : 'Reconnecting'}
          replyGenerated={call.replyCue === 'generated'} />
        {continuing && <p className="voice-line" id="continue-hint">Continues “{openChat!.row.title}”</p>}
        {(call.error || (live && call.result) || call.replyCue === 'no-audio') && <div className="call-notices">
          {call.error && <p role="alert">{call.error}</p>}
          {live && call.result && <p role="status">{call.result}</p>}
          {call.replyCue === 'no-audio' && <p role="alert">No reply audio reached this browser. Check your audio settings or try a new call.</p>}
        </div>}
      </div>
    </div>
    {panelOpen && <SidePanel tabs={showSettings ? ['settings'] : active ? (conversationLog ? ['conversation', 'activity'] : ['activity']) : ['activity', 'conversations']}
      tab={showSettings ? 'settings' : active ? callTab : idleTab} onTab={tab => active ? setCallTab(tab as CallTab) : setIdleTab(tab as IdleTab)}
      onClose={() => {
        const from = showSettings ? gear : panelToggle;
        setShowSettings(false);
        if (showSettings) from.current?.focus();
        else { setPanelOpen(false); from.current?.focus(); }
      }}>
      {tab => tab === 'settings' ? <SettingsContent page="talk" />
        : tab === 'conversation' ? <ConversationLog log={controller.transcript} />
        : tab === 'conversations' ? (openChat
          ? <ConversationReader chat={openChat} onBack={closeChat} onRetry={() => readChat(openChat.row)} />
          : <ConversationPicker onSelect={row => readChat(row)} />)
        : <ActivityPanel log={controller.activityLog} />}
    </SidePanel>}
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

// Both pages share one control socket and one presence state, so switching pages keeps them.
function App() {
  const control = useControl();
  const { data: status } = useQuery({ queryKey: ['presence'], enabled: false, initialData: unavailablePresence, queryFn: async (): Promise<Presence> => unavailablePresence });
  // What the Status page can observe from presence alone: timers and work spans since this tab opened.
  const [tracker, setTracker] = useState(() => initialTracker(status));
  useEffect(() => { setTracker(previous => trackPresence(previous, status, Date.now())); }, [status, control.observedAt]);
  return <Routes>
    <Route path="/status" element={<Suspense fallback={null}><StatusPage tracker={tracker} feeds={control.feeds} /></Suspense>} />
    <Route path="*" element={<Conversation control={control} status={status} />} />
  </Routes>;
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><BrowserRouter><App /></BrowserRouter></QueryClientProvider>);
