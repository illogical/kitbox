# KitBox · live voice conversation implementation plan

**Deferred hardware proposal · 2026-12-18.** The [browser voice plan](2026-12-18-web-voice.md) supersedes this architecture for current development. Keep the original 2026-12-16 research below for a possible panel audio experiment. Its prerequisites, engine choices and open decisions apply only to that experiment. The local model identifier differs from the upstream guide. Verify it at runtime.

## Goal

Press the panel, talk to Hermes, hear Kit answer through the panel speaker, and interrupt it, with Hermes (its memory, tools and approvals) as the brain and no Whisper-then-API detour unless a stage fails its gate. The panel is a microphone, a speaker and a status face. It never holds a vendor key, a prompt or a transcript.

Out of scope for this plan: local wake word, Bluetooth audio, multi-room, recording or storing speech, approvals decided by voice from the panel, and any change to the observer protocol.

## Historical Hermes research · 2026-12-16

Checked in the [voice-mode docs](https://hermesagent.com/docs/user-guide/features/voice-mode) and the source under `~/.hermes/hermes-agent` (version on this machine; treat as a snapshot).

- **Two modes.** *Chained*: record, speech-to-text, Hermes turn, text-to-speech, with silence detection and barge-in. *Live engines*: one full-duplex speech model is the "mouth" and Hermes is the "brain". This machine's `config.yaml` selects `voice_chat_mode: gpt-live`, `gpt_live.auth: subscription` (ChatGPT sign-in, see the [updated model comparison](2026-12-18-web-voice.md#research-baseline)).
- **Who owns the audio.** For GPT-Live the Desktop/Webapp renderer owns a browser `RTCPeerConnection` (`apps/desktop/src/lib/voice-live.ts`, data channel `oai-events`). The Hermes backend only exchanges the SDP offer for the answer (`POST /api/audio/voice-live/session`, `speech/voice/live.py`), so the credential never leaves the host. Grok Voice, Gemini Live and ElevenLabs Realtime are WebSockets with a short-lived token.
- **Delegation.** The live model keeps small talk and acknowledgements. Every real question goes to Hermes through `ask_hermes`, `steer_hermes` and `cancel_hermes`, which become normal turns in the open chat session. Hermes' answer is spoken back, trimmed (about 60 words, then "the full answer is in the chat"). Clarify and approval prompts are asked out loud.
- **Python precedent.** Surfaces that own their audio in Python (the CLI and Discord) use `speech/voice/grok_live_client.py` with injectable `mic_factory` and `playout_sink_factory`, 16 kHz PCM16 in and 24 kHz PCM16 out, plus `speech/voice/live_delegation.py` for the hand-off loop. That is the shape a panel adapter would take. It exists only for Grok. **GPT-Live has no Python or CLI client.** The docs state the CLI and TUI keep push-to-talk.
- **Echo.** Hermes' own barge-in and the live models assume a headset or good echo handling. Full duplex on one speaker and microphone in a single enclosure is the hard part for KitBox.

## Feasibility

**Yes, a real back-and-forth conversation is feasible without dropping to Whisper.** The panel does not need to speak to OpenAI. It needs to be an audio endpoint for a host process that speaks to the engine. The constraints below are real but none is a blocker; they decide the order of work, and one decides how much "full duplex" to promise.

| # | Constraint | Consequence |
|---|---|---|
| 1 | GPT-Live is WebRTC with host-held credentials. The ESP32 cannot use the ChatGPT subscription, and putting an API key on it bypasses Hermes' memory, tools and delegation. (Espressif's `esp-webrtc-solution` OpenAI demo proves direct ESP32-to-OpenAI is possible, with an API key; it is the wrong shape here.) | A host-side **voice gateway** sits between the panel and the engine. One extra LAN hop; no vendor secret on the device. |
| 2 | The current panel link is line-based text at 115200 baud over USB, or TLS-PSK `KB` lines over Wi-Fi. 16 kHz PCM16 mono is 256 kbit/s up and about the same down. | A new **binary audio channel** is needed on Wi-Fi (separate port, same TLS-PSK identity). USB serial would need a much higher baud rate and is a fallback, not the design. |
| 3 | Microphone and speaker share one I2S port and clocks (`mic_esp.c` runs 16 kHz, `speaker_esp.c` 44.1 kHz today, one at a time). | Duplex needs a **single duplex I2S owner** at one rate. Start at 16 kHz mono both ways. The host resamples. Never two unsynchronized owners (see the device skill). |
| 4 | Speaker and microphone are centimetres apart with no proven echo cancellation. | Promise **half-duplex first** (mic gated while Kit speaks, tap to interrupt). Barge-in by voice only after echo measurements pass. See [Duplex gate](#duplex-gate). |
| 5 | Wi-Fi in the target spot is unreliable (observed periodic disconnects). | Sequenced, timestamped frames, a 150 to 250 ms jitter buffer, drop-late, and a rule: **no link means mic closed and the call ends**, with an honest on-screen state. Radio quality is a gate, not an assumption. |
| 6 | Privacy rules in the [specification](../SPECIFICATION.md): off by default, local mute closes transmit first, no idle provider session, no remote activation, no transcripts on the panel. | Start by a local tap only. Visible Listening, Thinking, Speaking and Muted states. Maximum call length and idle hang-up. |
| 7 | GPT-Live on a ChatGPT sign-in has a weekly voice allowance; on an API key it is about $0.05 per minute; calls end at 2 hours. | Per-call cap and a visible reason when the allowance is gone. |
| 8 | Delegation and session binding live in the Hermes app (Desktop renderer). A panel call needs a defined Hermes session to attach to. | Decide and document which chat the panel talks to. Open question below. |

## Approach

```
panel mic/speaker  <== TLS-PSK binary audio (PCM16, 16 kHz) ==>  kitbox voice gateway (Omarchy)
                                                                        |
                                    engine adapter (chosen by the Phase 2 spike)
                                                                        |
                              GPT-Live | Grok Voice | chained STT/TTS  -->  Hermes session
```

The gateway is a small, separate host process (not folded into the presence bridge) so that presence keeps working if voice fails. It opens a provider session only while a call is active.

### Engine adapter options

| Option | How | For | Against |
|---|---|---|---|
| **H1 Browser bridge** | Run the unmodified Hermes web app voice call in a browser on Omarchy. Route a dedicated PipeWire virtual sink and source to the gateway, so the call "uses" the panel as its mic and speaker. | Reuses GPT-Live, delegation, approvals and speech trimming exactly as configured, with no Hermes code changes. Chromium's WebRTC echo canceller sees the playback stream. Matches the earlier spec idea. | Browser automation is fragile; a tab must stay alive; must prove the browser can never silently fall back to a physical microphone when the panel disconnects. |
| **H2 Native client** | Port the `voice-live.ts` delegation loop and a WebRTC client (Opus, data channel) into the gateway. | Headless and exact control. | Largest effort; tracks Hermes internals; `aiortc` is not installed (only `av`, `websockets` and `numpy` were found). |
| **H3 Grok adapter** | Implement the `mic_factory` and `playout_sink_factory` seams of `GrokVoiceSession` with the panel stream. | Smallest code; an existing delegation controller. | Needs an xAI credential, and this profile is configured for GPT-Live. |
| **H4 Chained** | Panel audio, then Hermes STT (faster-whisper or a cloud provider), a Hermes turn, then TTS audio back. | Works with what Hermes already ships; cheapest; fully local STT possible. | Higher latency; no model-level turn taking or barge-in. This is the **fallback**, not the goal. |

**Recommendation:** build the engine-neutral pieces first (audio channel, firmware duplex path, gateway skeleton, echo measurements), then run a time-boxed H1 spike. If H1 passes its gate, ship it. If not, take H2 or H3 depending on which credential and effort the owner prefers, and keep H4 as the always-available fallback so the panel is useful even if live engines fail.

## Decisions needed from the owner

1. **Which Hermes session does a panel call attach to?** A dedicated "KitBox" chat, the most recent chat, or a chosen profile. Affects memory, approvals and what "the full answer is in the chat" means.
2. **First milestone wording:** accept "tap to talk, Kit answers, tap to interrupt" (half-duplex) as v1, with voice barge-in only after echo measurements pass?
3. **Spend:** confirm GPT-Live on the ChatGPT subscription for spikes, with the API key or Nous credits as fallback only if you approve it per call.
4. **H1 first?** Is a browser tab on Omarchy acceptable as the interim engine host?
5. **Wi-Fi first?** Whether a router reservation or a closer access point is fixed before the audio stage (Package 3 below needs a stable link).

## Duplex gate

True simultaneous speech is promised only if all of these pass with the speaker at the intended volume and the owner's real seat distance:

- Measured echo return loss: play a reference phrase, record the microphone, and compute residual after cancellation. Cancel by one of: the ES7210 loopback reference channel with ESP-SR echo cancellation on the panel (hardware wiring, licence, CPU, PSRAM and the 5 MB app slot must be verified first; none is verified now), host-side cancellation with the exact playback reference (the host knows what it sent; needs timestamps), or the browser engine in H1.
- The model does not interrupt itself on its own voice over ten test replies.
- First words after a reply are not clipped.

If the gate fails, ship half-duplex permanently with a tap or a spoken "stop" heard only while the speaker is silent. That is still a conversation.

## Packages

Each package ends with `make test` and an honest status. Hardware and audio steps are gated as in the [device skill](../../.github/skills/kitbox-device/SKILL.md): no serial, flash, capture or provider call without current approval, and private audio stays out of Git and logs.

| # | Package | Gate |
|---|---|---|
| 0 | **Prerequisites.** Complete the microphone shutdown evidence. Prove the speaker on hardware. Record Wi-Fi stability at the target location (reconnect count over an hour) and fix or accept it. Review the shared I2S, codec and amplifier ownership. | Evidence in docs. The owner approves the audio hardware work. |
| 1 | **Audio wire protocol, offline.** Binary frames: version, type, sequence, device timestamp, 20 ms PCM16 payload; control frames for start, stop, mute, state. Pure C and Node codecs with fuzz and loss tests, a jitter buffer model, and the rule that no heartbeat means mic closed. Secrets guard unchanged. | Tests pass. No device. |
| 2 | **Gateway skeleton, offline.** `kitbox-voice` process with a TLS-PSK audio listener on a new port, a fake panel, a fake engine (loopback and tone), and a call state machine: idle, listening, thinking, speaking, muted, fault. Per-call cap and no idle provider session. | Tests and a simulated call pass. No provider. |
| 3 | **Firmware duplex audio, compile only.** One I2S owner at 16 kHz, a dedicated audio task (not the main loop), ring buffers in PSRAM, TLS audio client on its own socket, local mute that closes transmit first and invalidates buffers, and the Settings/mic UI states. Build twice and compare. | Matching builds, host tests, layout rehearsal. No flash. |
| 4 | **Hardware audio loopback (supervised).** With approval: app-only flash, then measure latency, jitter and drops over Wi-Fi with a tone and a pre-agreed phrase echoed back by the gateway. Verify mute latency, teardown (block counters stop), link loss and cold boot Off. | the owner hears it and approves each capture. |
| 5 | **Duplex measurement.** Run the [Duplex gate](#duplex-gate) tests and choose the echo strategy. | Written result and a decision. |
| 6 | **Engine spike (H1).** Time-boxed proof: one real GPT-Live call through virtual audio devices with real Hermes delegation and confirmed hang-up, with proof that a panel disconnect cannot fall back to a physical microphone. Measure end-to-end delay against a direct browser call. | Pass: continue with H1. Fail: choose H2, H3 or H4. |
| 7 | **Integration.** Panel states, tap start/end, interrupt, per-call cap, spoken-error handling ("Can't reach Kit"), docs, rollback notes and a deployment record. Keep observer presence and the Seen receipt working. | Qualification with the owner, observed and unverified results recorded separately. |

## Risks

- A browser engine host may be brittle; the gateway must be able to switch engines without panel changes.
- Echo may force half-duplex permanently. The owner should treat that as a valid product, not a failure.
- Wi-Fi quality may cap audio at tolerable-but-choppy. Radio fixes (access point placement, channel) beat codec work.
- Hermes internals (WebRTC events, tool names) change between releases; pin the version tested and keep adapters thin.
- Anything on the microphone path is a privacy surface. The mic indicator, mute and shutdown evidence must precede any capture feature.

## Status

| Package | Status |
|---|---|
| 0 to 7 | Not started. Awaiting the decisions above. |
