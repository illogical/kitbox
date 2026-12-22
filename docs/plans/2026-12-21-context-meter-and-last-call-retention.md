# Handoff context meter and last-call retention

**Status:** Implemented 2026-12-22 (client only, live on Talk through hot reload; fixtures and automated tests only, not checked on a real call). See the handoff for what was built and the deviations: the constants and the record check live in the client, not `packages/shared`, so the live Fastify was not restarted; the stage's working summary is not kept after End, because of the 20-second completion-cue rule; and the thin meter under the voice line is not built (open question). Planned 2026-12-21. Owner approved the design. Source findings only (Hermes `364f6582025` checkout and current Talk client); no live checks. Related: [voice delegation context](2026-12-20-voice-delegation-context.md), [conversation continuity](2026-12-20-conversation-continuity-and-background-work.md).

## Context

Two owner ideas from 2026-12-21, captured as one plan document; nothing is implemented.

1. **Context meter.** The owner wants a rough live indicator of how much of a voice conversation is still inside the window that Hermes receives, so they can tell when earlier talk is starting to drop out. This builds on the [voice delegation context](2026-12-20-voice-delegation-context.md) findings, which are deferred; the meter is a visibility aid, not the fix.
2. **Last-call retention.** When a call ends, `CallController.end()` calls `transcript.clear()` and resets `work`, so the Work rows and steps vanish at once. The panel then switches to the Conversations tab, which re-reads Hermes' saved text (no work steps). The owner wants the full live view (spoken text, Kit replies, Work rows and steps) to stay after End, and the most recent call to survive in the browser afterwards.

## Correction: the limit is characters, not words or tokens

Verified in the local Hermes checkout (`~/.hermes/hermes-agent/gateway/session_surface.py:21,56`): `_VOICE_CONTEXT_LIMIT = 6000` and `committed['voice_context'] = context[-_VOICE_CONTEXT_LIMIT:]`. It is **6,000 characters** (newest tail, speaker labels like `User: ` included), roughly 1,000 words or about 1,500 tokens. It is not a token limit and not 6,000 words. Talk adds two earlier bounds on the same handoff (`web/apps/client/src/live-voice.ts`): `append` keeps the newest **100 fragments**, and the joined, labelled text is cut to 12,000 units (never the binding one, since Hermes cuts to 6,000). So the handoff window is: newest 100 fragments, then newest 6,000 characters, whichever bites first.

Not covered: the GPT-Live voice model's own session context. It is not defined in this repo, so it is **unverified** and the meter must not claim to measure it. Label the meter "Handoff to Kit", not "model memory".

## Owner decisions (2026-12-21)

- **Meter display:** a simple progress-bar-style visual at the bottom of the chat panel, **no percentage text**. Amber above 75%, red above 90%. A rough estimate is fine.
- **Retention store:** **IndexedDB, latest call only**, with a visible Clear. The owner does not want a server database. This is browser-specific by design.
- Show the ended call's full detail until the owner leaves it (Back, or another tab/chat).

## Design A · Handoff meter

