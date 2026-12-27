import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'zustand';
import { MessageSquareText, Mic, PanelRightClose, PanelRightOpen, Square, SquareTerminal, SlidersHorizontal, X } from 'lucide-react';
import { AppHeader } from './components/app-header';
import { SettingsContent } from './components/settings-panel';
import { initialTracker, trackPresence } from './status/model';
import { dropLive, emptyFeeds, receiveHermes } from './status/feeds';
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
import { clearLastCall, loadLastCall, saveLastCall } from './last-call';
import { ConversationLog } from './components/conversation-log';
import { ConversationPicker } from './components/conversation-picker';
import { TerminalPanel } from './components/terminal-panel';
import { sheetQuery, terminalHeightRange, useLayout, useMedia, wideQuery } from './layout';
import { ChatClient } from './chat/client';
import { browserStorage } from './chat/saved';
import { canContinue, ConversationReader, fetchChatRef, fetchConversation } from './components/conversation-view';
import type { OpenChat } from './components/conversation-view';
import { Button } from './components/ui/button';
import './style.css';

// Status and Chat are their own chunks; Talk never downloads them.
const ChatPage = lazy(() => import('./chat/page'));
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
  const [feeds, setFeedState] = useState<StatusFeeds>(emptyFeeds);
  const latestFeeds = useRef<StatusFeeds>(emptyFeeds);
  const controller = useMemo(() => new CallController((message: ClientMessage) => {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    try {
      socket.current.send(JSON.stringify(message));
      return true;
    } catch { return false; }
  }, createChat, undefined, undefined, new TranscriptLog(conversationLog), workNotes), []);
  // Typed chats. They share the socket, not the call: hiding the page or ending a call never touches them.
  const chat = useMemo(() => new ChatClient(message => {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    try { socket.current.send(JSON.stringify(message)); return true; } catch { return false; }
  }, browserStorage()), []);
  // The latest call is kept in this browser only, and shown again after a reload.
  useEffect(() => {
    if (!conversationLog) return;
    let disposed = false;
    controller.transcript.onRetain = transcript => void saveLastCall(transcript);
    void loadLastCall().then(transcript => { if (!disposed && transcript) controller.transcript.restore(transcript); });
    return () => { disposed = true; controller.transcript.onRetain = undefined; };
  }, [controller]);
  useEffect(() => {
    let disposed = false;
    // The feed goes to Status as a view and to the terminal as lines; a lost link settles nothing.
    function setFeeds(next: (previous: StatusFeeds) => StatusFeeds, live = true) {
      latestFeeds.current = next(latestFeeds.current);
      setFeedState(latestFeeds.current);
      controller.activityLog.syncFeed(latestFeeds.current.hermes, Date.now(), live);
    }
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
      ws.onopen = () => { if (!disposed && socket.current === ws) chat.connection(true); };
      ws.onmessage = event => {
        if (disposed || socket.current !== ws) return;
        try {
          const value: unknown = JSON.parse(event.data);
          if (chat.receive(value)) return;
          const parsed = serverMessageSchema.safeParse(value);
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
          } else if (parsed.data.type === 'hermes-status') {
            const message = parsed.data;
            setFeeds(previous => receiveHermes(previous, message, Date.now()));
          }
          else controller.receive(parsed.data);
        } catch { ws.close(); }
      };
      ws.onclose = () => {
        if (disposed) return;
        socket.current = null;
        chat.connection(false);
        setConnected(false);
        setMeter(false);
        setLive(false);
        clearTimeout(heartbeat);
        clearPresence();
        setFeeds(dropLive, false);
        controller.disconnect();
        retry = setTimeout(connect, 1000);
      };
      ws.onerror = () => ws.close();
    }
    function offline() { clearPresence(); setFeeds(dropLive, false); socket.current?.close(); controller.disconnect(); }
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
  }, [cache, chat, controller]);
  return { controller, chat, connected, meter, live, observedAt, feeds };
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
// The least height the stage keeps for the presence lines and Start / End when panels take room.
const stageRoom = 230;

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

type Tab = 'tools' | 'conversations' | 'conversation' | 'settings';
const tabNames: Record<Tab, string> = { tools: 'Tools', conversations: 'Conversations', conversation: 'Conversation', settings: 'Settings' };

