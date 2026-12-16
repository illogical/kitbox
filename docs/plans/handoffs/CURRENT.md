# KitBox · current handoff

**2026-12-14 EST · 0.3T installed on the Waveshare; Matt heard the speaker demo.** 0.3S produced AUDIO FAULT and no sound. Last physically confirmed microphone/spectrum release: 0.3, Git `05c9af5` on main. Matt likes the animation; preserve it. Kit = assistant; KitBox = device/project. Checkout `~/dev/projects/kitbox` on Omarchy. No old conversation required.

## Start the next thread here

**Hermes profile observer: isolated path verified, live qualification pending.**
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

The generated browser bundle was rebuilt using existing LVGL archives and
Binaryen 123.0.0 recovered from the npm cache. The canonical `make test-lab`
still requires the clean pinned LVGL Git checkout; the cached component
source is not such a checkout, and the provenance gate was not relaxed.
Tombstones and recently seen stream epochs are bounded, not an audit log.
No live installation, service change, physical device access or SQLite
cutover was performed.

Keep the [microphone shutdown](../2026-12-15-microphone-shutdown.md) and
[Wi-Fi portability](../2026-12-15-wifi-portability.md) plans separate.
Do not assume a fault or frozen counter proves microphone shutdown. Preserve
the paired bridge, microphone privacy and spectrum. [Outcome Briefs](../2026-12-14-outcome-briefs.md)
remains a later option.

## Evidence and limits

- The [Hermes observer pilot](../../../integrations/hermes/README.md) describes the existing paired integration. Qualify Webapp, Discord, Desktop and agent cron separately after approval. Script-only jobs bypass agent turns. Tap the version for Settings and **Mute sound**. Dismiss applies to the panel card only.

- Waveshare ESP32-S3-Touch-LCD-4B, 480 × 480. Original dotted wave when muted; local tap for 16-band FFT, no recording, streaming or remote activation. Matt verified physical response, not calibration, stop latency, power cycling or fault recovery. Confirm mute counters before further audio work. Version opens diagnostics. Seen is a receipt, never approval.
- [Deployment & rollback](../../DEPLOYMENT.md): two matching offline builds, app-only readback, USB linked. Local recovery copies accepted. Keep backups private. No further flash, reset, serial takeover, mic recording, Wi-Fi, installs or publishing implied. No root AGENTS.md without separate approval.
- [LAN panel](http://192.168.7.40:18404/) · [presence](http://192.168.7.40:18404/presence). The Node server serves the same browser bundle at both `/` and `/panel`. Live shows the paired feed and Replay runs synthetic events. The browser mic toggle drives generated samples. Rebuild the single bundle with `make panel-lab` and restart the preview to serve it. See the [Panel Lab guide](../../PANEL-LAB-0.2.md).
- The bridge reads one paired session. A new chat can leave the board following the old thread. Never silently rebind or print session identifiers. Check metadata only. No need to restart for virtual tests. `server.mjs` does not yet supply `briefFor`; KB2 parsing/receipts exist, exercised on a PTY, not verified as real physical summaries. Plain “Reply ready” is not proof of success.
- Run `git status -sb`, `git log -2 --oneline`, `make test`; see [lab setup](../../PANEL-LAB-0.2.md) for `make test-lab` (old walkthrough superseded). Inspect staged and unstaged changes; preserve Matt’s edits. [Checklist](../../TASKS.md) is authoritative; [spec](../../SPECIFICATION.md), [history](../../CHANGELOG.md), [mic plan](../2026-12-14-local-mic-waveform.md) and [ideas](../../BRAINSTORM.md) for detail. Voice, wireless, Hermes profiles and routing are deferred.
