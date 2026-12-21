# KitBox for Raycast

A private, locally installed Raycast extension for Mac. **Kit Presence** shows a dated observation in Root Search, **Kit Status** opens a detailed native view, and **Open Talk** opens KitBox Talk in the default browser. Opening Talk leaves Start under the user's control.

**Planned · 2026-12-21** ([plan](../../../docs/plans/2026-12-21-raycast-conversations.md), not implemented): **Search Hermes Chats** lists, searches and reads chats; give it a Raycast alias such as `hermes` so `hermes <term>` searches titles on the Talk server. Each chat gets **Open in Talk** (the chat opens with Continue ready) and **Open in Hermes Web** (a Talk redirect, so the chat ID and Hermes address never reach the extension). **Talk to Kit** opens a fresh conversation with Start focused. Raycast never starts a call. Once this ships, owner-authenticated views will show chat titles and text, kept in view state only: no cache, clipboard, widget or logs. The widget stays presence-only. The Mac companion is paused.

## Architecture

The three entry points use the extension's private Talk origin preference. The widget and status view share formatting, expiry and HTTP logic in `src/lib/`, including the existing strict `@kitbox/shared` presence schema. Raycast hooks, actions and views use the native SDK. The workspace builds Talk separately, and the extension's explicit build packages the shared validator for Raycast.

Live mode makes a bounded GET to the existing owner-protected `/api/presence` route over private HTTPS via Tailscale Serve. It uses normal system certificate checks, omits credentials, refuses redirects, requires HTTP 200 and JSON, limits the decoded response to 8 KiB and aborts after two seconds. The existing Talk owner checks govern access. No gateway token, conversation content, browser session cookies or identity headers are needed by this extension.

The API reports observed profile activity, feed availability, observer connection and coverage independently. Coverage metadata stays internal and does not produce UI warnings or badges. Standing by means no work was observed in that sample. A failed request, lost observer or expired observation shows Presence unavailable. The endpoint has no observer timestamp, so the displayed observation time is the Mac's local receipt time for an available, meaningful observation. The status view retains that time in memory through an outage and shows the last valid HTTP response separately. A visible widget checks every three seconds through the same bounded observer as Kit Status, expires observations after five seconds and completes loading on all paths. Raycast stops the widget shortly after it is hidden. Hidden background runs finish after their first complete render. Raycast may retain its dated render between executions, with a one-minute requested refresh interval while hidden. If a new widget invocation fails before obtaining a sample, its last observation is unknown. The open status view polls every three seconds, expires observations after five seconds and stops automatic requests on 401/403 until manually refreshed. No observations or responses are stored by the extension across executions.

