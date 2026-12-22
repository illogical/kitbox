// /status: what Kit is doing, in the theme this device chose. It never touches the microphone and
// never shows conversation text. Live data is presence plus what the owner's socket relays: the
// label-only steps of Talk's own calls now, the bridge's per-turn detail after S2.
import { Suspense, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { X } from 'lucide-react';
import { statusFixtureTierSchema, statusScenarioSchema, statusViewSchema } from '@kitbox/shared';
import { AppHeader } from '../components/app-header';
import { SettingsContent } from '../components/settings-panel';
import { themeOverride, useSetting } from '../settings';
import type { PresenceTracker, StatusView } from './model';
import type { StatusFeeds } from './feeds';
import { liveView } from './model';
import { themeViews } from './themes';
import { useWakeLock } from './wake-lock';
import './status.css';

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

// Simulation only: ?scenario=<id>[&tier=0-2][&at=<seconds>] plays the lab's scenarios from the
// simulation server, which never offers them in live modes. Without at it plays in real time.
function useFixture(search: string, simulated: boolean): StatusView | undefined {
  const params = new URLSearchParams(search);
  const scenario = statusScenarioSchema.safeParse(params.get('scenario'));
  const tier = statusFixtureTierSchema.safeParse(params.get('tier') ?? 2);
  const live = params.get('live') === '1' ? '1' : '';
  const at = params.get('at');
  const fixed = at !== null && /^\d{1,4}(\.\d)?$/.test(at) ? Number(at) : undefined;
  const key = scenario.success && simulated ? `${scenario.data}:${tier.success ? tier.data : 2}:${fixed ?? ''}:${live}` : undefined;
  const [view, setView] = useState<{ key: string; view: StatusView }>();
  useEffect(() => {
    if (!key) return;
    const [name, level] = key.split(':');
    const started = performance.now();
    const abort = new AbortController();
    async function load() {
      const seconds = fixed ?? (performance.now() - started) / 1000;
      try {
        const response = await fetch(`/api/status/fixture?scenario=${name}&tier=${level}&at=${seconds.toFixed(1)}${live ? '&live=1' : ''}`, { cache: 'no-store', signal: abort.signal });
        if (!response.ok) return;
        const parsed = statusViewSchema.safeParse(await response.json());
        if (parsed.success && !abort.signal.aborted) setView({ key: key!, view: parsed.data });
      } catch { /* the live view stays */ }
    }
    void load();
    const timer = fixed === undefined ? setInterval(load, 1000) : undefined;
    return () => { abort.abort(); clearInterval(timer); };
  }, [key, fixed, live]);
  return key && view?.key === key ? view.view : undefined;
}

export default function StatusPage({ tracker, feeds }: { tracker: PresenceTracker; feeds: StatusFeeds }) {
  const now = useNow();
  const location = useLocation();
  const navigate = useNavigate();
  const [saved] = useSetting('statusTheme');
  const [keepAwake] = useSetting('keepAwake');
  const override = themeOverride(location.search);
  const theme = override ?? saved;
  const fixture = useFixture(location.search, tracker.presence.source === 'fixture');
  const view = fixture ?? liveView(tracker, now, feeds);
  const wake = useWakeLock(keepAwake);
  const [panelOpen, setPanelOpen] = useState(false);
  const gear = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.title;
    document.title = 'KitBox Status';
    return () => { document.title = before; };
  }, []);
  // A saved choice replaces a one-load ?theme= override.
  function clearOverride() {
    if (!override) return;
    const params = new URLSearchParams(location.search);
    params.delete('theme');
    const query = params.toString();
    void navigate({ pathname: '/status', search: query ? `?${query}` : '' }, { replace: true });
  }
  function close() {
    setPanelOpen(false);
    gear.current?.focus();
  }
  const Theme = themeViews[theme];
  const simulated = view.presence.source === 'fixture';
  return <main className="status-page" data-panel={panelOpen ? 'open' : undefined} data-theme={theme}>
    <AppHeader page="status" settingsOpen={panelOpen} onSettings={() => panelOpen ? close() : setPanelOpen(true)} gear={gear}>
      {simulated && <span className="sim-chip">{fixture ? 'Simulated data' : 'Simulation'}</span>}
    </AppHeader>
    <div className="status-body" data-testid="status-body">
      <Suspense fallback={<div className="status-fallback" />}>
        <Theme view={view} />
      </Suspense>
    </div>
    {panelOpen && <aside id="side-panel" className="log settings-panel" aria-label="Settings"
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}>
      <div className="panel-bar">
        <h2 className="panel-title">Settings</h2>
        <button className="panel-action close" aria-label="Close settings" onClick={close}><X size={18} aria-hidden="true" /></button>
      </div>
      <SettingsContent page="status" override={override} onTheme={clearOverride} wake={wake} />
    </aside>}
  </main>;
}
