# KitBox · current handoff

**2026-12-14 EST · Known good: 0.3 on the Waveshare, Git `05c9af5` on main.** Matt confirmed the real microphone drives the spectrum and likes the animation. Preserve it. Kit = assistant; KitBox = device/project. Checkout `~/dev/projects/kitbox` on Omarchy. No old conversation required.

## Start the next thread here

> Read this file and [Outcome Briefs](../2026-12-14-outcome-briefs.md). Confirm the working tree and baseline first. Focus on §0–1 only: prove a deliberate two-line outcome for one turn using a virtual serial port. Show me what would appear and what you actually verified. Leave the physical board, running bridge, Hermes and existing preview unchanged. Stop before a live integration. Work directly unless I ask for delegation.

## Evidence and limits

- Waveshare ESP32-S3-Touch-LCD-4B, 480 × 480. Original dotted wave when muted; local tap for 16-band FFT, no recording, streaming or remote activation. Matt verified physical response, not calibration, stop latency, power cycling or fault recovery. Confirm mute counters before further audio work. Version opens diagnostics. Seen is a receipt, never approval.
- [Deployment & rollback](../../DEPLOYMENT.md): two matching offline builds, app-only readback, USB linked. Local recovery copies accepted. Keep backups private. No further flash, reset, serial takeover, mic recording, Wi-Fi, installs or publishing implied. No root AGENTS.md without separate approval.
- [LAN dashboard](http://192.168.7.40:18404/) · [presence](http://192.168.7.40:18404/presence) · [spectrum preview](http://192.168.7.40:18404/panel). Native Node, not Podman; Podman is the isolated SDK. LAN served matching preview and linked USB at handoff. Recheck live. Use an external browser; embedded preview may block JS. `/panel` is synthetic, automatic, not a mic stream. Keep the enclosure and one interaction per iteration. No levels selector, tool timeline expansion or new dashboard.
- The bridge reads one paired session. A new chat can leave the board following the old thread. Never silently rebind or print session identifiers. Check metadata only. No need to restart for virtual tests. `server.mjs` does not yet supply `briefFor`; KB2 parsing/receipts exist, exercised on a PTY, not verified as real physical summaries. Plain “Reply ready” is not proof of success.
- Run `git status -sb`, `git log -2 --oneline`, `make test`; see [lab setup](../../PANEL-LAB-0.2.md) for `make test-lab` (old walkthrough superseded). Inspect staged and unstaged changes; preserve Matt’s edits. [Checklist](../../TASKS.md) is authoritative; [spec](../../SPECIFICATION.md), [history](../../CHANGELOG.md), [mic plan](../2026-12-14-local-mic-waveform.md) for detail. Voice, wireless, Hermes profiles and routing are deferred.
