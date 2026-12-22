# Background work: a visible, cancellable request queue per call

**Status:** Analysis and implementation plan, 2026-12-22. Nothing is implemented. Hermes findings come from the installed checkout `a6a705983d7`, read as source only: no live call, journal read or gateway probe was made. This is phase **B** of the [conversation continuity plan](2026-12-20-conversation-continuity-and-background-work.md#b--background-work-after-c-and-w), whose owner decisions still apply.

## Goal

While Kit works on one request, the owner can keep talking. A new request is **queued, not dropped**. Each queued request shows in the call log with its own **Cancel**, a change of mind can replace a queued request, and the voice never claims a change Talk did not actually send. Voice stays responsive throughout. The queue is per conversation. A central view of every chat's queue comes later (owner decision, 2026-12-20).

## What happens today

Verified in source on 2026-12-22.

- **Client** (`web/apps/client/src/live-voice.ts`, `finishUtterance`): one `activeId`. A new delegation while it runs is answered locally with "Kit is still working on your earlier request. You can ask to change or cancel it." It is never sent. Steering is picked by the first word (`taskIntent`), and cancelling needs an exact phrase.
- **Server** (`web/apps/server/src/live.ts`): `call.turn` is a single `Turn`. A second `live-delegate` gets a fake `live-result` ("A Hermes request is still in progress…") and is never submitted. Events are routed by one `admissionId` and one `execution_generation`; frames from any other admission are dropped.
- **End** leaves a running request running. A chat Talk created is closed only when no request is in flight.

## Hermes surface (source, `a6a705983d7`)

| Need | What Hermes offers | Notes for Talk |
| --- | --- | --- |
| Queue a second request | `prompt.submit` on the session-authority socket always builds a `'queue'` submission (`gateway/session_controls.py`, `submission()`). The receipt status is `started`, `queued` or `terminal`. | Talk's submit path already accepts `queued`. **Not** subject to `display.busy_input_mode`: that setting, whose default is `interrupt`, governs messaging-platform drains (`gateway/run_config_loaders.py`), not this socket. Only an explicit `interrupt_admission_id` interrupts. Confirm live before relying on it. |
| FIFO order | One FIFO per session, with no reorder verb (`gateway/session_queued_controls.py`). | Show requests in send order. |
| Cancel one request | `prompt.cancel {session_id, admission_id}` cancels that admission, even while it is still queued. | Talk already uses it for the running request. |
| Replace a queued request | `prompt.replace_queued` | Offered only for plain-text rows on sessions launched from an interactive source (`cli`, `tui`, `gui`, `desktop`, `acp`). Talk creates chats with `source: 'gui'`, so source says yes. A continued chat started elsewhere may not qualify. Feature-detect from the row's `queued_controls` in the pending snapshot. Otherwise fall back to cancel and submit again. |
| Steer a queued request into the running one | `prompt.steer_queued` | Moves the queued text into the running turn. Its outcome settles with that turn (`steered` or `interrupted`). Not needed for the first version. |
| Steer the running request | `session.steer {execution_generation, text}` | As today. |
| A queued request starts | Its `message.start` frame carries the admission id and mints the new generation (`gateway/session_authority.py`). | Route by admission, then adopt the generation from `message.start`. |
| Hold the queue on Stop | `session.interrupt {hold_queue: true}`, `prompt.resume_queue` | Not needed at first. Never send `hold_queue` to an owner whose snapshots lack `queue_held`. |
| Side questions | `prompt.background` and `prompt.btw` run a detached side agent: no admission, no FIFO turn, no transcript row, answered as `background.complete` / `btw.complete`. | **Rejected for this goal.** The work leaves no record in the chat, and Talk has no cancel or steer for it. |

Delegated GPT-Live turns run at the voice reasoning effort (`agent/voice_turn_route.py`). This is the same for queued requests and stays with the deferred [voice delegation context plan](2026-12-20-voice-delegation-context.md).

## Step 0 · The earlier `lost` call (needs approval)

An owner call on 2026-12-19 ended as `lost` about three minutes into a Hermes wait. The cause was never investigated. Long waits are exactly the case a queue makes more common, so look into it first.

Source shows these ways a waiting call can end:

| Where | What ends the call | What the log would show |
| --- | --- | --- |
| Browser | Peer connection `failed`/`disconnected`, data channel closed or errored, playback track ended, audio context no longer running | client `lost` after `peer_connected`, with no server failure |
| Browser | No `heartbeat`/`live-mode` frame for 12 s (`main.tsx`), which also covers a throttled or backgrounded tab | client `lost`, server `ended` with no `failed` |
| Provider | `session.closed` or an `error` other than `context_injection_incomplete` | client `provider_error` or `lost` |
| Server | Gateway socket missing a pong (checked every 5 s), or any gateway request taking over 30 s (`hermes.ts`) | server `failed` with `hermes_unavailable` at stage `waiting_result` |

**Needs your approval:** read only the sanitized `component: "voice"` lines for that call from the Talk user journal. These are events, stages, elapsed times and categories, with no content (see the [web README](../../web/README.md#diagnosing-a-quiet-call)). Record only which row of the table above it matches. If the journal has already rotated, record that and add one bounded diagnostic instead: the last stage and the time since the last heartbeat at `lost`.

## Options compared

1. **Queued admissions in the same chat (recommended).** It uses what Hermes already does, keeps every request and reply in one chat (so Conversations and Continue still work), and gives exact per-request cancel and replace. Cost: Talk's server and client must track several requests instead of one.
2. **Hermes sub-agents.** These already happen inside a turn and are visible through work notes, but the voice cannot start, queue or cancel them. They don't meet the goal.
3. **A separate chat per extra request.** This gives real parallelism, but it splits one conversation across chats, loses shared context, multiplies Conversations rows and makes End harder to reason about. Keep it as a later option for "do this in parallel" requests.
4. **`prompt.background` / `btw`.** Rejected: the work leaves no record in the chat and can't be controlled (see above).

## Design (option 1)

### Server (`live.ts`, contracts in `packages/shared`)

- Replace `call.turn` with an ordered `call.turns: Turn[]` (at most **1 running + 3 queued**, configurable). Find a turn by `requestId` for client control and by `admissionId` for events. Keep buffering early frames per turn until its receipt arrives.
- `live-delegate` while a request runs: submit at once. On a `queued` receipt, send the new `live-queued {callId, requestId, position}`. Above the cap, send a new `live-notice` value `queue_full`. Never send the fake `live-result`.
- On `message.start` for a queued admission: mark it running, adopt the generation, and send `live-started {callId, requestId}`. Results, notices and work notes then flow for that request as today.
- `live-cancel` targets its own `requestId`. Running and queued requests both use `prompt.cancel` by admission.
- A new `live-replace {callId, requestId, text, context}` uses `prompt.replace_queued` when the row offers it. Otherwise it cancels and then submits, and reports the new position. Talk says "replaced" only after Hermes confirms.
- **End** (owner decision needed, see below). Recommended: cancel the requests still queued, leave the running one running (as today), and say so in the ended view. `session.close` still waits until nothing is in flight.
- Labels only, as now. No queued request text is sent back to the client: the client already has its own copy.

### Client

- **`live-voice.ts`:** `activeId` becomes an ordered set of open requests. A new request while busy is sent with its own handoff context. The voice says "Queued after the current request" only after `live-queued`, and "I couldn't queue that" on a refusal. Results are spoken in the order they arrive.
- **Voice intent with several requests.** "Cancel" or "stop" cancels the **newest** open request, "cancel everything" cancels them all, and steer words still steer the running request. The precise tool is the Cancel button on each row. Owner decision below.
- **Transcript (`transcript.ts`, `conversation-log.tsx`).** A Work row gains a `queued` state ("Queued · 2nd", with no clock) and a **Cancel** button while the call is live. The row turns into the running row on `live-started`. A cancelled queued request settles as cancelled. The ended view drops the buttons, and the [kept last call](2026-12-21-context-meter-and-last-call-retention.md) stores the outcome only.
- **Status above the button (`work-view.ts`).** The headline stays on the running request. The accent line adds "1 queued" or "2 queued". Completion cues keep their 20-second rule. Queued requests never hold or extend a success cue, and new activity replaces one at once.
- **Tools terminal (`activity.ts`).** "Queued" and "Started from queue" lines go to the existing activity log, keyed by request.

### Privacy and safety

Request text stays where it already is: in the call view, in Hermes and in the kept last call. Nothing new goes to presence, logs or the bridge. Approvals stay in Hermes Web. A queued request that needs approval when it starts shows the existing "needs approval" notice.

## Phases

| Phase | Scope | Gate |
| --- | --- | --- |
| B0 | Classify the `lost` call (step 0). | Approval to read sanitized journal lines. |
| B1 | Contracts and server queue against the fake gateway: submit while busy, `queued` receipts, `message.start` adoption, targeted cancel, cap, End policy. | Saving shared or server files restarts the live Fastify and ends an active call, so do it with no call open. |
| B2 | Client: queued Work rows with Cancel, voice wording only after confirmation, the "N queued" accent, the ended view. | Hot reload; client only. |
| B3 | Replace: `prompt.replace_queued` with feature detection, plus the cancel-and-submit fallback. | As B1. |
| B4 | Live qualification on a fresh Talk chat: second request queues rather than interrupts, Cancel of a queued request, End with a queue, a continued chat from Hermes Web. | Owner call; record outcomes only. |

## Tests

- **Server (`live.test.ts`, fake gateway):** a second request gets a `queued` receipt and is never sent as `interrupt_admission_id`; frames from the queued admission are held until its `message.start`; cancelling a queued request touches only that admission; cap refusal; End cancels only queued requests; no fake `live-result` remains; activity stays labels-only.
- **Client:** reducer states (queued, then running, then settled; queued, then cancelled); voice wording waits for confirmation; "cancel" targets the newest request; speech frames and delegation context unchanged for a single request.
- **Browser (Chromium and Firefox fixtures):** two requests, Cancel on the queued row, End with a queue, End reachable across the device matrix with three rows open.

## Owner decisions needed

1. **End with requests queued:** cancel them (recommended), keep them running, or ask at End?
2. **Voice "cancel" with several requests:** newest (recommended), running, or ask "which one?"
3. **Queue cap:** 3 queued behind 1 running (recommended)?
4. Should the voice say aloud when a queued request **starts**, or only show it?
5. Step 0: may I read the sanitized voice journal lines for the 2026-12-19 `lost` call?
