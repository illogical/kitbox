# Talk and Mac · read a voice conversation

Implementation plan · 2026-12-19 · **Update 2026-12-20:** T1–T2 were implemented and released 2026-12-19 as `live-7a88d0d38cd065ba`, and the owner confirmed live transcription works. T3 streaming stays deferred. Prior Hermes text on resume and work notes are planned in [conversation continuity](2026-12-20-conversation-continuity-and-background-work.md). The text below is the original plan. Start with a client-only change. The browser and [Mac companion](2026-12-19-raycast-mac-call.md) can render the same conversation while audio continues. No Raycast AI account, new Hermes service or streaming gateway changes required for the first release.

## What the owner sees

During a call, choose **Show Conversation** to open a side panel on a wide screen or a collapsible sheet on a phone. Keep the mic indicator, End, urgent notices and existing wave accessible. On Mac the [Raycast command](2026-12-19-raycast-extension.md) brings the call window forward. After explicit reveal, that window can stay beside the current app. A launcher on another device has no access to the text.

Example of a single synthetic exchange, in arrival order:

| Label | Text |
| --- | --- |
| You · recognized | Which fixture tests failed? |
| Voice · generated | I’ll check with Kit. |
| Kit · reply | Two failed. The first timed out while connecting. The second did not release the simulated microphone. |
| Voice · generated | Two tests failed, one for connection and one for cleanup. |

Keep both the written result and the spoken summary. The user can read details even if the voice moves on, gets interrupted or produces no audible output. A casual exchange may have no Kit row. Recognition can be inaccurate. Generated words do not prove playback. The display is a record of received events during this call, never a claim of verbatim audio or durable chat history.

**Proposed defaults.** Start collapsed each call. Keep a bounded, in-memory log from Start so revealing it shows recent context. Explain this in the UI. Hiding the panel leaves the log available during that call. End erases it immediately even if Hermes continues working. Keep history, export, search, typed replies and watching other sessions out of v1.

## Evidence and limits

| Source | Current behavior | Implementation consequence |
| --- | --- | --- |
| Provider WebRTC data channel in [live-voice.ts](../../web/apps/client/src/live-voice.ts) | `input_transcript.added` and `output_transcript.added` carry text fragments. The 100-fragment context buffer feeds delegation. | Observe validated fragments independently. Preserve the context buffer, utterance settling, barge-in, audio queue and milestones. |
| Hermes gateway through [live.ts](../../web/apps/server/src/live.ts) | A matched `message.complete` or terminal `prompt.receipt` becomes `live-result` on the owner’s Talk socket. A busy branch can also send a local result. | Display the received text before queuing speech. A generic result is not guaranteed to be a complete Hermes answer. |
| [Talk contract](../../web/packages/shared/src/index.ts) | The server slices to 16,000 JS string units. No truncation flag or result provenance. `live-notice` carries an enum. | Label v1 results **Kit · reply**. At the limit say “May be shortened”. Use fixed notice copy. Reserve **written reply** for confirmed provenance. |
| [Call controller](../../web/apps/client/src/call.ts) | Routes by call ID. LiveVoiceSession checks the active request. [Talk](../../web/apps/client/src/main.tsx) shows notices now. | Subscribe after those guards. Keep actionable notices visible even when the log is collapsed. |

