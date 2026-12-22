// Wording for Hermes work shown during a call. Display only; nothing here is stored or sent.
import { activityLabelMax, activityStepLimit, easternTime } from '@kitbox/shared';
import type { Work, WorkOutcome, WorkStep } from './transcript';

export function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// Eastern time with seconds, for the log. The zone is never printed.
export const clock = (ms: number) => easternTime(ms, true);

// How long a request took, in words: "23 seconds", "1 second", "2:40 minutes".
export function took(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  return `${elapsed(ms)} minutes`;
}

// Wall-clock start, and the settle time once the request ends. Display only.
export function workTimes(work: Work) {
  const parts = [`Started ${clock(work.startedAt)}`];
  if (work.outcome && work.endedAt !== undefined) parts.push(`Finished ${clock(work.endedAt)}`);
  return parts.join(' · ');
}

const outcomes: Record<WorkOutcome, string> = { done: 'done', failed: 'failed', cancelled: 'cancelled' };
export const stepCount = (count: number) => `${count} ${count === 1 ? 'step' : 'steps'}`;

// The grouped row's heading: live while the request runs, a short outcome line once it settles.
// callEnded: the call closed while the request still ran, so how it ended is unknown here.
export function workHeading(work: Work, now: number, callEnded?: number) {
  if (!work.outcome && callEnded !== undefined) return [`Still working when the call ended · ${elapsed(callEnded - work.startedAt)}`,
    work.steps.length ? stepCount(work.steps.length) : '', 'result in Hermes Web'].filter(Boolean).join(' · ');
  if (!work.outcome) return `Kit is working · ${elapsed(now - work.startedAt)}`;
  const parts = [`Worked ${elapsed((work.endedAt ?? now) - work.startedAt)}`];
  if (work.steps.length) parts.push(stepCount(work.steps.length));
  parts.push(outcomes[work.outcome]);
  return parts.join(' · ');
}

// This call's request, summarized for the status above Start and End. It is kept apart from the
// call text, which may be turned off, and it is bounded like the log's row.
export interface WorkSummary {
  requestId: string; startedAt: number; endedAt?: number; outcome?: WorkOutcome; steps: WorkStep[];
  // More steps started than the log keeps.
  capped: boolean;
}

// A finished request is shown for at most this long, as for every completion cue.
export const finishCueMs = 20_000;

export const startWork = (requestId: string, at: number): WorkSummary => ({ requestId, startedAt: at, steps: [], capped: false });

// A step label as the log keeps it, never splitting a surrogate pair.
export const stepLabel = (label: string) => label.slice(0, activityLabelMax).replace(/[\ud800-\udbff]$/, '');

export function stepWork(work: WorkSummary, kind: WorkStep['kind'], label: string, phase: 'start' | 'end'): WorkSummary {
  if (work.outcome) return work;
  label = stepLabel(label);
  if (phase === 'start') {
    if (work.steps.length >= activityStepLimit) return work.capped ? work : { ...work, capped: true };
    return { ...work, steps: [...work.steps, { kind, label, done: false }] };
  }
  const open = work.steps.findLastIndex(step => !step.done && step.kind === kind && step.label === label);
  return open < 0 ? work : { ...work, steps: work.steps.with(open, { ...work.steps[open]!, done: true }) };
}

export function settleWork(work: WorkSummary, outcome: WorkOutcome, at: number): WorkSummary {
  if (work.outcome) return work;
  return { ...work, outcome, endedAt: at, steps: work.steps.map(step => ({ ...step, done: true })) };
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

// "3 tool calls · 1 helper", or empty when Hermes reported no steps.
export function stepCounts(work: WorkSummary) {
  return stepCountParts(work).join(' · ');
}

function stepCountParts(work: WorkSummary) {
  const tools = work.steps.filter(step => step.kind === 'tool').length;
  const agents = work.steps.length - tools;
  const more = work.capped ? '+' : '';
  return [tools && `${tools}${more} ${tools === 1 && !more ? 'tool call' : 'tool calls'}`, agents && plural(agents, 'helper', 'helpers')]
    .filter((part): part is string => !!part);
}

// Shown in the green line after "Kit is working" and before Hermes reports a first step. They are
// light flair, never a claim about what Hermes is doing, so none names a step or a tool.
export const quietPhrases = ['Warming up', 'Making moves', 'Preparing chaos', 'Taking a short breath', 'Realizing the possibilities'];
const quietSeconds = 3;
export const quietPhrase = (ms: number) =>
  quietPhrases[Math.floor(Math.max(0, ms) / 1000 / quietSeconds) % quietPhrases.length]!;

export type StatusTone = 'work' | 'problem';
export interface HermesStatus {
  headline: string;
  // Spoken once when it changes; never carries the ticking clock.
  spoken: string;
  detail: string;
  // Short phrases, each kept on one line when the accent wraps.
  accent: string[];
  tone: StatusTone;
}

// What the area above Start and End says about this call's request.
export function hermesStatus(work: WorkSummary, now: number): HermesStatus {
  const counts = stepCountParts(work);
  if (!work.outcome) {
    const current = work.steps.findLast(step => !step.done);
    const quiet = work.steps.length === 0 && !work.capped;
    return {
      headline: `Kit is working · ${elapsed(now - work.startedAt)}`,
      spoken: 'Kit is working',
      detail: `Started at ${easternTime(work.startedAt)}`,
      accent: [...(current ? [`Now: ${current.label}`] : []), ...(quiet ? [quietPhrase(now - work.startedAt)] : []), ...counts],
      tone: 'work',
    };
  }
  const end = work.endedAt ?? now;
  const duration = `Took ${took(end - work.startedAt)}`;
  if (work.outcome === 'done') {
    return { headline: 'Kit finished', spoken: 'Kit finished', detail: `Finished at ${easternTime(end)} · ${duration}`, accent: counts, tone: 'work' };
  }
  const failed = work.outcome === 'failed';
  return {
    headline: failed ? 'Kit’s request failed' : 'Request cancelled',
    spoken: failed ? 'Kit’s request failed' : 'Request cancelled',
    detail: `Stopped at ${easternTime(end)} · ${duration}`,
    accent: [...(failed ? ['Check Hermes Web for details'] : []), ...counts],
    tone: 'problem',
  };
}

// While a request runs the voice is not waiting on it. GPT-Live reports "thinking" for the delegated
// request, but the voice stays ready to listen.
export const voiceLabel = (label: string, working: boolean) => working && label === 'Thinking' ? 'Listening' : label;
