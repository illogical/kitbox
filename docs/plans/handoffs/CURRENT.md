# KitBox · current handoff

**0.3 spectrum installed · 2026-12-14 EST.** [Deployment](../../DEPLOYMENT.md) and [tasks](../../TASKS.md) supersede earlier notes. USB linked after readback. [Preview](http://192.168.7.40:18404/panel) auto-runs synthetic FFT in an external browser; no controls or level mode. Await Matt’s physical test before tuning. No remote mic activation, recording or further flash. Keep preview to one interaction per iteration.

[LAN preview](http://192.168.7.40:18404/) → Live. See [restart and privacy](../../../README.md#live-presence-pilot-node-26). Loopback may still serve the old preview. Matt confirmed Preview 02 start and completion. Preview 03 LAN: tap the waveform for six results; Back/Escape returns. Native Node, not Podman. Do not expand tool history. Later consider agent switching and concise, intentionally authored outcomes. Done summary is a fixture. This read-only single-session adapter is not the planned plugin; test upgrades and interruptions before expanding. Terra is the profile default; the Webapp allows per-turn selection. Developer profile deferred. Physical access remains separately gated. Read this first. Repo: `~/dev/projects/kitbox` on Matt’s dedicated Omarchy machine. Kit is the assistant nickname; KitBox is the device and project, not a profile or wake word. The checkout was renamed in place; do not recreate the old folder. Kit is the name Matt uses; Hermes remains interchangeable. Identity changes are a separate conversation, not part of firmware work. No earlier chat or Vault access is required. Keep this file current in place.

## Only for a future firmware conversation

> Resume KitBox from `~/dev/projects/kitbox/docs/plans/handoffs/CURRENT.md`. Read the existing repo before editing. Check `git status -sb`, `make test` and `make check`. Read docs/RECOVERY-REVIEW.md. Do not use the obsolete v0.1 layout. Matt approved factory demo replacement only. The first write is complete. Reconfirm authorization, identity, image, backup and recovery bounds for new writes; never run a full generated deployment. Do not publish, change Hermes, activate audio or provision Wi-Fi. Update this handoff, checklist and changelog. Root AGENTS.md creation needs separate explicit approval if still absent.

## What exists

- Existing local Git repo, initially uncommitted on `main` with no remote. Preserve untracked files. Do not initialize over it. Private GitHub and Forgejo mirrors are ideas only.
- [README](../../../README.md) covers the browser preview. `node server.mjs` from repo root if not running; [Omarchy preview](http://127.0.0.1:18404/) is session-only. `/status` checks a Webapp login redirect and matching USB adapter name, not agent activity. Other modes are demos. KitBox booted; visual verification pending. No mic, speaker, network provisioning or restore test performed.
- Podman 6.2.1 rootless, local linux/amd64 observed. `make check` needs no download. [Build runbook](../../BUILD.md) and `development/esp-idf.json` pin Espressif 5.5.5 and the six Waveshare example files. Pinned SDK cached; builds verified and lockfiles archived. No board operations. Protected AGENTS.md write timed out; not installed. No prior permission to bypass this.
- Board: Waveshare ESP32-S3-Touch-LCD-4B, 480×480. ESP32-S3 revision 0.2 is silicon, not PCB revision. 8 MB PSRAM, 16 MiB flash. USB adapter `1a86:55d3`, previously `/dev/ttyACM0`; confirm identity again when authorized. Temporary ACL expires on unplug. No permanent device rule.

## Recovery facts — private, outside the repository

`~/backups/esp32/ESP32-S3-Touch-LCD-4B/20261213-212947/` holds `factory-a.bin` and `factory-b.bin` (independent full reads using esptool 5.7.0 via uvx), older `vendor-20250807.bin`, `checksums.sha256`, `RECOVERY.md`. Both 16,777,216-byte reads matched SHA-256 `c6e858196205ccddb13df54b9ca697d1e1b3875f3b0544c3892edcab691cc64e`. Both on one disk. Never put them in Git, containers or chat. Matt accepts temporary local backups for the demo. Keep full images private and verify the current release before updates. Readback isn't a restore test. No eFuse changes. The vendor demo partition layout conflicts with installed data.

## Where to go next

Use [TASKS](../../TASKS.md) as the only checklist. [SPECIFICATION](../../SPECIFICATION.md) defines observable behavior. [BRAINSTORM](../../BRAINSTORM.md) holds later ideas; [CHANGELOG](../../CHANGELOG.md) records verified changes. The 0.2 native screen now runs in a browser simulator. The current observer is a scoped read-only pilot. Voice and local wake follow later. Keep milestones small: show what changed, what actually ran, what failed and the next permission needed.

AgentVault historical map: `10-Projects/hermes/2026-12-13_hermes-room-panel-handoff.md`. Only consult linked older notes for context, not as competing task lists.