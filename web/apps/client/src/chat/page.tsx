// /chat: turn-based work with Kit. Write, think, add more, review, send. One conversation, one status line
// and one message box, at every size.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { ChevronDown, SquarePen, SquareTerminal, X } from 'lucide-react';
import type { ActivityLog } from '../activity';
import { AppHeader } from '../components/app-header';
import { SettingsContent } from '../components/settings-panel';
import { TerminalPanel } from '../components/terminal-panel';
import { useMedia } from '../layout';
import { elapsed } from '../status/model';
import { isWorking } from './client';
import type { ChatClient } from './client';
import { Composer } from './composer';
import { DictationStatus, useDictation } from './dictation/view';
import { useWakeLock } from '../status/wake-lock';
import { ChatLog } from './log';
import { workingPhrase } from './phrases';
import { doneCueMs, statusLine } from './model';
import type { StatusAction } from './model';
import { ChatPicker, sourceNames } from './picker';
import { PromptCard } from './prompt-card';
import '../status/status.css';
import './chat.css';

const actionNames: Record<StatusAction, string> = { retry: 'Retry', edit: 'Edit', reopen: 'Try again' };

// An on-screen keyboard covers the page rather than resizing it, so the page fits itself to what is left.
function useKeyboardRoom(page: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const visible = window.visualViewport;
    if (!visible) return;
    function fit() {
      const main = page.current;
      if (!main) return;
      const covered = visible!.scale < 1.05 && window.innerHeight - visible!.height > 90;
      main.style.height = covered ? `${visible!.height}px` : '';
      main.style.translate = covered ? `0 ${visible!.offsetTop}px` : '';
      main.toggleAttribute('data-keyboard', covered);
    }
    fit();
    visible.addEventListener('resize', fit);
    visible.addEventListener('scroll', fit);
    return () => { visible.removeEventListener('resize', fit); visible.removeEventListener('scroll', fit); };
  }, [page]);
}

