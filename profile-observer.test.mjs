import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {mkdtempSync, rmdirSync, statSync} from 'node:fs';
import {connect} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {profileObserver, connectProfileObserver} from './profile-observer.mjs';

const id = n => n.toString(16).padStart(64, '0');
const session = id(1), otherSession = id(2), turn = id(3), otherTurn = id(4);
const tool = id(5), prompt = id(6);

function fixture(sources = ['gateway'], confirmed = true) {
  let now = 0;
  const reducer = profileObserver(sources, () => now);
  for (const source of sources) {
    reducer.connect(source);
    if (confirmed) reducer.confirmEmptySource(source);
  }
  return {reducer, send: (kind, fields, source = 'gateway') => reducer.receive(source, {kind, ...fields}),
    advance: ms => { now += ms; }};
}

test('concurrent sessions retain working state and prioritize failures after attention', () => {
  const {reducer, send} = fixture();
  send('turn_start', {session, turn});
  send('turn_start', {session: otherSession, turn: otherTurn});
  send('tool_start', {session, turn, id: tool, category: 'search'});
  send('prompt_open', {session, id: prompt});
  const alert = reducer.snapshot();
  assert.equal(alert.attention, true);
  send('turn_end', {session, turn, status: 'failed'});
  assert.equal(reducer.snapshot().card, alert.card);
  assert.equal(reducer.dismiss(alert.card), true);
  assert.equal(reducer.snapshot().state, 'working');
  send('turn_end', {session: otherSession, turn: otherTurn, status: 'finished'});
  const failed = reducer.snapshot();
  assert.equal(failed.state, 'failed');
  assert.notEqual(failed.card, alert.card);
  assert.equal(reducer.dismiss(alert.card), false);
  assert.equal(reducer.dismiss(failed.card), true);
  assert.equal(reducer.snapshot().state, 'finished');
});

test('prompt settlement and tool completion cannot affect another session', () => {
  const {reducer, send} = fixture();
  send('turn_start', {session, turn});
  send('turn_start', {session: otherSession, turn});
  send('tool_start', {session, turn, id: tool, category: 'search'});
  send('tool_start', {session: otherSession, turn, id: tool, category: 'edit'});
  send('tool_end', {session, turn, id: tool});
  assert.equal(reducer.snapshot().current, 'Editing a file');
  send('prompt_open', {session, id: prompt});
  send('prompt_open', {session: otherSession, id: prompt});
  const first = reducer.snapshot().card;
  send('prompt_settled', {session, id: prompt});
  assert.notEqual(reducer.snapshot().card, first);
  send('prompt_open', {session, id: prompt});
  assert.notEqual(reducer.snapshot().card, first);
});

test('unknown sources, disconnects, loss and old events fail safely', () => {
  const {reducer, send, advance} = fixture(['gateway', 'cron'], false);
  reducer.confirmEmptySource('gateway');
  send('turn_start', {session, turn});
  assert.equal(reducer.snapshot().state, 'unknown');
  reducer.confirmEmptySource('cron');
  send('turn_start', {session: otherSession, turn}, 'cron');
  assert.equal(reducer.snapshot().state, 'working');
  reducer.disconnect('cron');
  assert.equal(reducer.snapshot().state, 'unknown');
  reducer.connect('cron');
  send('turn_end', {session: otherSession, turn, status: 'finished'}, 'cron');
  send('turn_start', {session: otherSession, turn}, 'cron');
  assert.equal(reducer.snapshot().state, 'unknown');
  reducer.confirmEmptySource('cron');
  send('turn_start', {session: otherSession, turn: otherTurn}, 'cron');
  assert.equal(reducer.snapshot().state, 'working');
  advance(30 * 60_000);
  assert.equal(reducer.snapshot().state, 'unknown');
});