The installed Hermes source checkout at `364f6582025` was inspected on 2026-12-19. In `apps/desktop/src/lib/voice-live-wire.ts`, the frameless decoder maps both transcript additions to deltas with optional timing. In `apps/desktop/src/app/session/hooks/use-message-stream/gateway-event/message-stream.ts`, the chat client appends `message.delta` and seals `message.interim` separately. Interim commentary can already have appeared in deltas. This confirms source support, not the frame sequence on a live Kit call. The [gateway guide](https://hermesagent.com/docs/developer-guide/programmatic-integration) and [voice plan](2026-12-18-web-voice.md) are references. The [API server](https://hermesagent.com/docs/user-guide/features/api-server) has separate session authority.

## T1 · Capture display events without changing speech

1. Add client-only `transcript.ts` and `transcript.test.ts` beside the controller. Use a pure reducer and a separate disposable Zustand vanilla store owned by the controller. Subscribe only the conversation component. Keep display data out of diagnostics, shared presence, query caches and provider context generation.
2. Use local monotonic row keys and ordered events. A row holds source (you, voice, kit, notice), plain text, state (growing, settled, interrupted or unavailable) and an optional local turn reference. Scope all callbacks to the active controller generation. Never render, persist or log wire IDs. Do not match a voice summary to a Kit answer by timing alone.
3. At the validated data-channel handlers, append fragments in receipt order. Preserve whitespace across chunks, including split words, punctuation and repeated phrases. Ignore malformed events. Use a stable utterance identifier only if verified. Otherwise merge adjacent same-speaker fragments within the current speech segment. Close the segment on speaker change, input settle, interruption, intervening row or a tested inactivity gap. Treat the gap as formatting only. Never invent a provider final event. Mark interrupted output and prevent late output from being merged into a later turn.
4. After the matching request guard, append a result exactly once before `speak`, even if playback is muted or delayed. Empty text gets a neutral “No written reply received”. Use a fixed mapping for approval, clarification, steering, failed steering, cancellation and failure. Resolve the pending notice on `resolved` without adding an empty row. Only Hermes Web can approve. Distinguish interrupting playback from cancelling work.
5. Bound the store to 200 rows, 16,000 UTF-16 units per row and 128,000 total as initial budgets. Avoid splitting surrogate pairs. Mark clipping and evict oldest complete rows first, with a single earlier-text-removed hint. Batch UI notifications, never the control or media path. A display failure must leave End and voice operational.
6. Invalidate the generation synchronously on End, failed setup, disconnect, page teardown and replacement. Drop pending batches, callbacks, text references and React state even if media disposal throws. Preserve the normal browser’s end-on-hide rule. Only the opted-in companion may continue a hidden call. No restored log on reconnect.

## T2 · Render once for both clients

- Add `components/conversation-log.tsx`, scoped styles and disclosure state in [main.tsx](../../web/apps/client/src/main.tsx). Render escaped React text with wrapping and preserved line breaks. No raw HTML, remote images, automatic links, Markdown execution or message-driven actions. Treat model text resembling a permission dialog as plain text.
- Collapse long Kit replies after a short preview, with **Show more** for all received text. Follow the bottom only while already there. Offer **Jump to latest** when reading earlier rows. Preserve focus, scrolling and the hangup shortcut. Test narrow landscape, large type, keyboard, reduced motion and screen reader navigation. Announce settled updates once, never every token. Suppress hidden log announcements and avoid competing with spoken audio.
- Keep text inside the current call document. Raycast focuses the companion without receiving the log. If a separate browser tab owns the call, direct the user to that tab. A new window cannot attach by opening the same URL. Keep content out of widgets, menus, HUDs, screenshots in test reports, notifications, titles, clipboard automation and native IPC.

## T3 · Optional fidelity improvements

**Accurate source and truncation.** If needed, extend the strict result schema with explicit origin and truncation metadata, replace the busy fallback with a typed notice and handle empty final responses. Old clients validate strict objects. Negotiate capability before sending extra fields or coordinate a compatible rollout and rollback. Until then avoid guessing from string equality. The full reply may remain available in Hermes Web.

**Streaming written answers.** First determine with synthetic gateway fixtures whether final-answer segments are identifiable before completion. Inspect admission, generation, segment and replay semantics against the installed revision. If commentary cannot be excluded, retain completion-only display. Never forward thinking, tools, raw payloads or rendered markup.

If justified, add a negotiated, bounded display-only update to the existing Talk socket. Reuse session, admission and generation checks. Drop pre-admission deltas instead of filling the 32-frame early control buffer. On gaps or conflicts discard provisional text and wait for the final. Replace the provisional row once on completion or receipt recovery. Cancelled and failed requests cannot leave a successful row. Never speak deltas, submit them as context or let backpressure delay End. Test final-only clients and mixed versions.

## Verification and release

- Extend `live-voice.test.ts` and `call.test.ts` with fake channels and a fake clock. Cover whitespace, repeated words, long Unicode input, alternate speaker order, voice-only turns, generated-but-silent replies, barge-in, result before playback, duplicate completion, resolved notices, cancellation, disconnect and old callbacks after a new call. Compare delegation context and outgoing speech frames with the feature disabled.
- Extend [conversation.spec.ts](../../web/tests/conversation.spec.ts) with synthetic input, output and a longer Kit result. Inject fake data-channel and Talk events in a test-only harness using the real reducer and view. Keep the existing zero microphone request assertion and ordinary simulation protocol intact. Assert independent labels, expansion, protected End, scroll behavior, mobile layout, inert hostile text and a blank log on the next call. Exercise the same view in the Mac wrapper. Verify no transcript test hooks ship in live mode.
- Use distinctive synthetic markers. Assert absence from presence messages, observer and bridge output, logs, URLs, caches, web storage, analytics and Raycast state. The authenticated call path already carries conversation data. Check message types individually because the Talk socket multiplexes presence and call events. Preserve the [presence boundary](../SPECIFICATION.md) and [privacy rules](../../AGENTS.md).
- From `web/` run `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e`. Report browser gaps. Ship T1–T2 together behind a reversible client setting. Follow the [release procedure](../../web/README.md#tailscale-preview-service) with separate approval. Disabling the feature must stop collecting display rows and clear existing ones.
- With explicit consent check a real Vivaldi call, phone and companion separately. Verify recognition, a longer Hermes reply beside a shorter spoken answer, interruption, pending work after End and immediate local clearing. Record only outcomes. No live checks completed for this plan.

## Deferred

Seeing sessions started elsewhere requires new authorization and a scoped read or attach capability. Keep [continuation](2026-12-19-raycast-extension.md#r5--continue-with-kit-later) distinct from monitoring. Resuming a chat and showing its earlier messages are now planned in [conversation continuity](2026-12-20-conversation-continuity-and-background-work.md). A Hermes chat may contain only delegated work. Linking to an existing chat does not reconstruct every spoken exchange. No storage or presence policy change is needed here.
