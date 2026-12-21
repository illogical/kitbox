# KitBox Web

An isolated conversation harness for Kit on the host. Development uses fictional chats and synthetic permission, input, delegation and speech events. The explicit live mode uses the authenticated Hermes GPT-Live adapter. Both bind to loopback by default. The existing Panel Lab and USB bridge run independently.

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

The browser suite starts its own loopback app on ports 15173 and 15407. The Playwright browsers require compatible host libraries. Tests use fixtures and never request a real call. Set `PLAYWRIGHT_BROWSERS_PATH` if using a separate browser cache. The suite covers the device matrix in both orientations, 320 px and the 899/900 px panel edge.

To check the built assets with the explicit fixture server:

```sh
pnpm build
pnpm start --simulate --assets
```

Open `http://127.0.0.1:17117`. Running `pnpm start` alone fails closed. Select `--simulate` for fixtures or `--live --assets` with the private configuration below. The PWA manifest, offline behavior, private HTTPS service and physical device qualification belong to subsequent milestones.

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

If lingering is disabled, `loginctl enable-linger "$USER"` enables boot startup (local authorization may be required). To stop the preview and disable its startup, use `systemctl --user disable --now kitbox-web-preview.service`.

For a client-only release on the existing live host, use the [Talk deploy command](scripts/deploy-talk.mjs) from `web/`:

```sh
pnpm deploy:talk --dry-run
pnpm deploy:talk --apply
```

Run `--apply` only after release-specific approval and between calls. The command uses the already-tested `apps/client/dist` and does not build anything. The restart loads the installed unit's existing server output, so don't use this workflow to publish unreviewed server changes. Dry run is the default and leaves the running service and files unchanged. It verifies the current release and reports the candidate ID. Apply makes a private backup of `preview.env`, publishes a fingerprinted client snapshot, atomically changes only `KITBOX_WEB_ASSETS_DIR`, and restarts only Talk. It checks that anonymous requests are denied, the served HTML and referenced JS/CSS match the snapshot, and live mode and Hermes presence are available without starting a call.

If restart or verification fails, the command exits unsuccessfully and attempts to restore and verify the previous release. If recovery can't be verified, inspect `systemctl --user status kitbox-web-preview.service` and the private backup before taking further action. The command never removes old snapshots. For a separately approved manual rollback, set `KITBOX_WEB_ASSETS_DIR` to the previous snapshot's `client` directory, restart Talk and verify the release. A workspace build alone does not change served client assets.

The owner defined and attached `hermes` and `talk` as Tailscale Services with HTTPS endpoints on 443 and added their auto-approvers for `tag:hermes`. These are the attachment commands if the mappings ever need recreating:

```sh
sudo tailscale serve --service=svc:hermes --https=443 http://127.0.0.1:9120
sudo tailscale serve --service=svc:talk --https=443 http://127.0.0.1:17117
tailscale serve get-config --all
```

The owner confirmed Talk was reachable over the tailnet before the persistent unit was installed. The enabled unit, local response and both Serve mappings were verified after installation. Full reboot and post-reboot access remain to be checked. Verify both Hermes and Talk from an authorized tailnet client before retiring the original Hermes device mapping. Talk now serves the approved live GPT-Live pilot through its existing HTTPS Service. Real conversation qualification awaits the owner's call.

The Hermes gateway uses `webapp.public_url` in `~/.hermes/config.yaml` to validate the browser-facing hostname and origin. Set it to your Hermes HTTPS origin and restart `hermes-gateway.service` after changing the HTTPS name. A check of `/login?next=%2F` must return the HTML login page (HTTP 200). Checking the root redirect alone can miss a Host rejection on the login route.

## Live presence preview

See the [presence plan](../docs/plans/2026-12-18-web-presence.md). The existing simulation service may be explicitly configured to read actual Kit profile presence from the bridge. Add both values to its private environment after verifying the listener and owner login.

```sh
KITBOX_PRESENCE_BRIDGE_URL=http://<host-ip>:18404/presence
KITBOX_LAN_SUBNET=<private-subnet>/24
KITBOX_TAILSCALE_OWNER=<owner-login>
```