The widget uses [Widget.Stats](https://developers.raycast.com/api-reference/widget#widget.stats) with one item: a bold current status above a smaller gray Last observed timestamp. Kit Status uses a large native Markdown activity heading, bold task counts and actionable failure context. The sidebar keeps only observation time and source; Connection Details in the action panel shows feed, observer and last response separately. Widget sizing, actual refresh timing, action handling and accessibility require Mac qualification.

## Prerequisites

- macOS with a current Raycast release supporting extension widgets (introduced in [Raycast 2.16](https://www.raycast.com/changelog/macos/2-16)). Use Raycast Free, without activating a trial.
- The full private KitBox source tree, Node 26.13.1 and pnpm 10.30.3. The manifest pins Raycast SDK 2.18.1 and compatible React and TypeScript.
- For live mode, Tailscale signed in as the authorized owner and access to the existing private Talk HTTPS origin in a normal browser. For fixture mode, a local copy of the Talk simulation if testing the launcher.

Raycast's [pricing](https://www.raycast.com/pricing) lists the launcher and extensions in Free. Local extension widget eligibility on the actual Mac remains to be tested. If unavailable, use Kit Status and Open Talk independently. The extension has no paid API or Raycast AI dependency.

## Local development and installation on Mac

Copy the private source tree including these uncommitted implementation files and the workspace lockfile to the Mac. Open Raycast once, then from the repository's `web/` directory run:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm --filter kitbox-raycast lint:mac
pnpm --filter kitbox-raycast build:mac
pnpm --filter kitbox-raycast dev
```

The last command builds the shared package and runs Raycast's local development loader. Search for **Kit Status** in Root Search. The extension remains local after stopping the development process with Ctrl+C. Restart the development command to load subsequent edits. The compiled distribution is in `apps/raycast/dist/`. Local development installation works independently of Store publishing. The manifest uses a local placeholder author. The Store-oriented `ray lint` requires a real Raycast handle and its public schema requires MIT licensing. The private project has no declared license, so the local manifest leaves licensing unassigned. The CLI distribution build accepts this manifest. All other fields passed the downloaded public schema check. The `lint:mac` script runs Raycast's official ESLint config and Prettier locally.

On Linux the strict typecheck and fixture tests use the same source files. The Raycast CLI can build all three entry points using a temporary configuration directory:

```sh
XDG_CONFIG_HOME="$(mktemp -d)" pnpm --filter kitbox-raycast build:mac
```

The build alone does not demonstrate Raycast rendering or command execution.

## Configure the private Talk origin

1. Open Raycast Settings → Extensions → KitBox.
2. Turn off **Use demo data**.
3. Enter the exact existing private Talk HTTPS origin in **Private Talk Origin**. Copy the origin from the address bar of the working Talk page. Use the standard HTTPS port and omit paths, credentials, query strings and fragments.
4. Run **Kit Status**. Check that the source is Hermes and compare the activity and observer status to Talk. If the view asks to check access, confirm that the Mac is signed into Tailscale as the configured owner and can open Talk directly.

The origin remains in Raycast preferences. Never put your real origin in the source tree or pass it as a command argument.

## Add the presence widget

1. Run **Manage Widgets** in Raycast.
2. Select **Kit Presence** and click Done. Start at half width and try quarter width.
3. Open Root Search and select the widget with Up Arrow or the mouse. Enter or click opens Talk. Cmd+K opens the action panel with **Check Presence**, which opens a freshly fetched Kit Status view. The view supports Cmd+R for refresh and Connection Details in its action panel.
4. Observe the timestamp on successive Root Search openings, after a wake and while offline. Resize if the status or observation date is clipped. Check VoiceOver and keyboard navigation.

See the [Widgets manual](https://manual.raycast.com/widgets) for managing and resizing cards.

## Assign the Open Talk shortcut

In Raycast Settings → Extensions, select the **Open Talk** command and record a global hotkey of your choice. You may also use the command action panel to record a hotkey and assign an alias such as `kit`. Test the hotkey from another application and confirm it opens Talk's Ready page without requesting microphone permission or starting a call. See the [hotkey manual](https://manual.raycast.com/command-aliases-and-hotkeys).

## Switch between demo and live development

1. Run the local development loader as above.
2. In Settings → Extensions → KitBox, turn on **Use demo data**. The widget and view show **Demo · Working**, partially connected observers and two synthetic active tasks. No presence network request occurs.
3. To exercise opening Talk in demo mode, run `pnpm dev` from `web/` in another terminal. The demo launcher opens `http://127.0.0.1:5173/`, the local browser simulation. It never opens the configured live origin while demo is selected.
4. To try other synthetic labels on the Mac, edit `src/lib/fixture.ts` during development and restore the sample afterward. Automated tests cover all state labels and failure paths.
5. Turn off the demo preference and confirm the live origin before switching to real presence. The fixture setting is accepted only for a Raycast development invocation. Live failures always show a failure state, even if the server returns a fixture payload.

## Troubleshooting and qualification

| Symptom | Check |
| --- | --- |
| KitBox missing | Check Raycast version and the development loader output. Build from the full workspace so the shared schema resolves. |
| Kit Presence missing | Verify Manage Widgets, current Raycast version, and use on the Free account without a trial. Kit Status provides the same read-only data. |
| Configure Talk origin | Use the extension preference and a valid private HTTPS root. |
| Check Talk access | Verify the Tailscale owner and existing HTTPS service access. Refresh Kit Status after access is restored. |
| Connection failed / Request timed out | Check Tailscale connectivity and Talk availability. The open status view retries and the widget refreshes on its next execution. |
| Invalid presence response | Confirm Talk is the intended service with its existing presence route and strict JSON schema. An unexpected redirect, fixture payload or invalid response never becomes an activity claim. |
| Presence unavailable | Inspect feed and observer connection in Kit Status. A working Talk page alone does not prove the observer is connected. |
| Old widget timestamp | Open Check Presence for a fresh status. Widget scheduling and cache behavior depend on Raycast. |

Remaining Mac checks: record OS, Raycast and SDK versions, Free account status, successful local loading and native widget layout at narrow widths. Compare live read-only presence with Talk during working and quiet states. Exercise loss and recovery, wake, owner denial without changing server policy, refresh, both widget actions, keyboard shortcut and no automatic capture. Record observations without private identifiers or content. These are separate from the Linux fixture results.

## Uninstall

Remove Kit Presence in Manage Widgets, clear the Open Talk hotkey and alias in Extensions, then remove the locally installed KitBox extension using its extension settings or command action panel. Stop its development loader if still running. Remove the local source copy if no longer needed. This has no Talk deployment step and requires no host service restart.

## Status design and refresh correction · 2026-12-19

Replaced the diagnostic list with a native Detail view: activity first, bold active task count, compact observation metadata. Connection diagnostics are available through Actions → Connection Details. Native Raycast typography supplies the hierarchy; the extension does not control arbitrary font families or weights.

The widget previously subscribed with continuous polling disabled. It read once even while visible. It now uses the same three-second polling and five-second expiry as Kit Status. The hidden interval remains one minute to limit background process launches. Raycast supports live effects/subscriptions while a widget is visible, then stops hidden widgets after a five-second grace period; its hidden interval starts a fresh snapshot run. See the [official lifecycle](https://developers.raycast.com/widgets/lifecycle.md). No host push endpoint or background socket was added.

Observed on this Mac: the redesigned status page rendered a large Reply ready heading with supporting metadata. In Root Search, the widget observation time advanced by three seconds without reopening the card. This verifies visible polling; a controlled live Working → Reply ready transition, hidden scheduling, sleep and network recovery remain separate qualification checks.

## Parity with Talk

Activity and connection wording comes from `@kitbox/shared`, so Raycast and Talk describe a snapshot identically. Call text stays inside the Talk document; Raycast never receives live call text. The planned conversation commands read stored chats over the owner-authenticated routes only (see above). The earlier `show-conversation` command for the Mac companion is replaced by Open in Talk while the companion is paused.

## UI policy · 2026-12-19

The owner requested that coverage metadata remain internal across every interface, including diagnostics. No coverage warning, substitute limitation text or badge is displayed. The widget uses a single Stats item so status is bold on top and Last observed appears smaller and gray below. Native inspection confirmed this layout and an advancing timestamp. Internal tracking fields and actual offline, stale and unknown handling remain intact.
