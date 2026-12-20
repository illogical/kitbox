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
    if (confirmed) reducer.snapshotReady(source);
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
  assert.equal(reducer.snapshot().state, 'standing_by');
});

test('prompt settlement and tool completion cannot affect another session', () => {
  const {reducer, send} = fixture();
  send('turn_start', {session, turn});
  send('turn_start', {session: otherSession, turn});
  send('tool_start', {session, turn, id: tool, category: 'search'});
  send('tool_start', {session: otherSession, turn, id: tool, category: 'edit'});
  send('tool_end', {session, turn, id: tool});
  assert.equal(reducer.snapshot().current, '2 activities in progress');
  send('turn_end', {session, turn, status: 'finished'});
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
  reducer.snapshotReady('gateway');
  send('turn_start', {session, turn});
  assert.equal(reducer.snapshot().state, 'working');
  assert.equal(reducer.snapshot().tracking, 'limited');
  assert.equal(reducer.snapshot().connection, 'all');
  reducer.snapshotReady('cron');
  send('turn_start', {session: otherSession, turn}, 'cron');
  assert.equal(reducer.snapshot().state, 'working');
  reducer.disconnect('cron');
  assert.equal(reducer.snapshot().state, 'working');
  assert.equal(reducer.snapshot().connection, 'some');
  assert.equal(reducer.snapshot().active, 1);
  reducer.connect('cron');
  reducer.snapshotReady('cron');
  send('turn_end', {session: otherSession, turn, status: 'finished'}, 'cron');
  send('turn_start', {session: otherSession, turn: otherTurn}, 'cron');
  assert.equal(reducer.snapshot().state, 'working');
  advance(30 * 60_000);
  assert.equal(reducer.snapshot().state, 'standing_by');
  assert.equal(reducer.snapshot().tracking, 'limited');
});

test('a newly observed turn cannot establish that older concurrent work is absent', () => {
  const {reducer, send} = fixture(['gateway'], false);
  reducer.snapshotReady('gateway');
  send('turn_start', {session, turn});
  assert.equal(reducer.snapshot().state, 'working');
  assert.equal(reducer.snapshot().tracking, 'limited');
  send('turn_end', {session, turn, status: 'finished'});
  assert.equal(reducer.snapshot().state, 'finished');
  send('turn_start', {session, turn: otherTurn});
  assert.equal(reducer.snapshot().state, 'working');
  assert.equal(reducer.snapshot().tracking, 'limited');
});

test('terminal queue is bounded, prioritizes failures and records overflow', () => {
  const {reducer, send, advance} = fixture();
  for (let i = 0; i < 17; i++) {
    send('turn_start', {session, turn: id(100 + i)});
    send('turn_end', {session, turn: id(100 + i), status: i === 1 ? 'failed' : 'interrupted'});
  }
  assert.equal(reducer.snapshot().state, 'failed');
  assert.equal(reducer.snapshot().overflow, true);
  assert.ok(reducer.dismiss(reducer.snapshot().card));
  let replies = 0;
  while (reducer.snapshot().state === 'interrupted') {
    reducer.dismiss(reducer.snapshot().card);
    replies++;
  }
  assert.equal(replies, 15);
  send('turn_start', {session, turn: id(999)});
  send('turn_end', {session, turn: id(999), status: 'finished'});
  advance(15 * 60_000);
  assert.equal(reducer.snapshot().state, 'standing_by');
  send('turn_start', {session, turn: id(1000)});
  assert.equal(reducer.snapshot().state, 'working');
});

test('limited sources show prompts and reclaim bounded terminal and prompt history', () => {
  const {reducer, send} = fixture();
  send('prompt_open', {session, id: prompt});
  assert.equal(reducer.snapshot().attention, true);
  send('prompt_settled', {session, id: prompt});
  for (let i = 0; i < 530; i++) {
    const identity = id(1000 + i);
    assert.equal(send('turn_start', {session, turn: identity}), true);
    assert.equal(send('turn_end', {session, turn: identity, status: 'unknown'}), true);
    assert.equal(send('prompt_open', {session, id: identity}), true);
    assert.equal(send('prompt_settled', {session, id: identity}), true);
  }
  send('turn_start', {session, turn: id(9999)});
  assert.equal(reducer.snapshot().state, 'working');
  assert.equal(reducer.snapshot().tracking, 'limited');
});

