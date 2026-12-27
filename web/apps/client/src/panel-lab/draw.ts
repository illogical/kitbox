// Canvas stand-ins for what firmware/main/panel.c draws with LVGL on the 480 × 480 Waveshare panel.
// Coordinates, colours and the dotted-wave maths are copied from panel.c so the mock reads like the
// real screen. Text uses Montserrat Medium, the font LVGL's built-in montserrat_* fonts come from,
// and icons use the Font Awesome 5 glyphs LVGL's LV_SYMBOL_* map to. Only ASCII is drawn, because the
// built-in fonts cover 0x20–0x7E plus those symbols.
import montserrat from './fonts/Montserrat-Medium.ttf?url';
import awesome from './fonts/fa5.woff?url';

export const BG = 0x080f12;
export const MINT = 0x7de4c8;
export const TINT = { working: 0x8cbffe, ready: 0x9de2a3, unknown: 0xacbac1, attention: 0xffcd91, failed: 0xffaba2, mint: MINT } as const;

// LVGL symbol code points (lvgl/src/font/lv_symbol_def.h).
export const SYMBOL = {
  ok: '\uf00c', close: '\uf00d', refresh: '\uf021', warning: '\uf071', file: '\uf15b', edit: '\uf304', play: '\uf04b',
  eye: '\uf06e', settings: '\uf013', shuffle: '\uf074', gps: '\uf124', list: '\uf00b', bell: '\uf0f3',
} as const;

export async function loadFonts() {
  const faces = [new FontFace('PanelText', `url(${montserrat})`), new FontFace('PanelSymbol', `url(${awesome})`, { weight: '900' })];
  await Promise.all(faces.map(face => face.load().then(loaded => document.fonts.add(loaded))));
}

export const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
// lv_color_mix: mix = 255 gives the first colour.
export function mix(a: number, b: number, amount: number) {
  const channel = (shift: number) => Math.round((((a >> shift) & 255) * amount + ((b >> shift) & 255) * (255 - amount)) / 255);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

// Approximate LVGL line metrics for the built-in Montserrat sizes: [line height, baseline from bottom].
const metrics: Record<number, [number, number]> = { 14: [16, 3], 16: [17, 3], 18: [20, 4], 24: [27, 5], 36: [40, 7] };

export interface TextOptions { size: number; color: number; align?: 'left' | 'right'; max?: number; symbol?: boolean }

// Draws a label whose top-left is (x, y), like lv_obj_set_pos on a label. `max` cuts the text with
// "..." the way LV_LABEL_LONG_DOT does. Returns the drawn width.
export function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, options: TextOptions) {
  const { size, color, align = 'left', max, symbol = false } = options;
  const [line, base] = metrics[size] ?? [Math.round(size * 1.12), Math.round(size * 0.2)];
  ctx.font = symbol ? `900 ${size}px PanelSymbol` : `${size}px PanelText`;
  ctx.fillStyle = hex(color);
  ctx.textBaseline = 'alphabetic';
  let shown = symbol ? value : value.replace(/[^\x20-\x7e]/g, '?');
  if (max !== undefined && ctx.measureText(shown).width > max) {
    while (shown.length > 1 && ctx.measureText(`${shown}...`).width > max) shown = shown.slice(0, -1);
    shown = `${shown.trimEnd()}...`;
  }
  const width = ctx.measureText(shown).width;
  ctx.fillText(shown, align === 'right' ? x - width : x, y + line - base);
  return width;
}

export function measure(ctx: CanvasRenderingContext2D, value: string, size: number) {
  ctx.font = `${size}px PanelText`;
  return ctx.measureText(value).width;
}

export function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number, fill: number, stroke?: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = hex(fill);
  ctx.fill();
  if (stroke !== undefined) { ctx.strokeStyle = hex(stroke); ctx.lineWidth = 1; ctx.stroke(); }
}

// An LVGL default-theme button as the real panel shows it (dark fill, soft shadow, 24 px label).
export function button(ctx: CanvasRenderingContext2D, x: number, label: string, color: number) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  box(ctx, x, 399, x === 28 ? 200 : 202, 64, 7, 0x203336);
  ctx.restore();
  const width = measure(ctx, label, 24);
  text(ctx, label, x + ((x === 28 ? 200 : 202) - width) / 2, 399 + (64 - 27) / 2, { size: 24, color });
}

// The dotted wave from panel.c refresh(): 67 columns × 17 rows of 2 × 2 dots, drawn into the
// 402 × 180 canvas at (39, 74). `band` squeezes it for the step-tail layouts: the centre moves and
// rows, spacing and amplitude shrink, which is what the firmware change would do.
export interface WaveShape { centre: number; rows: number; spacing: number; amplitude: number }
export const fullWave = (working: boolean): WaveShape => ({ centre: 164, rows: 8, spacing: 6, amplitude: working ? 34 : 16 });

export function wave(ctx: CanvasRenderingContext2D, phase: number, tint: number, shape: WaveShape) {
  for (let col = 0; col < 67; col++) {
    const x = (col - 33) / 33, weight = 1 - x * x;
    const color = hex(mix(tint, BG, Math.round(35 + weight * 195)));
    ctx.fillStyle = color;
    for (let row = -shape.rows; row <= shape.rows; row++) {
      const y = shape.centre + row * shape.spacing + Math.trunc(weight * shape.amplitude * Math.cos(5 * x + 0.19 * row * (8 / shape.rows) - phase));
      ctx.fillRect(41 + col * 6, y, 2, 2);
    }
  }
}

// Phase per 50 ms tick, as in panel.c.
export const phaseStep = (working: boolean) => (working ? 0.1125 : 0.028125);

export function duration(seconds: number) {
  if (seconds < 1) return '<1s';
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m${String(Math.floor(seconds % 60)).padStart(2, '0')}s`;
}
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
