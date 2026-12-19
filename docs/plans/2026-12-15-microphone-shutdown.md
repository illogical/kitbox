# KitBox · microphone shutdown verification and hardening

**Deferred · 2026-12-18.** Physical microphone power-down is optional hardware qualification. It does not block USB presence, wireless diagnostics or [browser voice](2026-12-18-web-voice.md). Preserve existing local capture controls and fault handling. No shutdown result or authorization to record is implied.

## Goal and boundaries

Make MIC OFF mean that the worker has stopped receiving and the ES7210 has
been commanded to power down, with failures shown honestly. Verify actual
behavior without making or sharing recordings. Preserve the spectrum, local
opt-in, speaker feedback and the paired USB bridge.

Do not silently enable the microphone, record or transmit samples, start a
browser microphone, reset the device, interrupt the bridge, install packages
or flash firmware. Each physical test and release requires the owner's separate
approval. If shutdown is uncertain or AUDIO FAULT appears, ask the owner to
disconnect **all** power; do not claim the microphone is off or automatically
restart it.

## Current evidence and limitations

- 0.3T was independently read back; the owner heard Back and confirmed the sound
  toggle. The microphone spectrum physically responded on 0.3, not yet
  requalified on 0.3T. A stationary block counter alone is not proof of DMA
  shutdown. The bridge heartbeat is not proof of audio state.
- [mic_gate.h](../../firmware/main/mic_gate.h) owns OFF, STARTING, LOCAL,
  STOPPING and FAULT; [mic_esp.c](../../firmware/main/mic_esp.c) owns the
  RX and TX worker. `panel.c` polls it every 50 ms; link expiry is 4 s,
  active reports expire at 250 ms, worker requests at 500 ms, and the I2S
  read has an 80 ms timeout. These are configuration values, not measured
  physical stop latency.
- `stop_rx()` checks I2S disable, ES7210 disable/readback and channel deletion,
  then clears `pcm` and DSP state. The locked ES7210 driver's stop sequence
  writes microphone power registers, clock-off and power-down register 0x06;
  the current code reads back 0x06 only. A register response is evidence of a
  command, not a direct measurement of the analog power rail.
- The pinned ESP-IDF 5.5.5 I2S driver frees DMA buffers on channel deletion;
  inspection did not establish that it wipes them before freeing. `pcm` and
  DSP clearing therefore do **not** prove erasure of every driver buffer.
  Treat RX shutdown and residual-memory sanitization as separate claims.
- [worker_test.c](../../firmware/host/worker_test.c) replaces `start_rx()` and
  `stop_rx()` with fakes; it does not exercise the actual ESP teardown.
  [gate_test.c](../../firmware/host/gate_test.c) and
  [speaker_panel_test.c](../../firmware/host/speaker_panel_test.c) cover
  selected transitions, not physical hardware.

## A · Establish observable invariants, no device access

1. Read [handoff](handoffs/CURRENT.md), [deployment](../DEPLOYMENT.md),
   [speaker](../../firmware/main/speaker_esp.c), `panel.c`, `mic_esp.c` and
   existing tests. Check `git status -sb`, preserve all user work and run
   `TMPDIR=/tmp make test`. Compare the source and build provenance with the
   current handoff; old cache paths and hashes are evidence, not assumptions.
2. Define evidence states distinct from UI requests: OFF confirmed only after
   every required teardown operation succeeds; STOPPING/FAULT when uncertain.
   Capture a generation, reason and monotonic elapsed time for stop request,
   last completed RX read, I2S disable, ES7210 command/readback and channel
   delete. Measure tap-to-ack separately from link-expiry-to-ack. Keep
   instrumentation bounded and local: counts, booleans and durations only,
   no PCM, spectrum, speech, credentials or unsolicited UART traffic.
3. Inspect the locked ESP-IDF and codec implementations for finite worst-case
   behavior, including I2C and teardown errors. The 80 ms read timeout alone
   does not bound the whole stop path. Identify which registers can safely be
   read back while the codec/control handle is valid, including partial
   constructor failure. Do not promise that reads prove physical rail power.
4. Investigate supported ways to clear **all** driver-owned RX buffers before
   release, using the exact pinned driver. Do not manipulate private driver
   structures, patch a cached SDK or add an ISR/DMA scheme without proving
   ownership, concurrency and real-time safety. If no supported method can be
   verified, document the residual heap-memory risk and explicitly leave
   secure erasure unproven; do not label it solved.

## B · Regression-first hardening, no hardware

