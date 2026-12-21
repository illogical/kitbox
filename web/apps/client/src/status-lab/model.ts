// Draft data shapes for the Status dashboard, by tier. Tier 0 is the real Presence contract; the
// others are proposals for the bridge projection (1), the owner-path Hermes RPC channel (2) and a
// future viewer attachment (3). Everything here is synthetic.
import type { Presence } from '@kitbox/shared';

export type Tier = 0 | 1 | 2 | 3;
export const tierNames: Record<Tier, string> = {
  0: 'Today: presence only',
  1: '+ Bridge: steps, timers, attention',
  2: '+ Hermes RPC: chats, helpers, model, Codex plan',
  3: '+ Viewer spike: every label, context',
};
export const tierNeeds: Record<Exclude<Tier, 0>, string> = { 1: 'needs bridge', 2: 'needs Hermes RPC', 3: 'needs viewer' };

export type Category = 'file' | 'search' | 'web' | 'run' | 'edit' | 'generic' | 'agent';
export const categoryCaption: Record<Category, string> = {
  file: 'Reading a file', search: 'Searching files', web: 'Using the web', run: 'Running a tool',
  edit: 'Editing a file', generic: 'Using a tool', agent: 'Helper agent',
};
export type Source = 'web' | 'discord' | 'cron' | 'talk' | 'desktop';
export const sourceName: Record<Source, string> = { web: 'Hermes Web', discord: 'Discord', cron: 'Cron', talk: 'Talk', desktop: 'Desktop' };
export type Outcome = 'finished' | 'failed' | 'interrupted';
export type StepStatus = 'running' | 'done' | 'failed';

export interface Step {
  id: string;
  category: Category;
  // The real label where the tier allows it, else the category caption.
  label: string;
  startedAt: number;
  endedAt?: number;
  status: StepStatus;
}
export interface Helper {
  id: string;
  goal: string;
  status: StepStatus;
  startedAt: number;
  endedAt?: number;
  tools?: number; // tier 3
  lastTool?: string; // tier 3
}
// Context fill comes from `session.usage`, which needs an attached session: Talk's own calls, or a
// future viewer attachment. Speed and cache hit are deliberately not modelled (see the plan's gaps).
export interface Usage { contextPct: number; tokensIn: number }
export interface PlanWindow { label: '5-hour' | 'Weekly'; usedPct: number; resetsAt: number }
export interface Run {
  id: string;
  title?: string; // tier 2
  source?: Source; // tier 2
  model?: string; // tier 2 (session.active_list)
  startedAt: number;
  endedAt?: number;
  outcome?: Outcome;
  steps: Step[]; // tier 1 (labels improve at 2 for Talk, 3 for all)
  helpers: Helper[]; // tier 2
  attention?: { kind: 'approval' | 'clarify'; since: number }; // tier 1
  usage?: Usage; // tier 3
}
export interface HistoryTurn {
  startedAt: number;
  endedAt: number;
  outcome: Outcome;
  title?: string;
  source?: Source;
  steps: number;
  categories: Partial<Record<Category, number>>;
}

export interface Snapshot {
  now: number;
  tier: Tier;
  presence: Presence;
  // When the page last received a fresh presence snapshot.
  observedAt?: number;
  // Tier 0 has no turn ages: the page can only time from when it first saw work.
  workingSince?: number;
  runs: Run[]; // active and just-ended (tier 1+)
  // The most recent ended turn with its steps, kept as dim history while idle (tier 1+). The server
  // keeps it bounded in memory: timings and categories only, labels only where the tier allows.
  lastRun?: Run;
  cue?: { endedAt: number; tookMs: number; title?: string }; // at most 20 s after the actual completion
  notice?: { outcome: Exclude<Outcome, 'finished'>; at: number; title?: string };
  history: HistoryTurn[]; // today; tier 1 for timing and outcome, titles at 2
  // ChatGPT Codex plan windows Hermes already fetches (model.options usage rows), tier 2.
  plan?: { name: string; windows: PlanWindow[] };
  background: number; // background processes, tier 2
  link: { observer: Presence['connection']; feed: Presence['feed']; panel: 'usb' | 'wifi' | 'offline' };
  agent: { name: string; monogram: string; hue: number };
}

export const activeRuns = (s: Snapshot) => s.runs.filter(run => run.endedAt === undefined);
export const currentStep = (run: Run) => [...run.steps].reverse().find(step => step.status === 'running');
export const elapsed = (from: number, to: number) => {
  const total = Math.max(0, Math.floor((to - from) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
export const tookPhrase = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} seconds` : `${elapsed(0, ms)} minutes`;
};
// The headline state as the plan defines it; attention outranks working.
export type Headline = 'working' | 'attention' | 'finished' | 'notice' | 'standing_by' | 'connecting' | 'unknown';
export function headline(s: Snapshot): Headline {
  const p = s.presence;
  if (p.feed === 'unavailable' || p.connection === 'none' || p.state === 'unknown') return 'unknown';
  if (p.state === 'initializing') return 'connecting';
  if (s.tier >= 1 && activeRuns(s).some(run => run.attention)) return 'attention';
  if (p.state === 'working') return 'working';
  if (p.state === 'finished') return 'finished';
  if (p.state === 'notice' || p.state === 'failed' || p.state === 'interrupted') return 'notice';
  return 'standing_by';
}
export const headlineText: Record<Headline, string> = {
  working: 'Working', attention: 'Needs you', finished: 'Finished', notice: 'Activity ended',
  standing_by: 'Standing by', connecting: 'Connecting', unknown: 'Presence unavailable',
};
