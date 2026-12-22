import { afterEach, describe, expect, it, vi } from 'vitest';
import { hermesStatusMessageSchema } from '@kitbox/shared';
import type { HermesStatusMessage, Presence } from '@kitbox/shared';
import { createSessionFeed, createSessionTracker, openSessionDatabase, stepLabel } from './hermes-sessions.js';
import { fakeHermes, secret } from './hermes-db.fixture.js';

const at = Date.UTC(2026, 11, 21, 21, 12); // 4:12 PM Eastern
const read = (hermes: ReturnType<typeof fakeHermes>, now = at + 60_000, quiet = false) => {
  const db = openSessionDatabase(hermes.path)!;
  const tracker = createSessionTracker();
  tracker.ingest(db.rows(0, at - 3_600_000));
  tracker.describe(db.sessions(tracker.wanted()));
  db.close();
  return hermesStatusMessageSchema.parse(tracker.message(now, quiet));
};

describe('the Hermes session feed', () => {
  it('turns a Discord turn into a run with live labelled steps, its title and source', () => {
    const hermes = fakeHermes();
    hermes.session('d1', 'discord', at, { title: 'Dashboard demo' });
    hermes.user('d1', at);
    hermes.calls('d1', at + 2000, [hermes.call('c1', 'read_file', { path: '/home/someone/dev/kitbox-demo/notes.txt' })]);
    hermes.result('d1', at + 2100, 'c1', 'read_file');
    hermes.calls('d1', at + 3000, [hermes.call('c2', 'terminal', { command: 'sleep 10\necho done', timeout: 30 })]);
    const message = read(hermes, at + 5000);
    expect(message.runs).toHaveLength(1);
    const [run] = message.runs;
    expect(run).toMatchObject({ title: 'Dashboard demo', source: 'discord', model: 'gpt-5.5', startedAt: at });
    expect(run!.endedAt).toBeUndefined();
    expect(run!.steps.map(step => [step.label, step.category, step.status])).toEqual([
      ['Read ~/dev/kitbox-demo/notes.txt', 'file', 'done'],
      ['Run sleep 10', 'run', 'running'],
    ]);
    expect(JSON.stringify(message)).not.toContain(secret);
  });

  it('settles finished, failed and interrupted turns into today’s history, with failed steps', () => {
    const hermes = fakeHermes();
    hermes.session('a', 'discord', at);
    hermes.user('a', at);
    hermes.calls('a', at + 1000, [hermes.call('e1', 'read_file', { path: 'missing.txt' })]);
    hermes.result('a', at + 1100, 'e1', 'read_file', JSON.stringify({ error: 'File not found' }));
    hermes.calls('a', at + 2000, [hermes.call('e2', 'terminal', { command: 'false' })]);
    hermes.result('a', at + 2500, 'e2', 'terminal', JSON.stringify({ output: '', exit_code: 1 }));
    hermes.reply('a', at + 3000);
    hermes.user('a', at + 10_000);
    hermes.calls('a', at + 11_000, [hermes.call('l1', 'terminal', { command: 'sleep 60' })]);
    hermes.reply('a', at + 20_000, { finish: 'interrupted' });
    hermes.user('a', at + 30_000);
    hermes.reply('a', at + 31_000, { kind: 'failed_turn' });
    const message = read(hermes, at + 60_000);
    expect(message.history.map(turn => turn.outcome)).toEqual(['finished', 'interrupted', 'failed']);
    expect(message.history[0]).toMatchObject({ steps: 2, categories: { file: 1, run: 1 }, source: 'discord' });
    expect(message.lastRun?.outcome).toBe('failed');
    expect(message.runs).toEqual([]); // all ended more than 20 s ago
    const first = read(hermes, at + 3000 + 5000);
    expect(first.runs[0]!.steps.map(step => step.status)).toEqual(['failed', 'failed']);
    const interrupted = read(hermes, at + 25_000).runs.find(run => run.outcome === 'interrupted')!;
    expect(interrupted.steps[0]).toMatchObject({ status: 'failed', endedAt: at + 20_000 });
  });

  it('lists helpers under the turn that started them, not as turns of their own', () => {
    const hermes = fakeHermes();
    hermes.session('p', 'discord', at, { title: 'Parent chat' });
    hermes.session('h1', 'subagent', at + 2000, { title: 'Demo helper A', parent: 'p' });
    hermes.user('p', at);
    hermes.calls('p', at + 1000, [hermes.call('d', 'delegate_task', { tasks: [{ goal: secret }, { goal: secret }] })]);
    hermes.user('h1', at + 2000);
    hermes.calls('h1', at + 3000, [hermes.call('x', 'search_files', { pattern: 'TODO', path: '.' })]);
    hermes.result('h1', at + 3100, 'x', 'search_files');
    const running = read(hermes, at + 4000);
    expect(running.runs).toHaveLength(1);
    expect(running.runs[0]!.steps[0]).toMatchObject({ label: 'Start 2 helpers', kind: 'agent', status: 'running' });
    expect(running.runs[0]!.helpers).toEqual([expect.objectContaining({ goal: 'Demo helper A', status: 'running' })]);
    hermes.reply('h1', at + 5000);
    hermes.result('p', at + 5100, 'd', 'delegate_task');
    hermes.reply('p', at + 6000);
    const done = read(hermes, at + 7000);
    expect(done.history).toHaveLength(1);
    expect(done.history[0]!.categories).toEqual({});
    expect(done.runs[0]!.helpers![0]).toMatchObject({ status: 'done', endedAt: at + 5000 });
    expect(JSON.stringify(done)).not.toContain(secret);
  });

  it('claims no running turn once presence is quiet, or after a long silence, and claims no outcome', () => {
    const hermes = fakeHermes();
    hermes.session('s', 'discord', at);
    hermes.user('s', at);
    hermes.calls('s', at + 1000, [hermes.call('c', 'terminal', { command: 'sleep 60' })]);
    expect(read(hermes, at + 20_000, false).runs).toHaveLength(1);
    expect(read(hermes, at + 20_000, true).runs).toHaveLength(0);
    expect(read(hermes, at + 10_000, true).runs).toHaveLength(1); // presence may lag a fresh row
    expect(read(hermes, at + 31 * 60_000, false).runs).toHaveLength(0);
    expect(read(hermes, at + 31 * 60_000).history).toEqual([]);
  });

  it('ignores rows Hermes marked inactive and hidden replies, and names unknown sources not at all', () => {
    const hermes = fakeHermes();
    hermes.session('l', 'local', at, { title: 'A desktop chat' });
    hermes.user('l', at);
    hermes.reply('l', at + 500, { kind: 'hidden' });
    hermes.db.prepare("UPDATE messages SET active = 0 WHERE role = 'assistant'").run();
    const running = read(hermes, at + 1000);
    expect(running.runs).toHaveLength(1);
    expect(running.runs[0]!.source).toBeUndefined();
    expect(running.runs[0]!.title).toBe('A desktop chat');
  });

  it('refuses a database whose columns it does not know', () => {
    const hermes = fakeHermes();
    hermes.db.exec('ALTER TABLE messages RENAME COLUMN tool_calls TO tool_invocations');
    expect(openSessionDatabase(hermes.path)).toBeUndefined();
  });

  it('opens read-only: Hermes’s database is never written', () => {
    const hermes = fakeHermes();
    hermes.session('s', 'discord', at);
    const before = hermes.db.prepare('SELECT count(*) AS n FROM messages').get();
    const db = openSessionDatabase(hermes.path)!;
    db.rows(0, 0);
    db.close();
    expect(hermes.db.prepare('SELECT count(*) AS n FROM messages').get()).toEqual(before);
  });
});

