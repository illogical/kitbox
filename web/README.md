# KitBox Web · first coding milestone

An isolated conversation harness for Kit on the host. Development uses fictional chats and synthetic permission, input, delegation and speech events. It binds to loopback by default and has no Hermes or media-provider adapter. The existing Panel Lab and USB bridge run independently.

## Development

Tested with Node 26.13.1 and pnpm 10.30.3. Install the pinned pnpm version if unavailable. From `web/`:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` and `/events` to Fastify on `127.0.0.1:17117`. Set `KITBOX_CLIENT_PORT` and `KITBOX_WEB_PORT` to override the two ports. Use the exact loopback origin. The simulation checks Host and write/socket Origin and rejects browser microphone permissions. No real microphone API is called. Fictional chat data and call reservations exist only in memory.

Tap **New conversation** to start a fresh fictional session. The same button ends the call, including during setup. Open **Simulation** to delegate a fixture task, interrupt synthetic speech or change the next permission response. The client never loads a conversation list. The simulation retains up to 100 chats in memory and evicts the oldest inactive fixture when full. Profile presence shows the separate observer activity, including work continuing after hangup. The fixture controls also exercise denied or delayed permission and subscription quota refusal. Closing the control connection releases the reservation and synthetic input. Reconnecting refreshes the view and requires a new Start action.

## Checks

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium firefox webkit
pnpm test:e2e
```

The browser suite starts its own loopback app on ports 15173 and 15407. The Playwright browsers require compatible host libraries. Tests use fixtures and never request a real call. Set `PLAYWRIGHT_BROWSERS_PATH` if using a separate browser cache.

To check the built assets with the explicit fixture server:

```sh
pnpm build
pnpm start --simulate --assets
```

Open `http://127.0.0.1:17117`. Running `pnpm start` alone exits with a failure until the live authenticated Hermes adapter exists. The PWA manifest, offline behavior, private HTTPS service and physical device qualification belong to subsequent milestones.

## Temporary LAN preview

The built simulation can be served on a specific private IPv4 address. On the host, from `web/`:

```sh
pnpm build
KITBOX_LAN_PREVIEW_IP="$KITBOX_HOST_IP" pnpm start --simulate --assets --lan-preview
```

Set `KITBOX_HOST_IP` in a private environment before running the command, then open that address on port 17117 from another machine on the trusted LAN. Use Ctrl+C to stop a foreground preview. The explicit LAN option requires built fixture assets, a private IPv4 address and simulation mode. Vite development stays on loopback. The HTTP preview has no live Hermes data or microphone access. The owner chose to keep the firewall closed and move to Tailscale Services.

## Tailscale preview service

The host runs the enabled systemd user unit `kitbox-web-preview.service` with the built Talk simulation on `127.0.0.1:17117`. The exact HTTPS origin is in `~/.config/kitbox-web/preview.env`. No LAN firewall rule is required. The unit runs independently of Vite, the desktop session, Hermes and Panel Lab. It restarts after a process failure. The owner’s systemd user manager has lingering enabled and `tailscaled.service` is enabled at boot.

The [service definition](deploy/kitbox-web-preview.service) is installed at `~/.config/systemd/user/kitbox-web-preview.service`. To recreate the configuration on the host from `web/`:

```sh
pnpm install --frozen-lockfile
pnpm build
install -d ~/.config/systemd/user ~/.config/kitbox-web
install -m 0644 deploy/kitbox-web-preview.service ~/.config/systemd/user/kitbox-web-preview.service
# Write KITBOX_HTTPS_PREVIEW_ORIGIN with your actual HTTPS origin to this private file.
touch ~/.config/kitbox-web/preview.env
chmod 0600 ~/.config/kitbox-web/preview.env
systemctl --user daemon-reload
systemctl --user enable --now kitbox-web-preview.service
loginctl show-user "$USER" -p Linger
```

If lingering is disabled, `loginctl enable-linger "$USER"` enables boot startup (local authorization may be required). Restart after a new build with `systemctl --user restart kitbox-web-preview.service`. Check with `systemctl --user status kitbox-web-preview.service` and `journalctl --user -u kitbox-web-preview.service`. To stop the preview and disable its startup, use `systemctl --user disable --now kitbox-web-preview.service`.

The owner defined and attached `hermes` and `talk` as Tailscale Services with HTTPS endpoints on 443 and added their auto-approvers for `tag:hermes`. These are the attachment commands if the mappings ever need recreating:

