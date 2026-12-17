# KitBox observer pilot

**The KitBox LAN preview is piloting turn-only profile mode.** The
[current handoff](../../docs/plans/handoffs/CURRENT.md) records the deployment
state, and the [profile observer rollout](../../docs/plans/2026-12-15-hermes-profile-observer.md)
defines the remaining qualification. The paired path remains available as a
fallback; the sections below describe both modes.

The KitBox bridge can follow one explicitly paired Hermes session using a standalone Python plugin. Start and terminal events are the base pilot. Tool captions and attention cards can be enabled independently once their hooks pass the live checks below. A client is covered when its backend runs the plugin in the paired profile and emits the same session ID. If Discord and the Webapp use distinct conversations, this pilot follows the paired one.

## Capability matrix

Source inspected at Hermes Agent `07ff4c21706b`. The configured Hermes gateway launches from that checkout. A metadata-only process check found that the Webapp listener on port 9120 is owned by the gateway service PID. Hermes Desktop is running and its installed app stamp reports `2237be355906f`. Its connected backend and profile still need verification. The running gateway's loaded revision and profile also need confirmation in the test pilot.

| Surface | Turn start and end | Tool start and return | Prompt open and settle |
|---|---|---|---|
| Source inspection | Candidate in `agent/turn_context.py` and `agent/turn_finalizer.py` | Candidate in `tools/calls.py`, with call and turn IDs | Candidate in `gateway/session_prompt_hooks.py` for gateway-owned prompts |
| Synthetic paired fixture | Pass for consecutive, interrupted and failed turns, stale terminal events and lost source | Pass for overlapping calls, duplicate and late completion, and handled tool error | Pass for matching two prompts, expiry, Dismiss and upstream settlement |
| Hermes Webapp via gateway service | Live hook trace pending | Live hook trace pending | Live hook trace pending |
| Discord | Gateway/profile routing and live hook trace pending | Live hook trace pending | Delivery and gateway prompt ownership need verification |
| Hermes Desktop | Backend/profile and live hook trace pending | Live hook trace pending | Live hook trace pending |
| Agent cron | Verify runtime/profile and fresh sessions; live trace pending | Live hook trace pending | Do not assume interactive prompts |
| Script-only cron | No agent turn in inspected scheduler; unsupported by turn hooks | Not applicable | Not applicable |
| Future harness | Qualify its serving runtime and profile | Qualify its tool call correlation | Qualify its prompt ownership |

After approval for a dedicated test profile, run two consecutive turns on each intended surface, with fast and slow tools, overlapping tools, a handled tool error, a normal reply and an interruption. Test a benign clarification plus a harmless approval if available in that profile. Settle each through the originating client. Record event names, relative timing, and whether the IDs correlated. Record timeout and delivery failure independently. For the isolated pilot, `KITBOX_OBSERVER_PROBE=1` on the bridge records validated event names, connection-relative timing and correlation field presence. Disable probe logging after qualification. Repeat the checks after runtime upgrades.

## Pair an approved test profile

Use the plugin directory [kitbox_observer](kitbox_observer/plugin.yaml) with the Hermes user-plugin loader and enable the manifest name `kitbox-observer` in that profile's `plugins.enabled` per the [Hermes plugin guide](https://hermesagent.com/docs/developer-guide/plugins). Keep the pairing values in private launcher configuration for both the runtime serving the test session and the KitBox bridge.

| Setting | Value |
|---|---|
| `KITBOX_OBSERVER_PROFILE` | Exact absolute Hermes profile home as supplied by the runtime |
| `KITBOX_SESSION` | Explicit test session ID |
| `KITBOX_OBSERVER_KEY` | Same random 32-byte key, encoded as 64 lowercase hex digits, on both processes |
| `KITBOX_OBSERVER_SOCKET` | Same absolute local socket path on both processes, in a directory owned by the user with mode `0700` |
| `KITBOX_PRESENCE_PROVIDER` | Set to `observer` on the KitBox bridge |
| `KITBOX_OBSERVER_FEATURES` | Optional comma-separated `tools` and `prompts` on Hermes, gated by the matrix |

