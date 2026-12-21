# Talk conversation continuity, work notes and background work

**Status:** Owner decisions and verified feasibility, 2026-12-20. C1–C3 and W1–W2 are released. The R1–R3 refinement below is implemented in source and synthetic fixtures only (not deployed). The rest is not implemented. Nothing here is authorized for live access. Each phase needs its own approval for deployment and for any live Hermes read.

## Owner decisions

- **Which chats are listed:** local Hermes chats, the set Hermes Web's sidebar shows (Talk, Hermes Web, desktop, CLI). Exclude Discord and other messaging lanes, hidden or archived chats and empty chats. Mark Talk-started chats where Hermes reports the client.
- **Where the list lives:** the side-panel slot already used by call text. While idle, a **Conversations** button opens it: right column at 900 px and wider, bottom sheet below. Each row shows the title, then the last-activity time in gray. **New conversation** stays the primary button. *Superseded by R2–R3 below: the list is now a tab, and choosing a chat reads it instead of asking to continue.*
- **Work notes:** one grouped row per request that updates in place ("Kit is working · 0:42", collapsed steps), settling to "Worked 1:12 · 5 steps".
- **Prior text on resume:** the panel shows "Earlier in this chat" (about 20 recent Hermes messages), then this call's live text. Messages are read on demand, kept in memory and cleared on End.
- **No Hermes source changes.** KitBox touches only Hermes configuration (`webapp.public_url`, the observer plugin, the gateway launcher override).

## Owner direction · 2026-12-20 (refinement R1–R3)

After trying W1–W2 live, the owner asked to refine what is shown rather than add features. Decisions:

- **R1 · Hermes above, voice below.** Remove "You can keep talking." and "Live mic". Everything above the button is Hermes: the headline is "Kit is working · 0:05", then "Started at 9:41 PM", then a green accent line kept for extra live detail (current step, tool and helper counts) and problems (amber). The voice state (Listening, Speaking, Interrupted) moves to a line below the button, shown only during a call. On finish: "Kit finished" over "Finished at 9:41 PM · Took 23 seconds" or "Took 2:40 minutes", for at most 20 seconds and replaced by fresh work. Failures and cancellations stay until the next request. All times are Eastern, with no zone printed.
- **R2 · Side-panel tabs and Activity.** The panel is open by default where it fits and toggled by an icon button at the top right of the header, never a button at the bottom centre. Tabs: Activity | Conversations while idle (opening on Activity), Conversation | Activity during a call. Activity is a terminal-style log of Hermes activity seen in this browser tab, in memory until the tab closes, with Clear. It holds no spoken or chat text. A desktop-only bottom drawer was tabled in favour of the tab, which works at every size.
- **R3 · Browse without calling.** Choosing a chat opens its transcript in the panel with a back arrow; no confirmation dialog and no auto-start. The big button continues that chat. After End the chat stays open and is read again so its saved text can be reviewed, with a "Back to conversations" button at the end of the text. Work steps are still not persisted, so a chat read later shows conversation text only.