Replace the placeholders with actual values in the private service environment. A loopback bridge URL does not need `KITBOX_LAN_SUBNET`; a LAN bridge must be in that explicitly configured private /24. Live presence requires the exact configured Tailscale HTTPS origin, built assets and a loopback backend. The owner login must match the trusted Serve user identity on every request and upgrade. Tagged devices lack that identity. Missing or wrong identity receives 403. Keep the actual login out of Git. The host's local processes are trusted by this loopback proxy architecture. To return to the wholly fictional preview, remove the presence variables from the private environment and restart only the preview service. Unset them for fixture development and testing.

The live poller reads the bridge once per second with a one-second deadline and a 16 KiB body limit. Every snapshot contains only the approved coarse display fields. Missing or malformed data clears presence, and the client expires missed updates after five seconds. The UI labels simulated voice independently. The owner-only HTTPS simulation preview can enable local microphone feedback with `KITBOX_LOCAL_METER=1` in the private environment. Remove that variable too when reverting to fixture mode.

Start requests browser audio for the local wave. End, backgrounding, control disconnect, input loss or failed setup release the track. The Web Audio analyser samples 1024 values and maps RMS from −48 to −12 dBFS to wave movement. Lower levels settle into stillness. Samples and levels stay in the browser. The analyser has no playback path or recorder. Voice responses are fixtures. Automated tests substitute generated tones.

## Presence wording and call text

Talk and the Raycast extension take their presence words from [packages/shared/src/presence-labels.ts](packages/shared/src/presence-labels.ts). Change wording there.

During a call, **Show Conversation** opens the text of that call: recognized speech, generated voice words, Kit's written replies and notices. It starts collapsed, lives only in the page's memory and is erased when the call ends. It is never written to storage, logs or presence. Simulation fills it with synthetic rows when you delegate a fixture task. To release without it, build with `VITE_KITBOX_CONVERSATION_LOG=0`.

## Work notes

During a call, Hermes work reads like an agent log in the call text. Each Hermes request gets one grouped row: **Kit is working · m:ss** with collapsed steps while it runs, then a short outcome line that stays in the log, such as **Worked 1:12 · 5 steps · done** (or failed or cancelled). Hermes's reply stays its own Kit row. The status above Start and End shows the voice and the work separately: the call state ("Listening") as the headline and a line below it, "Kit is working · 0:42 · You can keep talking." The line sits outside the live region, so only the start and the finish are announced. Talk still allows one request per call, so a second request gets "still working".

- Display only. Nothing is persisted, and the row and status are erased on End. A request's start and finish times come from the browser clock.
- `live-start` carries opt-in `activity: true`. For the admitted request only (session, admission and generation as for results) the server maps `tool.start/complete` and `subagent.start/complete` to `live-activity {requestId, kind, label, phase}`. The label is Hermes's `labels[0].text`, else a plain tool name matching `[a-z0-9_.-]{1,64}`, else "a tool", and "Helper agent" for sub-agents. Labels are stripped of control characters and cut to 60 characters. Arguments, previews, context, results, summaries, reasoning and `message.interim` are never read. At most 50 steps per request; repeats of the same step within 500 ms collapse. Events that arrive before the submit receipt are held (up to 32) and replayed for the matching admission only.
- Without `activity` (build with `VITE_KITBOX_WORK_NOTES=0`) the row and status still show times and the outcome, without steps. Speech frames and delegation context are identical either way, tested in [transcript.test.ts](apps/client/src/transcript.test.ts).
- While the request runs, the voice label "Thinking" reads "Listening", because the voice is not waiting on Hermes. The wording lives in [work-view.ts](apps/client/src/work-view.ts) and [profile-view.ts](apps/client/src/profile-view.ts). Activity never travels through presence, logs, storage or URLs, and no coverage wording appears.
- Live behavior of these Hermes events is unverified until the owner's call.

## Conversations

