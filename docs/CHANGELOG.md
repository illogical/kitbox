# KitBox · changelog

## 2026-12-14 — first physical KitBox boot (visual acceptance pending)

- Matt accepted temporary local backups. ESP32-S3 esptool 5.7.0 at 460800 wrote only 0x100000–0x1b0fff (sector range), preserving all other partitions. Hash verified, reset, five KB1 READY lines. Read back 723,472 bytes at 921600; exact match to [0.2](RECOVERY-REVIEW.md) SHA-256. No full erase. Serial bridge requires explicit socat ispeed and ospeed at 115200; b115200 yielded `50 0` on this host, reproduced on a PTY. LCD/touch confirmation pending.

## Physical preflight after demo replacement approval

- Rechecked ESP32-S3, storage and security settings over USB. Fresh 16 MiB read identical to saved originals. Reset after read; no firmware written. Independent storage and physical board checks outstanding.

## 2026-12-14 — Panel Lab 0.2

- [Shared LVGL display](PANEL-LAB-0.2.md) for WebAssembly, Linux and ESP32-S3. Local two-line draft, actual font-width validation, touch diagnostics, one-time receipts, Replay, Live and simulated cable loss. No automatic chat text or microphone.
- [Offline layout review](RECOVERY-REVIEW.md): replaced old compile-only geometry with copied stock layout, verified both occupied apps against saved hashes and tested a reversible in-memory range change. Two clean offline ESP32 app builds matched. Original hardware untouched.

## 2026-12-14 — Native panel candidate (0.1, historical)

- [ESP-IDF 5.5.5 builds](ESP32-BUILD-2026-12-14.md) passed for Waveshare and KitBox, including a fresh offline KitBox rebuild using staged components. Both generated layouts conflict with installed data. No deployment.

- Compiled and rendered the 480×480 C/LVGL face on Linux, tested synthetic touch and stale-link handling. Verified virtual serial roundtrip to an isolated web preview. No board access beyond USB enumeration; SDK absent. Added opt-in transport and isolated panel staging.

## 2026-12-13 — Unreleased, host only

- Preview 03: tap the waveform for the latest six sanitized results. Verified LAN data against the timeline, 480×480 bounds, Back/Escape, reconnect and demos. Matt confirmed Preview 02 start and completion on the remote PC.
- Preview 02: verified live Kit identity, outstanding browser → terminal tool labels, previous result and 65-character two-line Done demo. Reply ready includes duration and tool result count when available.
- Added opt-in single-chat Live Presence to the LAN preview. Verified a real Webapp turn at 480×480, demo return and blocked/recovered polling. Replayed prior completion metadata; real end-to-end close pending. No Hermes or firmware edits.
- Renamed Kit Room Panel to KitBox and moved the existing checkout to `~/dev/projects/kitbox`. Established project-local documentation (protected AGENTS.md still pending), specification, brainstorming, checklist and [handoff](plans/handoffs/CURRENT.md).
- Verified two identical private 16 MiB reads from the board and a separate vendor image. Factory UI remains installed. Restore not tested.
- Built a local browser preview with Webapp login redirect and USB adapter checks. Exercised demo controls in Chromium. No actual activity feed, audio or panel UI yet.
- Added pinned Podman configuration and a compile-only helper. Verified rootless preflight and six vendor input files against the pinned commit. SDK not pulled; no compilation or hardware deployment.
