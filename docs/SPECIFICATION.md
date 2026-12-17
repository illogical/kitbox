# KitBox · behavioral specification

## Boundary
One portable Waveshare ESP32-S3-Touch-LCD-4B, 480×480 capacitive touch, USB power. Omarchy runs Hermes. The panel represents one paired scope, not all work on every server. No model, admin credentials, conversation history or direct shell on the device. Initial preview is plain Node/HTML; later prefer npm, TypeScript, Express and WebSockets on the host, a small Python Hermes plugin, ESP-IDF C/C++ and LVGL on the panel. Use one LVGL owner and bounded queues; slow networking must never block touch or mute.

## Behavior by milestone

| Milestone | Observable contract | Acceptance |
|---|---|---|
| Host preview (current) | Loopback GET `/status` returns booleans `login` (302 to local login path) and `usb` (matching serial adapter filename). No serial open. | No host info implies unknown, not idle. Demo controls never issue approvals or capture audio. |
| Live pilot | Optional read-only paired Hermes session metadata; `/presence` returns sanitized timing and labels only. | Live is distinct from demos and login checks. Waveform opens the six newest result labels and turn offsets only. Unknown clears history. Stale or unavailable → unknown, never assumed idle. Normal stop is not task success. |
| Spectrum 0.3 | Physical local mic FFT or muted dotted wave. The shared browser panel at `/` and `/panel` shows generated samples when its mic toggle is on. | Real response confirmed by Matt. Stop, disconnect and fault handling need separate evidence. No audio sent to host. |
| [Panel Lab 0.2](PANEL-LAB-0.2.md) | Actual LVGL C rendered via WebAssembly. Historical walkthrough only: Brief, Replay, Live, Unplug. | Local drafts use 2 printable ASCII lines, each 1–36 characters and ≤420px. No raw chat data. Seen never authorizes anything. |
| Native panel | Local demo states, touch controls and version information. | Boots without a network; mic and Wi-Fi remain uninitialized. Legible text plus icon, not color alone. |
| Future presence | [Profile observer](plans/2026-12-15-hermes-profile-observer.md) retains observed activity in plugin memory and restores the bridge by snapshot plus ordered changes. | Show verified work even when coverage is Limited. Separate bridge and observer reachability from activity. Withdraw stale sources only. Standing by never asserts idle. No old cues on reconnect. |
| Future notifications | [KitBox feedback](plans/2026-12-15-kitbox-feedback.md): short, expiring cards; left mic toggle; right Dismiss only for a dismissible card. | Dismiss hides locally, never answers a prompt or authorizes work. Dedupe updates and alerts. Sensitive details and decisions stay in Hermes. |
| Future wireless | Panel initiates TLS 1.2 with a per-device pre-shared key (forward-secret suites only) on the home LAN to a stable host address. Use a per-device revocable identity, and Wi-Fi credentials delivered once over USB and stored durably on the device. | Reconnect after power loss or router restart, refresh snapshot, drop stale frames. No port forwarding or browser admin on panel. |
| Future voice | ES7210 input and ES8311 output. Keep mic, call, speaker and agent state separate. Off is default on boot, fault and reconnect. | Local mute closes transmit first, invalidates buffered generations, halts capture and wake, clears FFT. Check counters, not graphics alone. No remote activation. Stop reply and End are distinct. |

Proposed events: version, source instance, opaque scope/turn ID, sequence, kind, allowlisted activity label, timestamp and expiry. Snapshot on connect; gap → resync. Never forward raw tool arguments, transcripts or reasoning. A tool error need not mean the turn failed. Observe confirmed requests before indicating a blocker.

## Voice acceptance, later

Keep GPT-Live subscription WebRTC, client context and delegation on Omarchy. Session negotiation is not a raw PCM endpoint. Prove a dedicated PipeWire source/sink cannot silently fall back to a physical mic on disconnect. With consent compare direct vs routed delay, interruptions and a real delegated test. No idle provider session. Do not add Whisper to the live path. Pause input during replies first; qualify actual simultaneous speech using playback reference, echo tests and missed first words before claiming duplex.

For calibration, use the same phrase and gain close to the device and at the usual seat. Show countdown, explicit start and immediate stop. Deliver private local clips to Matt; no unattended recording, cloud transcription or repository storage. Play a clean speaker reference separately. Wake-only later means local sampling with no room audio sent before activation; never label that Off. Bluetooth LE is not conventional speakerphone support.
