# KitBox

**KitBox** is the device and project. **Kit** is the assistant’s nickname, a nod to KITT from *Knight Rider* and the joy of building things from a kit. Hermes is the agent on Omarchy. The Waveshare ESP32-S3-Touch-LCD-4B will be its portable touchscreen, speaker and microphone, not a separate assistant.

**[Open the native Panel Lab](http://192.168.7.40:18404/panel)** · [How to try it](docs/PANEL-LAB-0.2.md) · [Recovery review](docs/RECOVERY-REVIEW.md)

**Today:** a 480 × 480 browser preview and a compile-only sandbox helper. The physical panel still runs its original software. No Wi-Fi password or microphone access is needed.

## Try it on Omarchy

From this directory with Node.js 26 (tested), no npm install:

```sh
node --test test.mjs
node server.mjs
```

If [the preview](http://127.0.0.1:18404/) is already running, use it instead of launching another copy. Stop a foreground run with Ctrl+C. Use **Live → Details** to check the Webapp login redirect and matching serial adapter. These are not sign-in, agent activity or board-health checks. **Working → Show result**, **Question → Acknowledge** and **Offline** are simulations. No action authorizes work. The dot field is artwork, not recorded audio.

For another PC on the trusted home LAN, run `node server.mjs 192.168.7.40` alongside or instead of loopback, then open http://192.168.7.40:18404/ from that PC. This opt-in listener accepts only 192.168.7.x clients and serves the preview and two status booleans without authentication. Stop with Ctrl+C. Host firewall rules still apply.

## Live Presence pilot (Node 26)

From the intended Hermes conversation terminal tool, with the LAN port free:

```sh
KITBOX_SESSION="${HERMES_SESSION_ID:?requires a paired Hermes turn}" node server.mjs 192.168.7.40
```

Uses `$HERMES_HOME/state.db` read-only; no plugin, migration, transcript text, or settings changes. Without pairing, only diagnostics and demos run. One server instance follows one session; re-pair after a new session/profile or ID change. Restart after HTML edits. Stop with Ctrl+C. The LAN listener is unauthenticated: anyone on the permitted subnet can see timing, broad activity labels and host checks. Use loopback instead on untrusted networks.

On the LAN Preview 03, tap the waveform in **Live** for up to six recent tool results, newest first. Times are offsets from the start of the turn, not tool durations. Back or Escape returns to the waveform. The list follows the current turn or most recent reply (15 minutes), with no new history store. The LAN preview runs directly under Node, not Podman.

Select **Live** for actual turn status, **Details** for connection checks. Other tabs are simulations. `/presence` exposes a configured display name (`KITBOX_AGENT`: Kit by default, Developer or Planner), state, timing, generic current/last activity labels and completion counts. The label describes this pairing, not an inferred model. NOW means a tool request in the latest assistant batch has no matching result yet (including queued calls). Brief actions may fall between polls. No tool arguments are selected or sent. Reply ready reports elapsed time from the last user message and number of tool results, not test success. Done is a sample summary only. A fresh lease means a turn is in progress, not that the last tool is still running. After 75s without fresh metadata during work, lease expiry, or read failure, show unknown. Normal assistant stop with no lease shows Reply sent for 15 minutes, not task success or delivery confirmation. This temporary schema adapter was tested on Hermes 07ff4c21706b; verify after upgrades. Prefer supported observer hooks for longer-term integration.

## Hermes observer pilot

The [observer pilot](integrations/hermes/README.md) uses Hermes plugin hooks and a private local socket. Open **Replay Hermes activity** in the bundled [Panel Lab](docs/PANEL-LAB-0.2.md) to try the synthetic feedback. On the panel, tap the version to open Settings and use **Mute sound** to silence its speaker. The pilot needs live hook qualification on each backend before deployment.

## Physical KitBox

[Native display and USB bring-up](docs/PANEL.md) — shared LVGL code tested on a host framebuffer. The [0.2 builds](docs/RECOVERY-REVIEW.md) match. The table matches stock, but neither app slot is free. Deployment is not approved. No SDK or physical access required for host tests.

## Develop

```sh
make test         # Node + Python safety tests and documentation links
make check        # local rootless Podman preflight; no pull
```

See [Build workflow](docs/BUILD.md) for the pinned ESP-IDF image and teardown. Never flash the demo blindly. The board backup belongs outside Git. A temporary serial permission ends on unplug.

## Where to start

- [Current handoff](docs/plans/handoffs/CURRENT.md) · begin a fresh conversation here
- Root `AGENTS.md` is pending protected-file approval. Until then, use the current handoff.
- [Tasks](docs/TASKS.md) · next milestone and backlog
- [Specification](docs/SPECIFICATION.md) · intended behavior and acceptance
- [Brainstorm](docs/BRAINSTORM.md) · options, including the retro design direction
- [Changelog](docs/CHANGELOG.md) · verified progress

Historical rationale lives in the separate AgentVault checkout under `10-Projects/hermes/2026-12-13_hermes-room-panel-handoff.md`. The repo stands alone for development. The checkout is `~/dev/projects/kitbox`.
