# Raycast conversations · catch up with Talk

**Status:** Planned, 2026-12-21, revised the same day after a second owner pass (search, Hermes Web, Talk to Kit, companion paused). Docs only; nothing implemented. Findings come from reading the current source (Talk server and client, Raycast extension at SDK 2.18.1, status lab). There were no live checks. The Raycast extension is not installed on the owner's current Mac. Related: [extension plan](2026-12-19-raycast-extension.md), [conversation continuity](2026-12-20-conversation-continuity-and-background-work.md), [presence dashboard](2026-12-21-presence-dashboard.md), [extension README](../../web/apps/raycast/README.md).

## Context

Since the extension shipped on 2026-12-19, Talk has added:

- C1–C3: a list of local Hermes chats, and continuing one by voice.
- W1–W2 and R1–R3: live work notes, the merged call text, reading a chat without a call, and "Continue this conversation".

Raycast still has only Kit Presence (widget), Kit Status and Open Talk. This plan gives Raycast the same list → read → continue path, and records how the richer status from the [dashboard lab](2026-12-21-presence-dashboard.md) should later reach the widget.

It replaces steps 1–4 of the [extension plan's R5](2026-12-19-raycast-extension.md#r5--continue-with-kit-later). C1–C3 already settled the fresh-chat question and proved list and resume live, so "no history API in the first release" no longer applies. Raycast reuses Talk's existing handle-based routes rather than adding a second history path.

### Owner decisions · 2026-12-21

- **Continue opens Talk.** Raycast opens Talk with the chosen chat already open in its panel. The owner presses Continue there. Raycast never starts audio, a call or a Hermes turn.
- **Conversations live in commands only.** No conversation widget. Raycast keeps the last widget render on disk, and chat titles should not sit in that cache. Kit Presence stays presence-only.
- **Richer live status is a later phase.** Map the dashboard's data tiers to Raycast now; build only after the server provides them (dashboard S2 and S3).
- The owner is the only viewer, so titles and chat text may appear in owner-authenticated Raycast views. They never travel through presence or logs ([AGENTS.md](../../AGENTS.md)).

### Owner decisions · second pass, 2026-12-21

- **Raycast + Talk is the voice path.** The [Mac companion](2026-12-19-raycast-mac-call.md) is paused, not removed: its M1 code stays and M2–M4 may be revisited if it keeps proving useful. Raycast never captures audio.
- **Talk to Kit, one press.** A no-view command opens Talk on a fresh conversation with Start focused; Enter or Space starts the call. Raycast never starts the call itself, because the browser needs a press on the page before it reliably allows the microphone and audio, and a link that started a call could be opened by any app on the Mac.
- **Search both ways.** A **Search Hermes Chats** command with a text argument, so the owner's Raycast alias makes `hermes <term>` search chat titles on the server. Raycast's local filter still narrows the loaded rows while typing.
- **Two actions per row:** **Open in Talk** and **Open in Hermes Web**. Hermes Web goes through a Talk server redirect, so chat IDs stay on the host and the Hermes origin lives only in the host's private environment, never in Git or in the extension.
- **Out of scope here:** headset play/pause buttons and new call sounds. They get their own plan (see [tasks](../TASKS.md)).

## What exists today

| Piece | Behavior that matters here |
| --- | --- |
| Owner gate | In live mode the `onRequest` hook in [simulation.ts](../../web/apps/server/src/simulation.ts) accepts only loopback requests carrying the owner's `tailscale-user-login`. It checks Origin only on non-GET requests and `/events`. Raycast's credential-less GET pattern from `fetchPresence` in [presence.ts](../../web/apps/raycast/src/lib/presence.ts) therefore works for the conversation routes unchanged. |
| `GET /api/conversations[?cursor=]` | Up to 20 rows: opaque `handle`, `title`, `lastActiveAt`, `running` and `fromTalk`, plus an optional `nextCursor`. |
| `GET /api/conversations/:handle` | Up to 20 user/assistant messages of up to 4,000 characters each, a fresh `handle` and a single-use `continueHandle`. Reading peeks a handle; it never spends it. |
| Handles | Random, in host memory, 10 minutes, bound to the profile but not to a client ([conversations.ts](../../web/apps/server/src/conversations.ts)). |
| Refusals | `429` with more than two list or read requests at once, `503` after the 15-second gateway timeout, `410` expired, `409` in use (running chat), `400` malformed. |
| Continue | Talk's WebSocket `live-start` with `resume`. It needs the Talk origin and a microphone gesture, so it stays in Talk. |
| Talk deep links | None. [conversation-view.tsx](../../web/apps/client/src/components/conversation-view.tsx) keeps everything out of the address bar. `OpenChat` needs a full row (title and time). |
| Raycast SDK 2.18.1 | `List` with `pagination` and local filtering. `Detail` renders Markdown, including remote images. Widgets offer `Stats`, `Status`, `Timer` (counts up from `startedAt`) and `List` (up to 12 rows). Widget actions may call `launchCommand` but not push views. |

## Delivery

| Change | What the owner can do | Depends on |
| --- | --- | --- |
| RC1 | Browse recent chats in Raycast and read one | Extension only. Talk unchanged. |
| RC1b | Search every chat title from Raycast (`hermes <term>`) | RC1, plus a Talk server change and a release |
| RC2 | Choose **Open in Talk** and land on that chat with Continue ready, or **Talk to Kit** for a fresh one | RC1, plus a small Talk client and server change and a Talk release |
| RC2c | Choose **Open in Hermes Web** and land on that chat in Hermes | RC1, plus a Talk server route and a host-only setting |
| RC3 | Use it on the current Mac | Local install and owner checks |
| RC4 | See the timer, current step and "Needs you" in the widget and Kit Status | Dashboard S2 and S3 |

## RC1 · Read conversations in Raycast

Extension only. Build against fixtures first.

1. **Shared bounded GET.** Move the request logic out of `fetchPresence` into `src/lib/http.ts` as `fetchOwnerJson(config, path, schema, { maxBytes, timeoutMs })`. Keep the existing rules unchanged:
   - `redirect: 'error'`, `credentials: 'omit'`, `cache: 'no-store'`.
   - Require HTTP 200 and a JSON content type.
   - Enforce a streamed byte cap and strict zod parsing.

   Map failures to `access` (401/403), `busy` (429), `expired` (410), `in_use` (409), `unavailable` (503), `timeout`, `network`, `invalid` and `configuration`. Limits per route:

   | Route | Byte cap | Timeout |
   | --- | --- | --- |
   | Presence | 8 KiB | 2 s |
   | List | 32 KiB | 17 s |
   | View | 512 KiB | 17 s |

   The view cap covers 20 × 4,000 characters of UTF-8 plus JSON escaping. Point `fetchPresence` at the helper, so the existing presence tests guard the refactor.
2. **Conversation client.** Add `src/lib/conversations.ts`:
   - `listConversations(cursor?)` and `readConversation(handle)`, using the `@kitbox/shared` schemas.
   - A live response that does not parse fails as `invalid`; it never falls back to fixture data.
   - A pure `messagesMarkdown(messages)` that renders **You** and **Kit** turns. It escapes Markdown and HTML (`!`, `[`, `]`, `<`, `>`, backticks, `#`, `*`, `_`, `|`, `~`, and leading list or quote markers), so Hermes text can never become a link, image, remote fetch, heading or table.
   - Times use the shared `compactActivityTime`, in Eastern time, with no zone printed.
3. **Kit Conversations command** (`src/conversations.tsx`, view mode, added to [package.json](../../web/apps/raycast/package.json)):
   - **Rows:** a `List` showing each title, with its relative last-active time as an accessory. Running chats show an "In use" tag and have no Read action, as in Talk.
   - **Paging:** `pagination` with `onLoadMore` follows `nextCursor`.
   - **Search:** Raycast's built-in local filtering of the loaded rows. With a search term (RC1b), the list comes from the server's title search instead; the local filter still applies on top.
   - **Fetching:** on open and on ⌘R only. No polling and no background refresh, to respect the server's limit of two requests at once.
   - **Errors:** `410` reloads from the first page with a toast; `429` shows "Busy, try again". Access and network failures reuse Kit Status's wording.
   - **Actions:** **Read Conversation** (push), **Open in Talk** (after RC2), **Open in Hermes Web** (after RC2c), Refresh, Talk to Kit, Configure Talk.
4. **Conversation detail.** A `Detail` view fetches the chat with the row's handle and renders the escaped messages.
   - **Metadata:** title, last active and message count.
   - **Primary action:** **Open in Talk**, using the view's fresh `handle`. Also Open in Hermes Web, Refresh and Back.
   - **States:** busy, expired and failed, using the same wording as Talk's reader ("This chat is in use…", "This list has expired…").
5. **Privacy in the extension:**
   - Data stays in React state only, for the life of the view. No `Cache`, `LocalStorage`, `useCachedPromise` or widget use.
   - No copy-to-clipboard actions, since Raycast's clipboard history would keep the text.
   - Never log titles, text or handles. Never put them in toasts or HUDs.
   - Update the README's statement that the extension receives no conversation content, so it describes the new boundary.
6. **Demo mode.** Add a synthetic list and view to [fixture.ts](../../web/apps/raycast/src/lib/fixture.ts), labelled Demo. Include rows that are running, expired and hostile-looking (Markdown images, links, HTML). In demo mode, Continue opens the local simulation, whose server serves fixture conversations through the same routes.
7. **Entry points.** Add a **Recent Conversations** action, using `launchCommand`, to the Kit Status action panel and to the Kit Presence widget's actions. The widget itself stays title-free.

**Acceptance (Vitest, Linux):**

- List and view parsing, and every failure status.
- Byte caps and timeouts on both routes.
- Cursor paging.
- Cancelled and superseded loads.
- The demo/live separation: a fixture payload is never accepted live.
- An escaping corpus covering images, links, autolinks, HTML, code fences, headings, tables and emphasis.
- The Raycast CLI builds all four entry points.

## RC1b · Search chat titles on the server

1. **Command.** `Search Hermes Chats` (view mode) with one optional text argument, `term`. The owner assigns the `hermes` alias in Raycast settings; aliases are set by the user, not the manifest. With no term it shows the recent list, like Kit Conversations (the two may be one command).
2. **Server.** `GET /api/conversations?q=<term>`: trimmed, 1–80 characters, case-insensitive substring match on titles only. The server pages through `session.list` up to a fixed cap (for example 200 chats) and returns at most 20 matches per page with its own host-side cursor. The term is never logged, never put in presence and never kept after the request. Same owner gate, the same two-at-once limit and the same 15-second timeout.
3. **Raycast.** Searching sends the term only when the command opens with it or the owner presses Enter, never on each keystroke. Local filtering still applies to what is loaded.
4. **Acceptance:** Vitest for bounds, the match rules, the cap and a term never appearing in logs; Raycast tests for the argument and empty results ("No chats match").

## RC2 · Deep link into Talk

This touches the Talk client and server, so a release needs the full scripted workflow and the owner's approval.

1. **URL.** Raycast opens `https://<talk origin>/#open=<handle>`. Browsers do not send the fragment to Tailscale Serve or the server. Build it in [config.ts](../../web/apps/raycast/src/lib/config.ts) as `openTalkConversation(config, handle)`, which rejects any handle that fails `conversationHandleSchema`. Prefer the detail view's fresh `handle`. From the list, the row's handle works too, because reading never spends it.
2. **Talk client** ([main.tsx](../../web/apps/client/src/main.tsx)). On load and on `hashchange`:
   - Validate the handle, then strip the fragment straight away with `history.replaceState`. Do this every time, including for an invalid handle.
   - If Talk is idle: open the panel on Conversations, set `openChat` to loading, and reuse `fetchConversation` and `ConversationReader`.
   - If a call is starting or active: ignore the link and add a quiet line to Activity ("Opened from Raycast; end the call to read that chat").
   - Never start a call. The main button reads "Continue this conversation" through the existing `canContinue`, and the owner's press is the microphone gesture.
   - Update the comment saying that nothing goes in the address bar.
3. **Row metadata.** A deep-linked chat has no list row.
   - **Server:** let chat entries in `createConversationHandles` carry `{ title, lastActiveAt }` from listing. `readConversation` copies them onto the handles it issues and returns them as new optional `title` and `lastActiveAt` fields on `conversationViewSchema`. The fixture path does the same.
   - **Client:** falls back to "Conversation" with no time.
   - **Raycast:** accepts the extended schema.
4. **Talk to Kit (`#new`).** A no-view command opens `https://<talk origin>/#new`. Talk strips the fragment, closes any open chat, shows the fresh-conversation state and moves focus to Start, so Enter or Space starts the call. During a call it is ignored, like `#open`. It replaces Open Talk, or sits beside it if the owner keeps both.
5. **Browser history.** `replaceState` removes the handle from the current history entry. A browser's history database may still record the first URL. That is acceptable: the handle is opaque, owner-gated, profile-bound and expires within 10 minutes. Note this in the web README.

**Acceptance:**

- Vitest: metadata carried across reads, and the schema still strict.
- Playwright in the simulation:
  - `/#new` focuses Start, strips the fragment and asks for no microphone until Enter.
  - `/#open=<valid>` opens the reader with the fragment already gone and starts nothing until Continue is pressed.
  - An invalid or expired handle shows the expired wording.
  - A link that arrives during a call is ignored.
  - End stays reachable across the [device matrix](2026-12-18-web-interface.md#device-matrix).
- From `web/`: `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e`.

## RC2c · Open in Hermes Web

1. **Route.** Owner-gated `GET /api/conversations/:handle/hermes` peeks the handle (it never spends it) and answers `303` to the chat in Hermes Web. Unknown or expired handles get `410`, as on the other routes.
2. **URL.** From Hermes source at `a6a705983d7` (not checked live): Hermes Web uses hash routing, so a chat lives at `<hermes origin>/#/<encodeURIComponent(chat id)>`, with `?profile=<name>` inside the fragment for a non-default profile. Recheck this after each `hermes update`. If no per-chat route exists, redirect to the Hermes Web home instead.
3. **Private setting.** The Hermes origin comes from `KITBOX_HERMES_WEB_ORIGIN` in the host's private Talk environment, validated as an HTTPS origin at startup. It is never committed, logged or sent to Raycast. Without it the route answers `404` and Raycast hides the action.
4. **Raycast** opens `https://<talk origin>/api/conversations/<handle>/hermes` in the browser, so the browser follows the redirect; the extension never sees the chat ID.
5. **History.** The chat ID ends up in the browser's history for Hermes Web, as it does when the owner opens the chat there directly. Note this in the web README.
6. **Acceptance:** Vitest for the redirect, the missing setting, expired handles, and that the response holds no other chat's ID.

## RC3 · Install and qualify on the Mac

1. Install from the [extension README](../../web/apps/raycast/README.md#local-development-and-installation-on-mac). Record macOS, Raycast and SDK versions and the Free account status. Run `lint:mac` and `build:mac`, then re-enter the private origin in Raycast preferences.
2. Owner checks after RC1:
   - The list matches Talk's Conversations tab.
   - Reading a chat leaves it unchanged: compare the list before and after.
   - A running chat shows "In use".
   - A list left open for more than 10 minutes recovers.
   - Hostile demo text renders as plain text.
   - Keyboard navigation and VoiceOver work.
3. Owner checks after RC1b, RC2 and RC2c:
   - `hermes <term>` finds an older chat that is not on the first page.
   - Open in Talk opens the right chat; Talk to Kit opens a fresh one with Start focused.
   - Open in Hermes Web opens the same chat in Hermes.
   - The address bar shows no fragment.
   - No microphone prompt or audio before pressing Continue.
   - The continued call remembers the chat.
4. Include the still-open R1 and R2 qualification items in [tasks](../TASKS.md). Record versions and outcomes only, without titles, text or identifiers.

## RC4 · Richer live status, later

Build nothing until the dashboard's [data tiers](2026-12-21-presence-dashboard.md#what-data-exists) exist on the server. The order of headlines follows the dashboard: Needs you, Working, Finished, Activity ended, Standing by. The [AGENTS.md](../../AGENTS.md) rules apply:

- A finish cue lasts at most 20 seconds from the actual completion. New activity or attention replaces it at once. It never waits in a queue.
- Never show coverage wording.
- Missing data never proves idle.

| Tier | Kit Presence widget | Kit Status and Kit Conversations |
| --- | --- | --- |
| 0 · today | `Widget.Stats`: status above Last observed | Unchanged |
| 1 · bridge (S2) | `Widget.Timer` counting up from the turn's start while working, with the step category as subtitle. "Needs you" in gold outranks working. "Kit finished · took 23 seconds" only within 20 seconds of the reported completion time, never measured from when Raycast received it. With the one-minute hidden interval the cue will often be missed, which is fine. | Current step category and count, attention line, turn timer |
| 2 · Hermes RPC (S3) | Still title-free (owner decision) | Running chats by title and source; "Working · m:ss" on matching Conversations rows; helper goals in Detail |
| 3 · viewer | Nothing | Nothing; usage stays on the dashboard |

Questions to settle before RC4:

- Should Raycast read the future status channel directly, or a smaller Raycast projection? The [owner gate](../../web/apps/server/src/simulation.ts) currently requires an Origin header for `/events`, so a WebSocket is out; a bounded GET snapshot fits the existing polling.
- What byte cap and poll rate should apply while the widget is visible?
- Do the turn start and completion times come from the bridge or from the Mac's receipt time? Only bridge times satisfy the 20-second cue rule.

## Out of scope

- Any Raycast-initiated audio, call or Hermes turn.
- The [Mac companion](2026-12-19-raycast-mac-call.md), paused 2026-12-21. Its `show-conversation` command is replaced by Open in Talk.
- Headset play/pause buttons for Start and End, and the call sounds that go with them (a separate later plan).
- A conversation widget.
- Searching message text or indexing chats; search covers titles only.
- Notifications for work that finishes after End.
- Hermes changes.
