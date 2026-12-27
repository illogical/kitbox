# Kit · ideas parking lot

[Tasks](TASKS.md) are commitments; this page is not. When an experiment earns a place, define an acceptance test and move it there.

## Web ideas beyond the first call

The [web interface](plans/2026-12-18-web-interface.md) starts with one conversation toggle, Kit chat selection and profile presence. On larger screens explore recent outcomes, elapsed time and an audio route check. Keep details collapsible on phones. Earlier Hermes text on resume and work notes moved to [conversation continuity](plans/2026-12-20-conversation-continuity-and-background-work.md). Evaluate a separate mute button, push-to-talk, wake words and additional agents only after real use. Keep the retro experiments below focused on the Waveshare.

## Longer-term provider-neutral voice and opt-in camera · 2026-12-19

Matt would like to revisit Gemini Live / the new Gemini Live Duplex 1 as a possible alternative voice frontend, eventually with an explicitly shared phone camera or screen. This is parked research, not a commitment or a change to the working GPT-Live subscription-only path. Keep Kit's identity, Hermes memory/tools/approvals and the selected reasoning model distinct from the voice provider. Native Hermes Gemini Live, the new Google Duplex API and consumer-app camera support are different capabilities; a model-name swap is not a compatibility plan.

First establish value with a still image or short deliberate session. Before implementation, recheck upstream support, transport, delegation, provider entitlement/data terms and whether the desired reasoning-model separation is actually supported. Require independent camera permission, visible capture state, no recording by default, stop/teardown on end or link loss, explicit billing/fallback choices and a test of interruption/cancellation. Google's current Duplex guide describes 1 FPS vision and says not to use it for always-on applications. Preserve the current working call path and keep phone-over-cellular qualification separate. Sources: [Google announcement](https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-live-duplex-1/), [Duplex guide](https://aistudio.google.com/docs/live-api/duplex), [Hermes voice](https://hermesagent.com/docs/user-guide/features/voice-mode).

## Aura and Android XR ideas · 2026-12-27

Parked beside the [Aura and Think aloud direction](plans/2026-12-27-aura-and-think-aloud.md):

- Paste names, links or code during a voice call.
- Reminders and short briefings that Kit sends as cards.
- A one-tap way to start talking to Kit, if Android XR turns out to support widgets.
- A shared spatial workspace with the owner's separate idea for a native XR file browser.
- An explicitly shared camera view, under the same conditions as the camera idea above.

## Always listening · 2026-12-27

Start a recording by voice, and discard it with a spoken cancel phrase. Hermes already has a wake word that appears to work in its web app ([findings](plans/2026-12-27-long-dictation.md#what-hermes-web-already-does)), so KitBox could use the same calls. It would add a start phrase, a cancel phrase and a clear sign that it is listening. The microphone would stream to the host the whole time, and the page would have to stay open. Listening from a locked or pocketed device needs a native app or dedicated hardware. Consider it only after [long dictation](plans/2026-12-27-long-dictation.md) works well by tap.

## Small personal facts

The single Notion note for new facts ([direction](plans/2026-12-27-aura-and-think-aloud.md#step-5--capture-and-memory)) is being worked out in the owner's AgentVault thread. It stays there until MemoryAPI resumes, so no KitBox work is planned.

## Personality
Kit is the assistant nickname. KitBox is the device. The angled white enclosure and black bezel in the product photo suggest a miniature desktop stereo. Treat the pictured UI as advertising, not evidence of firmware features. Think of the friendly voice in a late-night drive, a 90s hi-fi display and the satisfaction of assembling a kit. A warm amber scan across a segmented display could mark a **confirmed** task start. Test it against a quiet clock face at room distance. Reserve actual spectrum bars for measured input, never pretend to listen. The nickname is not a configured wake word.

## Experiments
- **Bottom buttons:** The [feedback plan](plans/2026-12-15-kitbox-feedback.md) keeps the left mic toggle and proposes **Dismiss** on the right only when a card can be hidden locally. Other contextual actions (e.g. Open on desktop) are optional. Approve/Deny is a low-priority investigation, not a planned control.
- **Sound personality:** Try a quiet, original, short button cue with a user-accessible way to silence it. Confirm the physical speaker works first; no assumption that a synthetic preview matches its sound.
- **Attention cue:** Consider the original [attention sound](../sounds/attention.wav) for a verified blocker or request for intervention. Only use it with opt-in, quiet hours, deduplication and rate limits; do not infer a blocker merely from a finished turn. The sound is a candidate, not an implemented notification.
- **Sound vocabulary:** Consider distinct, understated cues for a confirmed completion or an actionable question. Keep them optional and distinguish them from errors and the intervention cue; do not invent events until their meanings and delivery are verified.
- **Short reply cards (opt-in, not live yet):** Agent instruction: “Write one standalone outcome or next action suitable for a room display, up to 72 characters. Omit names, paths, secrets and private details. Omit the card if sensitive or uncertain.” Use a dedicated structured field, not a transcript excerpt. Validate length and rendered two-line fit; tie to agent, session and turn, expire and clear on next turn. Require trusted delivery before exposing personal summaries; fall back to Reply ready. Done demo fits 65 characters in two lines at 480px.
- **Decision shelf:** one expiring question with Discuss, Later and Open on desktop. Could this reduce checking chat without creating new interruptions?
- **Keep this thought:** bookmark the unresolved question, preview a proposed note, confirm before saving. Explicit Finish for long brainstorming pauses.
- **Local model lab:** blind listening comparisons owned by LMEval; LMApi supplies availability. Don't rebuild either service.
- **Room modes:** bedside dim, portable power, privacy clock. Test power-bank cutoff before promising battery life.
- **Local wake:** evaluate ESP-SR supported models, TV false wakes and first-word clipping. No guarantee that “Kit” is a supported phrase.
- **References, not dependencies:** inspect Xiaozhi for board initialization, PiDog Web for interaction ideas. A local Whisper/TTS fallback and a Tiny-Tower gateway are separate experiments. No model-routing changes assumed.
