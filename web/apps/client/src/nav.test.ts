import { describe, expect, it } from 'vitest';
import { blocksNavigation, leavingBlocked } from './nav';
import type { CallPhaseName } from './nav';

const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

describe('Talk | Chat | Status switch', () => {
  it('blocks the other pages in this tab during any part of a call', () => {
    for (const phase of ['permission', 'connecting', 'listening', 'thinking', 'speaking', 'interrupted'] as CallPhaseName[]) {
      expect(leavingBlocked(phase)).toBe(true);
      expect(blocksNavigation(click, phase)).toBe(true);
    }
    expect(leavingBlocked('idle')).toBe(false);
    expect(blocksNavigation(click, 'idle')).toBe(false);
  });

  it('still lets a call’s owner open them in a new tab or window', () => {
    for (const extra of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      expect(blocksNavigation({ ...click, ...extra }, 'listening')).toBe(false);
    }
  });
});