test('expiry and missing terminal status withdraw only their own uncertain evidence', () => {
  const {reducer, send, advance} = fixture(['gateway', 'cron']);
  send('turn_start', {session, turn});
  advance(1000);
  send('turn_start', {session: otherSession, turn: otherTurn}, 'cron');
  send('turn_end', {session, turn, status: 'unknown'});
  assert.equal(reducer.snapshot().state, 'working');
  assert.equal(reducer.snapshot().active, 1);
  assert.equal(reducer.snapshot().tracking, 'limited');
  send('turn_end', {session, turn, status: 'finished'});
  advance(30 * 60_000);
  assert.equal(reducer.snapshot().state, 'standing_by');
  send('turn_end', {session: otherSession, turn: otherTurn, status: 'finished'}, 'cron');
  assert.equal(reducer.snapshot().state, 'standing_by');
  send('turn_start', {session, turn: id(9998)});
  assert.equal(reducer.snapshot().state, 'working');
});

test('events are rejected until snapshot readiness; an empty snapshot stays limited', () => {
  const {reducer, send} = fixture(['gateway'], false);
  assert.equal(send('turn_start', {session, turn}), false);
  assert.equal(reducer.snapshot().state, 'unknown');
  reducer.snapshotReady('gateway');
  assert.equal(reducer.snapshot().state, 'standing_by');
  assert.equal(reducer.snapshot().tracking, 'limited');
  assert.equal(reducer.snapshot().active, 0);
});

test('completed tool history does not exhaust a long-running turn', () => {
  const {reducer, send} = fixture();
  send('turn_start', {session, turn});
  for (let i = 0; i < 530; i++) {
    assert.equal(send('tool_start', {session, turn, id: id(2000 + i), category: 'search'}), true);
    assert.equal(send('tool_end', {session, turn, id: id(2000 + i)}), true);
  }
  send('tool_start', {session, turn, id: tool, category: 'edit'});
  assert.equal(reducer.snapshot().current, 'Editing a file');
});

test('reclaiming deduplication history leaves tracking limited', () => {
  const {reducer, send} = fixture(['gateway'], false);
  reducer.snapshotReady('gateway', 'current');
  for (let i = 0; i < 513; i++) {
    send('turn_start', {session, turn: id(3000 + i)});
    send('turn_end', {session, turn: id(3000 + i), status: 'finished'});
  }
  assert.equal(reducer.snapshot().tracking, 'limited');
  send('turn_start', {session, turn: id(9999)});
  assert.equal(reducer.snapshot().state, 'working');
});

test('snapshot restoration and queued card promotion never generate a cue', () => {
  const {reducer, send} = fixture(['gateway'], false);
  assert.equal(reducer.replace('gateway', [
    {kind: 'snapshot_turn', session, turn, age: 100},
    {kind: 'snapshot_prompt', session, id: prompt, card: 'a'.repeat(16), age: 50},
  ], 'limited'), true);
  assert.equal(reducer.snapshot().cue, false);
  send('prompt_open', {session, id: id(50), card: 'b'.repeat(16)});
  assert.equal(reducer.dismiss('a'.repeat(16)), true);
  assert.equal(reducer.snapshot().card, 'b'.repeat(16));
  assert.equal(reducer.snapshot().cue, false);
  send('prompt_settled', {session, id: id(50)});
  send('turn_start', {session: otherSession, turn: otherTurn});
  send('turn_end', {session, turn, status: 'failed'});
  send('turn_end', {session: otherSession, turn: otherTurn, status: 'finished'});
  assert.equal(reducer.snapshot().state, 'failed');
  assert.equal(reducer.snapshot().cue, false);
});

test('a dismissed prompt stays dismissed after a replacement snapshot', () => {
  const {reducer} = fixture(['gateway'], false);
  const card = 'a'.repeat(16);
  const records = [{kind: 'snapshot_prompt', session, id: prompt, card, age: 100}];
  assert.equal(reducer.replace('gateway', records, 'limited'), true);
  assert.equal(reducer.dismiss(card), true);
  reducer.disconnect('gateway');
  reducer.connect('gateway');
  assert.equal(reducer.replace('gateway', records, 'limited'), true);
  assert.equal(reducer.snapshot().state, 'standing_by');
});

test('duplicate snapshot card tokens cannot collapse independent prompts', () => {
  const {reducer} = fixture(['gateway'], false);
  const card = 'a'.repeat(16);
  assert.equal(reducer.replace('gateway', [
    {kind: 'snapshot_prompt', session, id: prompt, card, age: 0},
    {kind: 'snapshot_prompt', session: otherSession, id: prompt, card, age: 0},
  ], 'limited'), false);
  assert.equal(reducer.snapshot().state, 'unknown');
});