Use a short socket path within the platform's Unix socket limit. The bridge creates the socket with mode `0600`. One paired publisher owns a connection. Keep each concurrent paired bridge on its own socket and key. On an unclean bridge shutdown, choose a fresh socket path or remove the old socket after confirming its owner has exited.

For rollback, disable `kitbox-observer` in the test profile and remove the observer environment from its launcher. The bridge uses one provider at a time. Use `KITBOX_PRESENCE_PROVIDER=none` with `KITBOX_SESSION` unset for a preview without live presence. The retired SQLite provider is only available by restoring a previous release and its private launcher setup; no Hermes database changes are needed.

## Wire and panel behavior

The private socket carries version 1 newline-delimited JSON with an HMAC-derived paired scope, publisher epoch and incrementing sequence. The plugin hashes turn, tool-call and prompt IDs with the pairing key. The only tool data on the wire is a category and a matching call ID. For example, this synthetic event reports an active file search.

```json
{"v":1,"scope":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","epoch":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","seq":2,"kind":"tool_start","turn":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","id":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","category":"search"}
```

The worker drops its queue on overflow or blocked writes. The reader discards state on connection loss, malformed events, gaps and missed heartbeats. A heartbeat keeps the link current. A fresh observed turn establishes presence after reconnect. Active turns age out after 30 minutes, prompt cards after five minutes and terminal cards after 15 minutes. The public preview uses its existing fields and cannot see card IDs, prompt contents or controls.

Observer-aware panels negotiate KB3 over the existing cable. KB3 carries a compact state, elapsed seconds, optional activity category and tool count, an attention flag, a display-only card token and a fresh-cue flag. Older panels retain KB1 Working and Reply ready. Dismiss is local. The panel still listens for the corresponding Hermes settlement and shows the next eligible prompt after the current one settles. The Settings page opens from the version label. **Mute sound** silences clicks and event cues for the current run. Reply ready uses the speaker-demo cue and means the turn produced a reply. Attention uses the attention cue. A failed turn uses the descending error cue on panels that advertise support for it. Playback is skipped while the microphone is active, and muted or skipped cues are dropped. The preview's **Replay Hermes activity** control uses synthetic frames.

### Experimental profile stream

The bridge selects `KITBOX_PRESENCE_PROVIDER=profile`; the synthetic publisher
uses `KITBOX_OBSERVER_MODE=profile` and a unique
`KITBOX_OBSERVER_SOURCE` matching one entry in
`KITBOX_OBSERVER_SOURCES`. Both use the same absolute profile, private socket
and key; `KITBOX_SESSION` must be unset. The plugin requires Hermes' `on_unload`
support. No heartbeat or empty snapshot establishes global idleness: the
current implementation always reports Limited.

Version 3 is newline-delimited ASCII JSON, at most 1024 bytes per frame.
Every frame contains `v`, keyed `scope` and `source`, random 32-hex `tracker`
and stream `epoch`, and a contiguous zero-based `seq`. `hello` is acknowledged
with `+`. It is followed by `snapshot_begin` (`rev`, `coverage`), zero or
more `snapshot_turn` (`session`, `turn`, `age`), `snapshot_tool` (`session`,
`turn`, `id`, `category`), and `snapshot_prompt` (`session`, `id`, `card`,
`age`) records, then `snapshot_end` (`rev`, `turns`, `tools`, `prompts`).
Ages are milliseconds and card tokens are display-only. The reader validates
the whole replacement before using it. Subsequent `delta` frames have `rev`
`age` (0–1999 milliseconds since observation), and `event`; revision increases
exactly once per change. `heartbeat` has no
additional fields. The stream expires after 3.5 seconds and snapshot
assembly after five seconds regardless of valid records arriving. Snapshot
limits are per publisher: 256 turns, 512 active tools, 128 prompts and 896
records; pending delivery is bounded to 256 changes. The bridge accepts up to
16 configured publishers. A reconnect uses a new epoch; the bridge rejects
recent reused epochs and a revision lower than the last accepted one for the
same tracker while that bridge stays up.
An overflow discards the stream, not the retained tracker. The tracker keeps
at most 4096 recent turn/prompt tombstones and 512 tool tombstones per active
turn, so sufficiently old duplicate
identities after eviction remain a qualification gap. No transcript or raw
hook dictionary is sent.

