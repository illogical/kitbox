// A scripted Hermes for simulation and browser tests. Everything here is made up. Words in a message choose
// the script: "parallel", "long", "ask", "fail", "slow". Anything else gets a short formatted reply.
import { randomUUID } from 'node:crypto';
import type { HermesGateway, HermesVoice } from './hermes.js';

type Frame = Record<string, unknown>;
interface Session { id: string; title: string; source: string; client?: Frame; minutes: number; messages: Frame[]; events: Frame[]; seq: number;
  viewers: Set<(frame: Frame) => void>; running?: { admission: string; stop: boolean; text: string }; done: Map<string, string> }

const words = 'The fixture garden keeps a tidy list of plants, paths and seasons for testing.';
const longReply = Array.from({ length: 24 }, (_, index) => `### Part ${index + 1}\n\n${words} ${words}`).join('\n\n');
const reply = `Here is a **formatted** fixture reply.

| Plant | Season |
| --- | --- |
| Tulip | Spring |
| Aster | Autumn |

1. First point
2. Second point with \`inline code\`

\`\`\`ts
const answer = 42;
\`\`\`

See [the example site](https://example.com).`;

export function createChatFixture(speed = Number(process.env.KITBOX_CHAT_FIXTURE_SPEED ?? 1)): HermesVoice {
  const sessions = new Map<string, Session>();
  const creations = new Map<string, string>();
  const startedAt = Date.now();
  let row = 1;
  const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms * speed));
  function add(id: string, title: string, source: string, minutes: number, turns: string[], client?: Frame) {
    const at = startedAt / 1000 - minutes * 60;
    sessions.set(id, { id, title, source, minutes, seq: 0, events: [], viewers: new Set(), done: new Map(), ...(client ? { client } : {}),
      messages: turns.map((text, index) => ({ row_id: row++, role: index % 2 ? 'assistant' : 'user', content: text, text, timestamp: at - (turns.length - index) * 20 })) });
  }
  add('fx-garden', 'Plan the fixture garden and review every seasonal bed now', 'gui', 14, ['What should I plant in the fixture garden?', reply]);
  add('fx-notes', 'Fixture project notes', 'local', 95, ['Summarize the fixture notes.', 'Three **open** items remain.'], { name: 'kitbox-talk', kind: 'webapp' });
  add('fx-discord', 'Fixture Discord thread about the weekly summary', 'discord', 180, ['Weekly fixture summary, please.', 'All fixture tasks are done.']);
  add('fx-long', 'Fixture chat with a long history', 'cli', 60 * 26, Array.from({ length: 60 }, (_, index) => `Fixture message ${index + 1}. ${words}`));
  for (let index = 1; index <= 34; index++) add(`fx-old-${index}`, `Older fixture conversation ${index}`, index % 3 ? 'discord' : 'gui', 60 * 24 * (2 + index), [`Old question ${index}`, `Old answer ${index}`]);

  // Made-up context figures: they grow with the chat, and the long one has already been summarized.
  const usage = (session: Session) => {
    const size = session.id === 'fx-long' ? { context_used: 168_000, compressions: 1 }
      : { context_used: 14_000 + Math.round(session.messages.reduce((sum, message) => sum + String(message.text ?? message.content ?? '').length, 0) / 4), compressions: 0 };
    return { ...size, context_max: 272_000, model: 'fixture-model' };
  };
  const display = (session: Session) => session.messages.filter(message => !message.tool_calls);
  const snapshot = (session: Session): Frame => ({ session_id: session.id, subscription_id: 'fixture-sub', running: !!session.running,
    pending: session.running ? [{ admission_id: session.running.admission, status: 'started', text: session.running.text }] : [], prompts: [],
    message_count: session.messages.length, messages: session.messages, display_messages: display(session), replay_epoch: `epoch-${session.id}`,
    last_sequence: session.seq, info: { source: session.source, title: session.title, client: session.client ?? null, ...(session.messages.length ? { usage: usage(session) } : {}) } });

  async function run(session: Session, admission: string, text: string) {
    const turn_id = randomUUID();
    const publish = (type: string, payload: Frame) => {
      const frame = { type, session_id: session.id, seq: ++session.seq, replay_epoch: `epoch-${session.id}`, admission_id: admission, payload };
      session.events.push(frame);
      for (const viewer of session.viewers) viewer(frame);
    };
    const stopped = () => session.running?.stop === true;
    const now = () => Date.now() / 1000;
    let segment = 0;
    const say = (value: string) => { publish('message.interim', { turn_id, segment: segment++, text: value }); session.messages.push({ row_id: row++, role: 'assistant', text: value, content: '', timestamp: now(),
      codex_message_items: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: value }] }] }); };
    const begin = (tool_id: string, name: string, args: Frame) => publish('tool.start', { tool_id, name, args });
    const end = (tool_id: string, name: string, args: Frame, is_error = false) => { publish('tool.complete', { tool_id, name, args, is_error });
      session.messages.push({ row_id: row++, role: 'tool', name, args, tool_call_id: tool_id, content: is_error ? '{"exit_code":1}' : '{"exit_code":0}', timestamp: now() }); };
    const stream = async (value: string) => {
      let offset = 0;
      for (const piece of value.match(/[\s\S]{1,18}/g) ?? []) {
        if (stopped()) return;
        publish('message.delta', { turn_id, segment, offset, text: piece });
        offset += piece.length;
        await pause(18);
      }
    };
    const key = () => randomUUID();
    await pause(250);
    publish('message.start', { turn_id });
    await pause(300);
    let final = reply;
    let failed = false;
    if (/parallel/i.test(text)) {
      say('I’ll check three things at once.');
      const steps = [['read_file', { path: '/home/fixture/garden/plan.md' }], ['terminal', { command: 'fixture-check --all' }], ['web_search', { query: 'fixture tulips' }]] as const;
      const ids = steps.map(key);
      for (const [index, [name, args]] of steps.entries()) { begin(ids[index]!, name, args); await pause(150); }
      for (const index of [2, 0, 1]) { await pause(700); if (!stopped()) end(ids[index]!, steps[index]![0], steps[index]![1], index === 1); }
      say('Two worked and one failed. Here is the summary.');
    } else if (/slow/i.test(text)) {
      const id = key();
      begin(id, 'terminal', { command: 'fixture-slow-task' });
      for (let tick = 0; tick < 100 && !stopped(); tick++) await pause(100);
      if (!stopped()) end(id, 'terminal', { command: 'fixture-slow-task' });
      final = 'The slow fixture task finished.';
    } else if (/ask/i.test(text)) {
      publish('clarify.request', {});
      await pause(2500);
      publish('clarify.settled', {});
      final = 'Thanks, that answers the fixture question.';
    } else if (/fail/i.test(text)) {
      failed = true;
    } else {
      const id = key();
      begin(id, 'read_file', { path: '/home/fixture/garden/notes.md' });
      await pause(600);
      end(id, 'read_file', { path: '/home/fixture/garden/notes.md' });
      if (/long/i.test(text)) final = longReply;
      if (/unsafe/i.test(text)) final = 'Safe text. <img src="https://tracker.example/raw.png"> <script>window.unsafe = 1</script>\n\n![Remote](https://tracker.example/image.png)\n\n[Bad link](javascript:window.unsafe=1)';
    }
    if (!failed && !stopped()) await stream(final);
    const outcome = stopped() ? 'cancelled' : failed ? 'failed' : 'completed';
    if (outcome === 'completed') session.messages.push({ row_id: row++, role: 'assistant', content: final, text: final, timestamp: now() });
    session.running = undefined;
    session.minutes = (startedAt - Date.now()) / 60_000;
    session.done.set(admission, outcome);
    if (session.title === 'New chat') session.title = text.replace(/\s+/g, ' ').slice(0, 56);
    publish('session.info', { title: session.title });
    publish('session.usage', { usage: usage(session) });
    publish('message.complete', { usage: usage(session), text: outcome === 'completed' ? final : '', outcome, status: outcome === 'completed' ? 'complete' : outcome === 'cancelled' ? 'interrupted' : 'error' });
  }

  return {
    profileHome: 'fixture',
    sealKey: Buffer.alloc(32, 7),
    negotiate: () => Promise.reject(new Error('Simulation has no voice')),
    async connect(_signal, event): Promise<HermesGateway> {
      const joined = new Set<Session>();
      return {
        close() { for (const session of joined) session.viewers.delete(event); },
        async request(method, params) {
          await pause(30);
          const session = sessions.get(String(params.session_id));
          if (method === 'session.list') {
            const offset = Number(params.cursor ?? 0);
            const limit = Number(params.limit);
            const all = [...sessions.values()].filter(item => item.messages.length).sort((a, b) => a.minutes - b.minutes);
            return { sessions: all.slice(offset, offset + limit).map(item => ({ id: item.id, session_id: item.id, title: item.title, source: item.source, client: item.client,
              message_count: item.messages.length, running: !!item.running, last_active_at: startedAt / 1000 - item.minutes * 60 })),
              ...(offset + limit < all.length ? { next_cursor: String(offset + limit) } : {}) };
          }
          if (method === 'session.create') {
            const request = String(params.request_id);
            const id = creations.get(request) ?? `fx-${randomUUID()}`;
            if (!creations.has(request)) { creations.set(request, id); add(id, 'New chat', 'local', 0, [], params.client as Frame); }
            const made = sessions.get(id)!;
            joined.add(made); made.viewers.add(event);
            return snapshot(made);
          }
          if (!session) throw new Error('Unknown fixture chat');
          if (method === 'session.resume') { joined.add(session); session.viewers.add(event); return structuredClone(snapshot(session)); }
          if (method === 'session.events.since') return { events: structuredClone(session.events), snapshot_required: false };
          if (method === 'prompt.receipt') return { status: session.done.has(String(params.admission_id)) ? 'terminal' : 'started', outcome: session.done.get(String(params.admission_id)) };
          if (method === 'prompt.cancel') { if (session.running) session.running.stop = true; return {}; }
          if (method === 'prompt.submit') {
            const admission = `adm-${String(params.submission_id)}`;
            const ref = { session_id: session.id, profile_id: 'fixture' };
            if (session.done.has(admission)) return { admission_id: admission, ref, status: 'terminal' };
            if (session.running) return { admission_id: session.running.admission, ref, status: 'started' };
            const text = String(params.text);
            session.running = { admission, stop: false, text };
            session.messages.push({ row_id: row++, role: 'user', content: text, text, timestamp: Date.now() / 1000, display_metadata: { submission_id: params.submission_id } });
            void run(session, admission, text);
            return { admission_id: admission, ref, status: 'started' };
          }
          return {};
        },
      };
    },
  };
}
