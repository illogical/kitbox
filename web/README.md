# KitBox Web · first coding milestone

An isolated conversation harness for Kit on Blue-Omarchy. Development uses fictional chats and synthetic permission, input, delegation and speech events. It binds to loopback and has no Hermes or media-provider adapter. The existing Panel Lab and USB bridge run independently.

## Development

Tested with Node 26.13.1 and pnpm 10.30.3. Install the pinned pnpm version if unavailable. From `web/`:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` and `/events` to Fastify on `127.0.0.1:18407`. Set `KITBOX_CLIENT_PORT` and `KITBOX_WEB_PORT` to override the two ports. Use the exact loopback origin. The simulation checks Host and write/socket Origin and rejects browser microphone permissions. No real microphone API is called. Fictional chat data and call reservations exist only in memory.

Choose a chat or create one, start a conversation, delegate the fixture task, interrupt the synthetic speaking state and end. Profile presence shows the separate observer activity, including work continuing after hangup. The fixture controls also exercise denied or delayed permission and subscription quota refusal. Closing the control connection releases the reservation and synthetic input. Reconnecting refreshes the view and requires a new Start action.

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

Open `http://127.0.0.1:18407`. Running `pnpm start` alone exits with a failure until the live authenticated Hermes adapter exists. The PWA manifest, offline behavior, private HTTPS service and physical device qualification belong to subsequent milestones.

## Hermes investigation · 2026-12-18

Installed CLI reports Hermes Agent `v1.0.2+1608.g07ff4c2` (checkout `07ff4c21706bff404d6de7fc4d7b8bdd932e4e21`), matching the voice research baseline. `hermes-gateway.service` and `kitbox-profile-device.service` reported active/running. The bridge listener was `192.168.7.40:18404` and no TCP listener was found on 18407 at the time of the check. The running gateway's loaded build and its client authorization have yet to be verified.

Source inspection confirmed these integration paths:

- `POST /api/webapp/socket-ticket?socket=gateway&profile=…` issues a single-use, 30-second socket ticket scoped to the authenticated caller and profile, redeemable on `/api/ws`. The desktop protocol supports `session.list`, `session.create` and `session.resume`. A new server-side adapter must obtain a scoped authorized login and demonstrate Kit-only access before enabling live calls.
- `GET /api/audio/voice-live/status?profile=…` returns selected mode and engine access status, including `auth`, `source`, availability and credential-existence flags. Require subscription-only GPT-Live with the ChatGPT subscription source.
- `POST /api/audio/voice-live/session?profile=…` takes the engine, byte-exact SDP and selected chat history. Hermes creates the provider session. Preserve subscription refusal and quota errors without fallback. The desktop voice implementation uses an `oai-events` channel and delegates work to the canonical chat protocol.

The actual authenticated route, selected runtime profile, entitlement, session scoping, WebRTC and turn operations remain unverified. The next step is a consented live proof using the [voice plan](../docs/plans/2026-12-18-web-voice.md). The full responsive UI follows that proof, per the [stack plan](../docs/plans/2026-12-18-web-stack.md).
