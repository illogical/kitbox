// Four ways to draw the same frame. "Current" copies today's face() in firmware/main/panel.c, so it
// is the baseline; A–C are the step-tail concepts. Every concept falls back to today's home screen
// when there is no step detail (idle, offline, or KB5 missing), because missing detail never proves
// anything.
import type { Category, Frame, Run, Source, Step } from './scenarios';
import { BG, MINT, SYMBOL, TINT, box, button, clock, duration, fullWave, hex, measure, mix, text, wave, type WaveShape } from './draw';

export interface Concept { id: string; name: string; summary: string; draw(ctx: CanvasRenderingContext2D, frame: Frame, phase: number, t: number): void }

const W = 480;
const right = 452;

// ─── Shared pieces ───────────────────────────────────────────────────────────────────────────────
function clear(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = hex(BG);
  ctx.fillRect(0, 0, W, W);
}

function header(ctx: CanvasRenderingContext2D, frame: Frame, version: string) {
  const offline = frame.state === 'O';
  const color = offline ? 0xacbac1 : MINT;
  const width = text(ctx, offline ? 'KIT / OFFLINE' : 'KIT', 29, 24, { size: 24, color });
  ctx.fillStyle = hex(color);
  ctx.beginPath();
  ctx.arc(29 + width + 12 + 6, 24 + 13 + 1, 6, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, version, 325, 28, { size: 18, color: 0xb0c5c9 });
}

function controls(ctx: CanvasRenderingContext2D, frame: Frame) {
  button(ctx, 28, 'MIC OFF', 0xffaba2);
  if (frame.card) button(ctx, 250, 'Dismiss', MINT);
}

const notes: Record<Category, string> = {
  F: 'Reading a file', S: 'Searching files', B: 'Using the web', R: 'Running a tool', E: 'Editing a file', G: 'Using a tool', H: 'Using a tool',
};

// Today's face(), profile mode.
function todayFace(ctx: CanvasRenderingContext2D, frame: Frame, phase: number, version: string, idleLine?: string) {
  let headline = 'Standing by', detail = 'Hermes connected', tint: number = TINT.unknown;
  if (frame.state === 'O') { headline = 'Offline'; detail = 'Reconnecting...'; tint = MINT; }
  if (frame.state === 'W') {
    headline = 'Kit is working'; tint = TINT.working;
    const note = frame.active > 1 ? `${frame.active} activities in progress` : frame.category === '-' ? 'In progress' : notes[frame.category];
    detail = `${note}   ${clock(frame.run?.elapsed ?? 0)} elapsed`;
  }
  if (frame.state === 'R') { headline = 'Reply ready'; detail = 'Open your chat'; tint = TINT.ready; }
  if (frame.state === 'F') { headline = 'Turn failed'; detail = 'Check Hermes'; tint = TINT.failed; }
  if (frame.state === 'S' && idleLine) detail = idleLine;
  clear(ctx);
  header(ctx, frame, version);
  wave(ctx, phase, tint, fullWave(frame.state === 'W'));
  text(ctx, headline, 28, 268, { size: 36, color: 0xf0f4ef });
  text(ctx, detail, 30, 322, { size: 18, color: frame.state === 'S' && idleLine ? 0x9fb1b7 : 0xbecfd5, max: 424 });
  controls(ctx, frame);
}

const idleLine = (frame: Frame) => frame.idle && `Last turn ${frame.idle.clock}  /  ${duration(frame.idle.took)}  /  ${frame.idle.today} today`;

interface Look { tint: number; headline: string; meta: string }
function look(run: Run): Look {
  const asking = run.steps.find(step => step.status === 'q');
  if (run.mode === 'W' && run.ask && asking) return { tint: TINT.attention, headline: 'Kit has a question', meta: `waiting ${clock(asking.seconds)}` };
  if (run.mode === 'W') return { tint: TINT.working, headline: 'Kit is working', meta: `${clock(run.elapsed)}  /  ${run.total} steps` };
  if (run.outcome === 'f') return { tint: TINT.ready, headline: 'Reply ready', meta: `took ${clock(run.elapsed)}` };
  return { tint: TINT.failed, headline: run.outcome === 'i' ? 'Interrupted' : 'Turn failed', meta: `took ${clock(run.elapsed)}` };
}

// The plan's precedence: a W tail only while KB4 says working, an E tail only over its own KB4 card.
function tailFor(frame: Frame): Run | undefined {
  const run = frame.run;
  if (!run) return undefined;
  if (run.mode === 'W') return frame.state === 'W' ? run : undefined;
  if (run.outcome === 'f') return frame.state === 'R' ? run : undefined;
  return frame.state === 'F' ? run : undefined;
}