describe('step labels', () => {
  it('say what a tool works on, briefly, without newlines or control characters', () => {
    expect(stepLabel({ id: 'x', name: 'search_files', pattern: 'kitbox' })).toBe('Search for kitbox');
    expect(stepLabel({ id: 'x', name: 'web_search', query: 'ramen\nrecipes' })).toBe('Search the web: ramen recipes');
    expect(stepLabel({ id: 'x', name: 'web_extract', url: 'https://example.com/a?b=c' })).toBe('Read example.com');
    expect(stepLabel({ id: 'x', name: 'skill_view', skill: 'kitbox-dashboard-demo' })).toBe('Open skill kitbox-dashboard-demo');
    expect(stepLabel({ id: 'x', name: 'terminal', command: 'x'.repeat(200) })).toHaveLength(60);
    expect(stepLabel({ id: 'x', name: 'read_file', path: '/home/u/' + 'deep/'.repeat(12) + 'file.md' })).toBe('Read …/deep/file.md');
    expect(stepLabel({ id: 'x', name: 'browser_snapshot' })).toBe('Browser snapshot');
    expect(stepLabel({ id: 'x', name: '<script>' })).toBe('Use a tool');
  });
});

describe('the poller', () => {
  let stop: (() => void) | undefined;
  afterEach(() => { stop?.(); vi.useRealTimers(); });

  const presence = (active: number): Presence => ({ state: active ? 'working' : 'quiet', connection: 'all', tracking: 'limited', active, source: 'hermes', feed: 'available' });

  it('reads only while an owner socket is open, publishes changes only, and falls back when the columns change', async () => {
    const hermes = fakeHermes();
    const now = Date.now();
    hermes.session('d', 'discord', now - 5000, { title: 'Live chat' });
    hermes.user('d', now - 5000);
    const published: HermesStatusMessage[] = [];
    const log = vi.fn();
    let watching = false;
    const feed = createSessionFeed({ path: hermes.path, publish: message => published.push(message), watching: () => watching,
      presence: () => presence(1), log, intervalMs: 20 });
    stop = feed.stop;
    await new Promise(resolve => setTimeout(resolve, 80));
    expect(published).toEqual([]);
    watching = true;
    await vi.waitFor(() => expect(published).toHaveLength(1));
    expect(published[0]!.runs[0]!.title).toBe('Live chat');
    await new Promise(resolve => setTimeout(resolve, 80));
    expect(published).toHaveLength(1);
    hermes.calls('d', Date.now(), [hermes.call('c', 'read_file', { path: 'a.md' })]);
    await vi.waitFor(() => expect(published.at(-1)!.runs[0]!.steps).toHaveLength(1));
    expect(feed.message()?.runs[0]!.steps[0]!.label).toBe('Read a.md');
    expect(log).not.toHaveBeenCalled();
  });

  it('pauses with one log line, naming no content, when the database cannot be read', async () => {
    const log = vi.fn();
    const feed = createSessionFeed({ path: '/nonexistent/state.db', publish: () => {}, watching: () => true,
      presence: () => presence(0), log, intervalMs: 10 });
    stop = feed.stop;
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(log.mock.calls[0]![0]).toMatch(/^Hermes session feed paused: /);
    expect(feed.message()).toBeUndefined();
  });
});
