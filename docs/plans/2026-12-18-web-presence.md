# KitBox Web · live presence

**2026-12-18.** The conversation layout is approved. Connect real presence before the [voice integration](2026-12-18-web-voice.md), keeping synthetic voice available for UI testing.

## Data flow

Kit's profile observer → existing Node bridge → read-only HTTP /presence → one Fastify poller → sanitized WebSocket snapshots → presence display.

- Configure the verified bridge address explicitly. Use its existing GET-only route. Never start a second observer or access serial.
- Poll once per second with a one-second request deadline, no overlapping requests, no redirects, and a bounded response body. A failed or malformed response immediately clears the last activity. Polling recovers automatically.
- Accept only Kit's profile projection with validated connection, coverage and observed count. Refuse simulated bridge data. Copy only coarse fields into the browser contract. Ignore panel link, captions, IDs, timing and other content. The bridge deliberately suppresses exact failure and interruption outcomes.
- Publish fresh snapshots even when unchanged. The browser expires presence after five seconds without an update, independently of call state. Disconnect clears activity immediately. Reconnecting starts with unavailable presence until the first fresh snapshot.
- A real presence preview requires built assets, loopback, the exact private HTTPS origin and an explicitly configured owner's Tailscale login. Reject absent or mismatched identity on HTTP and WebSocket requests. Trust Serve's identity headers only on the local backend with the host trusted. Tagged clients lack user identity and will be refused. See [Serve identity headers](https://tailscale.com/docs/features/tailscale-serve). Keep offline fixture mode as the default and plain production startup fail-closed.

## Display

Keep the approved circular voice control and dotted landscape. Mark the source in the presence heading and label the independent voice controls as simulation. Use text as well as color.

| Bridge projection | Display | Wave |
|---|---|---|
| Connected with observed turns | Working, observed count and coverage | Blue, gentle movement |
| Finished | Reply ready, coverage | Violet, settled |
| Generic activity notice | Activity ended, coverage | Amber, settled |
| Connected, initialized, zero observed turns | No observed activity, coverage | Mint, settled |
| Initializing | Connecting to observer | Muted |
| No observer connection, missing or invalid snapshot, or expired stream | Unavailable, reason when known | Dim |

Partial connection and overflow qualify coverage even when real work is visible. Limited coverage can never establish that all of Kit is idle. The fixture call's state and result cannot change real presence. Keep the input indicator and End button independent of presence and honor reduced motion.

## Conversation feedback

Start sends a ripple away from the microphone. End draws it inward. While a conversation is active the surface follows local mic loudness and settles in silence. Profile color and text continue to follow Hermes. The owner-only preview can enable this local meter independently of simulated voice. Respect reduced motion and pause drawing in hidden tabs.

## Acceptance

- Test projection with busy, terminal, quiet, partial, initialization, unavailable, invalid, overflow and simulated sources. Verify the actual HTTP and WebSocket output contains only the allowlisted fields.
- Test shared polling, timeout, reconnect, stale browser handling, identity and origin rejection, and synthetic voice independence. Test the approved layout in mobile and desktop browsers with fixtures.
- Read the existing live bridge without changing it. Run the candidate on an isolated loopback port against that source. Verify sanitized live state over the browser socket. Obtain release-specific approval and confirm the owner login before publishing on Talk. Verify authorized client access, real Working → Reply ready and observed coverage with the owner. Do not claim other Hermes routes are covered without evidence.
- Next follow the voice proof. No live media or Hermes session creation is part of this milestone.