const sourceNames: Record<Exclude<Source, '-'>, string> = { D: 'DISCORD', W: 'WEB', C: 'CRON' };
const sourceColors: Record<Exclude<Source, '-'>, [number, number]> = { D: [0xb9c1ff, 0x262b52], W: [MINT, 0x123a33], C: [0xffcd91, 0x3b2f1c] };

// Source chip (Montserrat 14) and the title (16), cut with dots. Returns nothing; the row is 22 px.
function chatRow(ctx: CanvasRenderingContext2D, run: Run, x: number, y: number, end: number) {
  let left = x;
  if (run.source !== '-') {
    const name = sourceNames[run.source];
    const [fg, bg] = sourceColors[run.source];
    const width = measure(ctx, name, 14) + 14;
    box(ctx, x, y, width, 22, 5, bg);
    text(ctx, name, x + 7, y + 3, { size: 14, color: fg });
    left = x + width + 10;
  }
  text(ctx, run.title, left, y + 2, { size: 16, color: 0xd2dde0, max: end - left });
}

const pulse = (color: number, t: number) => mix(color, BG, Math.round(150 + 105 * Math.abs(Math.sin(t * 2.4))));
const glyphs: Record<Step['status'], [string, number]> = {
  r: [SYMBOL.refresh, TINT.working], d: [SYMBOL.ok, MINT], x: [SYMBOL.close, TINT.failed], q: [SYMBOL.warning, TINT.attention],
};
const labelColor: Record<Step['status'], number> = { r: 0xf0f4ef, d: 0xbecfd5, x: 0xffaba2, q: 0xffcd91 };

// One step row: status glyph, label (18, dots), duration (16, right).
function stepRow(ctx: CanvasRenderingContext2D, step: Step, y: number, t: number, x = 30, end = right) {
  const [glyph, color] = glyphs[step.status];
  const live = step.status === 'r' || step.status === 'q';
  text(ctx, glyph, x, y + 1, { size: 18, color: live ? pulse(color, t) : color, symbol: true });
  const time = step.status === 'q' ? clock(step.seconds) : duration(step.seconds);
  const timeWidth = measure(ctx, time, 16);
  text(ctx, time, end, y + 2, { size: 16, color: live ? color : step.status === 'x' ? TINT.failed : 0x8fa4aa, align: 'right' });
  text(ctx, step.label, x + 30, y, { size: 18, color: labelColor[step.status], max: end - timeWidth - 14 - (x + 30) });
}

function metaLine(run: Run) {
  const parts: string[] = [];
  const earlier = run.total - run.steps.length;
  if (run.mode === 'W' && run.ask) parts.push(run.source === 'D' ? 'Answer in Discord' : 'Answer in Hermes Web');
  else if (run.mode === 'E' && run.outcome !== 'f') parts.push('Check Hermes');
  if (earlier > 0) parts.push(`+${earlier} earlier`);
  if (run.helpers > 0) parts.push(`${run.helpers} helper${run.helpers > 1 ? 's' : ''} running`);
  if (run.others > 0) parts.push(`+${run.others} other chat${run.others > 1 ? 's' : ''}`);
  return parts.join('  /  ');
}

const band = (centre: number, working: boolean): WaveShape => ({ centre, rows: 4, spacing: 5, amplitude: working ? 13 : 6 });