export default function ChatPage({ chat, activity, simulated }: { chat: ChatClient; activity: ActivityLog; simulated: boolean }) {
  const { connected } = useStore(chat.store);
  const view = useStore(chat.store, state => state.views[state.current]!);
  const page = useRef<HTMLElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLButtonElement>(null);
  const toolsToggle = useRef<HTMLButtonElement>(null);
  const wide = useMedia('(min-width: 1100px)');
  const phone = useMedia('(max-width: 699.98px), (max-height: 540px)');
  const coarse = useMedia('(pointer: coarse)');
  const [panel, setPanel] = useState<'settings' | 'tools'>();
  const [expanded, setExpanded] = useState(false);
  const [picking, setPicking] = useState(false);
  const cameFrom = useRef('');
  const dictation = useDictation(chat);
  const recording = !!dictation && dictation.state.capture !== 'off';
  useWakeLock(true, recording);
  useKeyboardRoom(page);
  useLayoutEffect(() => chat.enter(), [chat]);
  useEffect(() => {
    const before = document.title;
    document.title = 'KitBox Chat';
    const keep = () => chat.keepDraft();
    window.addEventListener('pagehide', keep);
    return () => { document.title = before; keep(); window.removeEventListener('pagehide', keep); };
  }, [chat]);
  const shownPanel = panel === 'tools' && !wide ? undefined : panel;

  // The clock runs only while something on the page is counting.
  const working = isWorking(view);
  const [now, setNow] = useState(() => Date.now());
  const cue = view.turn?.stage === 'done' && view.turn.endedAt !== undefined && Date.now() + view.skew - view.turn.endedAt < doneCueMs + 1000;
  useEffect(() => {
    setNow(Date.now());
    if (!working && !cue && !recording) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [working, cue, view.turn, recording]);
  const line = statusLine(view, connected, now);
  const act = (action: StatusAction) => action === 'retry' ? chat.retry() : action === 'edit' ? chat.edit() : chat.reopen();

  function openPicker() {
    if (picking) return closePicker();
    cameFrom.current = chat.store.getState().current;
    setExpanded(false);
    setPicking(true);
  }
  function closePicker() {
    setPicking(false);
    // Ready to type, except where that would raise a touch keyboard.
    const box = page.current?.querySelector<HTMLTextAreaElement>('.composer textarea');
    (coarse || !box || chat.view.readOnly ? title.current : box)?.focus({ preventScroll: true });
  }
  function startNew() { setPicking(false); setExpanded(false); chat.fresh(); }
  function closePanel() { (shownPanel === 'tools' ? toolsToggle : gear).current?.focus(); setPanel(undefined); }

  return <main ref={page} className="status-page chat-page" data-panel={shownPanel ? 'open' : undefined}>
    <AppHeader page="chat" settingsOpen={shownPanel === 'settings'} onSettings={() => shownPanel === 'settings' ? closePanel() : setPanel('settings')} gear={gear}
      lead={simulated && <span className="sim-chip">Simulation</span>}
      corner={<>
        {wide ? <button ref={toolsToggle} className="panel-toggle" aria-label={shownPanel === 'tools' ? 'Hide Tools' : 'Show Tools'} aria-expanded={shownPanel === 'tools'}
          onClick={() => setPanel(shownPanel === 'tools' ? undefined : 'tools')}><SquareTerminal aria-hidden="true" /></button> : <span className="corner-slot" aria-hidden="true" />}
        <button className="panel-toggle" aria-label="New chat" onClick={startNew}><SquarePen aria-hidden="true" /></button>
      </>} />
    <div className="chat-work" data-expanded={expanded || undefined}>
      <button type="button" ref={title} className="chat-title" aria-expanded={picking} aria-controls="chat-picker" onClick={openPicker}>
        <span className="sr-only">Conversations. Now open: </span><b>{view.title}</b>
        {view.ref && view.status === 'ready' && <span className="source" data-source={view.source}>{sourceNames[view.source]}</span>}
        <ChevronDown size={17} aria-hidden="true" />
      </button>
      <div className="chat-body" data-picking={picking || undefined}>
        {picking && <ChatPicker current={view.ref} working={working ? view.ref : undefined} full={phone} coarse={coarse} onView={ref => chat.open(ref)} onClose={closePicker} onNew={startNew}
          onCancel={() => { if (chat.store.getState().current !== cameFrom.current) chat.show(cameFrom.current); closePicker(); }} />}
        <ChatLog view={view} now={now + view.skew} hidden={expanded || (picking && phone)} empty={view.ref ? <p className="chat-note">No text messages in this chat.</p> : <div className="chat-empty">
          <h2>What are we working on?</h2>
          <p>Kit works through each message in full, and keeps going if you leave this page.</p>
          <button type="button" onClick={openPicker}>Open an earlier chat</button>
        </div>} />
      </div>
      {/* Always here, so the rows below keep their places. */}
      <div className="prompt-slot"><PromptCard chat={chat} view={view} connected={connected} now={now + view.skew} /></div>
      {dictation && (recording || dictation.state.queue) ? <DictationStatus dictation={dictation} now={now} /> : <div className="chat-status" data-stage={line.stage}>
        {['opening', 'sending', 'waiting', 'working', 'replying', 'reconnecting'].includes(line.stage) ? <span className="spin" aria-hidden="true" /> : line.text && <i className="dot" aria-hidden="true" />}
        {/* A screen reader hears that Kit is working once, not every new bit of nonsense. */}
        <span className="status-text" role="status">{line.stage === 'working' && line.since !== undefined
          ? <><span className="sr-only">{line.text}</span><span aria-hidden="true">{workingPhrase(line.since, now)}</span></> : line.text}</span>
        {line.detail && <span className="status-detail">{line.detail}</span>}
        {line.since !== undefined && <span className="num status-clock">{elapsed(line.since, now)}</span>}
        {line.actions?.map(action => <button key={action} type="button" onClick={() => act(action)}>{actionNames[action]}</button>)}
      </div>}
      <Composer chat={chat} view={view} connected={connected} expanded={expanded} onExpand={setExpanded} coarse={coarse} dictation={dictation} />
    </div>
    {shownPanel && <aside id="side-panel" className={`log settings-panel${shownPanel === 'tools' ? ' tools-panel' : ''}`} aria-label={shownPanel === 'tools' ? 'Tools' : 'Settings'}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closePanel(); } }}>
      {shownPanel === 'settings' ? <>
        <div className="panel-bar"><h2 className="panel-title">Settings</h2>
          <button className="panel-action close" aria-label="Close settings" onClick={closePanel}><X size={18} aria-hidden="true" /></button></div>
        <SettingsContent page="chat" />
      </> : <><div className="panel-space" /><TerminalPanel log={activity} /></>}
    </aside>}
  </main>;
}
