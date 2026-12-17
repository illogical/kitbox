# Kit · single project checklist

[Resume](plans/handoffs/CURRENT.md) · [Acceptance criteria](SPECIFICATION.md). Check off only with evidence; move speculative ideas here only when selected.

- [x] Sound Lab: handle missing WebAssembly with a packaged JavaScript renderer. Verify first-frame RGB565 equality and touch with `make test-lab`.

## Next planned · safety and portability
- [ ] Follow the [microphone shutdown plan](plans/2026-12-15-microphone-shutdown.md): establish teardown evidence, regression-test failure paths, then separately approve supervised hardware checks. A stationary counter alone does not prove DMA shutdown.
- [ ] Follow the [Wi-Fi portability plan](plans/2026-12-15-wifi-portability.md): offline state machine, credential guard and USB pairing, TLS-PSK bridge, then durable KitBox-owned NVS storage so the panel rejoins Wi-Fi after unplugging. Packages 1–5 are implemented and compile-verified offline (not flashed); package 6 hardware acceptance and a forget gesture remain. Decided 2026-12-16: unencrypted storage on a separate IoT SSID; encrypted storage and SoftAP onboarding deferred. No device, radio, NVS or eFuse change without separate approval.

## Next proposed · speaker feedback
- [ ] Prove a short, original, subtle button sound on the speaker without changing microphone privacy or the existing spectrum. First review the shared I2S ownership and amplifier/codec power path; the vendor speaker helper also starts RX. Test errors, rapid taps and responsiveness without touching hardware; separately approve any firmware deployment and listening test. Start quiet and provide a way to silence feedback.
- [ ] Speaker test 0.3S produced AUDIO FAULT and no audible sound. Corrected 0.3T installed and independently read back; paired bridge restored and USB linked. Matt heard the demo cue on Back and confirmed SOUND ON/OFF works. Demo cue is gated to mic OFF; the temporary toggle resets to ON on reboot. Physical mic-off gating and mic stop remain unverified. See [deployment evidence](DEPLOYMENT.md).
- [ ] Use the approved [button click](../sounds/button-click.wav) as the long-term feedback candidate and the louder, distinct [speaker demo](../sounds/speaker-demo.wav) for the initial supervised speaker test. Both are original synthetic previews; actual device loudness remains untested. Start at low volume.
- [ ] When convenient, verify MIC OFF and compare private near/normal-seat recordings at the same gain and phrase. Explicit local start/stop and consent; no unattended capture, automatic upload or repository storage.

## Later · 0.4 [Outcome Briefs](plans/2026-12-14-outcome-briefs.md)
- [ ] First review: prove one explicitly authored, expiring two-line result and one receipt on a PTY. No live bridge change.
- [ ] Later: test private turn correlation and opt-in local producer, then separately confirm physical Seen with Matt. No firmware change expected.

## Later · [Audio and settings](plans/2026-12-14-audio-settings.md)
- [ ] Explore an accessible, normally hidden volume slider for speaker feedback and alerts, including a way to silence them.
- [ ] As more settings emerge, consider a gear near the upper-right version number and a dedicated settings screen. Keep the version visible for now; revisit moving it later.

## 0 — Preserve and explore
- [x] Identify ESP32-S3, read full flash twice and verify byte equality and hashes. No restore attempted.
- [x] Build and test the host preview with real reachability and labeled demo controls.
- [x] Pin ESP-IDF image and Waveshare input blobs. Test rootless preflight and source staging.
- [x] Establish project docs, build helper and repeatable handoff.
- [ ] With fresh protected-file approval, create root `AGENTS.md` and link it from README. Previous prompt timed out.
- [x] Preserve the original factory demo partition separately. Verified checksum and full-image reconstruction in RAM only; physical restore untested.
- [x] Matt accepted temporary verified local recovery on Omarchy for this demo. No off-host copy required.
- [x] Matt confirmed display, animated wave and Seen → Tapped. Captured [deployment procedure](DEPLOYMENT.md).
- [x] Git history established, including 0.3 checkpoint `05c9af5`.
- [ ] Agree separately on private GitHub and Forgejo mirroring.

## Panel 0.2 — hardware path (2026-12-14)

[Morning walkthrough](PANEL-LAB-0.2.md) · [Build and recovery evidence](RECOVERY-REVIEW.md)

- [x] Recheck matching private captures. Both saved OTA selection entries are erased. Only one physical disk verified. No writes.
- [x] Compare stock table to the new candidate and rehearse an app-only change in memory; keep hardware gated.
- [x] Run shared panel.c on the LAN via WebAssembly, with real LVGL hit testing, a concise handoff and no remote control of the board.
- [x] Rebuild ESP32-S3 offline and rerun host, browser and safety checks. Record results for morning.

- [x] Test two-line KB2 brief over PTY and in LVGL WebAssembly. Check duplicate taps, wide glyph rejection, heartbeat loss and mobile sizing.
- [x] Confirm two independent offline builds match byte-for-byte, including generated application, loader, OTA initialization and table. No upload.
- [x] Matt approved replacing the demo factory app with KitBox. Preserve loader, partition table, OTA metadata, Xiaozhi and user data. Never use the full generated deployment.
- [x] Physical preflight: esptool 5.7.0 confirmed ESP32-S3 v0.2, 8 MB PSRAM, 16 MB flash, secure boot and encryption disabled. Fresh 16,777,216-byte read matched the original exactly. Hard-reset after read, no writes.
- [x] 0.2 app-only deployment at 0x100000: 723,472 bytes verified by esptool and independent full app readback. Physical KB1 READY received; LAN bridge linked via USB.
- [ ] Verify Panel check / Back, USB Seen receipt on LAN and working → reply transition separately.