While idle, **Conversations** opens the shared panel slot (right column at 900 px and wider, bottom sheet below) with local Hermes chats, most recent first: title, then last activity in gray, a **Talk** tag where Hermes reports Talk's client label, and **In use** (disabled) while a chat is running. Choosing one asks for confirmation; **Continue by voice** then starts a call in that chat. **New conversation** stays a fresh chat.

- `GET /api/conversations?cursor=` is owner-gated like every route, `Cache-Control: no-store`, and returns at most 20 rows of `{handle, title, lastActiveAt, running, fromTalk}` ([schemas](packages/shared/src/index.ts)). The live adapter in [conversations.ts](apps/server/src/conversations.ts) runs `session.list` (stored, picker) on a short gateway connection that skips the voice subscription check. It keeps sources `local`, `gui`, `desktop`, `cli` and `tui` with at least one message, drops Discord and other messaging lanes, cron, hidden and archived chats, and never forwards `preview`, `last_reply`, locations or IDs. Untitled chats read "Untitled conversation".
- Handles are random 128-bit values held in memory for 10 minutes (at most 500), bound to the profile and usable once. Hermes cursors stay on the host behind a handle too. An unknown, used or expired handle is refused.
- `live-start` with `resume` runs `session.resume`. A running chat, pending work, open prompts, not-found or refused chats end the call with `resume_unavailable` ("That conversation can't be continued here. Open it in Hermes Web."). Talk never falls back to a new chat or restarts on its own. The voice model gets Hermes desktop's history shape: user and assistant text only, newest 24 messages, 6,000 characters, 1,200 each. Tool rows are skipped. The client gets `live-history` (at most 20 messages of 4,000 characters), shown as "Earlier in this chat · from Hermes" above "This call" in the call text and erased on End. End sends `session.detach` with the snapshot's `subscription_id`.
- A fresh call creates its Hermes chat on the first delegated request, with `client: {name: 'kitbox-talk', kind: 'webapp'}`, so a call with no request leaves no empty chat. Hermes saves voice talk only when it is delegated, so the panel says other voice talk is not saved.
- Simulation serves 24 synthetic chats (one running, one untitled) and continues them through the fixture `start` message with `resume`.

## How the voice and Hermes work together

A call runs two models side by side. GPT-Live talks with you. Hermes does the work in the real chat. They run at the same time, and talking with GPT-Live never pauses Hermes. Talk allows one Hermes request per call at a time.

While a request is running, Talk checks each thing you say ([`finishUtterance`](apps/client/src/live-voice.ts)):

| You say | What happens |
| --- | --- |
| An exact cancel phrase ("cancel", "stop that") | The running request is cancelled. |
| Something starting with a steer word: "actually", "instead", "also", "wait", "use", "change", "make that", "correction", "no" | Hermes receives it as steering for the running request. The work does not pause; Hermes applies the correction when it can. |
| Anything else | Only GPT-Live responds. If it tries to hand Hermes a new request, Kit says it is still working and the new request is dropped. |

**Example.** You brainstorm, then ask Kit to save the ideas as a note in your Obsidian vault, which takes about 30 seconds. While Hermes writes, you keep talking. Your new ideas go to GPT-Live only. They are not added to the note and not saved in the Hermes chat. GPT-Live includes up to 12,000 characters of recent talk with your next request, so a later "update the note with what we just discussed" can pick them up. To add an idea to the note being written, start with "Also add…" or "Actually include…". The result is read out at the next pause, not over you.

**Known gaps.** Steering is chosen by the first word, so "Also, about lunch…" steers the running work and a real refinement without a steer word does not. Requests made during work are dropped rather than queued. Hermes can queue a second request; the [background work plan](../docs/plans/2026-12-20-conversation-continuity-and-background-work.md) covers both.

**Ending a call during work.** End does not cancel a running request. It releases the voice and closes Talk's connection to Hermes; the work continues in the Hermes chat and its reply is saved there. To see it, open the chat in Hermes Web or continue it from **Conversations** once it no longer shows **In use**. Profile presence still shows Working, then a brief completion cue or a retained failure notice, but without naming the chat. Telling you which chat finished is planned separately (see the plan's "Later" section). Whether Hermes always completes a turn after the gateway socket closes has not been verified live.

