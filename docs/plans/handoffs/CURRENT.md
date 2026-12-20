# KitBox · current handoff

**2026-12-19 · Linux presence release preparation.** The checkout already contained the Mac completion change in `a18375a`. Extended it so new or restored attention permanently removes success, hidden open prompts and outstanding failure/interruption notices cannot queue a success, and a delayed older completion from another publisher cannot supersede newer activity. Extended fake-clock coverage of delayed delivery, reconnect recovery and independent notice retention. `TMPDIR=/tmp make test` passed all 53 Node cases plus C and Python checks on Node 26.13.1 with `socat`. Rebuilt Panel Lab with the existing locked LVGL/Zig/Binaryen tools and passed `make test-lab` (WASM, compatible JavaScript, native renderer and virtual-serial receipt). The generated bundle includes the owner’s coverage UI cleanup. The physical firmware has not been changed.

The owner approved the [profile bridge release](../../DEPLOYMENT.md#transient-completion-cues--2026-12-19). Before restart, sanitized presence showed all expected observer publishers connected, zero observed turns and an already-offline USB link. The first restart lost the injected environment of the transient unit. Restored the private observer environment from the existing configuration, validated it against the running gateway, supplied the verified LAN /24 and restarted only the bridge again. Verified its candidate entry point, both listening ports, served simulator bundle and healthy sanitized bridge and Talk feeds. Talk and Hermes process IDs remained unchanged. Saved the original unit, historical `ffed92b` server/module sources, previous simulator bundle, private verified environment and candidate/rollback manifests outside Git. USB remains offline. Live completion expiry, early replacement and native Raycast observations remain open.

**2026-12-19 · Transient successful-completion cues.** The owner accepted a 20-second maximum with immediate replacement by fresh observed work. The profile observer now expires successful notices at their event age, clears previous completions on a new turn or restored active snapshot, and never queues successful completions behind concurrent work or attention. Internal terminal deduplication and failure/interruption retention stay separate. The legacy observer also expires success after 20 seconds. Existing bridge projections and consumers receive the resulting current activity/standing-by state without a schema change. Typing itself is not observable; switching begins when Hermes reports the new turn, then propagates on each consumer’s update cadence. AGENTS.md and the specification record this policy.

Validation on Mac with Node 26: `TMPDIR=/tmp make test` passed 47/49 cases, including six new expiry/preemption regressions; two PTY pairing tests require missing `socat`. The updated socket regression confirms that a completion behind concurrent work cannot reappear when that work disconnects. Documentation checks passed. No host deployment, service restart, device access or live transition test. The running Raycast widget still depends on the installed host observer until a separately approved host release. Legacy synthetic fixtures that explicitly inject completion states are test inputs, not evidence of live expiry.

**2026-12-19 · Owner UI policy correction.** Updated AGENTS.md: coverage metadata stays internal, with no coverage warnings, replacement limitation copy or badges in any interface, including diagnostics. This overrides older UI requirements below and in plans. Raycast no longer formats or displays coverage labels. The widget now uses one Stats item: bold current status above a smaller gray Last observed timestamp; observed directly on this Mac, with advancing timestamps. Removed coverage display from Talk, Panel Lab connection details, panel Settings and the panel LIMITED header/color treatment in source. Genuine disconnect and stale/unknown handling remain. Raycast is locally loaded; host and firmware changes are not deployed. Full hardware/simulator compilation is pending the Mac prerequisites. Typecheck, 73 unit tests, four deployment-script tests, web production build and Raycast lint/SDK build passed. Host tests passed 41/43; two PTY pairing cases lack `socat`. `make test-lab` lacks `LVGL_DIR`. Browser suite passed 17 cases; Firefox could not launch with the known profile error and one Chromium synthetic no-audio notice timed out in the full run, then passed on an isolated retry.

**2026-12-19 · Raycast status design and visible refresh fix.** Kit Status now uses a native Detail view with a large activity heading, bold active count, italic coverage explanation and secondary observation/source metadata. Connection Details holds the full diagnostics. Fixed the static visible widget by enabling the existing three-second observer; Raycast keeps visible widget effects running and stops hidden widgets after its grace period. Retained one-minute hidden snapshot scheduling. Native inspection confirmed the status layout and a three-second widget timestamp advance while Root Search remained open. Live transition, hidden/wake scheduling and outage qualification remain open. No host deployment or microphone access. See the [extension README](../../../web/apps/raycast/README.md). Validation passed: typecheck, 73 unit tests, four deployment-script tests, production build, Raycast lint/SDK build and 18 Chromium/WebKit fixture scenarios. Firefox still fails before execution with its profile-folder launch error. Documentation checks passed.

**2026-12-19 · Native access restored.** After the owner expanded Computer Use availability, Raycast and KitBox Fixture became accessible. Verified installed Kit Status in synthetic mode (Working, two tasks, partial observer connection, Limited coverage), saved the private HTTPS origin only in Raycast preferences, then disabled demo and reopened the command. Live status showed Hermes source, Standing by, zero observed work, available feed, connected observer and Limited coverage with dated receipts. Kit Presence rendered live data in Manage Widgets and was added to Your widgets. Raycast Settings showed Not Signed In; no subscription or trial was activated. Full tier eligibility, Root Search sizing, actions, refresh/recovery and Open Talk shortcut remain open. The native companion rendered its embedded page; clicking Start fixture showed Active and clicking End restored Ready in both native and page state, with Mic off throughout. No real capture or live voice. These observations supersede the access blockers below.

**2026-12-19 · Mac iteration 2, partial M1.** Added [Swift/AppKit synthetic companion](../../../mac/KitBox/README.md) with retained WKWebView, nonpersistent storage, denied capture permissions, menu bar End, selectable opt-in Carbon shortcut and serialized fake owner. Four coordinator tests passed on macOS 27.3/Swift 6.4.4. Local release build and ad-hoc signature verification passed at `/tmp/kitbox-mac/KitBox.app`; this is not a distributed release. Window/media behavior has not been observed: native app automation repeatedly timed out. M2/M3 and the ten-minute live matrix remain open. No real microphone, host deployment, service restart or device access occurred.

Approved temporary Node 26.13.1/pnpm 10.30.3 tooling installed under `/tmp/kitbox-mac-tools-authorized`. Frozen workspace install, typecheck, 73 unit tests, four deployment-script tests, production build, Raycast lint and SDK build passed on this Mac. The Raycast development loader reported successful compilation; actual installation, Free eligibility, widget rendering, private preference configuration and global Open Talk shortcut remain unverified because native UI access timed out. The owner supplied the private origin in chat; it has not been written to Git or configured in Raycast. Preserve concurrent README overview edits. Chromium and WebKit each passed all nine synthetic scenarios. Firefox failed to launch with a profile-folder error, including a retry using `/tmp` profiles. One read-only private presence request returned HTTP 200 and passed the shared schema; real state comparisons and recovery are still open.

**2026-12-19 · Project overview revision.** The root [README](../../../README.md) now introduces cross-platform presence and live Hermes voice, describes Talk, Raycast, the Mac companion, dedicated displays and Panel Lab with their qualification limits, and links to setup guides. Removed personal host, hardware, network and checkout details from the overview. Documentation link checks and `git diff --check` passed. Documentation only; no runtime or device verification performed.

**2026-12-19 · Raycast iteration 1 implementation.** The [local extension](../../../web/apps/raycast/README.md) implements Kit Presence using Widget.Status, the Kit Status view and the no-view Open Talk launcher. SDK 2.18.1 is pinned in the web workspace. A shared, strict parser reads only the existing owner-gated GET `/api/presence` through the configured private HTTPS origin. The widget shows a dated observation. The open view polls every three seconds, expires after five seconds, retains the last observation time in memory, handles access refusal and recovers after network loss. Demo mode is explicit, development-only and uses synthetic snapshots and the loopback Talk simulation. The Talk client, server, authentication and voice implementation were left as they were. No service restart, deployment, device access or live voice was performed.

Linux validation used Node 26.13.1 and pnpm 10.30.3. Typecheck, 73 Vitest tests (41 new Raycast cases), the deploy-script test, Talk build and the Raycast CLI distribution build passed. Raycast's ESLint config and Prettier passed. The Store-oriented CLI lint requires author validation and the public manifest schema requires MIT licensing. The local private package has a placeholder author and leaves licensing unassigned. The official schema accepted its other fields. All 18 Chromium/Firefox fixture scenarios passed. WebKit's nine scenarios could not launch because the host lacks browser libraries. Mac local loading on Free, narrow widget rendering, access to the real Talk origin, widget refresh scheduling, offline recovery and keyboard/mouse actions remain open. Follow the Mac installation and qualification steps in the extension README. Keep R3–R5 and call text separate.

**2026-12-19 · Mac implementation plans.** Use Raycast Free and the existing Hermes voice setup. No additional subscriptions or Raycast AI research. Start with [R1 fixture extension](../2026-12-19-raycast-extension.md) and [T1–T2 call text](../2026-12-19-web-voice-transcript.md) independently. Reuse the Talk view in the [Mac companion](../2026-12-19-raycast-mac-call.md). Hermes source supports interim commentary, so begin with completed Kit results. No implementation, Mac qualification or live call in this planning pass.

**2026-12-19 · [Raycast and portable voice research](../2026-12-19-raycast-voice.md).** Start with owner-only presence and Open Talk. Talk ends on document hide. A one-press Mac toggle and ten-minute background call need a separate proof. Planning only, no runtime or device changes.

Public-release privacy cleanup: identifying network and owner details were removed from the working tree. LAN listeners and the web presence adapter now require `KITBOX_LAN_SUBNET` for a private /24; configure it in each private service environment before any future restart. Talk's private preview environment now contains its verified /24; the other services still need their applicable configuration before restart. Existing Git history and commit metadata still need separate sanitization before public publication.

**2026-12-18 · USB presence display and planned KitBox Web.** Kit is the assistant. KitBox is the project and Waveshare. Begin with [AGENTS.md](../../../AGENTS.md) and [tasks](../../TASKS.md). Preserve staged, unstaged and untracked work.

The [currently deployed build](../../DEPLOYMENT.md#talk-cohesive-status-release--2026-12-19) gives setup and call phases the Ready headline style, keeps a secondary call line when the profile is Working, and no longer prompts for Reply ready dismissal. The scripted release verified the client and live presence without starting a call; owner review remains open.

## Talk UI refinement release · 2026-12-19

The Talk source removes the idle signal icon and disclosure, the quiet headline, the visible hangup caption and routine call details. Healthy quiet listening keeps the live-mic status; real Hermes activity, actionable notices and failures still surface. A separate pink reply wave follows measured remote audio while local playback is unmuted. A brief Reply generated cue covers provider-confirmed responses without measured playback; the existing first-response timeout can surface a no-audio warning. Milestones still go to the sanitized journal, and a diagnostic settings panel is deferred. See the [web README](../../../web/README.md#diagnosing-a-quiet-call).

Typecheck, 32 unit tests, the production build and all 18 Chromium/Firefox fixture scenarios passed. The browser fixtures checked quiet and active presence, keyboard hangup, independent synthetic input and output, the fallback cue, reduced motion and interruption. WebKit could not launch because the host lacks its runtime libraries. The owner approved publication; only Talk restarted. The authorized loopback fixture verified the deployed bundle, live mode and available Hermes presence. See the [deployment record](../../DEPLOYMENT.md#talk-ui-refinement-release--2026-12-19). Owner verification of audio and the visual changes on Vivaldi/macOS and a phone remains open.

## Talk silent-call investigation · 2026-12-18

**Update:** after the diagnostics and browser milestone reporting were released, the owner made two real calls in Vivaldi on macOS and reported that the conversation worked, felt fast and natural, and that Hermes's usual tools were reachable by voice. The sanitized journal showed, for both calls, setup in under a second, then session started, speech recognized, response generated, audio detected, and request sent and completed, with no failure category. The first call ended while a request was still waiting. The earlier silent attempt's cause was never identified; the added muted media-element hold for the remote stream is a hypothesis that may have fixed it, and the original code was not re-tested. Teardown of media after hangup and approval or steering flows are not separately verified here.


The owner tried live voice in Vivaldi on macOS: the microphone animation moved, but no response was heard. The reported “No observed activity” was the independent Hermes profile-presence label, not a call-stage result. The failed stage and whether a Hermes task was admitted are unknown. Both user services reported active; no logs, private conversations, live media, or device were accessed for this investigation.

The working tree adds call-stage details, bounded content-free server lifecycle logging, playback setup errors and focused fixture coverage. A detected browser audio signal is not proof of audible playback, and absence of speech or audio is not itself a failure. The installed Hermes reference was at `364f6582025d`; its inspected frameless event shapes match the implementation. No cause has been established and no release, service restart or live test was performed.

Workspace-local TypeScript, unit tests and client/server builds passed. A standalone synthetic browser check passed in Chromium and Firefox, including a generated output signal and teardown. The full browser suite's existing startup required `pnpm`, unavailable on the system path; an attempt to use temporary external tooling was denied. The build updated the workspace's generated server and shared outputs: the running process was not restarted, but the installed Talk unit would load these outputs on a future restart. The server sends new progress messages only to clients that opt in, so the existing published client remains protocol-compatible; nevertheless review the generated outputs and obtain release approval before restarting. See the [web README](../../../web/README.md#diagnosing-a-quiet-call) for diagnostic boundaries and the separate owner-controlled test. Keep live qualification open.

## Talk GPT-Live pilot enabled · 2026-12-18

With the owner's approval, installed the Hermes deployment-token file reference and restarted the gateway. Its existing login page and unauthenticated rejection passed. An authenticated canonical socket verified the configured Kit profile. GPT-Live status reported ChatGPT subscription availability with `gpt-live-1.1-codex` and explicit subscription-only authentication. Published the isolated live client snapshot and enabled the live-mode Talk service drop-in. Removed the visible Limited coverage text by request, keeping actual coverage data and status handling. The existing Talk URL now offers a real New conversation button.

Typecheck, 26 Vitest tests, build and 18 Chromium/Firefox browser scenarios passed. The deployed loopback fixture confirmed the client asset bytes, enabled Start, live disclosure, no Limited coverage text, and no microphone requests on load. WebKit remains blocked by missing host libraries. See [deployment record](../../DEPLOYMENT.md). No provider session or real chat was created during the read-only preflight. Await the owner's actual call and qualify audible duplex speech, delegated work in Hermes, steering, interruption, cancellation and clean hangup. Keep those acceptance items open.

## Talk blank-page recovery · 2026-12-18

Restored the owner-reported blank page. The previous running server registered a static route per asset at startup, then fell through to the SPA HTML for new fingerprinted assets after the workspace build. The preview now serves an isolated private client snapshot, returns 404 for missing assets and supports dynamic static paths. The Talk environment also contains the verified bridge /24. The owner-proxy fixture returned matching HTML, JS and CSS bytes with correct content types, and presence remained available. Chromium independently rendered the installed interface after a full later workspace rebuild. See [deployment record](../../DEPLOYMENT.md). Prepared the separate private live environment using the verified default Hermes home, which also matches the active presence observer profile. At that recovery step, live voice activation still required the gateway restart and owner call. The pilot entry above supersedes that deployment state.

## Talk GPT-Live candidate · 2026-12-18

The owner verified Talk's microphone access and Tailscale HTTPS. Chose the supported Hermes deployment-session-token mechanism over native-app sign-in for unattended service recovery and a seamless Start gesture. See the [revised voice plan](../2026-12-18-web-voice.md) and [private credential setup](../../../web/README.md#private-credential-and-profile). The random token was created outside Git in `~/.config/kitbox-web/hermes-token`, mode 0600. A scan of tracked and unignored workspace files found no occurrences. At the candidate stage, the gateway and Talk remained on their previous configuration. The pilot entry above records the later approved activation.

The explicit `--live --assets` candidate implements a single call reservation, subscription-only status and SDP exchange, the new Hermes `frameless_bidi` WebRTC dialect, a profile-scoped canonical socket and new chat, correlated delegation, steering, cancellation, and local media teardown. Reference checkout `364f6582025` selects `gpt-live-1.1-codex`. Approvals and clarification remain in Hermes Web. The voice model's small talk and task delegation are separate from the observer presence feed. Live calls, vendor interruption behavior and authenticated proof are still open. The existing Talk visual interface and simulation remain available.

Web typecheck, 26 Vitest tests, build and 18 Playwright scenarios (nine each in Chromium and Firefox, including a mocked live WebRTC button and teardown) passed. The initial browser run found a preview readiness regression, corrected and rechecked in both browsers. WebKit launch remains blocked by missing host libraries. Automated tests use fixture media and fake gateway responses. No real speech, provider session or Hermes conversation was submitted. The pilot entry above records the subsequently approved gateway and service activation. A real phone call remains to be qualified.

## Talk local microphone meter · 2026-12-18

The owner confirmed the presence animation and approved the local meter release. Start requests the client microphone and End releases it. During calls, the wave follows local sound levels and keeps the presence color. The owner-only HTTPS preview has `KITBOX_LOCAL_METER=1`. Media stays local and replies remain simulated. See the [web README](../../../web/README.md).

Typecheck, 16 unit tests and build passed. Eight browser tests passed in Chromium. Seven passed initially in Firefox and the meter case passed on an isolated rerun after a Vite reload interrupted it. WebKit still lacks host libraries. Synthetic tones verified movement, silence and release. Physical mic sensitivity and mobile browser behavior await client review. For live WebRTC, reuse the same input track and preserve teardown.

## Talk wave and dismissal · 2026-12-18

The owner confirmed Talk worked after upgrading Hermes. The approved UI release uses traveling waves during work, a violet completion ripple and a static resting surface. Tap Reply ready to dismiss it in the current tab. Repeated finished snapshots stay dismissed until a different state arrives or the page reloads. The coarse feed has no reply ID. The idle microphone keeps its accessible name. Voice is simulated.

Typecheck, 14 unit tests, build and six browser scenarios each in Chromium and Firefox passed. WebKit still needs host libraries. The deployed assets matched the candidate and the local backend reported an available presence feed. Recheck the installed Hermes version and APIs for the [voice proof](../2026-12-18-web-voice.md).

## KitBox Web · real presence preview · 2026-12-18

The owner approved the layout and asked to connect real presence before voice. Follow the [presence plan](../2026-12-18-web-presence.md). Talk now reads the existing Kit bridge once per second through the bounded server adapter and broadcasts sanitized snapshots. The UI distinguishes quiet observed activity, partial coverage, generic activity notice, completion, observer initialization and feed loss. Voice remains explicitly simulated. The preview uses the existing loopback service with its private environment configured for the bridge address and the owner’s unique tailnet identity. The owner check rejects missing and mismatched identities. Tagged clients do not have a user identity.

Typecheck, 14 Vitest tests, production build and six Playwright scenarios each in Chromium and Firefox passed. WebKit remains blocked by host libraries. The isolated candidate and published local backend returned real quiet presence with all observer connections, limited coverage and zero observed active turns. Tested HTTP and WebSocket at the published loopback backend using local proxy fixtures. Unauthenticated and wrong-identity requests returned 403. The tagged host's HTTPS request also returned 403. Owner-originated HTTPS use and a real busy-to-finished transition in Talk are pending the owner's confirmation. Existing bridge and Hermes gateway reported active. See [deployment history](../../DEPLOYMENT.md).

Next qualify the owner's device and follow the [voice plan](../2026-12-18-web-voice.md) for the authenticated subscription-only voice proof.

## KitBox Web · new conversation prototype · 2026-12-18

The owner approved publishing the redesigned simulation to Talk. This supersedes the earlier picker flow. Each start creates a fresh fictional chat. Defer history and resume to a future list view. The dotted wave represents Hermes profile presence independently of call state. Open Simulation for synthetic delegation, interruption and setup scenarios. See the [interface plan](../2026-12-18-web-interface.md).

From `web/`, `pnpm typecheck`, `pnpm test` (nine tests) and `pnpm build` passed. `pnpm test:e2e` passed five scenarios each on Chromium and Firefox. WebKit still lacks host libraries. Reviewed simulated phone, landscape and desktop layouts. Verified HTTPS start, listening and hangup in Chromium after publication. Await the owner’s device review. Live voice, real presence and microphone access remain off.

## KitBox Web · first milestone implemented

The isolated [web workspace](../../../web/README.md) follows the [approved stack and implementation sequence](../2026-12-18-web-stack.md). Node 26.13.1 and pnpm 10.30.3 were used. pnpm was installed temporarily under `/tmp/kitbox-web-tooling`, dependencies and a single lockfile are in the workspace. Frozen offline install succeeded from the temporary package store.

The React/Vite and Fastify harness supports fictional chat selection and creation, synthetic permission, call start/end, delegated fixture results, interruption, subscription quota refusal and separate sanitized presence. It reserves one call at a time, disposes late grants, releases input on control loss and leaves submitted fixture work to finish after hangup. No provider or microphone access exists in simulation. Plain production startup fails closed until the live adapter is ready.

From `web/`, run `pnpm install --frozen-lockfile`, `pnpm dev` (http://127.0.0.1:5173), `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e`. See the README for the explicit built simulation command. For this session the temporary pnpm bin directory was added to PATH and Playwright used `PLAYWRIGHT_BROWSERS_PATH=/tmp/kitbox-web-browsers`.

Typecheck, six Vitest tests and production artifact build passed. Built fixture startup, SPA navigation, missing API 404 and fail-closed live startup were checked. The Playwright suite passed all three scenarios each in Chromium and Firefox. WebKit could not launch on Omarchy because the downloaded Ubuntu fallback build needs legacy ICU and libxml2 libraries, among other runtime dependencies. Keep WebKit pending on a compatible host. No system libraries were installed. The unchanged root `TMPDIR=/tmp make test` suite also passed, including the 42 Node host tests.

The installed Hermes CLI reported `v1.0.2+1608.g07ff4c2`; checkout matches the voice research. The Hermes gateway and existing KitBox device bridge reported active/running. The bridge listened on `<host-ip>:18404`, and port 18407 had no TCP listener when inspected. Running Hermes API authentication, profile scope, entitlement and voice delegation remain unverified. Source findings and exact route names are in the web README. Next, follow the [voice plan](../2026-12-18-web-voice.md) for an authorized live proof before the [full responsive PWA](../2026-12-18-web-interface.md). Keep the USB bridge, firmware and Panel Lab independent.

### LAN preview, Tailscale HTTPS and boot startup

The owner requested LAN access to the fixture app while preserving the existing Tailscale Hermes web application. A transient `kitbox-web-preview.service` initially served the built simulation at the private LAN address. The owner requested port 17117 in keeping with his custom web apps. The new listener and HTTP response were verified locally and port 18407 was no longer listening. UFW was active. The owner chose to keep the firewall closed, so the pending firewall authorization was cancelled. The original bridge remains on 18404 and both existing services reported active. A separate instance on 15408 verified a full simulated call in Chromium using the actual insecure LAN origin. Typecheck, Vitest and build passed. See the [web README](../../../web/README.md) for start and stop commands. This temporary preview is not a production deployment; microphone access and real Hermes APIs remain disabled.

For the later private HTTPS stage, use Tailscale Services with the existing Hermes UI on its own `hermes` Service and a distinct conversation Service. **Talk** (`talk.<tailnet>.ts.net`) is the conversation Service. The owner shared the tailnet policy and requested proposed changes. Read-only inspection showed Tailscale 1.104.7, the host untagged, and `host.<tailnet>.ts.net` proxying to `127.0.0.1:9120`. Reuse the existing `tag:hermes` host tag, add `svc:hermes` and `svc:talk` to the admin HTTPS grant and to `autoApprovers.services` with `tag:hermes`. Define each Service on `tcp:443`. Future Serve backends are `127.0.0.1:9120` and `127.0.0.1:17117` respectively. Review the host identity change before tagging the host. Keep the existing host Hermes URL working until the separate Service is verified. The owner confirmed both Service definitions and the updated policy. `tailscale service list` showed both HTTPS names. The owner applied `tag:hermes` and attached both Services. The active mappings were verified, and the owner confirmed the private Talk URL was reachable. The temporary fixture unit was moved to `127.0.0.1:17117` with the private HTTPS origin configured. Direct backend verification accepted Talk’s intended Host, and Hermes returned a login redirect with the intended Hermes Host. Seven Vitest tests passed including the exact HTTPS origin test. Attach the Services from a tagged host using `sudo tailscale serve --service=svc:hermes --https=443 http://127.0.0.1:9120` and `sudo tailscale serve --service=svc:talk --https=443 http://127.0.0.1:17117`. Verify both HTTPS endpoints from the owner’s client before retiring the original Hermes mapping.

The owner requested boot startup. The transient preview was replaced by the enabled [systemd user unit](../../../web/deploy/kitbox-web-preview.service), installed in `~/.config/systemd/user/kitbox-web-preview.service`. The exact Talk HTTPS origin is set in `~/.config/kitbox-web/preview.env`. The unit runs the built simulation on loopback and restarts on failure. `Linger=yes` for the owner and `tailscaled.service` enabled were verified. The installed unit reported active and enabled, the local HTTP response succeeded, both Serve mappings remained configured and Hermes/bridge services remained active. Full reboot and client reachability after reboot remain unverified. No firewall changes.

The owner reported an invalid Host header at the new Hermes HTTPS login page. The gateway's `webapp.public_url` still pointed to the host. Set it to the private Hermes HTTPS origin in `~/.hermes/config.yaml` and restarted `hermes-gateway.service`. The actual HTTPS root followed its redirect to a 200 HTML login page, the protected sessions API returned 401 without authentication, and direct login requests with the old or an unrelated Host returned 400. Talk returned 200 and all three user services reported active. Authenticated client use and reboot verification remain open.

## Independent device work

- Keep USB-C to the Hermes mini PC as the preferred setup. With device authorization, confirm the active transport, header, reconnect, cold boot and bridge recovery. Opening serial can reset the panel. Check the current service owner first.
- Keep [Wi-Fi diagnostics](../2026-12-18-wifi-diagnostics.md) short and independent. The owner reported recurring drops in a nearby room. The underlying cause is unknown. The first active transport retains control while fresh, even if USB is subsequently attached.
- [Physical microphone shutdown](../2026-12-15-microphone-shutdown.md) and [panel voice](../2026-12-16-live-voice.md) are deferred. Preserve the local spectrum animation and controls. Browser voice uses the client device.

## Latest recorded deployment

The [Wi-Fi deployment](../../DEPLOYMENT.md) supersedes the 0.5 image. Two app-only writes were verified on December 16, most recently the 1,609,712-byte header update. USB pairing, Wi-Fi join and TLS with USB active were observed. Sustained wireless-only operation and the final physical header remain unconfirmed. Keep private rollback evidence outside Git.

The owner confirmed Working → Reply ready and Settings/Back on 0.5. Last confirmed speaker release was 0.3T and microphone/spectrum release was 0.3. Do not carry those results forward to later builds without testing.

## Earlier observer evidence · 2026-12-16

The plugin retains bounded observations and sends v3 replacement snapshots
and ordered changes to the opt-in bridge. The continuation fixed independent
publisher budgets and an ineffective assembly timeout, added negotiated KB4
status and local card dismissal, and rehearsed installer recovery and removal
in temporary profiles. Read the [rollout criteria](../2026-12-15-hermes-profile-observer.md)
and [pilot guide](../../../integrations/hermes/README.md).

`TMPDIR=/tmp make test` covers registration, overlapping turns, bridge restart
and plugin reload. Separately, `OUT=<private-native-lab> python3 -B
firmware/host/observer_test.py` passed with a freshly compiled panel and a
private PTY, and the KB2 brief fixture still produced one Seen receipt for two
taps. `node --test firmware/host/profile-browser.test.mjs` verified Live overlap
from synthetic hooks, then reloaded both Chromium renderers after bridge restart
to confirm they found the retained turn. Independent Replay verified two local
dismissals in WASM and JS fallback. Four installer tests passed with cached
Hermes round-trip YAML, without installing dependencies.

Canonical `make test-lab` passed with a clean pinned LVGL Git checkout and
Binaryen 123.0.0. The paired KB2 fixture now reads the extra `KB4 READY`
line before checking the single Seen receipt. Private PTY and Chromium tests
passed against the rebuilt outputs. The shared panel still displays `0.5`;
look for **Simulated Live** in the isolated simulator to identify profile mode.

Two fresh network-disabled ESP32-S3 builds of `eb56867` matched source
manifests, locks, flash arguments, app, bootloader, partition table and OTA
initializer. The app is 964,608 bytes, SHA-256
`1443281fe36430223d4e169a158e41c206eee8428f3fbb6b30a0090985eec879`.
The offline layout rehearsal matched the saved partition table and reversed
the app-only change across 236 sectors. Before writing, the device capture
matched the known-good 0.3T readback and erased OTA selection.

Tombstones and recently seen stream epochs are bounded, not an audit log.
At the observer pilot, the main Hermes gateway ran the turn-only profile observer via a
temporary systemd launcher override. The LAN URL was served by
`kitbox-profile-device.service`, which also owned the USB panel. The owner confirmed that the LAN preview showed live
Hermes activity on December 16; a follow-up `/presence` check showed a finished
turn with the observer connected and coverage Limited. The client route was
not recorded, so this is not separate Webapp or Discord qualification. The
loopback pilot is stopped. KitBox's SQLite provider was retired from source
after the live panel pilot. The observer remains the live provider. A SQLite
rollback would require restoring a previous release and the privately saved
launcher settings, not changing Hermes' database.

The [deployment record](../../DEPLOYMENT.md#profile-observer-05--2026-12-16--live-panel-confirmed)
covers the verified 0.3T fallback, app-only write and independent readback,
KB4 boot handshake, and the owner's physical 0.5 checks. Physical reconnect,
live bridge restart, and audio checks are still open.

## Evidence and limits

- The [Hermes observer pilot](../../../integrations/hermes/README.md) describes both providers. Qualify Webapp, Discord, Desktop and agent cron separately. Tools and prompts are off in the live pilot; script-only jobs bypass agent turns. Tap the version for Settings and **Mute sound**. Dismiss applies to the panel card only.

- Waveshare ESP32-S3-Touch-LCD-4B, 480 × 480. Original dotted wave when muted; local tap for 16-band FFT, no recording, streaming or remote activation. The owner verified physical response, not calibration, stop latency, power cycling or fault recovery. Version opens diagnostics. Seen is a receipt, never approval.
- [Deployment & rollback](../../DEPLOYMENT.md): two matching offline builds, app-only readback, USB linked. Local recovery copies accepted. Keep backups private. No further flash, reset, serial takeover, mic recording, Wi-Fi, installs or publishing implied.
- LAN panel · presence feed. Live shows coarse profile-wide activity on the trusted LAN; Replay runs synthetic events. The latest firmware build includes the KIT header and status dot. Verify the actual running preview independently. See the [Panel Lab guide](../../PANEL-LAB-0.2.md).
- The paired fallback reads one explicit session. Never silently rebind or print session identifiers. Check metadata only. `server.mjs` does not yet supply `briefFor`; KB2 parsing and receipts were exercised on a PTY, not verified as real physical summaries. Plain “Reply ready” is not proof of success.
- See [acceptance criteria](../../SPECIFICATION.md), [history](../../CHANGELOG.md) and [future ideas](../../BRAINSTORM.md).
