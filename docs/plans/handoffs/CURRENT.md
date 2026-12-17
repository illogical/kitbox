# KitBox · current handoff

**2026-12-16 EST · 0.5 installed on the Waveshare; Matt confirmed live Working to Reply ready and Settings/Back.** Last physically confirmed speaker release: 0.3T. Last physically confirmed microphone/spectrum release: 0.3, Git `05c9af5` on main. Matt likes the animation; preserve it. Kit = assistant; KitBox = device/project. Checkout `~/dev/projects/kitbox` on Omarchy. No old conversation required.

## Start the next thread here

**Hermes profile observer: live LAN preview and 0.5 device confirmed.**
The plugin retains bounded observations and sends v3 replacement snapshots
and ordered changes to the opt-in bridge. The continuation fixed independent
publisher budgets and an ineffective assembly timeout, added negotiated KB4
status and local card dismissal, and rehearsed installer recovery and removal
in temporary profiles. Read the [rollout criteria](../2026-12-15-hermes-profile-observer.md)
and [pilot guide](../../../integrations/hermes/README.md).

`TMPDIR=/tmp make test` covers registration, overlapping turns, bridge restart
and plugin reload. Separately, `OUT=<private-native-lab> python3 -B
firmware/host/observer_test.py` passed with a freshly compiled panel and a
private PTY, and the KB2 brief fixture still produced one Seen receipt for two
taps. `node --test firmware/host/profile-browser.test.mjs` verified Live overlap
from synthetic hooks, then reloaded both Chromium renderers after bridge restart
to confirm they found the retained turn. Independent Replay verified two local
dismissals in WASM and JS fallback. Four installer tests passed with cached
Hermes round-trip YAML, without installing dependencies.

Canonical `make test-lab` passed with a clean pinned LVGL Git checkout and
Binaryen 123.0.0. The paired KB2 fixture now reads the extra `KB4 READY`
line before checking the single Seen receipt. Private PTY and Chromium tests
passed against the rebuilt outputs. The shared panel still displays `0.5`;
look for **Simulated Live** in the isolated simulator to identify profile mode.

Two fresh network-disabled ESP32-S3 builds of `eb56867` matched source
manifests, locks, flash arguments, app, bootloader, partition table and OTA
initializer. The app is 964,608 bytes, SHA-256
`1443281fe36430223d4e169a158e41c206eee8428f3fbb6b30a0090985eec879`.
The offline layout rehearsal matched the saved partition table and reversed
the app-only change across 236 sectors. Before writing, the device capture
matched the known-good 0.3T readback and erased OTA selection.

Tombstones and recently seen stream epochs are bounded, not an audit log.
The main Hermes gateway now runs the turn-only profile observer via a
temporary systemd launcher override. The existing LAN URL is served by
`kitbox-profile-device.service`, which also owns the USB panel. Matt confirmed that the LAN preview showed live
Hermes activity on December 16; a follow-up `/presence` check showed a finished
turn with the observer connected and coverage Limited. The client route was
not recorded, so this is not separate Webapp or Discord qualification. The
loopback pilot is stopped. KitBox's SQLite provider was retired from source
after the live panel pilot. The observer remains the live provider. A SQLite
rollback would require restoring a previous release and the privately saved
launcher settings, not changing Hermes' database.

The [deployment record](../../DEPLOYMENT.md#profile-observer-05--2026-12-16--live-panel-confirmed)
covers the verified 0.3T fallback, app-only write and independent readback,
KB4 boot handshake, and Matt's physical 0.5 checks. Physical reconnect,
live bridge restart, and audio checks are still open.

Keep the [microphone shutdown](../2026-12-15-microphone-shutdown.md) and
[Wi-Fi portability](../2026-12-15-wifi-portability.md) plans separate.
Wi-Fi offline work (packages 1–5) is implemented and compile-verified but
uncommitted and never flashed; its [implementation status](../2026-12-15-wifi-portability.md#implementation-status)
lists what remains (hardware acceptance, a forget gesture, unverified TLS handshake).
Do not assume a fault or frozen counter proves microphone shutdown. Preserve
the paired bridge, microphone privacy and spectrum. [Outcome Briefs](../2026-12-14-outcome-briefs.md)
remains a later option.

## Evidence and limits

- The [Hermes observer pilot](../../../integrations/hermes/README.md) describes both providers. Qualify Webapp, Discord, Desktop and agent cron separately. Tools and prompts are off in the live pilot; script-only jobs bypass agent turns. Tap the version for Settings and **Mute sound**. Dismiss applies to the panel card only.

- Waveshare ESP32-S3-Touch-LCD-4B, 480 × 480. Original dotted wave when muted; local tap for 16-band FFT, no recording, streaming or remote activation. Matt verified physical response, not calibration, stop latency, power cycling or fault recovery. Confirm mute counters before further audio work. Version opens diagnostics. Seen is a receipt, never approval.
- [Deployment & rollback](../../DEPLOYMENT.md): two matching offline builds, app-only readback, USB linked. Local recovery copies accepted. Keep backups private. No further flash, reset, serial takeover, mic recording, Wi-Fi, installs or publishing implied. No root AGENTS.md without separate approval.
- [LAN panel](http://192.168.7.40:18404/) · [presence](http://192.168.7.40:18404/presence). Live shows coarse profile-wide activity on the trusted LAN; Replay runs synthetic events. The updated header says **Live · Hermes connected**; coverage is still visible under **Details**. The browser change needs a preview restart, and the physical header change needs a new flash. Neither is covered by the earlier 0.5 deployment. See the [Panel Lab guide](../../PANEL-LAB-0.2.md).
- The paired fallback reads one explicit session. Never silently rebind or print session identifiers. Check metadata only. `server.mjs` does not yet supply `briefFor`; KB2 parsing and receipts were exercised on a PTY, not verified as real physical summaries. Plain “Reply ready” is not proof of success.
- Run `git status -sb`, `git log -2 --oneline`, `make test`; see [lab setup](../../PANEL-LAB-0.2.md) for `make test-lab` (old walkthrough superseded). Inspect staged and unstaged changes; preserve Matt’s edits. [Checklist](../../TASKS.md) is authoritative; [spec](../../SPECIFICATION.md), [history](../../CHANGELOG.md), [mic plan](../2026-12-14-local-mic-waveform.md) and [ideas](../../BRAINSTORM.md) for detail. Voice, wireless, Hermes profiles and routing are deferred.
