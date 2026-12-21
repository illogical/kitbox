import type { StatusView } from '../model';
import { hasHistory, hasOwner, hasSteps } from '../model';

// How much there is to lay out: 0 presence only, 1 steps and today's history, 2 chats and helpers too.
export const detail = (view: StatusView) => hasOwner(view) ? 2 : hasSteps(view) || hasHistory(view) ? 1 : 0;
