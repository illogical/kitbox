# KitBox 0.3 — Local microphone and reactive waveform implementation plan

**Current direction:** Spectrum only, no mode switch. Automatic synthetic web preview, local opt-in hardware capture. The deployment and pending hardware checks in [the release record](../DEPLOYMENT.md) supersede historical steps below.

> **For Hermes:** Use the subagent-driven-development skill when directed to implement this plan task-by-task. Planning only; no hardware permission conveyed. A single Terra or Sol worker can take one slice below without chat history.

**Goal:** Let the owner tap the physical panel to make the existing dotted wave react to nearby sound, then tap again to stop capture. Never send or store audio.

**Architecture:** Keep the shared LVGL renderer. A device-only worker owns the ES7210 and I²S, computes a local loudness envelope and discards samples. LVGL consumes only the latest level and confirmed state. Browser and Linux use synthetic input only; neither can control hardware.

**Tech stack:** C, ESP-IDF 5.5.5, Waveshare ESP32-S3-Touch-LCD-4B BSP 2.0.0, esp_codec_dev 1.5.11, FreeRTOS, LVGL 9.5, Node/WASM. Known working reference commit `bd32400`, not a reset target. The owner confirmed the physical animation, version and Seen → Tapped. Keep that visual style.

## Progress override — 0.3 candidate

The owner chose direct development, not delegation. The prompt below is historical. See [current evidence](../CHANGELOG.md) and [remaining tasks](../TASKS.md) before editing. RMS and FFT now share 512-sample windows; implemented mic_gate.h and hardware worker, plus a separate simulated source. The version opens diagnostics; tap active visualization to switch modes. No real capture tested. Do not repeat A or infer B/C completion from a build.

## Copy into a worker prompt

> Work in the existing KitBox checkout. Read docs/plans/2026-12-14-local-mic-waveform.md, docs/SPECIFICATION.md and docs/DEPLOYMENT.md. Implement **A only** first. Show the failing test then the passing test for each change. Keep the 0.2 USB panel and live service untouched. Do not open serial, record, flash, use a browser mic, change Hermes, publish, reset Git or change dependency pins. Return files, commands, results, unverified claims and next blocker. Stop at the review gate. Only proceed to B on a new assignment.

## A — Shared UI and DSP, no hardware (recommended first handoff)

Run from repo root: `git status -sb`, `git log -1 --oneline`, `make test`. Preserve local edits. Read [panel](../../firmware/main/panel.c), [host setup](../PANEL.md) and [WASM setup](../PANEL-LAB-0.2.md). Prepare OUT, LVGL_DIR and ZIG as documented; use a fresh scratch build, not paths copied from earlier sessions. Do not replace the LAN service. If dependencies are absent, report the exact missing prerequisite. Work in small reviewable changes; commit only if requested.

### A1. Test the level computation before drawing anything

- [ ] Create `firmware/host/meter_test.c` and declare `uint8_t meter_step(meter_t *m, const int16_t *pcm, size_t n);` and `void meter_reset(meter_t *m);` in `firmware/main/meter.h`. One decoded mono channel only, normalized output 0–255. Sample test body:

```c
#include "meter.h"
#include <assert.h>
int main(void) {
    meter_t m = {0}; int16_t x[320] = {0};
    assert(meter_step(&m,x,320)==0);
    for (int i=0;i<320;i++) x[i]=900;
    assert(meter_step(&m,x,320)==0); // DC isn't sound
    for (int i=0;i<320;i++) x[i]=i%2 ? INT16_MAX : INT16_MIN;
    unsigned loud=meter_step(&m,x,320); assert(loud>100);
    for (int i=0;i<320;i++) x[i]=0;
    unsigned tail=meter_step(&m,x,320); assert(tail>0 && tail<loud);
    meter_reset(&m); assert(meter_step(&m,x,320)==0);
}
```

- [ ] Start with zero-return stub in `firmware/main/meter.c`. Run `cc -std=c11 -Wall -Wextra -Werror -Ifirmware/main firmware/host/meter_test.c firmware/main/meter.c -lm -o "$OUT/meter_test" && "$OUT/meter_test"`. Expect loud assertion to fail. Add tests for zero length, monotonic levels from reset, quiet floor, decay to zero, clipped PCM and channel selection. Wire this test into `make test` with a disposable output path.
- [ ] Implement mean removal, 64-bit sum of squared centered samples (widen **before** multiplication), RMS, clamp, noise gate and asymmetric smoothing. Starting tuning, not calibration: linear `target = clamp((rms-180)/3820,0,1)`, `level += (target-level)*(target>level ? .65f : .10f)` per 20 ms block. Snap tiny residuals to zero. Reset immediately on stop; no decay of old sound across generations. Re-run tests; expect success. Use bounded blocks; retain no PCM history. This is a sound-level animation, not a waveform trace or frequency spectrum. No FFT needed.

