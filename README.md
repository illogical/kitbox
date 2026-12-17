# KitBox

**KitBox** is the device and project. **Kit** is the assistant’s nickname, a nod to KITT from *Knight Rider* and the joy of building things from a kit. Hermes is the agent on Omarchy. The Waveshare ESP32-S3-Touch-LCD-4B will be its portable touchscreen, speaker and microphone, not a separate assistant.

**[Open the KitBox panel](http://192.168.7.40:18404/)** · [How to try it](docs/PANEL-LAB-0.2.md) · [Recovery review](docs/RECOVERY-REVIEW.md)

**Today:** a 480 × 480 browser preview and a compile-only sandbox helper. The physical panel still runs its original software. No Wi-Fi password or microphone access is needed.

## Try it on Omarchy

From this directory with Node.js 26 (tested), no npm install:

```sh
node --test test.mjs
node server.mjs
```

Build the browser bundle with `make panel-lab` using the [Panel Lab setup](docs/PANEL-LAB-0.2.md). The server loads it at startup and serves the same panel at `/` and `/panel`. If [the preview](http://127.0.0.1:18404/) is running, reload the server after rebuilding to serve the new bundle.

Choose **Live** to follow the configured Hermes observer or **Replay** to try simulated activity. **Details** shows connection and tracking status. The panel mic button uses generated samples in the browser. Select **Enable browser sound** to hear the device cues, and tap the panel version to find **Mute sound** in Settings.

For another PC on the trusted home LAN, run `node server.mjs 192.168.7.40` alongside or instead of loopback, then open http://192.168.7.40:18404/ from that PC. This opt-in listener accepts only 192.168.7.x clients and serves the preview and its status feeds without authentication. Stop with Ctrl+C. Host firewall rules still apply.

## Hermes presence (Node 26)

Follow the [observer setup guide](integrations/hermes/README.md#enable-live-presence-on-another-hermes-agent) to connect a Hermes profile to KitBox through plugin hooks and a private local socket. With no provider configured, the preview runs diagnostics and Replay only. KitBox no longer reads Hermes' SQLite database; launchers that used SQLite must migrate to the observer.

**Standing by** means no observed work to show, not proof that Hermes is idle. **Tracking limited** in Details means known work is shown, but not every route or turn is necessarily observed. See the [rollout](docs/plans/2026-12-15-hermes-profile-observer.md) for qualification status.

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
