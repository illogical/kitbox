// Keep screen awake on the Status page, with a state the Settings panel shows. The browser drops
// the lock whenever the page is hidden; it is taken again when the page is visible.
import { useEffect, useState } from 'react';

export type WakeState = 'off' | 'on' | 'waiting' | 'unsupported' | 'refused';
export const wakeText: Record<WakeState, string> = {
  off: 'Off',
  on: 'On · this screen stays awake',
  waiting: 'Resumes when this page is visible',
  unsupported: 'This browser cannot keep the screen awake',
  refused: 'The browser declined. Switch it off and on to try again',
};

export function useWakeLock(enabled: boolean, active = true): WakeState {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const [state, setState] = useState<WakeState>('off');
  useEffect(() => {
    if (!enabled || !active) { setState('off'); return; }
    if (!supported) { setState('unsupported'); return; }
    let disposed = false;
    let sentinel: WakeLockSentinel | undefined;
    let pending = false;
    async function acquire() {
      if (pending || (sentinel && !sentinel.released)) return;
      if (document.visibilityState !== 'visible') { setState('waiting'); return; }
      pending = true;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (disposed) { void lock.release(); return; }
        sentinel = lock;
        setState('on');
        lock.addEventListener('release', () => { if (!disposed) setState('waiting'); });
      } catch {
        if (!disposed) setState('refused');
      } finally { pending = false; }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire();
      else setState('waiting');
    };
    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release().catch(() => undefined);
    };
  }, [enabled, active, supported]);
  return state;
}