### A2. Model capture independently of Kit activity

- [ ] Add `firmware/main/mic_state.{c,h}` and `firmware/host/mic_state_test.c`. Use the same host test pattern. Red cases: boot must not open anything; valid KB1/KB2 input cannot start; stop during start; late level after mute; duplicate request; lost heartbeat; fault; reconnect; repeated start/stop. Inject fake clock and source. Assert stale events cannot resurrect a level. Run red, then implement and rerun.
- [ ] State contract: OFF → STARTING only on deliberate local tap with fresh link → LOCAL only after valid samples. OFF tap while disconnected gives an explanation, no capture. Tap again from STARTING or LOCAL → STOPPING immediately, invalidate generation, clear level/history, signal worker. Only confirmed capture stop → OFF. Failure/timeout → visible FAULT, refuse automatic restart, stay muted at the UI boundary, retry teardown or require restart if stop cannot be established. Never claim OFF while capture is uncertain. Keep stop accessible on diagnostics. No saved on-state. Link expiry (existing 4 s) requests stop even on the diagnostics page; reconnect never starts. Unknown Kit activity alone is not a disconnected link. Check expiry before accepting a delayed replacement frame as well as on the timer.
- [ ] Single owner for state transitions. Suggested messages `{generation, state, level, sample_tick, error}`; latest-value mailbox for levels, reliable stop request independent of level queue. Reject mismatched generations. No callbacks from audio threads into LVGL. A stalled worker cannot leave a moving stale wave: clear level after 250 ms without fresh samples and request stop. Check deadlines with wrap-safe elapsed time.

### A3. Preserve the 480 × 480 face

- [ ] In `firmware/host/web.test.mjs`, first assert native LVGL clicks change simulated mic state without emitting SEEN, and the existing Seen/Back area never enables mic. Add a host-only state accessor in `firmware/host/web.c` and export via `firmware/host/webbuild.py`. Run `make test-lab` to see the new behavioral failure, then implement in `firmware/main/panel.c` and `panel.h`. Do not parse any new wire commands.
- [ ] Header: default `KIT`, retain `KIT / OFFLINE` for missed host frames and `KIT / SYSTEM` in diagnostics. Keep `KITBOX  0.3` at upper right, and distinguish simulated builds in the shell. Keep brief attribution. Put detailed USB heartbeat on Panel check. Leave reclaimed space for future agent names; no agent switcher now. Update static `Audio off` diagnostic text to reflect actual state.
- [ ] Replace the static label at (30,422) with a button near (28,399), 200×64; keep existing Seen at (250,399). Use text, not color alone: MIC OFF, STARTING, MIC LOCAL, STOPPING, MIC FAULT. Never say recording/sending. First use should make the local-only purpose clear. A simulated toggle must read SIM, not imply real capture. Default to disabled/unavailable on targets without a backend.
- [ ] Keep `refresh()` at 80 ms initially. OFF retains the owner’s ambient animation and current state colors. LOCAL: keep the 67-column dot mesh and phase; replace the fixed working/idle amplitude with a bounded function of level, e.g. `amplitude = 34.f * level / 255.f`. Quiet nearly flat; speech lifts the mesh; no idle bounce masquerading as sound. Use peak since last draw or a smoothed level to avoid losing short claps. Ensure all pixels remain within 402×180. No PCM in the renderer. Retain waveform tap for diagnostics.
- [ ] Add synthetic quiet → loud → quiet fixture in `firmware/host/panel.template.html` via host adapter only. No getUserMedia, microphone permissions, network route, audio file or serial mic control. Test same-phase frame differences, off reset, tap while starting, Back, Seen, USB expiry and reconnect. Update shell version and generated preview via `make test-lab`; inspect at desktop and narrow widths. Confirm the simulator does not alter the running device.
- [ ] Wire shared sources into `firmware/host/build.sh`, `firmware/host/webbuild.py`, `firmware/main/CMakeLists.txt`, `scripts/sdk.py` stage allowlist and `scripts/test_sdk.py` expected set. Keep device-only sources out of Linux/WASM. `make test && make test-lab && make stage-panel` must pass. Check generated input manifest. **Gate A:** report before/after screenshots, test output and remaining hardware assumptions. No flashing.

## B — Device capture, compile-only handoff

### B1. Audit the pinned source first

