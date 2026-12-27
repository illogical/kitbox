# KitBox panel · live step tail and richer Hermes status (KB5)

**Status (2026-12-22):** planned and approved by the owner. Phase 1 (docs) done; nothing implemented, built or deployed.

## Context

The Waveshare panel (480×480, USB to the Hermes host) shows only coarse KB4 presence: Working with one category word ("Running a tool"), Standing by, attention, failed and interrupted cards. Talk and `/status` now have the Hermes session feed ([hermes-sessions.ts](../../web/apps/server/src/hermes-sessions.ts)), which reads Kit's `state.db` read-only and shows every chat's tool calls as they start. The owner wants the panel to act as a mini dashboard: the tail of the live tool feed (2–4 one-line steps), which chat is working, a question card when Kit is waiting on them, a short idle summary and failed steps in red. Live call transcription is a separate, later project and is out of scope.

Owner decisions (2026-12-22):
- **Labels:** one line per step. Use file names, not full paths, and `folder/file` only when it fits. Commands are shortened to fit one line.
- **Chat identity:** a coloured source badge (Discord, Web, Cron) plus the Hermes title. If space is short, the title wins over the badge.
- **Layout:** while there are steps, the wave shrinks to a band. When idle, the current full-wave home screen returns. Mic and Dismiss stay.
- **First-version extras:** a Needs you card, an idle summary and failed steps. Parallel chats get only a "+1 other chat" note.

**Policy change (owner-approved with this plan, recorded in AGENTS.md):** step labels and chat titles reach the panel on the panel link only (USB serial or the existing TLS-PSK Wi-Fi link). They never go into `/presence`, Panel Lab Live, the LAN page, Talk presence or logs. Before this plan, AGENTS.md allowed titles and work notes only on the Talk path.

## Design

### Data path: the bridge reads `state.db` itself
- Talk's feed polls only while an owner socket is open, and dev-mode hot reload restarts Fastify often. So the bridge (`server.mjs`) gets its own read-only reader, and the panel does not depend on Talk.
- To avoid two trackers, move the pure parts of `hermes-sessions.ts` into an import-free, erasable-syntax module, `web/apps/server/src/hermes-feed-core.ts`. That covers `CallInput`, `categoryOf`, the `createSessionTracker` turn logic, the SQL and `openSessionDatabase`. Constants such as the time zone and step limit are passed in. `hermes-sessions.ts` re-exports from it, so Talk's behaviour is unchanged. Each tracked step also keeps its raw `CallInput`, so the panel can format its own labels.
- The bridge imports that `.ts` file directly; Node 26.13 strips types natively. A `make test` case proves it loads without a TypeScript build. The bridge's release directory must include this file.
- New `firmware/host/panel-feed.mjs`:
  - It is off unless `KITBOX_HERMES_STATE_DB` is set in the bridge's private env.
  - It polls every 500 ms, but only while a panel has sent `KB5 READY` within 4 s.
  - It runs the same column check and falls back to `KB5 -`.
  - Its logs carry error codes only, never labels or titles.

### Panel label rules (host, ASCII only, at most 40 characters)
- **Files** (read, write, patch): the verb plus `parent/file` if the whole label is at most 30 characters, otherwise just the file name. Examples: `Read kitbox/AGENTS.md`, `Edit panel.c`.
- **Shell commands:** `Run` plus the first line. Absolute paths become file names. `KEY=value`, and `--token`/`--password`/`--secret`/`--key` values, become `***`. Runs of 24 or more hex or base64 characters become `***`.
- **Web:** `Search web: <query>`. For a page read, `Read <host>`.
- **Everything else:** the existing `stepLabel` wording.
- **Text cleanup:** non-ASCII is dropped and `|` becomes `/`. The panel cuts labels by pixel width with LVGL's dot mode, so the host never has to measure glyphs.