// The side panel: the right column from 900 px, a block under the terminal below that. On phones
// it is one bottom sheet that the terminal shares as a tab. Tabs follow the ARIA tab pattern;
// Escape closes the panel and returns focus to its toggle.
function SidePanel({ tabs, tab, onTab, onClose, sheet, children }: {
  tabs: Tab[]; tab: Tab; onTab: (tab: Tab) => void; onClose: () => void; sheet: boolean; children: (tab: Tab) => ReactNode;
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
  return <aside id="side-panel" className="log" data-sheet={sheet || undefined} aria-label="Side panel"
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    {tabs.length > 1 ? <div className="tabs" role="tablist" aria-label="Panel" ref={list} onKeyDown={move}>
      {tabs.map(name => <button key={name} role="tab" id={`tab-${name}`} aria-selected={name === selected}
        aria-controls="tab-panel" tabIndex={name === selected ? 0 : -1} onClick={() => onTab(name)}>{tabNames[name]}</button>)}
    </div> : selected === 'settings' ? <h2 className="panel-title">{tabNames[selected]}</h2>
      // Each section carries its own heading; this only shows it.
      : <p className="panel-title" aria-hidden="true">{tabNames[selected]}</p>}
    <div className="panel-body" id="tab-panel" role={tabs.length > 1 ? 'tabpanel' : undefined}
      aria-labelledby={tabs.length > 1 ? `tab-${selected}` : undefined}>{children(selected)}</div>
  </aside>;
}

type Control = ReturnType<typeof useControl>;

function Conversation({ control, status }: { control: Control; status: Presence }) {
  const navigate = useNavigate();
  const { controller, chat, connected, meter, live, observedAt } = control;
  const call = useStore(controller.state);
  const [fixture, setFixture] = useState<PermissionFixture | 'quota'>('grant');
  const settings = useRef<HTMLDialogElement>(null);
  const active = call.phase !== 'idle';
  const starting = call.phase === 'permission' || call.phase === 'connecting';
  const useMeter = live || meter && fixture === 'grant';
  // Two panels: the terminal along the bottom and the side panel at the right, full height. Each
  // device keeps its own choice. The side panel starts open where it fits beside the stage. On
  // phones both share one bottom sheet, with a tab each.
  const [saved, saveLayout] = useLayout();
  const wide = useMedia(wideQuery);
  const sheet = useMedia(sheetQuery);
  // Until the owner chooses, each panel is open if it fitted when the page loaded: the side panel
  // beside the stage, the terminal anywhere but a phone.
  const [terminalDefault] = useState(() => !matchMedia(sheetQuery).matches);
  const terminalOpen = saved.terminal ?? terminalDefault;
  const [sideDefault] = useState(() => matchMedia(wideQuery).matches);
  const sideOpen = saved.side ?? sideDefault;
  const [sheetTab, setSheetTab] = useState<'tools' | 'side'>(terminalOpen ? 'tools' : 'side');
  // Settings share the side panel. The gear shows them; the panel's own content returns when they close.
  const [showSettings, setShowSettings] = useState(false);
  const lastCall = useStore(controller.transcript.store, transcript => transcript.ended);
  // The ended call stays open in the panel until the owner goes back to the list.
  const [viewingEnded, setViewingEnded] = useState(false);
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    setViewingEnded(!active && conversationLog);
    if (active) setShowSettings(false);
    // A call opens on its own text where the sheet holds both.
    if (active && conversationLog && sheet) setSheetTab('side');
  }
  // So does a call that moves onto a phone-sized screen.
  const [wasSheet, setWasSheet] = useState(sheet);
  if (wasSheet !== sheet) {
    setWasSheet(sheet);
    // The sheet opens on what the side panel showed; a call on its text.
    if (sheet) setSheetTab(sideOpen || (active && conversationLog) ? 'side' : 'tools');
  }
  const sheetShown = sheet && (terminalOpen || sideOpen || showSettings);
  const sideShown = sheet ? sheetShown : sideOpen || showSettings;
  const terminalShown = !sheet && terminalOpen;
  const panelToggle = useRef<HTMLButtonElement>(null);
  const terminalToggle = useRef<HTMLButtonElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  const page = useRef<HTMLElement>(null);
  function toggleSettings() {
    if (showSettings) return setShowSettings(false);
    setShowSettings(true);
  }
  function toggleTerminal() {
    setShowSettings(false);
    if (!sheet) return saveLayout({ terminal: !terminalOpen });
    if (sheetShown && sheetTab === 'tools' && !showSettings) return saveLayout({ terminal: false, side: false });
    saveLayout({ terminal: true });
    setSheetTab('tools');
  }
  function toggleSide() {
    setShowSettings(false);
    if (!sheet) return saveLayout({ side: !(sideOpen || showSettings) });
    if (sheetShown && sheetTab === 'side' && !showSettings) return saveLayout({ terminal: false, side: false });
    saveLayout({ side: true });
    setSheetTab('side');
  }
  // The terminal's height: dragged live, saved when let go, always leaving the stage its room.
  const [dragHeight, setDragHeight] = useState<number>();
  function resizeTerminal(height: number, done: boolean) {
    const main = page.current;
    const header = main?.querySelector('header');
    const side = !wide && sideShown ? main?.querySelector<HTMLElement>('#side-panel')?.offsetHeight ?? 0 : 0;
    const room = main && header ? main.clientHeight - header.offsetTop - header.offsetHeight - stageRoom - side : terminalHeightRange.max;
    const next = Math.round(Math.max(terminalHeightRange.min, Math.min(height, room, terminalHeightRange.max)));
    if (done) { setDragHeight(undefined); saveLayout({ height: next }); }
    else setDragHeight(next);
  }
  const terminalHeight = dragHeight ?? saved.height;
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
  // A continued chat is read again once its call ends, so what Hermes saved can be reviewed behind
  // the ended call's own richer view: Back from that view shows it.
  useEffect(() => {
    if (active || !openChat?.continued || openChat.status !== 'ready' || !openChat.view) return;
    if (sheet) setSheetTab('side');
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

  const sideExpanded = sheet ? sheetShown && sheetTab === 'side' && !showSettings : sideOpen;
  const terminalExpanded = sheet ? sheetShown && sheetTab === 'tools' && !showSettings : terminalOpen;
  const showEnded = !active && viewingEnded && !!lastCall;
  const sideTab: Tab = (active && conversationLog) || showEnded ? 'conversation' : 'conversations';
  const endedActions = showEnded ? {
    onBack: () => setViewingEnded(false),
    onClear: () => { controller.transcript.clear(); void clearLastCall(); setViewingEnded(false); },
  } : undefined;
  const tabs: Tab[] = showSettings ? ['settings'] : sheet ? ['tools', sideTab] : [sideTab];
  const tab: Tab = showSettings ? 'settings' : sheet && sheetTab === 'tools' ? 'tools' : sideTab;

  return <main ref={page} data-presence={shown} data-side={sideShown && !sheet ? 'open' : undefined}
    data-term={terminalShown ? 'open' : undefined} data-sheet={sheetShown ? 'open' : undefined}
    style={terminalHeight ? { '--term-h': `${terminalHeight}px` } as CSSProperties : undefined}>
    <AppHeader page="talk" phase={call.phase} settingsOpen={showSettings} onSettings={toggleSettings} gear={gear}
      lead={!live && <button className="settings" onClick={() => settings.current?.showModal()} aria-haspopup="dialog"
        aria-label={status.source === 'hermes' ? 'Voice simulation' : 'Simulation'}>
        <span className="settings-label">{status.source === 'hermes' ? 'Voice simulation' : 'Simulation'}</span> <SlidersHorizontal size={16} aria-hidden="true" />
      </button>}
      corner={<>
        <button ref={terminalToggle} className="panel-toggle" aria-label={terminalExpanded ? 'Hide Tools' : 'Show Tools'} aria-expanded={terminalExpanded}
          aria-controls={sheet ? 'side-panel' : 'terminal'} onClick={toggleTerminal}><SquareTerminal aria-hidden="true" /></button>
        <button ref={panelToggle} className="panel-toggle" aria-label={sideExpanded ? 'Hide panel' : 'Show panel'} aria-expanded={sideExpanded}
          aria-controls="side-panel" onClick={toggleSide}>
          <span className="wide" aria-hidden="true">{sideExpanded ? <PanelRightClose /> : <PanelRightOpen />}</span>
          <span className="narrow" aria-hidden="true"><MessageSquareText /></span>
        </button>
      </>} />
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
    {terminalShown && <div className="term-slot" id="terminal">
      <TerminalPanel log={controller.activityLog} height={terminalHeight} onResize={resizeTerminal}
        onHide={() => { saveLayout({ terminal: false }); terminalToggle.current?.focus(); }} />
    </div>}
    {sideShown && <SidePanel tabs={tabs} tab={tab} sheet={sheet} onTab={next => setSheetTab(next === 'tools' ? 'tools' : 'side')}
      onClose={() => {
        if (showSettings) { setShowSettings(false); gear.current?.focus(); return; }
        saveLayout(sheet ? { terminal: false, side: false } : { side: false });
        (sheet && sheetTab === 'tools' ? terminalToggle : panelToggle).current?.focus();
      }}>
      {tab => tab === 'settings' ? <SettingsContent page="talk" />
        : tab === 'tools' ? <TerminalPanel log={controller.activityLog} />
        : tab === 'conversation' ? <ConversationLog log={controller.transcript} ended={endedActions} />
        : tab === 'conversations' ? (openChat
          ? <ConversationReader chat={openChat} onBack={closeChat} onRetry={() => readChat(openChat.row)}
            onChat={active ? undefined : async handle => { chat.open(await fetchChatRef(handle)); void navigate('/chat'); }} />
          : <ConversationPicker onSelect={row => readChat(row)} lastCall={lastCall} onOpenLast={() => setViewingEnded(true)} />)
        : <ConversationLog log={controller.transcript} />}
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

// Every page shares one control socket and one presence state, so switching pages keeps them.
function App() {
  const control = useControl();
  const { data: status } = useQuery({ queryKey: ['presence'], enabled: false, initialData: unavailablePresence, queryFn: async (): Promise<Presence> => unavailablePresence });
  // What the Status page can observe from presence alone: timers and work spans since this tab opened.
  const [tracker, setTracker] = useState(() => initialTracker(status));
  useEffect(() => { setTracker(previous => trackPresence(previous, status, Date.now())); }, [status, control.observedAt]);
  return <Routes>
    <Route path="/status" element={<Suspense fallback={null}><StatusPage tracker={tracker} feeds={control.feeds} /></Suspense>} />
    <Route path="/chat" element={<Suspense fallback={null}><ChatPage chat={control.chat} activity={control.controller.activityLog} simulated={status.source === 'fixture'} /></Suspense>} />
    <Route path="*" element={<Conversation control={control} status={status} />} />
  </Routes>;
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><BrowserRouter><App /></BrowserRouter></QueryClientProvider>);
