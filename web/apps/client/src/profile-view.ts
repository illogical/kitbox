import { activityLabel, displayState, isObserved, linkDetail } from '@kitbox/shared';
import type { Presence } from '@kitbox/shared';

// What the Talk profile says for a presence snapshot and the current call.
// working: this call's own Hermes request is running. The call label then speaks for the voice alone,
// and the request is shown on its own line, so the profile's Working never stands in for either.
export function profileView(status: Presence, callLabel: string, setup: boolean, micNote: string, working = false) {
  const state = displayState(status);
  const activity = activityLabel(state);
  const showWorking = !setup && state === 'working' && !working;
  const callIsHeadline = !!callLabel && !showWorking;
  const headline = callIsHeadline ? callLabel : activity;
  const phaseDetail = [!callIsHeadline && callLabel, micNote].filter(Boolean).join(' · ');
  const secondaryPresence = callIsHeadline && !working && state !== 'quiet' && state !== 'standing_by' && activity !== headline ? activity : '';
  const count = isObserved(status) && status.active > (callLabel ? 1 : 0) && `${status.active} observed active`;
  const metadata = [count, linkDetail(status)].filter(Boolean).join(' · ');
  return { state, callIsHeadline, headline, phaseDetail, secondaryPresence, metadata };
}
