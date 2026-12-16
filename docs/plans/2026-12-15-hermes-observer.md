# KitBox · Hermes observer integration

**Goal:** Replace the SQLite presence heuristic with supported Hermes events
once they are verified on the surfaces Matt uses. No changes to Hermes core,
firmware, Webapp UI, or live configuration in the first implementation slice.
See the companion [panel feedback plan](2026-12-15-kitbox-feedback.md).

## What the research established

The [current bridge](../../server.mjs) polls one paired session using a
[read-only SQLite adapter](../../presence.mjs). That is real activity, but an
outstanding tool request may be queued rather than running. Do not equate
ordinary reply completion, database activity or an idle link with task success.

The local Hermes source checkout was inspected at `07ff4c21706b`. This is source
evidence, not a live hook trace or confirmation that both clients use that
runtime. Verify the serving runtime/profile and the Webapp backend (built-in
gateway or a separate WebUI) before relying on any hook. Requalify after
upgrades. Source paths below are relative to that Hermes checkout.

| What KitBox needs | Candidate in the inspected source | Caveat |
|---|---|---|
| Turn became active | `pre_llm_call` (`agent/turn_context.py`): `session_id`, `turn_id`, `task_id` | A directive hook: return `None`, never inject context or block. Contains user text/history; ignore both. `on_session_start` isn't a reliable per-turn start. |
| A tool actually started or returned | `on_tool_start` and `post_tool_call` (`tools/calls.py`): tool identity, correlation and, on return, duration and status | Start observer runs after policy checks, unlike `pre_tool_call`, which is a policy gate and can fail closed. Use only allowlisted categories, not arguments, results or error messages. Verify event pairing for parallel, denied, failed and cancelled calls; do not assume completion implies start. |
| Turn ended, failed or was interrupted | `on_session_end` (`agent/turn_finalizer.py`): `turn_id`, `completed`, `failed`, `interrupted`, exit reason | It runs for persisted turn finalization in this path, despite its name. Verify cancellation, early exits and gateway restart on each surface. Reply ready does not mean delivered or successful; never reuse an old turn's completion. |
| A person-facing prompt opened or closed | `on_session_prompt` / `on_session_prompt_settled` (`gateway/session_prompt_hooks.py`): session, prompt ID, kind, execution generation where available | These observe prompts opened/removed by the gateway owner, not proof a person saw them. Allowlist only approval and clarification for v1. Ignore params and answers entirely, even if Hermes redacts them. These callbacks do not answer prompts. |
| Fallback evidence for a prompt | `pre_approval_request` / `post_approval_response`, `on_human_input_request` / `on_human_input_resolved` | A pre-request event alone is not proof of an open, human-facing prompt (e.g. smart approval or delivery failure). Do not use it to light a card unless open/settled semantics are separately verified. |

