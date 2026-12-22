// The Hermes session feed: what every chat is doing (Discord, Hermes Web, cron, Talk), for the
// owner's Status page. Hermes writes each tool call to its session database before running it, and
// each result after, so a read-only reader sees steps as they start.
//
// - Read-only. It never writes, never patches Hermes and holds no long read: each poll is one short
//   query. If the database's columns aren't the ones this reader knows, it stops and Status falls
//   back to presence.
// - No content leaves SQLite. The queries select only roles, times, tool names, an error flag and a
//   few label inputs (a path, a command's first line, a search pattern), each cut short.
// - What it builds goes to the owner-authenticated sockets as `hermes-status`, never to presence,
//   never to the log.
import { DatabaseSync } from 'node:sqlite';
import { activityStepLimit, hermesTimeZone } from '@kitbox/shared';
import type {
  HermesStatusMessage, Presence, StatusCategory, StatusHelper, StatusHistoryTurn, StatusOutcome, StatusRun, StatusSource, StatusStep,
} from '@kitbox/shared';

// ─── Rows, as the reader hands them over ─────────────────────────────────────────────────────────
export interface CallInput { id: string; name: string; path?: string; command?: string; query?: string; pattern?: string; skill?: string; url?: string; tasks?: number }
export interface MessageRow {
  id: number; session: string; role: string; at: number; // ms
  finish?: string; kind?: string; callId?: string; failed?: boolean; calls?: CallInput[];
}
export interface SessionRow { id: string; source?: string; title?: string; model?: string; parent?: string }

// ─── Labels ──────────────────────────────────────────────────────────────────────────────────────
const categories: Record<string, StatusCategory> = {
  read_file: 'file', skill_view: 'file', search_files: 'search', session_search: 'search', tool_search: 'search',
  web_search: 'web', web_extract: 'web', browser_navigate: 'web', terminal: 'run', execute_code: 'run', process: 'run',
  write_file: 'edit', patch: 'edit', skill_manage: 'edit', memory: 'edit', todo: 'edit',
};
export const categoryOf = (name: string): StatusCategory => Object.hasOwn(categories, name) ? categories[name]! : 'generic';

