# KitBox · changelog

## 2026-12-18 — Web implementation handoff

Documented the [agreed stack](plans/2026-12-18-web-stack.md), installable PWA, simulated first milestone and independent systemd deployment on Blue-Omarchy. No application code or service changes.

## 2026-12-18 — USB presence and browser voice direction

Added [agent instructions](../AGENTS.md) and plans for [web voice](plans/2026-12-18-web-voice.md), [responsive design](plans/2026-12-18-web-interface.md) and [wireless diagnostics](plans/2026-12-18-wifi-diagnostics.md). Matt reported intermittent Wi-Fi drops in a nearby room. USB is preferred. Hardware voice and physical microphone shutdown testing are deferred. Documentation only.

## 2026-12-16 — Wi-Fi deployment follow-up

After the offline work below, both app-only writes were independently verified. The later header build supersedes the initial image. USB pairing, network join and TLS connectivity with USB active were observed. See [deployment evidence](DEPLOYMENT.md) for limits and recovery details.

## 2026-12-16 — Wi-Fi portability, offline phase

Implemented the offline parts of the [Wi-Fi portability plan](plans/2026-12-15-wifi-portability.md): pure Wi-Fi state machine, UART-only pairing parser, one-active-transport rule, durable KitBox-owned NVS storage, a TLS-PSK firmware client, a host pairing CLI with a private device registry, an opt-in TLS-PSK bridge (`KITBOX_TLS_PORT`), a credential guard test, and a Settings "Wi-Fi" button that opens a 120 s pairing window. The header now shows only "KIT" and a status dot when healthy (mint); problems spell out a short reason ("KIT / OFFLINE", "NO HERMES", "LIMITED") instead of the long "Hermes connected" text that overlapped the version. Physical deployment followed in the separate step above. Design change: TLS-PSK replaces certificate pinning (no certificates or clock). Two offline builds matched: 1,609,664 bytes, SHA-256 `2326a08d4933289b5276721f2117f3c5a2bbf1f6988bdffe69606e0193b18408`. `make test` passes. This offline phase excluded hardware access. Full hardware acceptance and a forget gesture remain open.

## 2026-12-14 — 0.3T speaker fix installed

Fixed a likely amplifier-pin initialization error exposed during the 0.3S test; a regression test models the expander's input default and output latch. Two matching offline builds passed, then app-only deployment and independent readback succeeded. The paired bridge is USB linked. Matt heard the demo cue from the Back button and confirmed the SOUND ON/OFF toggle works. See [deployment evidence](DEPLOYMENT.md).

## 2026-12-14 — 0.3S speaker test installed

Original [attention cue](../sounds/attention.wav) saved for possible later use. The 0.3S speaker test embeds [speaker demo](../sounds/speaker-demo.wav); it runs only with the mic OFF, with a temporary diagnostics SOUND ON/OFF toggle (not persistent). Playback failure stops the audio worker with AUDIO FAULT. Fake worker and speaker tests plus `make test` passed; native LVGL touch tests using a fake microphone backend verified the toggle, feedback gating and version-label fit. Two offline builds matched at 790272 bytes, SHA-256 `47078de6c17ae13b1b0efa59923ccdac2c91f4fe4b47724248def664952272c5`. App-only deployment and independent readback succeeded; the restored paired bridge reported USB linked. Matt saw 0.3S and AUDIO FAULT, and heard no sound. Offline investigation found a likely amplifier-pin initialization error. See [deployment evidence](DEPLOYMENT.md). The toggle is temporary and is not the later volume/settings design.

## 2026-12-14 — 0.3 spectrum installed

[Deployment evidence](DEPLOYMENT.md). Removed the simulator control panel and level mode. Simulated samples start automatically at `/panel`; physical microphone starts only by local touch. Mirrored dotted spectrum from 16 FFT bands, original wave while muted. Fake RX worker tests caught a late block during mute; now discarded before analysis. Matt confirmed real microphone response and liked the spectrum visualization. Mute timing and fault recovery remain unverified. Git checkpoint `05c9af5`. [Next proposed iteration](plans/2026-12-14-outcome-briefs.md): deliberate reply briefs, virtual cable first.

- Sound Lab browser fix: show startup guidance inside the bezel, fall back to JavaScript on WebAssembly failure, and support `/panel#compat` to force it. Same LVGL code; no firmware change.

## 2026-12-14 — 0.3 Sound Lab / physical unit remains on 0.2

- Reproduced an unknown state during a 99 s quiet interval with a renewed lease. Now a positive observed expiry extension for the same active turn provides freshness for up to 75 s; no stale tool label, no arbitrary extension for a static lease. Likely explanation, not a recorded incident trace. Host service restarted and USB linked.
- [Sound Lab](http://192.168.7.40:18404/panel): tap SIM OFF, select test tone, tap the visualization to swap FFT/level or version for diagnostics. Normal and brief header KIT, offline/system retained. Generated samples only. Browser pixel check at 125/1000/4000 Hz: peaks in bands 4/10/15 (1-based). Silence cleared bars. 390 px and desktop checked.
- Shared meter: 512 samples at nominal 16 kHz (32 ms), DC removal, RMS and Hann-windowed FFT, 16 uneven bands. ESP32 candidate uses left slot, ES7210, RX-only worker, local button, generation-matched reports and stop controls. No browser/USB audio route. Offline build panel-deqcoovr, 750752 bytes, SHA-256 `bf4a9d0efeb663bf717e800625af355fa493a4e2d2da888eb6425e83d5abe665`. Static DIRAM 90351 bytes, not runtime heap. Layout rehearsal 184 sectors, stock table matched. No hardware tests or flash; see [tasks](TASKS.md).

## 2026-12-14 — first physical KitBox boot (display and local tap confirmed)

- Matt accepted temporary local backups. ESP32-S3 esptool 5.7.0 at 460800 wrote only 0x100000–0x1b0fff (sector range), preserving all other partitions. Hash verified, reset, five KB1 READY lines. Read back 723,472 bytes at 921600; exact match to [0.2](RECOVERY-REVIEW.md) SHA-256. No full erase. Serial bridge requires explicit socat ispeed and ospeed at 115200; b115200 yielded `50 0` on this host, reproduced on a PTY. Matt confirmed preview parity, animation, visible version and local Seen → Tapped. [Deployment record](DEPLOYMENT.md).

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
