// KitBox panel preview: step-tail concepts for the 480 × 480 Waveshare panel, on synthetic frames.
// Dev-only (served by vite.lab.config.ts on 17118), never built into Talk, and it reads nothing from
// Hermes, the bridge or the device. See docs/plans/2026-12-22-panel-step-tail.md.
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { concepts, type Concept } from './concepts';
import { loadFonts, phaseStep } from './draw';
import { scenarios } from './scenarios';
import './lab.css';

const param = (name: string) => new URLSearchParams(location.search).get(name);

const sizes = [
  { id: 'real', name: 'About real size', scale: 0.76, hint: 'On a 13-inch MacBook Air, the panel\'s 72 mm wide screen is about 364 CSS pixels.' },
  { id: '1x', name: '480 px', scale: 1, hint: 'One panel pixel per CSS pixel.' },
  { id: 'big', name: 'Zoomed', scale: 1.5, hint: 'Panel pixels enlarged 1.5×, to check the detail.' },
] as const;

function Panel({ concept, scenarioId, time, scale }: { concept: Concept; scenarioId: string; time: number; scale: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const phase = useRef(0);
  const last = useRef(time);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    const scenario = scenarios.find(item => item.id === scenarioId)!;
    const frame = scenario.at(time % scenario.loop);
    // panel.c advances the phase every 50 ms; keep the same speed.
    const ticks = Math.max(0, Math.min(40, (time - last.current) / 0.05));
    phase.current = (phase.current + ticks * phaseStep(frame.state === 'W')) % (Math.PI * 2);
    last.current = time;
    concept.draw(ctx, frame, phase.current, time);
  }, [concept, scenarioId, time]);
  return (
    <figure className="panel">
      <figcaption><strong>{concept.name}</strong><span>{concept.summary}</span></figcaption>
      <div className="bezel" style={{ width: 480 * scale + 28, height: 480 * scale + 28 }}>
        <canvas ref={ref} width={480} height={480} style={{ width: 480 * scale, height: 480 * scale, imageRendering: scale > 1 ? 'pixelated' : 'auto' }} />
      </div>
    </figure>
  );
}

function Lab() {
  const [ready, setReady] = useState(false);
  const [scenarioId, setScenarioId] = useState(() => scenarios.find(item => item.id === param('s'))?.id ?? 'working');
  const [view, setView] = useState(() => param('c') ?? 'all');
  const [size, setSize] = useState(() => sizes.find(item => item.id === param('size'))?.id ?? 'real');
  const [playing, setPlaying] = useState(param('pause') === null);
  const [time, setTime] = useState(() => Number(param('t') ?? 0) || 0);
  const scenario = scenarios.find(item => item.id === scenarioId)!;

  useEffect(() => { void loadFonts().then(() => setReady(true)); }, []);
  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.set('s', scenarioId);
    url.searchParams.set('c', view);
    url.searchParams.set('size', size);
    history.replaceState(null, '', url);
  }, [scenarioId, view, size]);
  useEffect(() => {
    if (!playing) return;
    let frame = 0, previous = performance.now();
    const step = (now: number) => {
      setTime(value => value + (now - previous) / 1000);
      previous = now;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const scale = sizes.find(item => item.id === size)!.scale;
  const shown = view === 'all' ? concepts : concepts.filter(item => item.id === view);
  const local = time % scenario.loop;
  const frame = scenario.at(local);

  return (
    <main>
      <header>
        <h1>KitBox panel preview <span>step tail concepts · synthetic data · nothing reaches the device</span></h1>
        <nav aria-label="Scenario">
          {scenarios.map(item => (
            <button key={item.id} aria-pressed={item.id === scenarioId} onClick={() => { setScenarioId(item.id); setTime(0); }}>{item.name}</button>
          ))}
        </nav>
        <nav aria-label="Concept">
          <button aria-pressed={view === 'all'} onClick={() => setView('all')}>Compare all</button>
          {concepts.map(item => <button key={item.id} aria-pressed={view === item.id} onClick={() => setView(item.id)}>{item.name}</button>)}
        </nav>
        <nav aria-label="Size">
          {sizes.map(item => <button key={item.id} title={item.hint} aria-pressed={item.id === size} onClick={() => setSize(item.id)}>{item.name}</button>)}
          <button onClick={() => setPlaying(value => !value)}>{playing ? 'Pause' : 'Play'}</button>
          <label className="scrub">
            <input type="range" min={0} max={scenario.loop} step={0.1} value={local} aria-label="Time in scenario"
              onChange={event => { setPlaying(false); setTime(Number(event.target.value)); }} />
            <span>{local.toFixed(1)} s</span>
          </label>
        </nav>
        <p className="note">{frame.note}</p>
      </header>
      {ready ? (
        <section className="grid">
          {shown.map(concept => <Panel key={concept.id} concept={concept} scenarioId={scenarioId} time={time} scale={scale} />)}
        </section>
      ) : <p>Loading the panel fonts…</p>}
      <details className="sources">
        <summary>Where each item would come from</summary>
        <table>
          <thead><tr><th>On the panel</th><th>Source</th><th>Status</th></tr></thead>
          <tbody>
            <tr><td>Working, Standing by, Offline, Reply ready, Turn failed, Dismiss</td><td>KB4 from the Hermes observer (as today)</td><td>Live today</td></tr>
            <tr><td>Step labels, start and end times</td><td><code>state.db</code> messages: tool call names and arguments, tool results (same reader as Talk's Tools terminal)</td><td>Live in Talk; panel labels (file names, masked commands) not built</td></tr>
            <tr><td>Failed step (red)</td><td>Tool result with an error or a non-zero exit code</td><td>Live in Talk</td></tr>
            <tr><td>Source badge and title</td><td><code>sessions.source</code> and <code>sessions.title</code></td><td>Discord confirmed; Hermes Web assumed to be <code>gui</code>; Talk's own chats have no source</td></tr>
            <tr><td>Kit has a question</td><td>A <code>clarify</code> call with no result yet</td><td>Not checked live</td></tr>
            <tr><td>Approval waiting</td><td>Needs the observer <code>prompts</code> feature and a gateway restart</td><td>Not in this version</td></tr>
            <tr><td>Helpers running, +1 other chat</td><td>Child sessions (<code>parent_session_id</code>) and other open turns</td><td>Live in Talk; helper titles not checked</td></tr>
            <tr><td>Last turn, took, today</td><td>The tracker's history since Eastern midnight</td><td>Live on /status</td></tr>
            <tr><td>Icons</td><td>Only LVGL's built-in symbols (no magnifier, so search uses an eye)</td><td>Available in firmware fonts</td></tr>
            <tr><td>Montserrat 14 and 16</td><td>Must be added to the firmware build</td><td>Costs a little flash</td></tr>
          </tbody>
        </table>
      </details>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Lab /></StrictMode>);
