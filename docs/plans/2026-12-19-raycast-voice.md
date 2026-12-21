# One shortcut to talk to Kit

Research and proposed sequence · 2026-12-19 · No implementation or device qualification yet.

**Owner direction · 2026-12-21:** The one-shortcut goal is now met in a simpler way: **Talk to Kit** in Raycast opens Talk on a fresh conversation with Start focused, and one press starts the call. The Mac companion is paused. Conversations follow the [Raycast conversations plan](2026-12-21-raycast-conversations.md). Starting and ending with headset play/pause buttons is a separate later item in [tasks](../TASKS.md). The research below is kept for reference.

**Start with Raycast on the Mac.** Put Kit’s activity in Root Search and make one global shortcut start a fresh conversation or end the one on this Mac. Keep talking while working in another app. Keep the Waveshare as a USB presence display on the headless host. Neither the panel nor a watch needs to be in the audio path.

The first useful release can ship independently of background audio. It gives us a **Kit Presence** widget and **Open Talk** hotkey. Opening Talk still requires pressing Start. Call the command **Toggle Kit Voice** only once one press really starts or stops audio after setup. Defer resuming conversations.

## What already works

- The [handoff](handoffs/CURRENT.md) records two natural Vivaldi/macOS calls with tools. Duration, lock, background operation and complete teardown remain unverified. Follow the [voice plan](2026-12-18-web-voice.md), [current implementation notes](../../web/README.md) and [acceptance criteria](../SPECIFICATION.md).
- Talk already handles simultaneous microphone input and reply playback over WebRTC. Hermes handles GPT-Live subscription access, tools and approvals. Each live Start creates a new chat. Ending audio can leave submitted work running.
- [Talk’s visibility handler](../../web/apps/client/src/main.tsx) explicitly ends on document hide. Switching tabs or minimizing can end a call even on a fully awake Mac. Measure opening Raycast, switching apps, covering the window and switching Spaces separately. Preserve this privacy behavior in ordinary Talk.
- [Fastify](../../web/apps/server/src/simulation.ts) serves owner-gated GET `/api/presence` in the private live deployment. Its [strict schema](../../web/packages/shared/src/index.ts) describes profile activity, coverage and link health. It cannot tell us whether the Mac mic is open. The live server has no general remote toggle or chat-list API.

## Raycast experience