test('a full publisher does not consume another publisher’s snapshot or live budget', () => {
  const {reducer, send} = fixture(['gateway', 'cron'], false);
  const records = Array.from({length: 256}, (_, index) =>
    ({kind: 'snapshot_turn', session, turn: id(5000 + index), age: 0}));
  assert.equal(reducer.replace('gateway', records, 'limited'), true);
  assert.equal(reducer.replace('cron', [{kind: 'snapshot_turn', session: otherSession,
    turn, age: 0}], 'limited'), true);
  assert.equal(send('turn_start', {session: otherSession, turn: otherTurn}, 'cron'), true);
  assert.equal(reducer.snapshot().active, 258);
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

test('private transport requires complete v3 snapshots and keeps other sources working', async t => {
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
    const common = {v: 3, scope: hmac('scope', profile), source: hmac('source', profile, name),
      tracker: 'd'.repeat(32), epoch: 'c'.repeat(32)};
    let seq = 0;
    const send = (kind, fields = {}, sequence = seq++) =>
      socket.write(JSON.stringify({...common, seq: sequence, kind, ...fields}) + '\n');
    const accepted = new Promise(resolve => socket.once('data', resolve));
    send('hello');
    assert.equal((await accepted).toString(), '+');
    return send;
  };
  const gateway = await publisher('gateway');
  gateway('snapshot_begin', {rev: 0, coverage: 'limited'});
  gateway('snapshot_turn', {session, turn, age: 1000});
  assert.equal(snapshot().state, 'unknown');
  gateway('snapshot_end', {rev: 0, turns: 1, tools: 0, prompts: 0});
  await wait(() => snapshot().state === 'working');
  assert.equal(snapshot().active, 1);
  assert.equal(snapshot().tracking, 'limited');
  const cron = await publisher('cron');
  cron('snapshot_begin', {rev: 5, coverage: 'limited'});
  cron('snapshot_turn', {session: otherSession, turn, age: 0});
  cron('snapshot_end', {rev: 5, turns: 1, tools: 0, prompts: 0});
  await wait(() => snapshot().active === 2);
  cron('delta', {rev: 6, age: 0, event: {kind: 'turn_end', session: otherSession, turn, status: 'finished'}});
  await wait(() => snapshot().active === 1);
  gateway('heartbeat', {}, 20);
  await wait(() => snapshot().connection === 'some');
  // The cron completion happened behind active work and must not surface later.
  assert.equal(snapshot().state, 'standing_by');
});

test('invalid replacement snapshots never publish partial activity and can recover', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'kitbox-profile-snapshot-'));
  const path = join(directory, 'socket'), key = 'ab'.repeat(32), profile = '/synthetic/profile';
  const hmac = (...parts) => createHmac('sha256', Buffer.from(key, 'hex')).update(parts.join('\0')).digest('hex');
  const observer = connectProfileObserver({KITBOX_OBSERVER_SOCKET: path, KITBOX_OBSERVER_KEY: key,
    KITBOX_OBSERVER_PROFILE: profile, KITBOX_OBSERVER_SOURCES: 'gateway,cron'});
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.destroy();
    await new Promise(resolve => observer.close(resolve));
    rmdirSync(directory);
  });
  const wait = async predicate => {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw Error('Timed out waiting for snapshot fixture');
  };
  await wait(() => { try { return statSync(path).isSocket(); } catch { return false; } });
  const publisher = async name => {
    const socket = connect(path);
    clients.push(socket);
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
    const common = {v: 3, scope: hmac('scope', profile), source: hmac('source', profile, name),
      tracker: 'a'.repeat(32), epoch: clients.length.toString(16).padStart(32, '0')};
    let seq = 0;
    const send = (kind, fields = {}) => socket.write(JSON.stringify({...common, seq: seq++, kind, ...fields}) + '\n');
    const accepted = new Promise(resolve => socket.once('data', resolve));
    send('hello');
    assert.equal((await accepted).toString(), '+');
    return {socket, send};
  };
  const gateway = await publisher('gateway');
  gateway.send('snapshot_begin', {rev: 0, coverage: 'limited'});
  gateway.send('snapshot_turn', {session, turn, age: 100});
  gateway.send('snapshot_end', {rev: 0, turns: 1, tools: 0, prompts: 0});
  await wait(() => observer().active === 1);
  const bad = await publisher('cron');
  bad.send('snapshot_begin', {rev: 0, coverage: 'limited'});
  bad.send('snapshot_turn', {session: otherSession, turn: otherTurn, age: 0});
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(observer().active, 1);
  const closed = new Promise(resolve => bad.socket.once('close', resolve));
  bad.send('snapshot_end', {rev: 0, turns: 0, tools: 0, prompts: 0});
  await closed;
  assert.equal(observer().active, 1);
  const replacement = await publisher('cron');
  replacement.send('snapshot_begin', {rev: 1, coverage: 'limited'});
  replacement.send('snapshot_turn', {session: otherSession, turn: otherTurn, age: 500});
  replacement.send('snapshot_end', {rev: 1, turns: 1, tools: 0, prompts: 0});
  await wait(() => observer().active === 2);
  assert.equal(observer().tracking, 'limited');
});