test('a newly observed turn cannot establish that older concurrent work is absent', () => {
  const {reducer, send} = fixture(['gateway'], false);
  send('turn_start', {session, turn});
  send('turn_end', {session, turn, status: 'finished'});
  assert.equal(reducer.snapshot().state, 'unknown');
  send('turn_start', {session, turn: otherTurn});
  assert.throws(() => reducer.confirmEmptySource('gateway'), /incomplete/);
  assert.equal(reducer.snapshot().state, 'unknown');
});

test('terminal queue is bounded, prioritizes failures and records overflow', () => {
  const {reducer, send, advance} = fixture();
  for (let i = 0; i < 17; i++) {
    send('turn_start', {session, turn: id(100 + i)});
    send('turn_end', {session, turn: id(100 + i), status: i === 1 ? 'failed' : 'finished'});
  }
  assert.equal(reducer.snapshot().state, 'failed');
  assert.equal(reducer.snapshot().overflow, true);
  assert.ok(reducer.dismiss(reducer.snapshot().card));
  let replies = 0;
  while (reducer.snapshot().state === 'finished') {
    reducer.dismiss(reducer.snapshot().card);
    replies++;
  }
  assert.equal(replies, 15);
  send('turn_start', {session, turn: id(999)});
  send('turn_end', {session, turn: id(999), status: 'finished'});
  advance(15 * 60_000);
  assert.equal(reducer.snapshot().state, 'unknown');
  send('turn_start', {session, turn: id(999)});
  assert.equal(reducer.snapshot().state, 'unknown');
});

test('invalid fields invalidate the source instead of exposing payloads', () => {
  for (const event of [
    {kind: 'toString', session, turn},
    {kind: 'turn_start', session, turn, prompt: 'private'},
    {kind: 'tool_start', session, turn, id: tool, category: 'private'},
  ]) {
    const {reducer, send} = fixture();
    send('turn_start', {session, turn});
    assert.equal(reducer.receive('gateway', event), false);
    assert.deepEqual(reducer.snapshot(), {observer: true, state: 'unknown'});
  }
});

test('private transport remains unknown without a trusted source snapshot', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'kitbox-profile-test-'));
  const path = join(directory, 'socket');
  const key = 'ab'.repeat(32), profile = '/synthetic/profile';
  const hmac = (...parts) => createHmac('sha256', Buffer.from(key, 'hex')).update(parts.join('\0')).digest('hex');
  const snapshot = connectProfileObserver({KITBOX_OBSERVER_SOCKET: path, KITBOX_OBSERVER_KEY: key,
    KITBOX_OBSERVER_PROFILE: profile, KITBOX_OBSERVER_SOURCES: 'gateway,cron'});
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.destroy();
    await new Promise(resolve => snapshot.close(resolve));
    rmdirSync(directory);
  });
  const wait = async predicate => {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw Error('Timed out waiting for profile observer fixture');
  };
  await wait(() => { try { return statSync(path).isSocket() && (statSync(path).mode & 0o777) === 0o600; } catch { return false; } });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const publisher = async name => {
    const socket = connect(path);
    clients.push(socket);
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });
    const common = {v: 2, scope: hmac('scope', profile), source: hmac('source', profile, name),
      epoch: 'c'.repeat(32)};
    let seq = 0;
    const send = (kind, fields = {}, sequence = seq++) =>
      socket.write(JSON.stringify({...common, seq: sequence, kind, ...fields}) + '\n');
    const accepted = new Promise(resolve => socket.once('data', resolve));
    send('hello');
    assert.equal((await accepted).toString(), '+');
    return send;
  };
  const gateway = await publisher('gateway');
  gateway('turn_start', {session, turn});
  assert.equal(snapshot().state, 'unknown');
  const cron = await publisher('cron');
  cron('turn_start', {session: otherSession, turn});
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(snapshot().state, 'unknown');
  cron('turn_end', {session: otherSession, turn, status: 'finished'});
  gateway('heartbeat', {}, 20);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(snapshot().state, 'unknown');
});
