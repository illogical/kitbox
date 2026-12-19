# KitBox

**Kit** is the assistant running in Hermes on the Omarchy mini PC. **KitBox** is the project and the Waveshare ESP32-S3-Touch-LCD-4B that displays Kit’s activity. The name nods to KITT from *Knight Rider* and the joy of building things from a kit.

- **Physical display** · Prefer USB-C to the Hermes host for real-time presence. Wi-Fi is optional and [reliability is under investigation](docs/plans/2026-12-18-wifi-diagnostics.md).
- **Panel Lab** · Open your configured LAN preview or [build it locally](docs/PANEL-LAB-0.2.md). It simulates the 480 × 480 panel and needs no microphone permission.
- **KitBox Web, planned** · Choose a Kit chat, start or end a [live voice conversation](docs/plans/2026-12-18-web-voice.md) and see presence in a [responsive dark interface](docs/plans/2026-12-18-web-interface.md) over private Tailscale HTTPS.

## KitBox Web on the host · planned

[Start the web implementation here](docs/plans/2026-12-18-web-stack.md). The installable React app and Fastify service will share the Hermes PC with Panel Lab. A separate systemd service will serve the app privately through Tailscale HTTPS. Your phone, tablet or computer handles the microphone, headset and speaker. No Waveshare connection is required for calls.

## Try Panel Lab on Omarchy

From this directory with Node.js 26 (tested), no npm install:

```sh
node --test test.mjs
node server.mjs
```

Build the browser bundle with `make panel-lab` using the [Panel Lab setup](docs/PANEL-LAB-0.2.md). The server loads it at startup and serves the same panel at `/` and `/panel`. If [the preview](http://127.0.0.1:18404/) is running, reload the server after rebuilding to serve the new bundle.

Choose **Live** to follow the configured Hermes observer or **Replay** to try simulated activity. **Details** shows connection and tracking status. The panel mic button uses generated samples in the browser. Select **Enable browser sound** to hear the device cues, and tap the panel version to find **Mute sound** in Settings.

For another PC on a trusted LAN, put `KITBOX_LAN_SUBNET` and `KITBOX_HOST_IP` in an ignored `.env` file. Set the subnet to the private /24 containing the host, for example `10.42.0.0/24`, and the host IP to the actual local address. Load the file with `set -a; . ./.env; set +a`, then run `node server.mjs "$KITBOX_HOST_IP"` and open that address on port 18404. The unauthenticated preview accepts clients only from the configured subnet. Stop with Ctrl+C. Host firewall rules still apply. Environment files are not loaded automatically.

## Hermes presence (Node 26)

Follow the [observer setup guide](integrations/hermes/README.md#enable-live-presence-on-another-hermes-agent) to connect a Hermes profile to KitBox through plugin hooks and a private local socket. With no provider configured, the preview runs diagnostics and Replay only. KitBox no longer reads Hermes' SQLite database; launchers that used SQLite must migrate to the observer.

**Standing by** means no observed work to show, not proof that Hermes is idle. **Tracking limited** in Details means known work is shown, but not every route or turn is necessarily observed. See the [rollout](docs/plans/2026-12-15-hermes-profile-observer.md) for qualification status.

## Physical KitBox

See [native display and USB bring-up](docs/PANEL.md), [deployment history](docs/DEPLOYMENT.md) and [recovery review](docs/RECOVERY-REVIEW.md). The physical panel has run the profile observer and received the Wi-Fi build. Verify the current bridge owner before accessing serial. Host tests require no board.

## Optional Wi-Fi pairing over USB

Pairing and a TLS connection were observed. The owner later reported recurring drops in another room. USB remains preferred. Pair only with authorization. The panel stores credentials in unencrypted flash. Use hidden prompts and a separate IoT network that can reach the host. Keep the host key registry private.

1. Allow the panel through the PC firewall, limited to its address: `sudo ufw allow from <panel-ip> to <host-ip> port 18406 proto tcp`, replacing the placeholders.
2. After confirming the bridge owns the port, stop that service for pairing: `systemctl --user stop kitbox-profile-device.service`.
3. From this directory run `node firmware/host/pair.mjs /dev/serial/by-id/usb-1a86_USB_Single_Serial_<id>-if00 "$KITBOX_HOST_IP"` and type the Wi-Fi name and password.
4. Wait for the panel to be detected, then tap the version text, then **Wi-Fi**. When the button says **Pairing**, press Enter. The window lasts 120 seconds and lives only in RAM.
5. After "Paired", restart the bridge with `KITBOX_TLS_PORT=18406` and the private `KITBOX_LAN_SUBNET` in its environment. The first active transport keeps control while frames stay fresh. Use power without USB data to isolate Wi-Fi.

The Wi-Fi button reads **Online** only when the panel has an address. A wrong password shows **Bad password** until you pair again. Each pairing creates a new device key in `~/.config/kitbox/devices.json`; failed attempts are marked revoked. Details: [plan](docs/plans/2026-12-15-wifi-portability.md) and [deployment record](docs/DEPLOYMENT.md).

## Develop

```sh
make test         # Node + Python safety tests and documentation links
make check        # local rootless Podman preflight; no pull
```

See [Build workflow](docs/BUILD.md) for the pinned ESP-IDF image and teardown. Never flash the demo blindly. The board backup belongs outside Git. A temporary serial permission ends on unplug.

## Where to start

- [Current handoff](docs/plans/handoffs/CURRENT.md) · begin a fresh conversation here
- [Agent instructions](AGENTS.md) · workflow, testing and hardware boundaries
- [Tasks](docs/TASKS.md) · next milestone and backlog
- [Specification](docs/SPECIFICATION.md) · intended behavior and acceptance
- [Brainstorm](docs/BRAINSTORM.md) · options, including the retro design direction
- [Changelog](docs/CHANGELOG.md) · verified progress

Historical rationale lives in the separate AgentVault checkout under `10-Projects/hermes/2026-12-13_hermes-room-panel-handoff.md`. The repo stands alone for development. The checkout is `~/dev/projects/kitbox`.