**Several chats at once.** Each **New conversation** gets its own Hermes chat, so work started in a later call runs in parallel with work left running from an earlier one. It does not wait for it. Hermes queues requests only within one chat, and Talk cannot add to a busy chat: **Continue** refuses a chat marked **In use**. Today nothing is queued anywhere through Talk. Profile presence counts active work but never names chats. Parallel runs of two Talk-started chats have not been verified live.

## Hermes live voice

Follow the [voice plan](../docs/plans/2026-12-18-web-voice.md). The live adapter follows the installed Hermes checkout `364f6582025`. It uses the ChatGPT subscription GPT-Live engine (`gpt-live-1.1-codex` at that revision) and the subscription's `frameless_bidi` WebRTC wire protocol. Hermes owns provider authentication and model selection. The browser captures audio only after Start, sends it directly via WebRTC, and reuses the stream for the local wave. Talk binds one Hermes chat (new on the first request, or a continued one) and one active admission to each call; provider transcripts and results travel only across the live call path. Presence remains a coarse independent feed.

### Private credential and profile

Hermes documents [deployment session token authentication](https://hermesagent.com/docs/user-guide/features/webapp-auth#deployment-session-token). The owner selected this supported service-to-service mechanism over Hermes native-app sign-in, which binds renewable sessions to an interactive account. A deployment token grants full gateway access to its holder and is rotated manually. KitBox restricts its use to the configured Kit profile and exposes only the call operations to the Tailscale owner. Hermes' single-owner mapping treats the deployment and password logins as the same host owner for session authority. The profile's ordinary tools, skills, models, memory and approval policy apply.

Keep the token outside Git. Generate a fresh token only if the private file does not already exist, from the host account that runs both services:

```sh
install -d -m 0700 ~/.config/kitbox-web
python3 - <<'PYTOKEN'
import os, secrets
from pathlib import Path
path = Path.home() / ".config/kitbox-web/hermes-token"
with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as file:
    file.write(secrets.token_urlsafe(32) + "\n")
PYTOKEN
```

Never print or paste the token into commands, tracked files or logs. The exclusive create refuses an existing file. Configure the Hermes gateway user service with a private drop-in containing the file reference:

```ini
[Service]
Environment=HERMES_DASHBOARD_SESSION_TOKEN=file:%h/.config/kitbox-web/hermes-token
```

Keep its current password sign-in configured. After the approved gateway restart, verify the existing Hermes Web login and authenticated status from the host using the deployment token. The gateway registers the session-token provider when configured. Talk never transmits the token to the browser. To rotate, replace the file privately and restart both services with approval. Remove the drop-in and restart Hermes to revoke this credential if retiring Talk.

Create a separate owner-only `~/.config/kitbox-web/live.env` file with these settings, substituting the actual Hermes HTTPS origin and verified profile home. Keep the existing HTTPS owner and bridge settings in `preview.env`, including `KITBOX_LAN_SUBNET` for a LAN bridge.

```dotenv
KITBOX_HERMES_ORIGIN=https://hermes.<tailnet>.ts.net
KITBOX_HERMES_PORT=9120
KITBOX_HERMES_PROFILE=default
KITBOX_HERMES_PROFILE_HOME=<absolute-Kit-profile-home>
KITBOX_HERMES_TOKEN_FILE=<absolute-path-to-private-token-file>
```

Use the exact observed Kit profile name and canonical profile home. Live startup rejects absent configuration, insecure origin or an overly permissive token file. The server connects only to the local gateway on loopback, using the configured Hermes HTTPS Host/Origin for the gateway's boundary checks. It obtains a one-use profile-scoped ticket with the deployment bearer, requires canonical `gateway.ready` and checks `runtime.describe` against the configured profile home. Every start rechecks the subscription-only GPT-Live status. The browser receives the SDP answer and greeting, with no token or session identifier.

### Live candidate and release

Build from `web/` with `pnpm build`. For initial activation, copy the tested client into a fresh private release directory under `~/.local/share/kitbox-web/releases/` and set `KITBOX_WEB_ASSETS_DIR` in `preview.env` to its `client` directory. For an approved live release install the [live-mode drop-in](deploy/kitbox-web-live.conf) under `~/.config/systemd/user/kitbox-web-preview.service.d/live.conf`, then reload the user manager and restart Talk. It loads the private live environment in addition to the preview environment and runs the built server with `--live --assets`. Keep the existing Talk Tailscale service and its loopback backend. The server refuses live startup without the private owner, HTTPS origin, assets and presence configuration. Back up the installed unit, environment and gateway drop-in privately before changes. Review active Hermes work before a gateway restart. Roll back activation by removing only the live-mode drop-in, restoring any modified preview environment, reloading the user manager and restarting Talk. Remove the gateway credential drop-in only if the integration is being retired.

Start creates a fresh canonical Hermes session. Voice and conversation context are shared with ChatGPT via Hermes. WebRTC input stays live during reply playback. Client-targeted delegation events are paired with settled spoken words and submitted to Hermes with `surface: voice-live`. Steer and cancel target the active admission. The full response remains in its Hermes chat and a bounded portion is offered to the live voice for playback. Approval and clarification notices direct the owner to Hermes Web. End stops media and detaches the gateway socket; admitted work can continue. No raw audio, SDP or copied chat history is persisted by Talk.

Automated tests use fixture media, fake gateway responses and synthetic transcripts. Live entitlement, actual audio, natural interruption, approval delivery and the physical device matrix require an authorized owner call. Record those separately from automated checks.

### Diagnosing a quiet call

Call status and Hermes profile presence are independent. The same headline shows **Ready**, setup and call phases under **Hermes presence**. When the profile is **Working** during a call, the call phase stays visible on the supporting line. Completed profile activity doesn't require dismissal. The setup rings turn in opposite directions unless reduced motion is enabled; pressing the button still cancels setup. Wait for **Listening** with **Live mic** before speaking. The turquoise wave follows local input; the separate reddish-orange wave follows browser reply loudness while local playback is unmuted. **Reply generated** is a brief cue for a provider response when there is no measured playback yet, not proof of sound. Neither the wave nor the cue proves sound came out of the selected speaker.

Routine diagnostic details are not displayed on the main screen. Setup, connection and playback failures still show there, as does a warning if the first-response timeout finds no measured reply audio. Absence of speech, a delegated request or audio during ordinary silence is not a failure.

The Talk service emits bounded JSON voice lifecycle events to its standard output (normally the user service journal). The browser also reports each call milestone (peer and data channel connected, session started, speech recognized, output track connected, response generated, audio detected, no audio after a response, request sent or completed, provider error, playback unavailable and connection lost) as an allowlisted `live-report` message, logged as `event: "client"` with a `client_event` value. Each milestone is sent once per call except request progress. `no_audio_after_response` means the provider produced a reply but browser samples had not crossed the diagnostic threshold six seconds later; compare it with `audio_detected`. That diagnostic threshold is evaluated before the local output gain and may miss quiet audio. Only an allowlisted event, stage, elapsed time and sanitized failure category are included. No audio, transcripts, chat content, SDP, raw errors, credentials, addresses or identifiers are logged by this instrumentation. At most 40 nonterminal events plus failure and end are emitted per call. Journal retention is controlled by the host. Existing Hermes and service logs are separate and may contain private information; review locally before sharing anything.

After an approved release, inspect the service journal locally during an explicitly started short test. Check Vivaldi's site/tab audio permissions and macOS output selection separately from another browser, then try an innocuous request and note whether speech was recognized, Hermes accepted a task and sound was heard. Check the intended fresh chat privately if needed, without copying its content or identifiers. A second browser can help isolate a client-specific issue. End the call after testing. Do not share browser network exports, raw WebRTC diagnostics or private logs.
