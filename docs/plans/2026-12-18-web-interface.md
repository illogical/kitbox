# KitBox Web · responsive conversation interface

**Simulation prototype · 2026-12-18.** One tap starts a fresh conversation. Keep Hermes profile activity visible even when no call is active. Resuming a chat uses a browsable list in the side-panel slot, not a dropdown; see [conversation continuity](2026-12-20-conversation-continuity-and-background-work.md).

## Interaction

1. Open with profile presence and the microphone closed. In simulation, keep the label visible and place fixture controls behind it. Before live use, disclose voice and context sharing with the provider.
2. A tap, click, Enter or Space on **New conversation** starts a fresh Kit session. Holding the button has no extra behavior.
3. Immediately change the same control to **End conversation**, including during permission and connection setup. Keep its position stable and reachable. Indicate connecting, listening, thinking, speaking or interrupted using text and an icon. Speaking still permits interruption. Show microphone availability separately.
4. End returns to New conversation with no automatic restart. On failure explain the next action, such as enabling microphone access, tapping to resume playback or reopening Hermes. A dropped call must never appear live.
5. Keep profile activity visible and clearly labeled across chats. Distinguish observer coverage, stale presence and connection failure from call health. The owner requested removal of the visible Limited coverage label; retain the internal tracking state and connection cues. Display ongoing work after hangup. Avoid implying concurrent work belongs to the current call.

## Layout and accessibility

Use a charcoal canvas, high-contrast text, mint activity accents and an unmistakable labeled end control. Reserve reactive waveforms for measured audio. Honor reduced motion. Use native buttons, visible keyboard focus, polite announcements for meaningful transitions, at least 44 CSS px touch targets and WCAG AA contrast. Keep controls clear of safe areas and browser chrome.

Center the toggle beneath presence across phone, tablet and desktop widths. Switch to side-by-side presence and call controls in short landscape windows. Keep End accessible without horizontal scrolling. Test both orientations, split views and zoom.

### Device matrix

CSS viewport sizes in portrait. Test each in both orientations and confirm real values on the device before recording a result.

| Device | Portrait viewport | Notes |
| --- | --- | --- |
| iPhone 15 Pro | 393 × 852 | Safe areas and Dynamic Island |
| TCL NXTPAPER 70 Pro | confirm on device | Android, Chrome; slow-refresh display |
| iPad mini | 744 × 1133 | Split view |
| 11-inch iPad | 834 × 1194 (Pro) or 820 × 1180 (Air) | Split view |
| 13-inch iPad | 1032 × 1376 (Pro) or 1024 × 1366 (Air) | Split view |
| Xreal Aura | confirm on device | Android XR window, normally landscape: 1024 × 720 default, 385 × 595 minimum. See [the Aura plan](2026-12-27-aura-and-think-aloud.md) |
| Desktop windows | 1280 and wider, plus narrow side-by-side windows | Mac Vivaldi first |

Also cover 320 px, 899/900 px, 200% zoom and large text.

### Layout budget

Secondary features (call text, the conversation list and reader, the Activity log) share one panel slot, shown as tabs: **Activity | Conversations** while idle, **Conversation | Activity** during a call. Below 900 px it is a bottom sheet; at 900 px and wider it is the right column. One tab occupies the slot at a time. A header icon button at the top right shows or hides it; there is no panel button at the bottom of the page. The panel opens on load from 900 px and starts closed below that; the owner's choice then holds for the tab. Never cover End, the voice line under the button or notices, never move the button when a call starts or work appears, and never add horizontal scrolling. A desktop-only bottom drawer for Activity was considered and tabled (owner, 2026-12-20).

Everything above Start and End is Hermes (presence or this call's request, its start time and an accent line for steps and problems); the voice state sits under the button. See the [web README](../../web/README.md#screen-layout).

## Chat page

`/chat` is a separate page for typed, turn-based work ([plan](2026-12-27-text-chat.md)). The page switch reads **Talk | Chat | Status**. Talk's layout and budget above are unchanged; its reader gains only an **Open in Chat** button.

From top to bottom:

1. The shared header. Tools (from 1100 px wide) and New chat take the two corner slots.
2. The chat's title. It opens the picker: a panel of about 40% of the height with one full-width row per chat, over a preview of the selected chat. On phones the list fills the page.
3. The conversation, in one centred column. New content is only added at the end. A step is one fixed-height line, and a group of steps grows to six lines before it scrolls.
4. One status line in 44 px that are always reserved.
5. The message box. It grows to a third of the height, or fills the page with Expand. Stop has a reserved place beside Send.

The status line and message box never move when work starts or ends. Text being read never moves when more arrives.

## Installable PWA

Use the [agreed client stack](2026-12-18-web-stack.md). Provide a web app manifest with KitBox name, dark theme and background, standalone display, app start URL, regular and maskable icons, and an Apple touch icon. Keep browser tabs fully usable without installation. Offer brief platform-specific install instructions where helpful.

Cache only versioned public app assets and a generic offline screen. Exclude authenticated HTML, API responses, chat data, presence, SDP and media. Explain when the host is unreachable and disable call start while offline. Never replay queued requests or start a call on launch. Defer update activation and page reload until the call ends.

Test installed launch from the home screen on iOS, iPadOS and Android, plus a supported desktop browser. Verify safe areas, return from background, cold launch with no network, recovery, access revocation and updates during a call. Record differences between standalone and tab behavior.

## Delivery and acceptance

- Prototype with simulated calls and sanitized presence fixtures, including multiple turns, limited coverage, stale data, setup cancellation and failures. Keep simulated data clearly labeled.
- Automate viewport checks at 320 px, each breakpoint on both sides and wide desktop sizes. Check keyboard operation, 200% zoom, reduced motion, orientation changes and no duplicate activation from touch plus click.
- Connect the proven voice adapter. Test Safari on iPhone, iPads and Mac, Chrome on Android, Mac and Windows, and Edge on Windows. Record actual OS, browser, viewport, route and outcome separately from emulation.
- Exercise built-in audio, wired headsets where supported and OS-selected Bluetooth headsets or mic/speaker combos. Confirm audible output, input, echo, interruption and first words after an interruption. Do not promise browser output selection. Test device removal, OS calls, backgrounding, screen lock and network changes. End safely on lost media and require explicit restart.
- Pass when the user can start a new conversation, interrupt and end with the same control on every qualified layout. Verify independent presence remains readable and the page never requests a microphone merely to display status.
