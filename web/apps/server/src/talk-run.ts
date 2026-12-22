// Talk's own calls, as the Status page shows them. The Talk server already watches the request it
// submitted for a call (live.ts); this keeps the label-only shape of that request (steps with a
// category, a label and times, an open approval or question, and the outcome) and relays it to the
// owner's sockets. It never reads or keeps arguments, previews, results, summaries, reasoning or text,
// and it never goes through presence or the log. Everything is in memory, bounded, and gone on restart.
import { activityLabelMax, activityStepLimit } from '@kitbox/shared';
import type { StatusCategory, StatusOutcome, StatusRun, StatusStep, TalkStatusMessage } from '@kitbox/shared';

// The same allowlist as the Hermes observer plugin, so a category means one thing everywhere.
const toolCategories: Record<string, StatusCategory> = {
  read_file: 'file', search_files: 'search', web_search: 'web', web_extract: 'web',
  terminal: 'run', execute_code: 'run', patch: 'edit', write_file: 'edit',
};
export function categoryOf(name: unknown): StatusCategory {
  return typeof name === 'string' && Object.hasOwn(toolCategories, name) ? toolCategories[name]! : 'generic';
}

interface Run {
  id: string;
  startedAt: number;
  endedAt?: number;
  outcome?: StatusOutcome;
  steps: StatusStep[];
  // A step's internal key to its place in `steps`. Never leaves this module.
  open: Map<string, number>;
  attention?: { kind: 'approval' | 'clarify'; since: number };
}

export interface TalkRuns {
  begin(): string;
  step(run: string, step: { key: string; kind: 'tool' | 'agent'; label: string; category: StatusCategory }, phase: 'start' | 'end', failed?: boolean): void;
  attention(run: string, kind: 'approval' | 'clarify' | undefined): void;
  settle(run: string, outcome: StatusOutcome): void;
  // The call ended with the request unsettled: its outcome is unknown, so none is claimed.
  abandon(run: string): void;
  message(): TalkStatusMessage;
  stop(): void;
}

const coalesceMs = 150;

export function createTalkRuns(publish: (message: TalkStatusMessage) => void, clock: () => number = Date.now): TalkRuns {
  let current: Run | undefined;
  let sequence = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const project = (run: Run): StatusRun => ({
    id: run.id, startedAt: run.startedAt, source: 'talk', steps: run.steps.map(step => ({ ...step })),
    ...(run.endedAt !== undefined ? { endedAt: run.endedAt } : {}),
    ...(run.outcome ? { outcome: run.outcome } : {}),
    ...(run.attention && run.endedAt === undefined ? { attention: { ...run.attention } } : {}),
  });
  const message = (): TalkStatusMessage => ({ type: 'talk-status', now: clock(), ...(current ? { run: project(current) } : {}) });
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    publish(message());
  }
  // A burst of steps is one message. Ends of a request go out at once.
  function schedule() {
    timer ??= setTimeout(flush, coalesceMs);
  }
  const live = (id: string) => current?.id === id && current.endedAt === undefined ? current : undefined;

  return {
    begin() {
      const id = `t${++sequence}`;
      current = { id, startedAt: clock(), steps: [], open: new Map() };
      flush();
      return id;
    },
    step(id, { key, kind, label, category }, phase, failed = false) {
      const run = live(id);
      if (!run) return;
      if (phase === 'start') {
        if (run.steps.length >= activityStepLimit || run.open.has(key)) return;
        run.open.set(key, run.steps.length);
        run.steps.push({
          id: `s${run.steps.length + 1}`, category, kind, startedAt: clock(), status: 'running',
          label: label.slice(0, activityLabelMax).replace(/[\ud800-\udbff]$/, '') || 'a tool',
        });
      } else {
        const index = run.open.get(key);
        if (index === undefined) return;
        run.open.delete(key);
        const step = run.steps[index]!;
        step.status = failed ? 'failed' : 'done';
        step.endedAt = clock();
      }
      schedule();
    },
    attention(id, kind) {
      const run = live(id);
      if (!run) return;
      if (kind === undefined) delete run.attention;
      else run.attention = { kind, since: clock() };
      schedule();
    },
    settle(id, outcome) {
      const run = live(id);
      if (!run) return;
      const at = clock();
      run.endedAt = at;
      run.outcome = outcome;
      delete run.attention;
      // What was still running when the request ended did not finish on its own.
      for (const step of run.steps) {
        if (step.status !== 'running') continue;
        step.status = outcome === 'finished' ? 'done' : 'failed';
        step.endedAt = at;
      }
      run.open.clear();
      flush();
    },
    abandon(id) {
      if (!live(id)) return;
      current = undefined;
      flush();
    },
    message,
    stop() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
