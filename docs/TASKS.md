# KitBox · project checklist

- [ ] Before public publication, sanitize Git history and author metadata, then review the exact publication snapshot and ignored artifacts. LAN deployments must receive the private `KITBOX_LAN_SUBNET` setting before restart.

[Current handoff](plans/handoffs/CURRENT.md) · [Acceptance criteria](SPECIFICATION.md) · [Agent instructions](../AGENTS.md)

Check off work only with evidence. USB presence and web voice can progress independently. Keep the Waveshare connected by USB for device development. The web app must also work without a panel.

## 1 · Foundation and USB presence

- [x] Revise the root README around cross-platform presence and live Hermes voice, remove personal deployment details, and distinguish implemented features from planned and unqualified work.
- [x] Add root [AGENTS.md](../AGENTS.md), link it from README and reconcile the handoff with [deployment history](DEPLOYMENT.md).
- [x] Record the separate roles of the physical display, Panel Lab and KitBox Web.
- [ ] With authorization, verify USB ownership and live Working → Reply ready, unplug/reconnect, cold boot and bridge restart during activity. Check the actual transport when Wi-Fi is also available.
- [ ] Verify the latest physical header, touch, local spectrum, speaker and sound toggle separately. Preserve the existing display and controls.

- [ ] **Panel step tail (KB5)** Planned and approved 2026-12-22 ([plan](plans/2026-12-22-panel-step-tail.md)): the bridge reads `state.db` read-only and sends the panel the last 2–4 steps (file names, masked commands), chat source badge and title, a question card, failed steps in red and an idle summary, over the panel link only. Phase 1 (docs and the AGENTS.md exception) done. Next: phase 2 host code (extracting the feed core restarts the live Talk Fastify, so no call open), phase 3 panel code and Panel Lab Replay, phase 4 two matching builds. Bridge release and the 0.6 app-only write each need separate approval.

- [x] **Webhooks** ([guide](WEBHOOKS.md)) The bridge sends Kit's activity to any URL the owner lists, off by default. Source and tests only (2026-12-31).
- [ ] With authorization, release the bridge with a webhook and check a real turn's start and finish at the receiver.
- [ ] With authorization, turn on the observer's `prompts` and `tools` features (Hermes gateway restart), so webhooks can say Kit is waiting and which kind of step it is on.

- [ ] **Later: container hosting for Talk** An optional rootless Podman image runs the fixture app ([plan](plans/2026-12-29-container-hosting.md)). Live mode in a container and any switch from the host service are unscheduled.

## 2 · [Web workspace and first coding session](plans/2026-12-18-web-stack.md)

- [x] Agree on the web stack, installable PWA and the host hosting alongside Hermes.
- [x] Scaffold the strict TypeScript pnpm workspace with React/Vite, Fastify, shared Zod contracts, Vitest and Playwright. See the [web README](../web/README.md).
- [x] Prove a simulated chat selection, delegated call and hangup with independent presence. Typecheck, Vitest, build and Chromium/Firefox scenarios passed. Commands and fixture boundaries are recorded in the [web README](../web/README.md).
- [ ] Run the WebKit fixture scenarios on a compatible host with the required browser libraries.

### Prove [Hermes web voice](plans/2026-12-18-web-voice.md)

- [x] Release and verify the new content-free call diagnostics. Released 2026-12-18; two owner calls succeeded and the journal showed every milestone through request completion. The cause of the earlier silent call remains unproven. The owner reported a silent Vivaldi/macOS call; a local microphone animation and quiet profile presence do not establish which voice stage failed.
- [x] Compare the local GPT-Live configuration and source with upstream guidance and review the PiDog recorder and backend.
- [x] Verify the running Hermes subscription-only status and authenticated canonical connection to Kit's profile.
- [ ] Verify authenticated creation of a fresh chat for Kit during a real call.
- [ ] Prove browser WebRTC negotiation, playback and live input in a new chat. Check quota and authentication failures without paid fallback.
- [ ] Verify a real delegated turn, follow-up context, interruption, steering, cancellation and hangup. Confirm another chat remains untouched.

## 3 · Private web application

- [x] Implement the GPT-Live subscription adapter and canonical Hermes session flow with private deployment-token configuration and fixture coverage.
- [x] Qualify the authenticated read-only HTTP status and canonical WebSocket connection against the running gateway. Keep Panel Lab isolated and leave USB ownership with the existing bridge.
- [x] Install an enabled systemd user service for the Talk simulation. Verify the owner’s lingering and Tailscale daemon boot startup, and the local backend after replacement. See the [web README](../web/README.md).
- [x] Update Hermes Webapp's public URL to the dedicated Tailscale Service and verify the HTTPS login page, unauthenticated API rejection and Host validation.
- [x] Activate the live adapter on the existing Talk service with the owner's approval, using an isolated client snapshot.
- [ ] Verify Talk and Hermes from an authorized client after a real reboot and qualify live conversations.
- [ ] Configure private Tailscale HTTPS and verify owner-only access, origin checks and credential isolation.
- [x] Implement [live profile presence](plans/2026-12-18-web-presence.md) independently of call state. Verify the actual bridge through HTTP and WebSocket, plus fixture loss, recovery and expiry.
- [x] The owner confirmed Talk access and supplied a Reply ready screenshot after the Hermes upgrade.
- [ ] Verify Working → Reply ready for each intended Hermes route separately.

