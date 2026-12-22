# KitBox Status · themes implementation plan

**Status:** Planned 2026-12-21, after the owner reviewed the [status lab](2026-12-21-presence-dashboard.md). **S1 implemented 2026-12-21** (see [Status page](../../web/README.md#status-page) and the deviations under S1). Since Talk switched to [hot-reload dev mode](../../web/README.md#talk-hot-reload-dev-mode) the same day, the owner's Talk origin serves `/status` from the working tree with live Tier 0 presence; nobody has opened it on the iPad yet. Next is the [Hermes dashboard demo](2026-12-21-hermes-dashboard-demo.md), then S2 and S3, which are not started. The primary screens are the 13″ MacBook Air (1470×956) and the 11″ iPad Air M4 in landscape (1180×820); [reference screenshots](../screenshots/README.md) cover both. Source findings come from the Hermes `364f6582025` checkout and the current `web/` tree; nothing here was checked live. Each phase below is a separate coding session.

## Owner decisions (2026-12-21)

- `/status` ships with **five themes**: **Bento** (default), **Observatory**, **Flight log**, **Swimlanes** and, added after the second review (2026-12-21), **Workbench**. Orbit, Departures and Kitfax are retired. They are full layouts on one shared data model, not skins. A theme suits a screen size or a change of pace.
- Choosing a theme is the first **Settings** feature. The choice is remembered per device.
- **Observatory never switches to an ambient view.** While idle it keeps the activity layout: the last turn's steps stay as dim, timestamped history, with chats, helpers and telemetry in place.
- Bento keeps **Tools today** (count by category, colored bar).
- **Codex plan usage** (5-hour and weekly allowance left, with reset times) is wanted, so the owner can stop keeping the ChatGPT app open for it.
- Show only data Hermes really provides. The lab's Speed, Cache hit and token counters are removed (see the gaps below).
- Kept from the [dashboard plan](2026-12-21-presence-dashboard.md): iPad Air 11″ landscape is the primary always-on display, other devices are fluid targets; the owner is the only viewer, so titles and helper goals may appear over the owner-authenticated path; Talk stays `/`.

## Feasibility: what the lab showed and where it comes from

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

**After S1 (2026-12-21, source only): live data beyond presence.** The live page was nearly empty with presence alone, so two things changed, both web-only and owner-only:
- **Talk's own calls feed Status** through a server relay (`talk-status` to every `/events` socket), label-only, so every theme shows steps, outcome and the real finish time for a Talk call without any bridge change. Details in the [web README](../../web/README.md#status-page).
- **Tier 0 has its own layout in every theme.** It shows what the page itself saw since it began watching: turns seen, busy time, longest stretch, last finish and length, most at once, an active-count chart (unwatched time hatched) and the seen stretches. These are not "today" figures (the page cannot see earlier) and are not persisted. A `localStorage` copy would let a reload keep them; not built.
- `detail` now follows `hasOwner ? 2 : hasHistory ? 1 : 0`, not "has steps", because Talk steps alone no longer move a theme to its Tier 1 layout.

### Before S2 · Hermes dashboard demo

Kit runs simple, harmless scenarios in its normal chats (sandbox tools, sleeps, helpers, a clarify question, a handled error, a long run to stop), saved as a Hermes skill. The live observer reports them, so `/status` shows real activity with no bridge or profile change. See the [demo plan](2026-12-21-hermes-dashboard-demo.md). Rerun it after S2 to check steps, Needs you and outcomes.

### S2 · Tier 1 bridge fields (needs approvals)

- In dev mode, web edits go live on save, and server edits restart Fastify, which ends any active call. Make server edits between calls. The bridge and Hermes keep their approval gates.

**Built on the web side (2026-12-21, fixtures only, nothing live).** Strict schemas in [status.ts](../../web/packages/shared/src/status.ts) (`bridgeDetailSchema`: `turns`, `outcomes`), an optional `detail` on `bridgePresenceSchema` that falls back to absent if malformed (so bad detail never costs the presence feed), `projectDetail` in [presence.ts](../../web/apps/server/src/presence.ts) (only from usable presence; the read cap is 64 KB), [observed-runs.ts](../../web/apps/server/src/observed-runs.ts) (lanes to runs, steps, prompts to attention, outcomes to the day log, bounded at 300 turns with an Eastern-midnight reset) and the client mapping in [feeds.ts](../../web/apps/client/src/status/feeds.ts). Silent until `detail` first appears, so today's live bridge changes nothing. Tests use bridge-shaped fixtures, including hostile fields.

**Proposed bridge change (not made; needs approval).** Presence stays as it is. `/presence` gains an optional `detail` object, built only through an allowlist:

```text
detail: {
  turns:    [{ lane, age, tools: [{ n, category, age, took? }] (newest 12), counts: {category: n}, prompt?: { kind: approval|clarify, age } }]  (≤ 32)
  outcomes: [{ lane, outcome: finished|failed|interrupted, ended, took?, counts }]                                                        (≤ 16)
}
```

Ages are whole seconds, so no clock has to agree. `lane` is 8–16 hex characters from a **new per-boot random key** (a counter or random token per turn), never the reducer's HMAC ids, so it cannot be joined to a session or turn outside the bridge. Nothing carries a name, an argument, a result or text. Changes, in [profile-observer.mjs](../../profile-observer.mjs) and the `/presence` handler in [server.mjs](../../server.mjs):
1. The reducer keeps only the currently open tool per id, and `tool_end` replaces its category with `null`. Keep a bounded per-turn log instead: `{n, category, started, ended?}` (at most 128 entries, matching the existing cap) next to the open-tool map, plus a per-turn category count. Preserve the existing caps and `coverage` handling, and keep `coverage` internal.
2. `turn_end` currently drops the turn and remembers only that it ended. Record its outcome (`finished|failed|interrupted`, not `unknown`) in a short ring (at most 16, 5 minutes) for `outcomes`, separate from `notices`, so completion cues, 20 s expiry and the "never queue old success cues" rule are untouched.
3. Prompts already carry a kind and open time; expose the kind and age on the owning turn only when the observer maps the prompt to a turn (otherwise leave it off; the headline already carries attention).
4. A new `detail()` projection in the reducer, allowlisted field by field, added to the public `/presence` object. The panel and `publicProfilePresence` are unchanged.
5. Tests in `profile-observer.test.mjs` and the server tests: no field outside the allowlist, bounds, lane never equals or derives from an HMAC id, nothing after `snapshotReady` replacement leaks old lanes, `detail` absent when presence is unusable. `TMPDIR=/tmp make test` (Node 26).

**Without the bridge change the observer features alone give no steps**, and with `KITBOX_OBSERVER_FEATURES=tools,prompts` the observer emits only categories, which is what `detail` reports.

**Approvals needed, in order:**
1. A bridge change and release (the diff above), with an independent readback of `/presence`. It touches the USB-owning bridge process, so the standing hardware gates apply.
2. Enable `KITBOX_OBSERVER_FEATURES=tools,prompts` on Kit's gateway, which restarts it. That can interrupt Kit's running turns.
3. A live check: rerun the [demo](2026-12-21-hermes-dashboard-demo.md) and watch `/status`. Until then the web side is verified against fixtures only.

**Talk's own calls need none of this.** The Talk server already receives `tool.*` frames for calls it started, so those show full labels now through the `talk-status` relay (built 2026-12-21; owner-only, label-only). See the [web README](../../web/README.md#status-page).

**Labels for chats Talk did not start (Hermes `a6a705983d7`, source only; nothing was called).**
- There is no unattached, read-only subscription to tool labels. `tool.start` and `tool.complete` events (with `labels`) reach only attached subscribers (`FanoutTransport` in `gateway/session_events.py`), and `session.events.since` serves only an attached session.
- `session.active_list` is read-only but returns `id, title, source, model, status (working|waiting|starting|idle), started_at, last_active, message_count`: no tools. It needs the `session:read` capability and is the S3 source for running chats.
- Per-generation progress (`SessionEvents.progress_for`) holds only a raw tool name and a time, no labels, and is reachable only through the hosted-room `_info` call or the API runs projection for API-created runs.
- Attaching as a viewer (`session.resume`) would show labels, but the interactive ticket also grants submit, control, approve and respond, so it is read-only only by convention. On local sources it also refreshes or adopts the session, and attaching changes viewer state. That is Tier 3 and needs its own approval and design.
- The observer plugin already runs in-process (`on_tool_start`, `post_tool_call`) and sees `tool_name`. A label-bearing variant would need an observer change and a strict allowlist. Labels such as "Read docs/TASKS.md" carry file paths, so only a fixed vocabulary (for example the category caption) should ever leave the gateway process. This is the more conservative route if the owner wants more than categories for other chats.

### S3 · owner-gated status channel (needs an approved read-only probe first)

- Hermes moved from `364f6582025` to `a6a705983d7`. Recheck the RPC names and fields below in source before the probe.
- **Probe (approved separately, like C0):** with Talk's existing gateway token, call `session.active_list`, `subagent.roster` and `model.options`. Record field names and whether Discord and cron sessions appear; record no values.
- Talk server poller (5 s for chats and helpers; 60 s for `model.options` usage, which Hermes caches anyway). It only becomes active while an owner `/status` socket is open. Strict zod schemas with bounded lengths. Send an owner-only `status` WS message; never presence, never logs.
- Fields: running chats (title, source, model, status, started), helpers (goal, status, started) and background count; Codex windows (label, % used, reset time) and plan name; context % for Talk calls only. Join bridge lanes to chats only when the match is unambiguous.
- Tests use fixtures from the probe's shapes. No values from live data go into Git.

### Later

Tier 3 (attach as a viewer for every chat's labels and context), observer source platform for joining lanes, multi-agent `/status/:agent` and an all-agents view built from Bento tiles.
