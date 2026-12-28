# KitBox · behavioral specification

## Boundary

Coverage metadata is internal. Interfaces, including diagnostics, must not show coverage warnings, badges or replacement limitation copy. Prioritize activity and observation time while preserving genuine connection failures and unknown/stale states.
Hermes runs on the Omarchy host. The Waveshare ESP32-S3-Touch-LCD-4B is a 480 × 480 USB presence display with optional Wi-Fi. Keep models, credentials for administrative access, chat history and shell access off the panel. Use one LVGL owner and bounded queues. Slow networking must never block touch or local audio controls.

Panel Lab simulates the panel. KitBox Web is a separate planned application for private conversation and presence. The existing LAN preview remains microphone-disabled.

## KitBox Web acceptance · planned

- **Hosting.** Follow the [web architecture](plans/2026-12-18-web-stack.md). Run the production build on the host independently of Panel Lab. Confirm service recovery after reboot and continued USB presence.
- **Installation.** Support normal tabs and standalone PWA launch on compatible devices. Opening or resuming the app never starts a call. Keep private responses out of persistent caches. Apply updates between calls.
- **Access.** Serve privately over Tailscale HTTPS. Allow only the authorized Tailscale owner and Kit profile. Authenticate the Talk service to Hermes with its supported deployment session token in a separate owner-only file outside Git. Keep that credential and provider credentials on the host. Preserve the Hermes Web password login and normal single-owner session authority. Use the ChatGPT subscription through Hermes and report refusal or exhausted quota without a paid fallback.
- **Conversation.** **New conversation** creates a fresh Kit chat. **Continue** requires an explicit selection of a local Hermes chat from the owner-authenticated list, refuses busy, deleted or unauthorized chats without falling back to a new one, and seeds the voice model with bounded text history only. Voice-only talk that was never delegated is not saved, and the interface says so. Route recent context, requests, corrections and results only to the active chat. Hermes decides and enforces approvals. A voice call never answers one; the owner may answer from [KitBox Chat](plans/2026-12-27-chat-prompts-and-inbox.md). Do not let a second device silently take over. See [conversation continuity](plans/2026-12-20-conversation-continuity-and-background-work.md).
- **Work notes.** Show short notes of tool and helper-agent work in the call text, from Hermes labels and timing only. Never show arguments, results or reasoning, and never send them through presence, logs or storage.
- **Responsive targets.** Every interface change must fit the [device matrix and layout budget](plans/2026-12-18-web-interface.md#device-matrix), with End, the microphone state and notices never covered.
- **Media.** One explicit Start / End toggle controls the call. No idle capture or provider session. Use browser WebRTC with simultaneous input and playback, including interruption during speech. End during setup, hangup or loss of the call must release input and playback. Never silently reconnect. Ending audio is independent of cancelling submitted work.
- **Presence.** Show sanitized profile activity separately from the new chat and call. A disconnected display or observer must not prevent a conversation. Presence alone never opens the mic.
- **Qualification.** Use the [voice proof](plans/2026-12-18-web-voice.md) and [responsive device matrix](plans/2026-12-18-web-interface.md). Verify a delegated task in the new chat, matching USB activity where covered and clean hangup from a phone over Tailscale.

Successful completion cues expire at 20 seconds from the observed completion event, accounting for delivery age in the profile protocol, without requiring dismissal. A fresh observed turn or attention prompt immediately supersedes previous success cues. Never queue success behind other observed work, open prompts or retained failure/interruption notices. Older completions must not return after newer activity, reconnect or refresh. Terminal deduplication and failure/interruption retention keep their separate 15-minute lifetime. Current activity and genuine connection failures take precedence. Input typing alone is not observable.

## Physical display and Panel Lab

| Milestone | Observable contract | Acceptance |
|---|---|---|
| Host preview (current) | Loopback GET `/status` returns booleans `login` (302 to local login path) and `usb` (matching serial adapter filename). No serial open. | No host info implies unknown, not idle. Demo controls never issue approvals or capture audio. |
| Live pilot | Optional read-only paired Hermes session metadata; `/presence` returns sanitized timing and labels only. | Live is distinct from demos and login checks. Waveform opens the six newest result labels and turn offsets only. Unknown clears history. Stale or unavailable → unknown, never assumed idle. Normal stop is not task success. |
| Spectrum 0.3 | Physical local mic FFT or muted dotted wave. The shared browser panel at `/` and `/panel` shows generated samples when its mic toggle is on. | Real response confirmed by the owner. Stop, disconnect and fault handling need separate evidence. No audio sent to host. |
| [Panel Lab 0.2](PANEL-LAB-0.2.md) | Actual LVGL C rendered via WebAssembly. Historical walkthrough only: Brief, Replay, Live, Unplug. | Local drafts use 2 printable ASCII lines, each 1–36 characters and ≤420px. No raw chat data. Seen never authorizes anything. |
| Native panel | Local demo states, touch controls and version information. | Boots without a network. A paired panel may rejoin Wi-Fi. Legible text plus icon, not color alone. |
| Profile presence | [Profile observer](plans/2026-12-15-hermes-profile-observer.md) retains observed activity in plugin memory and restores the bridge by snapshot plus ordered changes. | Show verified work even when coverage is Limited. Separate bridge and observer reachability from activity. Withdraw stale sources only. Standing by never asserts idle. No old cues on reconnect. |
| Future notifications | [KitBox feedback](plans/2026-12-15-kitbox-feedback.md): short, expiring cards; left mic toggle; right Dismiss only for a dismissible card. | Dismiss hides locally, never answers a prompt or authorizes work. Dedupe updates and alerts. Sensitive details and decisions stay in Hermes. |
| Optional wireless | Panel initiates TLS 1.2 with a per-device pre-shared key (forward-secret suites only) on the home LAN to a stable host address. Use a per-device revocable identity, and Wi-Fi credentials delivered once over USB and stored durably on the device. | Reconnect after power loss or router restart, refresh snapshot, drop stale frames. No port forwarding or browser admin on panel. |
| Transport | Prefer USB for deployment. The first transport supplying frames owns the panel until four seconds of silence. | Confirm the active source independently. Wi-Fi association, TLS and fresh display data are separate checks. |

Panel step tail (planned, [plan](plans/2026-12-22-panel-step-tail.md)): the bridge may send the panel shortened, ASCII step labels (file names, masked commands), chat titles and sources as KB5 frames over the panel link only. They never appear in `/presence`, Panel Lab Live, the LAN page or logs. KB4 stays the authority for state: a step tail never claims Working on its own, an ended tail lasts at most 20 seconds from the real completion and fresh work replaces it at once, and missing KB5 never means idle.

Keep presence bounded to allowlisted metadata. Use replacement snapshots and ordered updates. Resync on gaps. Never forward raw tool arguments, transcripts or reasoning through presence. A tool error alone cannot establish a failed turn.

## Deferred panel audio

The physical mic may remain powered. Preserve existing local FFT, stop and fault handling. No unattended recording, remote activation or speech transmission from the panel. A frozen counter or animation cannot prove hardware shutdown. The [shutdown investigation](plans/2026-12-15-microphone-shutdown.md) and [panel voice experiment](plans/2026-12-16-live-voice.md) are independent of web acceptance.
