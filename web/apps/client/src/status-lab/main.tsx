// KitBox Status lab: four dashboard concepts (Orbit retired 2026-12-21) on synthetic data. Dev-only; never built into Talk.
import { StrictMode, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChevronDown, ChevronUp, Pause, Play, RotateCcw } from 'lucide-react';
import type { Tier } from './model';
import { tierNames } from './model';
import { scripts, seedHistory, snapshotAt } from './scenarios';
import { concepts } from './concepts';
import './lab.css';

function param(name: string, fallback: string) {
  return new URLSearchParams(location.search).get(name) ?? fallback;
}

function Lab() {
  const [concept, setConcept] = useState(() => Math.min(concepts.length, Math.max(1, Number(param('c', '1')) || 1)));
  const [scenario, setScenario] = useState(() => scripts.find(item => item.id === param('s', 'tour'))?.id ?? 'tour');
  const [tier, setTier] = useState<Tier>(() => Math.min(3, Math.max(0, Number(param('t', '3')))) as Tier);
  const [speed, setSpeed] = useState(() => Number(param('speed', '1')) || 1);
  const [playing, setPlaying] = useState(param('pause', '') === '');
  const [levels, setLevels] = useState(param('levels', '') !== '');
  const [bar, setBar] = useState(param('bar', '1') !== '0');
  const [t, setT] = useState(() => Number(param('at', '0')) || 0);
  const script = scripts.find(item => item.id === scenario)!;
  // Wall time of t = 0: a representative 4:12 PM today, so every concept has a day of history to show.
  const epoch = useMemo(() => { const at = new Date(); at.setHours(16, 12, 0, 0); return at.getTime(); }, [scenario]);
  const seed = useMemo(() => seedHistory(epoch), [epoch]);
  const last = useRef(performance.now());

  useEffect(() => {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({ c: concept, s: scenario, t: tier, speed })) url.searchParams.set(key, String(value));
    for (const key of ['at', 'pause', 'levels', 'bar']) url.searchParams.delete(key);
    window.history.replaceState(null, '', url);
  }, [concept, scenario, tier, speed]);

  useEffect(() => {
    if (!playing) return;
    last.current = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const dt = (now - last.current) / 1000;
      last.current = now;
      setT(value => (value + dt * speed) % script.length);
    }, 250);
    return () => clearInterval(timer);
  }, [playing, speed, script.length]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
      if (new RegExp(`^[1-${concepts.length}]$`).test(event.key)) setConcept(Number(event.key));
      else if (event.key === ' ') { event.preventDefault(); setPlaying(value => !value); }
      else if (event.key === 'ArrowRight') setT(value => Math.min(script.length - .01, value + 5));
      else if (event.key === 'ArrowLeft') setT(value => Math.max(0, value - 5));
      else if (event.key === 'h') setBar(value => !value);
      else if (event.key === 'l') setLevels(value => !value);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [script.length]);

  const snapshot = snapshotAt(script, t, tier, epoch, seed);
  const Concept = concepts[concept - 1]!.view;
  return (
    <div className="lab" data-levels={levels || undefined}>
      <Concept snapshot={snapshot} />
      <nav className="lab-bar" data-open={bar || undefined} aria-label="Lab controls">
        <button className="lab-fold" onClick={() => setBar(value => !value)} aria-label={bar ? 'Hide controls' : 'Show controls'}>
          {bar ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          {!bar && <span>{concept} · {concepts[concept - 1]!.name}</span>}
        </button>
        {bar && <>
          <div className="lab-seg" role="radiogroup" aria-label="Concept">
            {concepts.map((item, index) => (
              <button key={item.name} role="radio" aria-checked={concept === index + 1} onClick={() => setConcept(index + 1)} title={item.blurb}>
                <b>{index + 1}</b> {item.name}
              </button>
            ))}
          </div>
          <label>Scenario
            <select value={scenario} onChange={event => { setScenario(event.target.value); setT(0); }}>
              {scripts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label>Data
            <select value={tier} onChange={event => setTier(Number(event.target.value) as Tier)}>
              {([0, 1, 2, 3] as Tier[]).map(value => <option key={value} value={value}>{value} · {tierNames[value]}</option>)}
            </select>
          </label>
          <label>Speed
            <select value={speed} onChange={event => setSpeed(Number(event.target.value))}>
              {[.5, 1, 2, 4].map(value => <option key={value} value={value}>×{value}</option>)}
            </select>
          </label>
          <button className="lab-icon" onClick={() => setPlaying(value => !value)} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button className="lab-icon" onClick={() => setT(0)} aria-label="Restart"><RotateCcw size={16} /></button>
          <input className="lab-scrub" type="range" min={0} max={script.length} step={.5} value={t} aria-label="Scenario time"
            onChange={event => setT(Number(event.target.value))} />
          <span className="lab-t num">{Math.floor(t)}s/{script.length}</span>
          <button className="lab-chipbtn" aria-pressed={levels} onClick={() => setLevels(value => !value)} title="Show the information hierarchy (L)">Levels</button>
          <p className="lab-blurb">{concepts[concept - 1]!.blurb} <em>· {script.blurb}</em></p>
        </>}
      </nav>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Lab /></StrictMode>);