- **Measure:** `used = max(chars / 6000, fragments / 100)` clamped to 0–1, where `chars` is the length of the exact labelled string `finishUtterance` builds for `context` (before the 12,000 cut). Extract one pure helper in `live-voice.ts` (for example `handoffWindow(fragments)`) used by both the delegate context and the meter so they cannot drift. Put `hermesVoiceContextChars = 6000` and `handoffFragmentLimit = 100` in `web/packages/shared/src/index.ts` with a comment naming the Hermes source line.
- **Behavior:** the window is rolling. At 100% the bar stays full and red; the meaning is "older talk is already being dropped from handoffs", not "call over". It fills during the call and never empties until the next call. A continued chat starts at 0 because earlier Hermes history is seeded separately and is not part of this window.
- **State:** `CallState.window: number` (0–1), updated from `LiveVoiceSession.append` through a callback like the existing `replyCue`/diagnostic ones, rounded to whole percents so it re-renders rarely. Counts only; no text leaves `live-voice.ts` for it.
- **UI:** a footer in `ConversationLog` (`web/apps/client/src/components/conversation-log.tsx`) under the scroll area: a thin track and fill using `role="meter"` with a label "Handoff to Kit" and no visible or announced percentage. Colour is not the only cue: at amber show "Getting full", at red "Full — older talk is being dropped" as a short text line. Fixture (non-live) calls hide it. Use the existing CSS tokens in `style.css`; check it against the [device matrix](2026-12-18-web-interface.md#device-matrix) and that End does not move. If the side panel is closed, a thin version under the voice line keeps the signal visible (confirm space in the layout budget first).
- **Honesty:** the bar says what would be handed to Kit if a request were sent now. It does not prove Kit understood or kept anything. The deferred voice-delegation plan still owns real mitigation.

## Design B · Keep the rich view after End

Two layers, each independently useful.

**Layer 1 · memory, no flicker.** Stop erasing on End. `TranscriptLog` gains a way to freeze the current transcript (rows including `work`) instead of `clear()`, and `CallController.end()` keeps the final `work` summary and window value. The next `start()` already calls `transcript.open()`, which clears, so a new call replaces the old view. On End the panel stays on the same content, with a small header "Ended call · 9:41 PM" instead of switching to the Hermes re-read. Rows keep their steps, times and outcome. Remove the effect in `main.tsx` that re-reads Hermes after a continued call, or demote it to a secondary "Saved by Hermes" section, so the richer view is not replaced by the poorer one.

**Layer 2 · IndexedDB, latest only.** New small module `web/apps/client/src/last-call.ts`:

- One database (`kitbox-last-call`), one object store, one record (fixed key). Writing replaces the previous call.
- Record: `{ version, endedAt, rows, earlier, windowFraction, workSummary? }`, validated with a shared Zod schema on read; any mismatch or error means discard silently.
- Saved at End and, to survive a discarded mobile tab, checkpointed (debounced) when a Work request settles. A call that never reached End is shown as "Interrupted call".
- Contains only what the live view already holds: bounded rows (existing `limits`), step labels (already capped), no tool arguments, results, reasoning, credentials or session identifiers. Never sent to the server, never logged, never put in the service-worker cache, never in presence.
- **Lifetime:** replaced by the next call; deleted by a visible "Clear" in the view; auto-expire after 30 days (owner decision); removed by "Clear site data". If IndexedDB is unavailable (private browsing, quota) the app works with Layer 1 only.
- **Where it shows:** a pinned "Last call · 9:41 PM" row at the top of the Conversations list, opening the same rich reader with a back arrow. This avoids matching it to a Hermes chat, because list handles are short-lived and opaque. Open question: later overlay its Work rows onto the matching Hermes chat if a stable, safe match exists.
- Reload: on page load the pinned row appears from IndexedDB; a call cannot resume from it.

**Leaving rule (owner's wording):** the live ended view stays while the owner stays in it; Back to the list or choosing another chat leaves it, but the pinned Last call row remains until replaced, cleared or expired. The Activity tab is untouched.

## Privacy note

This relaxes the earlier rule that call text is never cached ([voice delegation plan](2026-12-20-voice-delegation-context.md#future-qualification) asked for owner discussion first). The owner has now decided: one latest call, browser-only, owner-clearable. Update that plan's wording and the web README's privacy section to say exactly this, and keep every other rule (no logs, no presence, no server copy, microphone consent unchanged).

## Critical files

- `web/apps/client/src/live-voice.ts` — extract the handoff window helper; report the fraction.
- `web/apps/client/src/call.ts` — `window` state; `end()` retains instead of clearing; calls last-call save.
- `web/apps/client/src/transcript.ts` — freeze/retain, serialize/restore for storage (`reduceTranscript` stays the single reducer).
- `web/apps/client/src/last-call.ts` (new) and `components/conversation-log.tsx` (meter footer, ended header).
- `web/apps/client/src/components/conversation-picker.tsx` and `main.tsx` — pinned Last call row, tab/ended-call flow.
- `web/packages/shared/src/index.ts` — limit constants and the record schema. `style.css` — meter.

## Verification

- Vitest: meter maths (chars and fragment limits, labels counted, clamp, thresholds 75/90, equals the string sent as context); reducer retains rows with steps after freeze; record schema accepts valid and rejects stale or oversized data; expiry and replace-on-next-call.
- Playwright (Chromium and Firefox, fixtures only; real IndexedDB in the browser, so no new dependency): run a fixture call with work, End, confirm Work rows and steps remain; navigate to the list, reload the page, open the pinned Last call; Clear removes it; a new call replaces it; meter turns amber and red and shows the text cue without a percentage; layout at 1440, 844×390, 390 and 320 with End fixed.
- Standard commands from `web/`: `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e`. Docs: `python3 -B scripts/check_docs.py` and `git diff --check`.
- Report live checks separately and leave them open: a real long call crossing 75% and 90% (does the bar match when Kit actually loses earlier details?) and phone browser behavior. Deployment needs the owner's approval via `pnpm deploy:talk`.

## Open questions

- Resolved: 30-day expiry.
- Meter in the stage as well as the panel footer, if the panel is closed?
- Resolved: the 6,000-character cap is a temporary workaround. The owner expects to revisit it through a process or agent-skill approach, or as live voice models improve (GPT-Live competitors such as Gemini Live and Anthropic's voice mode). Not an immediate priority; record this in the plan. Keep the meter's constants in one place so the cap is easy to change.
- Out of scope: a separate Hermes presence dashboard page is a different thread; do not plan or build it here.
