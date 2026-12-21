# Mac voice companion · one-key implementation

**Paused · 2026-12-21, owner decision.** For now Raycast opens Talk (**Talk to Kit**, then one press on Start) and conversations come from the [Raycast conversations plan](2026-12-21-raycast-conversations.md). The M1 synthetic target in `mac/KitBox` stays. M2–M4 below are kept as written and may be revisited if the companion keeps proving useful.

Proposed R3–R4 · 2026-12-19 · Follows the [extension plan](2026-12-19-raycast-extension.md). The Mac owns the shortcut and media lifetime by default. Raycast provides discovery, presence and a way back to the call. This choice delivers the desired keystroke without trusting every way a Raycast command can be invoked.

## M1 · Prove the window before building the integration

Create a small Swift/AppKit target under `mac/KitBox` with a status item, an accessible resizable window and one WKWebView. Start with a fake media owner and synthetic Talk page. Keep build output and local signing settings outside Git. Record supported OS and SDK versions after compiling on Mac. No login item or microphone request at launch.

- **CallCoordinator** runs on the main actor and serializes shortcut, menu, page and lifecycle events. **TalkWindow** retains one web view for the call. **StatusItem** shows explicit labels and exposes End without a browser round trip. **Shortcut** registers one configurable chord when enabled, detects conflicts and ignores autorepeat. Prove keyboard behavior without logging keystrokes or requesting broad input access.
- Load only the configured private HTTPS Talk origin in a nonpersistent data store. Validate each top-level navigation and each bridge message against the actual origin, main frame and current document. Block popups, downloads and unexpected navigation. Open approved Hermes links externally by deliberate action. Revoke the bridge and end on document replacement or process termination.
- Configure the microphone usage description and appropriate audio input capability for the chosen signing sandbox. Use [WKUIDelegate](https://developer.apple.com/documentation/webkit/wkuidelegate) to gate microphone requests on the expected frame, origin and pending local gesture. Deny camera, background page requests and unsolicited prompts. Respect both system and WebKit decisions. Verify first-run behavior on an authorized Mac. If WebKit requires a page click for capture or playback, surface it and keep the one-key claim open.
- Prove synthetic duplex playback, interruption, visibility events and teardown before trying live media. Then test the actual private page, echo control and device switching with consent. If minimizing suspends WebRTC or breaks End, retain foreground-only mode. Evaluate native WebRTC only after measuring that failure. A native port must reproduce Talk signaling, provider data-channel framing, cancellation, authentication and privacy checks.

## M2 · Bind the existing page to explicit actions

Add an optional `mac-host.ts` adapter to [Talk](../../web/apps/client/src/main.tsx). Reuse [CallController](../../web/apps/client/src/call.ts), [LiveVoiceSession](../../web/apps/client/src/live-voice.ts) and the existing owner-gated Talk socket. The wrapper should supply no Hermes credentials. Use a versioned page handshake limited to this web view, never a query parameter or a remotely callable server action.

| Direction | Proposed messages | Boundary |
| --- | --- | --- |
| Page → app | ready with supported features, state with local generation, phase, capture and playback flags, ended with fixed reason | Allowlisted enums and booleans. No page content, raw errors, chat IDs, SDP or transcripts. |
| App → page | start once for current document and fresh generation, end that generation, reveal conversation, revoke background permission | Reject replay, expired start, unexpected phase and mismatched document. End stays available even after start permission expires. |
| Raycast → app | focus window initially. Later read coarse state or end a matching local generation | No remote Start. No generic command runner. Separate call state from profile presence. |

Use a random document challenge and per-call local generation, never the Hermes identifier. Invalidate pending work on navigation, disconnect or End. If startup is cold, only honor a short-lived explicit gesture once the page is ready and unlocked. Expire to visible Ready after five seconds. Opening the app, restoring windows, deep links and reconnects never start audio. Keep in-page Start and End synchronized with the same coordinator. No duplicate calls from simultaneous gestures.

**Background policy.** Ordinary Talk retains end-on-hide. In the dedicated window, allow a hidden call only with explicit background opt-in, an established local handshake, active status control and a healthy watchdog. Maintain pagehide, offline and socket-loss cleanup. Test actual hidden timers. On lost supervision or stalled teardown, stop capture through supported WebKit controls and destroy the media view if necessary. Verify the OS mic indicator clears before marking Off. Window close means End. A separate **Hide Window** command keeps an opted-in call going. End on lock, sleep, user switch, logout or route loss by default. Never disable screen lock. Test a scoped [idle sleep assertion](https://developer.apple.com/documentation/foundation/processinfo/activityoptions/idlesystemsleepdisabled) only if necessary and release on every exit.

## M3 · One authoritative toggle

| Current state | Shortcut | Feedback and invariant |
| --- | --- | --- |
| Ready and unlocked | Allocate generation and request Start | Show Connecting and End immediately. If input opens early, show Mic live during setup too. |
| Permission pending or connecting | Abort generation | Dispose late streams and answers. A permission prompt can outlive the call. |
| Active | End matching generation | Stop local input and output first. Close peer, detach Talk, clear text and release assertion. Admitted work may continue. |
| Ending | Ignore repeat | Wait for teardown evidence. Never queue Start. |
| Unknown, locked or failed | Reveal recovery when safe | No capture. Require fresh Start after recovery. |

A busy owner on another device must reject the attempt and release local tracks. A mic flag comes from capture state, not volume or the presence wave. Show elapsed time and route class if available, plus **Show Conversation** and **End**. Preserve the existing muted-output and no-audio warnings. Keep local End functional when Raycast quits or the network fails.

## M4 · Integrate with Raycast progressively

1. Launch or activate the installed app by verified bundle identity for **Show Conversation**. Focus a neutral window when idle. Require local reveal if the call text is hidden. No content in URLs, arguments, clipboard, notifications or restoration state.
2. Test a signed macOS helper and authenticated local IPC for optional state and targeted End. Verify peer identity at both ends, bind to the signed companion and current user, restrict operations, bound payloads and timeouts, and reject replay. Prove the actual caller chain through Raycast. A signed executable anyone can launch is insufficient proof of an intentional hotkey. If validation fails, keep focus-only integration and menu bar End.
3. Evaluate Raycast-owned toggle only if [launch context](https://developers.raycast.com/api-reference/environment) can reliably exclude [deeplinks](https://developers.raycast.com/information/lifecycle/deeplinks), scheduled launches, other extensions and automation. Foreground launch alone is insufficient. Otherwise keep the companion shortcut. Never register both.
4. Reuse the [Talk transcript view](2026-12-19-web-voice-transcript.md) in the same web view. A user can keep a narrow floating window beside another app. Hide it on demand without muting. Never mirror its contents into a widget or fetch another session to populate it.

## Release gates

- Unit-test the coordinator with a fake clock, media owner and page. Cover duplicate presses, concurrent page and native End, delayed grants, stale acknowledgments, denied access, invalid origins, forced navigation, suspension and missing helper. Run the Swift target’s tests and a clean signed Mac build. Run all [web checks](../../AGENTS.md) for adapter changes. Prove ordinary browsers still end on hide.
- With authorization run the [ten-minute matrix](2026-12-19-raycast-voice.md#3--qualify-five-minutes-and-beyond) on mains and battery. Include quiet stretches, overlap, headphones, switching Spaces, minimizing, Raycast relaunch, reading text while hearing a shorter response, a competing phone, lock and network loss. Verify hardware capture release separately from UI state. Record versions, elapsed times and outcomes only.
- Release the companion privately after review. Verify upgrade signing and permissions. Roll back by ending the call, disabling the shortcut, quitting the app and restoring Open Talk. Old Talk or companion versions must fall back to foreground behavior on handshake mismatch. No service restart or deployment implied by this plan.
