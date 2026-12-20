import {createHmac, randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {chmodSync, lstatSync} from 'node:fs';
import {dirname, isAbsolute} from 'node:path';
import {maxObservedTurns} from './profile-observer.mjs';

const field = {
  turn: /^[0-9a-f]{64}$/,
  id: /^[0-9a-f]{64}$/,
  category: /^(file|search|web|run|edit|generic)$/,
  status: /^(finished|failed|interrupted|unknown)$/,
};
const kinds = new Map(Object.entries({
  hello: [], heartbeat: [], turn_start: ['turn'], turn_end: ['turn', 'status'],
  tool_start: ['turn', 'id', 'category'], tool_end: ['turn', 'id'],
  prompt_open: ['id'], prompt_settled: ['id'],
}));
const captions = {file: 'Reading a file', search: 'Searching files', web: 'Using the web',
  run: 'Running a tool', edit: 'Editing a file', generic: 'Using a tool'};
const cardID = () => randomBytes(8).toString('hex');
const turnLimit = 30 * 60_000;
const promptLimit = 5 * 60_000;
const replyLimit = 15 * 60_000;
const completionLimit = 20_000;
const cueWindow = 2_000;
const unknown = () => ({state: 'unknown', observer: true});

export function pairedScope(key, profile, session) {
  return createHmac('sha256', Buffer.from(key, 'hex')).update(['scope', profile, session].join('\0')).digest('hex');
}

export function observerSession(scope, clock = () => performance.now()) {
  let epoch, seq = -1, last = -Infinity, invalid = false, turn = null;
  const turns = new Set();
  const prompts = new Map();

  function expire(now) {
    if (turn && now - (turn.ended ?? turn.started) >= (turn.ended === undefined ? turnLimit : turn.state === 'finished' ? completionLimit : replyLimit))
      turn = null;
    for (const [id, prompt] of prompts) {
      const age = now - prompt.opened;
      if (age >= replyLimit) prompts.delete(id);
      else if (age >= promptLimit) prompt.closed = true;
    }
  }

  function rememberTurn(id) {
    turns.add(id);
    if (turns.size > 256) turns.delete(turns.values().next().value);
  }

  function apply(event, now) {
    const {kind, id} = event;
    if (kind === 'turn_start') {
      if (turns.has(event.turn)) return true;
      rememberTurn(event.turn);
      turn = {id: event.turn, started: now, state: 'working', tools: new Map()};
      for (const prompt of prompts.values()) prompt.closed = true;
    } else if (kind === 'prompt_open' || kind === 'prompt_settled') {
      if (kind === 'prompt_settled') {
        if (prompts.has(id)) prompts.get(id).closed = true;
        else prompts.set(id, {closed: true, opened: now});
      } else if (turn && turn.ended === undefined && !prompts.has(id)) {
        prompts.set(id, {opened: now, card: cardID()});
      }
      if (prompts.size > 128) return false;
    } else if (kind === 'turn_end') {
      rememberTurn(event.turn);
      if (event.turn === turn?.id && turn.ended === undefined) {
        turn.state = event.status;
        turn.ended = now;
        turn.card = cardID();
        for (const prompt of prompts.values()) prompt.closed = true;
      }
    } else if ((kind === 'tool_end' || kind === 'tool_start') &&
               event.turn === turn?.id && turn.ended === undefined) {
      if (kind === 'tool_end') turn.tools.set(id, null);
      else if (!turn.tools.has(id)) turn.tools.set(id, event.category);
      if (turn.tools.size > 128) return false;
    }
    return true;
  }

  return {
    receive(event) {
      if (invalid) return false;
      const now = clock();
      const fields = kinds.get(event?.kind);
      if (!fields || Object.keys(event).length !== fields.length + 5 ||
          event.v !== 1 || event.scope !== scope ||
          typeof event.epoch !== 'string' || !/^[0-9a-f]{32}$/.test(event.epoch) ||
          !Number.isSafeInteger(event.seq) || event.seq !== seq + 1 ||
          (seq === -1 ? event.kind !== 'hello' : event.kind === 'hello' || event.epoch !== epoch || now - last >= 3500) ||
          !fields.every(key => typeof event[key] === 'string' && field[key].test(event[key]))) {
        invalid = true;
        return false;
      }
      seq = event.seq;
      epoch = event.epoch;
      last = now;
      expire(now);
      if (!apply(event, now)) invalid = true;
      return !invalid;
    },
    snapshot() {
      const now = clock();
      if (invalid || now - last >= 3500) return unknown();
      expire(now);
      if (!turn || turn.state === 'unknown') return unknown();
      const seconds = Math.floor((now - (turn.ended ?? turn.started)) / 1000);
      const result = {observer: true, state: turn.state, seconds};
      if (turn.ended !== undefined)
        return {...result, card: turn.card, cue: ['finished', 'failed'].includes(turn.state) && now - turn.ended < cueWindow};
      const active = [...turn.tools.values()].filter(Boolean);
      const category = active.length > 1 ? 'multiple' : active[0];
      if (category) Object.assign(result, {category, count: active.length,
        current: category === 'multiple' ? `${active.length} tools active` : captions[category]});
      const prompt = [...prompts.values()].find(p => !p.closed);
      if (prompt) Object.assign(result, {attention: true, card: prompt.card, cue: now - prompt.opened < cueWindow});
      return result;
    },
  };
}

// Project the existing preview schema explicitly. Panel data never enters HTTP.
export function publicPresence(p) {
  const {state, current, seconds, last, recent, duration, tools} = p;
  if (p.observer && !['working', 'finished'].includes(state)) return {state: 'unknown'};
  return {state, current, seconds, last, recent, duration, tools};
}

export function publicProfilePresence(p) {
  const result = {state: p.state === 'finished' ? 'finished' : p.active > 0 ? 'working' : 'unknown'};
  const seconds = result.state === 'working' ? p.workingSeconds : result.state === 'finished' ? p.seconds : undefined;
  if (Number.isSafeInteger(seconds) && seconds >= 0) result.seconds = seconds;
  if (result.state === 'working' && !p.attention && p.current) result.current = p.current;
  result.observerConnection = ['some', 'all'].includes(p.connection) ? p.connection : 'none';
  result.tracking = ['limited', 'current'].includes(p.tracking) ? p.tracking : 'initializing';
  if (Number.isSafeInteger(p.active) && p.active >= 0 && p.active <= maxObservedTurns)
    result.observedActive = p.active;
  if (p.overflow === true) result.overflow = true;
  if (['failed', 'interrupted'].includes(p.state)) result.activityStatus = 'notice';
  return result;
}

export function connectObserver(env = process.env) {
  const path = env.KITBOX_OBSERVER_SOCKET;
  const key = env.KITBOX_OBSERVER_KEY;
  const profile = env.KITBOX_OBSERVER_PROFILE;
  const session = env.KITBOX_SESSION;
  if (!path || !isAbsolute(path) || !/^[0-9a-f]{64}$/.test(key ?? '') ||
      !profile || !isAbsolute(profile) || !session || session.length > 256)
    throw Error('Set the private observer socket, pairing key, profile and session');
  const dir = lstatSync(dirname(path));
  if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o7777) !== 0o700)
    throw Error('Observer socket directory must be private and owned by the bridge user');
  const scope = pairedScope(key, profile, session);
  const probe = env.KITBOX_OBSERVER_PROBE === '1';
  let source;
  const sockets = new Set();
  const server = createServer(socket => {
    // A stream may establish ownership only by sending a valid paired hello.
    sockets.add(socket);
    let tail = '', paired = false, connectedAt;
    const reader = observerSession(scope);
    socket.setTimeout(3500, () => socket.destroy());
    socket.on('error', () => {});
    socket.on('close', () => {
      sockets.delete(socket);
      if (source === reader) source = undefined;
    });
    socket.on('data', data => {
      for (const byte of data) {
        if (byte === 10) {
          let event;
          try { event = JSON.parse(tail); } catch {}
          tail = '';
          if ((!paired && source) || !reader.receive(event)) {
            if (source === reader) source = undefined;
            socket.destroy();
            return;
          }
          if (!paired) {
            paired = true;
            source = reader;
            connectedAt = performance.now();
            socket.write('+');
          }
          if (probe && event.kind !== 'heartbeat') {
            const turn = Object.hasOwn(event, 'turn') ? 'present' : 'absent';
            const id = Object.hasOwn(event, 'id') ? 'present' : 'absent';
            console.log(`observer +${Math.round(performance.now() - connectedAt)}ms ${event.kind} turn=${turn} id=${id}`);
          }
        } else if (byte < 32 || byte > 126 || tail.length >= 512) {
          if (source === reader) source = undefined;
          socket.destroy();
          return;
        } else tail += String.fromCharCode(byte);
      }
    });
  });
  server.maxConnections = 4;
  server.on('error', () => {
    console.warn('Observer unavailable: check the private socket');
  });
  const mask = process.umask(0o077);
  try {
    server.listen(path, () => {
      try { chmodSync(path, 0o600); } catch { server.close(); }
    });
  } finally {
    process.umask(mask);
  }
  const snapshot = () => source?.snapshot() ?? unknown();
  snapshot.close = done => {
    for (const socket of sockets) socket.destroy();
    server.close(done);
  };
  return snapshot;
}