1. Extend existing fake worker/gate/UI tests with a deterministic clock and
   controllable driver outcomes. Exercise stop during start, blocked/short
   reads, late samples and generations, repeated taps, stale request, link
   expiry followed by a late frame, stop timeout, failed disable/delete or
   readback, partial start, and fault followed by reconnect. Assert no restart
   without a new local tap; no samples/levels are processed after stop is
   requested; PCM/DSP owned by KitBox are cleared; failure never reports OFF.
   Include rapid speaker requests, pending sound cancellation and mutual
   exclusion of RX and TX. Show the meaningful failing test before the fix.
2. Refactor only as needed so tests can exercise the *real teardown control
   flow* via a small injected ESP-driver boundary. Cover each partial-acquire
   and cleanup failure; preserve the single audio worker and do not call LVGL
   from it. Failure to acquire trustworthy evidence must stay a visible fault,
   not a success-shaped fallback. Do not reset unrelated I2S, display or I2C
   resources.
3. Expose a compact, truthful diagnostic result only if needed for supervised
   verification: e.g. RX stop acknowledged, codec readback, stop latency,
   block count, failure stage. It must not expose audio. Keep the existing
   version and accessible Back, mic and SOUND controls usable at 480×480.
   A counter reports processed blocks, not all DMA activity.
4. Run `TMPDIR=/tmp make test`, native LVGL tests per
   [Panel Lab](../PANEL-LAB-0.2.md), and two isolated offline ESP32-S3 builds
   using verified locked components per [BUILD](../BUILD.md). Compare
   manifests, app, loader, partition table and OTA initializer. Run the
   offline layout rehearsal and review resource/latency budgets. If lab
   prerequisites are missing, report that instead of installing them
   silently. Stop for review; a build is not permission to deploy.

## C · Owner-supervised qualification, separate approval

Follow [DEPLOYMENT.md](../DEPLOYMENT.md): identify and preserve the paired
bridge, fresh private backup covering all affected sectors, verify rollback
bytes, independently read back an app-only write, and restore the same
pairing even on failure. No full flash, eFuse, partition-table or OTA writes.

With the owner present and people nearby informed, use **explicit ordered taps**:

1. Cold boot: verify OFF and stationary block count for 10 seconds. With
   consent tap MIC OFF once, verify MIC ON and an advancing counter. Do not
   save or transmit speech. A generated sound or ordinary ambient sound can
   show that the spectrum still responds; no recording is needed.
2. Tap MIC ON once. Immediately observe the UI cease presenting live input;
   confirm OFF only after teardown acknowledgement. Record actual
   tap-to-confirmed-stop time and a stationary block count for 10 seconds.
   Repeat at least 20 on/off cycles and a stop during STARTING; record worst
   and each failure. **Target** under 250 ms, not an assumed guarantee; a
   missed target or unbounded teardown blocks release pending review.
3. With the board still powered, separately approve interrupting only the
   paired bridge while MIC ON. Measure expiry-to-confirmed-stop, then restore
   the original pairing. Confirm reconnect never reactivates capture.
   Exercise reboot/off and the speaker with the mic off. Check local touch
   and heartbeat remain responsive throughout. Never trigger a real hardware
   fault by unsafe wiring; test injected failures offline unless a separate
   safe diagnostic procedure is approved.
4. If accessible and separately approved, use non-invasive hardware
   instrumentation to observe I2S clock/ADC behavior with the speaker idle.
   Do not open the enclosure or probe pins without permission. Clock activity
   and register readbacks are complementary evidence, not automatic proof of
   analog power-off or RAM wiping. If independent measurement is unavailable,
   state precisely what was observed and what remains unproven.

Update [TASKS](../TASKS.md), [CHANGELOG](../CHANGELOG.md),
[DEPLOYMENT](../DEPLOYMENT.md), [SPECIFICATION](../SPECIFICATION.md) and
[handoff](handoffs/CURRENT.md) with results versus limits. No microphone
samples, credentials or pairing details in docs.

## References

- [ESP-IDF 5.5 ESP32-S3 I2S: blocking reads, disable and deletion](https://docs.espressif.com/projects/esp-idf/en/v5.5/esp32s3/api-reference/peripherals/i2s.html).
- [Waveshare board resources](https://docs.waveshare.com/ESP32-S3-Touch-LCD-4B/Resources-And-Documents) and the project's pinned BSP and codec sources.
- [Earlier microphone plan](2026-12-14-local-mic-waveform.md) is historical;
  this plan and current code supersede its unchecked completed work.
