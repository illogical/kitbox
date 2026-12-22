# KitBox Status · themes implementation plan

**Status:** Planned 2026-12-21, after the owner reviewed the [status lab](2026-12-21-presence-dashboard.md). **S1 implemented 2026-12-21** (see [Status page](../../web/README.md#status-page) and the deviations under S1). Since Talk switched to [hot-reload dev mode](../../web/README.md#talk-hot-reload-dev-mode) the same day, the owner's Talk origin serves `/status` from the working tree with live Tier 0 presence; nobody has opened it on the iPad yet. Live data now comes from the [Hermes session feed](#hermes-session-feed-built-2026-12-21), which replaces S2. S3 (the plan allowance) is not started. The primary screens are the 13″ MacBook Air (1470×956) and the 11″ iPad Air M4 in landscape (1180×820); [reference screenshots](../screenshots/README.md) cover both. Source findings come from the Hermes `364f6582025` checkout and the current `web/` tree; nothing here was checked live. Each phase below is a separate coding session.

## Owner decisions (2026-12-21)

**Update 2026-12-22:** Observatory is retired (owner decision). Bento's step list covers it. Four themes remain, and a stored `observatory` setting falls back to Bento.

- `/status` ships with **five themes**: **Bento** (default), **Observatory**, **Flight log**, **Swimlanes** and, added after the second review (2026-12-21), **Workbench**. Orbit, Departures and Kitfax are retired. They are full layouts on one shared data model, not skins. A theme suits a screen size or a change of pace.
- Choosing a theme is the first **Settings** feature. The choice is remembered per device.
- **Observatory never switches to an ambient view.** While idle it keeps the activity layout: the last turn's steps stay as dim, timestamped history, with chats, helpers and telemetry in place.
- Bento keeps **Tools today** (count by category, colored bar).
- **Codex plan usage** (5-hour and weekly allowance left, with reset times) is wanted, so the owner can stop keeping the ChatGPT app open for it.
- Show only data Hermes really provides. The lab's Speed, Cache hit and token counters are removed (see the gaps below).
- Kept from the [dashboard plan](2026-12-21-presence-dashboard.md): iPad Air 11″ landscape is the primary always-on display, other devices are fluid targets; the owner is the only viewer, so titles and helper goals may appear over the owner-authenticated path; Talk stays `/`.

## Feasibility: what the lab showed and where it comes from

> **Superseded in part (2026-12-21).** This table predates the [Hermes session feed](#hermes-session-feed-built-2026-12-21). Steps with real labels, outcomes, today's turns, titles, sources and helpers now come from it for every chat, with no S2. "Needs you" still comes from presence, and the plan allowance still needs S3.

Tiers as in the [dashboard plan](2026-12-21-presence-dashboard.md#what-data-exists): 0 is today's `/presence`, 1 is bridge fields the observer already sends, 2 is read-only Hermes gateway RPC on Talk's owner path, 3 is attaching to chats started elsewhere (unproven).

| Shown in the lab | Source | Verdict |
|---|---|---|
| State headline, active count, observer link, observed time | Tier 0 `/presence` | **Works today** |
| Timer "Working · 2:41" | Tier 0 gives "since the page saw work"; exact turn age needs Tier 1 `turn_start` | **S1 approximate, S2 exact** |
| Step ladder with spinner, check, cross and durations | Observer `tool_start`/`tool_end` with category (Tier 1). Captions are generic ("Reading a file", "Running a tool"). | **S2.** Real tool labels exist only for Talk's own calls (`live.ts` `tool.*`); other chats need Tier 3 |
| "Needs you" for an approval or question | Observer `prompt_open`/`prompt_settled` (Tier 1) | **S2**, but the observer's `prompts` feature is off in the live pilot, so turning it on needs owner approval and a gateway restart |
| Failed or interrupted outcome | Observer turn outcome (Tier 1) | **S2** |
| Tools today, Today ribbon, turns, busy time, problems | Tier 1 events, kept in a bounded day log on the Talk server | **S2** (plus S3 for titles on ribbon segments) |
| Running chats: title, source, model, started, working or waiting | `session.active_list` (`SessionActiveItem`: title, source, model, status `working`/`waiting`/…, `started_at`, `last_active`) | **S3.** Probe question: does it list Discord and cron sessions, or only sessions in the gateway process Talk connects to? |
| The current step under each chat title ("Sketch layouts · Running a tool") | Bridge tool events carry HMAC'd session keys, so they can't be joined to `session.active_list` titles | **Gap.** S3 joins them only when exactly one chat is working and one bridge turn is active, plus Talk's own calls. A later observer change could add the source platform. |
| Helper agents: goal, status, started, background processes | `subagent.roster` (goal, status, `started_at`, counts; "needs no attached session") | **S3** |
| A helper's tool count and last tool | Not available | **Dropped** |
| Swimlanes: one lane per chat, with tool blocks | Lanes from Tier 1 turn keys; titles subject to the join gap above; helper lanes as spans from roster `started_at` | **S2 lanes, S3 titles where they can be joined** |
| **Codex 5-hour and weekly allowance, reset time, plan name** | Hermes already fetches ChatGPT's usage endpoint for `openai-codex` (`agent/account_usage.py`: windows labelled "Session" for 18,000 s and "Weekly" for 604,800 s, with `used_percent` and `reset_at`) and caches it in the gateway (`agent/account_usage_cache.py`: refreshed at most every 120 s, stale after 15 min). `model.options` returns those rows (`hermes_cli/inventory.py` → `usage.windows`). The configured provider is `openai-codex`. | **S3**, needs a read-only probe. Talk never calls ChatGPT or touches tokens; it reads what Hermes already has. |
| Model name | `session.active_list` `model` | **S3** |
| Context fill % | `session.usage` / `session.usage` events, which need an attached session | **S3 for Talk calls only**; for other chats this is Tier 3 |
| Speed (tokens/s), cache hit, tokens in/out | `session.usage` only (attached sessions); no cache-hit ratio is exposed | **Dropped.** Bento's Pace tile (tools in the last 10 minutes, Tier 1) replaces Speed |
| Wave band energy | Tier 0 state; Tier 1 tool events add ripples | **S1, richer in S2** |
| "Open Hermes Web" for approvals | Configured Hermes Web URL | **S2** |

The lab now shows exactly this: run it with tier 2 for the S3 end state.

## Architecture

- **One view model, five views.** `web/apps/client/src/status/model.ts` ports the lab's `Snapshot` (minus lab-only fields) as `StatusView`, built from: Tier 0 `presence` (existing WS message); the Tier 1 fields added to presence in S2; and an owner-only `status` WS message in S3. Missing tiers become `undefined` fields, never placeholder text.
- **Themes are presentational.** `web/apps/client/src/status/themes/{bento,observatory,flight-log,swimlanes,workbench}.tsx`, each `({ view }: { view: StatusView }) => JSX`, loaded with `React.lazy` so a device downloads only its theme. Shared pieces (`Glyph`, `StepMark`, `StepRow`, `RunHeader`, `SourceChip`, `Clock`, `LinkLine`, `Ribbon`, `PlanMeters`, `Meter`, `WaveBand`) move from `status-lab/parts.tsx` to `components/status/`. Theme CSS ports from `lab.css` into `status.css`, scoped by a theme class; tokens stay as in `style.css`.
- **Graceful absence.** A module with no data is hidden, or collapses into its neighbor (Bento tiles reflow), and must never say why. The lab's "needs bridge" or "needs Hermes RPC" tags stay lab-only. There is no coverage wording anywhere (AGENTS.md).
- **Themes must not differ in behaviour.** The headline state, the 20 s finish cue and its replacement, unknown-is-not-idle and staleness all come from `StatusView` helpers shared with `@kitbox/shared` presence labels. One test suite runs every theme against the same fixtures.

## Settings and theme persistence

- **Storage: `localStorage`, not a cookie.** The server never needs the theme, and a cookie would ride on every request and the WebSocket upgrade. `localStorage` is per device and per origin, which matches "this iPad uses Bento, the Mac uses Flight log". Key `kitbox.settings.v1`, a JSON object validated with zod, so unknown or corrupt values fall back to defaults. A `storage` event listener keeps open tabs in sync.
- **Safari notes.** A Home Screen web app keeps its own storage, separate from the Safari tab, so each one remembers its own theme; that is acceptable and can be documented. Safari can erase script-written storage after 7 days without a visit. The page is in daily use, and the fallback is Bento anyway.
- **`?theme=<id>`** overrides for one load without saving, for bookmarks and quick comparisons.
- **Settings UI:** a gear button in the shared header on both pages opens **Settings** in the shared side-panel slot (AGENTS.md: secondary features use that slot). The first section is **Status page**: Theme (four radio cards with a small schematic and one line of use: "Bento · fits any screen", "Observatory · balanced overview", "Flight log · dense run log", "Swimlanes · parallel work over time") and **Keep screen awake** (Wake Lock, on by default on `/status`). The change applies immediately; there is no Save button. Talk reuses this panel later for its own settings.
- A `useSetting(key)` hook over a tiny settings store, `web/apps/client/src/settings.ts`, with unit tests.

## Navigation

The header gets a two-item segmented **Talk | Status** switch on both pages, at least 44 px high. During a live call the Status item is disabled with "End the call to open Status", because a route change would unmount the call; opening it in a new tab is still fine. Add a manifest `shortcuts` entry for `/status`. `/status` never requests the microphone.

## Phases

### S1 · `/status` route, Settings, four themes, client only

1. Route `/status` in [main.tsx](../../web/apps/client/src/main.tsx) before the catch-all, sharing the existing `/events` socket and presence state. The Talk | Status switch goes in with its in-call guard.
2. Port the lab: `StatusView` with builders from Tier 0 presence, shared parts, four themes, CSS. Bento is the default.
3. Settings store, `useSetting`, the gear button and Settings panel, theme cards, `?theme=` and Wake Lock with a visible state.
4. Fixtures: extend the simulation server with the lab's scenarios (tour, parallel, needs you, failure, interrupted, feed lost, quiet), carrying Tier 1/2 fields, so themes are tested at full richness before the real data exists. Live mode shows Tier 0 only until S2.
5. Observatory has no ambient mode (see the decisions), and keeps the last turn as dim history once `lastRun` exists (S2).
6. Tests: Vitest for the view model (headline precedence, 20 s cue expiry and replacement, unknown never idle, stale marking, day rollover), the settings store (defaults, corrupt values, override) and the nav guard. Playwright: every theme × scenarios × matrix (1180×820, 1180×750, 1376×1032, 1728×1000, 1000×700, 820×1180, 393×852, 899/900 px, 200% zoom, reduced motion). Check: no horizontal scroll; no page scroll at 1180×750 for all themes except Swimlanes and Flight log on phone; no mic permission request; no text matching `/coverage|limited/i`; the theme persists across reload; `?theme=` doesn't persist.
7. Docs: [web README](../../web/README.md) section "Status page", tasks and handoff. Keep the lab (dev-only) until S3 is done, then delete it unless the owner wants it kept.

No server or bridge changes, no deploy. Release later needs `pnpm deploy:talk` approval.

**S1 as built (2026-12-21).** Deviations from the steps above:
- `StatusView` and the settings schema live in `@kitbox/shared` ([status.ts](../../web/packages/shared/src/status.ts)), because the client has no zod dependency of its own and the S3 channel will reuse the schema. Fixtures come from `GET /api/status/fixture` on the simulation server, which doesn't exist alongside live presence or voice. They are not a WebSocket message, so `serverMessageSchema` is unchanged.
- The headline uses the shared presence words, so a finish reads **Reply ready** (as in Talk and Raycast), not the lab's "Finished". The line under it says "Finished at … · took …" when the turn's length is known.
- Tier 0 has no completion time. The cue lasts at most 20 s from when the page first saw the finish, as well as ending when the bridge drops it. The page also keeps the work spans it observed (at most 50, in memory). Flight log lists them, Swimlanes shows them as a lane, and Observatory shows a "Seen on this page" strip, so no theme is empty on presence alone.
- Observatory's "Open Hermes Web" button waits for S2, because there is no configured Hermes Web URL yet. The panel indicator (USB) is dropped, because presence doesn't carry it.
- No web manifest exists yet, so the `/status` shortcut is deferred to the PWA milestone.
- 200% zoom is approximated as a 590×410 viewport at 2× scale; a real browser zoom is still unchecked.

**After S1 (2026-12-21): Tier 0 layouts.** Every theme has a presence-only layout for when the session feed is unavailable: what the page itself saw since it began watching (turns seen, busy time, longest stretch, last finish, most at once, an active-count chart and the seen stretches). These are not "today" figures and are not persisted. A label-only relay of Talk's own calls was built the same day and then removed: the owner pointed out that Status matters for chats they aren't watching, not for a Talk call, which the home page already shows.

### Before S2 · Hermes dashboard demo

Kit runs simple, harmless scenarios in its normal chats (sandbox tools, sleeps, helpers, a clarify question, a handled error, a long run to stop), saved as a Hermes skill. The live observer reports them, so `/status` shows real activity with no bridge or profile change. See the [demo plan](2026-12-21-hermes-dashboard-demo.md). Rerun it after S2 to check steps, Needs you and outcomes.

### S2 · Tier 1 bridge fields (superseded, not planned)

The plan was to add allowlisted per-turn fields to the bridge's `/presence` and enable the observer's `tools,prompts` features, which needs a bridge release and a gateway restart, and would give only tool categories. The [session feed](#hermes-session-feed-built-2026-12-21) gives real labels, titles, sources, helpers and history with no bridge, observer or gateway change, so S2 is dropped. The web-side S2 code (bridge schemas, `projectDetail`, `observed-runs.ts`) was removed with it. If S2 is ever revived: the reducer in `profile-observer.mjs` erases a tool's category when it ends and keeps no turn outcome, so it would need a bounded per-turn tool log and an outcome ring, with lanes as a per-boot random token, never the HMAC ids.

**Labels for chats Talk did not start (Hermes `a6a705983d7`, source only; nothing was called).**
- There is no unattached, read-only subscription to tool labels. `tool.start` and `tool.complete` events (with `labels`) reach only attached subscribers (`FanoutTransport` in `gateway/session_events.py`), and `session.events.since` serves only an attached session.
- `session.active_list` is read-only but returns `id, title, source, model, status (working|waiting|starting|idle), started_at, last_active, message_count`: no tools. It needs the `session:read` capability and is the S3 source for running chats.
- Per-generation progress (`SessionEvents.progress_for`) holds only a raw tool name and a time, no labels, and is reachable only through the hosted-room `_info` call or the API runs projection for API-created runs.
- Attaching as a viewer (`session.resume`) would show labels, but the interactive ticket also grants submit, control, approve and respond, so it is read-only only by convention. On local sources it also refreshes or adopts the session, and attaching changes viewer state. That is Tier 3 and needs its own approval and design.
- The observer plugin already runs in-process (`on_tool_start`, `post_tool_call`) and sees `tool_name`. A label-bearing variant would need an observer change and a strict allowlist. Labels such as "Read docs/TASKS.md" carry file paths, so only a fixed vocabulary (for example the category caption) should ever leave the gateway process. This is the more conservative route if the owner wants more than categories for other chats.

### Hermes session feed (built 2026-12-21)

The owner pointed out that `/status` only matters for chats they aren't watching: Discord and Hermes Web, not Talk. Hermes writes each tool call to its session database before running it, and each result afterwards, so a read-only reader in the Talk server can show every chat's steps live with no Hermes, observer, bridge or gateway change.
- `~/.hermes/state.db` runs in WAL mode (schema version 35). The tables are `sessions` (source, title, model, token counts, started and ended times, `last_activity_at`) and `messages` (`role`, `tool_calls` with JSON arguments, `tool_name`, `tool_call_id`, `timestamp`). Helpers appear as `delegate_task` calls, with state in `async_delegations`.
- **Live probe** (a Discord turn at 8:41 PM; timings and tool names only, no content read): every tool-call row appeared within 0.05–0.25 s of its timestamp, which is mostly the probe's 0.25 s poll. Each step's row lands when it starts, so a running step is visible: a `terminal` step showed as running for 10 s before its result arrived. The user message row landed 5.2 s after its timestamp, so the turn's start is known a few seconds late (presence already covers that). Queries took 0.1 ms (max 0.3), with no busy errors over 420 polls.
- History works too: the 8:23 PM demo turns are all there, with per-step start and end times.
- **Limits:** the schema isn't a public API, so the reader checks its columns and falls back to presence when they don't match. It never writes to the database and keeps each read short, so Hermes's WAL checkpoints aren't held up. Approval and clarify prompts aren't in these tables, so "Needs you" still comes from presence. Labels are built in Talk from the tool name and arguments, and arguments (paths, commands) stay on the owner-only path, never in presence or logs.
- This replaces S2 as the way to get steps, and covers much of S3 (titles, source, model, helpers) without gateway RPC.

**As built (2026-12-21, source and tests; served live through hot reload, not yet seen by the owner).** [hermes-sessions.ts](../../web/apps/server/src/hermes-sessions.ts) in the Talk server, read-only through Node's built-in `node:sqlite`, polling every 0.5 s while an owner socket is open. It sends `hermes-status` (runs, the last run and today's history) to owner sockets only. Details are in the [web README](../../web/README.md#status-page).
- **Mapping:** a user row starts a turn; an assistant row with `tool_calls` starts one step per call, labelled from the tool name and a few arguments; the matching `tool` row ends it (failed if its JSON has `error` or a non-zero `exit_code`); a final assistant row ends the turn (`finish_reason = interrupted` → interrupted, `display_kind = failed_turn` → failed, else finished; `hidden` replies are skipped). Helper sessions (`parent_session_id`) are listed as helpers of the turn running when they started, by their titles. Sources: `discord`, `cron`, and `gui`/`webapp` as Hermes Web; Talk's own and desktop chats share `local`, so they show no source.
- **Checked:** read-only against the real database, 22 of today's turns parsed (21 Discord, 1 cron, all titled) in 52 ms, with real labels and step times for the 8:42 PM demo turn. Unit tests use a stand-in database with the same columns and a secret marker in every content column, which never appears in a message. Browser tests cover every theme at both primary screens.
- **Open:** the owner's live check while a Discord turn runs; Hermes Web's real source value (assumed `gui`); helper titles as Hermes sets them.

### S3 · owner-gated status channel (needs an approved read-only probe first)

- Hermes moved from `364f6582025` to `a6a705983d7`. Recheck the RPC names and fields below in source before the probe.
- **Probe (approved separately, like C0):** with Talk's existing gateway token, call `session.active_list`, `subagent.roster` and `model.options`. Record field names and whether Discord and cron sessions appear; record no values.
- Talk server poller (5 s for chats and helpers; 60 s for `model.options` usage, which Hermes caches anyway). It only becomes active while an owner `/status` socket is open. Strict zod schemas with bounded lengths. Send an owner-only `status` WS message; never presence, never logs.
- Fields: running chats (title, source, model, status, started), helpers (goal, status, started) and background count; Codex windows (label, % used, reset time) and plan name; context % for Talk calls only. Join bridge lanes to chats only when the match is unambiguous.
- Tests use fixtures from the probe's shapes. No values from live data go into Git.

### Later

Tier 3 (attach as a viewer for every chat's labels and context), observer source platform for joining lanes, multi-agent `/status/:agent` and an all-agents view built from Bento tiles.