test('valid snapshot records cannot extend the absolute assembly deadline', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'kitbox-profile-deadline-'));
  const path = join(directory, 'socket'), key = 'ab'.repeat(32), profile = '/synthetic/profile';
  const hmac = (...parts) => createHmac('sha256', Buffer.from(key, 'hex')).update(parts.join('\0')).digest('hex');
  const observer = connectProfileObserver({KITBOX_OBSERVER_SOCKET: path, KITBOX_OBSERVER_KEY: key,
    KITBOX_OBSERVER_PROFILE: profile, KITBOX_OBSERVER_SOURCES: 'gateway'});
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  t.after(async () => {
    await new Promise(resolve => observer.close(resolve));
    rmdirSync(directory);
  });
  for (let i = 0; i < 100 && !(() => {
    try { return statSync(path).isSocket(); } catch { return false; }
  })(); i++) await delay(10);
  const socket = connect(path);
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.on('error', reject);
  });
  const common = {v: 3, scope: hmac('scope', profile), source: hmac('source', profile, 'gateway'),
    epoch: 'c'.repeat(32), tracker: 'd'.repeat(32)};
  let seq = 0;
  const send = (kind, fields = {}) => socket.write(JSON.stringify({...common, seq: seq++, kind, ...fields}) + '\n');
  const ack = new Promise(resolve => socket.once('data', resolve));
  const closed = new Promise(resolve => socket.once('close', resolve));
  send('hello');
  assert.equal((await ack).toString(), '+');
  send('snapshot_begin', {rev: 0, coverage: 'limited'});
  for (let i = 0; i < 3; i++) {
    await delay(1400);
    send('snapshot_turn', {session, turn: id(7000 + i), age: 0});
  }
  assert.equal(await Promise.race([closed.then(() => true), delay(1450).then(() => false)]), true);
  assert.equal(observer().connection, undefined);
});


test('successful completion expires at 20 seconds without erasing terminal deduplication', () => {
  const {reducer, send, advance} = fixture();
  send('turn_start', {session, turn});
  send('turn_end', {session, turn, status: 'finished'});
  const card = reducer.snapshot().card;
  advance(19_999);
  assert.equal(reducer.snapshot().state, 'finished');
  assert.equal(reducer.panelSnapshot().candidates[0].token, card);
  advance(1);
  assert.equal(reducer.snapshot().state, 'standing_by');
  assert.equal(reducer.panelSnapshot().candidates.length, 0);
  send('turn_end', {session, turn, status: 'finished'});
  send('turn_start', {session, turn});
  assert.equal(reducer.snapshot().state, 'standing_by');
});

test('fresh activity replaces completion immediately and it cannot return after an uncertain end', () => {
  const {reducer, send, advance} = fixture();
  send('turn_start', {session, turn});
  send('turn_end', {session, turn, status: 'finished'});
  advance(1000);
  send('turn_start', {session: otherSession, turn: otherTurn});
  assert.equal(reducer.snapshot().state, 'working');
  assert.equal(reducer.panelSnapshot().candidates.length, 0);
  send('turn_end', {session: otherSession, turn: otherTurn, status: 'unknown'});
  assert.equal(reducer.snapshot().state, 'standing_by');
});

test('work restored by a replacement snapshot supersedes a previous completion', () => {
  const {reducer, send} = fixture();
  send('turn_start', {session, turn});
  send('turn_end', {session, turn, status: 'finished'});
  assert.equal(reducer.replace('gateway', [{kind: 'snapshot_turn', session: otherSession,
    turn: otherTurn, age: 0}], 'limited'), true);
  assert.equal(reducer.snapshot().state, 'working');
  send('turn_end', {session: otherSession, turn: otherTurn, status: 'unknown'});
  assert.equal(reducer.snapshot().state, 'standing_by');
});


