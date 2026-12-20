# Owner checks · presence, Talk and Raycast

Created 2026-12-19. All boxes are open. Write the date, device and browser beside each result. Record outcomes only, never conversation content. A check that fails stays open with a short note.

## A · Cue timing, interface and Raycast

### Completion cue timing

Keep the Raycast Kit Status view and Talk open side by side on the Mac. Reload Talk first.

- [ ] Send Kit a short text turn. Both show Working, then Reply ready.
- [ ] Reply ready clears to Standing by within about 20 seconds, with no tap.
- [ ] Send a second turn while Reply ready is showing. Working replaces it at once and the old cue does not come back.
- [ ] Route used (Webapp, Discord or Desktop): ______

### Talk interface reviews

One walkthrough on Vivaldi/macOS and one on a phone covers the three open releases: [refinement](../DEPLOYMENT.md#talk-ui-refinement-release--2026-12-19), [readiness and wave colors](../DEPLOYMENT.md#talk-readiness-and-wave-colors-release--2026-12-19) and [cohesive status](../DEPLOYMENT.md#talk-cohesive-status-release--2026-12-19).

- [ ] Idle: Standing by headline, resting wave, no voice labels.
- [ ] Setup: same headline style, loading ring and counter-rotating rings.
- [ ] Quiet listening: live-mic status, updated wave colors, clear spacing around notices.
- [ ] While the profile is working: Working headline with a secondary call line.
- [ ] A spoken reply shows the separate reply wave. End releases the microphone.

### Raycast

- [ ] The widget time advances after Root Search is hidden and reopened.
- [ ] With the network off, both views show unknown, then recover when it returns.
- [ ] The Open Talk hotkey opens the page without starting audio.

## B · Parity and call text

Talk was released on 2026-12-19. Raycast needs a reload from the updated checkout before comparing wording.

- [ ] At the same moment Talk and Raycast use the same words: Reply ready, Standing by, Presence unavailable, Partially connected, Observer disconnected.
- [ ] Talk shows a gray **Observed** time that advances, and stops advancing when the feed is lost.
- [ ] During a real call, **Show Conversation** shows your recognized words, the generated voice text and a longer written reply beside the shorter spoken answer.
- [ ] Interrupting a spoken reply marks it Interrupted.
- [ ] On a phone the panel leaves End and the mic status visible.
- [ ] End clears the text at once, including with Hermes work still pending. The next call starts empty.
