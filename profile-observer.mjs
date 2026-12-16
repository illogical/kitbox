import {createHmac, randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {chmodSync, lstatSync} from 'node:fs';
import {dirname, isAbsolute} from 'node:path';

const hash = /^[0-9a-f]{64}$/;
const categories = new Set(['file', 'search', 'web', 'run', 'edit', 'generic']);
const statuses = new Set(['finished', 'failed', 'interrupted', 'unknown']);
const turnLimit = 30 * 60_000, promptLimit = 5 * 60_000, noticeLimit = 15 * 60_000;
const captions = {file: 'Reading a file', search: 'Searching files', web: 'Using the web',
  run: 'Running a tool', edit: 'Editing a file', generic: 'Using a tool'};
const unknown = () => ({observer: true, state: 'unknown'});
function cardID() {
  let id;
  do { id = randomBytes(8).toString('hex'); } while (id === '0000000000000000');
  return id;
}
const eventFields = new Map(Object.entries({
  turn_start: ['session', 'turn'], turn_end: ['session', 'turn', 'status'],
  tool_start: ['session', 'turn', 'id', 'category'], tool_end: ['session', 'turn', 'id'],
  prompt_open: ['session', 'id'], prompt_settled: ['session', 'id'],
}));

// Reducer only: the transport must authenticate each expected source and validate its stream.
export function profileObserver(expectedSources, clock = () => performance.now()) {
  if (!Array.isArray(expectedSources) || !expectedSources.length ||
      expectedSources.some(id => typeof id !== 'string' || !id) ||
      new Set(expectedSources).size !== expectedSources.length)
    throw Error('Expected distinct observer source identities');
  const sources = new Map(expectedSources.map(id => [id, {connected: false, fresh: false}]));
  const turns = new Map(), prompts = new Map(), terminal = new Map(), notices = [];
  let overflow = false;
  const key = (session, id) => `${session}:${id}`;

  function invalidate(source) {
    const state = sources.get(source);
    state.connected = false;
    state.fresh = false;
    for (const [id, turn] of turns) if (turn.source === source) turns.delete(id);
    for (const [id, prompt] of prompts) if (prompt.source === source) prompts.delete(id);
    for (const [id, event] of terminal) if (event.source === source) terminal.delete(id);
    for (let i = notices.length - 1; i >= 0; i--)
      if (notices[i].source === source) notices.splice(i, 1);
  }

  function expire(now) {
    for (const turn of turns.values()) {
      if (now - turn.started >= turnLimit) invalidate(turn.source);
    }
    for (const prompt of prompts.values())
      if (now - prompt.opened >= promptLimit) prompt.closed = true;
    for (let i = notices.length - 1; i >= 0; i--)
      if (now - notices[i].at >= noticeLimit) notices.splice(i, 1);
  }

  function addNotice(event) {
    if (notices.length === 16) {
      const completed = notices.findIndex(n => n.status === 'finished');
      notices.splice(completed < 0 ? 0 : completed, 1);
      overflow = true;
    }
    notices.push(event);
  }

  function receive(source, event) {
    const state = sources.get(source);
    if (!state?.connected) return false;
    const now = clock();
    expire(now);
    if (!state.connected) return false;
    const fields = eventFields.get(event?.kind);
    if (!fields || Object.keys(event).length !== fields.length + 1 ||
        !fields.every(field => typeof event[field] === 'string') ||
        !hash.test(event.session) || ('turn' in event && !hash.test(event.turn)) ||
        ('id' in event && !hash.test(event.id)) ||
        ('status' in event && !statuses.has(event.status)) ||
        ('category' in event && !categories.has(event.category))) {
      invalidate(source);
      return false;
    }
    const turnKey = event.turn && key(event.session, event.turn);
    const promptKey = event.id && key(event.session, event.id);
    const turn = turns.get(turnKey);
    if ((turn && turn.source !== source) ||
        (terminal.has(turnKey) && terminal.get(turnKey).source !== source) ||
        (event.kind.startsWith('prompt_') && prompts.has(promptKey) &&
         prompts.get(promptKey).source !== source)) {
      invalidate(source);
      return false;
    }
    switch (event.kind) {
      case 'turn_start':
        if (terminal.has(turnKey) || turn) break;
        if (turns.size >= 256) { invalidate(source); return false; }
        turns.set(turnKey, {source, session: event.session, started: now, tools: new Map()});
        break;
      case 'turn_end':
        if (terminal.has(turnKey)) break;
        if (terminal.size >= 512) { invalidate(source); return false; }
        terminal.set(turnKey, {source, at: now});
        if (!turn) break;
        turns.delete(turnKey);
        if (event.status === 'unknown') { invalidate(source); return false; }
        addNotice({source, status: event.status, at: now, card: cardID()});
        break;
      case 'tool_start':
      case 'tool_end':
        if (!turn) break;
        if (!turn.tools.has(event.id) && turn.tools.size >= 128) {
          invalidate(source);
          return false;
        }
        if (event.kind === 'tool_end') turn.tools.set(event.id, null);
        else if (!turn.tools.has(event.id)) turn.tools.set(event.id, event.category);
        break;
      case 'prompt_open':
        if (prompts.has(promptKey)) break;
        if (prompts.size >= 128) { invalidate(source); return false; }
        prompts.set(promptKey, {source, opened: now, card: cardID(), dismissed: false, closed: !state.fresh});
        break;
      case 'prompt_settled':
        if (prompts.has(promptKey)) prompts.get(promptKey).closed = true;
        else {
          if (prompts.size >= 128) { invalidate(source); return false; }
          prompts.set(promptKey, {source, opened: now, closed: true});
        }
        break;
    }
    return true;
  }

  function snapshot() {
    const now = clock();
    expire(now);
    if ([...sources.values()].some(s => !s.connected || !s.fresh)) return unknown();
    const prompt = [...prompts.values()].find(p => !p.closed && !p.dismissed);
    const active = [...turns.values()];
    if (prompt) return {observer: true, state: 'working', attention: true, card: prompt.card,
      seconds: Math.floor((now - prompt.opened) / 1000), cue: now - prompt.opened < 2000, overflow};
    if (active.length) {
      const tools = active.flatMap(t => [...t.tools.values()].filter(Boolean));
      const result = {observer: true, state: 'working',
        seconds: Math.floor((now - Math.min(...active.map(t => t.started))) / 1000), overflow};
      if (tools.length === 1) Object.assign(result, {category: tools[0], count: 1, current: captions[tools[0]]});
      else if (tools.length > 1) Object.assign(result, {category: 'multiple', count: tools.length,
        current: `${tools.length} tools active`});
      return result;
    }
    const notice = notices.find(n => n.status !== 'finished') ?? notices[0];
    if (!notice) return unknown();
    return {observer: true, state: notice.status, card: notice.card, overflow,
      seconds: Math.floor((now - notice.at) / 1000),
      cue: notice.status !== 'interrupted' && now - notice.at < 2000};
  }

  return {
    connect(source) {
      if (!sources.has(source)) throw Error('Unexpected observer source');
      invalidate(source);
      sources.get(source).connected = true;
    },
    // Only a separately verified, race-free quiescence check may call this.
    confirmEmptySource(source) {
      const state = sources.get(source);
      if (!state?.connected || [...turns.values()].some(turn => turn.source === source))
        throw Error('Cannot establish an incomplete observer source');
      state.fresh = true;
    },
    disconnect(source) {
      if (!sources.has(source)) throw Error('Unexpected observer source');
      invalidate(source);
    },
    receive,
    snapshot,
    dismiss(card) {
      if (snapshot().card !== card) return false;
      const prompt = [...prompts.values()].find(p => p.card === card);
      if (prompt) { prompt.dismissed = true; return true; }
      const index = notices.findIndex(n => n.card === card);
      if (index < 0) return false;
      notices.splice(index, 1);
      return true;
    },
  };
}

function digest(key, ...parts) {
  return createHmac('sha256', Buffer.from(key, 'hex')).update(parts.join('\0')).digest('hex');
}

export function connectProfileObserver(env = process.env) {
  const path = env.KITBOX_OBSERVER_SOCKET, key = env.KITBOX_OBSERVER_KEY;
  const profile = env.KITBOX_OBSERVER_PROFILE;
  const names = env.KITBOX_OBSERVER_SOURCES?.split(',') ?? [];
  if (!path || !isAbsolute(path) || !/^[0-9a-f]{64}$/.test(key ?? '') ||
      !profile || !isAbsolute(profile) || !names.length || names.length > 16 ||
      names.some(name => !/^[A-Za-z0-9_-]{1,64}$/.test(name)) ||
      new Set(names).size !== names.length)
    throw Error('Set the private observer socket, key, profile and expected source names');
  const dir = lstatSync(dirname(path));
  if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o7777) !== 0o700)
    throw Error('Observer socket directory must be private and owned by the bridge user');
  const scope = digest(key, 'scope', profile);
  const expected = names.map(name => digest(key, 'source', profile, name));
  const reducer = profileObserver(expected);
  const owners = new Map(), sockets = new Set();
  const server = createServer(socket => {
    sockets.add(socket);
    let tail = '', source, epoch, sequence = 0, deadline = 0, timer;
    function armDeadline() {
      clearTimeout(timer);
      deadline = performance.now() + 3500;
      timer = setTimeout(() => socket.destroy(), 3500);
      timer.unref();
    }
    armDeadline();
    socket.on('error', () => console.warn('Profile observer connection error'));
    socket.on('close', () => {
      clearTimeout(timer);
      sockets.delete(socket);
      if (source && owners.get(source) === socket) {
        owners.delete(source);
        reducer.disconnect(source);
      }
    });
    socket.on('data', data => {
      for (const byte of data) {
        if (byte !== 10) {
          if (byte < 32 || byte > 126 || tail.length >= 768) { socket.destroy(); return; }
          tail += String.fromCharCode(byte);
          continue;
        }
        let frame;
        try { frame = JSON.parse(tail); } catch { socket.destroy(); return; }
        tail = '';
        if (!frame || typeof frame !== 'object' || Array.isArray(frame) ||
            frame.v !== 2 || frame.scope !== scope || !expected.includes(frame.source) ||
            typeof frame.epoch !== 'string' || !/^[0-9a-f]{32}$/.test(frame.epoch) ||
            !Number.isSafeInteger(frame.seq) || frame.seq !== sequence ||
            performance.now() >= deadline ||
            (source && (frame.source !== source || frame.epoch !== epoch)) ||
            (!source && (frame.kind !== 'hello' || owners.has(frame.source)))) {
          socket.destroy();
          return;
        }
        const {v, scope: frameScope, source: frameSource, epoch: frameEpoch, seq, ...event} = frame;
        if (!source) {
          if (Object.keys(event).length !== 1) { socket.destroy(); return; }
          source = frameSource;
          epoch = frameEpoch;
          owners.set(source, socket);
          reducer.connect(source);
          socket.write('+');
        } else if (event.kind === 'heartbeat') {
          if (Object.keys(event).length !== 1) { socket.destroy(); return; }
        } else if (!reducer.receive(source, event)) {
          socket.destroy();
          return;
        }
        sequence++;
        armDeadline();
      }
    });
  });
  server.maxConnections = expected.length + 4;
  server.on('error', err => console.warn(`Profile observer unavailable: ${err.code ?? 'socket error'}`));
  const mask = process.umask(0o077);
  try {
    server.listen(path, () => {
      try { chmodSync(path, 0o600); }
      catch (err) {
        console.warn(`Profile observer unavailable: ${err.code ?? 'socket permission error'}`);
        server.close();
      }
    });
  } finally {
    process.umask(mask);
  }
  const snapshot = () => reducer.snapshot();
  snapshot.dismiss = card => reducer.dismiss(card);
  snapshot.close = done => {
    for (const socket of sockets) socket.destroy();
    server.close(done);
  };
  return snapshot;
}
