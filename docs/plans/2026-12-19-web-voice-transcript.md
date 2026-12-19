# KitBox Web · voice conversation text

**2026-12-19. Research and scope only. Nothing is implemented.** Show the text of a KitBox Web voice call on screen: what the user said, what GPT-Live said and what Kit (Hermes) returned for delegated work. Watching other Hermes sessions is out of scope for now (see [Deferred](#deferred)).

## Findings

**The text already reaches the browser.** The pieces exist but nothing renders them.

| Text | Where it appears today | Shown? |
|---|---|---|
| User speech | Client handles `input_transcript.added` from the provider data channel in [live-voice.ts](../../web/apps/client/src/live-voice.ts) | No. Kept in a private 100-item `fragments` buffer used as delegation context. |
| GPT-Live speech | `output_transcript.added`, same file | No. Same buffer, plus a reply-cue animation. |
| Hermes reply | Server [live.ts](../../web/apps/server/src/live.ts) handles gateway `message.complete`, then sends `live-result` (≤16,000 chars, schema in [shared](../../web/packages/shared/src/index.ts)) | No. The client only speaks it back through `delegation.context.append`. |

So voice-call text needs no new Hermes capability and no new server channel. It needs a client transcript store and view. Streaming Hermes text as it is written (deltas) is the only part that would require new server work, and is optional.

**Official Hermes paths** (public docs, checked 2026-12-19; not yet checked against the installed revision):

1. **Gateway WebSocket** (`/api/ws`, ticketed). The Webapp's own path and the one KitBox Talk already uses. Hermes' API-server docs direct clients that need to work on an existing chat to attach here with `prompt.submit` on the shared session. Used for this plan.
2. **API server** (OpenAI-compatible `/v1/chat/completions`, Responses API, Runs and session-chat endpoints). Bearer key, loopback by default. Stateless or response-chained, so it is not a way to follow a session another surface owns. Not used.
3. **Hermes Webapp.** Already renders chat text. Useful as the reference for event handling and as the place where approvals stay.

## Who set the content boundary

The rule is narrower than I first summarized. It restricts **presence**, the path from the Hermes observer through the bridge to the panel and web presence display. It does not restrict the authenticated voice session, which is a separate path.

| File | Rule |
|---|---|
| [SPECIFICATION.md](../SPECIFICATION.md) (presence section) | "Keep presence bounded to allowlisted metadata… Never forward raw tool arguments, transcripts or reasoning through presence." |
| [AGENTS.md](../../AGENTS.md) (Web voice) | "Never… send conversation content through presence." Also: keep session identifiers and private chat data out of Git and logs. |
| [Web presence plan](2026-12-18-web-presence.md) | The Fastify presence poller copies only coarse fields and ignores captions and other content. |
| [Hermes observer README](../../integrations/hermes/README.md) | The observer reports activity and timing, not message content. |
| [Web stack plan](2026-12-18-web-stack.md) | Hermes owns chat history. No application database in v1. Keep session data out of browser persistence, URLs, analytics and logs. |

Likely reasons, inferred from the documents rather than stated in them: the panel is a shared, glanceable display in a room, the bridge link and observer are a separate trust domain from the authenticated chat, and the observer runs inside Hermes where leaking prompts would be hard to undo. This plan does not touch any of that. Voice text travels only over the authenticated, origin-checked Talk socket to the browser that started the call, which already receives it.

**What would need your decision to relax:** only the storage and logging rules, if you want history that outlives the call. Decide in [Open decisions](#open-decisions). Nothing here requires editing the presence rules.

## Scope

In scope:
- A live transcript of the current call: user, GPT-Live and Kit entries, in order, in the existing conversation layout (see the [interface plan](2026-12-18-web-interface.md)).
- Distinguish provider speech from the Hermes result, and show approval, clarification, cancellation and failure notices inline as text. Approvals still resolve in Hermes Web.
- Clear the transcript on hangup, tab close or call replacement.

Out of scope: sessions not started by KitBox Talk, text chat input, transcript persistence, exporting, search, any change to presence, the bridge, the panel or firmware.

## Design

1. **Shared contract.** Reuse `live-result`. Add a client-only transcript entry type `{id, role: 'user' | 'assistant' | 'kit' | 'notice', text, turnId?, final}` in `web/packages/shared` only if the server needs to emit it. Provider transcripts are client-originated, so a client type may be enough.
2. **Client store.** A Zustand slice owned by the disposable call controller. Bounded (for example 200 entries, 16,000 characters each). Held in memory only: no localStorage, URLs or analytics. Cleared on call end.
3. **Controller.** Emit entries from `input_transcript.added`, `output_transcript.added`, `live-result` and `live-notice` instead of, or in addition to, the private `fragments` buffer. Merge consecutive provider fragments within one utterance. Ignore stale results with the existing request and call-ID checks so a late reply never lands in a new call.
4. **View.** An accessible, scrollable log (`role="log"`, polite live region), safe text rendering with no HTML or Markdown execution, links not auto-opened, respect reduced motion. Hermes replies can be long, so collapse beyond a threshold.
5. **Optional later: streaming Kit text.** Inspect the installed gateway for delta events. If present, forward them as bounded events on the existing Talk socket and reconcile with `message.complete`. Skip if absent.
6. **Logging.** Keep the current rule: journal and browser diagnostics record milestones, never text.

## Verification

- Vitest for the store (bounds, clearing, ordering, stale result rejection) and component tests for the log (escaping, long text, notices, reduced motion).
- Extend the existing fixture scenarios in `web/tests/` for a delegated turn, interruption, late result after hangup and dropped control connection. Assert the transcript is cleared and nothing is written to storage.
- Assert the presence socket, bridge and panel output are unchanged and carry no text.
- Live check, with consent and separate from automated tests: one real call, confirm text matches what was heard and the Hermes reply. Record it as user-confirmed only if the user confirms.

Run from `web/`: `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e`.

## Open decisions

1. Should the transcript be ephemeral (recommended, matches current rules), or kept after a call by linking to the Hermes chat that already stores it?
2. Show GPT-Live's spoken text, or only the user's words and Kit's results? Provider speech can differ from what Kit wrote.
3. Is Kit's full reply shown even when the voice model only summarizes it aloud?
4. Display placement on a phone: inline in the call view, or a pull-up sheet?

## Before a full plan

Beyond the decisions above, this is what is still missing:
- The installed Hermes revision's gateway event list, especially streaming deltas. This is the open item in the [web stack handoff](2026-12-18-web-stack.md). Record the version and event names, not message contents.
- Whether the transcript should include tool or reasoning events. The default is no.
- A threat check on rendering model-written text.
- The current state of the uncommitted changes under `web/apps/client/`, which touch the same controller. Coordinate before editing.

## Deferred

**Seeing sessions KitBox did not start** (Discord, Hermes Web, Desktop) needs a way to detect that a session is active and when a new one begins, plus a read or attach capability for an existing session and an authorization decision. Candidates to research later: gateway session list and attach events, and whether observing needs its own scoped credential. It also touches the presence boundary above, so it needs your explicit decision first. Revisit after the voice transcript ships.
