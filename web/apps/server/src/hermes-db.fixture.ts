// Not a test: a stand-in for Kit's Hermes session database, with the columns the feed reads plus
// content it must never read. (The build leaves *.fixture.ts out.)
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const secret = 'SECRET-CONTENT-MARKER';

export function fakeHermes() {
  const path = join(mkdtempSync(join(tmpdir(), 'kitbox-hermes-')), 'state.db');
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT NOT NULL, title TEXT, model TEXT, parent_session_id TEXT,
      started_at REAL NOT NULL, system_prompt TEXT);
    CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT,
      tool_call_id TEXT, tool_calls TEXT, tool_name TEXT, timestamp REAL NOT NULL, finish_reason TEXT, display_kind TEXT,
      reasoning TEXT, active INTEGER NOT NULL DEFAULT 1);`);
  const session = (id: string, source: string, at: number, extra: { title?: string; parent?: string } = {}) =>
    db.prepare('INSERT INTO sessions (id, source, title, model, parent_session_id, started_at, system_prompt) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, source, extra.title ?? null, 'gpt-5.5', extra.parent ?? null, at / 1000, secret);
  const insert = (row: { session: string; role: string; at: number; content?: string; callId?: string; calls?: unknown; tool?: string; finish?: string; kind?: string }) =>
    db.prepare(`INSERT INTO messages (session_id, role, content, tool_call_id, tool_calls, tool_name, timestamp, finish_reason, display_kind, reasoning)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(row.session, row.role, row.content ?? secret, row.callId ?? null,
      row.calls === undefined ? null : JSON.stringify(row.calls), row.tool ?? null, row.at / 1000, row.finish ?? null, row.kind ?? null, secret);
  const call = (id: string, name: string, args: Record<string, unknown>) =>
    ({ id, call_id: id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
  return {
    path, db, session,
    user: (session: string, at: number) => insert({ session, role: 'user', at }),
    calls: (session: string, at: number, calls: ReturnType<typeof call>[]) => insert({ session, role: 'assistant', at, calls, finish: 'tool_calls', content: '' }),
    result: (session: string, at: number, callId: string, tool: string, content = JSON.stringify({ output: secret, exit_code: 0 })) =>
      insert({ session, role: 'tool', at, callId, tool, content }),
    reply: (session: string, at: number, extra: { finish?: string; kind?: string } = {}) =>
      insert({ session, role: 'assistant', at, finish: extra.finish ?? 'stop', ...(extra.kind ? { kind: extra.kind } : {}) }),
    call,
  };
}
