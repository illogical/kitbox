# KitBox · profile-wide Hermes observer rollout

**Goal:** Replace KitBox's temporary SQLite presence heuristic with a
reproducible, source-controlled Hermes plugin that observes concurrent
conversations and agent cron jobs in one configured profile. This is an
implementation plan, not approval to install, restart, deploy or use hardware.

## Starting point

The [SQLite adapter](../../presence.mjs) reads one session's database metadata;
it was a low-configuration pilot, not a Hermes-recommended integration
contract. It infers activity from leases and messages, and a pending tool
request is not necessarily a running tool. The bridge currently defaults to
that adapter. Keep it only during qualification and migration, then remove it.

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

### Offline groundwork and resynchronization blocker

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

Before wiring the profile provider, establish and test a supported, atomic
resynchronization mechanism or explicitly choose a supervised quiescent-start
constraint. Do not equate hook registration, an `active-work` zero or a
heartbeat with complete profile coverage. SQLite remains the active fallback
meanwhile; no Hermes profile or service was changed by this investigation.

Hermes documents [standalone plugins](https://hermesagent.com/docs/developer-guide/plugins)
and [plugin hooks](https://hermesagent.com/docs/user-guide/features/hooks).
The KitBox plugin remains in this repository and is installed as a user plugin:
no Hermes source changes should be needed **if** the actual runtime provides
the required hook behavior. Test that assumption against the installed version.
If a needed event is absent, document the gap and stop for a design decision;
do not silently patch a local Hermes checkout.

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

## Conflict and display rules

Track each observed session, turn, tool and prompt independently using
host-local opaque correlation keys. Events for one turn must never finish,
clear tools for, or settle a prompt belonging to another. Treat ambiguous
identity or ordering as missing evidence, not as permission to guess.

| Concurrent evidence | Panel behavior |
|---|---|
| At least one verified eligible prompt is open | Show generic **Needs attention / Check Hermes**, even if other turns are running or have finished. Dismiss hides only that card locally; it does not resolve the prompt. Show the oldest other eligible open prompt next. |
| No visible attention card and at least one known turn is active | Show **Working**. Summarize concurrent activity without identifying sessions; use a tool category only when unambiguous. A finish, interruption or failure elsewhere cannot replace Working. |
| No visible attention card and no known active turn | Show the oldest retained failure or interruption first, then completed replies in arrival order. A reply is **Reply ready**, not success. Dismiss removes only the displayed notification. |
| Source or state cannot be trusted | Show **Unknown** or **Offline** as appropriate; do not infer idle, completion or a clean all-clear. Preserve only evidence that remains trustworthy. |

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
never displayed. Define and test how fresh, rate-limited cues coexist with
attention priority and the existing panel speaker policy before enabling them.

## Implementation slices

### 1. Qualify runtime and event coverage

1. Preserve existing work and establish an offline baseline. Inspect the
   installed Hermes version and serving process topology without recording
   prompts, credentials, transcripts or session identifiers. Determine
   whether each client and the scheduler use the target profile, runtime and
   plugin loader. Inspect the hooks and their callers at that revision.
2. With separate approval, install a metadata-only probe in a dedicated test
   profile or explicitly scoped test environment. Check consecutive turns,
   fast and slow tools, overlapping sessions and tools, a handled tool error,
   interruption, a normal reply and an agent cron run. For each client,
   verify actual start/end and matching IDs; record only event types, relative
   timing and whether correlation fields exist.
3. Verify prompt open and settlement, timeout and delivery failure separately
   using benign test prompts resolved in the originating client. A request
   event is not proof that a prompt was shown. Test scheduler behavior and
   investigate script-only cron independently. Record versioned pass, missing
   or ambiguous results for each path; requalify after Hermes upgrades.

### 2. Expand the observer safely

1. Replace the session filter with explicit configured-profile scope. Extend
   the versioned socket contract to correlate opaque sessions, turns, tools
   and prompts without disclosing raw values. Handle ID collisions across
   sessions and missing or ambiguous prompt correlation. Keep callbacks
   passive, fast and metadata-only; never alter Hermes approval policy.
2. Support the actual number of publishers required by the verified runtime
   topology; one connection cannot be assumed to represent every process.
   Track source epochs, sequence gaps and source ownership independently.
   Use private local sockets, restricted permissions, bounded queues and
   worker-side I/O. Disconnects, gaps, overflow and restarts must invalidate
   affected evidence; do not report the profile as fully known while an
   expected source is missing or resynchronization is incomplete.
3. Replace the single-turn reducer with bounded per-session/per-turn state,
   then project one aggregate snapshot using the conflict rules above.
   Preserve overlapping tools and prompts, deduplicate events, expire stale
   state and prevent terminal turns from being resurrected. A reconnect
   requires a trustworthy fresh snapshot or newly observed turns; do not
   reconstruct activity from transcript text or replay old alerts.
4. Integrate with the existing bridge and panel contracts. Any needed
   protocol or UI changes must preserve existing clients and microphone
   behavior, with explicit version negotiation and compatibility tests.
   Keep public preview output explicitly projected and free of private IDs
   and card data.

### 3. Make installation repeatable

Create a reviewed, opt-in setup/update/removal workflow in this repository
for a fresh compatible Hermes installation. Verify the installed runtime's
documented plugin discovery and enablement before selecting exact commands.
The workflow should:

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

### 4. Test, pilot and retire SQLite

1. Extend existing offline tests with simultaneous conversations and cron,
   overlapping tools, multiple prompts, competing terminal states, stale and
   duplicate events, reordered events, missing IDs, bounded overflow, source
   loss, reconnect and restart. Assert that raw input data cannot reach logs,
   socket frames or public presence. Exercise setup with isolated fixtures.
2. Run the relevant host suite and private Panel Lab/PTY tests. Confirm
   display priority, card dismissal, expiration, cue behavior and protocol
   compatibility, including a failure or completion while another turn runs.
   Synthetic replay is not evidence of live Hermes coverage.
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