`python3 -B integrations/hermes/test_profile_integration.py` registers the
real plugin against a fake Hermes context and drives overlapping synthetic
sessions through a private socket and loopback bridge on port 18405. It
restarts that bridge with one turn still active, then tests plugin reload.
It is a transport/HTTP test, **not** live Hermes qualification. The private
`firmware/host/observer_test.py` exercises the paired v1 and profile v3 paths
through native LVGL, including KB4 negotiation, local Dismiss and stable
prompt tokens through bridge restart.

For a manual isolated exercise, run
`python3 -B integrations/hermes/profile_simulator.py`, open
`http://127.0.0.1:18405/`, and follow the printed keys. Start chat A and cron B
with `a`, `b`, then use `r` while B is active to restart only this loopback
bridge. `q` stops the fixture. The simulator uses synthetic hooks and a private
temporary socket; it never loads a real Hermes profile or opens hardware.
Use a freshly rebuilt panel bundle for browser checks. Live exposes only
generic activity and counts. Use Replay or the private PTY to see two prompts
advance after Dismiss and a failure before a queued reply.
With that bundle and Chromium already available, run
`node --test firmware/host/profile-browser.test.mjs`. It verifies overlap and
restart with actual synthetic hooks through Live, then separately enters
Replay and dismisses two simulated prompts in both renderers. Run this and
the other loopback fixtures serially; they all use port 18405.

KB4 is opt-in via `KB4 READY`. Its ASCII frame is
`KB4 <N|A|S> <I|L|C> <active> <working-seconds> <category> <tools> <overflow> <cue> <cards>`.
Link codes mean none/all/some; tracking codes mean initializing/limited/current.
Active counts are 0–4096, with 4097 meaning unknown. Overflow and cue are bits.
For a single turn, the tool category is a KB3 code; the tool count is zero
unless the code is `M`, in which case it is 2–128.
Cards are `-` or up to 16 adjacent 17-character records (`A`, `F`, `I` or `R`,
then a nonzero 16-hex local token). Only the first live candidate can request
a cue. The panel advances locally; its 128-entry dismissal history survives
transport loss during that panel run. If more than 16 candidates are eligible,
overflow is shown and the remaining cards enter the window as the earlier
candidates settle or expire. Old panels get coarse KB1 profile state only.
Paired KB1/2/3 are unchanged.

### Prepare a profile without reloading Hermes

Use the Python environment that already supplies Hermes' `ruamel.yaml`. Work
only in an approved, stopped profile or a temporary fixture, and provide both
its exact absolute home and the local compatible Hermes source checkout. The
setup check verifies the source contract, not the serving runtime or routing.
Do not use `hermes plugins enable` for this preparation: the inspected command
can ask a running gateway to reload.

```sh
python3 -B integrations/hermes/profile_setup.py check --profile "$PROFILE" --runtime "$HERMES_SOURCE"
python3 -B integrations/hermes/profile_setup.py install --profile "$PROFILE" --runtime "$HERMES_SOURCE" --source gateway
python3 -B integrations/hermes/profile_setup.py status --profile "$PROFILE"
python3 -B integrations/hermes/profile_setup.py update --profile "$PROFILE" --runtime "$HERMES_SOURCE"
python3 -B integrations/hermes/profile_setup.py remove --profile "$PROFILE"
python3 -B integrations/hermes/test_profile_setup.py
```

