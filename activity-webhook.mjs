// Sends what an application is doing to a webhook. It knows nothing about who receives it: that is a
// URL and a token in the application's settings. Copy this file into the application. It needs nothing
// else, works in Node and Bun, and never blocks, throws into or keeps alive its host.
//
//   const webhook = createWebhook({ urls: ['http://192.0.2.10:17111/api/v1/events'], token, source: 'kitbox' });
//   webhook.report({ sees: 'all', turns: [{ key: 't_1', agent: 'kit', startedAt: Date.now() }], waiting: [] });
//   webhook.finished({ key: 't_1', agent: 'kit', outcome: 'success', endedAt: Date.now() });
//   webhook.report({ sees: 'all', turns: [], waiting: [] });
//
// - For several receivers, create one webhook for each.
// - report() takes everything going on now, not just what changed. Call it on every change.
// - A key names one turn or one request and is never used again. Letters, digits, - and _ only.
// - sees is 'all', 'some' or 'none': how much of what it watches the application is connected to.
//   Say 'none' when unsure. Work that is missing from an 'all' report is taken to be over.
// - Only the fields listed here are sent. Never add titles, paths, commands, messages or error text.
import { randomUUID } from 'node:crypto';

const fields = {
  turns: ['key', 'agent', 'startedAt', 'step'],
  waiting: ['key', 'agent', 'kind', 'since', 'expiresAt'],
  ended: ['key', 'agent', 'outcome', 'startedAt', 'endedAt', 'failure', 'session'],
};
const times = new Set(['startedAt', 'since', 'expiresAt', 'endedAt']);
const most = 50; // The longest list the format allows.
const only = (item, names) => Object.fromEntries(names.filter(n => item[n] != null)
  .map(n => [n, times.has(n) ? new Date(item[n]).toISOString() : item[n]]));

/**
 * @param {object} options
 * @param {string[]} options.urls Ways to reach the same receiver, in the order to try them.
 * @param {string} options.token
 * @param {string} options.source What this application calls itself.
 * @param {number} [options.every] Repeats the last report, so a crash does not look like quiet.
 * @param {number} [options.retry] How soon to try again after a failure.
 * @param {number} [options.timeout]
 * @param {number} [options.keep] How long a result is repeated. It is also kept until it has arrived once.
 * @param {(problem: string) => void} [options.log] Called when it starts or stops working, with a fixed phrase.
 */
export function createWebhook({ urls, token, source, every = 20_000, retry = 5_000, timeout = 2_000, keep = 60_000, log = () => {} }) {
  let state, shown = '', sending = false, again = false, stopped = false, timer, problem = 'nothing sent yet', preferred = 0;
  const results = new Map(); // key -> { item, at, arrived }

  function guarded(change) {
    try { change(); } catch { say('a report could not be read'); }
  }
  function say(now) {
    if (now === problem) return;
    problem = now;
    try { log(now); } catch { /* The host's own problem. */ }
  }

  async function post(url, body) {
    const response = await fetch(url, {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(timeout),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    await response.body?.cancel();
    return response.ok ? 'connected' : 'refused';
  }

  async function sendOnce() {
    for (const [key, r] of results) if (r.arrived && Date.now() - r.at > keep) results.delete(key);
    const included = [...results.values()].slice(-most);
    const body = JSON.stringify({
      specversion: '1.0', id: randomUUID(), source, type: 'activity.status.v0',
      time: new Date().toISOString(), datacontenttype: 'application/json', data: { ...state, ended: included.map(r => r.item) },
    });
    let outcome = 'not answering';
    for (let i = 0; i < urls.length && outcome === 'not answering'; i++) {
      const at = (preferred + i) % urls.length;
      try {
        outcome = await post(urls[at], body);
        preferred = at;
      } catch { /* Try the next one. The error may name one, so it goes no further. */ }
    }
    if (outcome === 'connected') for (const r of included) r.arrived = true;
    say(outcome);
    return outcome === 'connected';
  }

  // One at a time, so messages cannot overtake each other. Changes meanwhile become one more message.
  async function send() {
    if (stopped || !state) return;
    if (sending) { again = true; return; }
    sending = true;
    clearTimeout(timer);
    let ok = false;
    try {
      do { again = false; ok = await sendOnce(); } while (again && ok && !stopped);
    } catch { say('a report could not be sent'); }
    sending = false;
    if (stopped) return;
    timer = setTimeout(send, ok ? every : retry);
    timer.unref?.();
  }

  return {
    /** @param {{ sees: 'all'|'some'|'none', turns: object[], waiting: object[] }} now */
    report: now => guarded(() => {
      // Leaving some out must not read as having seen everything.
      const cut = now.turns.length > most || now.waiting.length > most;
      const next = { sees: cut && now.sees === 'all' ? 'some' : now.sees, turns: now.turns.slice(-most).map(t => only(t, fields.turns)), waiting: now.waiting.slice(-most).map(w => only(w, fields.waiting)) };
      const text = JSON.stringify(next);
      if (text === shown) return;
      [state, shown] = [next, text];
      void send();
    }),
    /** A turn that ended. Call it before the report() that leaves the turn out. */
    finished: result => guarded(() => {
      const item = only(result, fields.ended);
      results.delete(item.key);
      results.set(item.key, { item, at: Date.now(), arrived: false });
      shown = ''; // So the next report is sent even if nothing else changed.
      while (results.size > most) results.delete(results.keys().next().value);
    }),
    /** Goes silent. The receiver should then treat this application as unknown, which is the truth. */
    stop() { stopped = true; clearTimeout(timer); },
  };
}