### Wire format: KB5, display-only, negotiated
The panel adds `KB5 READY` to its once-a-second announcements. Old firmware never sends it, so the bridge never sends KB5 to it. New firmware on an old bridge simply never gets KB5 and shows today's screen.

The bridge sends one line after KB4 on each 750 ms tick, at most 320 printable ASCII characters (`KITBOX_PANEL_LINE`). The encoder lives in [link.mjs](../../firmware/host/link.mjs) beside the KB4 encoder. Text segments are separated by `|`:

```
KB5 W <src> <elapsed> <total> <helpers> <ask> <others>|<title>|<step>|<step>|<step>|<step>
KB5 E <src> <took> <outcome> <total>|<title>|<step>|...      ended turn, at most 20 s after it actually completed
KB5 I <outcome> <took> <today>|<clock>                        idle summary, e.g. "4:12 PM"
KB5 -                                                         nothing to add
```

- `<src>`: `D`, `W`, `C` or `-`. `<outcome>`: `f` finished, `x` failed, `i` interrupted.
- `<step>`: one status letter (`r` running, `d` done, `x` failed, `q` question), one category letter (`F S B R E G H`), the seconds, a space, then the label. Newest last, up to 4.
- The bridge cuts the `E` frame exactly 20 s after the turn's real end, and drops it at once when any new turn starts. That keeps the 20-second completion-cue rule.
- `<clock>` and `<today>` come from the host in Eastern time (`hermesTimeZone`). The panel has no clock.

### Panel behaviour ([panel.c](../../firmware/main/panel.c))
- **Parsing:** a new `steps_input` that parses strictly and canonically, like `profile_input`. Malformed frames are rejected without refreshing anything. KB5 state expires 4 s after the last valid KB5 frame, and immediately when KB4 goes offline.
- **KB4 stays the authority.** KB5 only adds detail, in this priority order:
  1. Offline or unknown.
  2. KB4 attention card.
  3. KB5 question (`ask` = 1): amber "Kit has a question", "Answer in Discord/Hermes Web · 0:42".
  4. KB4 failed or interrupted card, with Dismiss. The failed step's label comes from `E`.
  5. Working with a tail. The `W` frame is shown only while KB4 reports work (active > 0), so KB5 alone never claims Working.
  6. Ended tail (`E`), only while KB4 shows no work and no card.
  7. Idle summary (`I`).
  8. Standing by.

  Missing KB5 never means idle.
- **Working layout (480×480):**

  | y (px) | What |
  |---|---|
  | 24 | Header and version, as today |
  | 66–126 | Wave as a 60 px band: same canvas, smaller height and amplitude |
  | 136 | Source badge chip, Montserrat 14, in Discord violet, Web teal or Cron amber, plus the title in 16, dot-truncated. No source means the title takes the whole row |
  | 168 | Headline in 24 ("Kit is working"), with elapsed time and "N steps" on the right in 16 |
  | 208–352 | Up to 4 step rows, 36 px apart, in 18. Each row: a coloured status glyph (`LV_SYMBOL_REFRESH` blue while running, `LV_SYMBOL_OK` mint, `LV_SYMBOL_CLOSE` red, `LV_SYMBOL_WARNING` amber), the label dot-truncated at about 300 px, and the duration right-aligned in 16 (`<1s`, `11s`, `1m04s`). The running step's timer counts up on the panel between frames |
  | 358 | "+N earlier", "2 helpers running" and "+1 other chat", in gray 16 |
  | 399–463 | Mic and Dismiss, as today |

  If Panel Lab shows 4 rows are too dense, drop to 3.