// ─── Concepts ────────────────────────────────────────────────────────────────────────────────────
export const concepts: Concept[] = [
  {
    id: 'current', name: 'Current (0.5)',
    summary: 'Today\'s firmware, for comparison: one category word and the elapsed time.',
    draw(ctx, frame, phase) { todayFace(ctx, frame, phase, 'KITBOX  0.5'); },
  },
  {
    id: 'band', name: 'A · Band',
    summary: 'The plan: the wave becomes a 60 px band, then chat, headline, 4 steps and a summary line.',
    draw(ctx, frame, phase, t) {
      const run = tailFor(frame);
      if (!run) return todayFace(ctx, frame, phase, 'KITBOX  0.6', idleLine(frame));
      const { tint, headline, meta } = look(run);
      clear(ctx);
      header(ctx, frame, 'KITBOX  0.6');
      wave(ctx, phase, tint, band(94, run.mode === 'W'));
      chatRow(ctx, run, 28, 136, right);
      text(ctx, headline, 28, 166, { size: 24, color: 0xf0f4ef });
      text(ctx, meta, right, 171, { size: 16, color: 0x9fb3b9, align: 'right' });
      run.steps.slice(-4).forEach((step, index, all) => stepRow(ctx, step, 206 + (4 - all.length + index) * 36, t));
      text(ctx, metaLine(run), 30, 356, { size: 16, color: 0x8fa4aa, max: 422 });
      controls(ctx, frame);
    },
  },
  {
    id: 'keep', name: 'B · Keep the wave',
    summary: 'The smallest change: the full wave stays and the detail line becomes the chat and the last 2 steps.',
    draw(ctx, frame, phase, t) {
      const run = tailFor(frame);
      if (!run) return todayFace(ctx, frame, phase, 'KITBOX  0.6', idleLine(frame));
      const { tint, headline, meta } = look(run);
      clear(ctx);
      header(ctx, frame, 'KITBOX  0.6');
      wave(ctx, phase, tint, fullWave(run.mode === 'W'));
      // The 36 px headline wins; the time beside it shows only when both fit.
      const headWidth = text(ctx, headline, 28, 258, { size: 36, color: 0xf0f4ef, max: 424 });
      const time = meta.split('  /  ')[0]!;
      if (28 + headWidth + 16 + measure(ctx, time, 18) <= right) text(ctx, time, right, 272, { size: 18, color: 0x9fb3b9, align: 'right' });
      chatRow(ctx, run, 28, 304, right);
      run.steps.slice(-2).forEach((step, index, all) => stepRow(ctx, step, 334 + (2 - all.length + index) * 28, t));
      controls(ctx, frame);
    },
  },
  {
    id: 'card', name: 'C · Terminal card',
    summary: 'Band wave, then a framed card like Talk\'s Tools terminal: category icons in colour, the live step highlighted.',
    draw(ctx, frame, phase, t) {
      const run = tailFor(frame);
      if (!run) return todayFace(ctx, frame, phase, 'KITBOX  0.6', idleLine(frame));
      const { tint, headline, meta } = look(run);
      clear(ctx);
      header(ctx, frame, 'KITBOX  0.6');
      wave(ctx, phase, tint, band(88, run.mode === 'W'));
      text(ctx, headline, 28, 124, { size: 24, color: 0xf0f4ef });
      text(ctx, meta, right, 129, { size: 16, color: 0x9fb3b9, align: 'right' });
      box(ctx, 20, 160, 440, 228, 10, 0x0d181c, 0x1a2a2f);
      chatRow(ctx, run, 34, 172, 446);
      const icons: Record<Category, [string, number]> = {
        F: [SYMBOL.file, 0x8cbffe], S: [SYMBOL.eye, MINT], B: [SYMBOL.gps, 0xc3a6ff], R: [SYMBOL.play, 0x9de2a3],
        E: [SYMBOL.edit, 0xffcd91], G: [SYMBOL.settings, 0xacbac1], H: [SYMBOL.shuffle, 0xf5a3d0],
      };
      run.steps.slice(-4).forEach((step, index, all) => {
        const y = 206 + (4 - all.length + index) * 36;
        const live = step.status === 'r' || step.status === 'q';
        const edge = step.status === 'r' ? TINT.working : step.status === 'q' ? TINT.attention : step.status === 'x' ? TINT.failed : undefined;
        if (edge !== undefined) {
          box(ctx, 26, y - 6, 428, 34, 6, mix(edge, 0x0d181c, step.status === 'x' ? 30 : 38));
          ctx.fillStyle = hex(edge);
          ctx.fillRect(26, y - 6, 3, 34);
        }
        const [icon, color] = step.status === 'q' ? [SYMBOL.warning, TINT.attention] as [string, number] : icons[step.category];
        text(ctx, icon, 38, y + 1, { size: 18, color: live ? pulse(color, t) : color, symbol: true });
        const time = step.status === 'q' ? clock(step.seconds) : duration(step.seconds);
        const timeWidth = measure(ctx, time, 16);
        text(ctx, time, 444, y + 2, { size: 16, color: live ? edge! : step.status === 'x' ? TINT.failed : 0x8fa4aa, align: 'right' });
        text(ctx, step.label, 68, y, { size: 18, color: labelColor[step.status], max: 444 - timeWidth - 14 - 68 });
      });
      text(ctx, metaLine(run), 34, 358, { size: 16, color: 0x8fa4aa, max: 410 });
      controls(ctx, frame);
    },
  },
];
