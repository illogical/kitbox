import {test} from 'node:test';
import assert from 'node:assert/strict';
import {observerSession, publicPresence, publicProfilePresence} from './observer.mjs';
import {panelLink} from './firmware/host/link.mjs';

const turn = 'a'.repeat(64), tool = 'b'.repeat(64), other = 'c'.repeat(64);
const scope = 'd'.repeat(64), epoch = 'e'.repeat(32);

test('profile public projection contains only coarse activity and connection metadata', () => {
  const result = publicProfilePresence({observer: true, state: 'failed', connection: 'some',
    tracking: 'limited', active: 0, overflow: true, card: 'PRIVATE', session: 'PRIVATE',
    attention: true, prompt: 'PRIVATE'});
  assert.deepEqual(result, {state: 'unknown', observerConnection: 'some',
    tracking: 'limited', observedActive: 0, overflow: true, activityStatus: 'notice'});
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.deepEqual(publicProfilePresence({observer: true, state: 'unknown'}), {
    state: 'unknown', observerConnection: 'none', tracking: 'initializing'});
});

function replay() {
  let seq = 0, now = 0;
  const reader = observerSession(scope, () => now);
  const send = (kind, fields) => reader.receive({v: 1, scope, epoch, seq: seq++, kind, ...fields});
  assert.ok(send('hello'));
  return {send, snapshot: reader.snapshot, advance: ms => { now += ms; }};
}

test('paired turns, overlapping tools, and old completions', () => {
  const {send, snapshot} = replay();
  assert.equal(snapshot().state, 'unknown');
  const missed = 'f'.repeat(64);
  send('turn_end', {turn: missed, status: 'finished'});
  send('turn_start', {turn: missed});
  assert.equal(snapshot().state, 'unknown');
  send('turn_start', {turn});
  send('tool_start', {turn, id: tool, category: 'search'});
  send('tool_start', {turn, id: other, category: 'edit'});
  assert.equal(snapshot().current, '2 tools active');
  send('tool_end', {turn, id: other});
  send('tool_start', {turn, id: other, category: 'edit'});
  assert.equal(snapshot().current, 'Searching files');
  send('turn_end', {turn, status: 'interrupted'});
  const finished = snapshot();
  send('turn_start', {turn});
  send('tool_end', {turn, id: tool});
  send('turn_end', {turn, status: 'finished'});
  assert.deepEqual(snapshot(), finished);
  send('turn_start', {turn: other});
  send('turn_end', {turn, status: 'finished'});
  assert.equal(snapshot().state, 'working');
  send('turn_end', {turn: other, status: 'failed'});
  assert.equal(snapshot().cue, true);
  assert.deepEqual(publicPresence(snapshot()), {state: 'unknown'});
});

test('multiple prompts have stable identities, expire and never enter public presence', () => {
  const {send, snapshot, advance} = replay();
  send('turn_start', {turn});
  send('prompt_open', {id: tool});
  const first = snapshot();
  send('prompt_open', {id: other});
  send('prompt_open', {id: tool});
  assert.equal(snapshot().card, first.card);
  assert.ok(first.attention && first.cue);
  assert.equal(JSON.stringify(publicPresence(first)), '{"state":"working","seconds":0}');
  advance(2100);
  send('prompt_settled', {id: tool});
  send('prompt_open', {id: tool});
  assert.notEqual(snapshot().card, first.card);
  assert.equal(snapshot().cue, false);
  for (let i = 0; i < 101; i++) {
    advance(3000);
    send('heartbeat');
  }
  assert.equal(snapshot().attention, undefined);
  assert.equal(snapshot().state, 'working');
  send('turn_end', {turn, status: 'finished'});
  send('prompt_open', {id: tool});
  assert.equal(snapshot().attention, undefined);
  assert.ok(snapshot().cue);
  assert.equal(JSON.stringify(publicPresence(snapshot())), '{"state":"finished","seconds":0}');
});

test('wrong scopes, extra data, gaps, epoch changes and overflow permanently invalidate a stream', () => {
  for (const invalid of [{scope: other}, {args: 'PRIVATE'}, {seq: 5}, {epoch: tool.slice(0, 32)}, {turn: ''}]) {
    const {send, snapshot} = replay();
    send('turn_start', {turn});
    assert.equal(send('turn_start', {turn, ...invalid}), false);
    assert.equal(snapshot().state, 'unknown');
    assert.equal(send('heartbeat'), false);
  }
  const {send, snapshot} = replay();
  send('turn_start', {turn});
  for (let i = 0; i < 128; i++)
    assert.ok(send('tool_end', {turn, id: i.toString(16).padStart(64, '0')}));
  assert.equal(send('tool_end', {turn, id: tool}), false);
  assert.equal(snapshot().state, 'unknown');
});

test('resync requires a fresh observed turn and emits no old cue', () => {
  const {send, snapshot, advance} = replay();
  send('turn_start', {turn});
  advance(3500);
  assert.equal(snapshot().state, 'unknown');
  assert.equal(send('heartbeat'), false);
  const newSource = replay();
  newSource.send('turn_end', {turn, status: 'finished'});
  newSource.send('prompt_open', {id: tool});
  assert.equal(newSource.snapshot().state, 'unknown');
  newSource.send('turn_start', {turn: other});
  assert.equal(newSource.snapshot().state, 'working');
  assert.equal(newSource.snapshot().attention, undefined);
});

test('observer serial negotiation retains compatibility with KB1 panels', () => {
  const link = panelLink();
  const p = {observer: true, state: 'working', category: 'multiple', count: 2,
    card: '1234567812345678', cue: true, attention: true, seconds: 4};
  link.receive('KB1 READY', 0);
  assert.match(link.frame(p, 1), /^KB1 [0-9a-f]{8} W 4/);
  link.receive('KB3 READY', 2);
  assert.equal(link.frame(p, 3), 'KB3 W 4 M 2 1 1234567812345678 0\n');
  assert.equal(link.frame(p, 4), 'KB3 W 4 M 2 1 1234567812345678 1\n');
  assert.equal(link.frame({observer: true, state: 'unknown'}, 5), 'KB3 U 0 - 0 0 0000000000000000 0\n');
  assert.equal(link.frame(p, 5000), null);
});

test('failure cards remain valid for panels without the error cue', () => {
  const link = panelLink();
  const failed = {observer: true, state: 'failed', seconds: 0,
    card: '1234567812345678', cue: true};
  link.receive('KB3 READY', 0);
  link.frame(failed, 1);
  assert.match(link.frame(failed, 2).trim(), / F 0 - 0 0 [0-9a-f]+ 0$/);
  link.receive('KB3 ERROR READY', 3);
  assert.match(link.frame(failed, 4).trim(), / F 0 - 0 0 [0-9a-f]+ 1$/);
  link.receive('KB3 READY', 4004);
  assert.match(link.frame(failed, 4005).trim(), / F 0 - 0 0 [0-9a-f]+ 0$/);
});


test('legacy completion expires at 20 seconds and new work supersedes it', () => {
  const {send, snapshot, advance} = replay();
  send('turn_start', {turn});
  send('turn_end', {turn, status: 'finished'});
  for (let i = 0; i < 19; i++) { advance(1000); send('heartbeat'); }
  advance(999); send('heartbeat');
  assert.equal(snapshot().state, 'finished');
  advance(1); send('heartbeat');
  assert.equal(snapshot().state, 'unknown');
  send('turn_start', {turn: other});
  assert.equal(snapshot().state, 'working');
  send('turn_end', {turn: other, status: 'finished'});
  send('turn_start', {turn: tool});
  assert.equal(snapshot().state, 'working');
});
