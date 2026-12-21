// The header both pages share: the KitBox mark, the Talk | Status switch and the Settings gear.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Link } from 'react-router';
import { Settings } from 'lucide-react';
import { blocksNavigation, inCallHint, statusBlocked } from '../nav';
import type { CallPhaseName } from '../nav';

export function AppHeader({ page, phase = 'idle', settingsOpen, onSettings, gear, children }: {
  page: 'talk' | 'status'; phase?: CallPhaseName; settingsOpen: boolean; onSettings: () => void;
  gear?: RefObject<HTMLButtonElement | null>; children?: ReactNode;
}) {
  const blocked = statusBlocked(phase);
  const [hint, setHint] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (!blocked) setHint(false); }, [blocked]);
  return <header className="app-header">
    <h1><svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M3 3h6v26H3zM12 12h6v8h-6zM20 3h8l-7 8h-8zM13 21h8l7 8h-8z"/>
    </svg><span className="brand">KitBox</span></h1>
    <nav className="page-switch" aria-label="Pages">
      <Link to="/" aria-current={page === 'talk' ? 'page' : undefined}>Talk</Link>
      <Link to="/status" aria-current={page === 'status' ? 'page' : undefined} aria-disabled={blocked || undefined}
        aria-describedby={blocked ? 'status-blocked' : undefined}
        onClick={event => {
          if (!blocksNavigation(event, phase)) return;
          event.preventDefault();
          setHint(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setHint(false), 4000);
        }}>Status</Link>
      {blocked && <span id="status-blocked" className="nav-hint" data-shown={hint || undefined} role={hint ? 'status' : undefined}>{inCallHint}</span>}
    </nav>
    <div className="header-actions">
      {children}
      <button ref={gear} className="gear" aria-label="Settings" aria-expanded={settingsOpen} aria-controls="side-panel" onClick={onSettings}>
        <Settings aria-hidden="true" />
      </button>
    </div>
  </header>;
}