- **Idle:** the full wave and "Standing by" return, as today. The detail line becomes "Last turn 4:12 PM · 1m 04s · 9 today" in neutral gray. It is history, never a green success cue.
- **Fonts:** add Montserrat 14 and 16. Edit `CONFIG_LV_FONT_MONTSERRAT_14/16` in [sdkconfig.defaults](../../firmware/sdkconfig.defaults), [build.sh](../../firmware/host/build.sh) and [webbuild.py](../../firmware/host/webbuild.py). 18 stays the smallest size for step text, for reading across a room. Check how much flash the app has left in the build review.
- **Untouched:** the spectrum, mic gating, sounds (no new cue), Dismiss rules and Settings. Bump the version label to `KITBOX 0.6`.

## Phases

1. **Docs.** Amend AGENTS.md and [SPECIFICATION.md](../SPECIFICATION.md) with the panel-link-only rule for labels and titles. Add the KB5 wire format to [PANEL.md](../PANEL.md). Write this plan as `docs/plans/2026-12-22-panel-step-tail.md` and link it from [TASKS.md](../TASKS.md) and the handoff.
2. **Host code** (no live restart). Extract `hermes-feed-core.ts`; saving it restarts the live Talk Fastify, so do it with no call open. Add `panel-feed.mjs`, the KB5 encoder in `link.mjs`, the `KB5 READY` handling and the `server.mjs` wiring, plus a test that KB5 data never appears in `/presence` or logs.
3. **Panel code.** Add the KB5 parser and layout in `panel.c` and the fonts. Add Panel Lab Replay scenarios: working tail, question, failed step, finished within 20 s, idle summary, parallel chats and link loss. Panel Lab Live keeps reading `/presence`, so it never shows labels.
4. **Firmware candidate** (no device). Build twice from fresh staged inputs, compare the outputs and rehearse the app-only write ([BUILD.md](../BUILD.md), [RECOVERY-REVIEW.md](../RECOVERY-REVIEW.md)).
5. **Live release** (each step needs its own owner approval; the bridge goes first because old firmware ignores KB5):
   - a. Check the current USB state and who owns it. The handoff says USB has been offline since 2026-12-19.
   - b. Release the bridge with `KITBOX_HERMES_STATE_DB` in the private env, and restart only `kitbox-profile-device.service`.
   - c. Back up, then do an app-only write of 0.6 with an independent readback, following [DEPLOYMENT.md](../DEPLOYMENT.md).
   - d. The owner checks it during a real Discord turn.

## Verification

- **Unit tests** (`TMPDIR=/tmp make test`):
  - The KB5 encoder: length cap, ASCII only, no `|` inside text, the `E` cut-off at 20 s and its drop on a new turn.
  - Masking of secrets in commands, and the `folder/file` fallback.
  - That the `.ts` core loads under plain Node 26.
  - A run against the stand-in database from [hermes-db.fixture.ts](../../web/apps/server/src/hermes-db.fixture.ts), whose secret marker must never appear in KB5.
  - That `/presence` output is byte-identical with the feed on and off.
- **Web** (from `web/`): `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e`, to prove the Talk feed is unchanged after the extraction.
- **Panel:** `make test-lab`, plus a new PTY fixture (`firmware/host/steps_test.py`, modelled on `brief_test.py`) that sends KB4 and KB5 to the host LVGL binary. It should check:
  - Rejection of malformed frames.
  - The priority order.
  - Expiry after 4 s.
  - That the `W` tail is hidden when KB4 is not working.
  - That `E` never shows over work or a card.
  - That the frames fit, by reviewing RGB565 frames at each scenario.
- **Live** (after approval): a real Discord turn shows steps on the panel within about 1 s, a `clarify` question shows the amber card, and a failed step shows red. The finish tail is gone by 20 s, and new work replaces it at once. Unplugging USB goes Offline, then recovers. Record hardware results separately from simulated ones.

## Open items, not in this version
- **Approval prompts** need the observer's `prompts` feature: `KITBOX_OBSERVER_FEATURES=prompts` and a gateway restart, which is a separate approval. After that, KB4 `A` cards cover approvals.
- **Codex allowance** waits for S3.
- **Live call transcription** on the panel gets its own plan.
