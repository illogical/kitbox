import type { StatusView } from '../model';
import { hasHistory, hasOwner, hasSteps } from '../model';

// How much there is to lay out: 0 what this page observes itself (plus the steps of Talk's own calls,
// which every layout shows when it has them), 1 the day's history from the bridge, 2 chats and
// helpers too.
export const detail = (view: StatusView) => hasOwner(view) ? 2 : hasHistory(view) ? 1 : 0;

// Whether the step modules have anything to show. With history (detail 1 and up) they always do;
// with presence alone, only once Talk's own request has run: live, or the last one as dim history.
export const stepsShown = (view: StatusView) => detail(view) === 0
  ? (view.runs?.length ?? 0) > 0 || view.lastRun !== undefined
  : hasSteps(view);
// Whether the page has anything it observed itself to total up.
export const factsShown = (view: StatusView) => view.watchedSince !== undefined;
