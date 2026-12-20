# Talk conversation continuity and background work

**Status:** Owner priorities and discovery notes, not an approved implementation design. No runtime changes or deployment are authorized by this document.

## Priority 1: Resume conversations

**Goal:** Let the owner return to an earlier conversation in Talk rather than always beginning from scratch. Agree on the experience before implementation, including how to choose a conversation and whether a quick resume of the latest one is desirable.

### Current behavior and boundaries

- The current Talk server starts a fresh Hermes session for each live call in [`web/apps/server/src/live.ts`](../../web/apps/server/src/live.ts). It passes delegated requests to that session.
- GPT-Live voice and the Hermes chat are distinct contexts. Reconnecting a Hermes session alone does not establish what the new voice session knows; determine a safe, useful way to restore context without assuming the voice provider retains it.
- Current-call conversation text is a client-side, in-memory display; it is not proof that the full voice transcript is persisted or resumable. Decide explicitly what continuity is available and how to communicate any limits.

### Discovery and acceptance questions

1. Inspect the installed Hermes gateway's supported session listing, retrieval and resume behavior, including authorization, active sessions and concurrent turns. Confirm against the deployed version; do not assume an endpoint or session semantics.
2. Agree on a simple conversation-selection experience, how new conversations remain available, and what information is shown before a selection. Never expose private chat content through the presence feed.
3. Determine which voice-only exchanges, delegated requests and results are retained, their source of truth, and what bounded context may be sent to a new voice session. Avoid claiming full continuity if the source does not support it; do not add recording or retention by default.
4. Define behavior for unavailable, deleted, busy or unauthorized sessions, stale references, dropped connections and reconnects. Never silently resume or modify a different chat, and keep Hermes approvals intact.
5. Test with synthetic sessions first: new versus selected session routing, context boundaries, unavailable and active sessions, disconnects, privacy and cancellation. Separately obtain approval for release and qualify the real owner flow, including what voice and Hermes each remember.

## Priority 2: Keep conversation available during background work

**Goal:** Let Kit continue a natural voice conversation while longer work proceeds, then deliver an appropriately timed result and accept corrections or cancellation for the intended task.

### Current behavior and boundaries

- Voice is a separate GPT-Live conversation; Hermes receives delegated work. Voice can respond independently, but the current Talk client and server permit only one outstanding delegated Hermes request per call. A second delegated request while one is active is rejected; steering and cancellation have separate paths. See [`live-voice.ts`](../../web/apps/client/src/live-voice.ts) and [`live.ts`](../../web/apps/server/src/live.ts).
- Sub-agents or named agents are possible approaches, not an automatic fix for that single-request boundary. Confirm the installed runtime's actual delegation, delivery and cancellation semantics before choosing one. Process-local children may not survive their parent; durable work needs a separately verified lifecycle.
- Presence reports activity, not necessarily the model, detailed task progress or permission to disclose its result. Keep agent identity separate from model identity and verify model attribution at the turn level.

### Discovery and acceptance questions

1. After the conversation-resumption work, compare a background sub-agent, a separate named agent/session and other supported background execution options. Choose the smallest design that keeps voice responsive without unnecessarily splitting context.
2. Define task ownership and correlation, status, safe result delivery, user-directed steering and cancellation, overlapping requests, errors and approvals. Decide what happens when a call ends, reconnects, or the parent process exits; do not imply durability unless proven.
3. Preserve the owner's ability to interrupt spoken audio without automatically cancelling work. Distinguish normal conversation from an instruction to change or cancel a specific task, and ask when the target is ambiguous.
4. Preserve privacy and access boundaries: no credentials or transcript content in presence, no unsolicited private results on shared displays, and no side effects beyond the user's authorization. Set explicit retention limits for task metadata and results.
5. Exercise synthetic overlapping tasks, unrelated conversation, steering, cancellation, late and duplicate results, session loss and approval paths. Then qualify a real call separately, with the owner's approval, including responsiveness and correct result delivery.

## Next handoff

Begin by investigating supported Hermes session resumption and proposing the owner-facing interaction. Background agents follow after that; do not treat either item as implemented or deployed.
