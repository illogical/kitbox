# Raycast for Mac · extension implementation

Proposed work · 2026-12-19 · Start here for the [one-shortcut experience](2026-12-19-raycast-voice.md). The first change is a working private extension against canned responses. No Mac installation, access tier or SDK version has been verified.

**Owner direction · 2026-12-21:** R3–R4 are paused with the [Mac companion](2026-12-19-raycast-mac-call.md). R5 is replaced by the [Raycast conversations plan](2026-12-21-raycast-conversations.md): search and read chats in Raycast, then **Open in Talk** or **Open in Hermes Web**. **Talk to Kit** opens a fresh conversation with Start focused, and **Show Conversation** becomes Open in Talk.

**Owner UI correction · 2026-12-19:** Coverage fields remain internal. Do not display coverage warnings, substitute limitation copy or badges, including in diagnostics. This supersedes the coverage display requirements in the historical plan below. Status and observation time take priority.

## Delivery order

| Change | What the owner can do | Dependency |
| --- | --- | --- |
| R1 | Put a dated Kit card in Root Search, open a detailed status view and practice opening Talk | Fixtures and a development Mac |
| R2 | See real Kit work and open the private Talk page from a hotkey | R1 and existing owner-only HTTPS access |
| R3 | Start and end a conversation with one key while using other apps | [Mac companion](2026-12-19-raycast-mac-call.md), independent of widget refresh |
| R4 | Choose **Show Conversation** to read the response during a call | [Call text](2026-12-19-web-voice-transcript.md) can ship on the web before R3 |
| R5 | Find a previous conversation, then choose whether to continue by voice | Separate authorization and continuity proof below |

