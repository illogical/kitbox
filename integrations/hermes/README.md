# KitBox observer pilot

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

For rollback, disable `kitbox-observer` in the test profile and remove the observer environment from its launcher. Select `KITBOX_PRESENCE_PROVIDER=sqlite` on the bridge, or omit the provider setting, and pair the existing read-only adapter as documented in the [README](../../README.md#live-presence-pilot-node-26). The bridge uses exactly one provider at a time.

## Wire and panel behavior

The private socket carries version 1 newline-delimited JSON with an HMAC-derived paired scope, publisher epoch and incrementing sequence. The plugin hashes turn, tool-call and prompt IDs with the pairing key. The only tool data on the wire is a category and a matching call ID. For example, this synthetic event reports an active file search.

```json
{"v":1,"scope":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","epoch":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","seq":2,"kind":"tool_start","turn":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","id":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","category":"search"}
```

The worker drops its queue on overflow or blocked writes. The reader discards state on connection loss, malformed events, gaps and missed heartbeats. A heartbeat keeps the link current. A fresh observed turn establishes presence after reconnect. Active turns age out after 30 minutes, prompt cards after five minutes and terminal cards after 15 minutes. The public preview uses its existing fields and cannot see card IDs, prompt contents or controls.

Observer-aware panels negotiate KB3 over the existing cable. KB3 carries a compact state, elapsed seconds, optional activity category and tool count, an attention flag, a display-only card token and a fresh-cue flag. Older panels retain KB1 Working and Reply ready. Dismiss is local. The panel still listens for the corresponding Hermes settlement and shows the next eligible prompt after the current one settles. The Settings page opens from the version label. **Mute sound** silences clicks and event cues for the current run. Reply ready uses the speaker-demo cue and means the turn produced a reply. Attention uses the attention cue. A failed turn uses the descending error cue on panels that advertise support for it. Playback is skipped while the microphone is active, and muted or skipped cues are dropped. The preview's **Replay Hermes activity** control uses synthetic frames.

## Verification

Run `TMPDIR=/tmp make test` for the offline hooks, stream reducer and provider contracts. The [Panel Lab](../../docs/PANEL-LAB-0.2.md) builds the shared C rendering and validates touch and speaker scheduling with fake peripherals. Once the private native lab build exists, run `OUT=<lab-scratch> python3 -B firmware/host/observer_test.py` for the real socket, loopback HTTP projection and a private PTY on port 18405. The fixture uses a fake Hermes context, confirms the socket mode, tests another scope concurrently and renders Dismiss through LVGL.
