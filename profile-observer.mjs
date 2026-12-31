import {createHash, createHmac, randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {chmodSync, lstatSync} from 'node:fs';
import {dirname, isAbsolute} from 'node:path';

const hash = /^[0-9a-f]{64}$/;
const categories = new Set(['file', 'search', 'web', 'run', 'edit', 'generic']);
const statuses = new Set(['finished', 'failed', 'interrupted', 'unknown']);
const turnLimit = 30 * 60_000, promptLimit = 5 * 60_000, noticeLimit = 15 * 60_000;
const completionLimit = 20_000;
const maxTurns = 256, maxPrompts = 128, maxTools = 512, maxSources = 16;
export const maxObservedTurns = maxTurns * maxSources;
const captions = {file: 'Reading a file', search: 'Searching files', web: 'Using the web',
  run: 'Running a tool', edit: 'Editing a file', generic: 'Using a tool'};
const steps = {file: 'reading_file', search: 'searching_files', web: 'using_web',
  run: 'running_tool', edit: 'editing_file', generic: 'using_tool'};
const outcomes = {finished: 'success', failed: 'failed', interrupted: 'ended', unknown: 'ended'};
// Webhook receivers can tell two turns apart. They cannot trace either back to Hermes.
const opaque = (kind, id) => createHash('sha256').update(`${kind}\0${id}`).digest('hex').slice(0, 24);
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
export function profileObserver(expectedSources, clock = () => performance.now(), ended = () => {}) {
  if (!Array.isArray(expectedSources) || !expectedSources.length || expectedSources.length > maxSources ||
      expectedSources.some(id => typeof id !== 'string' || !id) ||
      new Set(expectedSources).size !== expectedSources.length)
    throw Error('Expected distinct observer source identities');
  const sources = new Map(expectedSources.map(id => [id, {connected: false, ready: false, coverage: 'limited'}]));
  const turns = new Map(), prompts = new Map(), terminal = new Map(), notices = [];
  const dismissed = new Set();
  // Work dropped at a time limit may still be going on. Until then, nothing may read as having ended.
  const doubts = new Map(), dropped = new Map();
  let overflow = false;
  // Event ages compare activity across independent publishers, even when delivery is reordered.
  let latestActivity = -Infinity;
  const key = (session, id) => `${session}:${id}`;

  const wallTime = at => Math.round(Date.now() - (clock() - at));

  function rememberTerminal(id, source, now) {
    if (!terminal.has(id) && terminal.size >= 512) {
      const oldest = terminal.keys().next().value;
      sources.get(terminal.get(oldest).source).coverage = 'limited';
      terminal.delete(oldest);
    }
    terminal.set(id, {source, at: now});
  }

  function invalidate(source) {
    const state = sources.get(source);
    state.connected = false;
    state.ready = false;
    state.coverage = 'limited';
    dropped.set(source, [...(dropped.get(source) ?? []),
      ...[...turns].filter(([, t]) => t.source === source).map(([id, t]) => ({id, since: t.started, limit: turnLimit})),
      ...[...prompts].filter(([, p]) => p.source === source && !p.closed).map(([id, p]) => ({id, since: p.opened, limit: promptLimit}))]
      .slice(-(maxTurns + maxPrompts)));
    for (const [id, turn] of turns) if (turn.source === source) turns.delete(id);
    for (const [id, prompt] of prompts) if (prompt.source === source) prompts.delete(id);
    for (const [id, event] of terminal) if (event.source === source) terminal.delete(id);
    for (let i = notices.length - 1; i >= 0; i--)
      if (notices[i].source === source) notices.splice(i, 1);
  }

  function expire(now) {
    for (const [id, until] of doubts) if (now >= until) doubts.delete(id);
    for (const [id, turn] of turns) {
      if (now - turn.started >= turnLimit) {
        turns.delete(id);
        doubts.set(id, now + turnLimit);
        sources.get(turn.source).coverage = 'limited';
        rememberTerminal(id, turn.source, now);
      }
    }
    for (const [id, prompt] of prompts) {
      if (!prompt.closed && now - prompt.opened >= promptLimit) {
        prompt.closed = true;
        doubts.set(id, now + promptLimit);
        sources.get(prompt.source).coverage = 'limited';
      }
      if (prompt.closed && now - prompt.opened >= noticeLimit) {
        sources.get(prompt.source).coverage = 'limited';
        prompts.delete(id);
      }
    }
    for (const [id, event] of terminal) {
      if (now - event.at >= noticeLimit) {
        sources.get(event.source).coverage = 'limited';
        terminal.delete(id);
      }
    }
    for (let i = notices.length - 1; i >= 0; i--)
      if (now - notices[i].at >= (notices[i].status === 'finished' ? completionLimit : noticeLimit)) notices.splice(i, 1);
  }

  function clearCompletions() {
    for (let i = notices.length - 1; i >= 0; i--)
      if (notices[i].status === 'finished') notices.splice(i, 1);
  }

  function observeActivity(at) {
    latestActivity = Math.max(latestActivity, at);
    clearCompletions();
  }

  function addNotice(event) {
    if (notices.length === 16) {
      const completed = notices.findIndex(n => n.status === 'finished');
      notices.splice(completed < 0 ? 0 : completed, 1);
      overflow = true;
    }
    notices.push(event);
  }

  function hasVisiblePrompt() {
    return [...prompts.values()].some(p => !p.closed && !p.dismissed);
  }

  function receive(source, event, age = 0) {
    const state = sources.get(source);
    if (!state?.connected || !state.ready) return false;
    const now = clock();
    const observed = now - age;
    expire(now);
    if (!state.connected) return false;
    const fields = eventFields.get(event?.kind);
    const hasCard = event?.kind === 'prompt_open' && Object.hasOwn(event, 'card');
    if (!fields || Object.keys(event).length !== fields.length + 1 + Number(hasCard) ||
        !fields.every(field => typeof event[field] === 'string') ||
        !hash.test(event.session) || ('turn' in event && !hash.test(event.turn)) ||
        ('id' in event && !hash.test(event.id)) ||
        (hasCard && (typeof event.card !== 'string' || !/^(?!0{16})[0-9a-f]{16}$/.test(event.card))) ||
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
        if ([...turns.values()].filter(t => t.source === source).length >= maxTurns) {
          invalidate(source); return false;
        }
        observeActivity(observed);
        turns.set(turnKey, {source, session: event.session, started: observed, at: wallTime(observed), tools: new Map()});
        break;
      case 'turn_end':
        doubts.delete(turnKey);
        if (terminal.has(turnKey)) break;
        rememberTerminal(turnKey, source, now);
        if (!turn) break;
        turns.delete(turnKey);
        ended({key: opaque('turn', turnKey), agent: 'kit', outcome: outcomes[event.status], startedAt: turn.at,
          endedAt: wallTime(observed), session: opaque('session', event.session)});
        const superseded = observed < latestActivity;
        latestActivity = Math.max(latestActivity, observed);
        if (event.status === 'unknown') { state.coverage = 'limited'; break; }
        // Success is a brief cue, never a backlog behind newer work or attention.
        if (event.status === 'finished' && (superseded || age >= completionLimit ||
            turns.size || [...prompts.values()].some(p => !p.closed) || notices.length)) break;
        addNotice({source, status: event.status, at: observed, card: cardID(),
          cueEligible: turns.size === 0 && !hasVisiblePrompt() && notices.length === 0});
        break;
      case 'tool_start':
      case 'tool_end':
        if (!turn) break;
        if (!turn.tools.has(event.id)) {
          if (event.kind === 'tool_start' && ([...turn.tools.values()].filter(Boolean).length >= 128 ||
              [...turns.values()].filter(t => t.source === source)
                .reduce((count, t) => count + [...t.tools.values()].filter(Boolean).length, 0) >= maxTools)) {
            invalidate(source);
            return false;
          }
          if (turn.tools.size >= 512) {
            const oldest = [...turn.tools].find(([, category]) => category === null);
            if (oldest) {
              state.coverage = 'limited';
              turn.tools.delete(oldest[0]);
            }
          }
        }
        if (event.kind === 'tool_end') turn.tools.set(event.id, null);
        else if (!turn.tools.has(event.id)) turn.tools.set(event.id, event.category);
        break;
      case 'prompt_open':
        if (prompts.has(promptKey)) break;
        if (hasCard && ([...prompts.values()].some(p => !p.closed && p.card === event.card) ||
            notices.some(n => n.card === event.card))) {
          invalidate(source);
          return false;
        }
        if ([...prompts.values()].filter(p => p.source === source && !p.closed).length >= maxPrompts) {
          invalidate(source);
          return false;
        }
        if (prompts.size >= 512) {
          const oldest = [...prompts].find(([, prompt]) => prompt.closed);
          if (oldest) {
            sources.get(oldest[1].source).coverage = 'limited';
            prompts.delete(oldest[0]);
          }
        }
        observeActivity(observed);
        prompts.set(promptKey, {source, opened: observed, at: wallTime(observed), card: event.card ?? cardID(),
          dismissed: hasCard && dismissed.has(event.card), closed: false,
          cueEligible: !hasVisiblePrompt()});
        break;
      case 'prompt_settled':
        doubts.delete(promptKey);
        if (prompts.has(promptKey)) {
          const prompt = prompts.get(promptKey);
          if (!prompt.closed) latestActivity = Math.max(latestActivity, observed);
          prompt.closed = true;
        } else {
          if (prompts.size >= 512) {
            const oldest = [...prompts].find(([, prompt]) => prompt.closed);
            if (oldest) {
              sources.get(oldest[1].source).coverage = 'limited';
              prompts.delete(oldest[0]);
            }
          }
          prompts.set(promptKey, {source, opened: now, closed: true});
        }
        break;
    }
    return true;
  }

  function snapshot() {
    const now = clock();
    expire(now);
    const ready = [...sources.values()].filter(s => s.connected && s.ready);
    if (!ready.length) {
      const connected = [...sources.values()].filter(s => s.connected).length;
      return connected ? {...unknown(), connection: connected === sources.size ? 'all' : 'some',
        tracking: 'initializing'} : unknown();
    }
    const tracking = ready.length === sources.size && ready.every(s => s.coverage === 'current')
      ? 'current' : 'limited';
    const connection = [...sources.values()].every(s => s.connected) ? 'all' : 'some';
    const prompt = [...prompts.values()].find(p => !p.closed && !p.dismissed);
    const active = [...turns.values()];
    const workingSeconds = active.length ? Math.floor((now - Math.min(...active.map(t => t.started))) / 1000) : 0;
    const common = {observer: true, connection, tracking, active: active.length, workingSeconds, overflow};
    if (prompt) return {state: 'working', attention: true, card: prompt.card,
      seconds: Math.floor((now - prompt.opened) / 1000),
      cue: prompt.cueEligible && now - prompt.opened < 2000, ...common};
    if (active.length) {
      const tools = active.flatMap(t => [...t.tools.values()].filter(Boolean));
      const result = {state: 'working', seconds: workingSeconds, ...common};
      if (active.length > 1) result.current = `${active.length} activities in progress`;
      else if (tools.length === 1) Object.assign(result, {category: tools[0], count: 1, current: captions[tools[0]]});
      else if (tools.length > 1) Object.assign(result, {category: 'multiple', count: tools.length,
        current: `${tools.length} tools active`});
      return result;
    }
    const notice = notices.find(n => n.status !== 'finished') ?? notices[0];
    if (!notice) return {state: 'standing_by', ...common};
    return {state: notice.status, card: notice.card, ...common,
      seconds: Math.floor((now - notice.at) / 1000),
      cue: notice.cueEligible && notice.status !== 'interrupted' && now - notice.at < 2000};
  }

  function panelSnapshot() {
    const result = snapshot();
    const active = [...turns.values()];
    const tools = active.length === 1 ? [...active[0].tools.values()].filter(Boolean) : [];
    const ordered = [...prompts.values()].filter(p => !p.closed && !p.dismissed)
      .sort((a, b) => a.opened - b.opened)
      .map(p => ({kind: 'A', token: p.card}));
    if (!active.length) {
      for (const n of [...notices.filter(n => n.status !== 'finished'),
        ...notices.filter(n => n.status === 'finished')])
        ordered.push({kind: {failed: 'F', interrupted: 'I', finished: 'R'}[n.status], token: n.card});
    }
    return {...result, profilePanel: true, candidates: ordered.slice(0, 16),
      category: tools.length > 1 ? 'multiple' : tools[0], count: tools.length,
      overflow: result.overflow || ordered.length > 16};
  }

  // For webhooks: categories, times and opaque keys. A dismissed prompt still waits for the owner.
  function activity() {
    expire(clock());
    const ready = [...sources.values()].filter(s => s.connected && s.ready).length;
    return {
      sees: !ready ? 'none' : ready === sources.size && !doubts.size ? 'all' : 'some',
      turns: [...turns].map(([id, t]) => ({key: opaque('turn', id), agent: 'kit', startedAt: t.at,
        step: steps[[...t.tools.values()].filter(Boolean).at(-1)]})),
      waiting: [...prompts].filter(([, p]) => !p.closed).map(([id, p]) => ({key: opaque('prompt', id), agent: 'kit', since: p.at})),
    };
  }

  return {
    activity,
    connect(source) {
      if (!sources.has(source)) throw Error('Unexpected observer source');
      invalidate(source);
      sources.get(source).connected = true;
    },
    // Called only after the transport has validated a complete replacement snapshot.
    snapshotReady(source, coverage = 'limited') {
      const state = sources.get(source);
      if (!state?.connected || !['limited', 'current'].includes(coverage))
        throw Error('Cannot accept an invalid observer source snapshot');
      state.ready = true;
      state.coverage = coverage;
    },
    replace(source, records, coverage) {
      const state = sources.get(source);
      if (!state?.connected || coverage !== 'limited') return false;
      const now = clock();
      const incomingTurns = new Map(), incomingPrompts = new Map();
      const cards = new Set([...prompts.values()].filter(p => p.source !== source && !p.closed)
        .map(p => p.card).concat(notices.map(n => n.card)));
      for (const record of records) {
        if (record.kind === 'snapshot_turn') {
          const id = key(record.session, record.turn);
          if (incomingTurns.has(id) || (turns.has(id) && turns.get(id).source !== source) ||
              (terminal.has(id) && terminal.get(id).source !== source)) return false;
          incomingTurns.set(id, {source, session: record.session, started: now - record.age,
            at: wallTime(now - record.age), tools: new Map()});
        } else if (record.kind === 'snapshot_tool') {
          const turn = incomingTurns.get(key(record.session, record.turn));
          if (!turn || turn.tools.has(record.id) || turn.tools.size >= 128) return false;
          turn.tools.set(record.id, record.category);
        } else if (record.kind === 'snapshot_prompt') {
          const id = key(record.session, record.id);
          if (incomingPrompts.has(id) || cards.has(record.card) ||
              (prompts.has(id) && prompts.get(id).source !== source)) return false;
          cards.add(record.card);
          incomingPrompts.set(id, {source, opened: now - record.age, at: wallTime(now - record.age), card: record.card,
            dismissed: dismissed.has(record.card), closed: false, cueEligible: false});
        } else return false;
      }
      if (incomingTurns.size > maxTurns || incomingPrompts.size > maxPrompts)
        return false;
      // The publisher drops work at the same limits. Gone at that age does not mean over.
      for (const {id, since, limit} of dropped.get(source) ?? [])
        if (!incomingTurns.has(id) && !incomingPrompts.has(id) && now - since >= limit - 10_000) doubts.set(id, now + limit);
      dropped.delete(source);
      for (const [id, turn] of turns) if (turn.source === source) turns.delete(id);
      for (const [id, prompt] of prompts) if (prompt.source === source) prompts.delete(id);
      for (const [id, turn] of incomingTurns) turns.set(id, turn);
      for (const [id, prompt] of incomingPrompts) prompts.set(id, prompt);
      if (incomingTurns.size || incomingPrompts.size)
        observeActivity(Math.max(...[...incomingTurns.values()].map(t => t.started),
          ...[...incomingPrompts.values()].map(p => p.opened)));
      state.ready = true;
      state.coverage = coverage;
      return true;
    },
    disconnect(source) {
      if (!sources.has(source)) throw Error('Unexpected observer source');
      invalidate(source);
    },
    receive,
    snapshot,
    panelSnapshot,
    dismiss(card) {
      if (snapshot().card !== card) return false;
      const prompt = [...prompts.values()].find(p => p.card === card);
      if (prompt) {
        prompt.dismissed = true;
        dismissed.add(card);
        if (dismissed.size > 512) dismissed.delete(dismissed.values().next().value);
        return true;
      }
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
      !profile || !isAbsolute(profile) || !names.length || names.length > maxSources ||
      names.some(name => !/^[A-Za-z0-9_-]{1,64}$/.test(name)) ||
      new Set(names).size !== names.length)
    throw Error('Set the private observer socket, key, profile and expected source names');
  const dir = lstatSync(dirname(path));
  if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o7777) !== 0o700)
    throw Error('Observer socket directory must be private and owned by the bridge user');
  const scope = digest(key, 'scope', profile);
  const expected = names.map(name => digest(key, 'source', profile, name));
  const watchers = [];
  const reducer = profileObserver(expected, undefined, result => { for (const w of watchers) w.ended(result); });
  const changed = () => { for (const w of watchers) w.changed(); };
  const owners = new Map(), sockets = new Set(), latest = new Map();
  const probe = env.KITBOX_OBSERVER_PROBE === '1';
  const server = createServer(socket => {
    sockets.add(socket);
    let tail = '', source, epoch, tracker, sequence = 0, deadline = 0, timer;
    let revision, assembly, assemblyTimer;
    const connectedAt = performance.now();
    function fail() {
      if (source && owners.get(source) === socket) {
        owners.delete(source);
        reducer.disconnect(source);
      }
      source = undefined;
      socket.destroy();
    }
    const exact = (object, fields) => object && typeof object === 'object' && !Array.isArray(object) &&
      Object.keys(object).length === fields.length && fields.every(field => Object.hasOwn(object, field));
    const validID = value => typeof value === 'string' && hash.test(value);
    const integer = value => Number.isSafeInteger(value) && value >= 0;
    function recordValid(record) {
      if (record.kind === 'snapshot_turn')
        return exact(record, ['kind', 'session', 'turn', 'age']) &&
          validID(record.session) && validID(record.turn) && integer(record.age) && record.age < turnLimit;
      if (record.kind === 'snapshot_tool')
        return exact(record, ['kind', 'session', 'turn', 'id', 'category']) &&
          validID(record.session) && validID(record.turn) && validID(record.id) && categories.has(record.category);
      if (record.kind === 'snapshot_prompt')
        return exact(record, ['kind', 'session', 'id', 'card', 'age']) &&
          validID(record.session) && validID(record.id) &&
          typeof record.card === 'string' && /^(?!0{16})[0-9a-f]{16}$/.test(record.card) &&
          integer(record.age) && record.age < promptLimit;
      return false;
    }
    function armDeadline() {
      clearTimeout(timer);
      deadline = performance.now() + 3500;
      timer = setTimeout(fail, 3500);
      timer.unref();
    }
    armDeadline();
    socket.on('error', () => console.warn('Profile observer connection error'));
    socket.on('close', () => {
      clearTimeout(timer);
      clearTimeout(assemblyTimer);
      sockets.delete(socket);
      if (source && owners.get(source) === socket) {
        owners.delete(source);
        reducer.disconnect(source);
      }
    });
    socket.on('data', data => {
      for (const byte of data) {
        if (byte !== 10) {
          if (byte < 32 || byte > 126 || tail.length >= 1023) { fail(); return; }
          tail += String.fromCharCode(byte);
          continue;
        }
        let frame;
        try { frame = JSON.parse(tail); } catch { fail(); return; }
        tail = '';
        if (!frame || typeof frame !== 'object' || Array.isArray(frame) ||
            frame.v !== 3 || frame.scope !== scope || !expected.includes(frame.source) ||
            typeof frame.epoch !== 'string' || !/^[0-9a-f]{32}$/.test(frame.epoch) ||
            typeof frame.tracker !== 'string' || !/^[0-9a-f]{32}$/.test(frame.tracker) ||
            !Number.isSafeInteger(frame.seq) || frame.seq !== sequence ||
            performance.now() >= deadline || (assembly && performance.now() - assembly.started >= 5000) ||
            (source && (frame.source !== source || frame.epoch !== epoch || frame.tracker !== tracker)) ||
            (!source && (frame.kind !== 'hello' || owners.has(frame.source) ||
              latest.get(frame.source)?.epochs.has(frame.epoch)))) {
          fail();
          return;
        }
        const {v, scope: frameScope, source: frameSource, epoch: frameEpoch,
          tracker: frameTracker, seq, ...event} = frame;
        if (!source) {
          if (!exact(event, ['kind'])) { fail(); return; }
          source = frameSource;
          epoch = frameEpoch;
          tracker = frameTracker;
          const previous = latest.get(source);
          const epochs = previous?.epochs ?? new Set();
          epochs.add(epoch);
          if (epochs.size > 32) epochs.delete(epochs.values().next().value);
          latest.set(source, {epochs, tracker: previous?.tracker, revision: previous?.revision});
          owners.set(source, socket);
          reducer.connect(source);
          socket.write('+');
        } else if (event.kind === 'snapshot_begin' && !assembly && revision === undefined) {
          const previous = latest.get(source);
          if (!exact(event, ['kind', 'rev', 'coverage']) || !integer(event.rev) ||
              (previous.tracker === tracker && event.rev < previous.revision) ||
              event.coverage !== 'limited') { fail(); return; }
          assembly = {rev: event.rev, started: performance.now(), records: [], counts: [0, 0, 0]};
          assemblyTimer = setTimeout(fail, 5000);
          assemblyTimer.unref();
        } else if (assembly && ['snapshot_turn', 'snapshot_tool', 'snapshot_prompt'].includes(event.kind)) {
          if (!recordValid(event) || assembly.records.length >= maxTurns + maxTools + maxPrompts) {
            fail(); return;
          }
          if (revision !== undefined) Object.assign(latest.get(source), {tracker, revision});
          if (probe && ['hello', 'snapshot_begin', 'snapshot_end', 'delta'].includes(event.kind)) {
            const kind = event.kind === 'delta' ? event.event.kind : event.kind;
            console.log(`profile observer +${Math.round(performance.now() - connectedAt)}ms ${kind}`);
          }
          assembly.records.push(event);
          assembly.counts[['snapshot_turn', 'snapshot_tool', 'snapshot_prompt'].indexOf(event.kind)]++;
        } else if (assembly && event.kind === 'snapshot_end') {
          if (!exact(event, ['kind', 'rev', 'turns', 'tools', 'prompts']) ||
              event.rev !== assembly.rev || event.turns !== assembly.counts[0] ||
              event.tools !== assembly.counts[1] || event.prompts !== assembly.counts[2] ||
              event.turns > maxTurns || event.tools > maxTools || event.prompts > maxPrompts) {
            fail(); return;
          }
          const delay = Math.ceil(performance.now() - assembly.started);
          for (const record of assembly.records) {
            if ('age' in record) record.age += delay;
            if (('age' in record) && record.age >= (record.kind === 'snapshot_turn' ? turnLimit : promptLimit)) {
              fail(); return;
            }
          }
          if (!reducer.replace(source, assembly.records, 'limited')) { fail(); return; }
          revision = assembly.rev;
          assembly = undefined;
          clearTimeout(assemblyTimer);
        } else if (event.kind === 'heartbeat' && revision !== undefined && !assembly) {
          if (!exact(event, ['kind'])) { fail(); return; }
        } else if (event.kind === 'delta' && revision !== undefined && !assembly) {
          if (!exact(event, ['kind', 'rev', 'age', 'event']) || event.rev !== revision + 1 ||
              !integer(event.age) || event.age >= 2000 ||
              (event.event?.kind === 'prompt_open' && !Object.hasOwn(event.event, 'card')) ||
              !reducer.receive(source, event.event, event.age)) { fail(); return; }
          revision = event.rev;
        } else {
          fail();
          return;
        }
        sequence++;
        armDeadline();
      }
    });
  });
  // After the reducer has seen the same data.
  server.on('connection', socket => { socket.on('data', changed); socket.on('close', changed); });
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
  snapshot.panel = reducer.panelSnapshot;
  snapshot.activity = reducer.activity;
  snapshot.watch = watcher => { watchers.push(watcher); };
  snapshot.dismiss = card => reducer.dismiss(card);
  snapshot.close = done => {
    for (const socket of sockets) socket.destroy();
    server.close(done);
  };
  return snapshot;
}
