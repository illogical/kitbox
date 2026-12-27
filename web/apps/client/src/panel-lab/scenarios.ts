// Synthetic panel frames for the step-tail preview. Each scenario returns, for a time t in seconds,
// what the bridge would send: the KB4 state the panel already understands, plus the planned KB5
// detail (docs/plans/2026-12-22-panel-step-tail.md). Labels follow the plan's panel label rules
// (file names, short commands), and every value maps to a session-feed field; see `sources` in
// main.tsx. Nothing here is read from Hermes.

export type Source = 'D' | 'W' | 'C' | '-';
export type Category = 'F' | 'S' | 'B' | 'R' | 'E' | 'G' | 'H';
export type StepStatus = 'r' | 'd' | 'x' | 'q';
export interface Step { status: StepStatus; category: Category; label: string; seconds: number }

export interface Run {
  mode: 'W' | 'E'; // working, or ended within the last 20 s (failed/interrupted: while the KB4 card shows)
  source: Source; title: string; elapsed: number; total: number; helpers: number; ask: boolean; others: number;
  outcome?: 'f' | 'x' | 'i';
  steps: Step[]; // newest last, up to 4
}
export interface Idle { outcome: 'f' | 'x' | 'i'; took: number; today: number; clock: string }

export interface Frame {
  // KB4, the authority. 'W' working, 'S' standing by, 'R' reply-ready card, 'F' failed card, 'O' offline.
  state: 'W' | 'S' | 'R' | 'F' | 'O';
  active: number; // KB4 active turns
  category: Category | '-'; // KB4 category of the single running tool, as today
  card: boolean; // a dismissible KB4 card is showing
  run?: Run; // KB5 W or E
  idle?: Idle; // KB5 I
  note?: string; // lab-only caption under the panels
}

export interface Scenario { id: string; name: string; loop: number; at(t: number): Frame }

interface Planned { category: Category; label: string; length: number; fails?: boolean }

// A realistic Discord coding turn. Lengths are seconds; the turn had already run 40 s when the
// scenario starts.
const script: Planned[] = [
  { category: 'F', label: 'Read kitbox/AGENTS.md', length: 1 },
  { category: 'S', label: 'Search for KB4', length: 2 },
  { category: 'F', label: 'Read panel.c', length: 1 },
  { category: 'R', label: 'Run git status -sb', length: 1 },
  { category: 'E', label: 'Edit panel.c', length: 3 },
  { category: 'R', label: 'Run make test', length: 12 },
  { category: 'F', label: 'Read link.test.mjs', length: 1 },
  { category: 'E', label: 'Edit link.mjs', length: 2 },
  { category: 'R', label: 'Run node --test firmware/host/link.test.mjs', length: 7 },
];
const before = 40;
const lead = 8; // start a few steps in, so the tail is full from the first second

function progress(plan: Planned[], t: number) {
  const steps: Step[] = [];
  let at = 0;
  for (const item of plan) {
    if (t < at) break;
    const done = t >= at + item.length;
    steps.push({ status: done ? (item.fails ? 'x' : 'd') : 'r', category: item.category, label: item.label, seconds: done ? item.length : t - at });
    at += item.length + 0.4;
  }
  return steps;
}

const title = 'Panel step tail for KitBox';

export const scenarios: Scenario[] = [
  {
    id: 'working', name: 'Working', loop: 25,
    at(t) {
      const steps = progress(script, t + lead);
      const current = steps.at(-1)!;
      return {
        state: 'W', active: 1, category: current.category, card: false,
        run: { mode: 'W', source: 'D', title, elapsed: before + t, total: 12 + steps.length, helpers: 0, ask: false, others: 0, steps: steps.slice(-4) },
        note: 'A Discord turn: steps start, settle in place and scroll up. The newest step is at the bottom.',
      };
    },
  },
  {
    id: 'question', name: 'Question', loop: 60,
    at(t) {
      const steps: Step[] = [
        { status: 'd', category: 'F', label: 'Read backup.sh', seconds: 1 },
        { status: 'd', category: 'R', label: 'Run restic snapshots', seconds: 4 },
        { status: 'd', category: 'S', label: 'Search for retention', seconds: 1 },
        { status: 'q', category: 'G', label: 'Ask you a question', seconds: 30 + t },
      ];
      return {
        state: 'W', active: 1, category: 'G', card: false,
        run: { mode: 'W', source: 'W', title: 'Tidy the nightly backup', elapsed: 95 + t, total: 9, helpers: 0, ask: true, others: 0, steps },
        note: 'Kit called clarify in Hermes Web and is waiting for an answer. Approvals are not covered (they need the observer prompts feature).',
      };
    },
  },
  {
    id: 'failed', name: 'Failed step', loop: 60,
    at() {
      const steps: Step[] = [
        { status: 'd', category: 'E', label: 'Edit panel.c', seconds: 3 },
        { status: 'x', category: 'R', label: 'Run make test', seconds: 14 },
        { status: 'd', category: 'F', label: 'Read meter_test.c', seconds: 1 },
        { status: 'x', category: 'R', label: 'Run make test', seconds: 13 },
      ];
      return {
        state: 'F', active: 0, category: '-', card: true,
        run: { mode: 'E', source: 'D', title, elapsed: 130, total: 17, helpers: 0, ask: false, others: 0, outcome: 'x', steps },
        note: 'The turn failed. The KB4 failure card keeps Dismiss; the tail shows which step failed while the card is up.',
      };
    },
  },
  {
    id: 'finished', name: 'Finished, then idle', loop: 30,
    at(t) {
      if (t < 20) {
        const steps = progress(script, 99).slice(-4);
        return {
          state: 'R', active: 0, category: '-', card: true,
          run: { mode: 'E', source: 'D', title, elapsed: 64, total: 21, helpers: 0, ask: false, others: 0, outcome: 'f', steps },
          note: `Finished ${Math.floor(t)} s ago. The finished tail and Reply ready last at most 20 s from the real finish, then the idle summary returns.`,
        };
      }
      return {
        state: 'S', active: 0, category: '-', card: false,
        idle: { outcome: 'f', took: 64, today: 9, clock: '4:12 PM' },
        note: 'Past 20 s: back to the home screen with the idle summary.',
      };
    },
  },
  {
    id: 'idle', name: 'Idle', loop: 60,
    at() {
      return {
        state: 'S', active: 0, category: '-', card: false,
        idle: { outcome: 'f', took: 64, today: 9, clock: '4:12 PM' },
        note: 'Standing by. The summary is history in neutral grey, never a success cue.',
      };
    },
  },
  {
    id: 'parallel', name: 'Two chats', loop: 25,
    at(t) {
      const steps = progress(script, t + lead).slice(-3);
      const helper: Step = { status: t < 18 ? 'r' : 'd', category: 'H', label: 'Start a helper', seconds: Math.min(18, t) };
      return {
        state: 'W', active: 2, category: '-', card: false,
        run: { mode: 'W', source: 'D', title, elapsed: before + t, total: 12 + steps.length, helpers: helper.status === 'r' ? 1 : 0, ask: false, others: 1, steps: [...steps, helper].slice(-4) },
        note: 'Two chats are running (one is a cron job). The panel follows the chat that changed most recently and counts the other.',
      };
    },
  },
  {
    id: 'offline', name: 'Offline', loop: 60,
    at() {
      return { state: 'O', active: 0, category: '-', card: false, note: 'No frames for 4 s: everything clears, exactly as today.' };
    },
  },
];