[Raycast 2.16 for Mac](https://www.raycast.com/changelog/macos/2-16) introduced extension widgets on December 11. Add **Kit Presence** through [Manage Widgets](https://manual.raycast.com/widgets). Use [Widget.Status](https://developers.raycast.com/api-reference/widget) for a compact title and subtitle. Test the smallest size before adding detail. Example snapshots follow.

| Title | Subtitle | Meaning |
| --- | --- | --- |
| Kit · Working | Limited coverage · 10:42:03 | Confirmed work, incomplete observation |
| Kit · Reply ready | Mac mic off · 10:43:10 | A turn finished independently of this call |
| Kit · Presence unknown | Mac mic live · 10:44:02 | Keep End available through a presence outage |
| Kit · No observed activity | Mac connecting · 10:45:07 | A call can be starting without a task |

Only include the Mac line once a local call owner reports it. Always timestamp snapshots. Use text as well as color. Click or Return opens Talk or brings the active call forward. Put **End This Mac Call**, **Open Talk** and **Check Presence** in the action panel where applicable. A stale End can only end its matching call. Never let it turn into Start. Keep Start deliberate, away from routine status checks.

Root Search disappears. While talking, show a persistent local menu bar mic icon with elapsed time, current route and **End**, plus the system mic indicator. Show Connecting, Mic live, Ending or Unknown based on actual media state. Use a brief Raycast HUD for acknowledged transitions or actionable errors. Avoid notifications for every Hermes turn. An optional [Raycast menu bar command](https://developers.raycast.com/api-reference/menu-bar-commands) can show last-known profile activity on older setups. [Background refresh](https://developers.raycast.com/information/lifecycle/background-refresh) for menu bar and no-view commands has a 10-second minimum and inexact scheduling. Neither that timer nor a cached widget can guarantee a live mic indicator.

## Build in three increments

### 1 · Private extension and read-only widget

1. On the Mac, verify Raycast 2.16+ and the installed SDK’s widget support. Use Create Extension with TypeScript and React. Keep the private package under the [web workspace](2026-12-18-web-stack.md), share the presence validator, and check Raycast tooling with pnpm before adding dependencies. Use the [manifest](https://developers.raycast.com/information/manifest) to declare a widget, a no-view Open Talk command and a status view. Develop locally with fixture data and assign a user-selected global hotkey in Raycast settings. No Store publication needed.
2. Store only the configured private Talk HTTPS origin as a preference. Make a short, bounded GET through Tailscale Serve, reject redirects and unexpected payloads, and verify owner denial from a fixture. Never forge identity headers, relax Host/Origin checks, expose the LAN preview or copy a gateway token. No tab scraping. The [Raycast browser extension](https://developers.raycast.com/api-reference/browser-extension) offers tab and content reads, insufficient for reliable call control.
3. Fetch once per widget run, finish loading on every path and show the check time. Measure actual reruns, cache retention and actions on reopen, wake and network loss. Verify widget scheduling against the installed SDK separately. In an open status view expire data after Talk’s five seconds without a fresh update. If a widget retains old renders, label them as dated observations even when healthy. Never interpret expired data as idle. Distinguish fixtures, unavailable feeds, limited tracking, interruption and failure.
4. Pass when an owner sees the same activity as Talk, including Working under limited coverage, and an outage gives Unknown on refresh. Test keyboard and mouse actions, repeated opens and no idle mic, call or provider traffic. A Quicklink can trial Open Talk before writing code.

### 2 · Prove a real toggle on the Mac

**Preferred experiment** — give a small Mac companion one dedicated Talk window and the persistent menu bar control. Try the existing Talk client in a web view first. Validate private origin, permission prompts, WebRTC negotiation, echo cancellation, playback activation and interruption with fixtures before committing to this approach. [Raycast command lifetimes](https://developers.raycast.com/information/lifecycle) are too short to own a conversation. Closing or restarting Raycast must leave a working local End control.

- Give only this client an explicit opt-in for background conversation, with visible controls before capture. Limit any web view bridge to the allowlisted top-level Talk origin and disable it on navigation. Keep offline, page teardown, fault and local stop handling. If background capture or playback fails, evaluate native Mac audio and WebRTC against the same narrow Talk contract. Keep the foreground launcher usable throughout.
- First prove how a local user gesture reaches the companion. Use an authenticated local channel with caller validation and short-lived, single-use requests. No network mic switch, URL parameters, synthetic keystrokes or unattended starts. [Raycast deeplinks](https://developers.raycast.com/information/lifecycle/deeplinks) can launch commands. Test whether the SDK can distinguish a genuine hotkey from external invocation. If intent or caller cannot be verified, let the companion register the global shortcut directly and use Raycast to focus it or request visible confirmation. Do not bind the same key twice.
- Serialize requests at the media owner. Ignore key repeat and duplicate requests. Read current state there. Off → Start once, connecting or live → End, ending → wait, unknown → show controls. Bind End to the current generation, invalidate pending setup and dispose of late media grants. Denied permission returns to off with guidance. Never auto-resume after failure or wake. Do not seize a phone call. Verify competing-client behavior before promising exclusivity.
- First use requires normal Mac and web microphone consent and route selection. Subsequent presses should work without focusing a browser. Acknowledge live only after capture and transport are ready. End locally stops tracks, playback and peer connection even without network, releases power assertions and detaches from Talk. Preserve independent Hermes work and approvals. Keep all provider and deployment credentials on the host.

### 3 · Qualify five minutes and beyond

The display can go dark while audio continues if the app has execution time, an active audio route and connectivity. A [web screen wake lock](https://developer.mozilla.org/en-US/docs/Web/API/WakeLock) may help visible foreground Talk during an explicit call. It can be revoked and cannot fix hidden-page teardown. On Mac, test normal behavior first, then use a scoped [idle system sleep assertion](https://developer.apple.com/documentation/foundation/processinfo/activityoptions/idlesystemsleepdisabled) only if needed during a call. Allow display dimming. Treat lock as a separate privacy decision, default to ending on lock, and never promise survival of lid close or forced sleep.

| Test | Pass condition |
| --- | --- |
| Fixture first | Rapid presses, duplicate actions, late permission, stale End, missing companion, wrong origin, external launch and lost network cannot start unintended capture. |
| Authorized 10-minute Mac call | On battery and mains, switch apps, invoke Raycast, let display dim, include silence, interrupt a reply and request a harmless Hermes task. Verify two-way sound, real interruption, accurate indicator and immediate local End. |
| Faults | Test route removal, incoming audio interruption, lock, sleep, network loss, crashed renderer and Raycast quit. Verify release, no surprise speaker fallback, no automatic restart and independent presence recovery. |
| Evidence | Record OS, app version, route class, elapsed time, termination reason and observed mic release. Keep identifiers, recordings, transcripts, chat titles and secrets out of logs. Separate fixture results from owner-confirmed calls. |

Run the [workspace checks](../../AGENTS.md) for implementation plus Raycast lint/build and a real Mac smoke test. Obtain approval before installs, live capture or deployment. No unattended recording.

## Other one-tap surfaces

Prioritize the phone already carried. For a standalone wrist microphone, **try Wear OS first if an Android phone and suitable watch are available**. For an iPhone owner, start with Apple Watch as a control for a phone call. These are feasibility rankings. Neither watch has proven the Talk transport.

| Surface | First interaction | Long-call feasibility and next test |
| --- | --- | --- |
| iPhone / iPad | Home Screen Talk shortcut today. Later add a WidgetKit control, Shortcuts action or supported Action button and a Live Activity with End. | For screen-off calls test a native app with [playAndRecord](https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/playandrecord), background audio capability and interruption handling. [AudioRecordingIntent](https://developer.apple.com/documentation/appintents/audiorecordingintent) requires a Live Activity during recording. Verify locked start restrictions separately from continuing an authorized call. |
| macOS outside Raycast | Reuse the companion through a desktop widget, Shortcuts, menu bar or [Control Center control](https://developer.apple.com/documentation/widgetkit/controls-collection). | Same media owner and End path. Widgets show snapshots and invoke actions. Avoid a second audio implementation. |
| Apple Watch | Complication or control opens a paired-phone request. Confirm on phone when required. Show which device owns the mic and acknowledge End. | Wrist-down audio and direct networking need a native proof. [TN3135](https://developer.apple.com/documentation/technotes/tn3135-low-level-networking-on-watchos) restricts low-level connections including WebSockets. Do not assume an assistant qualifies for CallKit VoIP or streaming exceptions. Prove eligibility, private connectivity and audio routing on hardware before porting. |
| Pixel Watch / Wear OS | Tile or complication launches a visible activity. First control Android phone audio, later test wrist audio. | Android provides a [microphone foreground service](https://developer.android.com/develop/background-work/services/fgs/service-types) subject to permission and while-in-use start restrictions. Pair with an [ongoing activity](https://developer.android.com/training/wearables/principles) and End. Check [speaker routing](https://developer.android.com/training/wearables/apps/audio), duplex echo, Bluetooth, battery and thermal behavior with wrist down. |

A watch remote does not transport wrist audio. Require explicit pairing, fresh user action and local consent at the audio owner. If the phone is unreachable show Unknown. For standalone watches first prove authenticated Talk signaling and provider media reachability on the actual device. Do not expose Talk publicly to bypass routing. Repeat the ten-minute test on Wi-Fi and cellular separately, including handoff and interruption.

## Keep the Waveshare useful

1. **Wired room baseline.** Leave USB presence attached to the headless host. Try a USB or Bluetooth conference speakerphone on the Mac running Talk. For the host room, connect USB audio directly to the PC and prototype a local Talk client with physical start/stop and visible mic state. A headless server alone does not use an attached mic. Compare near, desk and across-room intelligibility, reply loudness, echo and barge-in at the same positions. Existing panel spectrum and speaker test tones do not establish conversational range.
2. **Wi-Fi.** Follow the [bounded diagnostics plan](2026-12-18-wifi-diagnostics.md). Compare near-router and problem-room RSSI, disconnect reasons, reassociation, IP loss, TLS reconnects and READY gaps against power and actual transport. Distinguish weak signal from bridge timeouts and USB ownership before replacing hardware.
3. **Bluetooth.** [Espressif’s support matrix](https://docs.espressif.com/projects/esp-adf/en/latest/solution-center/bluetooth-audio.html) rules out Classic Bluetooth and LE Audio on ESP32-S3. A BLE pairing screen cannot add standard headset calling. Pair to the computer or phone. Consider a separate duplex audio module only after proving the room setup.
4. **Panel USB audio.** [Waveshare](https://www.waveshare.com/product/arduino/ai-chat/esp32-s3-touch-lcd-4b.htm) distinguishes USB-to-UART from native USB. Only native USB is a host candidate. Verify board revision, port currently used, OTG wiring, role selection, safe VBUS supply and concurrent serial presence before attaching anything. [Espressif USB Stream](https://components.espressif.com/components/espressif/usb_stream) supports simultaneous UAC mic and speaker in principle. Check actual device descriptors, formats, power, memory and latency. The [panel voice plan](2026-12-16-live-voice.md) shows why 115200-baud serial cannot carry even one raw 16 kHz PCM16 mono stream. A speakerphone still needs a separate viable audio transport to Hermes, local stop and fault handling. Defer firmware work until those gates pass.

Consider replacement hardware only if a self-contained room unit still matters after the wired comparison. Require measured room audio, reliable networking, supported duplex peripherals, a visible capture indicator and physical stop. Preserve the USB display regardless.

## Later · Continue a conversation

Add a separate Raycast List command, **Continue with Kit**. Default to relative time and optional duration, with private titles opt-in. Selecting a row prepares context and an explicit action starts voice. Keep the global hotkey on fresh conversations. First verify Hermes can authorize listing and resuming the owner’s Kit chats and restore appropriate context into a new live voice session. Prove continuity with a harmless prior fact and test deleted, expired, busy and wrong-profile entries. Never silently start fresh on a failed resume. Keep selection references short-lived and opaque, history out of presence and widget caches, and approvals in Hermes. If unsupported, offer Open in Hermes and label it accurately.