**No additional subscription.** Use [Raycast Free](https://www.raycast.com/pricing) and the existing Hermes voice setup. Exclude Raycast AI, paid integration experiments and trial-only features. No provider setup, new Talk endpoint or firmware change for R1–R4.

Verify local extension loading and the widget on a Mac without an active trial. If the widget requires payment, use the status command. If local extension use requires payment, put presence and Open Talk in the companion menu bar alongside the shortcut. Keep voice and conversation text independent of Raycast.

## R1 · Fixture extension

1. Record macOS, Raycast and SDK versions on the test Mac. Use Create Extension to inspect the current template and license requirements. After dependency approval, scaffold private `web/apps/raycast` with pinned compatible `@raycast/api`, React and TypeScript versions, the workspace lockfile and strict base config. Set macOS as the platform. Verify [widget support](https://www.raycast.com/changelog/macos/2-16) and [entry point conventions](https://developers.raycast.com/information/manifest). Keep signing, account details and real preferences outside Git.
2. Keep policy and formatting in plain TypeScript under `src/lib`. Import [presenceSchema](../../web/packages/shared/src/index.ts) via the workspace package. Test that the Raycast bundler resolves the built package. Split a pure adapter into `web/packages` if platform dependencies prevent Linux tests. Keep SDK imports in view files. No server or browser controller imports.
3. Respect [recursive workspace scripts](../../web/package.json). Use a portable typecheck and pure tests on Linux. Give the Mac explicit scripts for Raycast development, lint and packaging. Keep Raycast CLI, generated declarations and assets out of the Talk production bundle. Check a clean checkout can typecheck without a previous Mac build. [Vitest](../../web/vitest.config.ts) discovers `*.test.ts`. Add coverage there and run a Mac rendering pass separately.
4. Build a fixture entry with injected clock, transport and open function. Use a conspicuous Demo label, a local preview target and no live network. Keep fixture selection out of the release path. A transport failure in production must never show demo data.

| Manifest entry | File under src | Behavior |
| --- | --- | --- |
| Widget `kit-presence` | `widgets/kit-presence.tsx` | [Widget.Status](https://developers.raycast.com/api-reference/widget) with dated snapshot and ActionPanel. Complete loading on success, timeout and malformed data. |
| Command `kit-status`, view | `kit-status.tsx` | List with separate Kit activity, coverage, bridge/feed availability and optional local call rows. Return opens Talk, ⌘R refreshes. |
| Command `open-talk`, no-view | `open-talk.ts` | Open the validated Talk root in the preferred browser. Report launch failure. Never claim audio started. |
| Later `show-conversation`, no-view | `show-conversation.ts` | Ask the companion to reveal the current call privately. Without it, offer Open Talk. Never create a second call to show text. |

Use a personal alias such as `kit` and a user-assigned Open Talk hotkey. Include a setup note for Manage Widgets, resizing, disabling the widget and removing the command binding before assigning the conversation shortcut. The first action on the widget is **Open Talk**, later **Show Conversation** when a local call is known. Put **Check Presence** second. If the SDK cannot refresh the card on demand, open a freshly fetched status view. Keep the menu bar fallback optional for Macs without widgets.

## R2 · Connect one read-only route

- Add one extension-wide preference for the Talk origin. Parse an absolute HTTPS origin, rejecting credentials, paths other than root, query, fragment and unexpected ports. Show the destination host during setup. Use it for both opening and fetching. Do not accept URLs from arguments, deep links or returned data.
- Use a single GET to `/api/presence` through Tailscale Serve. Use system certificate verification, no redirects, a two-second abort and an 8 KiB response cap before parsing. Require HTTP 200, JSON and strict validation. No cookies copied from Talk, identity headers, token, WebSocket, microphone or analytics. [Server owner checks](../../web/apps/server/src/simulation.ts) remain unchanged.
- Render only fixed strings, bounded counts and local check time. Keep `source`, `feed`, `connection`, `tracking` and `state` distinct. Compare the underlying fields against [Talk](../../web/apps/client/src/main.tsx) using shared fixtures. The widget deliberately spells out outcomes and limited coverage that the compact Talk headline can omit. Check for layout clipping and VoiceOver with the narrowest card.

| Observation | Card or view response |
| --- | --- |
| Working, tracking limited | **Kit · Working** with count if useful and **Limited coverage** |
| Finished, interrupted or failed | Separate **Reply ready**, **Interrupted** and **Failed** labels. No outcome inferred from a timer. |
| Quiet or standing by | **No observed activity** |
| Pending, initializing, notice or fixture | Explicit waiting, notice or demo label. No live claim. |
| Missing feed, invalid result, timeout or stale view | **Presence unknown**. Allow retry and Open Talk. |
| 403 | **Check Talk access**. No raw body or automatic identity changes. |

Fetch on widget execution. Begin with a one-minute widget interval, then measure wake, battery cost and how quickly Root Search updates. The [manifest](https://developers.raycast.com/information/manifest#widget-properties) documents a ten-second widget minimum while hidden. Command refresh guidance varies by SDK. Avoid relying on a sub-minute command interval. Always show “Checked HH:mm:ss” and include the date for older observations. The card may be frozen. In the open view poll every three seconds, expire to unknown after five seconds and cancel outstanding work on unload. Ignore superseded requests, including across preference changes and sleep. Stop polling on access denial. Never derive microphone state from these samples.

**Acceptance.** Unit-test all schema states, private URL handling, redirects, large and malformed bodies, out-of-order responses, expiry, cleanup and offline recovery. From `web/` run `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e`. Run extension lint/build on Mac. With approved access compare a real snapshot to Talk, check cold launch, wake, network loss, no idle audio or provider traffic and no credentials in errors. Remove the local extension to roll back. No Talk restart is required.

## R3–R4 · Add only the controls that have been proved

Use the [companion protocol](2026-12-19-raycast-mac-call.md). Display **Mac call unknown** if it is unreachable. Keep an independent presence failure from hiding End. Show a local mic snapshot only with its own check time. Prefer dropping that line over truncating a privacy indicator. The companion supplies continuous status and a private, resizable conversation window. Raycast can focus that window from a second hotkey without moving any speech text into Root Search. Only expose a contextual End if target binding is verified. Leave direct Start out of automation, scheduled commands and AI tools.

## R5 · Continue with Kit, later

**Superseded · 2026-12-21:** steps 1–4 below are replaced by the [Raycast conversations plan](2026-12-21-raycast-conversations.md), which reuses Talk's shipped list, read and continue routes.

Talk's list and resume work (C1–C2 in [conversation continuity](2026-12-20-conversation-continuity-and-background-work.md)) is the foundation. Reuse its opaque selection handle rather than a second history path.

1. Recheck the [fresh-chat requirement](../SPECIFICATION.md) before changing it. In a synthetic Kit profile verify that Hermes can list owner-authorized voice chats, distinguish them from unrelated sessions, attach and seed GPT-Live with supported context. Test what Hermes actually remembers about undelegated speech. A matching title or reopened Web thread is insufficient.
2. Prototype a Raycast List with relative date, duration when known and optional private titles. Page 20 rows at a time. Filter locally without sending search terms. Keep rows in memory while open. No indexing, recents with titles, snippets, transcript search or background synchronization.
3. If supported, design a separate owner-checked history adapter. Keep real IDs on the host. Exchange a short-lived selection handle in memory through an authenticated channel, bind it to owner, profile and intended operation, and recheck authorization on single use. Preserve Talk’s origin checks. If the channel cannot be established, move selection into the companion’s Talk window.
4. Return previews the choice. **Continue by Voice** requires explicit confirmation in the companion. Keep ordinary Start fresh. Reject expired, deleted, wrong-profile, busy and replayed selections without fallback. Prove recall of a synthetic prior fact, isolation from a second chat and approvals in Hermes. Otherwise ship **Open Hermes** only. No history API in the first release.
