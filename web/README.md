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

While Talk is in [hot-reload dev mode](#talk-hot-reload-dev-mode), follow [Freeze a release](#freeze-a-release) instead. Run `--apply` only after release-specific approval and between calls. The command uses the already-tested `apps/client/dist` and does not build anything. The restart loads the installed unit's existing server output, so don't use this workflow to publish unreviewed server changes. Dry run is the default and leaves the running service and files unchanged. It verifies the current release and reports the candidate ID. Apply makes a private backup of `preview.env`, publishes a fingerprinted client snapshot, atomically changes only `KITBOX_WEB_ASSETS_DIR`, and restarts only Talk. It checks that anonymous requests are denied, the served HTML and referenced JS/CSS match the snapshot, and live mode and Hermes presence are available without starting a call.

If restart or verification fails, the command exits unsuccessfully and attempts to restore and verify the previous release. If recovery can't be verified, inspect `systemctl --user status kitbox-web-preview.service` and the private backup before taking further action. The command never removes old snapshots. For a separately approved manual rollback, set `KITBOX_WEB_ASSETS_DIR` to the previous snapshot's `client` directory, restart Talk and verify the release. A workspace build alone does not change served client assets.

The owner defined and attached `hermes` and `talk` as Tailscale Services with HTTPS endpoints on 443 and added their auto-approvers for `tag:hermes`. These are the attachment commands if the mappings ever need recreating:

```sh
sudo tailscale serve --service=svc:hermes --https=443 http://127.0.0.1:9120
sudo tailscale serve --service=svc:talk --https=443 http://127.0.0.1:17117
tailscale serve get-config --all
```

The owner confirmed Talk was reachable over the tailnet before the persistent unit was installed. The enabled unit, local response and both Serve mappings were verified after installation. Full reboot and post-reboot access remain to be checked. Verify both Hermes and Talk from an authorized tailnet client before retiring the original Hermes device mapping. Talk now serves the approved live GPT-Live pilot through its existing HTTPS Service. Real conversation qualification awaits the owner's call.

The Hermes gateway uses `webapp.public_url` in `~/.hermes/config.yaml` to validate the browser-facing hostname and origin. Set it to your Hermes HTTPS origin and restart `hermes-gateway.service` after changing the HTTPS name. A check of `/login?next=%2F` must return the HTML login page (HTTP 200). Checking the root redirect alone can miss a Host rejection on the login route.

## Talk hot-reload dev mode

Since 2026-12-21 the owner's Talk origin serves the working tree with hot reload instead of a release snapshot, so client edits show up on every device right away. The owner chose speed over a stable release and relies on Git history to go back. The drop-in [`deploy/talk-dev.conf`](deploy/talk-dev.conf), installed as `~/.config/systemd/user/kitbox-web-preview.service.d/talk-dev.conf`, runs [`scripts/talk-dev.mjs`](scripts/talk-dev.mjs), which starts three processes under the same unit and private environment:

- Vite with [`vite.talk-dev.config.ts`](apps/client/vite.talk-dev.config.ts) on `127.0.0.1:17117`, the port Tailscale serve forwards. It requires the owner's Tailscale identity for every page and source request, allows `microphone=(self)` and sends its hot-reload socket over `wss` on port 443.
- Fastify in `--live --dev-client` mode under `tsx watch` on loopback `127.0.0.1:17119`. Vite proxies `/api` and `/events` to it, and Fastify still checks Host, Origin and the owner identity. A server edit restarts it, which ends any active call.
- `tsc -w` for `@kitbox/shared`, so shared edits reach both of them.

A client edit usually updates in place. Edits that force a full reload also end the call. This mode serves unminified source without the release build's checks. `pnpm deploy:talk` checks that Talk is running `--live --assets`, so it refuses to run in dev mode instead of publishing a snapshot that would never be served.

### Freeze a release

Use this when you want a minified, verified snapshot that you can roll back to. Do it between calls, because each restart ends any active call.

1. From `web/`, build and test the exact tree. Release mode runs the compiled server from `apps/server/dist`, which dev mode never rebuilds, so skipping the build would restore an old server.

   ```sh
   pnpm typecheck && pnpm test && pnpm build && pnpm test:e2e
   ```

2. Leave dev mode. Talk then serves the previous release snapshot and the freshly built server.

   ```sh
   rm ~/.config/systemd/user/kitbox-web-preview.service.d/talk-dev.conf
   systemctl --user daemon-reload && systemctl --user restart kitbox-web-preview.service
   ```

3. Publish the new build as a snapshot with the [release command above](#tailscale-preview-service). The dry run verifies the running release and reports the candidate. Apply backs up the configuration, keeps the previous snapshot for rollback, restarts Talk and checks the result.

   ```sh
   pnpm deploy:talk --dry-run
   pnpm deploy:talk --apply
   ```

4. Record the release ID and rollback snapshot in the [deployment history](../docs/DEPLOYMENT.md).

5. To resume hot reload, reinstall the drop-in and restart Talk. The snapshot stays on disk.

   ```sh
   cp deploy/talk-dev.conf ~/.config/systemd/user/kitbox-web-preview.service.d/talk-dev.conf
   systemctl --user daemon-reload && systemctl --user restart kitbox-web-preview.service
   ```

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

During a call, the panel's **Conversation** tab shows the text of that call: recognized speech, generated voice words, Kit's written replies and notices. A new row never starts with a space or with punctuation alone. After End the call's view stays in the panel, marked **Ended call** with its time, until you go **Back to conversations**. The latest call alone is also kept in this browser's IndexedDB ([last-call.ts](apps/client/src/last-call.ts), owner decision 2026-12-21), so it shows again as a pinned **Last call** row at the top of Conversations, even after a reload. It is replaced by the next call that says anything, removed by **Clear call** or **Clear site data**, and discarded after 30 days or if it fails validation. A copy is saved when each Kit request settles, so a discarded tab still leaves an **Interrupted call**. It holds only what the view showed (bounded rows, capped step labels and earlier chat text), with request identifiers replaced by local placeholders. It is never sent to the server, logged, cached by a service worker or put in presence. A request still running at End reads "Still working when the call ended · result in Hermes Web": Talk can't tell how it finished. Simulation fills it with synthetic rows when you delegate a fixture task. To release without it, build with `VITE_KITBOX_CONVERSATION_LOG=0`; nothing is then shown or kept.

During a live call a thin **Handoff to Kit** bar sits under the call text. It shows roughly how full the window of talk sent with a Kit request is: the newest 100 fragments, then Hermes's newest 6,000 characters of the labelled text, whichever is nearer its limit (`handoffLimits` in [live-voice.ts](apps/client/src/live-voice.ts); the same helper builds the context that is sent). It turns amber with "Getting full" above 75% and red with "Full — older talk is being dropped" above 90%. It stays full rather than emptying, because the window rolls. No percentage is shown or announced. It measures only Talk's handoff, not the voice model's own memory, and it says nothing about what Kit actually kept. Simulated calls don't show it. The ended view keeps its last value.

## Screen layout

Everything above Start and End describes Hermes; the voice has its own line below the button.

- **Above the button (Hermes).** While this call's request runs, the headline is **Kit is working · 0:42**. Under it is **Started at 9:41 PM**, then a green accent line with the current step and counts, such as **Now: Search notes · 3 tool calls · 1 helper**. The accent is empty when Hermes reports no steps, and shows **50+ tool calls** once the step cap is reached. When the request finishes, the headline reads **Kit finished** over **Finished at 9:43 PM · Took 2:40 minutes** (or **Took 23 seconds**) for at most 20 seconds. The next request replaces it at once, and so does profile presence reporting work more than 3 seconds after the finish (presence lags Talk's own result). **Kit's request failed** and **Request cancelled** show **Stopped at … · Took …** with the accent in amber, and stay until the next request or End. Failures add "Check Hermes Web for details". Without a request of this call, the headline is profile presence as before (Standing by, Working, Reply ready, unknown), with counts and connection detail below. The accent line keeps its height when empty, so the button never moves.
- **Below the button (voice).** Allow mic, Connecting, Listening, Thinking, Speaking or Interrupted, plus a brief **Reply generated** cue. It is shown only during a call, or as Reconnecting while Talk's control connection is down. While a request runs, "Thinking" reads "Listening". "Live mic" and "You can keep talking." are gone; the button's state and colour already say the mic is live.
- **Times** are Eastern (`America/New_York`, `hermesTimeZone` in [presence-labels.ts](packages/shared/src/presence-labels.ts)) on every device, with no zone printed. This also applies to the Observed time, the conversation list and Raycast.
- **Announcements.** The presence status region holds only the words ("Kit is working", "Kit finished"), never the ticking clock, start time or steps.
- **Lost call.** If the call is lost while a request runs, the error adds "Kit was still working; check Hermes Web for the result." End does not cancel the request (see [below](#how-the-voice-and-hermes-work-together)).

## Panels: Tools and the side panel

Talk has two panels, and both can be open at once, so you can watch Kit's tool calls during a live call. Each has a toggle in a fixed cluster at the page's upper-right corner: **Settings** (gear), **Tools** (terminal icon) and the side panel (panel icon). The Talk | Chat | Status switch is centred on the page from 600 px. None of these move when either panel opens or closes, and the gear sits at the same spot on Status (a browser test compares their boxes for every open/closed combination at 1470×956, 1180×820, 1133×744, 1440×900, 900×900 and 744×1133).

- **From 900 px.** The side panel is a full-height right column (`clamp(320px, 34vw, 440px)`, never reaching the centred switch). The Tools terminal spans the bottom of the stage column, so it is full width when the side panel is closed. The stage fits the presence lines and Start / End into what's left: its contents size from the stage's own height (container query units), and below 400 px of stage height the eyebrow and Observed time drop out first.
- **600–899 px, at least 700 px tall** (iPad mini or iPad Air in portrait). Stage, then Tools, then the side panel, all visible at once.
- **Phones** (narrower than 600 px, or under 900 × 700). Tools and the side panel share one bottom sheet with **Tools | Conversations** (or **Conversation** in a call) tabs, and Start / End stays above it. Each toggle opens the sheet on its tab and closes it from there. A call switches the sheet to its text. On landscape phones the sheet is the right half.
- **Defaults and memory.** Until you choose, each panel is open if it fitted when the page loaded: the side panel from 900 px, Tools anywhere but a phone. Your choices and the terminal's height are kept per device in `localStorage` under `kitbox.layout.v1` ([layout.ts](apps/client/src/layout.ts)), with bad values falling back field by field. Escape closes the side panel or sheet and returns focus to its toggle. The tabs follow the ARIA tab pattern.
- **Resizing.** Drag the terminal's top edge, or focus it (**Resize Tools**) and use the arrow or Page keys. It never takes the room the stage needs.

**Tools** is a running log of what Kit was seen doing from this tab, newest at the bottom, in Eastern time ([activity.ts](apps/client/src/activity.ts), [terminal-panel.tsx](apps/client/src/components/terminal-panel.tsx)). It replaces the old Activity tab and reads like the Status step lists: a source chip and the chat's title when a chat starts, then one line per tool call with a status mark, a category glyph and colour, the full label in monospace (wrapped, never cut), and a duration bar scaled to that chat's slowest step. A running call has a blue edge and a ticking timer, and **settles in place** to done or failed. Helpers, a waiting approval or question (gold), and the chat's outcome with its duration and step count appear in the same stream. When steps of different chats interleave, a quiet line names whose steps follow. It also records presence changes ("Hermes: Working") and voice call start and end.

- Steps come from the [Hermes session feed](#status-page) for every chat (Discord, Hermes Web, cron and Talk's own delegated work). Talk's own `live-activity` step frames are used only while the feed is silent (for example `KITBOX_HERMES_SESSION_FEED=0`), so nothing is listed twice. The Conversation tab's Work row is unchanged.
- A step the feed stops describing, or that was running when the control link dropped, reads **unknown**, never done. A wait that ends is marked as ended, not as approved.
- Kept in memory (at most 500 lines) until the tab reloads or closes; it survives End. **Clear** empties it for good: earlier lines don't come back with the next feed update. It holds chat titles, sources, models and step labels on the owner's page only, never spoken words, replies or chat text, and nothing in it is stored, logged or sent anywhere. Every label renders as plain text. Nothing in it is a live region; the presence area announces state.

## Work notes

During a call, Hermes work reads like an agent log in the call text. Each Hermes request gets one grouped row: **Kit is working · m:ss** with its steps open by default (while it runs and after it finishes) and a **Hide steps** / **Show steps** button (`aria-expanded`); a row you close stays closed as new steps arrive. Step labels stay inert plain text, capped at 50. Then a short outcome line that stays in the log, such as **Worked 1:12 · 5 steps · done** (or failed or cancelled). Hermes's reply stays its own Kit row. The same request drives the area above the button ([Screen layout](#screen-layout)) and, while the session feed is silent, the [Tools terminal](#panels-tools-and-the-side-panel). Talk still allows one request per call, so a second request gets "still working". Between "Kit is working" and the first step, the green line shows a plain placeholder that rotates every three seconds (Warming up, Making moves, Preparing chaos, Taking a short breath, Realizing the possibilities). None names a step, and the line keeps its height, so the button never moves. It disappears with the first step.

- Display only. The status above the button is cleared on End; the row stays in the ended call's view and in the kept last call (see [Presence wording and call text](#presence-wording-and-call-text)); the Tools lines stay until the tab closes. A request's start and finish times come from the browser clock.
- `live-start` carries opt-in `activity: true`. For the admitted request only (session, admission and generation as for results) the server maps `tool.start/complete` and `subagent.start/complete` to `live-activity {requestId, kind, label, phase}`. The label is Hermes's `labels[0].text`, else a plain tool name matching `[a-z0-9_.-]{1,64}`, else "a tool", and "Helper agent" for sub-agents. Labels are stripped of control characters and cut to 60 characters. Arguments, previews, context, results, summaries, reasoning and `message.interim` are never read. At most 50 steps per request; repeats of the same step within 500 ms collapse. Events that arrive before the submit receipt are held (up to 32) and replayed for the matching admission only.
- Without `activity` (build with `VITE_KITBOX_WORK_NOTES=0`) the row and status still show times and the outcome, without steps. Speech frames and delegation context are identical either way, tested in [transcript.test.ts](apps/client/src/transcript.test.ts).
- While the request runs, the voice label "Thinking" reads "Listening", because the voice is not waiting on Hermes. The wording lives in [work-view.ts](apps/client/src/work-view.ts) and [profile-view.ts](apps/client/src/profile-view.ts). The status keeps its own bounded summary of the request in the call state, so it works with the call text turned off. Activity never travels through presence, logs, storage or URLs, and no coverage wording appears.
- Live behavior of these Hermes events is unverified until the owner's call.

## Conversations

While idle, the side panel (**Conversations**) lists local Hermes chats, most recent first: title, then last activity in gray, a **Talk** tag where Hermes reports Talk's client label, and **In use** (disabled) while a chat is running. The list is read each time the panel opens.

Choosing a chat opens it for reading in the panel, without a call or confirmation. It shows a back arrow, the title and time, and recent Hermes text. The big button then reads **Continue this conversation**, with "Continues “title”" below it, and continues that chat by voice. **Back to conversations** (the arrow, or the button at the end of the text) returns to the full list, and the big button reads **New conversation** again. After a continued call ends, the chat stays open and is read again from Hermes, so you can review what was saved and continue again or go back. Work steps are not kept by Hermes for Talk, so a chat read later shows conversation text only. A chat that is in use, has expired or cannot be read says so and never starts a call.

- `GET /api/conversations?cursor=` is owner-gated like every route, `Cache-Control: no-store`, and returns at most 20 rows of `{handle, title, lastActiveAt, running, fromTalk}` ([schemas](packages/shared/src/index.ts)). The live adapter in [conversations.ts](apps/server/src/conversations.ts) runs `session.list` (stored, picker) on a short gateway connection that skips the voice subscription check. It keeps sources `local`, `gui`, `desktop`, `cli` and `tui` with at least one message, drops Discord and other messaging lanes, cron, hidden and archived chats, and never forwards `preview`, `last_reply`, locations or IDs. Untitled chats read "Untitled conversation".
- Handles are random 128-bit values held in memory for 10 minutes (at most 500), bound to the profile. Reading a chat leaves its handle usable; continuing uses a handle once. Hermes cursors stay on the host behind a handle too. An unknown, used or expired handle is refused.
- `GET /api/conversations/:handle` reads one chat without a call ([readConversation](apps/server/src/conversations.ts)). It is owner-gated and `no-store`, and shares the list's limit of two concurrent reads. It runs `session.resume` on a short non-voice connection (Hermes mounts it read-only; an ended chat stays ended until a turn is admitted), takes user and assistant text only (at most 20 messages of 4,000 characters, as for `live-history`), and always sends `session.detach`. A busy chat (running, pending work or open prompts) gives 409, an unknown or expired handle 410, and other failures 503. The reply is `{messages, handle, continueHandle}`: a fresh handle to read again and a single-use one to continue. Nothing read is logged. Live behavior is unverified.
- `live-start` with `resume` runs `session.resume`. A running chat, pending work, open prompts, not-found or refused chats end the call with `resume_unavailable` ("That conversation can't be continued here. Open it in Hermes Web."). Talk never falls back to a new chat or restarts on its own. The voice model gets Hermes desktop's history shape: user and assistant text only, newest 24 messages, 6,000 characters, 1,200 each. Tool rows are skipped. The client gets `live-history` (at most 20 messages of 4,000 characters), shown as "Earlier in this chat · from Hermes" above "This call" in the call text and kept with the ended call. End sends `session.detach` with the snapshot's `subscription_id`.
- A fresh call creates its Hermes chat on the first delegated request, with `client: {name: 'kitbox-talk', kind: 'webapp'}`, so a call with no request leaves no empty chat. Hermes saves voice talk only when it is delegated, so the panel says other voice talk is not saved.
- Simulation serves 24 synthetic chats (one running, one untitled) and continues them through the fixture `start` message with `resume`.

## Chat page

`/chat` is for typed, turn-based work with Kit. The [plan](../docs/plans/2026-12-27-text-chat.md) has the design, the live findings behind it and the open checks.

- **Page:** the chat's title opens the picker; below it are the conversation, one status line and the message box. New content is only added at the end, steps settle in fixed-height lines, and the status line's space is always kept, so nothing moves while you read or type. From 1100 px wide the Tools terminal can open beside the chat.
- **Talk and Chat:** a call blocks Chat in the same tab, as it does Status; a new tab still works. **Open in Chat** appears when you read a chat in Talk's Conversations panel. A chat in a voice call refuses typed messages.
- **Sources:** KitBox, Hermes Web, desktop, terminal and Discord chats are listed. Discord chats are read-only.
- **Questions and approvals:** when Kit waits on you, a card above the status line shows the question or the command, with the time left. Approvals offer what Hermes offers: once, this chat, always (tap twice) or deny. Questions take a choice, several choices, typed text or a skip. The card stays until Hermes confirms. A command too long to show whole can only be denied here. Voice calls and the panel never approve. [Plan](../docs/plans/2026-12-27-chat-prompts-and-inbox.md). Not yet seen with the real Hermes.
- **Dictation:** the mic button records into the message box and never sends. Audio is saved in the browser as it records, sent in passages to the [transcription service](../services/transcribe/README.md) on the same host, and kept there with its text and timing until deleted. Leaving Chat stops recording. The owner's service uses `~/.local/state/kitbox-dictation` and `127.0.0.1:17121`; `KITBOX_DICTATION_DIR` and `KITBOX_TRANSCRIBE_URL` override them. Simulation answers with fixture words. [Plan and open checks](../docs/plans/2026-12-27-long-dictation.md#built-so-far).
- **Limits:** the newest 100 messages, and 100,000 characters in one message. A longer draft goes in numbered parts, one per Send.
- **Context meter:** tokens used, window size, percent and times summarized, as Hermes reports them for this chat. It shows nothing until Hermes sends the figures. Only these numbers are passed to the page.
- **Working phrases:** after 5 seconds of plain "Working…", the status line shows nonsense from [phrases.ts](apps/client/src/chat/phrases.ts), changing every 8 seconds and reshuffled each time the list runs out. Only the plain working stage does this; screen readers still hear "Kit is working". On a phone the phrase sits above the running step, inside the same 44px.
- **Server:** [text-chat.ts](apps/server/src/text-chat.ts) keeps each open chat's transcript and connects to Hermes only to open, list, send, and while Kit works. Leaving the page never cancels a request. After a lost connection it replays missed events, or asks Hermes how the request ended.
- **Messages:** the `chat-*` schemas in [chat.ts](packages/shared/src/chat.ts) travel on the owner's `/events` socket, only to a page that opened that chat. A retry reuses the message's ID, so it can't send twice.
- **Routes:** `GET /api/chat/conversations?cursor=` lists up to 50 chats a page. `GET /api/chat/ref/:handle` turns a handle from Talk's list into a chat reference. Both are owner-gated and `no-store`.
- **References:** a chat's reference is its Hermes ID encrypted with a key derived from the deployment token. It survives restarts. Changing the token invalidates saved references, and the page then opens a new chat.
- **Kept in the browser:** drafts (the newest 20), a message Hermes hasn't confirmed, and which chat was open, all in `localStorage` under `kitbox.chat.v1`.
- **Logs:** stages, outcomes and times only.
- **Simulation** uses a [scripted Hermes](apps/server/src/chat-fixture.ts) through the same server code. Words in a message choose the script: `parallel`, `long`, `slow`, `ask` (add `several` for multiple choice), `approve`, `hurry` (a short deadline), `fail` or `unsafe`.

## Status page

`/status` shows what Kit is doing, for an always-on screen (the 11″ iPad Air in landscape is the main target). It never shows conversation text, never asks for the microphone, and has no approve, dismiss or steer buttons. Talk stays at `/`.

- **Switching pages.** Every page shares a header with a **Talk | Chat | Status** switch (44 px targets) and a **Settings** gear. They share one control socket and one presence state, so switching pages keeps them. During a call, Chat and Status are marked disabled with a description such as "End the call to open Status", because changing pages would end the call. Clicking it shows that hint and keeps the call. A modified click (Ctrl or ⌘) or a middle click still opens the page in a new tab.
- **Themes.** There are four themes, which are full layouts built on one view model: **Bento** (default, fits any screen), **Flight log** (dense run log), **Swimlanes** (parallel work over time) and **Workbench** (a VS Code-style workspace in blue-omarchy colours: the state is the H1 of a live document, the minimap is today and the status bar turns gold for Needs you; with presence alone it shows the presence facts and the work spans the page saw). Observatory was retired on 2026-12-22 because Bento's step list covers it; a device that had chosen it falls back to Bento. Each theme is its own chunk, so a device loads only the theme it shows, and Talk loads none. Headline, finish cue, staleness and day boundaries come from shared helpers in [status/model.ts](apps/client/src/status/model.ts). They use the shared presence words, so every theme agrees with Talk and Raycast. Shared pieces are in [components/status/parts.tsx](apps/client/src/components/status/parts.tsx), and the themes and their CSS are in [status/themes/](apps/client/src/status/themes/).
- **Settings** open in the shared side-panel slot: the right column from 900 px, a bottom sheet below that. On Talk they replace the side panel's content until the gear is pressed again, the panel closes or a call starts. The first section is **Status page**. It has four theme cards and **Keep screen awake** (Wake Lock, on by default; it holds a lock only while Status is open and visible, and shows its state: on, waiting for the page to be visible, declined, or unsupported). Changes apply at once. Settings are kept per device in `localStorage` under `kitbox.settings.v1`, never in a cookie. Each field is validated with zod and falls back on its own: an unknown or corrupt theme becomes Bento. Other open tabs follow changes. A Home Screen web app keeps its own storage, separate from the Safari tab, so each remembers its own theme. Safari may also clear the stored choice after 7 days without a visit, and the page then falls back to Bento. The store is [settings.ts](apps/client/src/settings.ts).
- **`?theme=<id>`** shows a theme for one load without saving it, for bookmarks and comparisons. Picking a theme in Settings saves it and removes the parameter.
- **Live data: the Hermes session feed** ([hermes-sessions.ts](apps/server/src/hermes-sessions.ts)). Status is for the work you aren't watching (Discord, Hermes Web, cron), so the Talk server reads Kit's Hermes session database (`$KITBOX_HERMES_PROFILE_HOME/state.db`) **read-only**. Hermes writes each tool call there before running it, so a step shows within about half a second of starting.
  - **No change to Hermes.** No code, config, plugin or restart. If a Hermes update renames the columns this reader uses, it stops, logs one line, and Status falls back to presence alone. It never writes, and each poll (every 0.5 s, only while an owner `/status` or Talk socket is open) is one short query, so Hermes's WAL checkpoints aren't held up. `KITBOX_HERMES_SESSION_FEED=0` turns it off.
  - **What it sends**, as `hermes-status` on the owner-authenticated `/events` socket only (never presence, never the log): each running turn with its step labels ("Read ~/dev/notes.md", "Run sleep 10", "Search the web: ramen", at most 60 characters), category, start and end, failed steps (an `error` field or a non-zero exit code), the chat's title, source (Discord, Hermes Web, cron; Talk's and desktop chats share Hermes's `local` source and show none), model and helpers (helper sessions, by their titles); turns that ended in the last 20 s; the last ended turn; and today's ended turns (Eastern, at most 300). Conversation text, tool results and Hermes ids never leave SQLite: the queries select only roles, times, tool names, an error flag and a few label inputs, each cut short.
  - **Outcomes** come from Hermes's own records: a final reply is finished, `interrupted` is interrupted, a failed turn is failed. An open turn is not claimed as running once presence has been quiet for 15 s since its last row, or after 30 minutes without one, and then no outcome is claimed either.
  - **Not in the database:** approval and clarify prompts. "Needs you" still comes from presence. The plan allowance (5-hour and weekly) still needs S3.
  - The client shifts the times by the difference between the server's `now` and its own clock. With the feed, every theme uses its richest layout (steps, chats, helpers, today), without the plan meters. If presence is stale or unknown, the headline stays unknown whatever the feed says.
- **Presence alone (tier 0)**, when the feed is unavailable, still fills the screen with what this page itself saw, since it began watching (never "today": the page cannot see earlier): turns seen (rises of the active count, so a sub-second turn can be missed), busy time, the longest stretch (presence cannot separate overlapping turns, so it is a stretch, not a turn), the last finish and how long it took, the most at once, and a chart of the active count over time with unwatched time hatched. Every theme lays these out for 1470×956 and 1180×820. The tracker is in memory, so a reload starts again. A finish shows for at most 20 seconds from when the page first saw it, and fresh work replaces it at once. Unobserved, disconnected or stale presence (no observed snapshot for 5 seconds) is shown as unknown, never as idle. A module with no data is hidden, and the grid closes up. Nothing names what is missing, and there is no coverage wording anywhere.
- **Fixtures (simulation only).** `/status?scenario=<id>` plays the status lab's scenarios from the simulation server ([status-fixtures.ts](apps/server/src/status-fixtures.ts), `GET /api/status/fixture`): `tour`, `parallel`, `attention`, `failure`, `interrupt`, `stale` and `quiet`. Add `&tier=0|1|2` for presence only, bridge fields or owner-channel fields (default 2), `&at=<seconds>` to hold one moment, and `&live=1` (with tier 2) to play tier 2 as the session feed delivers it: real labels, titles and helpers, but no plan allowance or context %. The fixture clock reads 4:12 PM Eastern so there is a day of history. The route does not exist alongside live presence or voice, and the client asks for it only when presence comes from the simulation. The page header then says **Simulated data**. Tier 1 shows category captions ("Running a tool"); tier 2 shows real labels, as the session feed does.
- **Not yet.** The page switch is in place, but there is no web manifest yet, so the planned `/status` shortcut waits for the PWA milestone. The session feed replaces S2 (bridge fields), so S2 is not planned. The Codex plan allowance still needs S3; see the [themes plan](../docs/plans/2026-12-21-status-themes-implementation.md).
- **Tests.** [model.test.ts](apps/client/src/status/model.test.ts), [settings.test.ts](apps/client/src/settings.test.ts), [nav.test.ts](apps/client/src/nav.test.ts) and [status-fixtures.test.ts](apps/server/src/status-fixtures.test.ts) cover the rules. [status.spec.ts](tests/status.spec.ts) runs every theme × scenario across the plan's size matrix: 1180×820, 1180×750, 1376×1032, 1728×1000, 1000×700, 820×1180, 393×852, 899/900 px, and 590×410 at 2× as a stand-in for 200% zoom. It checks for no horizontal scroll and no page scroll at the iPad and laptop sizes. It also covers hidden modules per tier, the Tier 0 facts and chart, a session-feed turn (steps, title, helpers) in every theme, live presence, settings persistence and override, Wake Lock, the in-call guard and lazy loading. Set `STATUS_SHOTS=<dir>` to save screenshots.

The dev-only [status lab](../docs/plans/2026-12-21-presence-dashboard.md#lab) stays until S3 is done. It is never part of the build.

## How the voice and Hermes work together

A call runs two models side by side. GPT-Live talks with you. Hermes does the work in the real chat. They run at the same time, and talking with GPT-Live never pauses Hermes. Talk allows one Hermes request per call at a time.

### Voice handoff context limit

**Important:** GPT-Live signals a delegation and Talk sends the latest recognized request with recent transcript text from both speakers. Talk retains at most 100 transcript fragments and sends up to 12,000 JavaScript string units of context. Hermes then retains only the newest 6,000 characters of that context. The fragment limit can leave much less. There is no automatic summary of earlier talk or warning when context falls out of the handoff window. Existing Hermes chat history is separate and available to the agent under its normal context management.

Keep discussions short and ask Kit to record important ideas while they are fresh, checking that the saved chat or note contains the details. Use Hermes text chat, including dictation, for longer, detailed exchanges. Hermes also defaults to reduced reasoning effort for voice delegations (`auxiliary.voice_chat.reasoning_effort: none`) and asks for concise spoken replies. The [deferred voice delegation context plan](../docs/plans/2026-12-20-voice-delegation-context.md) records the source evidence and questions for future planning.

While a request is running, Talk checks each thing you say ([`finishUtterance`](apps/client/src/live-voice.ts)):

| You say | What happens |
| --- | --- |
| An exact cancel phrase ("cancel", "stop that") | The running request is cancelled. |
| Something starting with a steer word: "actually", "instead", "also", "wait", "use", "change", "make that", "correction", "no" | Hermes receives it as steering for the running request. The work does not pause; Hermes applies the correction when it can. |
| Anything else | Only GPT-Live responds. If it tries to hand Hermes a new request, Kit says it is still working and the new request is dropped. |

**Example.** You brainstorm, then ask Kit to save the ideas as a note in your Obsidian vault, which takes about 30 seconds. While Hermes writes, you keep talking. Your new ideas go to GPT-Live only. They are not added to the note and not saved in the Hermes chat. A later "update the note with what we just discussed" can pick up ideas that remain in the [bounded transcript window](#voice-handoff-context-limit). To add an idea to the note being written, start with "Also add…" or "Actually include…". The result is read out at the next pause, not over you.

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

Call status and Hermes profile presence are independent. The headline under **Hermes presence** is always Hermes; setup and call phases (Allow mic, Connecting, Listening, Speaking) show on the voice line under the button. Completed profile activity doesn't require dismissal. The setup rings turn in opposite directions unless reduced motion is enabled; pressing the button still cancels setup. Wait for **Listening** under the button before speaking. The turquoise wave follows local input; the separate reddish-orange wave follows browser reply loudness while local playback is unmuted. **Reply generated** is a brief cue for a provider response when there is no measured playback yet, not proof of sound. Neither the wave nor the cue proves sound came out of the selected speaker.

Routine diagnostic details are not displayed on the main screen. Setup, connection and playback failures still show there, as does a warning if the first-response timeout finds no measured reply audio. Absence of speech, a delegated request or audio during ordinary silence is not a failure.

The Talk service emits bounded JSON voice lifecycle events to its standard output (normally the user service journal). The browser also reports each call milestone (peer and data channel connected, session started, speech recognized, output track connected, response generated, audio detected, no audio after a response, request sent or completed, provider error, playback unavailable and connection lost) as an allowlisted `live-report` message, logged as `event: "client"` with a `client_event` value. Each milestone is sent once per call except request progress. `no_audio_after_response` means the provider produced a reply but browser samples had not crossed the diagnostic threshold six seconds later; compare it with `audio_detected`. That diagnostic threshold is evaluated before the local output gain and may miss quiet audio. Only an allowlisted event, stage, elapsed time and sanitized failure category are included. No audio, transcripts, chat content, SDP, raw errors, credentials, addresses or identifiers are logged by this instrumentation. At most 40 nonterminal events plus failure and end are emitted per call. Journal retention is controlled by the host. Existing Hermes and service logs are separate and may contain private information; review locally before sharing anything.

After an approved release, inspect the service journal locally during an explicitly started short test. Check Vivaldi's site/tab audio permissions and macOS output selection separately from another browser, then try an innocuous request and note whether speech was recognized, Hermes accepted a task and sound was heard. Check the intended fresh chat privately if needed, without copying its content or identifiers. A second browser can help isolate a client-specific issue. End the call after testing. Do not share browser network exports, raw WebRTC diagnostics or private logs.
