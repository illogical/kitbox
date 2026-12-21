import { Component, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import type { ActivityLog } from '../activity';
import { clock } from '../work-view';

// A terminal-style view of the Activity log, newest at the bottom. The presence area already
// announces what matters, so nothing here is a live region.
function Panel({ log }: { log: ActivityLog }) {
  const { lines, trimmed } = useStore(log.store);
  const scroller = useRef<HTMLOListElement>(null);
  const following = useRef(true);
  const [away, setAway] = useState(false);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [lines]);

  function onScroll() {
    const element = scroller.current!;
    following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 32;
    setAway(!following.current);
  }

  return <section className="panel-section" aria-labelledby="activity-title">
    <h2 id="activity-title" className="sr-only">Activity</h2>
    <div className="panel-bar">
      <p className="log-note">Hermes activity seen in this tab. Kept until you reload or close it; never saved.</p>
      <button className="panel-action" disabled={!lines.length} onClick={() => { log.clear(); following.current = true; setAway(false); }}>Clear</button>
    </div>
    {/* Plain text only: a step label is never markup. */}
    <ol className="terminal log-scroll" ref={scroller} onScroll={onScroll} tabIndex={0} aria-label="Activity log">
      {trimmed && <li className="log-note">Older lines were removed.</li>}
      {lines.length ? lines.map(line => <li key={line.key} data-kind={line.kind}>
        <time dateTime={new Date(line.at).toISOString()}>{clock(line.at)}</time> <span>{line.text}</span>
      </li>) : <li className="log-note">No Hermes activity seen in this tab yet.</li>}
    </ol>
    {away && <button className="log-latest" onClick={() => {
      following.current = true;
      setAway(false);
      scroller.current!.scrollTop = scroller.current!.scrollHeight;
    }}>Jump to latest</button>}
  </section>;
}

// A rendering failure must leave the call controls working.
export class ActivityPanel extends Component<{ log: ActivityLog }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render(): ReactNode {
    if (this.state.failed) return <p className="log-note">Activity is unavailable.</p>;
    return <Panel log={this.props.log} />;
  }
}