## 4 · Conversation experience

**Next priorities:** First resume a previous Talk conversation; then explore background work that keeps voice available. The owner's goals, current constraints and acceptance questions are captured in [conversation continuity and background work](plans/2026-12-20-conversation-continuity-and-background-work.md).

Phases are defined in the plan. Hermes was inspected on 2026-12-20 without modification; live behavior is unverified.

- [x] **C0** With approval, ran one read-only stored `session.list` and one `session.resume` against the live gateway on 2026-12-20, recording field presence only. Listing and resume work for Talk's token; 14 of 20 rows were empty; sources included Discord; resume returns tool rows; detach needs `subscription_id`. See the [plan](plans/2026-12-20-conversation-continuity-and-background-work.md).
- [x] **C1** Owner-gated `GET /api/conversations` with opaque 10-minute handles, host-side cursors and strict schemas. Source and synthetic fixtures only, 2026-12-20 ([web README](../web/README.md#conversations)).
- [x] **C2** Continue flow: `resume` handle on `live-start`, busy, missing and refused chats end with `resume_unavailable` and no fallback, bounded user/assistant voice history, `live-history`, detach with `subscription_id`, lazy chat creation with the `kitbox-talk` client label. Source and fake-gateway tests only.
- [x] **C3** Conversations panel in the shared slot, confirmation, "Earlier in this chat · from Hermes" section and updated copy. Source and browser fixtures only. (The confirmation was replaced by reading the chat in R3.)
- [ ] Live-check C1–C3 with separate approval: list rows and filters on the real gateway, a resumed turn that recalls a synthetic prior fact, isolation from a second chat, detach, the `kitbox-talk` label on a Talk-created chat, and approvals staying in Hermes Web. Released to Talk 2026-12-20 as `live-966f6762995e73a0`; these checks need the owner's call.
- [x] **W1–W2** Work notes, source and synthetic fixtures only (2026-12-20): opt-in `activity` on `live-start`, label-only `live-activity` events for the admitted request (50-step cap, 500 ms coalescing), one grouped work row per request in the call text ("Kit is working · m:ss" with collapsed steps, then "Worked m:ss · N steps · done/failed/cancelled"), and a status line separate from the voice state ("Kit is working · m:ss", "You can keep talking."). Display only, erased on End. Speech frames and delegation context match with activity on and off. Released to Talk 2026-12-20 as `live-927d474fdcf806e2`.
- [ ] Chat missing from Conversations: a chat whose request is still running at End stays live in Hermes and may be absent from the stored list until reaped. Released 2026-12-20 as `live-42e9f9bc55dfd0dd`: Talk closes its own idle chat on End (new or resumed). Watch for mismatches on real calls; note whether a request was running at End. Decide on a fix (for example close after the turn settles) only after the pattern is confirmed.
- [ ] Live-check W1–W2 with separate approval and a deployment (the server changed, so the client-only deploy is not enough): real Hermes `tool.*`/`subagent.*` labels and event timing during a delegated task, whether label text ever carries sensitive detail, steps arriving before the submit receipt, and how End and a cancelled request look in the log. Release only through the scripted workflow.
- [x] **R1–R3** Refinement, source and synthetic fixtures only (2026-12-20; see the [plan](plans/2026-12-20-conversation-continuity-and-background-work.md#owner-direction--2026-12-20-refinement-r1r3)). R1: Hermes above the button ("Kit is working · m:ss", "Started at …", green step and count accent, a 20-second "Kit finished · Took …" cue, amber failed and cancelled), voice state below it, "Live mic" and "You can keep talking." removed, Eastern times everywhere without a zone, and no stray leading-space or punctuation-only transcript rows. R2: header panel toggle, tabs, panel open by default from 900 px, and an in-memory Activity log for the tab. R3: `GET /api/conversations/:handle` reads a chat (resume, messages, detach), with no confirmation dialog, Continue from the big button, and a re-read after End with Back to conversations.
- [x] Released R1–R3 as `live-4f208e854da1c64c` with approval (2026-12-20). A read-only check read one live chat twice; the list page was unchanged afterwards and the row was not running. Hermes-side detach was not observed directly. See the [deployment record](DEPLOYMENT.md#talk-refinement-r1r3-release--2026-12-20).
- [x] Owner tried the released R1–R3 on the live site (2026-12-20, screenshots): the Hermes status above the button ("Kit is working · 0:11", "Started at 11:20 PM", "Now: terminal · 1 tool call", "Finished at 11:21 PM · Took 24 seconds"), the Work row with checked-off steps, tabs, Activity and the panel all worked as intended. Real `tool.*` labels do reach Talk (terminal, execute code), which settles the earlier doubt. Keep this look.
- [x] **R4 · Panel toggle stays put** (source and Chromium/Firefox fixtures, 2026-12-20; not released). The header toggle moves when the panel opens (the header shrinks to the stage column). Anchor it to the viewport's upper-right corner in both states so it never moves, with the panel's tab row leaving room for it. Check 320–1440 px and the 899/900 px edge. See the [plan](plans/2026-12-20-conversation-continuity-and-background-work.md#owner-feedback-after-r1r3-live-use--2026-12-20).
- [x] **R5 · Work steps open by default** (source and fixtures, 2026-12-20; not released). A Hide/Show steps button replaced the collapsed details; the owner's collapse sticks per row. In the Conversation log's Work row, show the step list expanded while running and after it finishes, with a button to collapse it. Keep the user's collapse for that row when new steps arrive.
- [x] **R6 · Quiet start state** (source and fixtures, 2026-12-20; not released). Chosen: a rotating plain phrase in the green line (Warming up, Making moves, Preparing chaos, Taking a short breath, Realizing the possibilities) while a request has zero steps; the line height is unchanged. Original ask: Between "Kit is working · 0:05" and the first step the green line is empty and the owner was unsure what Kit was doing. Consider a plain placeholder such as "Waiting for first step"; do not invent activity.
- [ ] Release R4–R6 (client only, `pnpm deploy:talk`) with the owner's approval, then have the owner check the toggle position on real devices. Talk has hot-reloaded the working tree since 2026-12-21, so these changes are probably already live; confirm before releasing.
- [ ] Remaining owner live checks for R1–R3 (step labels are now confirmed): Eastern times on the owner's Mac and phone; the panel's default and toggle on real devices; real step labels in the accent and Activity (the owner's screenshot showed a Work row with no steps); the finish cue's 20-second expiry and replacement by presence.
- [ ] Add 200% zoom and large-text checks for the work row, the status above the button and the voice line.
- [ ] **Future · central work view** After the per-conversation queue works, consider a main-page view of every running chat and its queue with Discard, on the owner-only Talk path, never presence. Account for several work streams from several calls. See the [plan](plans/2026-12-20-conversation-continuity-and-background-work.md#later--long-running-work-after-the-call-ends-needs-its-own-planning).
- [ ] **Later** Long-running work after a call ends: owner notifications for a chat that finished or needs approval after End. Needs separate planning; see the [plan](plans/2026-12-20-conversation-continuity-and-background-work.md#later--long-running-work-after-the-call-ends-needs-its-own-planning).
- [ ] **B** Background work: a visible, cancellable queue per call. Analysis and phased plan written 2026-12-22 ([plan](plans/2026-12-22-background-work-queue.md)): queued admissions in the same chat (Hermes queues a second `prompt.submit` on Talk's socket; cancel by admission; replace when the row offers it). Needs owner decisions (End with a queue, which request a spoken "cancel" targets, queue cap, announcing a queued start) and approval for **B0**: reading the sanitized voice journal lines of the 2026-12-19 `lost` call. B1 and B3 change shared and server files, so do them with no call open.
- [ ] **Deferred · voice delegation context** Revisit silent transcript loss at the 6,000-character Hermes gateway limit, preserving ideas during longer discussions and the reasoning effort of delegated turns. Owner will use short voice discussions and dictation into text chat for longer exchanges until ready to plan this. See the [voice delegation context plan](plans/2026-12-20-voice-delegation-context.md).
- [x] **Handoff meter and last-call retention** (2026-12-22, client only, live through hot reload, since committed; fixtures and automated tests only). See the [plan](plans/2026-12-21-context-meter-and-last-call-retention.md) and the handoff.
- [ ] Owner live check of the handoff meter and the kept last call: a real long call crossing 75% and 90% (does the bar match when Kit actually loses earlier details?); End keeps the view; reload shows **Last call**; **Clear call**; a phone browser. Open question: a thin meter under the voice line when the side panel is closed.
- [x] **Status lab** (2026-12-21, source only): five synthetic dashboard concepts in a dev-only Vite page (port 17118, hot reload, excluded from the Talk build). See the [dashboard plan](plans/2026-12-21-presence-dashboard.md).
- [x] Owner reviewed the lab (2026-12-21): Orbit retired; Bento (default), Observatory, Flight log and Swimlanes become selectable themes; Observatory has no ambient view; telemetry limited to what Hermes provides. See the [themes implementation plan](plans/2026-12-21-status-themes-implementation.md).
- [x] **S1** `/status` with four themes, Settings (theme in `localStorage`, Wake Lock), the Talk | Status switch with the in-call guard, rich fixtures, client only. Live data stays Tier 0 until S2. Implemented 2026-12-21, source only, not released; see [Status page](../web/README.md#status-page).
- [x] **Lab concepts 5–7** reviewed (2026-12-21): Workbench became the fifth `/status` theme; Departures and Kitfax were dropped and removed from the lab.
- [ ] **S1 follow-ups** Owner review of the four themes on the MacBook Air (1470×956) and the iPad Air M4 (Safari standalone and tab), and real Wake Lock behaviour there. `/status` is already served through Talk's hot-reload dev mode; freeze a release only if wanted. [Reference screenshots](screenshots/README.md) cover both primary screens. Add a web manifest with a `/status` shortcut when the PWA milestone lands. Delete the status lab after S3 unless the owner keeps it.
- [x] **Hermes dashboard demo** Sent and run from Discord (2026-12-21). With presence alone `/status` showed too little, which led to the session feed. Rerun it for the live check above.
- [x] **Tier 0 on `/status`** (2026-12-21): every theme has a presence-only layout (turns seen, busy time, longest stretch, last finish, active-count chart) for when the session feed is unavailable. A Talk-call relay built the same day was removed; Status is for chats the owner isn't watching.
- [x] **Hermes session feed** (2026-12-21, source and tests, served live through hot reload): the Talk server reads Kit's Hermes `state.db` read-only and shows every chat's live steps with labels, titles, sources, helpers, outcomes and today's turns on `/status`. No Hermes, observer, bridge or gateway change. See [Status page](../web/README.md#status-page).
- [x] **Bento step list** (2026-12-21, client only, live through hot reload): steps get the left half of the screen, grouped by chat, as many as fit with "+N earlier", full labels, compact durations with bars, the running step marked, and helpers and prompts inline. Helpers and Pace tiles merged away. The owner confirmed it live on the MacBook the same day. See the [handoff](plans/handoffs/CURRENT.md).
- [x] **Talk Tools terminal and still header** (2026-12-22, client only, live through hot reload, since committed): every chat's tool calls from the session feed in a bottom terminal on Talk (one line per call, settled in place, Bento-style glyphs and bars). It runs alongside a full-height side panel, so both are visible during a call. Activity is merged into it. The switch, gear and both toggles never move. iPad mini portrait shows all three; phones share one sheet with tabs. See [Panels](../web/README.md#panels-tools-and-the-side-panel).
- [ ] **Owner check of the Tools terminal** MacBook confirmed live by the owner (2026-12-22). Still open: the iPad (and an iPad mini, if available), a phone, during a Talk call, resizing, and whether the side panel should start closed when idle. Then refresh the reference screenshots.
- [ ] **Step-list layouts, rest** Check Bento on the iPad; apply the same step list to Flight log and Swimlanes (owner testing 2026-12-23). Add a `steps-heavy` fixture (25–40 steps, 60-character labels) after approval, since it restarts the live Fastify. Observatory retired 2026-12-22 (owner decision): theme, tests and screenshots removed, a stored choice falls back to Bento; the dev lab's concept is untouched.
- [ ] **Owner live check of the session feed** Discord confirmed working by the owner (2026-12-21). Still open: run one from Hermes Web with `/status` open on the MacBook Air and iPad. Confirm the source names (Hermes Web is assumed to be `gui`), helper titles and the finish cue.
- [x] ~~**S2** bridge `/presence` detail~~ Superseded by the session feed (2026-12-21); not planned. Notes kept in the [themes plan](plans/2026-12-21-status-themes-implementation.md#s2--tier-1-bridge-fields-superseded-not-planned).
- [ ] **S3** Codex 5-hour and weekly allowance from `model.options` (and anything else the session feed lacks), after an approved read-only probe. Running chats and helpers now come from the session feed.
- [x] Add tablet (744, 820, 834, 1032 wide, both orientations) and 899/900 px viewports to the Talk browser tests with the list and continued-call text open.
- [ ] Add 200% zoom and large-text checks to the Talk browser tests, and qualify the matrix on real devices.
- [ ] After each `hermes update`, recheck the revision, advertised capabilities and contract fixtures.

- [x] Implement successful completion expiry after 20 seconds at the observer, with immediate permanent supersession by fresh work or attention, delayed cross-publisher event handling and regression tests. The Linux host fixture suite passed all 53 Node cases, including PTY pairing, plus C and Python checks.
- [x] Separately approve and release the observer change on the host. Verified the bridge process, listener ports, served simulator and available Talk presence route.
- [ ] Verify live completion expiry and early replacement through sanitized feeds and native Raycast. USB was already offline before release and remains open for physical confirmation.

- [x] Record the owner’s no-coverage-warning UI rule in AGENTS.md, remove coverage labels/badges from interface source, and verify a bold widget status above its gray observation timestamp in Raycast.
- [ ] Validate panel source with LVGL/simulator prerequisites and separately release the interface cleanup to host/hardware if authorized.

- [x] Redesign Raycast Kit Status around activity and type hierarchy; move diagnostics behind an action. Fix visible widget polling and observe its timestamp advancing in Root Search.

- [x] Observe local Raycast Kit Status with synthetic and live presence, save the private origin outside Git, add Kit Presence through Manage Widgets, and observe native fixture Start/End. Full R1/R2 and M1 qualification remains open.

- [x] Add the [Mac M1 synthetic target](../mac/KitBox/README.md), test generation invalidation and setup expiry on macOS, and build an ad-hoc signed local fixture app.
- [ ] **Paused 2026-12-21 (owner decision; Raycast + Talk for now).** Finish native M1 UI/media qualification, then implement the origin-bound M2 adapter and M3 live toggle. Native automation timed out; no microphone or background-call qualification yet.

- [x] Implement the [private Raycast extension](../web/apps/raycast/README.md) with Kit Presence, Kit Status and Open Talk, using the shared presence schema, synthetic fixtures and bounded owner-route fetching. Build and check it on Linux.
- [ ] **Planned · Raycast conversations** (docs only, 2026-12-21, revised the same day). See the [plan](plans/2026-12-21-raycast-conversations.md). **RC1** list and read chats, with escaped text and no caching or clipboard (extension only). **RC1b** `hermes <term>` title search on the Talk server. **RC2** **Open in Talk** via a `#open=<handle>` deep link and **Talk to Kit** via `#new`, both stripped by Talk; Start or Continue is focused and the owner presses it. **RC2c** **Open in Hermes Web** via an owner-gated Talk redirect; the Hermes origin is a host-only private setting. RC1b–RC2c change the Talk client and server and need the scripted release. **RC3** install and qualify on the current Mac. **RC4** later: widget timer, step and "Needs you" once dashboard S2/S3 exist.
- [ ] **Later · headset buttons and call sounds** (separate plan, not started). Spike starting and ending a call with Bluetooth headphone or speaker play/pause on Vivaldi/macOS and the phone, through the Media Session API. Expect limits: it fires only while the page holds an active media session, and many headsets switch to call mode once the mic opens. Add three distinct sounds on the current output: "press recognised", "ready, Kit is listening" and "call ended" (after teardown finishes). Keep them separate from the panel's button and speaker sounds.
- [ ] After the `hermes update` to `a6a705983d7` (previously `364f6582025`), recheck capabilities, contract fixtures and the Hermes Web chat route before any live check.
- [ ] Qualify R1 and R2 from the [extension plan](plans/2026-12-19-raycast-extension.md) on Mac using Raycast Free. Verify local installation, widget layout and refresh, owner-only live presence, connection recovery and launch by global hotkey without starting audio.
- [x] Implement [current-call text](plans/2026-12-19-web-voice-transcript.md) T1–T2 in Talk, client only, with synthetic simulation rows and a `VITE_KITBOX_CONVERSATION_LOG=0` off switch. Unit and Chromium/Firefox fixtures passed on Linux. Not released.
- [x] Release the conversation text and presence parity to Talk with approval. See [deployment history](DEPLOYMENT.md#talk-call-text-and-presence-parity-release--2026-12-19).
- [ ] Verify separate voice and written replies, interruption and clearing on End in a real call.
- [x] Share one presence vocabulary between Talk and Raycast, show Reply ready and an observation time in Talk, and check parity with shared snapshots. Source and fixtures only.
- [ ] Run Raycast lint/SDK build on Mac, and reload the extension, then run the [owner checks](plans/2026-12-19-owner-checks.md).
- [ ] **Paused 2026-12-21.** Prove the [Mac companion](plans/2026-12-19-raycast-mac-call.md) with a local toggle, persistent End, private conversation window and ten-minute background calls.
- [ ] Verify the Mac integration on Raycast Free without a trial. Use the companion if a feature requires another subscription.

- [x] Publish outward Start and inward End ripples plus local mic level feedback during simulated calls. Verify with generated tones and silence.
- [x] The owner confirmed microphone access and Talk's Tailscale HTTPS configuration.
- [ ] Check live call audio sensitivity, interruption and release on the owner’s phone in a real room.

- [x] Animate the dotted surface during work, let the owner dismiss Reply ready locally and remove visible idle voice labels.
- [ ] Qualify the [deployed Talk refinement](DEPLOYMENT.md#talk-ui-refinement-release--2026-12-19) on Vivaldi/macOS and a phone: idle readiness, quiet listening, active presence, distinct reply/output activity and clean hangup.
- [ ] Review the [deployed Ready heading, setup loading ring and updated wave colors](DEPLOYMENT.md#talk-readiness-and-wave-colors-release--2026-12-19) on the live Talk page.
- [ ] Review the [deployed unified Talk headline, counter-rotating setup rings and notice spacing](DEPLOYMENT.md#talk-cohesive-status-release--2026-12-19) on the live Talk page.

- [x] Prototype one New conversation / End conversation button, independent dotted presence and compact simulation controls. Defer history to a future list view.
- [x] The owner approved the redesigned simulation and requested live presence before voice. Physical phone layout qualification remains open.
- [ ] Show permission, connecting, listening, thinking, speaking, interruption and error states. Keep approvals in Hermes.
- [ ] Verify natural barge-in, explicit hangup, late permissions, dropped connections, backgrounding and competing calls. Release input and playback on end.

## 5 · [Responsive interface and qualification](plans/2026-12-18-web-interface.md)

- [ ] Prototype dark layouts with simulated calls, accessible keyboard and touch controls, safe areas, zoom and reduced motion.
- [ ] Verify PWA installation, standalone launch, offline feedback and safe updates without caching private data or interrupting calls.
- [ ] Check iPhone 15 Pro, TCL NXTPAPER 70 Pro, iPad mini, 11-inch and 13-inch iPads, and Mac and Windows browsers. Record physical and simulated results separately.
- [ ] Test built-in, wired and Bluetooth routes, including interruptions and route loss.
- [ ] Complete a phone call over Tailscale, interrupt Kit, verify delegated work in the new chat and corresponding USB presence, then end cleanly.

## 6 · [Aura and Think aloud](plans/2026-12-27-aura-and-think-aloud.md)

Direction agreed 2026-12-27: stay on the web app, then build a native Android XR prototype after real use on the Aura. The Chat page (step 2) is built; the rest is not.

- [ ] **Step 0 · Aura checklist** (owner, on the device): Tailscale and Talk, a voice call, calls while hidden, dictation of 12 project names, installing, window and text size.
- [ ] **Step 1 · Installable** Add the web manifest and icons; fit 1024×720 and 385×595 windows with larger targets.
- [x] **Step 2 · [Chat page](plans/2026-12-27-text-chat.md), built** `/chat` with steps inline, a slide-down picker, a large message box, formatted replies and recovery after a lost connection. Tested against a scripted Hermes.
- [ ] **Step 2 · Chat page, [live checks](plans/2026-12-27-text-chat.md#t6--owners-live-checks)** (owner) A computer, the iPad, a phone and the Aura.
- [ ] **Step 2 · Follow-ups** Decide whether Discord chats can be continued here.
- [ ] **[Answer Kit in Chat](plans/2026-12-27-chat-prompts-and-inbox.md)** (owner request) Questions, including multiple choice, and all offered approval choices on the Chat page.
  - [x] Built and on live Talk (2026-12-27). Tested with the scripted Hermes only.
  - [ ] Owner live check: one harmless question and one harmless approval from a Chat message.
- [ ] **Flaky test** The Chat scroll test ("text being read stays put") fails often in Firefox, also without the 2026-12-27 changes.
- [ ] **[Away Inbox](plans/2026-12-27-chat-prompts-and-inbox.md#inbox)** (owner request) A header button on every page: chats that need the owner, failed, are running long or finished. Row designs in the lab first.
- [ ] **Context window meter** (owner request, 2026-12-27) How full a chat is, to decide when to start a new one.
  - [x] Meter in the Chat message box: tokens used, window size, percent and times summarized. From figures Hermes already sends with a resumed chat, during work and with each reply; no extra requests. On live Talk; tested with the scripted Hermes only.
  - [ ] Owner confirms real figures after one normal message.
  - [ ] After that: tap the meter for a breakdown (system prompt, tools, rules, skills, memory, conversation), from `session.context_breakdown`, asked only when opened. Popover above the message box, full-width sheet on a phone.
  - [ ] Later: figures on the Status dashboard. No current-size column was found in `state.db`.
- [ ] **Step 3 · Dictation** Next build. Editable project-name corrections in the text box, then [long dictation](plans/2026-12-27-long-dictation.md): a recorder that saves first, for rambles of 5–10 minutes. It starts with an accuracy and speed test, which needs approval for any install and for using the owner's recordings. The [Superwhisper usage baseline](plans/2026-12-27-superwhisper-usage.md) sets realistic test lengths.
  - [x] Transcription service on the host, starting at boot ([README](../services/transcribe/README.md)).
  - [x] Recorder built and tested with synthetic audio in a separate copy.
  - [x] Recorder moved to live Talk for testing.
  - [x] Owner confirmed (2026-12-27) that it works with a real microphone and is fast. It used the system's default input.
  - [ ] Owner tries it on the iPad, and tries a long ramble and a dropped connection.
  - [ ] Owner copies about five Superwhisper recordings for an accuracy check on their voice and project names.
  - [ ] Choose the microphone on the Chat page (`enumerateDevices`, remembered per browser). Small job; not yet requested.
  - [ ] Later, if raw text isn't good enough: [transcript cleanup and kept recordings](plans/2026-12-27-long-dictation.md#later-cleanup-and-comparison).
- [ ] **Step 4 · Think aloud** Full transcript with related-notes cards, from AgentVault only at first. Needs a better related-notes lookup in AgentVault and an AGENTS.md rule for read-only vault access.
- [ ] **Step 5 · Capture and nudges** New facts wait in one Notion note for the owner's review. Kit needs a Notion connection before it can add them.
- [ ] **Step 6 · Native Android XR prototype** After steps 1–4 have been used on the Aura.

## Parallel · [Wi-Fi diagnostics](plans/2026-12-18-wifi-diagnostics.md)

- [x] Implement USB pairing, durable credentials and TLS-PSK. Flash and independently verify the app. Observe pairing, join and TLS with USB active. See [portability evidence](plans/2026-12-15-wifi-portability.md).
- [ ] Time-box a comparison of transport expiry, TLS events and observer health against the owner’s recurring nearby-room disconnects. Add private diagnostics only where needed.
- [ ] If unresolved, assess RSSI and disconnect telemetry. Record the likely layer, evidence and a fix or decision to park. Keep USB primary.

## Later priorities · to explore

Raised 2026-12-27; the owner wants them kept, not yet planned.

- [ ] **Send a call into Chat** Put the last voice call's text into the Chat message box to edit and send, so talk Kit never acted on isn't lost.
- [ ] **Dictate and copy** A dictation page that only copies text, using the [transcription service](../services/transcribe/README.md), for use in other apps. Most recorded Superwhisper use was in Code and ChatGPT ([baseline](plans/2026-12-27-superwhisper-usage.md#active-application)). A desktop hotkey would come later.

## Deferred · hardware and expansion

- [ ] Revisit [panel voice](plans/2026-12-16-live-voice.md) only if the panel becomes an audio endpoint. Preserve the original gateway, isolation, duplex and echo experiments for that case.
- [ ] Revisit [microphone shutdown](plans/2026-12-15-microphone-shutdown.md), DMA teardown, gain, channel, frequency response, latency and fault tests if hardware audio work resumes. Physical power-down is outside browser voice acceptance.
- [ ] Defer wireless-only endurance, router and wrong-password recovery, forget gesture, power-bank cutoff and additional network onboarding.
- [ ] Consider additional Hermes agents, wake words and alternative input gestures after Kit’s browser experience is qualified.
- [ ] Optional, low priority: revisit Bluetooth pairing only if a concrete use warrants it; the ESP32-S3 supports BLE, not Bluetooth Classic audio or LE Audio. For web voice, pair the headset to the device running the browser.
- [ ] If the onboard microphone proves insufficient, evaluate a UAC 1.0 USB microphone or speakerphone on the native ESP32 USB port. First verify host-mode wiring, safe 5 V power, device compatibility, firmware support and coexistence with the UART bridge; do not assume plug-and-play.

## Later · speaker feedback
- [ ] Prove a short, original, subtle button sound on the speaker without changing microphone privacy or the existing spectrum. First review the shared I2S ownership and amplifier/codec power path; the vendor speaker helper also starts RX. Test errors, rapid taps and responsiveness without touching hardware; separately approve any firmware deployment and listening test. Start quiet and provide a way to silence feedback.
- [x] Speaker test 0.3S produced AUDIO FAULT and no audible sound. Corrected 0.3T installed and independently read back; paired bridge restored and USB linked. The owner heard the demo cue on Back and confirmed SOUND ON/OFF works. Demo cue is gated to mic OFF; the temporary toggle resets to ON on reboot. Physical mic-off gating and mic stop remain unverified. See [deployment evidence](DEPLOYMENT.md).
- [ ] Compare the [button click](../sounds/button-click.wav) with the [speaker demo](../sounds/speaker-demo.wav) at low volume on the current build with approval.
- [ ] Only if panel audio resumes, verify MIC OFF and compare private near/normal-seat recordings at the same gain and phrase. Explicit local start/stop and consent; no unattended capture, automatic upload or repository storage.

## Later · 0.4 [Outcome Briefs](plans/2026-12-14-outcome-briefs.md)
- [ ] First review: prove one explicitly authored, expiring two-line result and one receipt on a PTY. No live bridge change.
- [ ] Later: test private turn correlation and opt-in local producer, then separately confirm physical Seen with the owner. No firmware change expected.

## Later · [Audio and settings](plans/2026-12-14-audio-settings.md)
- [ ] Consider an opt-in Talk settings panel for sanitized call diagnostics. Keep routine milestones off the main call view.
- [ ] Explore an accessible, normally hidden volume slider for speaker feedback and alerts, including a way to silence them.
- [ ] As more settings emerge, consider a gear near the upper-right version number and a dedicated settings screen. Keep the version visible for now; revisit moving it later.

## Earlier milestones and remaining checks

### Preserve and explore
- [x] Identify ESP32-S3, read full flash twice and verify byte equality and hashes. No restore attempted.
- [x] Build and test the host preview with real reachability and labeled demo controls.
- [x] Pin ESP-IDF image and Waveshare input blobs. Test rootless preflight and source staging.
- [x] Establish project docs, build helper and repeatable handoff.
- [x] Preserve the original factory demo partition separately. Verified checksum and full-image reconstruction in RAM only; physical restore untested.
- [x] The owner accepted temporary verified local recovery on Omarchy for this demo. No off-host copy required.
- [x] The owner confirmed display, animated wave and Seen → Tapped. Captured [deployment procedure](DEPLOYMENT.md).
- [x] Git history established, including 0.3 checkpoint `05c9af5`.
- [ ] Agree separately on private GitHub and Forgejo mirroring.

### Panel 0.2 — hardware path (2026-12-14)

[Morning walkthrough](PANEL-LAB-0.2.md) · [Build and recovery evidence](RECOVERY-REVIEW.md)

- [x] Recheck matching private captures. Both saved OTA selection entries are erased. Only one physical disk verified. No writes.
- [x] Compare stock table to the new candidate and rehearse an app-only change in memory; keep hardware gated.
- [x] Run shared panel.c on the LAN via WebAssembly, with real LVGL hit testing, a concise handoff and no remote control of the board.
- [x] Rebuild ESP32-S3 offline and rerun host, browser and safety checks. Record results for morning.

- [x] Test two-line KB2 brief over PTY and in LVGL WebAssembly. Check duplicate taps, wide glyph rejection, heartbeat loss and mobile sizing.
- [x] Confirm two independent offline builds match byte-for-byte, including generated application, loader, OTA initialization and table. No upload.
- [x] The owner approved replacing the demo factory app with KitBox. Preserve loader, partition table, OTA metadata, Xiaozhi and user data. Never use the full generated deployment.
- [x] Physical preflight: esptool 5.7.0 confirmed ESP32-S3 v0.2, 8 MB PSRAM, 16 MB flash, secure boot and encryption disabled. Fresh 16,777,216-byte read matched the original exactly. Hard-reset after read, no writes.
- [x] 0.2 app-only deployment at 0x100000: 723,472 bytes verified by esptool and independent full app readback. Physical KB1 READY received; LAN bridge linked via USB.
- [ ] Verify Panel check / Back, USB Seen receipt on LAN and working → reply transition separately.

### Compile and recovery review
- [x] Compile shared LVGL screen on host and verify live-state → virtual serial → touch → browser receipt. See [Panel](PANEL.md).
- [x] Compile the KitBox app via `make build-panel` and inspect hardware-specific build outputs.
- [x] Confirm the image download and disk cost with the owner. Run `make pull`; verify version and architecture.
- [x] Run `make build-demo`; record target, component versions, lockfile, hashes, log and memory budget. Compare generated offsets with original layout. No serial.
- [x] Confirm repeatability with a fresh build directory; record whether offline resolution works. [Evidence](ESP32-BUILD-2026-12-14.md)
- [x] Design Kit’s own partition and recovery strategy. Never assume the vendor demo preserves the two applications.

### First native screen and real host events
- [x] Implement native v0.2 in `firmware/`: touch navigation, Kit status, version and diagnostics; no mic or Wi-Fi initialization. Compile and review before separate flash approval.
- [ ] Test touch corners, readability, reboot and power stability on hardware after approval.
- [x] Single-session LAN Live pilot: verified active turn, browser disconnect/recovery and replayed completion.
- [x] The owner confirmed real turn start and completion. Preview 03 recent activity and loss/recovery checked in browser.
- [ ] Verify session changes and interruptions with live turns.
- [x] Implement the offline [profile-wide observer](plans/2026-12-15-hermes-profile-observer.md): retain observations in plugin memory, recover the bridge by snapshot, and show verified concurrent work even under Limited coverage.
- [x] Verify isolated Live overlap and bridge restart, Replay Dismiss in WASM and JS, and native KB4 over a private PTY. Rehearse setup/update/removal in temporary profiles.
- [x] Re-run canonical `make test-lab` with the clean pinned LVGL checkout, then verify private PTY and Chromium Live/Replay against the rebuilt simulator.
- [x] Build the observer firmware twice from fresh offline inputs, compare the outputs, and rehearse the app-only update against saved captures. No device access.
- [x] Confirm real Hermes activity in the profile-wide LAN preview at the existing URL. Client route not recorded; full qualification remains open.
- [x] Verify the 0.3T fallback, save and verify rollback bytes, deploy 0.5 app-only, compare independent readback, and confirm KB4 boot, live panel activity, and Settings/Back. See [deployment record](DEPLOYMENT.md).
- [x] Retire KitBox's SQLite provider and obsolete tests after the approved observer cutover; leave Hermes' database untouched.
- [ ] Qualify Webapp, Discord, Desktop and agent cron separately. SQLite retirement is not evidence that these routes are covered.
- [ ] Follow the [KitBox feedback plan](plans/2026-12-15-kitbox-feedback.md): preserve the left mic toggle; show **Dismiss** on the right only for an active card. Add a generic attention card only for a verified open prompt. Keep decisions in Hermes; Approve/Deny is a low-priority stretch investigation.

### Audio v0.3 evidence and follow-up
- [x] Sound Lab: handle missing WebAssembly with a packaged JavaScript renderer. Verify first-frame RGB565 equality and touch with `make test-lab`.
- [x] [Sound Lab 0.3](plans/2026-12-14-local-mic-waveform.md): shared RMS + 16-band FFT, simulated input, touch and offline tests. The owner confirmed real microphone response and approved the mirrored dotted spectrum style.
- [x] Observe same-turn lease renewal for long quiet turns; reject stale and expired activity. Deployed host bridge only.
- [x] Simplify to automatic spectrum preview, test interrupted reads, partial starts and failed stops with fake RX, compare two builds and verify 0.3 app-only [deployment](DEPLOYMENT.md) by readback and linked USB.
- [ ] For spoken replies, consider driving the visualizer from outgoing playback samples, not sound picked up by the microphone; show input and output states honestly.