## 1 — Compile and recovery review
- [x] Compile shared LVGL screen on host and verify live-state → virtual serial → touch → browser receipt. See [Panel](PANEL.md).
- [x] Compile the KitBox app via `make build-panel` and inspect hardware-specific build outputs.
- [x] Confirm the image download and disk cost with Matt. Run `make pull`; verify version and architecture.
- [x] Run `make build-demo`; record target, component versions, lockfile, hashes, log and memory budget. Compare generated offsets with original layout. No serial.
- [x] Confirm repeatability with a fresh build directory; record whether offline resolution works. [Evidence](ESP32-BUILD-2026-12-14.md)
- [x] Design Kit’s own partition and recovery strategy. Never assume the vendor demo preserves the two applications.

## 2 — First native screen and real host events (independent)
- [x] Implement native v0.2 in `firmware/`: touch navigation, Kit status, version and diagnostics; no mic or Wi-Fi initialization. Compile and review before separate flash approval.
- [ ] Test touch corners, readability, reboot and power stability on hardware after approval.
- [x] Single-session LAN Live pilot: verified active turn, browser disconnect/recovery and replayed completion.
- [x] Matt confirmed real turn start and completion. Preview 03 recent activity and loss/recovery checked in browser.
- [ ] Verify session changes and interruptions with live turns.
- [x] Implement the offline [profile-wide observer](plans/2026-12-15-hermes-profile-observer.md): retain observations in plugin memory, recover the bridge by snapshot, and show verified concurrent work even under Limited coverage.
- [x] Verify isolated Live overlap and bridge restart, Replay Dismiss in WASM and JS, and native KB4 over a private PTY. Rehearse setup/update/removal in temporary profiles.
- [x] Re-run canonical `make test-lab` with the clean pinned LVGL checkout, then verify private PTY and Chromium Live/Replay against the rebuilt simulator.
- [x] Build the observer firmware twice from fresh offline inputs, compare the outputs, and rehearse the app-only update against saved captures. No device access.
- [x] Confirm real Hermes activity in the profile-wide LAN preview at the existing URL. Client route not recorded; full qualification remains open.
- [x] Verify the 0.3T fallback, save and verify rollback bytes, deploy 0.5 app-only, compare independent readback, and confirm KB4 boot, live panel activity, and Settings/Back. See [deployment record](DEPLOYMENT.md).
- [ ] Verify physical USB reconnect, cold power cycle, recovery during a live bridge restart, and speaker/mute separately.
- [x] Retire KitBox's SQLite provider and obsolete tests after the approved observer cutover; leave Hermes' database untouched.
- [ ] Qualify Webapp, Discord, Desktop and agent cron separately. SQLite retirement is not evidence that these routes are covered.
- [ ] Follow the [KitBox feedback plan](plans/2026-12-15-kitbox-feedback.md): preserve the left mic toggle; show **Dismiss** on the right only for an active card. Add a generic attention card only for a verified open prompt. Keep decisions in Hermes; Approve/Deny is a low-priority stretch investigation.

## 3 — Wireless (later)
- [ ] USB-paired 2.4 GHz Wi-Fi with durable storage; authenticated TLS-PSK bridge, snapshots, heartbeat, expiry, duplicate rejection. Test moving rooms and USB power-bank idle cutoff.
- [ ] Later: SoftAP or another way to onboard additional Wi-Fi networks without the Hermes PC.
- [ ] Optional, low priority: revisit Bluetooth pairing only if a concrete use warrants it; the ESP32-S3 supports BLE, not Bluetooth Classic audio or LE Audio. A headset paired directly to the host for Hermes live voice may be simpler.
- [ ] If the onboard microphone proves insufficient, evaluate a UAC 1.0 USB microphone or speakerphone on the native ESP32 USB port. First verify host-mode wiring, safe 5 V power, device compatibility, firmware support and coexistence with the UART bridge; do not assume plug-and-play.

## 4 — Audio v0.3 and beyond
- [x] [Sound Lab 0.3](plans/2026-12-14-local-mic-waveform.md): shared RMS + 16-band FFT, simulated input, touch and offline tests. Matt confirmed real microphone response and approved the mirrored dotted spectrum style.
- [x] Observe same-turn lease renewal for long quiet turns; reject stale and expired activity. Deployed host bridge only.
- [x] Simplify to automatic spectrum preview, test interrupted reads, partial starts and failed stops with fake RX, compare two builds and verify 0.3 app-only [deployment](DEPLOYMENT.md) by readback and linked USB.
- [ ] Still verify MIC OFF, stopped block count for 10 seconds and frequency-specific response. Check gain, channel, mute latency, real DMA teardown, repeated taps, cold boot, host loss, fault handling and USB stability.
- [ ] Offline local mute and FFT; prove capture and transmission stop.
- [ ] Prove isolated browser audio routes, no physical fallback, subscription call, real Hermes delegation and confirmed hangup. Measure latency before adding hardware.
- [ ] Tap to start/end, interrupt, echo control, then full duplex. Evaluate local wake last. See [future ideas](BRAINSTORM.md).
- [ ] For spoken replies, consider driving the visualizer from outgoing playback samples, not sound picked up by the microphone; show input and output states honestly.
