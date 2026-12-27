// The header every page shares: the KitBox mark, the Talk | Chat | Status switch and the Settings gear.
// The switch is centred on the page and the gear sits in a fixed top-right cluster with Talk's panel
// toggles, so none of them move when a panel opens or closes, or between the pages.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Link } from 'react-router';
import { Settings } from 'lucide-react';
import { blocksNavigation, inCallHint, leavingBlocked } from '../nav';
import type { CallPhaseName } from '../nav';

export function AppHeader({ page, phase = 'idle', settingsOpen, onSettings, gear, lead, corner }: {
  page: 'talk' | 'chat' | 'status'; phase?: CallPhaseName; settingsOpen: boolean; onSettings: () => void;
  gear?: RefObject<HTMLButtonElement | null>;
  // Beside the mark (simulation controls); and after the gear (Talk's two panel toggles).
  lead?: ReactNode; corner?: ReactNode;
}) {
  const blocked = leavingBlocked(phase);
  const [hint, setHint] = useState<'Chat' | 'Status'>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (!blocked) setHint(undefined); }, [blocked]);
  return <header className="app-header">
    <h1><svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M3 3h6v26H3zM12 12h6v8h-6zM20 3h8l-7 8h-8zM13 21h8l7 8h-8z"/>
    </svg><span className="brand">KitBox</span></h1>
    {lead}
    <nav className="page-switch" aria-label="Pages">
      <Link to="/" aria-current={page === 'talk' ? 'page' : undefined}>Talk</Link>
      {(['Chat', 'Status'] as const).map(name => <Link key={name} to={`/${name.toLowerCase()}`} aria-current={page === name.toLowerCase() ? 'page' : undefined}
        aria-disabled={blocked || undefined} aria-describedby={blocked ? `${name}-blocked` : undefined}
        onClick={event => {
          if (!blocksNavigation(event, phase)) return;
          event.preventDefault();
          setHint(name);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setHint(undefined), 4000);
        }}>{name}</Link>)}
      {blocked && (['Chat', 'Status'] as const).map(name => <span key={name} id={`${name}-blocked`} className="nav-hint" data-shown={hint === name || undefined}
        role={hint === name ? 'status' : undefined}>{inCallHint(name)}</span>)}
    </nav>
    <div className="corner">
      <button ref={gear} className="gear" aria-label="Settings" aria-expanded={settingsOpen} aria-controls="side-panel" onClick={onSettings}>
        <Settings aria-hidden="true" />
      </button>
      {/* Status has no panel toggles; their slots stay so the gear is where Talk has it. */}
      {corner ?? <><span className="corner-slot" aria-hidden="true" /><span className="corner-slot" aria-hidden="true" /></>}
    </div>
  </header>;
}
