// Wording for Hermes work shown during a call. Display only; nothing here is stored or sent.
import type { Work, WorkOutcome } from './transcript';

export function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

// Wall-clock start, and the settle time once the request ends. Display only.
export function workTimes(work: Work) {
  const parts = [`Started ${clock(work.startedAt)}`];
  if (work.outcome && work.endedAt !== undefined) parts.push(`Finished ${clock(work.endedAt)}`);
  return parts.join(' · ');
}

const outcomes: Record<WorkOutcome, string> = { done: 'done', failed: 'failed', cancelled: 'cancelled' };
export const stepCount = (count: number) => `${count} ${count === 1 ? 'step' : 'steps'}`;

// The grouped row's heading: live while the request runs, a short outcome line once it settles.
export function workHeading(work: Work, now: number) {
  if (!work.outcome) return `Kit is working · ${elapsed(now - work.startedAt)}`;
  const parts = [`Worked ${elapsed((work.endedAt ?? now) - work.startedAt)}`];
  if (work.steps.length) parts.push(stepCount(work.steps.length));
  parts.push(outcomes[work.outcome]);
  return parts.join(' · ');
}

// Status above Start and End: the voice and Hermes are two separate facts.
export function workStatus(startedAt: number | undefined, now: number) {
  if (startedAt === undefined) return undefined;
  return { work: `Kit is working · ${elapsed(now - startedAt)}`, voice: 'You can keep talking.' };
}

// While a request runs the voice is not waiting on it. GPT-Live reports "thinking" for the delegated
// request, but the voice stays ready to listen.
export const voiceLabel = (label: string, working: boolean) => working && label === 'Thinking' ? 'Listening' : label;
