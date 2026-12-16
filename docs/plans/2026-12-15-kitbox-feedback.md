# KitBox · glanceable agent feedback and Dismiss

**Goal:** Show what is worth glancing at without turning a 480×480 room panel
into a transcript or an approval terminal. This is a staged UI/test plan,
not permission to operate or flash the physical device.

## What to show

For profile mode follow the [observer rollout](2026-12-15-hermes-profile-observer.md)
for exact precedence, connection states, queue bounds and simulator scenarios.
Keep a persistent dot **and text** near Kit, separate from the version target:
Hermes connected, Limited, Disconnected or Offline. Settings and browser Details
separate bridge reachability, observer reachability, tracking and observed
turn count. Limited can still show verified work. No automatic Idle claim.

| Signal | Proposed panel text | Conditions |
|---|---|---|
| Fresh turn / one active tool | Working / Searching files | Use allowlisted categories from verified events; generic Working when details are ambiguous. Don't infer “Running tests” from a shell command or invent a percent complete. |
| Multiple active turns | Kit is working / 3 activities in progress | Count turns, not tools. Attention takes priority; queue results until no known work remains. |
| More than one active tool | Working / 2 tools active | Count matched starts, not queued requests. Optional details later; no timeline crowding the home screen. |
| Reply completed, turn interrupted, or explicit terminal failure | Reply ready / Interrupted / Turn failed | Distinguish states only when witnessed. Reply ready is not task success. A single tool error may be recovered and is not a turn failure. |
| A verified human-facing approval or clarification is open | Needs attention / Check Hermes | A short, generic card. Close automatically when Hermes settles the prompt, the paired scope changes, or evidence expires. Never show questions, commands or secrets by default. |
| Explicit, display-safe outcome | From Kit / two short lines | Opt-in [Outcome Briefs](2026-12-14-outcome-briefs.md), scoped to the current turn. No arbitrary transcript excerpt. |
| Observer connected, no visible work or card | Standing by / Hermes connected | With incomplete history use Standing by / Tracking new activity and Limited. This is not proof of idle. |
| Bridge reachable, no observer | Waiting for Hermes / Bridge connected | Do not infer an observer connection from Webapp login or USB. |
| Display lost bridge | Offline / Reconnecting... | Clear stale activity and recover silently from a fresh bridge snapshot. |

Start with Working, Reply ready and Interrupted. Add tool captions only for
verified tool hooks, and Needs attention only after a prompt open/settle round
trip is verified. Don't let a noisy tool feed compete with the spectrum.

## Bottom controls

- **Left: microphone toggle.** Preserve local opt-in, explicit state and
  stop/fault behavior. Never make this an agent action or infer that network
  reconnect permits capture. See the [mic shutdown plan](2026-12-15-microphone-shutdown.md).
- **Right: Dismiss.** Prefer this label over Seen or Clear: it closes a
  displayed card, not the turn, the agent's prompt, or any data on the host.
  Hide the control entirely when no dismissible card is visible; no action
  on taps in the empty slot. Keep Back in diagnostics and the version label.
  Working and offline alone do not get a Dismiss button.
- Dismiss applies to the **current card ID** only. The underlying activity
  remains. Repeated updates or reconnect snapshots of the same still-current
  card must not pop it back open within the same device run; a new eligible
  card can appear. Keep suppression bounded to the active card lifetime and
  don't persist it across power loss in v1. Expiry, settlement and scope
  changes clear stale UI and button state.
- The new action is local-only in v1. Do not emit `KB1 SEEN` or a Hermes
  action from Dismiss. Preserve the existing legacy receipt path for
  unchanged USB/PTY clients while prototyping; if later replacing it, update
  the dashboard, wire compatibility and tests together. Never silently rename
  Seen on the button while retaining its old behavior. More contextual
  actions are stretch goals; Dismiss is useful even if none are added.

## First implementation slices

1. **Offline UI:** drive the [shared panel](../../firmware/main/panel.c) with
   safe synthetic snapshots, without changing the paired live bridge. Use
   existing LVGL hit-test infrastructure. Verify 480×480 fit, intentional
   two-line truncation/fallback, readability at room distance, normal
   diagnostics and spectrum behavior. See [Panel Lab](../PANEL-LAB-0.2.md).
2. **Lifecycle:** test hidden right control, Dismiss on an eligible card,
   repeated same-ID updates, a newer card, stale tap after a card replacement
   (must not dismiss the replacement), expiry, overlapping prompts, settling
   on Hermes while locally dismissed, reconnect and source/session switch.
   Choose one prompt card at a time (oldest still-open eligible prompt);
   don't reshow dismissed prompts, and don't imply all prompts are resolved.
   In profile mode advance locally to the next eligible candidate immediately
   on Dismiss; don't wait for upstream settlement or send a host command.
   After attention, prioritize known work, then failures/interruptions,
   then replies, then Standing by. Preserve legacy single-card behavior.
   Assert Dismiss emits no receipt or authority command and does not change
   mic state. Keep panel behavior independent of serial or Wi-Fi transport.
3. **Live wiring:** consume the [observer snapshot](2026-12-15-hermes-profile-observer.md)
   only after coverage is verified. Prove it with a private PTY or loopback
   fixture before an approved real-device run. Verify a real clarification
   produces a generic card, Dismiss hides it locally, Hermes still waits and
   the original client can answer. No extra attention noise at first.
4. **Optional cue:** only after prompt lifecycle and mute are verified,
   consider the [attention sound](../../sounds/attention.wav). Opt-in only;
   sound-off and quiet hours win. Play at most once per fresh eligible prompt
   with rate limiting. No replay after reconnect and no deferred sound after
   the event expires. Preserve RX/TX mutual exclusion and skip playback when
   capture isn't confirmed off; visual status stays available.

## Deliberately deferred

Hermes documents [approval transports](https://hermesagent.com/docs/user-guide/features/plugins#approval-transports),
but an observer hook is not an approval controller, and an API's existence
doesn't establish parity with the user's clients. KitBox is a shared room
display, not an identified approver. Keep decisions on Hermes. If ever
revisited, require a separate design and explicit opt-in covering the complete
request, approver identity, current scope and prompt, replay/expiry,
unambiguous confirmation and failure recovery. A one-word approval button is
not the default destination for this control.
