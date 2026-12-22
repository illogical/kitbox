# Voice delegation context and long discussions

**Status:** Deferred for a dedicated planning session, at the owner's direction on 2026-12-20. Source findings recorded against Hermes `364f6582025` and the current Talk implementation. Live behavior and mitigation choices need further investigation.

## Goal and concern

The owner wants to brainstorm complex ideas aloud and eventually ask Hermes to act on them, with confidence that earlier requirements, corrections and decisions survive the handoff. A fluent voice conversation can give the impression that Hermes heard the entire discussion. In reality, context can fall out of the delegation window without either the owner or Hermes knowing what was lost. A successful task or a complete-looking call transcript cannot establish that all the intended details reached the agent.

For now the owner will keep live voice discussions short, ask Hermes to capture ideas promptly and review the resulting chat or note. For longer back-and-forth discussions, the owner can dictate into Hermes text chat using Superwhisper. The [README warning](../../README.md#presence-and-conversation) should remain until the limitation is addressed.

## What happens today

GPT-Live handles the low-latency conversation and signals a native client delegation when Hermes should answer or act. The client collects the user's recognized words and recent transcript from both speakers. Hermes executes the request in its regular chat, with its normal tools and chat history. The result returns to the live model for speech.

| Stage | Current limit or behavior |
| --- | --- |
| Native Hermes desktop | Recent transcript within five minutes and 6,000 characters, keeping the newest fragments. GPT-Live's delegation carries an ID and no rewritten request. |
| Talk | `LiveVoiceSession` retains the newest 100 provider transcript fragments, which can be much shorter than 100 conversational turns. It sends the latest settled utterance separately (up to 12,000 JavaScript string units) and the newest 12,000 units of joined, speaker-labelled transcript as `context`. |
| Talk server | Submits the utterance as `text`, recent transcript as `voice_context` and `surface: voice-live` through canonical `prompt.submit`. |
| Hermes admission | `voice_context` is silently sliced to the newest 6,000 characters, including speaker labels. This is an additional context limit. The request itself is a separate field. |
| Hermes model input | The recent spoken exchange is attached to the user message as a per-turn note. The visible chat row contains the request, and Hermes can retain the supplied context in the stored model-facing message (`api_content`). Ordinary chat history and its normal compression are separate. |
| Continued calls | Hermes's existing chat is resumed. The voice model is seeded with a bounded history of its own (newest 24 user/assistant messages, up to 6,000 characters in total and 1,200 per message). Earlier voice-only talk that never reached Hermes is lost when the call ends. |

The gateway's 6,000-character limit is an upper bound on recent spoken context. Fragment eviction can discard details considerably earlier, and transcript recognition can introduce errors. Context is copied and clipped by the client and gateway. There is no automatic rolling summary or handoff-completeness indicator in Talk. The separate call transcript is for display, with its own bounds.

The agent also receives instructions to answer in concise spoken sentences unless the user asks for detail. Live delegations keep the session's model and temporarily apply `auxiliary.voice_chat.reasoning_effort`. The shipped default is `none` (the lowest supported effort where disabling reasoning is unavailable), with an empty string inheriting the session's effort. Local inspection found no explicit override in the default profile's config. This is a distinct quality and latency tradeoff from transcript retention.

### Source evidence

- Talk's [live voice client](../../web/apps/client/src/live-voice.ts) (`append`, `finishUtterance`, `receiveProvider`), [shared messages](../../web/packages/shared/src/index.ts) (`live-delegate`) and [live server](../../web/apps/server/src/live.ts) (`delegate`, `resume`).
- Hermes checkout `364f6582025`, `apps/desktop/src/lib/voice-live.ts` (`CONTEXT_WINDOW_MS`, `CONTEXT_MAX_CHARS`, `transcriptWindow`, `onDelegation`) and `apps/desktop/src/app/chat/composer/hooks/live-voice-prompt.ts` (`delegationPrompt`, `delegationTurn`).
- Hermes `gateway/session_surface.py` (`_VOICE_CONTEXT_LIMIT`, `admit_surface`, `arm_surface_turn`), `speech/voice/live_policy.py` (`LIVE_PERSONA`, `voice_live_turn_note`) and `agent/turn_context.py` (per-turn notes and `api_content`).
- Hermes `agent/voice_turn_route.py` (`begin_voice_turn_route`) and `hermes_cli/config_defaults.py` (`auxiliary.voice_chat`).

## Questions to explore later

- Measure effective retention in both Talk and native Hermes with synthetic long transcripts, including short provider fragments. Determine where clipping occurs and how much earlier discussion the agent can actually recall.
- Explore keeping a longer verbatim transcript for an explicitly requested handoff, with a supported Hermes interface or upstream change if the existing context field is insufficient. Consider cost, context limits, latency and owner-controlled lifetime.
- Explore incremental capture into the same Hermes chat, a reviewable running summary with access to original excerpts, or explicit checkpoints for ideas and decisions. Any summarization would need to preserve constraints, corrections and unresolved questions. Decide how the owner can inspect and correct captured material before Hermes acts.
- Explore a way to communicate when a handoff excludes earlier discussion or when Hermes needs more context. The user should be able to distinguish words that were heard, context admitted by Hermes, and material that was saved. Account for work already running, the planned [per-conversation queue](2026-12-20-conversation-continuity-and-background-work.md) and continued calls.
- Compare reasoning effort choices independently from transcript retention, including the option to inherit the chat's effort or use a higher-effort mode for complex delegated work. Measure response latency and quality across representative requests.

## Future qualification

Use synthetic conversations with facts and constraints introduced early, corrected later and referred to in a final request. Include a short final instruction that depends on discussion longer than the current caps, fragmented transcription, interruptions, continuing a previous chat and speaking while work runs. Verify that important facts survive the designed handoff or that omissions are made explicit before action, and that preserved context stays in the intended owner-authenticated Hermes chat. Compare what the model receives with what the owner sees and can review.

Any future retention or transcript-storage proposal needs to preserve explicit microphone consent and the existing private Talk boundary. Keep conversation content out of presence, logs and caches. Discuss storage lifetime, access and deletion with the owner before changing how call text is retained. *Decided 2026-12-21 and built 2026-12-22:* the latest call only, in this browser's IndexedDB, replaced by the next call, removable with Clear call and expiring after 30 days; never on the server, in logs or in presence ([plan](2026-12-21-context-meter-and-last-call-retention.md)). Use synthetic fixtures first and qualify live behavior separately.

The [task checklist](../TASKS.md) tracks this as deferred. A later planning session should select the design and define acceptance criteria before implementation.