test('a completion behind concurrent work is never queued for later display', () => {
  const {reducer, send} = fixture();
  send('turn_start', {session, turn});
  send('turn_start', {session: otherSession, turn: otherTurn});
  send('turn_end', {session, turn, status: 'finished'});
  assert.equal(reducer.snapshot().state, 'working');
  send('turn_end', {session: otherSession, turn: otherTurn, status: 'unknown'});
  assert.equal(reducer.snapshot().state, 'standing_by');
});


test('late completion delivery uses event age instead of granting another 20 seconds', () => {
  const {reducer, send, advance} = fixture();
  send('turn_start', {session, turn});
  advance(2000);
  reducer.receive('gateway', {kind: 'turn_end', session, turn, status: 'finished'}, 1500);
  assert.equal(reducer.snapshot().seconds, 1);
  advance(18_499);
  assert.equal(reducer.snapshot().state, 'finished');
  advance(1);
  assert.equal(reducer.snapshot().state, 'standing_by');
  send('turn_start', {session, turn: otherTurn});
  advance(20_000);
  reducer.receive('gateway', {kind: 'turn_end', session, turn: otherTurn, status: 'finished'}, 20_000);
  assert.equal(reducer.snapshot().state, 'standing_by');
});

test('late completion cannot supersede newer activity from another publisher', () => {
  const {reducer, send, advance} = fixture(['gateway', 'cron']);
  send('turn_start', {session, turn});
  advance(1000);
  send('turn_start', {session: otherSession, turn: otherTurn}, 'cron');
  advance(100);
  send('turn_end', {session: otherSession, turn: otherTurn, status: 'unknown'}, 'cron');
  advance(100);
  reducer.receive('gateway', {kind: 'turn_end', session, turn, status: 'finished'}, 300);
  assert.equal(reducer.snapshot().state, 'standing_by');
  send('turn_start', {session, turn});
  assert.equal(reducer.snapshot().state, 'standing_by');
});

test('attention preempts success permanently and open prompts suppress new success', () => {
  const {reducer, send} = fixture();
  send('turn_start', {session, turn});
  send('turn_end', {session, turn, status: 'finished'});
  send('prompt_open', {session, id: prompt});
  assert.equal(reducer.snapshot().attention, true);
  assert.deepEqual(reducer.panelSnapshot().candidates.map(c => c.kind), ['A']);
  reducer.dismiss(reducer.snapshot().card);
  send('turn_start', {session, turn: otherTurn});
  send('turn_end', {session, turn: otherTurn, status: 'finished'});
  assert.equal(reducer.snapshot().state, 'standing_by');
  send('prompt_settled', {session, id: prompt});
  assert.equal(reducer.snapshot().state, 'standing_by');
});

test('restored attention and publisher recovery never reveal an old completion', () => {
  const {reducer, send} = fixture(['gateway', 'cron']);
  send('turn_start', {session, turn});
  send('turn_end', {session, turn, status: 'finished'});
  reducer.disconnect('cron');
  reducer.connect('cron');
  assert.equal(reducer.replace('cron', [{kind: 'snapshot_prompt', session: otherSession,
    id: prompt, card: 'a'.repeat(16), age: 0}], 'limited'), true);
  assert.equal(reducer.snapshot().attention, true);
  assert.deepEqual(reducer.panelSnapshot().candidates.map(c => c.kind), ['A']);
  reducer.disconnect('cron');
  assert.equal(reducer.snapshot().state, 'standing_by');
  reducer.disconnect('gateway');
  assert.equal(reducer.snapshot().state, 'unknown');
  reducer.connect('gateway');
  assert.equal(reducer.replace('gateway', [], 'limited'), true);
  send('turn_end', {session, turn, status: 'finished'});
  assert.equal(reducer.snapshot().state, 'standing_by');
});

test('failure and interruption retention remain independent of successful cue expiry', () => {
  for (const status of ['failed', 'interrupted']) {
    const {reducer, send, advance} = fixture();
    send('turn_start', {session, turn});
    send('turn_end', {session, turn, status});
    const previous = reducer.snapshot().card;
    send('turn_start', {session, turn: otherTurn});
    send('turn_end', {session, turn: otherTurn, status: 'finished'});
    advance(20_000);
    assert.equal(reducer.snapshot().state, status);
    assert.equal(reducer.snapshot().card, previous);
    advance(15 * 60_000 - 20_001);
    assert.equal(reducer.snapshot().state, status);
    advance(1);
    assert.equal(reducer.snapshot().state, 'standing_by');
  }
});
