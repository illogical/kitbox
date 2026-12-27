// Sound handling for dictation: to 16 kHz 16-bit, where to cut passages, and WAV files.
import { dictationPassageSeconds, dictationRate } from '@kitbox/shared';

// Averages each output sample's span of input, which is enough filtering for speech.
export function createResampler(from: number) {
  const step = from / dictationRate;
  let sum = 0, weight = 0, room = step;
  return (input: Float32Array): Int16Array => {
    const out: number[] = [];
    for (const sample of input) {
      let left = 1;
      while (left >= room) {
        sum += sample * room; weight += room; left -= room;
        out.push(Math.max(-32768, Math.min(32767, Math.round(sum / weight * 32767))));
        sum = 0; weight = 0; room = step;
      }
      sum += sample * left; weight += left; room -= left;
    }
    return Int16Array.from(out);
  };
}

export function loudness(samples: Int16Array) {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return samples.length ? Math.sqrt(sum / samples.length) / 32768 : 0;
}

const frame = dictationRate / 10;
const shortest = 10 * dictationRate, longest = dictationPassageSeconds * dictationRate;
const pauseFrames = 6; // 0.6 s

// Feeds on the recording and returns where passages end, as sample positions: at a pause once a passage
// is long enough to be worth sending, or else at the quietest point before the limit.
export function createSegmenter() {
  let pending: number[] = [], position = 0, start = 0, quiet = 0, peak = 0;
  let recent: { end: number; level: number }[] = [];
  return (samples: Int16Array): number[] => {
    const cuts: number[] = [];
    const cut = (at: number) => { cuts.push(at); start = at; quiet = 0; recent = recent.filter(item => item.end > at); };
    for (const sample of samples) {
      pending.push(sample);
      if (pending.length < frame) continue;
      const level = loudness(Int16Array.from(pending));
      pending = [];
      position += frame;
      peak = Math.max(level, peak * .995);
      recent.push({ end: position, level });
      if (recent.length > 50) recent.shift();
      quiet = level < Math.max(.006, peak * .12) ? quiet + 1 : 0;
      if (quiet >= pauseFrames && position - start >= shortest) cut(position - pauseFrames / 2 * frame);
      else if (position - start >= longest) cut(recent.filter(item => item.end - start >= shortest).reduce((best, item) => item.level <= best.level ? item : best).end);
    }
    return cuts;
  };
}

export function wavFile(samples: Int16Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, value: string) => [...value].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, dictationRate, true); view.setUint32(28, dictationRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, sample, true));
  return new Blob([view.buffer], { type: 'audio/wav' });
}
