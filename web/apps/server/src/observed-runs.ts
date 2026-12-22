// S2 on the Talk server: turns the bridge's per-turn detail (relative ages, opaque lanes, tool
// categories and counts) into runs with absolute times, and keeps a bounded day log of ended turns.
// Nothing here names a chat or a tool's arguments, because the bridge never sends them. The result
// goes to the owner's sockets as an `observed-status` message, never into presence or the log.
// Until the bridge sends `detail` nothing is published at all.
import { activityStepLimit, hermesTimeZone } from '@kitbox/shared';
import type { BridgeDetail, ObservedStatusMessage, StatusCategory, StatusHistoryTurn, StatusOutcome, StatusRun, StatusStep } from '@kitbox/shared';

const caption: Record<StatusCategory, string> = {
  file: 'Reading a file', search: 'Searching files', web: 'Using the web', run: 'Running a tool', edit: 'Editing a file', generic: 'Using a tool',
};
const listedMs = 20_000;
const historyLimit = 300;
const dayKey = (at: number) => new Date(at).toLocaleDateString('en-CA', { timeZone: hermesTimeZone });

interface Lane {
  id: string;
  startedAt: number;
  steps: Map<number, StatusStep>;
  counts: Partial<Record<StatusCategory, number>>;
  attention?: { kind: 'approval' | 'clarify'; since: number };
}
interface Ended { run: StatusRun; turn: StatusHistoryTurn }

export interface ObservedRuns {
  // One poll of the bridge: its detail, or undefined when it sent none or could not be read.
  ingest(detail: BridgeDetail | undefined): void;
  message(): ObservedStatusMessage | undefined;
}

export function createObservedRuns(publish: (message: ObservedStatusMessage) => void, clock: () => number = Date.now): ObservedRuns {
  const lanes = new Map<string, Lane>();
  const ended = new Map<string, Ended>();
  const history: StatusHistoryTurn[] = [];
  let supported = false;
  let lastSent = '';

  const stepsOf = (lane: Lane) => [...lane.steps.values()].sort((a, b) => a.startedAt - b.startedAt).slice(-activityStepLimit);
  const runOf = (lane: Lane): StatusRun => ({
    id: lane.id, startedAt: lane.startedAt, steps: stepsOf(lane),
    ...(lane.attention ? { attention: lane.attention } : {}),
  });

  function message(): ObservedStatusMessage | undefined {
    if (!supported) return undefined;
    const now = clock();
    const runs = [...lanes.values()].map(runOf);
    const recent = [...ended.values()].filter(item => now - item.run.endedAt! < listedMs).map(item => item.run);
    const latest = [...ended.values()].at(-1)?.run;
    const today = history.filter(turn => dayKey(turn.endedAt) === dayKey(now));
    return { type: 'observed-status', now, runs: [...runs, ...recent].slice(-32), ...(latest ? { lastRun: latest } : {}), history: today };
  }
  function publishIfChanged() {
    const next = message();
    if (!next) return;
    // The server's clock moves every call; only the content decides whether clients need it.
    const signature = JSON.stringify({ ...next, now: 0 });
    if (signature === lastSent) return;
    lastSent = signature;
    publish(next);
  }

  function settle(lane: Lane | undefined, outcome: StatusOutcome, endedAt: number, took: number | undefined, counts: Lane['counts'], id: string) {
    const startedAt = lane?.startedAt ?? (took !== undefined ? endedAt - took * 1000 : endedAt);
    const steps = lane ? stepsOf(lane).map(step => step.status === 'running'
      ? { ...step, status: outcome === 'finished' ? 'done' as const : 'failed' as const, endedAt } : step) : [];
    const run: StatusRun = { id, startedAt, endedAt, outcome, steps };
    const total = Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0);
    ended.set(id, { run, turn: { startedAt, endedAt, outcome, steps: total, categories: { ...counts } } });
    history.push(ended.get(id)!.turn);
    if (history.length > historyLimit) history.shift();
    // Bounded: the newest few ended runs are all the page lists.
    while (ended.size > 24) ended.delete(ended.keys().next().value!);
  }

  return {
    ingest(detail) {
      const at = clock();
      if (!detail) {
        // The bridge sent nothing usable: what was running may have settled unseen, so none of it is claimed.
        lanes.clear();
        if (supported) publishIfChanged();
        return;
      }
      supported = true;
      const present = new Set<string>();
      for (const turn of detail.turns) {
        const id = `l${turn.lane}`;
        present.add(id);
        if (ended.has(id)) continue;
        let lane = lanes.get(id);
        if (!lane) {
          if (lanes.size >= 32) continue;
          lane = { id, startedAt: at - turn.age * 1000, steps: new Map(), counts: {} };
          lanes.set(id, lane);
        }
        lane.counts = turn.counts;
        for (const tool of turn.tools) {
          const existing = lane.steps.get(tool.n);
          const startedAt = at - tool.age * 1000;
          if (!existing) {
            if (lane.steps.size >= activityStepLimit) continue;
            lane.steps.set(tool.n, {
              id: `${id}-${tool.n}`, category: tool.category, label: caption[tool.category], startedAt,
              ...(tool.took !== undefined ? { endedAt: startedAt + tool.took * 1000, status: 'done' as const } : { status: 'running' as const }),
            });
          } else if (existing.status === 'running' && tool.took !== undefined) {
            lane.steps.set(tool.n, { ...existing, status: 'done', endedAt: existing.startedAt + tool.took * 1000 });
          }
        }
        // A tool that fell out of the bridge's short list without an end was not seen finishing.
        const listed = new Set(turn.tools.map(tool => tool.n));
        for (const [n, step] of lane.steps) {
          if (step.status === 'running' && !listed.has(n)) lane.steps.set(n, { ...step, status: 'done', endedAt: at });
        }
        if (turn.prompt) lane.attention = { kind: turn.prompt.kind, since: at - turn.prompt.age * 1000 };
        else delete lane.attention;
      }
      for (const outcome of detail.outcomes) {
        const id = `l${outcome.lane}`;
        if (ended.has(id)) continue;
        const lane = lanes.get(id);
        lanes.delete(id);
        settle(lane, outcome.outcome, at - outcome.ended * 1000, outcome.took, lane?.counts ?? outcome.counts, id);
      }
      // A lane that left the list with no outcome has an unknown end. Nothing is claimed for it.
      for (const id of [...lanes.keys()]) if (!present.has(id)) lanes.delete(id);
      publishIfChanged();
    },
    message,
  };
}
