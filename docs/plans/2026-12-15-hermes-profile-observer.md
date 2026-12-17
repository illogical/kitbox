# KitBox · profile-wide Hermes observer rollout

**Goal:** Replace KitBox's temporary SQLite presence heuristic with a
reproducible, source-controlled Hermes plugin that observes concurrent
conversations and agent cron jobs in one configured profile. This is an
implementation plan, not approval to install, restart, deploy or use hardware.

## Decision for the next implementation thread

**Implement Option C: the plugin remembers what it observes, even when the
bridge is down.** This is a desk activity indicator, not an audit log. Show
verified activity immediately, including when coverage is incomplete. Never
require proof of global idleness to show a new turn. Use **Standing by** for
the resting display, not **Idle**, **All done** or a permanent **Unknown**.
Standing by describes KitBox, not a claim that Hermes has no work.

```text
Mini PC, one configured Hermes profile
  Hermes runtime(s) -> plugin memory per publisher
                     -> private Unix socket: snapshot then ordered changes
  KitBox bridge     -> aggregate observed work and recent notifications
                     -> sanitized browser Live / negotiated USB / later WSS
Desk panel and simulator are consumers, not owners of tracking.
```

Build and test the offline path end to end first. The first useful deliverable
is a private simulator showing two overlapping synthetic sessions through the
real plugin and bridge, surviving a bridge restart. Also provide deterministic
Replay scenarios without Hermes. Then prepare the opt-in installer and live
qualification instructions. Do not stop at the previous snapshot investigation
or mistake a passing reducer test for a functioning integration.

Read the [handoff](handoffs/CURRENT.md), [checklist](../TASKS.md) and
[device workflow](../../.github/skills/kitbox-device/SKILL.md). Check
`git status -sb`, staged and unstaged changes, then `TMPDIR=/tmp make test`.
Preserve existing work. Do not touch the running bridge, real profile, serial
adapter, network configuration or device. No Hermes core patch, dependency
installation, service restart, flash or live probe is authorized by this plan.

## Starting point

The former SQLite adapter read one session's database metadata;
it was a low-configuration pilot, not a Hermes-recommended integration
contract. It infers activity from leases and messages, and a pending tool
request is not necessarily a running tool. The bridge currently defaults to
that adapter at the start of this plan. KitBox removed it at the owner's
request after the live browser and physical panel pilot. Per-route
qualification remains open.

The [existing observer pilot](../../integrations/hermes/README.md) already has a
tracked [plugin](../../integrations/hermes/kitbox_observer/plugin.yaml), an
opt-in bridge provider and synthetic tests. Its hooks and private socket have
not yet been qualified live. It intentionally filters to one profile and
session, and its reducer stores one turn; removing the filter alone would
misrepresent concurrent work.

The local Hermes checkout at `07ff4c21706b` provides source evidence, not a
live hook trace or confirmation of the serving runtime. The relevant
candidates are:

| Signal | Candidate hook | Important limitations |
|---|---|---|
| Turn starts | `pre_llm_call` in `agent/turn_context.py` | A directive hook: return `None`; ignore user text and history. |
| Tool starts and ends | `on_tool_start` and `post_tool_call` in `tools/calls.py` | Start is after policy checks; pair calls by identity. Do not register the fail-closed `pre_tool_call` policy hook. |
| Turn ends | `on_session_end` in `agent/turn_finalizer.py` | Covers persisted turn finalization on this path; verify early exits, failures and interruptions. |
| Prompt opens and settles | `on_session_prompt` and `on_session_prompt_settled` in `gateway/session_prompt_hooks.py` | Gateway-owned prompts only; payload contains a session and prompt ID but no turn ID. It does not prove delivery. Ignore params and answers; allowlist approval and clarification. |

These are not proof of coverage across versions, clients or cron. The same
source shows script-only `no_agent` jobs bypass agent construction; do not
expect agent-turn hooks for those jobs. A live trace is still required.

### Why the old synchronization gate must change

The profile-scoped hook and aggregation prototypes are covered by synthetic
tests, but are **not connected to the bridge or enabled by the plugin loader**.
The experimental stream remains Unknown because it does not yet receive a
trustworthy complete-source snapshot. A newly observed turn is not enough:
another turn may have started before the observer attached and still be
running when the new one finishes.

