import { activityLabel, displayState, isObserved, linkDetail } from '@kitbox/shared';
import type { Presence } from '@kitbox/shared';

// What the Talk profile says for a presence snapshot and the current call.
export function profileView(status: Presence, callLabel: string, setup: boolean, micNote: string) {
  const state = displayState(status);
  const activity = activityLabel(state);
  const showWorking = !setup && state === 'working';
  const callIsHeadline = !!callLabel && !showWorking;
  const headline = callIsHeadline ? callLabel : activity;
  const phaseDetail = [!callIsHeadline && callLabel, micNote].filter(Boolean).join(' · ');
  const secondaryPresence = callIsHeadline && state !== 'quiet' && state !== 'standing_by' && activity !== headline ? activity : '';
  const count = isObserved(status) && status.active > (callLabel ? 1 : 0) && `${status.active} observed active`;
  const metadata = [count, linkDetail(status)].filter(Boolean).join(' · ');
  return { state, callIsHeadline, headline, phaseDetail, secondaryPresence, metadata };
}
