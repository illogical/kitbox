# KitBox Status · live presence dashboard

**2026-12-21 · Planning and design lab, source only.** A second page, `/status`, beside Talk (`/`, unchanged). It shows what Kit is doing, never conversation text, and is meant to be fun to watch. Nothing is built into Talk yet. **Decided after the first review:** four themes (Bento by default, Observatory, Flight log, Swimlanes), selected in Settings; Orbit retired. See the [themes implementation plan](2026-12-21-status-themes-implementation.md), which also lists what each lab element needs from Hermes.

## Owner direction

- **Primary display:** an always-on 11″ iPad Air in landscape, in Safari full screen or standalone (about 1180×820 CSS px, 1180×750 with Safari's bars). iPhone 15 Pro portrait, iPad mini and 13″, MacBook Air 13″, a 16″ MacBook Pro and desktop windows of any size are occasional check-ins. Design fluid layouts, not per-device ones.
- The owner is the only viewer, so chat titles and helper goals may be shown on this owner-authenticated page. They still never travel through presence or logs (AGENTS.md).
- Talk stays the root page, with a simple Talk | Status switch between the two.
- Build it for one agent, Kit. Later a second view may show several Hermes profiles together, so build pieces that can be reused.
- Prototype in a Vite page with hot reload, starting from five different concepts.

## What data exists

| Tier | Source | Adds | Cost |
|---|---|---|---|
| 0 · today | bridge `/presence` → [presence.ts](../../web/apps/server/src/presence.ts) | state, active turn count, observer connection, feed health, observation time | none |
| 1 · bridge | the observer already sends `tool_start`/`tool_end` with a category (file, search, web, run, edit, generic), `prompt_open`/`prompt_settled` and turn outcomes; [observer.mjs](../../observer.mjs) uses them for the panel but drops them from `/presence` | step ladder by category, per-turn timers, "Needs you", outcome | optional `/presence` fields and schemas; turning on the observer's `tools,prompts` features needs approval and a gateway restart |
| 2 · Hermes RPC | read-only, profile-scoped gateway methods in source at `364f6582025`: `session.list` (running, title, source, start time), `subagent.roster` (helper goal, status, start time, background processes), `usage.bars` / `subscription.state` (plan gauge), plus Talk's own call labels from [live.ts](../../web/apps/server/src/live.ts) | running chats with titles and sources, helper agents, plan usage | a new owner-gated status channel; an approved read-only live probe first |
| 3 · viewer | attaching to chats started elsewhere | real step labels and context % for every chat (`session.usage` needs an attached session) | unproven, and attaching may not be read-only; spike later |

Never shown: coverage wording, identifiers, tool arguments, results, reasoning or interim text. No microphone, and no approve, dismiss or steer buttons. An approval links to Hermes Web.

## Hierarchy

1. State and timer: the largest text, in Talk's state colors. Gold for "Needs you".
2. Now: the current step, the attention reason, and the chat title with its source.
3. Steps: monospace, with a spinner while running, a check mark when done and a cross on failure, plus a duration for each step.
4. Telemetry: tools by category, helpers, model, Codex plan left, link and today's tally (context % for Talk calls only).
5. Today's ribbon: history, never a completion cue. The 20-second finish rule still applies to the headline.

## Lab

`web/apps/client/status-lab.html` and `src/status-lab/` run with their own config, [vite.lab.config.ts](../../web/apps/client/vite.lab.config.ts): port 17118, no proxy and no backend. `vite build` uses only `index.html`, so the lab never ships; a scratch build confirmed that the bundle contains no lab code.

```sh
cd web/apps/client && ./node_modules/.bin/vite --config vite.lab.config.ts --host 192.168.7.40
# open http://192.168.7.40:17118/status-lab.html from the LAN; the owner adds and later removes a
# UFW rule for 192.168.7.0/24 → 17118. Without --host it binds to loopback (VS Code port forwarding).
```

The toolbar has the concepts (four themes since Orbit was retired, plus three exploration concepts added later), seven synthetic scenarios (tour, parallel chats, needs you, failure, interrupted, feed lost, ambient), a data-tier switch from 0 to 3 that greys out what each tier cannot supply, speed, scrubbing and a Levels overlay. Keys: 1–7 switch concepts, Space pauses, ← and → scrub, H hides the toolbar, L toggles Levels. The URL keeps the current view (`?c=4&s=parallel&t=2`). The lab clock is fixed at 4:12 PM so every concept has a day of history.

Concepts:
1. **Observatory**: a hero state over the wave, then steps | now | telemetry, with today's ribbon below. When idle it keeps this layout, with the last turn's steps as dim history (the ambient view was dropped).
2. **Bento**: tiles that reflow by width; each is a candidate card for the future all-agents view.
3. **Flight log**: a live tree of runs, steps and helpers, like a CI log, with a slim status rail.
4. **Swimlanes**: one lane per chat and helper on a time axis that fits the live runs. It is the weakest concept on a phone.

**Added 2026-12-21, lab only, awaiting the owner's review** (not themes; the shipped `/status` is unchanged):
5. **Workbench**: a VS Code window in the owner's blue-omarchy colours. The state is the H1 of a live `kit.status.md`, steps are task-list lines, Needs you is a `[!WARNING]` callout, the minimap is today's timeline, Problems lists today's failures, and the status bar turns gold for Needs you. Tier 0 shows the presence facts as a JSON fence. Gold is reserved for Needs you; the dim greys (#627686, #5B6267) fail 4.5:1 and draw only line numbers and rules.
6. **Departures**: a split-flap station board. Each turn is a service, its steps are calling points on a line diagram, finished turns become Arrivals, and one agent is one row. Needs you is a gold remark flap; live services sort to the top.
7. **Kitfax**: experimental, a Ceefax-style teletext page: seven colours with blue only as a background, double-height state, mosaic block graphics, dotted index leaders and Fastext keys that pick subpages on a phone. While the feed is lost the header hunts through page numbers (steady with reduced motion).

Each lives in `concepts/<name>.tsx` with its own prefixed stylesheet. Checks for these three: typecheck, 178 Vitest tests, the deploy-script tests and the build passed, and `dist` contains none of them; a Chromium sweep of concepts 5–7 × seven scenarios × tiers 0 and 3 at the seven sizes above (294 pages) found no horizontal overflow, no page scroll at 1180×750, no console errors and no requests to other hosts. Not yet seen on the iPad.

Typecheck, the 150 Vitest tests and the deploy-script tests passed. A Playwright Chromium sweep of every concept at 1180×820, 1180×750, 1376×1032, 1728×1000, 1000×700, 820×1180 and 393×852 found no horizontal overflow, no console errors and no requests to other hosts. Only compact phone layouts scroll vertically. At 1000×700, Observatory's telemetry column scrolls inside its panel.

## Next

- [x] First review (2026-12-21): Orbit retired; the rest become themes; Bento default; Observatory without ambient mode; telemetry reduced to what Hermes provides (Codex plan windows, model, Pace; no speed, cache or tokens).
- [x] **S1** (implemented 2026-12-21, not released) `/status` on Tier 0 data, client only, with the Talk | Status switch. During a call the switch is disabled with "End the call to open Status", because a route change would end the call. Add a Wake Lock toggle and fixture scenarios.
- S1 is served live through Talk's hot-reload dev mode (Tier 0). The owner checks it on the MacBook Air and iPad; see the [reference screenshots](../screenshots/README.md).
- [Hermes dashboard demo](2026-12-21-hermes-dashboard-demo.md): Kit runs simple, harmless scenarios, so the live dashboards show real activity.
- **S2** Tier 1 bridge fields. **S3** Tier 2 owner channel and a bounded history of today's turns kept on the server.
- Review notes for concepts 5–7 (2026-12-21 screenshots): Workbench breaks words in its narrow phone column; the lab's Swimlanes axis labels overlap on phones (fixed in `/status`, not the lab); Departures cuts off its remark badges and the Arrivals header on phones; with one active chat, Flight log, Swimlanes and Kitfax leave large empty areas on the iPad and MacBook.
- Multiple agents: `/status/:agent?`; modules take an agent descriptor; the agent summary comes at page, tile and row densities.
