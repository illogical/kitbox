# KitBox Web · responsive conversation interface

**Planned · 2026-12-18.** Build alongside Panel Lab after the [voice proof](2026-12-18-web-voice.md). Optimize for reaching Kit in one tap after choosing a chat, with useful presence even when no call is active.

## Interaction

1. Open a dark page with Kit's name, profile activity and an accessible chat picker. Show recent eligible chats and **New chat**. Keep the microphone closed. Explain that starting shares voice and recent selected chat context with the live provider.
2. Show the selected chat title above one large **Start conversation** button. Disable start until selection is valid. A tap, click, Enter or Space starts a call. Holding the button has no extra behavior.
3. Immediately change the same control to **End conversation**, including during permission and connection setup. Keep its position stable and reachable. Indicate connecting, listening, thinking, speaking or interrupted using text and an icon. Speaking still permits interruption. Show microphone availability separately.
4. End returns to the selected chat with no automatic restart. On failure explain the next action, such as enabling microphone access, tapping to resume playback or reopening Hermes. A dropped call must never appear live.
5. Keep profile activity visible and clearly labeled across chats. Distinguish observer coverage, stale presence and connection failure from call health. Display ongoing work after hangup. Avoid implying concurrent work belongs to the selected chat.

## Layout and accessibility

Use a charcoal canvas, high-contrast text, mint activity accents and an unmistakable labeled end control. Reserve reactive waveforms for measured audio. Honor reduced motion. Use native buttons, visible keyboard focus, polite announcements for meaningful transitions, at least 44 CSS px touch targets and WCAG AA contrast. Keep controls clear of safe areas and browser chrome.

| Available CSS width | Layout | Target checks |
|---|---|---|
| Below 600 px | One column, large central toggle, compact presence, chat picker sheet and expandable details | iPhone 15 Pro in Safari and TCL NXTPAPER 70 Pro in Android Chrome. Check tall screens and increased type size. |
| 600–899 px | Centered call controls, collapsible chat list and recent activity below | iPad mini and narrow iPad split views |
| 900–1199 px | Two columns for the call and profile activity, chat picker above controls | iPad 11-inch and landscape tablets |
| 1200 px and above | Persistent chat list, central call controls and activity details | iPad 13-inch landscape and desktop windows |

Treat widths as starting points. Test each target in portrait and landscape where applicable. Collapse side panels first for short windows, split views and zoom. Keep chat selection and End accessible without horizontal scrolling. Explore opt-in transcript display, elapsed call time and diagnostics only after the main flow works.

## Installable PWA

Use the [agreed client stack](2026-12-18-web-stack.md). Provide a web app manifest with KitBox name, dark theme and background, standalone display, app start URL, regular and maskable icons, and an Apple touch icon. Keep browser tabs fully usable without installation. Offer brief platform-specific install instructions where helpful.

Cache only versioned public app assets and a generic offline screen. Exclude authenticated HTML, API responses, chat data, presence, SDP and media. Explain when the host is unreachable and disable call start while offline. Never replay queued requests or start a call on launch. Defer update activation and page reload until the call ends.

Test installed launch from the home screen on iOS, iPadOS and Android, plus a supported desktop browser. Verify safe areas, return from background, cold launch with no network, recovery, access revocation and updates during a call. Record differences between standalone and tab behavior.

## Delivery and acceptance

- Prototype with simulated calls and sanitized presence fixtures, including multiple turns, limited coverage, stale data, long titles, empty chats and failures. Keep simulated data clearly labeled.
- Automate viewport checks at 320 px, each breakpoint on both sides and wide desktop sizes. Check keyboard operation, 200% zoom, reduced motion, orientation changes and no duplicate activation from touch plus click.
- Connect the proven voice adapter. Test Safari on iPhone, iPads and Mac, Chrome on Android, Mac and Windows, and Edge on Windows. Record actual OS, browser, viewport, route and outcome separately from emulation.
- Exercise built-in audio, wired headsets where supported and OS-selected Bluetooth headsets or mic/speaker combos. Confirm audible output, input, echo, interruption and first words after an interruption. Do not promise browser output selection. Test device removal, OS calls, backgrounding, screen lock and network changes. End safely on lost media and require explicit restart.
- Pass when the user can choose a chat, start, interrupt and end with the same control on every qualified layout. Verify independent presence remains readable and the page never requests a microphone merely to display status.