Feasibility (Hermes source `364f6582025`, not live): `session.resume` mounts a chat read-only ("an ended row stays ended until the first admitted turn reopens it"), and its snapshot carries `messages`. Reading a chat is therefore resume, take the messages, then `session.detach`, on a short non-voice connection, exactly as Continue does minus voice. `session.history` exists but needs an attached session, so it adds nothing here. Implementation details are in the [web README](../../web/README.md#conversations). **Still unverified live:** that reading a chat leaves it unchanged and detached (needs an approved read-only check like C0), Eastern times on the owner's devices, and real step labels. The owner's 2026-12-20 screenshot showed a Work row with no steps, so live `tool.*` frames may not be reaching Talk.

## Owner feedback after R1–R3 live use · 2026-12-20

The owner released and tried R1–R3 and shared screenshots. Keep: Hermes status above the button, the green step line with counts, the "Kit finished · Finished at … · Took …" cue, the Work row with checked steps, tabs and Activity. Real `tool.*` labels (terminal, execute code) reach Talk and are shown, so the earlier "no steps" worry was about timing at the start, not missing events. Changes wanted:

- **R4 · Fixed panel toggle.** The toggle sits in the header, which shrinks to the stage column when the panel opens, so the button jumps left. It should be pinned at the viewport's upper-right corner in both states, in the blank space beside the panel's tabs. Lesson: place controls by where they sit on screen, not by the container they happen to be in, and check that a control does not move when a neighbour opens.
- **R5 · Steps expanded by default.** The Work row's step list opens by default (running and finished), with a button to collapse it.
- **R6 · Start state.** For a few seconds after "Kit is working" there is no step line. Show a plain waiting line rather than blank space, without implying a step.

## Owner clarification · 2026-12-20 (live call work view)

The goal of W1–W2 is **one live view, not two threads**. During a call, the transcript should merge what was said with when Hermes was working and when it finished, so the owner can see at a glance that the voice side is ready to talk while Hermes works in the background.

- **Display only.** Activity is shown during the call and is not persisted. It is erased on End like call text. *R2 refines this: the Activity tab keeps step labels and outcomes in memory until the browser tab closes; call text and the work row are still erased on End.* No tool arguments, results, reasoning or full turn text are needed; labels, start and finish times and outcome are enough. Fuller detail is optional and not a goal.
- **Status clarity.** The status above Start and End does not say that the voice is ready to continue while a Hermes request is still running. W1–W2 must separate the two states, for example voice listening while "Kit is working · 0:42". The grouped work row in the transcript is the log of when work began, which steps ran and when it finished, failed or was cancelled.
- **Living log.** The transcript behaves like a VS Code agent log: rows appear as actions happen, stay after they finish, and the log keeps scrolling as it does now. When work settles, the row stays behind with a short outcome line (duration, step count and a brief completion message built from what Hermes returned). Hermes's full reply remains its own Kit row.
- **Mid-work speech (open questions to settle with the owner).** Today anything said while a request runs reaches only the voice model, unless it begins with a steer word ("actually", "instead", "also", "wait", "use", "change", "make that", "correction", "no") or is an exact cancel phrase. A new delegation gets "still working" and is dropped. The work view should make this visible, and B should decide whether a later refinement is queued as a follow-up instead of dropped.
- **Constraints.** Hermes emits `tool.start/complete`, `subagent.start/complete` and `status.update` only for the admitted request, and only labels may cross to the client (see W1). Summaries and reasoning are not streamed as live text. Talk allows one Hermes request per call, so a second request gets "still working" until the first settles. Coverage metadata stays out of every interface, and activity never travels through presence, logs or storage. Live behavior of these events is unverified until the owner's call.

## Verified Hermes surface

Inspected in the installed checkout `364f6582025` on 2026-12-20, which had no local modifications. This is source evidence, not a live observation.

| Need | Hermes provides | Notes |
| --- | --- | --- |
| List chats | `session.list` with `scope: 'stored'`, `picker: true`, `limit` (max 200), `query`, `cursor` | Ordered by last activity. Rows carry `title`, `last_active_at`, `message_count`, `running`, `source`. Titles come from Hermes auto-titling. |
| Resume | `session.resume` | Snapshot includes `messages`, `running`, `pending`, `prompts`, `execution_generation`, `info.client`. `session.detach` releases it. |
| Voice memory | `history` on `/api/audio/voice-live/session` | Talk sends `[]` today. Hermes desktop sends the newest 24 text messages, 6,000 characters, 1,200 per message. |
| Attribution | `client: {name, version, kind}` on `session.create` | Gateway advertises `session-client-v1`. |
| Work events | `tool.start`, `tool.complete`, `tool.progress`, `subagent.start/complete`, `status.update` | Stamped with the admission and generation Talk already checks. Tool events carry human `labels[].text`. |
| Overlapping work | A second `prompt.submit` on a running session returns `queued`; `prompt.steer_queued` and `prompt.replace_queued` exist | The one-request limit is Talk's, not Hermes's. |

**C0 result · 2026-12-20, live read-only probe.** With approval, Talk's deployment-token connection made one stored `session.list` (picker, 20 rows) and one `session.resume` of a non-running chat, twice in total because the first output was truncated. Only field names, counts and booleans were recorded. No titles, previews or message content were printed, and no turn was submitted.

- **Listing works for Talk's token.** 20 rows and a next-page cursor. Row fields: `id`, `session_id`, `resolved_id`, `title`, `source`, `started_at`, `message_count`, `model`, `running`, `preview`, `cwd`, `workspace`, `git_branch`, `last_active_at`, `pinned`, `last_reply`. Every row had `last_active_at`. 6 of 20 had a title, so an "Untitled conversation" fallback is needed.
- **Empty chats are real and common.** 14 of 20 rows had `message_count` 0. This confirms the review finding: filter them out and create Talk's chat on the first delegation.
- **Sources are mixed.** Rows were `local`, `gui` and `discord`. The list must filter by source to keep Discord out, as decided.
- **Resume works.** Snapshot fields included `messages`, `running`, `pending`, `prompts`, `subscription_id`, `execution_generation` and `info`. Message roles were `user`, `assistant` and `tool`, so the history builder must keep only user and assistant text and skip tool rows. Message fields: `role`, `content`, `timestamp`, `message_id` and internal ones.
- **No client label on that older chat** (`info.client` was null; its `info.source` was `gui`). Whether a Talk-created chat reports the label is unverified until C2.
- **Detach needs the `subscription_id`** from the resume snapshot (`session_id` alone is refused). My probe omitted it and the call was rejected, so detach itself is untested. Closing the socket also ends the viewer.

Rows also carry `preview` and `last_reply`. Do not forward them to the client.

**Limit to state in the interface.** Hermes stores a voice-only exchange only when it is sent with a delegated request. Talk after the last delegation is not saved, and a resumed chat will not remember it.

## Phases

### C0 · Discovery with the live gateway (done 2026-12-20)

Completed read-only; see the result above. Remaining C0 questions move to C2: detach with `subscription_id`, whether a Talk-created chat reports its client label, and how a resumed chat behaves under a real turn.

### C1 · Server list adapter

Add an owner-gated `GET /api/conversations?cursor=` backed by a short gateway connection. Return sanitized rows only: an opaque in-memory handle (10-minute lifetime, one profile, real IDs stay on the host, as in [R5](2026-12-19-raycast-extension.md#r5--continue-with-kit-later)), title or "Untitled conversation", `lastActiveAt`, `running` and `fromTalk`. Drop `preview` and `last_reply`. Page by 20. Strict Zod schemas in `packages/shared`. The simulation reuses the fixture chats.

### C2 · Continue flow

- `live-start` gains an optional `resume` handle (strict schema, old clients unaffected).
- The server resumes instead of creating. It refuses a running chat, pending work or prompts ("busy"), and not-found or permission-denied, with no fallback to a new chat and no silent resume.
- It keeps only user and assistant text messages (skipping tool rows) when building bounded `history` for `negotiate`, sends the client a bounded plain-text `live-history` of about 20 messages, and detaches on End using the snapshot's `subscription_id`.
- The greeting acknowledges the continued chat. Hermes approvals stay in Hermes Web.
- Create the Hermes chat on the first delegation rather than at Start, so calls with no request leave no empty chats. Pass `client: {name: 'kitbox-talk', kind: 'webapp'}` for attribution. The picker also hides `message_count == 0`.

### C3 · Interface

- Idle **Conversations** button opens the panel slot. Rows: title, gray time, a small Talk label, "In use" and disabled when running. Page 20 rows at a time.
- Selecting a row asks for confirmation naming the title, with **Continue by voice**. Ordinary Start stays fresh.
- Panel sections: "Earlier in this chat · from Hermes", then "This call". Update the current copy ("This call only… erased when the call ends") and say that voice-only talk is not saved.
- Keyboard and screen-reader operation. The list stays in memory only.
- Must pass the [device matrix](2026-12-18-web-interface.md#device-matrix), including the new tablet and breakpoint viewports.

### W1 · Work notes, server

Add opt-in `activity: true` on `live-start`, like `progress`. Map `tool.start/complete` and `subagent.start/complete` for the active admission to `live-activity {requestId, kind, label, phase}`. Labels come from `labels[].text` or a sanitized tool name, at most 60 characters. Never forward arguments, previews, context, results, reasoning or `message.interim`. Cap 50 steps per request and coalesce bursts. Keep it off presence and out of the voice path.

### W2 · Work notes, client

Add a transcript row source `work`: one row per request with steps, start and end. Elapsed time is a component-local timer. Announce only start and finish. Prove speech frames and delegation context are identical with activity on and off, extending `transcript.test.ts`.

### Later · Long-running work after the call ends (needs its own planning)

Owner concern, 2026-12-20: a long Hermes task should not require leaving a voice session open. The owner may end the call while work is still active in that Hermes chat and still wants the result. Candidate direction, not a decision: owner-only notifications in the web app (and possibly the installed client) that bring attention to a chat whose work finished or needs approval after the call ended. Open questions: how Talk learns of completion with no call open (a presence-style signal versus a chat-level poll), how the owner returns to that chat (resume from the Conversations list), what may be shown without exposing chat content (titles stay on the owner-authenticated Talk path), retention, and whether End should keep or cancel running work (End currently leaves submitted work running). Plan this separately after W1–W2 and B step 1; do not imply durability until proven.

Owner direction, same day: a central view may eventually belong on the **main Talk page** (around Start/End), not inside a call. While Hermes is busy, show what is being worked on and any queued requests, each with **Discard**, so ending a call that leaves work or queued requests running stays transparent and controllable. Constraints: this detail must travel on the owner-authenticated Talk path, never through presence (AGENTS.md). Whether Talk can read and cancel another chat's queue (resume `pending` / `prompts`, `prompt.cancel` by admission) without taking over the chat is unverified.

**Owner decision on order, 2026-12-20:** future, not next. Requests from several voice sessions create several work streams (each fresh call is its own Hermes chat, and chats run in parallel), so design for that. Build the queue **per conversation first** (B step 2), and only after it works well consider a central dashboard of every running chat and its queue.

### B · Background work (after C and W)

1. Investigate the call that ended as `lost` about three minutes into a Hermes wait (recorded in the handoff). Long tasks are that case, and work notes will help.
2. Compare allowing a queued second admission (a turn map keyed by request, targeted steering and cancellation, Hermes queue semantics) with Hermes's own sub-agents (already visible through W1) and a separate session. Choose the smallest design that keeps voice responsive.
   - **Owner request, 2026-12-20: visible, cancellable queue (like VS Code).** A request made while Hermes works should be queued, not dropped. Each queued request appears in the call log with its own **Cancel**, and a change of intent can replace a queued request. Hermes already supports this: a second `prompt.submit` returns `queued`, `prompt.cancel` targets one admission even while queued, and `prompt.steer_queued` / `prompt.replace_queued` exist. Decide what End does to queued requests (they would keep running today), and never let the voice model claim a change it did not send.
3. Keep the existing questions: task ownership and correlation, result timing, ambiguity prompts, interruption of speech without cancelling work, retention limits, privacy and what happens when a call ends. Do not imply durability unless proven.

Speaking while Kit works reaches only the voice model today. Only a cancel phrase cancels, and a new task gets "still working". Work notes should make this visible.

## Acceptance and tests

- **Automated (synthetic first):** gateway fixtures for list, resume, busy, deleted and unauthorized chats; wrong-handle and expired-handle rejection; history bounds; no fallback to a new chat; activity labels without arguments; identical speech and delegation with activity on and off; no list, title, history or activity text in presence, logs, URLs, storage or caches.
- **Layout:** the device matrix plus 899/900 px, 200% zoom and both orientations, with End, mic state and notices never covered.
- **Live, separately approved:** recall of a synthetic prior fact, isolation from a second chat, approvals still in Hermes Web, a real work note during a delegated task. Record outcomes only.
- **After `hermes update`:** recheck the revision, advertised capabilities (`session-client-v1`, `session-list-picker-v1`) and the contract fixtures.

## Privacy boundary

Chat lists, titles, history and work notes travel only on the owner-authenticated Talk path. Never through presence, the bridge, the panel, Raycast, logs, caches or URLs. Retain nothing beyond the call except the short-lived handle table, the chat open for reading and the Activity log, both held only in the browser tab's memory (owner decision R2–R3, 2026-12-20).

## Coding handoff

For a fresh session. Read [AGENTS.md](../../AGENTS.md), the [handoff](handoffs/CURRENT.md) and this plan first. Work in `web/`, source and synthetic fixtures only. No deploy, restart or live Hermes call without new approval. Keep each session small: **session 1 = C1–C3**, **session 2 = W1–W2**, **B later**.

### Where the code is

| Concern | File | Anchor |
| --- | --- | --- |
| Wire contracts (strict Zod, discriminated unions) | `web/packages/shared/src/index.ts` | `clientMessageSchema` (`live-start` has opt-in `progress`), `serverMessageSchema`, `chatSchema` |
| Owner gate, routes, fixture chats, WebSocket | `web/apps/server/src/simulation.ts` | `onRequest` hook checks `tailscale-user-login`; fixture `chats` array; `GET/POST /api/chats` |
| Hermes HTTP and gateway RPC | `web/apps/server/src/hermes.ts` | `connect()` (ticket, socket, `runtime.describe`), `negotiate()` sends `history: []`, `request()` caps 8 pending |
| Live call state machine | `web/apps/server/src/live.ts` | `start()` calls `session.create`; `event()` filters by session, admission and generation; `delegate()`; `release()` |
| Client call controller | `web/apps/client/src/call.ts` | `start()`, `end()`, `receive()`; owns `TranscriptLog` |
| Provider data channel | `web/apps/client/src/live-voice.ts` | transcript hooks, `finishUtterance()` single-request guard |
| Call text | `web/apps/client/src/transcript.ts`, `components/conversation-log.tsx` | reducer, row sources, panel copy |
| Layout and panel slot | `web/apps/client/src/main.tsx`, `style.css` | `data-log="open"`, ≥900 px grid |
| Time formatting | `web/packages/shared/src/presence-labels.ts` | `compactObservationTime` |
| Tests | `web/apps/server/src/live.test.ts`, `hermes.test.ts`, client `*.test.ts`, `web/tests/conversation.spec.ts` | fake gateway, fake channels, fake clock |

### Session 1 · C1–C3 steps

1. **Contracts.** Add `conversationRowSchema` (`handle`, `title`, `lastActiveAt`, `running`, `fromTalk`), a page schema (`rows` ≤ 20, `nextCursor` optional) and an optional `resume` handle on `live-start`. Add server `live-history` (`callId`, messages ≤ 20 with role `you`/`kit`, plain text ≤ 4,000 each) and a `resume_unavailable` error code. Keep objects strict.
2. **List adapter (`hermes.ts` or a new `conversations.ts`).** Add `listConversations(cursor)`, which runs `session.list {scope:'stored', picker:true, limit:20, cursor}` on a short connection and closes it. Keep only `source` in `local`/`gui`/`cli`/`tui`, with `message_count > 0`, not hidden or archived. Map to rows. Hold handle → `{sessionId, expires}` in a bounded in-memory map (10 min, ≤ 500 entries, random 128-bit handles). Pass the Hermes cursor through only when it is opaque; otherwise keep it host-side behind a handle too. Never log IDs or titles.
3. **Route.** `GET /api/conversations` behind the existing owner hook, `Cache-Control: no-store`. Simulation mode serves the fixture chats as rows.
4. **Continue (`live.ts`).** When `resume` is present, resolve the handle (single profile, unexpired) and call `session.resume`. Refuse when `running`, `pending.length`, `prompts.length` or the call fails, sending `resume_unavailable`. Never create a fallback chat. Use the returned `session_id` and keep `subscription_id` for `session.detach` in `release()`. Build `history` from `user`/`assistant` text only (newest 24, 6,000 total, 1,200 each, Hermes desktop's `toLiveHistory` shape) and pass it to `negotiate`. Emit `live-history`.
5. **Lazy create.** For a fresh call, defer `session.create` (with `client: {name:'kitbox-talk', kind:'webapp'}`) to the first `live-delegate`, then submit. Keep the existing receipt and early-event handling. Update `live.test.ts`, which currently asserts create at start.
6. **Client.** Add a `Conversations` button while idle that opens the panel slot with the list (fetch on open, memory only, page 20). Selecting a row asks for confirmation naming the title, then **Continue by voice** starts with `resume`. On `live-history`, the transcript gets an "Earlier in this chat · from Hermes" section before "This call". Update the panel note copy to say voice-only talk is not saved. Show refusal as "That conversation can't be continued here. Open it in Hermes Web." with no auto-start.
7. **Tests.** Server: list filtering (Discord, empty, hidden dropped), handle expiry, replay and wrong-profile rejection, busy refusal without create, history bounds and tool-row skipping, detach with `subscription_id`, and lazy create (no `session.create` when nothing is delegated). Client: picker rendering, confirmation, history section, End clears both sections. Browser: add 744×1133, 834×1194, 1032×1376, their landscapes and 899/900 px. Check End and the mic state are never covered with the list open. Use distinctive synthetic markers and assert none reach presence, logs, storage or URLs.

### Session 2 · W1–W2 steps

1. **Contracts.** Opt-in `activity: true` on `live-start`. Add server `live-activity {callId, requestId, kind: 'tool'|'agent', label ≤ 60, phase: 'start'|'end'}`.
2. **Server (`live.ts` `event()`).** After the existing admission and generation guard, map `tool.start`, `tool.complete`, `subagent.start` and `subagent.complete`. Take the label from `labels[0].text`, else a tool name matching `[a-z0-9_.-]{1,64}`, else "a tool". Drop arguments, preview, context, results, reasoning and `message.interim`. Cap 50 steps per request and coalesce repeats within 500 ms. Send only to clients that opted in.
3. **Client.** Add transcript source `work`: one row per request, steps appended in place, settled on result, notice, cancel or failure. Elapsed time is a component timer while the row is open. Announce start and finish only. Render "Kit is working · m:ss" with collapsed steps, then "Worked m:ss · N steps".
4. **Status and outcome (owner refinement).** The status above Start and End must show voice readiness and Hermes work separately, so it is clear the voice can keep talking while a request runs (for example the call phase plus "Kit is working · 0:42"). Status wording lives in `web/apps/client/src/profile-view.ts` and `packages/shared/src/presence-labels.ts`; keep call state distinct from profile presence and never add coverage wording. When the work row settles it stays in the log with a short outcome line (elapsed time, step count, and done, failed or cancelled); Hermes's reply remains its own Kit row. Keep the existing scrolling behavior of the call text.
5. **Tests.** Payloads with hostile arguments never surface. Steps are capped. Rows from another admission are ignored. Speech frames and delegation context are identical with activity on and off. Browser shows the grouped row and keeps End reachable.

### Gates

From `web/`: `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e` (WebKit cannot launch on this host; report it). Root: `python3 -B scripts/check_docs.py`, `git diff --check`. Update [TASKS](../TASKS.md), the handoff and the web README. Record any release only in [deployment history](../DEPLOYMENT.md), after separate approval and the scripted release workflow. The server changes, so the client-only deploy is not enough.
