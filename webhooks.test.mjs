import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {connect} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {connectProfileObserver, profileObserver} from './profile-observer.mjs';
import {parseWebhooks, readWebhooks, startWebhooks} from './webhooks.mjs';

const id = n => n.toString(16).padStart(64, '0');
const session = id(1), turn = id(3), otherTurn = id(4), tool = id(5), prompt = id(6);
const minute = 60_000, token = 'synthetic-token-0001';
const hook = {name: 'hub', urls: ['http://192.168.0.10:17111/any/path'], token};

function fixture(sources = ['gateway']) {
  let now = 0;
  const results = [];
  const reducer = profileObserver(sources, () => now, result => results.push(result));
  for (const source of sources) { reducer.connect(source); reducer.replace(source, [], 'limited'); }
  return {reducer, results, advance: ms => { now += ms; },
    send: (kind, fields, source = 'gateway') => reducer.receive(source, {kind, session, ...fields})};
}

test('activity carries categories, times and opaque keys only', () => {
  const {reducer, results, send, advance} = fixture();
  assert.deepEqual(reducer.activity(), {sees: 'all', turns: [], waiting: []});
  const began = Date.now();
  send('turn_start', {turn});
  send('tool_start', {turn, id: tool, category: 'search'});
  send('prompt_open', {id: prompt});
  const {turns: [working], waiting: [asked]} = reducer.activity();
  assert.equal(working.step, 'searching_files');
  assert.ok(Math.abs(working.startedAt - began) < 1000);
  // Whether it is an approval or a question is not known here, so neither is claimed.
  assert.deepEqual(Object.keys(asked), ['key', 'agent', 'since']);
  advance(5000);
  send('turn_end', {turn, status: 'finished'});
  assert.equal(results[0].key, working.key);
  assert.equal(results[0].outcome, 'success');
  assert.deepEqual(reducer.activity().turns, []);
  const sent = JSON.stringify([working, asked, results]);
  for (const identity of [session, turn, tool, prompt]) assert.equal(sent.includes(identity), false);
});

test('every ending has an honest outcome', () => {
  const {results, send} = fixture();
  for (const [i, status] of ['finished', 'failed', 'interrupted', 'unknown'].entries()) {
    send('turn_start', {turn: id(10 + i)});
    send('turn_end', {turn: id(10 + i), status});
  }
  assert.deepEqual(results.map(r => r.outcome), ['success', 'failed', 'ended', 'ended']);
  assert.equal(new Set(results.map(r => r.session)).size, 1);
});

test('dismissing a prompt on the panel does not answer it', () => {
  const {reducer, send} = fixture();
  send('prompt_open', {id: prompt});
  reducer.dismiss(reducer.snapshot().card);
  assert.equal(reducer.activity().waiting.length, 1);
  send('prompt_settled', {id: prompt});
  assert.deepEqual(reducer.activity(), {sees: 'all', turns: [], waiting: []});
});

test('says how much it is connected to', () => {
  const {reducer} = fixture(['gateway', 'cron']);
  assert.equal(reducer.activity().sees, 'all');
  reducer.disconnect('cron');
  assert.equal(reducer.activity().sees, 'some');
  reducer.disconnect('gateway');
  assert.equal(reducer.activity().sees, 'none');
});

test('work dropped at a time limit does not read as over', () => {
  const long = fixture();
  long.send('turn_start', {turn});
  long.advance(30 * minute);
  assert.deepEqual(long.reducer.activity(), {sees: 'some', turns: [], waiting: []});
  long.advance(30 * minute);
  assert.equal(long.reducer.activity().sees, 'all');

  const asked = fixture();
  asked.send('prompt_open', {id: prompt});
  asked.advance(5 * minute);
  assert.equal(asked.reducer.activity().sees, 'some');
  asked.send('prompt_settled', {id: prompt});
  assert.equal(asked.reducer.activity().sees, 'all');
});

test('the publisher dropping long work first does not read as over either', () => {
  for (const [age, sees] of [[30 * minute - 500, 'some'], [2 * minute, 'all']]) {
    const {reducer, send, advance} = fixture();
    send('turn_start', {turn});
    advance(age);
    // It reconnects, and may need more than one attempt, without the turn.
    reducer.disconnect('gateway');
    reducer.connect('gateway');
    reducer.disconnect('gateway');
    reducer.connect('gateway');
    reducer.replace('gateway', [], 'limited');
    assert.equal(reducer.activity().sees, sees);
  }
});

test('a restored turn keeps its key', () => {
  const {reducer, send} = fixture();
  send('turn_start', {turn});
  const [{key}] = reducer.activity().turns;
  reducer.connect('gateway');
  reducer.replace('gateway', [{kind: 'snapshot_turn', session, turn, age: 10}], 'limited');
  assert.equal(reducer.activity().turns[0].key, key);
});