```sh
sudo tailscale serve --service=svc:hermes --https=443 http://127.0.0.1:9120
sudo tailscale serve --service=svc:talk --https=443 http://127.0.0.1:17117
tailscale serve get-config --all
```

The owner confirmed Talk was reachable over the tailnet before the persistent unit was installed. The enabled unit, local response and both Serve mappings were verified after installation. Full reboot and post-reboot access remain to be checked. Verify both Hermes and Talk from an authorized tailnet client before retiring the original Hermes device mapping. Talk now has real presence and explicit voice simulation. Live conversation with Hermes is a subsequent milestone.

The Hermes gateway uses `webapp.public_url` in `~/.hermes/config.yaml` to validate the browser-facing hostname and origin. Set it to your Hermes HTTPS origin and restart `hermes-gateway.service` after changing the HTTPS name. A check of `/login?next=%2F` must return the HTML login page (HTTP 200). Checking the root redirect alone can miss a Host rejection on the login route.

## Live presence preview

See the [presence plan](../docs/plans/2026-12-18-web-presence.md). The existing simulation service may be explicitly configured to read actual Kit profile presence from the bridge. Add both values to its private environment after verifying the listener and owner login.

```sh
KITBOX_PRESENCE_BRIDGE_URL=http://<host-ip>:18404/presence
KITBOX_LAN_SUBNET=<private-subnet>/24
KITBOX_TAILSCALE_OWNER=<owner-login>
```

Replace the placeholders with actual values in the private service environment. A loopback bridge URL does not need `KITBOX_LAN_SUBNET`; a LAN bridge must be in that explicitly configured private /24. Live presence requires the exact configured Tailscale HTTPS origin, built assets and a loopback backend. The owner login must match the trusted Serve user identity on every request and upgrade. Tagged devices lack that identity. Missing or wrong identity receives 403. Keep the actual login out of Git. The host's local processes are trusted by this loopback proxy architecture. To return to the wholly fictional preview, remove the presence variables from the private environment and restart only the preview service. Unset them for fixture development and testing.

The live poller reads the bridge once per second with a one-second deadline and a 16 KiB body limit. Every snapshot contains only the approved coarse display fields. Missing or malformed data clears presence, and the client expires missed updates after five seconds. The UI labels simulated voice independently. The owner-only HTTPS preview can enable local microphone feedback with `KITBOX_LOCAL_METER=1` in the private environment. Remove that variable too when reverting to fixture mode.

Start requests browser audio for the local wave. End, backgrounding, control disconnect, input loss or failed setup release the track. The Web Audio analyser samples 1024 values and maps RMS from −48 to −12 dBFS to wave movement. Lower levels settle into stillness. Samples and levels stay in the browser. The analyser has no playback path or recorder. Voice responses are fixtures. Automated tests substitute generated tones.

## Hermes investigation · 2026-12-18

Installed CLI reports Hermes Agent `v1.0.2+1608.g07ff4c2` (checkout `07ff4c21706bff404d6de7fc4d7b8bdd932e4e21`), matching the voice research baseline. `hermes-gateway.service` and `kitbox-profile-device.service` reported active/running. The bridge listener was `<host-ip>:18404` and no TCP listener was found on 18407 at the time of the check. The running gateway's loaded build and its client authorization have yet to be verified.

Source inspection confirmed these integration paths:

- `POST /api/webapp/socket-ticket?socket=gateway&profile=…` issues a single-use, 30-second socket ticket scoped to the authenticated caller and profile, redeemable on `/api/ws`. The desktop protocol supports `session.list`, `session.create` and `session.resume`. A new server-side adapter must obtain a scoped authorized login and demonstrate Kit-only access before enabling live calls.
- `GET /api/audio/voice-live/status?profile=…` returns selected mode and engine access status, including `auth`, `source`, availability and credential-existence flags. Require subscription-only GPT-Live with the ChatGPT subscription source.
- `POST /api/audio/voice-live/session?profile=…` takes the engine, byte-exact SDP and selected chat history. Hermes creates the provider session. Preserve subscription refusal and quota errors without fallback. The desktop voice implementation uses an `oai-events` channel and delegates work to the canonical chat protocol.

The actual authenticated route, selected runtime profile, entitlement, session scoping, WebRTC and turn operations remain unverified. The next step is a consented live proof using the [voice plan](../docs/plans/2026-12-18-web-voice.md). The full responsive UI follows that proof, per the [stack plan](../docs/plans/2026-12-18-web-stack.md).