const clean = (value: string | undefined) => value?.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() || undefined;
function cut(text: string, max = 60) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
function shortPath(path: string) {
  const home = path.replace(/^\/home\/[^/]+\//, '~/').replace(/^\/Users\/[^/]+\//, '~/');
  if (home.length <= 44) return home;
  const parts = home.split('/').filter(Boolean);
  return `…/${parts.slice(-2).join('/')}`;
}
function host(url: string) {
  try { return new URL(url).host || undefined; } catch { return undefined; }
}

export function stepLabel(call: CallInput): string {
  const path = clean(call.path), command = clean(call.command?.split('\n')[0]), query = clean(call.query), pattern = clean(call.pattern);
  const label = (() => {
    switch (call.name) {
      case 'read_file': return path ? `Read ${shortPath(path)}` : 'Read a file';
      case 'write_file': return path ? `Write ${shortPath(path)}` : 'Write a file';
      case 'patch': return path ? `Edit ${shortPath(path)}` : 'Edit files';
      case 'search_files': return pattern ? `Search for ${pattern}` : 'Search files';
      case 'terminal': return command ? `Run ${command}` : 'Run a command';
      case 'execute_code': return 'Run code';
      case 'web_search': return query ? `Search the web: ${query}` : 'Search the web';
      case 'web_extract': { const site = call.url && host(call.url); return site ? `Read ${site}` : 'Read a web page'; }
      case 'skill_view': return clean(call.skill) ? `Open skill ${clean(call.skill)}` : 'Open a skill';
      case 'skill_manage': return 'Update skills';
      case 'session_search': return 'Search past chats';
      case 'tool_search': return 'Find tools';
      case 'clarify': return 'Ask you a question';
      case 'memory': return 'Update memory';
      case 'todo': return 'Update the plan';
      case 'delegate_task': return call.tasks && call.tasks > 1 ? `Start ${call.tasks} helpers` : 'Start a helper';
      default: {
        const words = /^[a-z][a-z0-9_]{0,40}$/.test(call.name) ? call.name.replace(/_/g, ' ') : 'use a tool';
        return words[0]!.toUpperCase() + words.slice(1);
      }
    }
  })();
  return cut(label);
}

// Hermes's session sources, as the Status page names them. Anything else shows no source rather
// than a guess (Talk's own chats and desktop chats share the `local` source).
const sources: Record<string, StatusSource> = { discord: 'discord', cron: 'cron', gui: 'web', webapp: 'web' };

// ─── Turns ───────────────────────────────────────────────────────────────────────────────────────
interface Step { id: string; callId: string; name: string; label: string; category: StatusCategory; startedAt: number; endedAt?: number; failed?: boolean }
interface Turn {
  key: string; session: string; startedAt: number; lastAt: number;
  steps: Step[]; total: number; counts: Partial<Record<StatusCategory, number>>;
  endedAt?: number; outcome?: StatusOutcome;
}

const listedMs = 20_000; // an ended turn stays listed this long, so its steps settle on screen
const staleMs = 30 * 60_000; // an open turn with no row for this long is not claimed as running
const quietMs = 15_000; // …nor one that presence says is over, after this long without a row
const historyLimit = 300;
const dayKey = (at: number) => new Date(at).toLocaleDateString('en-CA', { timeZone: hermesTimeZone });

export interface SessionTracker {
  ingest(rows: MessageRow[]): void;
  describe(sessions: SessionRow[]): void;
  // Sessions whose source, title or model the tracker still needs, or whose title may change.
  wanted(): string[];
  message(now: number, quiet: boolean): HermesStatusMessage;
}

export function createSessionTracker(): SessionTracker {
  const open = new Map<string, Turn>(); // by session
  const ended: Turn[] = []; // today's, oldest first
  const info = new Map<string, SessionRow>();
  let sequence = 0;

  function finish(turn: Turn, at: number, outcome: StatusOutcome) {
    turn.endedAt = at;
    turn.outcome = outcome;
    for (const step of turn.steps) if (step.endedAt === undefined) { step.endedAt = at; if (outcome !== 'finished') step.failed = true; }
    open.delete(turn.session);
    ended.push(turn);
    const today = dayKey(at);
    while (ended.length > historyLimit || (ended[0] && dayKey(ended[0].endedAt!) !== today)) ended.shift();
  }
  function begin(session: string, at: number): Turn {
    const turn: Turn = { key: `h${++sequence}`, session, startedAt: at, lastAt: at, steps: [], total: 0, counts: {} };
    open.set(session, turn);
    return turn;
  }

  function ingest(rows: MessageRow[]) {
    for (const row of rows) {
      let turn = open.get(row.session);
      if (row.role === 'user') {
        // A message that arrives while the turn runs (a steer, a queued note) belongs to it.
        if (!turn) turn = begin(row.session, row.at);
        turn.lastAt = Math.max(turn.lastAt, row.at);
        continue;
      }
      if (row.role === 'assistant' && row.calls?.length) {
        turn ??= begin(row.session, row.at);
        turn.lastAt = Math.max(turn.lastAt, row.at);
        for (const call of row.calls) {
          const category = categoryOf(call.name);
          turn.steps.push({ id: `${turn.key}s${turn.total}`, callId: call.id, name: call.name, label: stepLabel(call), category, startedAt: row.at });
          turn.total++;
          if (call.name !== 'delegate_task') turn.counts[category] = (turn.counts[category] ?? 0) + 1;
          if (turn.steps.length > activityStepLimit) turn.steps.shift();
        }
        continue;
      }
      if (row.role === 'tool') {
        if (!turn) continue;
        turn.lastAt = Math.max(turn.lastAt, row.at);
        const step = turn.steps.find(item => item.callId === row.callId && item.endedAt === undefined);
        if (step) { step.endedAt = row.at; step.failed = row.failed === true; }
        continue;
      }
      if (row.role === 'assistant') {
        if (row.kind === 'hidden' || !turn) continue;
        finish(turn, row.at, row.kind === 'failed_turn' ? 'failed' : row.finish === 'interrupted' ? 'interrupted' : 'finished');
      }
    }
  }

  const isChild = (session: string) => info.get(session)?.source === 'subagent' || info.get(session)?.parent !== undefined;

  function helpersOf(turn: Turn, now: number): StatusHelper[] {
    const until = turn.endedAt ?? now;
    const children = new Set([...info.values()].filter(row => row.parent === turn.session).map(row => row.id));
    const runs = [...[...open.values()].filter(item => children.has(item.session)), ...ended.filter(item => children.has(item.session))]
      .filter(item => item.startedAt >= turn.startedAt - 1000 && item.startedAt <= until);
    return runs.slice(-20).map(item => ({
      id: item.key, goal: cut(clean(info.get(item.session)?.title) ?? 'Helper', 160),
      status: item.endedAt === undefined ? 'running' : item.outcome === 'finished' ? 'done' : 'failed',
      startedAt: item.startedAt, ...(item.endedAt !== undefined ? { endedAt: item.endedAt } : {}),
    }));
  }

  function runOf(turn: Turn, now: number): StatusRun {
    const session = info.get(turn.session);
    const source = session?.source && Object.hasOwn(sources, session.source) ? sources[session.source] : undefined;
    const title = clean(session?.title), model = clean(session?.model);
    const steps: StatusStep[] = turn.steps.map(step => ({
      id: step.id, category: step.category, label: step.label, startedAt: step.startedAt,
      ...(step.endedAt !== undefined ? { endedAt: step.endedAt } : {}),
      status: step.endedAt === undefined ? 'running' : step.failed ? 'failed' : 'done',
      ...(step.name === 'delegate_task' ? { kind: 'agent' as const } : {}),
    }));
    const helpers = helpersOf(turn, now);
    return {
      id: turn.key, startedAt: turn.startedAt, steps,
      ...(title ? { title: cut(title, 160) } : {}), ...(source ? { source } : {}), ...(model ? { model: cut(model) } : {}),
      ...(helpers.length ? { helpers } : {}),
      ...(turn.endedAt !== undefined ? { endedAt: turn.endedAt, outcome: turn.outcome! } : {}),
    };
  }

  return {
    ingest,
    describe(sessions) { for (const row of sessions) info.set(row.id, row); },
    wanted() {
      // Every session not yet described (so helpers are known as helpers), plus the open and most
      // recent ones again, because Hermes titles a chat after its first turn.
      const unknown = ended.map(turn => turn.session).filter(session => !info.has(session));
      return [...new Set([...unknown, ...open.keys(), ...ended.slice(-40).map(turn => turn.session)])].slice(0, 500);
    },
    message(now, quiet) {
      // An open turn is claimed only while something says it is still going.
      const running = [...open.values()].filter(turn => now - turn.lastAt < staleMs && !(quiet && now - turn.lastAt > quietMs));
      const top = (turn: Turn) => !isChild(turn.session);
      const today = dayKey(now);
      const done = ended.filter(turn => top(turn) && dayKey(turn.endedAt!) === today);
      const recent = done.filter(turn => now - turn.endedAt! < listedMs);
      const latest = done.at(-1);
      return {
        type: 'hermes-status', now,
        runs: [...running.filter(top), ...recent].sort((a, b) => a.startedAt - b.startedAt).slice(-32).map(turn => runOf(turn, now)),
        ...(latest ? { lastRun: runOf(latest, now) } : {}),
        history: done.map(turn => {
          const session = info.get(turn.session);
          const source = session?.source && Object.hasOwn(sources, session.source) ? sources[session.source] : undefined;
          const title = clean(session?.title);
          return {
            startedAt: turn.startedAt, endedAt: turn.endedAt!, outcome: turn.outcome!, steps: Math.min(turn.total, 10_000), categories: turn.counts,
            ...(title ? { title: cut(title, 160) } : {}), ...(source ? { source } : {}),
          } satisfies StatusHistoryTurn;
        }),
      };
    },
  };
}

// ─── The database ────────────────────────────────────────────────────────────────────────────────
const required = {
  sessions: ['id', 'source', 'title', 'model', 'parent_session_id'],
  messages: ['id', 'session_id', 'role', 'content', 'tool_call_id', 'tool_calls', 'timestamp', 'finish_reason', 'display_kind', 'active'],
};

// One label input per key, each cut to 200 characters inside SQLite. `arguments` is JSON text.
const argument = (path: string) => `substr(json_extract(json_extract(j.value, '$.function.arguments'), '${path}'), 1, 200)`;
const rowsQuery = `
  SELECT m.id, m.session_id AS session, m.role, m.timestamp AS at, m.finish_reason AS finish, m.display_kind AS kind,
    m.tool_call_id AS callId,
    CASE WHEN m.role = 'tool' AND json_valid(m.content) THEN
      (json_extract(m.content, '$.error') IS NOT NULL
       OR (json_type(m.content, '$.exit_code') = 'integer' AND json_extract(m.content, '$.exit_code') != 0))
    END AS failed,
    CASE WHEN m.tool_calls IS NOT NULL AND json_valid(m.tool_calls) THEN (
      SELECT json_group_array(json_object(
        'id', coalesce(json_extract(j.value, '$.id'), json_extract(j.value, '$.call_id')),
        'name', substr(json_extract(j.value, '$.function.name'), 1, 60),
        'path', coalesce(${argument('$.path')}, ${argument('$.file_path')}),
        'command', ${argument('$.command')}, 'query', ${argument('$.query')}, 'pattern', ${argument('$.pattern')},
        'skill', ${argument('$.name')}, 'url', coalesce(${argument('$.urls[0]')}, ${argument('$.url')}),
        'tasks', CASE WHEN json_valid(json_extract(j.value, '$.function.arguments'))
          THEN json_array_length(json_extract(j.value, '$.function.arguments'), '$.tasks') END))
      FROM json_each(m.tool_calls) j
      WHERE json_valid(json_extract(j.value, '$.function.arguments')) OR json_extract(j.value, '$.function.arguments') IS NULL)
    END AS calls
  FROM messages m
  WHERE m.id > ? AND m.timestamp >= ? AND m.active = 1 AND m.role IN ('user', 'assistant', 'tool')
  ORDER BY m.id LIMIT 2000`;

export interface SessionDatabase {
  rows(afterId: number, since: number): MessageRow[];
  sessions(ids: string[]): SessionRow[];
  close(): void;
}

// Opens Kit's session database read-only, or returns undefined when its columns aren't the ones
// this reader knows (a Hermes update changed them).
export function openSessionDatabase(path: string): SessionDatabase | undefined {
  const db = new DatabaseSync(path, { readOnly: true, timeout: 200 });
  for (const [table, columns] of Object.entries(required)) {
    const have = new Set((db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as { name: string }[]).map(row => row.name));
    if (!columns.every(column => have.has(column))) { db.close(); return undefined; }
  }
  const rowsStatement = db.prepare(rowsQuery);
  const text = (value: unknown) => typeof value === 'string' && value ? value : undefined;
  return {
    rows(afterId, since) {
      return (rowsStatement.all(afterId, since / 1000) as Record<string, unknown>[]).map(row => {
        let calls: CallInput[] | undefined;
        if (typeof row.calls === 'string') {
          const parsed = JSON.parse(row.calls) as Record<string, unknown>[];
          calls = parsed.filter(call => text(call.id) && text(call.name)).map(call => ({
            id: call.id as string, name: call.name as string,
            ...Object.fromEntries((['path', 'command', 'query', 'pattern', 'skill', 'url'] as const).flatMap(key => text(call[key]) ? [[key, call[key]]] : [])),
            ...(typeof call.tasks === 'number' ? { tasks: call.tasks } : {}),
          }));
        }
        return {
          id: Number(row.id), session: String(row.session), role: String(row.role), at: Math.round(Number(row.at) * 1000),
          ...(text(row.finish) ? { finish: row.finish as string } : {}), ...(text(row.kind) ? { kind: row.kind as string } : {}),
          ...(text(row.callId) ? { callId: row.callId as string } : {}), ...(row.failed === 1 ? { failed: true } : {}),
          ...(calls ? { calls } : {}),
        };
      });
    },
    sessions(ids) {
      if (!ids.length) return [];
      const marks = ids.map(() => '?').join(',');
      return (db.prepare(`SELECT id, source, substr(title, 1, 200) AS title, substr(model, 1, 80) AS model, parent_session_id AS parent
        FROM sessions WHERE id IN (${marks})`).all(...ids) as Record<string, unknown>[]).map(row => ({
        id: String(row.id), ...(text(row.source) ? { source: row.source as string } : {}), ...(text(row.title) ? { title: row.title as string } : {}),
        ...(text(row.model) ? { model: row.model as string } : {}), ...(text(row.parent) ? { parent: row.parent as string } : {}),
      }));
    },
    close() { db.close(); },
  };
}

// ─── The poller ──────────────────────────────────────────────────────────────────────────────────
export interface SessionFeed { message(): HermesStatusMessage | undefined; stop(): void }

export function createSessionFeed(options: {
  path: string;
  publish: (message: HermesStatusMessage) => void;
  watching: () => boolean; // an owner socket is open
  presence: () => Presence;
  log?: (text: string) => void;
  clock?: () => number;
  intervalMs?: number;
  open?: (path: string) => SessionDatabase | undefined;
}): SessionFeed {
  const { path, publish, watching, presence, log = () => {}, clock = Date.now, intervalMs = 500, open = openSessionDatabase } = options;
  let db: SessionDatabase | undefined;
  let tracker: SessionTracker | undefined;
  let cursor = 0;
  let lastSent = '';
  let latest: HermesStatusMessage | undefined;
  let retryAt = 0;
  let stopped = false;
  let warned = false;

  const easternMidnight = (now: number) => {
    const day = dayKey(now);
    let at = now - 26 * 3_600_000;
    while (dayKey(at) !== day) at += 15 * 60_000;
    return at;
  };
  const quiet = () => { const p = presence(); return p.connection !== 'none' && p.state !== 'unknown' && p.active === 0; };

  function reset() {
    db?.close();
    db = undefined; tracker = undefined; cursor = 0; latest = undefined; lastSent = '';
  }

  function tick() {
    if (stopped || !watching()) return;
    const now = clock();
    try {
      if (!db) {
        if (now < retryAt) return;
        db = open(path);
        if (!db) {
          retryAt = now + 60_000;
          if (!warned) log('Hermes session feed paused: the session database has columns this reader does not know.');
          warned = true;
          return;
        }
        tracker = createSessionTracker();
        cursor = 0;
      }
      const since = easternMidnight(now) - 2 * 3_600_000;
      for (let batch = 0; batch < 20; batch++) {
        const rows = db.rows(cursor, since);
        if (!rows.length) break;
        cursor = rows.at(-1)!.id;
        tracker!.ingest(rows);
        if (rows.length < 2000) break;
      }
      tracker!.describe(db.sessions(tracker!.wanted()));
      latest = tracker!.message(now, quiet());
      const signature = JSON.stringify({ ...latest, now: 0 });
      if (signature !== lastSent) { lastSent = signature; publish(latest); }
      warned = false;
    } catch (error) {
      if (!warned) log(`Hermes session feed paused: ${error instanceof Error && 'code' in error ? String(error.code) : 'read failed'}.`);
      warned = true;
      reset();
      retryAt = now + 5000;
    }
  }

  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return {
    message() { return watching() && latest ? { ...latest, now: clock() } : undefined; },
    stop() { stopped = true; clearInterval(timer); reset(); },
  };
}