Use the [Python plugin system](https://hermesagent.com/docs/developer-guide/plugins)
and [event hook reference](https://hermesagent.com/docs/user-guide/features/hooks).
Keep a small `plugin.yaml` and `register(ctx)` module in this repo; test without
installation. When approved, enable as a user plugin for a dedicated test
profile using the pinned runtime's documented loader and `plugins.enabled`;
the [plugin guide](https://hermesagent.com/docs/user-guide/features/plugins)
explains why a project-local directory may not load in the gateway. Treat
in-process plugin code as trusted code, not sandboxed. Explicitly filter the
paired scope even if Hermes discovers plugins across profiles. A dashboard
plugin, per-call shell process, gateway-only messaging hook or outbound webhook
is not the first choice: KitBox needs the runtime events and a private local
sink, not UI scraping or event payloads sent to an HTTP service.

## A · Capture a versioned capability matrix

1. Read the [handoff](handoffs/CURRENT.md), check `git status -sb`, preserve
   existing changes, and run `TMPDIR=/tmp make test`. Locate the actual
   Webapp and Desktop runtime versions/profiles without reading user prompts,
   tokens or transcripts. Inspect registered hooks and their callers. If a
   client does not use this Hermes runtime, check its documented backend
   extension points separately; do not assume portability.
2. Implement a metadata-only probe and test it offline with a fake plugin
   context. Accept `**kwargs` for compatibility, but pick individual fields;
   never copy or log full hook payloads. Queue sanitized events without I/O
   in callbacks and return `None`. Use `pre_llm_call` only as a passive start
   marker; do not register `pre_tool_call`, alter approval policy or ask the
   model to emit telemetry for ordinary status.
3. After separate approval, run the probe only on a test profile or explicitly
   paired test session. Record pass/missing/ambiguous per surface for two
   consecutive turns, a fast and a slow tool, overlapping calls, handled
   tool error, interrupted turn and normal reply. For attention, use a benign
   clarification and, if already available in the test setup, a harmless
   approval prompt; resolve on the existing trusted client. Record opening,
   settlement/dismissal by Hermes, timeout and inability to deliver separately.
   Record only event names, relative timing and correlation present/absent.
   Do not change global approval settings or restart the live bridge.
4. Choose adapters by verified coverage, not by whether a hook registers.
   If start/end are reliable but prompts aren't, ship basic presence only.
   Keep the existing SQLite backend available as an explicit fallback for
   unsupported surfaces; never merge it into the plugin's active state.
   Stop for review after the matrix.

## B · Reliable local observer and reducer

1. Use a private per-user Unix socket (directory `0700`, socket `0600`,
   restrictive umask). One local publisher worker handles I/O, deadlines and
   bounded retry/backoff; hooks put only sanitized fields on a bounded queue
   without waiting. The sink is not a LAN POST endpoint. An offline bridge,
   malformed event or saturated queue must not block or change Hermes.
2. Define a small versioned contract: source epoch, sequence, opaque paired
   scope/turn IDs, matching tool or prompt ID, event kind, allowlisted status,
   and bounded duration where justified. Pair explicitly to one profile and
   session; never switch to whichever is newest. Drop missing or ambiguous
   identities. Keep real Hermes identifiers within the host and never expose
   raw names, transcripts, reasoning, paths, command text, arguments, tool
   output, secrets or approval details. A generic activity label is enough.
3. Reduce to one bounded snapshot. Track active tools by ID; overlapping
   completions must not clear other work. Collapse duplicate start/end,
   correlate prompts separately, and do not resurrect terminal turns. Use
   monotonic local expiry. Heartbeats mean source reachable, not working or
   idle. On lost events, overflow, reader restart, sequence gap or source
   epoch change, invalidate state and require a trustworthy fresh snapshot.
   If a newly attached publisher cannot establish current work, stay Unknown
   until a fresh observed turn; don't invent idle or reconstruct from text.
   Snapshots after resync should not replay old alerts.
4. Use synthetic fixtures to verify two sources cannot leak across scopes,
   missing fields, ordering, duplicate events, late tool/prompt settlement,
   stale completion, overflow, loss/reconnect, multi-prompt handling, restart
   and a blocked or absent socket. Test that raw payload data cannot appear in
   logs, the event socket or `/presence`. Keep public preview fields explicitly
   projected and unchanged; display cards and private IDs never appear there.
5. Add an opt-in provider to the host bridge behind a flag, retaining its
   existing consumer interface where sufficient. Compare the SQLite pilot
   and plugin in an isolated replay, not by letting them compete for a panel.
   Validate host behavior with `TMPDIR=/tmp make test` and a private PTY
   per [Panel Lab](../PANEL-LAB-0.2.md); no live service changes in this slice.
   Record fixture results separately from actual surface coverage. After
   separate approval, pilot with one real paired session and keep a simple
   path back to the original bridge/provider.

## C · Later: room-safe feedback, not approvals

Feed the same normalized snapshot to both USB and the authenticated network
transport in the [Wi-Fi plan](2026-12-15-wifi-portability.md). The plugin
shouldn't know where the panel is connected. Keep display examples and
interaction tests in the [feedback plan](2026-12-15-kitbox-feedback.md).
An explicit [Outcome Brief](2026-12-14-outcome-briefs.md) is a separate
producer, not an automatic excerpt from `post_llm_call`. Do not implement
Approve/Deny, Hermes message injection or a reply-to-prompt endpoint here.

**Handoff evidence:** source revision, serving runtime and surface matrix,
paired-scope rules, sample sanitized fixture, failure/recovery behavior,
test commands and results, remaining blind spots, and how to disable the
plugin. Do not record user or session identifiers.