test('settings are strict and errors never repeat them', () => {
  assert.deepEqual(parseWebhooks(JSON.stringify([hook])), [hook]);
  assert.ok(parseWebhooks(JSON.stringify([{...hook, urls: ['https://example.test/x', 'http://100.64.0.1/x']}])));
  for (const bad of ['MARKER', '[]', '{}', '[null]', ...[
    {...hook, extra: 'MARKER'}, {...hook, token: 'MARKER'}, {...hook, name: 'http://MARKER'}, {...hook, urls: []},
    {...hook, urls: ['http://MARKER.example/x']}, {...hook, urls: ['http://8.8.8.8/MARKER']},
    {...hook, urls: ['https://a:MARKER@example.test/']}, {...hook, urls: ['file:///MARKER']},
  ].map(h => JSON.stringify([h])), JSON.stringify([hook, hook])])
    assert.throws(() => parseWebhooks(bad), err => !err.message.includes('MARKER'));
});

test('the settings file must be private', t => {
  const directory = mkdtempSync(join(tmpdir(), 'kitbox-webhooks-'));
  t.after(() => rmSync(directory, {recursive: true}));
  const path = join(directory, 'webhooks.json'), link = join(directory, 'link.json');
  writeFileSync(path, JSON.stringify([hook]), {mode: 0o600});
  assert.deepEqual(readWebhooks(path), [hook]);
  symlinkSync(path, link);
  assert.throws(() => readWebhooks(link), /could not be opened/);
  chmodSync(path, 0o644);
  assert.throws(() => readWebhooks(path), /private/);
  assert.throws(() => readWebhooks('webhooks.json'), /absolute/);
  chmodSync(path, 0o600);
  for (const [extra, message] of [[{KITBOX_PRESENCE_PROVIDER: 'none'}, /profile presence provider/],
    [{KITBOX_PRESENCE_PROVIDER: 'profile', KITBOX_PROFILE_SIMULATION: '1'}, /never send simulated/]]) {
    const run = spawnSync(process.execPath, ['server.mjs'], {env: {...process.env, KITBOX_SESSION: '', KITBOX_WEBHOOKS_FILE: path, ...extra}, encoding: 'utf8', timeout: 3000});
    assert.equal(run.status, 1);
    assert.match(run.stderr, message);
  }
});

test('events from Hermes reach every receiver as they happen, and one that is down affects nothing', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'kitbox-webhooks-'));
  const key = 'ab'.repeat(32), profile = '/synthetic/profile', path = join(directory, 'socket');
  const hmac = (...parts) => createHmac('sha256', Buffer.from(key, 'hex')).update(parts.join('\0')).digest('hex');
  const got = [], logs = [];
  const receiver = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    got.push({...JSON.parse(body), auth: req.headers.authorization});
    res.writeHead(202).end();
  });
  await new Promise(resolve => receiver.listen(0, '127.0.0.1', resolve));
  const observer = connectProfileObserver({KITBOX_OBSERVER_SOCKET: path, KITBOX_OBSERVER_KEY: key,
    KITBOX_OBSERVER_PROFILE: profile, KITBOX_OBSERVER_SOURCES: 'gateway'});
  const hooks = startWebhooks(observer, [{name: 'down', urls: ['http://127.0.0.1:9/'], token},
    {name: 'hub', urls: [`http://127.0.0.1:${receiver.address().port}/hook`], token}], {log: line => logs.push(line)});
  let socket;
  t.after(async () => {
    hooks.stop();
    socket?.destroy();
    receiver.close();
    await new Promise(resolve => observer.close(resolve));
    rmSync(directory, {recursive: true});
  });
  const until = async done => {
    for (let i = 0; i < 300; i++) { if (done(got.at(-1)?.data)) return; await new Promise(r => setTimeout(r, 10)); }
    throw Error('Timed out waiting for the webhook');
  };
  await until(d => d?.sees === 'none');
  socket = connect(path);
  await new Promise(resolve => socket.once('connect', resolve));
  let seq = 0;
  const send = (kind, fields = {}) => socket.write(JSON.stringify({v: 3, scope: hmac('scope', profile), source: hmac('source', profile, 'gateway'),
    tracker: 'd'.repeat(32), epoch: 'c'.repeat(32), seq: seq++, kind, ...fields}) + '\n');
  send('hello');
  send('snapshot_begin', {rev: 0, coverage: 'limited'});
  send('snapshot_end', {rev: 0, turns: 0, tools: 0, prompts: 0});
  await until(d => d.sees === 'all');
  send('delta', {rev: 1, age: 0, event: {kind: 'turn_start', session, turn}});
  await until(d => d.turns.length === 1);
  // A turn that starts and ends between two messages still delivers its result.
  send('delta', {rev: 2, age: 0, event: {kind: 'turn_start', session, turn: otherTurn}});
  send('delta', {rev: 3, age: 0, event: {kind: 'turn_end', session, turn: otherTurn, status: 'failed'}});
  await until(d => d.ended.some(e => e.outcome === 'failed'));
  send('delta', {rev: 4, age: 0, event: {kind: 'turn_end', session, turn, status: 'finished'}});
  await until(d => !d.turns.length && d.ended.length === 2);
  const count = got.length;
  for (let i = 0; i < 20; i++) send('heartbeat');
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(got.length, count, 'Heartbeats change nothing, so nothing is sent');
  socket.destroy();
  await until(d => d.sees === 'none');
  assert.equal(got[0].source, 'kitbox');
  assert.equal(got[0].type, 'activity.status.v0');
  assert.equal(got[0].auth, `Bearer ${token}`);
  assert.deepEqual([...new Set(logs)].sort(), ['Webhook down: not answering', 'Webhook hub: connected']);
});
