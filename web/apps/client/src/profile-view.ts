import { activityLabel, displayState, isObserved, linkDetail } from '@kitbox/shared';
import type { Presence } from '@kitbox/shared';

// What the Talk profile says for a presence snapshot. The area above Start and End is Hermes only;
// the voice has its own line under the button.
// inCall: a call is open, which Hermes counts as one active session.
// ownWork: this call's request is shown as the headline. The profile's own label then moves to the
// detail line when it adds something, and never stands in for the request.
export function profileView(status: Presence, inCall = false, ownWork = false) {
  const state = displayState(status);
  const activity = activityLabel(state);
  const headline = activity;
  const secondaryPresence = ownWork && !['quiet', 'standing_by', 'working', 'finished'].includes(state) ? activity : '';
  const count = isObserved(status) && status.active > (inCall ? 1 : 0) && `${status.active} observed active`;
  const metadata = [count, linkDetail(status)].filter(Boolean).join(' · ');
  return { state, headline, secondaryPresence, metadata };
}
