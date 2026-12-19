import { expect, it, vi } from 'vitest';
import { openMeter, speechLevel } from './level';

it('gates silence and low noise, responds to signal strength and caps loud peaks', () => {
  const level = (amplitude: number) => speechLevel(new Float32Array([amplitude, -amplitude]));
  expect(level(0)).toBe(0);
  expect(level(.002)).toBe(0);
  expect(level(.01)).toBeGreaterThan(0);
  expect(level(.1)).toBeGreaterThan(level(.01));
  expect(level(1)).toBe(1);
});

it('closes the analyser context and stops a late stream after cancellation', async () => {
  const close = vi.fn(async () => {});
  const stop = vi.fn();
  const grant = Promise.withResolvers<MediaStream>();
  vi.stubGlobal('AudioContext', class {
    resume = async () => {};
    close = close;
  });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => grant.promise } });
  try {
    const lifetime = new AbortController();
    const opening = openMeter(lifetime.signal, vi.fn());
    lifetime.abort();
    expect(close).toHaveBeenCalledOnce();
    grant.resolve({ getTracks: () => [{ stop, removeEventListener() {} }] } as unknown as MediaStream);
    await expect(opening).rejects.toMatchObject({ name: 'AbortError' });
    expect(stop).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