- [ ] Inspect `development/locks/panel.lock` and the verified build's `work/managed_components/`. Use [Waveshare board docs, 08_ES7210 and 05_Spec_Analyzer](https://www.waveshare.com/wiki/ESP32-S3-Touch-LCD-4B) and [pinned BSP](https://components.espressif.com/components/waveshare/esp32_s3_touch_lcd_4b/versions/2.0.0/readme) for routing. Do not import an entire demo or assume Arduino defaults apply.
- [ ] Local findings to recheck: `waveshare__esp32_s3_touch_lcd_4b/esp32_s3_touch_lcd_4b.c` lines 178–218 and 288–318: `bsp_audio_codec_microphone_init()` uses ES7210; default init requests duplex mono at 22050 Hz, enables both I²S directions and keeps handles private. Header notes no BSP audio deinit. Do not start speaker codec, amplifier, Wi-Fi or a second I²C bus. Check shared display/touch bus ownership, clock supply, active slots, sample format, actual channel mask and gain. Proposed target 16 kHz signed 16-bit, 20 ms per block, 320 samples **per decoded channel**; verify before using. Use the supported layout and select one proven channel, not an unverified interleaved average.
- [ ] `espressif__esp_codec_dev/platform/audio_codec_data_i2s.c` uses a 1000 ms read timeout and counts bytes internally. `esp_codec_dev.c:503–526` ignores lower-layer disable results. A zero close return or frozen display is not proof of stop. First document which API proves RX and converter shutdown and bounds blocking reads. If the convenience API cannot do that, own the I²S handles and ES7210 control using the pinned low-level interfaces, explicit checked disable, finite reads and verified clock needs. Do not mix owners or patch cached components. If uncertain, stop with evidence; do not ship an always-open stream.

### B2. Worker and error paths

- [ ] Use fake driver tests for partial init rollback, short reads, read stall, stop during blocked read, queue saturation, stale generation, stop failure, repeated toggles and reconnect. Run failing tests before implementation. In `firmware/main/mic_esp.c` and `.h`, implement a single worker started via `firmware/main/main.c`, no peripheral initialization at boot. Wire IDF-only files into CMake and staging tests. No LVGL lock held across I/O. Never block UART/panel loop. Only LVGL task applies snapshots. Do not log PCM, sample values or levels over serial.
- [ ] Stop ordering: reject new levels immediately, cancel bounded reads, disable capture and converter, drain/clear buffers including queued samples and filters, acknowledge stop, then display OFF. Handle every partial start and error path. Prove no new reads/DMA while stopped; never use a passive zero-valued buffer as proof. No speaker init, cloud, transcription, wake word, clip saving, or audio over KB1/KB2. Counters only on local diagnostics: blocks, failures, last sample age, stop latency, confirmed RX state. Keep audio bytes transmitted zero by construction.
- [ ] `make test && make test-lab && make stage-panel`; run `python3 -B scripts/sdk.py build-panel --offline-from "$HOME/.cache/kitbox/panel-nbfemdgo"` only if that trusted cache and pinned lock exist. Follow [build notes](../BUILD.md). Review resource changes, partition size, reproducibility and no generated flash invocation. **Gate B:** return artifact hash, test results, measured vs assumed limits and open risks. Stop; no serial or hardware activation.

## C — Owner-supervised qualification, not part of worker permissions

- [ ] Review the [deployment runbook](../DEPLOYMENT.md). Only after separate release approval deploy an app-only build. The owner explicitly opts into the microphone test by local touch, with notice to anyone nearby. No saved audio, no browser microphone and no HTTPS requirement for this physical path.
- [ ] Verify cold boot OFF, no capture counters advancing. Compare quiet, clap and normal speech near and at the seat. Aim for visible reaction within 150 ms and return toward quiet within 500 ms; measure and tune instead of claiming calibrated SPL. Preserve the UI, live W/R transitions and local touch while active. No need to send audio to Hermes.
- [ ] Toggle off mid-speech and while starting. Target immediate visual cancellation and confirmed stop within 250 ms; log actual worst case. Confirm counters stop for 10 s, hardware RX disabled and no audio payload on the wire. Test 20 cycles, loss of host heartbeat with board still powered, returning link, fault and reboot. No automatic reactivation. Check heap/stack watermark, drift, missed touch and USB heartbeats. Block release for uncertain stop, capture after mute or regressions. Return to the saved working release only with approval.
- [ ] Update `docs/TASKS.md`, `docs/CHANGELOG.md`, `docs/SPECIFICATION.md`, `docs/plans/handoffs/CURRENT.md` with observed results. FFT, streaming, voice conversations, speaker and multi-agent switching are independent later features.