`check` and `status` do not write. The installer copies the tracked plugin,
adds only its opt-in name to the profile's `plugins.enabled`, respects denials
and unmanaged installs, and leaves user-private launcher files under
`.kitbox-observer`. It never launches Hermes, contacts a gateway, or edits a
service. Run setup without concurrent config writers. An interrupted setup
normally reports incomplete; rerun `install` to resume or `remove` to undo
KitBox-owned changes. A socket still present requires separate ownership
inspection. Remove leaves later unrelated config entries intact. Run rollback
only with approved launcher changes; remove sourcing of the KitBox environment
and select the prior provider explicitly.

For a separately approved launch, the intended runtime sources its own
`publisher.env` and the bridge sources `bridge.env` using a POSIX shell without
tracing. Do not print or pass the key as a command argument. These files are
never sourced by the setup command. If the gateway and cron genuinely run in
separate instrumented processes, use separate unique publisher names and list
both names in the bridge's `KITBOX_OBSERVER_SOURCES`; verify each actual launcher
inherits its intended values. The setup command provisions the single-runtime
case; copy or adapt launcher configuration only with separate approval.
Enable `--features tools,prompts` only on qualified paths; the default is
turn-only. Use the private metadata probe for redacted hook-kind/timing checks.

### Enable live presence on another Hermes agent

1. Identify the **serving gateway and its actual profile home**, not just the
   profile selected by an interactive shell. Back up that profile's config
   privately. With downtime approved, stop that gateway, run `check` and
   `install` above with the serving profile and local Hermes source checkout,
   and confirm `status` says `ready`. No additional packages were installed
   for the Kit pilot: setup used Hermes' existing Python environment.
2. Make the existing gateway launcher source the generated private file and
   then `exec` its **original** command with all original arguments. For
   Kit's user systemd service this was a removable runtime drop-in that
   replaced only `ExecStart` with this shell wrapper (paths shown are
   placeholders, and the original command may differ):

   ```ini
   [Service]
   ExecStart=
   ExecStart=/bin/sh -ec '. /absolute/profile/.kitbox-observer/publisher.env; exec /absolute/hermes gateway run'
   ```

   The generated file is POSIX shell syntax, not a systemd `EnvironmentFile`.
   Do not copy the shared key into the unit. Reload the user manager after
   changing its drop-in, start the gateway, and confirm the normal Hermes
   clients reconnect. A runtime drop-in must be reapplied after reboot;
   decide on a persistent override separately.
3. From the KitBox repository, launch **one** bridge for that observer
   socket. This replaces the provider of an existing preview, not its URL.
   The example is loopback-only; for an approved trusted LAN preview, replace
   the last argument with the host's supported LAN address and keep the
   existing port 18404. Do not configure USB without separate device approval.

   ```sh
   . "$PROFILE/.kitbox-observer/bridge.env"
   unset KITBOX_SERIAL KITBOX_LINK_TEST KITBOX_PROFILE_SIMULATION
   exec node server.mjs 127.0.0.1
   ```

   Confirm `/presence` reports `observerConnection: "all"` and
   `tracking: "limited"`. Send a real turn through the intended client and
   verify **Working → Reply ready**. Repeat on each supported route before
   declaring it covered. The LAN feed is unauthenticated and exposes coarse
   activity and timing, not message content.
4. To roll back, stop the observer bridge and gateway, remove only the
   observer launcher override, and run setup `remove`. Reload the user
   manager if applicable, start the original gateway, and restore the
   previous preview provider and launcher settings. Keep the backup private;
   do not overwrite unrelated edits made since setup.

## Verification

Run `TMPDIR=/tmp make test` for the offline hooks, stream reducer and provider contracts. The [Panel Lab](../../docs/PANEL-LAB-0.2.md) builds the shared C rendering and validates touch and speaker scheduling with fake peripherals. Once the private native lab build exists, run `OUT=<lab-scratch> python3 -B firmware/host/observer_test.py` for the real socket, loopback HTTP projection and a private PTY on port 18405. The fixture uses a fake Hermes context, confirms the socket mode, tests another scope concurrently and renders Dismiss through LVGL.
