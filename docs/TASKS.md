# Kit · single project checklist

[Resume](plans/handoffs/CURRENT.md) · [Acceptance criteria](SPECIFICATION.md). Check off only with evidence; move speculative ideas here only when selected.

## 0 — Preserve and explore
- [x] Identify ESP32-S3, read full flash twice and verify byte equality and hashes. No restore attempted.
- [x] Build and test the host preview with real reachability and labeled demo controls.
- [x] Pin ESP-IDF image and Waveshare input blobs. Test rootless preflight and source staging.
- [x] Establish project docs, build helper and repeatable handoff.
- [ ] With fresh protected-file approval, create root `AGENTS.md` and link it from README. Previous prompt timed out.
- [x] Preserve the original factory demo partition separately. Verified checksum and full-image reconstruction in RAM only; physical restore untested.
- [x] Matt accepted temporary verified local recovery on Omarchy for this demo. No off-host copy required.
- [ ] After Matt confirms the actual display and touch work on-device, document the proven repeat deployment procedure with artifact identity, safety checks, readback, startup, rollback limits and physical acceptance.
- [ ] Review files for an initial Git commit. Agree separately on private GitHub and Forgejo mirroring.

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
- [ ] **Next with Matt:** confirm LCD, waveform, Panel check / Back, Seen receipt on LAN, working to reply transition. Then finalize runbook.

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
- [ ] Prototype a bounded Hermes observer plugin without core edits. Prove actual start, progress, interruption and completion separately on Desktop and Webapp. Simulate overlap, duplicate events and disconnection.
- [ ] Add intentional cards, expiry, quiet hours and acknowledgment. Keep real permissions on a trusted surface.

## 3 — Wireless (later)
- [ ] Local 2.4 GHz provisioning and separate device pairing. Authenticated WSS bridge, snapshots, heartbeat, expiry, duplicate rejection. Test moving rooms and USB power-bank idle cutoff.

## 4 — Audio v0.3 and beyond
- [ ] Offline local mute and FFT; prove capture and transmission stop. Test speaker separately. With consent deliver private near/seat WAVs.
- [ ] Prove isolated browser audio routes, no physical fallback, subscription call, real Hermes delegation and confirmed hangup. Measure latency before adding hardware.
- [ ] Tap to start/end, interrupt, echo control, then full duplex. Evaluate local wake last. See [future ideas](BRAINSTORM.md).
