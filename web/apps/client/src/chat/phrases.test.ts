import { describe, expect, it } from 'vitest';
import { phrases, workingPhrase } from './phrases';

describe('working phrases', () => {
  it('starts plain, then holds each phrase for eight seconds', () => {
    expect(workingPhrase(1000, 1000)).toBe('Working…');
    expect(workingPhrase(1000, 5999)).toBe('Working…');
    const first = workingPhrase(1000, 6000);
    expect(phrases).toContain(first.slice(0, -1));
    expect(workingPhrase(1000, 13_999)).toBe(first);
    expect(workingPhrase(1000, 14_000)).not.toBe(first);
  });
  it('uses the whole list before repeating, in any order it starts in', () => {
    expect(new Set(phrases).size).toBe(phrases.length);
    for (const since of [0, 1, 123_456_789, 1_798_000_000_123]) {
      expect(new Set(phrases.map((_, turn) => workingPhrase(since, since + 5000 + turn * 8000))).size).toBe(phrases.length);
    }
  });
  it('reshuffles each time through, with no phrase twice in a row', () => {
    for (const since of [0, 42, 1_798_000_000_123]) {
      const shown = Array.from({ length: phrases.length * 20 }, (_, turn) => workingPhrase(since, since + 5000 + turn * 8000));
      const passes = Array.from({ length: 20 }, (_, pass) => shown.slice(pass * phrases.length, (pass + 1) * phrases.length));
      for (const pass of passes) expect(new Set(pass).size).toBe(phrases.length);
      expect(new Set(passes.map(pass => pass.join())).size).toBe(passes.length);
      shown.slice(1).forEach((phrase, index) => expect(phrase).not.toBe(shown[index]));
    }
  });
  it('stays short enough for one line', () => {
    for (const phrase of phrases) expect(phrase.length).toBeLessThanOrEqual(32);
  });
});
