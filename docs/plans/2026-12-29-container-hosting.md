# Container hosting for KitBox Web

**Status:** optional fixture container prepared 2026-12-29. No switch is scheduled. Live Talk stays on the host as the `kitbox-web-preview.service` user unit, behind the `svc:talk` Tailscale Service on port 17117.

## Decision

Support rootless Podman as an option. Docker is installed too, but membership of the `docker` group is root-equivalent. A virtual machine adds obstacles without a current need. Tailscale, Hermes, the panel bridge, serial access and the transcription service stay on the host.

Built so far: [Containerfile and instructions](../../web/deploy/container/README.md), simulation mode only, port 17122.

## What live mode in a container still needs

- **Networking:** host networking. The server binds `127.0.0.1`, accepts live requests only from `127.0.0.1`, and calls Hermes on 9120 and transcription on 17121 over loopback. The panel bridge is reached on its LAN address. This leaves little network isolation.
- **Private files:** the Hermes token (mode 600, owned by the service user) and read-only access to `state.db` with its WAL files, using `--userns=keep-id`. Mounting all of `~/.hermes` would expose unrelated secrets, so settle a narrower mount and test that SQLite can read through it.
- **Dictation:** a private persistent directory for `~/.local/state/kitbox-dictation`.
- **Configuration:** the values now in `preview.env` and `live.env`, kept outside the image.
- **Release workflow:** Talk currently hot-reloads the working tree. A container needs a build, replace and rollback procedure, and each replacement ends an active call.
- **Service:** a Podman Quadlet user unit, with rollback to the current systemd unit.

## Before any switch

Get the owner's approval. Compare the container with the host service on Talk, Chat and Status, including a real call and dictation.