The inspected Hermes checkout supports plugin reload during a running gateway
(`gateway/run_plugin_rewire.py`), so startup alone cannot be assumed. It also
has an `active-work` gateway control verb, but its compatibility, scope,
correlation and race-free coordination with hook events have not been
qualified. In the inspected revision, `GatewayShutdownMixin` treats an
exception reading the cron or API-work count as zero, and its described-work
list explicitly omits unreadable sources. The profile-scoped control verb
filters chat entries and adds managed workers but does not include ordinary
`session` entries from the unscoped list. An isolated synthetic execution of
those source functions confirmed both a failed cron counter and such an
omitted session can appear as zero. Neither answer is safe evidence of
quiescence, even before addressing races with hook delivery.

**Resolved by changing the contract, not by finding a better zero.** A snapshot
is complete for the plugin's retained observations only. Neither the gateway
query, a quiet interval, one new turn, a heartbeat nor an empty snapshot proves
global idleness. Do not poll that query or SQLite to fill gaps. The plugin may
miss a turn already in progress at first load or reload; surface that limitation
without hiding subsequent verified events. No supervised idle startup required.

Hermes documents [standalone plugins](https://hermesagent.com/docs/developer-guide/plugins)
and [plugin hooks](https://hermesagent.com/docs/user-guide/features/hooks).
The KitBox plugin remains in this repository and is installed as a user plugin:
no Hermes source changes should be needed **if** the actual runtime provides
the required hook behavior. Test that assumption against the installed version.
If a hook is absent, leave the affected feature or route unqualified, document
the gap and keep working on the other paths. Do not patch a local checkout.

### Code map: extend this work, do not start a second implementation

| Location | Current behavior and required change |
|---|---|
| [Python plugin](../../integrations/hermes/kitbox_observer/__init__.py) and [manifest](../../integrations/hermes/kitbox_observer/plugin.yaml) | `register` requires `KITBOX_SESSION` and selects v1. `install_profile` and `Publisher(source=...)` are prototypes. `put` drops events offline, `stream` changes epoch per connection, and the start history eventually stops publishing. Replace those assumptions for profile mode. |
| [Profile reducer and socket](../../profile-observer.mjs) | `snapshot` currently hides everything unless every source is fresh. `confirmEmptySource` is test-only in practice. Replace that gate with per-source snapshot readiness, coverage and positive evidence. Fix pre-fresh prompt suppression, permanent history exhaustion and stale source invalidation. |
| [Bridge](../../server.mjs) and [v1 provider](../../observer.mjs) | Only `sqlite` and `observer` are wired. Add explicit `profile` selection, cleanup and a reviewed public projection. Keep the existing defaults and v1 tests during migration. Never combine providers or silently fall back. |
| [USB link](../../firmware/host/link.mjs), [serial adapter](../../firmware/host/serial.mjs), [shared panel](../../firmware/main/panel.c) | KB3 carries one card, not independent connection status or a queue. Dismiss is panel-local. Extend with negotiation; preserve KB1/2/3 behavior. |
| [Browser template](../../firmware/host/panel.template.html) and [web adapter](../../firmware/host/web.c) | Live currently maps only working/finished/unknown. Replay sends scripted KB3 frames. Update both, plus WASM and JS fallback tests. Do not edit generated HTML. |

## Scope and evidence

- Observe all eligible sessions in one explicitly configured Hermes profile,
  including agent cron runs. Webapp, Discord and Desktop may share a gateway:
  the same lower-level hooks should apply when they use the same instrumented
  runtime and execution path. Verify backend, profile and behavior rather than
  assuming that all three do. Separate conversations can still have different
  session IDs, even on one gateway.
- Hermes documents that agent cron jobs run in fresh sessions. Qualify those
  paths separately. Script-only cron jobs have no agent turn; investigate
  whether a suitable supported event exists, and record any coverage gap
  rather than inventing activity or assuming agent hooks fire.
- Do not add a session selector, conversation titles, multiple Hermes
  profiles, approval controls or arbitrary transcript display. A selector
  could be explored later. The panel is a shared room display: no prompt,
  answer, command, argument, path, output, session name or raw identifier
  leaves the host.
- Keep attention and tool details independently gated on verified hook
  coverage. A tool error is not automatically a failed turn, a normal reply is
  not proof of task success, and a heartbeat is not evidence that no work is
  running. Follow the [feedback plan](2026-12-15-kitbox-feedback.md) for
  Dismiss, mic safety and panel interaction.

## Connection and activity are independent

Use separate fields for **display to bridge** (fresh or offline), **bridge to
observer** (none, some or all expected publishers reachable) and **tracking**
(initializing, limited or current for observed events). Compute the first at
the receiving display using its own clock; a cached host response cannot keep
it online. Only a valid, fresh observer stream counts as Hermes connected.
The Webapp login redirect, USB adapter, HTTP success and bridge heartbeat do
not prove that. Never show an observer connection for SQLite or synthetic
Replay. Label simulated indicators explicitly.

Keep a small persistent text + dot indicator in the header beside Kit and
clear of the version target. Use color as reinforcement, not the only signal.
Settings and browser Details should separately show bridge, Hermes observer,
tracking confidence, observed active-turn count (unknown is not zero), and
generic overflow if applicable. Omit identifiers. Use the following precedence:

| Evidence | Indicator | Main display when no higher-priority observed activity |
|---|---|---|
| No fresh bridge frame/poll | Gray: Offline | **Offline** / Reconnecting... (no stale cards) |
| Bridge fresh, no valid observer link | Red: Disconnected | **Waiting for Hermes** / Bridge connected |
| Observer reachable but first snapshot pending, known history gap, uncertain startup, or some sources unavailable | Amber: Limited; explicitly show **Hermes connected** in Details/Settings | **Standing by** / Tracking new activity |
| All expected streams healthy and current for their observed scope | Green: Hermes connected | **Standing by** / Hermes connected |

Show **Working** or attention even with an amber indicator if trustworthy
observations exist. A healthy link and unknown activity must be distinguishable
from a broken link. Do not show green merely because the socket recovered:
an intact plugin can restore prior confidence after a complete replacement
snapshot; plugin reload or unproven initial coverage stays Limited. Only mark
coverage current when the qualified publisher started tracking before work
admission and has retained continuity. If that cannot be established, keep
Limited and still display activity. No timer promotes confidence. Never
require green for the pilot to be useful.

## Conflict and display rules

Track each observed session, turn, tool and prompt independently using
host-local opaque correlation keys. Events for one turn must never finish,
clear tools for, or settle a prompt belonging to another. Treat ambiguous
identity or ordering as missing evidence, not as permission to guess.

| Concurrent evidence | Panel behavior |
|---|---|
| At least one verified eligible prompt is open | Show generic **Needs attention / Check Hermes**, even if other turns are running or have finished. Dismiss hides only that card locally; it does not resolve the prompt. Show the oldest other eligible open prompt next. |
| No visible attention card and at least one known turn is active | Show **Kit is working**. For multiple turns show e.g. **3 activities in progress** with elapsed time from the oldest active start. For a single turn show a verified category or count of active tools, otherwise **In progress**. Do not count tools as turns. A finish, interruption or failure elsewhere cannot replace Working. |
| No visible attention card and no known active turn | Show the oldest retained failure or interruption first, then completed replies in arrival order. A reply is **Reply ready**, not success. Dismiss removes only the displayed notification. |
| No eligible card or active turn | Use the connection table. A terminal card reports one observed outcome, never a profile-wide all-clear. If a source goes stale, remove its evidence before choosing what remains. |

Retain terminal notifications in a bounded queue, deduplicated by opaque turn
identity. Set concrete limits in the implementation and test them: at minimum
use a maximum of 16 terminal notifications and a 15-minute expiry; when full,
discard the oldest completed reply first, otherwise the oldest terminal
notification. Record a bounded generic overflow indicator instead of silently
implying that all notifications were shown. This is not a durable audit log.
Prompt expiry follows the existing pilot unless live validation justifies a
change; a settled or expired prompt cannot remain an active attention card.

Assign stable local card identities for dismissal and prevent duplicate or
stale events from reopening cards. Do not replay old cues after reconnect or
defer sound while muted or while microphone safety prevents playback. Queue
notifications while work continues; their expiry applies even if they were
never displayed. Only a newly visible, live event within the existing two-second
freshness window may cue, once per card. Suppress cues on first frame, snapshot,
replay of a duplicate, recovery, or promotion of a previously queued notice.
Keep existing mute, mic-off, cue support and rate limits; test these separately.

## Implementation slices

### 1. Establish the offline baseline and map sources

1. Preserve existing work and establish an offline baseline. Inspect the
   installed Hermes version and serving process topology without recording
   prompts, credentials, transcripts or session identifiers. Determine
   whether each client and the scheduler use the target profile, runtime and
   plugin loader. Inspect the hooks and their callers at that revision.
2. A publisher is an instrumented runtime, not a client or a conversation.
   Start with one synthetic gateway; also test two expected publishers. Don't
   require a second cron publisher if agent cron runs inside that gateway.
   Reject competing owners for the same source, unknown scopes and duplicate
   source names. A missing expected publisher must not hide another's work.
   Defer actual live routing checks to the approved pilot.

### 2. Keep a bounded in-memory tracker in the plugin

1. Make profile mode explicit on both ends; never interpret an empty session
   setting in the v1 pilot as consent to observe a profile. Check the actual
   Hermes context-local profile on each callback. Select fields individually,
   reject malformed identities, use keyed opaque IDs with separate domains
   for profile, publisher, session, turn, tool and prompt. Scope turn IDs to
   session and tool IDs to turn. No raw hook dictionary, file I/O, network,
   blocking waits or verbose logging on the callback path. Always return `None`.
2. Update bounded metadata under a short lock **before** attempting delivery,
   even when no bridge is listening. Retain active turns and start times,
   active tools, open prompts and enough bounded deduplication history to
   reject duplicate starts and late returns. No transcript, persistent DB or
   unbounded event history. One worker owns socket I/O, timeout and bounded
   retry/backoff. Stop old workers on unload/replacement where supported;
   verify reload does not leave two publishers fighting for a socket.
3. Keep the pilot's five-minute prompt and 30-minute active evidence limits
   initially. Expiry means lost evidence, not success. Mark tracking Limited
   and accept fresh observations. Deduplicate prompt IDs by session and
   execution generation when present; no guessed turn association. A prompt
   closes by its matched settlement, expiry or invalidation, not another
   turn's completion. Ignore unpaired ends as notifications. Missing terminal
   status removes only the matching known turn, with no invented result.
4. Bound active state, tombstones, frame size, pending changes and snapshot
   size explicitly. Reclaim old history without discarding active work.
   Test past the prototype's 128 prompt, 512 terminal and 4096 start limits:
   do not permanently disable publishing on a busy day. If active state is
   lost, indicate Limited and discard ambiguous evidence. A delivery backlog
   overflow alone should discard the stream, not the intact tracker.

### 3. Snapshot and resume the private stream

Use a version distinct from the paired pilot and incompatible prototype.
Document the exact schema and bounds in the [pilot guide](../../integrations/hermes/README.md)
and keep Python and Node fixtures in agreement. Preserve private per-user
Unix sockets (owned directory `0700`, socket `0600`, restrictive umask),
strict field allowlists, scope checks and bounded parsing. No LAN event sink.

1. Distinguish a **tracker instance** (new on plugin restart or lost state)
   from a **stream epoch** (new per socket). Validate the expected publisher
   hello before accepting any data. Send a snapshot even when the observed
   set is empty. Include coverage, opaque identities, activity categories and
   bounded elapsed ages or remaining lifetimes, not wall-clock timestamps.
2. At one lock boundary capture a consistent copy and revision N and arm
   delivery of changes after N. Serialize outside the lock. Suggested sequence:
   `hello`, `snapshot_begin(N)`, bounded records, `snapshot_end(N, counts)`,
   then deltas N+1 onward. Sequence all frames including heartbeats separately
   from state revisions. Events arriving during serialization must not be
   lost, duplicated or applied before the snapshot. If buffering overflows,
   reconnect and start a new snapshot rather than patching a gap.
3. Validate into temporary storage, then atomically **replace only that
   source** on a complete matching end. Never render partial snapshots.
   Reject inconsistent counts, revisions, ownership, duplicates, stale epochs,
   unsupported fields and bad ordering. Reset freshness only on valid frames;
   keep the existing one-second heartbeat and 3.5-second stream deadline.
   Bound snapshot assembly time even if heartbeats continue. On failure,
   withdraw the affected source immediately and resnapshot. Other sources
   remain usable. Do not reset elapsed time or extend expiry on reconnect.
4. Restore active work and verified open prompts silently. Keep recent
   terminal cards in bridge memory, not a persistent history. Do not create
   a result merely because a previously tracked turn vanished. A bridge
   restart may lose pending notices and completions during the outage; this
   is acceptable. Panel-only disconnects must not reset bridge tracking.
   Preserve display token identity for a surviving prompt across resnapshot
   (e.g. a separate opaque display token retained in plugin memory).

### 4. Wire the bridge, simulator and panel

1. Replace the reducer's all-source gate, including tests that require it.
   Keep tests proving an empty set never certifies idle. Aggregate as above,
   preserve per-source invalidation and notification limits. Wire the new
   provider behind `KITBOX_PRESENCE_PROVIDER=profile`; reject missing or
   conflicting configuration. Keep the private probe metadata-only.
2. Keep `/presence` backward compatible and explicitly project only reviewed,
   room-safe fields. For profile Live add coarse link/tracking state and
   observed counts; do not send private identifiers, card tokens, prompt
   details or controls to the unauthenticated LAN. Use generic fallback for
   legacy clients. Distinguish absent fields from actual zero. If richer live
   cards need private data, exercise them through Replay and the private PTY,
   not a new unauthenticated route. No web command or dismissal endpoint.
3. Add a negotiated panel capability for separate link/tracking state and
   aggregate counts, not a reinterpretation of old KB3 frames. Test mixed
   versions in both directions. **Dismiss is local**: the Node prototype's
   `dismiss()` alone cannot advance the real display. Supply bounded ordered
   card candidates to the capable display so it can suppress dismissed tokens
   and advance locally, without a Hermes action or Seen receipt. Keep the
   underlying Working/resting state available. Bound the candidate set and
   token cache together; reconcile settlement/expiry, stale taps, replacement
   and reconnect. No raw session or prompt IDs on the panel.
4. Preserve the 480x480 layout, version/Settings target, wave, local mic,
   spectrum, mute and safety gates. Share rendering across device and web.
   Replay must cover the visible transitions below with deterministic timing
   or selectable scenarios. Live must render the actual bridge response;
   in isolated tests inject synthetic events at the hook, not into Live's UI.
   Rebuild the generated bundle for testing; an already running preview
   caches it at startup. Use a separate loopback instance, not a live restart.

### 5. Make installation repeatable

Create a reviewed, opt-in setup/update/removal workflow in this repository
for a fresh compatible Hermes installation. Verify the installed runtime's
documented plugin discovery and enablement before selecting exact commands.
The workflow should:

- provide documented check/dry-run, install, update, status and remove
  operations with an explicit target profile. Inspect the runtime's user
  plugin directory and `plugins.enabled`/`plugins.disabled` rules; respect a
  pre-existing deny or conflicting installation. Do not rely on a
  project-local plugin or silently trigger a gateway reload;
- install or update the tracked plugin in the supported user-plugin location,
  check runtime and hook compatibility, and enable it for the intended profile;
- configure the same private socket and random key for the Hermes runtime and
  bridge without exposing secrets in logs, shell history, source control or
  process arguments; keep files and directories user-private;
- be idempotent and preserve unrelated plugins, profile settings and service
  configuration; detect conflicts and incomplete setup with actionable errors;
- explain how to inspect status, disable or remove only KitBox-owned changes,
  and restore the pre-install configuration without overwriting later edits;
- never restart or reconfigure a live service without separate approval.

Test initial setup, repeat setup, update, conflict, failed partial setup and
removal in temporary isolated profiles, including a fresh-install rehearsal.
Do not install dependencies or alter a real profile merely to test the script.

Document the actual commands and configuration in the pilot guide. Reuse
`KITBOX_OBSERVER_PROFILE`, `KITBOX_OBSERVER_SOCKET`, `KITBOX_OBSERVER_KEY`
and optional `KITBOX_OBSERVER_FEATURES`. Specify a unique publisher name
per actual runtime and the matching bridge `KITBOX_OBSERVER_SOURCES` list.
Do not require `KITBOX_SESSION` for profile mode. Provide rollback and
redacted diagnostics; verify the correct launcher receives the settings.

### 6. Acceptance tests and simulator walkthrough

| Exercise | Expected result |
|---|---|
| Start bridge without publisher, then attach mid-turn with no prior evidence | Waiting for Hermes, then Limited / Standing by. Details confirms Hermes connected. No invented start, finish or idle. |
| New chat A starts under incomplete coverage; cron B starts with the same raw turn ID | Working immediately, then two activities. No manual re-pairing. Limited remains visible. |
| A fails while B runs; B opens two verified prompts | Working remains until attention preempts it. Dismiss first shows second, neither answers Hermes. Settle both, return to Working. |
| B finishes | Failure first, then reply after local Dismiss, then Standing by. No claim that all work succeeded. |
| Reload browser or disconnect only the panel while B runs | Offline on transport timeout; reconnect shows B with continuing elapsed time. No duplicate cue. |
| Restart bridge with tracker alive and B running | Fresh snapshot restores B without a new start. A tool ending during snapshot is applied exactly once. No stale card or audio replay. |
| Reload plugin while B runs | Invalidate old evidence. Limited, not Idle. A late unmatched B end produces no card. A fresh C start displays immediately. |
| Corrupt or truncate a snapshot, lose a sequence, miss heartbeats or overflow the delivery queue | No partial or stale display. Other sources still show known work with Limited. Recover by replacement snapshot. |
| Lose a terminal event or exceed a state bound | Expire uncertain evidence, never produce a false reply. Later valid work is still shown. |
| Saturate notification queue, repeat or reorder events, mute sound, reconnect or activate mic | Enforce bounds, stable Dismiss, expiry, overflow flag and no repeated/deferred sound. No sensitive fields escape. |

Extend [Python hook tests](../../integrations/hermes/test_observer.py) and
[Node tests](../../profile-observer.test.mjs) with fake clocks and forced
snapshot interleavings. Add a real cross-language fixture using the actual
registration path with a fake Hermes context, private temporary socket and
loopback bridge. Extend the [PTY test](../../firmware/host/observer_test.py)
and [link tests](../../firmware/host/link.test.mjs). Keep paired v1 coverage.
Assert privacy with sentinel strings in hook inputs, captured logs, socket
frames, HTTP JSON and panel frames. Verify Replay and Live independently.

Run `TMPDIR=/tmp make test`; follow [Panel Lab](../PANEL-LAB-0.2.md) for
`make test-lab` and `OUT=<private-lab-output> python3 -B firmware/host/observer_test.py`.
Check prerequisites before using scratch paths; report missing inputs. Use
only a private PTY and an unused loopback test port (fixture uses 18405).
Record commands, results and manual simulator instructions separately from
live or physical evidence. Clean up test processes and temporary files.

**Offline stopping point for the next thread:** complete slices 1-6 without
waiting for a live installation. Update the pilot guide, checklist and handoff
with tested commands, how to launch the isolated fixture, what to look for
in the browser and any unverified cases. Distinguish tests that exercised
the real socket from scripted UI playback. Leave the existing LAN simulator
and paired bridge untouched. Report remaining live gates explicitly; do not
mark the whole rollout done.

### 7. Separately approved live pilot and cutover

1. With separate approval, install a metadata-only probe in a dedicated test
   profile. Check consecutive turns, fast and slow tools, overlapping sessions
   and tools, a handled tool error, interruption, a normal reply and agent
   cron. Record only event types, relative timing and correlation success.
2. Verify prompt open and settlement, timeout and delivery failure separately
   with benign test prompts resolved in the originating client. Record pass,
   missing or ambiguous per route and feature in the pilot matrix. Requalify
   after Hermes upgrades. Synthetic replay is not live qualification.
3. After separate approval, pilot with the configured test profile and
   verify Webapp, Discord, Desktop and an agent cron run; test concurrency,
   disconnect/recovery and supported prompt handling. Record the runtime,
   profile topology, matrix, blind spots and sanitized evidence. Any physical
   device deployment or supervised check needs its own approval.
4. Remove the SQLite provider, its tests, configuration and obsolete
   documentation only after the required paths pass and an observer-only
   cutover is approved. If any required path is missing or ambiguous, retain
   the temporary provider and report the blocker. Document rollback to a
   known prior release and restoration of its configuration; rollback does not
   require retaining SQLite indefinitely in the new release.

## Done criteria

- One configured profile's qualified client and agent-cron turns produce
  accurate aggregate feedback, including overlapping work and conflict cases.
- Setup is repeatable on a fresh compatible Hermes install, scoped, reversible
  and does not require Hermes core edits.
- Privacy, bounded state, disconnect behavior and compatibility tests pass;
  unsupported surfaces and script-only cron coverage are explicit.
- Live qualification and cutover are approved and recorded before SQLite is
  removed. No multiple-profile feature or session-selector work is required.
