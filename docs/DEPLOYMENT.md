# KitBox · app-only deployment record and repeat checklist

For approved Talk client updates on the existing live host, use the [scripted release workflow](../web/README.md#tailscale-preview-service). It does not deploy firmware, install server changes, or restart Hermes.

## Webhook bridge test release · 2026-12-31

The owner asked to restart the bridge to test `feature/webhooks` (`3c35d15`) before deciding on the merge. `TMPDIR=/tmp make test` passed with Node 26 (63 Node cases plus the C and Python checks). The previous release snapshot matched `main`, so the branch is the only code change. Copied it to the private `presence-releases/webhooks-3OdwMm`, added the branch's four bridge modules, set `KITBOX_WEBHOOKS_FILE` to the ignored `webhooks/watchtower.json` (changed to mode `0600`, which the bridge requires) and restarted only `kitbox-profile-device.service`. The unit was active, logged `Webhook watchtower: connected`, and `/presence` showed all observers connected. USB read offline before and after. Real turns in Watchtower are unverified. Hermes, Talk, firmware and the observer plugin were not changed.

Rollback: delete `95-kitbox-webhooks.conf` from `/run/user/1000/systemd/user/kitbox-profile-device.service.d/`, run `systemctl --user daemon-reload` and restart the bridge. That returns it to `completion-hsbzkqu7`.

## Dictation transcription service · 2026-12-27

Installed `kitbox-transcribe` with [`services/transcribe/install.sh`](../services/transcribe/README.md): a loopback user service, enabled with lingering on. Readback: health answered, sample audio of 27, 95 and 300 seconds came back as text, and it answered again after a restart. A reboot has not been tested. No web, Hermes, bridge or panel change.

## Talk hot-reload dev mode · 2026-12-21

The owner asked for the Talk origin to serve the hot-reload dev site so web iterations show up without a release step. Added `--dev-client` to the server, `vite.talk-dev.config.ts`, `scripts/talk-dev.mjs` and the `talk-dev.conf` drop-in (see the [web README](../web/README.md#talk-hot-reload-dev-mode)). Typecheck, 178 Vitest tests and four deploy-script tests passed beforehand. After installing the drop-in, I restarted only Talk. Vite listens on loopback 17117 and live Fastify on loopback 17119. On loopback with the owner identity, the page, source modules, `/api/presence` and `/api/conversations` returned 200, `/events` delivered its live-mode and presence messages, and the Vite hot-reload socket connected. The page sends `microphone=(self)`. A missing or wrong identity got 403 from both ports. No call was started, and a call through the dev site plus hot updates arriving over Tailscale on a device remain owner checks. Hermes, the bridge and the device were not touched. The last release snapshot stays in place for a return to release mode.

## Talk refinement R1–R3 release · 2026-12-20

The owner approved one read-only chat check and a release. The last call ended about 1h30m before. Typecheck, 149 Vitest tests, four deploy-script tests and the build passed again on the exact staged tree. The 19 Chromium and 19 Firefox scenarios had passed on the same source; WebKit cannot launch on this host. `pnpm deploy:talk --apply` published `live-4f208e854da1c64c` (rollback snapshot `live-42e9f9bc55dfd0dd`, private backup `talk-release-backup-rCgOgy`), restarted only Talk and verified the owner gate, served bytes, live mode and Hermes presence. The restart also loaded the server change (`GET /api/conversations/:handle`). No call was started.

Read-only check, through the released route with the owner identity on loopback. Only status codes, counts and hashed row comparisons were printed. The list returned 10 rows. Reading the first non-running chat returned 6 messages and fresh handles. A second read with the returned handle succeeded with the same count. Three seconds later the list page was unchanged (title, last-active time and running flag for every row), and the row was not running. The Talk journal recorded nothing for the reads. Detach is sent on every read, but Hermes-side detach was not observed directly. Eastern times on devices, real step labels, the panel on real devices and the finish cue remain owner checks.

## Talk work timestamps and resumed-chat close · 2026-12-20

Work rows in the call log now show `Started`/`Finished` wall-clock times beside the duration (client only). Talk also closes a continued chat on End when Talk created it (`info.client.name === 'kitbox-talk'`) and no request is in flight, so it is listed again; chats started elsewhere are only detached. Cause is inferred from the owner's screenshots, not probed live. Typecheck, 137 Vitest tests, four deploy-script tests and the build passed. Playwright e2e initially could not run because browsers were missing; after the owner approved installing them (`playwright install chromium firefox`), all 32 Chromium and Firefox scenarios passed. A chat whose request is still running at End stays unlisted until Hermes reaps it. Live behavior is unverified.

The owner approved deployment after seeing the resumed chat reappear with a new time on refresh. `pnpm deploy:talk --apply` published `live-42e9f9bc55dfd0dd` (rollback snapshot `live-927d474fdcf806e2`, private backup `talk-release-backup-5Hp3nZ`) between calls and verified the owner gate, served bytes, live mode and Hermes presence. The restart also loaded the server change. No call was started and no `session.list` probe was run.

## Talk work notes release · 2026-12-20

The owner asked to deploy W1–W2 so they could review the UI. Typecheck, 135 Vitest tests, four deploy-script tests and the build passed on the exact tree; the 32 Chromium/Firefox scenarios had passed on the same W1–W2 code (WebKit cannot launch on this host). The journal showed the last call ended before the release. `pnpm deploy:talk --apply` published `live-927d474fdcf806e2` (rollback snapshot `live-966f6762995e73a0`, private backup `talk-release-backup-8FkADO`), restarted only Talk and verified the owner gate, served bytes, live mode and available Hermes presence. The server changed, so the restart also loaded the work-note events. The tree also contained another thread's unreleased edits: Talk closes its own finished chat on End (`session.close`) so the Conversations list shows it at once, and a small spacing change under the observed time. Their live behavior is unverified. No call was started. Real `tool.*`/`subagent.*` labels and timing, the `session.close` effect and the new list refresh remain unverified until the owner's call.

## Talk conversation continuity release · 2026-12-20

The owner approved deploying session 1 (C1–C3) after asking whether anything blocked it. Typecheck, 117 Vitest tests, four deploy-script tests, the build, 28 Chromium/Firefox scenarios, the doc check and `git diff --check` passed; WebKit cannot launch on this host. The journal showed the last call ended about 1h40m earlier. `pnpm deploy:talk --apply` published `live-966f6762995e73a0` (rollback snapshot `live-7a88d0d38cd065ba`, private backup `talk-release-backup-*`), restarted only Talk and verified the owner gate, served bytes, live mode and available Hermes presence. The restart also loaded the rebuilt server (list route, resume, lazy chat creation). A request without the owner identity to `/api/conversations` returned 403. No call was started and no Hermes list or resume was made, so real rows, a resumed turn, detach, the `kitbox-talk` label and approvals in Hermes Web remain unverified until the owner tries them. Hermes was not restarted or modified.

## Talk call text and presence parity release · 2026-12-19

The owner asked to deploy. Typecheck, 98 Vitest tests, the production build and all 20 Chromium/Firefox scenarios passed on the released tree; WebKit cannot launch on this host. The journal showed the last call ended more than an hour earlier. No server source had changed since the running process started, though the restart also loaded the rebuilt workspace server and shared outputs (the shared package adds the presence wording exports). `pnpm deploy:talk` dry run verified the current release, then `--apply` published `live-7a88d0d38cd065ba`, restarted only Talk and verified owner denial, served HTML/JS/CSS bytes, live mode and available Hermes presence without starting a call. Rollback snapshot: `live-0d3f407bf11e2634`, with a private configuration backup. Talk, the bridge and the Hermes gateway reported active. Raycast is unchanged until reloaded on the Mac. No real call, device or provider session was exercised; see the [owner checks](plans/2026-12-19-owner-checks.md).

## Transient completion cues · 2026-12-19

The owner approved the profile bridge release. `TMPDIR=/tmp make test` passed 53 Node cases plus all C and Python checks, and `make test-lab` passed. The private release includes the tested observer and rebuilt simulator bundle. Before restarting `kitbox-profile-device.service`, the sanitized feed reported zero observed activity, all expected observer publishers connected and USB already offline. Verified the private LAN /24 against Talk and the live interface. Saved the original unit, previous simulator bundle and reconstructed December 16 `ffed92b` source rollback in a private directory outside Git. The historical source bytes are from Git, not a readback of the old process memory.

The first restart lost the transient unit's injected environment and briefly served disabled presence. Recovered the profile configuration from the installed private observer environment, verified its key, socket and profile against the running Hermes gateway, and restored the existing serial configuration, TLS port and pairing registry. A private `EnvironmentFile` now supplies the verified settings to both candidate and rollback service overrides. Restarted only the bridge again. Verified its candidate entry point, both listener ports, served simulator hash and healthy sanitized profile feed. Five minutes of polling the bridge and owner-gated Talk presence route showed a connected, available feed with zero observed activity and Standing by throughout. No real turn transitions were observed during that interval. Talk and Hermes process IDs remained unchanged. USB remains offline. The private release directory contains verified candidate and rollback manifests and both proposed drop-ins. A separately approved rollback would select the saved rollback override, reload user systemd and restart only the bridge. The transient service override is runtime-scoped. No firmware flashing, audio capture or Hermes restart occurred. Live completion timing and native Raycast observations remain pending the owner-controlled text-turn checks on Mac.

## Talk cohesive status release · 2026-12-19

Published `live-0d3f407bf11e2634` with the owner's approval. Setup and call phases use the Ready headline style; Working retains the call phase beneath it. The setup rings rotate in opposite directions, Reply ready no longer needs dismissal, and call notices clear the button. Typecheck, 32 unit tests, four deploy-script tests, the build and nine Chromium fixture scenarios passed; Firefox and WebKit were not run for this candidate. The release script backed up the private preview environment, retained `live-ecb43ad9dc3a58f8` for rollback, and restarted only Talk. It verified the owner gate, served assets, live mode and available Hermes presence without starting a call. Owner review of the live UI remains open.

## Talk transition release · 2026-12-19

Published `live-ecb43ad9dc3a58f8` with the owner's approval. The client adds setup and status-text transitions and moves call status above the button. The release script backed up the private preview environment, retained `live-f19020d403547ca6` for rollback, and restarted only Talk. It verified the owner gate, served assets, live mode and available Hermes presence; no call was started. Typecheck, unit tests, build and nine Chromium fixture scenarios passed; Firefox and WebKit were not run for this candidate. The owner has not yet verified the animation on the live site.

## Talk readiness and wave colors release · 2026-12-19

Published and verified `live-f19020d403547ca6` with `pnpm deploy:talk --apply`. The client adds the **Hermes presence / Ready** heading, a cancellable setup animation, and gray idle, turquoise microphone, and reddish-orange reply waves. The script backed up the private preview environment, retained `live-5c8c7b55428ce198` for rollback, and restarted only Talk. The owner gate, served bundle, live mode and available Hermes presence passed verification. No call was started; owner review remains open.

## Talk UI refinement release · 2026-12-19

Follow-up: published `live-5c8c7b55428ce198`, which restores **Ready to talk** when idle without changing quiet listening. Typecheck, 32 unit tests, the build and 18 Chromium/Firefox scenarios passed. Backed up the private preview environment, retained `live-d29f8199cf6f862d` for rollback and restarted only Talk. The loopback check verified the headline in the served bundle, owner gating, live mode and available Hermes presence. No call was started.

Published private client snapshot `live-d29f8199cf6f862d` with the owner's approval. Backed up the private preview environment, changed only `KITBOX_WEB_ASSETS_DIR`, and restarted only Talk. The previous `live-34f77d45e77ca924` snapshot remains available; to roll back, select its `client` directory in the private preview environment and restart Talk.

The authorized loopback fixture verified the deployed HTML, JavaScript and CSS bytes and content types, missing-asset 404, live mode and available Hermes presence. A request without the owner identity returned 403. Talk and the Hermes gateway reported active. No call was started; owner review of actual playback, UI and hangup remains open.

## Talk call diagnostics release · 2026-12-18

Follow-up release the same day: the owner approved publishing automatic browser milestone reporting (`live-report`, logged as `client` events), a no-sound-after-response detector and a muted media-element hold for the remote stream. Typecheck, 32 Vitest tests, the build and 18 Chromium/Firefox scenarios passed. Published snapshot `live-34f77d45e77ca924`, retained `live-290092d462150fa3` for rollback, and restarted only Talk, which is active. The served bundle and rebuilt server contain the reporting code. No private env backup was made at the owner's direction. The owner then made two real calls and confirmed that voice was audible, fast and natural and that Hermes tools worked by conversation. The journal showed `audio_detected`, `request_sent` and `request_completed` with no failure.

The owner approved publishing the call-details diagnostics and sanitized voice lifecycle logging. Typecheck, 30 Vitest tests and the production build passed through pnpm 10.30.3. The Playwright suite passed 18 Chromium/Firefox scenarios; WebKit still lacks host libraries. The client was copied into a fresh private snapshot (`live-290092d462150fa3`) and `KITBOX_WEB_ASSETS_DIR` now points to it, with `live-eaa290bff14a95a4` retained for rollback. The owner declined the private environment backup for this release. Restarted only `kitbox-web-preview.service`; the unit is active and logged its live startup. A loopback request without the trusted identity returned 403 as expected, so served bytes, call details and any real call remain unverified until the owner tries them. Rollback: set `KITBOX_WEB_ASSETS_DIR` back to the previous snapshot and restart Talk.

## Talk GPT-Live pilot · 2026-12-18

The owner approved the Hermes gateway restart, activation of the live Talk candidate and removal of the Limited coverage label. The new gateway service drop-in references the owner-only deployment token file outside Git. The gateway restarted and the Hermes login page returned 200, unauthenticated voice status returned 401 and authorized status returned 200. The profile-scoped canonical socket and runtime profile check passed. Hermes reported GPT-Live available, subscription-only authentication, ChatGPT subscription source and model `gpt-live-1.1-codex`. This read-only proof made no provider session or chat.

Typecheck, 26 Vitest tests, production build and 18 Chromium/Firefox fixture scenarios passed. WebKit still requires compatible host libraries. An isolated built live candidate rejected missing identity, withheld simulation chat routes and sent live-mode and presence events. Backed up private preview config and retained the previous asset snapshot before installing the live-mode drop-in. Restarted Talk on its existing loopback port and Tailscale Service. The published HTML/JS/CSS matched the release snapshot (index fingerprint `eaa290bff14a95a4`). A Chromium fixture using the actual deployed backend and owner-proxy headers saw an enabled New conversation button, live GPT-Live disclosure, no Limited coverage text and zero unsolicited microphone requests. The owner can now try a real call. Audible voice, actual delegation, steering, interruption and playback teardown remain open until client verification.

## Talk blank-page recovery · 2026-12-18

The owner reported a blank page after the working-tree voice candidate was built. The running preview returned the new HTML but served that same HTML for the newly fingerprinted JavaScript and CSS because static routes had been registered at startup. Added the verified existing bridge's private /24 to the backed-up Talk environment and restarted the Talk preview. Authenticated loopback fixtures confirmed the root and both assets matched their build bytes with correct MIME types, and the presence feed was available.

Added a static-asset regression test, dynamic static routing, and a 404 for missing assets. Copied the tested client assets into a private release snapshot and configured the preview to serve it. Restarted only Talk. After a full subsequent workspace build, Chromium rendered the actual published heading and microphone control with zero uncaught page errors. Typecheck, 26 Vitest tests, production build and 18 Chromium/Firefox fixture scenarios passed. The installed voice mode is still the simulation; the live gateway credential activation and owner call are pending approval. Private config backups are outside Git.

## Talk local meter · 2026-12-18

With the owner’s approval, built the conversation ripple update, enabled local metering in the private preview environment and restarted the Talk user service. The installed service was active. Verified owner rejection for a missing identity, served assets, same-origin mic policy, meter capability and available presence via the loopback proxy fixture. Browser tests used synthetic audio. Remove `KITBOX_LOCAL_METER` and restart the preview to disable microphone access.

## Talk wave refinement · 2026-12-18

The owner authorized publishing the wave, local dismissal and idle label refinements. Rebuilt the web client and restarted only the Talk preview service. The unit was active. Verified the served HTML, JS and CSS against the tested build and checked the available presence feed using the local proxy fixture. Owner review of this animation on a physical client is pending.

## Talk real presence preview · 2026-12-18

The owner authorized the real presence release. Rebuilt the web workspace and added the verified bridge URL and owner identity to the existing private preview environment. Restarted only `kitbox-web-preview.service`. Local authenticated-proxy fixtures verified the actual bridge snapshot on HTTP and through the WebSocket, with state quiet, observer connection all, tracking limited and zero active observations. Missing/wrong identity and the tagged host's HTTPS request returned 403. Microphone and camera denial remained in effect. All three user services (Talk, Hermes and the bridge) reported active. Owner-originated HTTPS access and a real Working → Reply ready transition require client confirmation. Rollback is described in the [web README](../web/README.md).

## Talk web simulation · 2026-12-18

With the owner’s release approval, rebuilt the new-conversation simulation using `pnpm build` from `web/` and restarted only `kitbox-web-preview.service` with user systemd. The service was active. Talk briefly returned 502 during startup, then served the verified assets over HTTPS. Chromium confirmed HTTP 200, microphone and camera denial, and a simulated tap to start, Listening and tap to end. Physical client review is pending. No firmware or bridge changes.

## Wi-Fi portability · 2026-12-16 · paired, TLS connection observed

Pairing over USB completed with the owner typing the credentials. Observed: the
panel joined Wi-Fi (<panel-ip>) and holds an established TLS-PSK connection to
the bridge on 18406 while USB stays active. Two problems found and fixed:
opening the serial port can restart the panel and close the RAM-only pairing
window (`pair.mjs` now opens the port first and asks you to open the window
afterwards), and ufw blocked 18406 (added a rule limited to the panel address).
Still unverified: data path with the USB cable unplugged, wrong-password
recovery, router loss, cold power cycle in another room. The rule depends on
the panel's DHCP address; a router reservation is advised.

### Header update


Second write the same day, with the owner's approval, replaced the first Wi-Fi image
to fix the title: "Hermes connected" overlapped the version, so the header is
now "KIT" plus a status dot (mint healthy, amber limited, pink no Hermes, gray
offline). Two fresh offline builds matched (1,609,712 bytes, SHA-256
`f7ff2ab84739dbdc9b12606c42229f1580b88fc8471ad18c706b0f623752225d`); the
layout rehearsal matched the stock table. The chip, 16 MB flash and disabled
secure boot and encryption were re-confirmed; a fresh backup of [0, 0x290000)
matched the previous readback and the prior prefix. The app-only write at
0x100000 verified and the independent readback matched. The original bridge
command was restored and `/presence` reported USB linked. Private evidence:
`<private-backup-directory>/`. On-screen header not
yet confirmed by the owner. The first-flash record below is otherwise still accurate
(its hash is superseded).

The owner authorized package 6. With only the verified project bridge stopped, the
ESP32-S3, 16 MB flash and disabled secure boot and flash encryption were
confirmed. A fresh private backup of [0, 0x290000) matched the previous 0.5
post-write readback byte for byte over its length. Two offline builds matched
(1,609,664 bytes, SHA-256 `2326a08d4933289b5276721f2117f3c5a2bbf1f6988bdffe69606e0193b18408`);
the layout rehearsal matched the stock table. An app-only write at 0x100000
with esptool 5.7.0 verified, and an independent readback matched. The original
bridge command was restored and `/presence` reported USB linked. NVS at 0x9000
holds vendor data and is untouched until pairing. Private evidence:
`<private-backup-directory>/` (`before.bin` and the 0.5
rollback slot). Observed on hardware: boot and USB link only. Unverified: screen
layout, pairing, Wi-Fi join, TLS handshake, wrong-password recovery, power cycle
in another room. Rollback means rewriting the saved 0.5 slot, with approval.

## Profile observer 0.5 · 2026-12-16 · live panel confirmed

Before flashing, the owner confirmed real Working to Reply ready on the installed
0.3T firmware through the profile bridge. The board matched the recorded
ESP32-S3 revision, 16 MiB flash, and security settings. A fresh capture
through `0x1ec000` matched the verified 0.3T readback and stock bytes in
the additional affected sectors. The 0.3T rollback binary matched the
live app bytes. The saved OTA selection was erased as expected for factory
boot. Private capture and logs are in
`<private-backup-directory>/`.

Wrote only the 964,608-byte 0.5 app at `0x100000`, SHA-256
`1443281fe36430223d4e169a158e41c206eee8428f3fbb6b30a0090985eec879`.
An independent readback matched every app byte and confirmed the pre-app
region was unchanged. After reset the panel announced KB1, KB3 and KB4 READY.
`kitbox-profile-device.service` now owns USB and serves the same LAN URL.
The owner confirmed 0.5 on screen, Working to Reply ready, and Settings/Back.
Cold power cycling, USB unplug/reconnect, restart during a live turn,
speaker/mute, and physical microphone shutdown were not requalified.

## Speaker fix 0.3T · 2026-12-14 · physical sound confirmed

The corrected candidate was independently built twice: 790336 bytes, SHA-256 `3f37d97055144d8c500abda856f11d9b902b1a54c20eb03f40f6732a4576641a`. Host tests, native LVGL touch tests and offline app-only layout rehearsal passed. After separate approval, reconnected-device identification and security matched; a fresh backup through 0x1c1000 matched the complete 0.3S post-write readback. The previously working 0.3 rollback bytes also matched their independent readback. Private evidence is in `<private-backup-directory>/`.

Only the app at 0x100000 was written, retaining flash settings. Independent readback matched all app bytes and unchanged pre-app flash. The original paired LAN bridge was restored; repeated USB-linked checks confirm heartbeat. The owner heard the demo cue after opening Panel check and tapping Back and confirmed the SOUND ON/OFF toggle works. The physical version label remains unconfirmed; microphone shutdown was not tested. No microphone recording or physical rollback was attempted.

## Speaker test 0.3S · 2026-12-14 · superseded after fault

Two matching offline builds produced a 790272-byte app with SHA-256 `47078de6c17ae13b1b0efa59923ccdac2c91f4fe4b47724248def664952272c5`. After authorization, the live chip and security checks matched the board; a fresh sector-aligned backup through 0x1c1000 matched the original pre-app data, the previously verified 0.3 app, erased padding and the original newly affected sectors. Private evidence is in `<private-backup-directory>/`. The prior 0.3 app is available for a separately approved rollback; no physical restore was attempted.

Wrote only the app at 0x100000, retaining flash settings. An independent readback matched all 790272 app bytes and confirmed the pre-app region remained unchanged. The original paired LAN bridge was restored; repeated USB-linked checks confirm heartbeat. The owner saw 0.3S and, after touching controls, AUDIO FAULT; no sound was heard. Toggle behavior and microphone shutdown remain unverified. No microphone recording was made.

Offline investigation found that 0.3S sets the amplifier pin level before setting its direction. The TCA9554 expander driver rejects setting an input pin's level; its default is input. This is a credible speaker fault cause, though the exact on-device fault path was not captured. The installed 0.3T fix preloads the output latch low before enabling output, preserving the other pins; a more realistic fake reproduces the old failure. The speaker and sound toggle were subsequently confirmed on 0.3T.

## Spectrum 0.3 · 2026-12-14 · installed, physical microphone response confirmed

Two offline jobs `panel-nkhcp9ho` and `panel-5c88gycn` matched manifests, dependencies, loader, OTA initializer, table and app. Rehearsal matched stock geometry. Checked chip, 16 MiB, encryption and secure boot separately. Private directory `<private-backup-directory>/`: `before.bin` covers [0,0x1b8000), not full flash. Entire pre-app region matched stock; previous 0.2 app matched archived readback, old padding erased and additional sectors matched stock. For future updates size the prefix to include both releases rounded up to sectors. Rollback app remains `<private-backup-directory>/kitbox_panel.bin` (0.2). No restore attempted.

App-only write at 0x100000, final erased sector ends 0x1b7fff. Independent readback of 751056 bytes matched SHA-256 `9141cdde750687929c77862c0a9218887f3b6e11e54cb3014e24124489876f51`. First boot capture did not show READY; subsequent 115200 probe did. Reattached USB bridge, verified linked repeatedly. Never infer physical mic function from the heartbeat. The owner confirmed live microphone response and liked the visualization. Still check hum vs hiss, MIC OFF and a stationary block count for 10 seconds in version diagnostics. This is not a measured DMA shutdown test. If MIC FAULT or stuck stopping, disconnect power; no automatic restart.

**First physical release: 0.2, 2026-12-14.** the owner confirmed the display matched the web preview, the wave animated, the version was visible and Seen changed to Tapped. That proves local touch; it is not by itself a browser receipt. Still check Panel check → Back, LAN receipt, cold boot, unplug and real turn transitions separately. No microphone initialized by this release.

## What actually worked

- Waveshare ESP32-S3-Touch-LCD-4B, ESP32-S3 silicon v0.2, 16 MiB flash, 8 MB PSRAM; PCB revision not read. Existing WCH USB adapter, owner-approved serial access and application replacement. [Original recovery review](RECOVERY-REVIEW.md) describes the pre-install state, not today's contents. The owner accepted verified private local backups for this demo. Three matching full reads and a separate original factory partition; no physical restore trial.
- Rootless offline build per [build guide](BUILD.md). Two matching 0.2 images. SHA-256 `fd4df5b879a4799028ba201cfeccc88817abddefdc6b6c6377152fe9fc8b5090`. Private archive `<private-backup-directory>/` contains `kitbox_panel.bin`, `readback.bin`, `before.bin` (prefix only) and `write.log`. Keep outside Git, HTTP, AgentVault and builds.
- Before write, read first 0x101000 bytes at 921600 and compare with original including loader, table, OTA state and factory header. Original boot log did not name the active slot. Wrote only the application at 0x100000 at 460800 using esptool 5.7.0 with original flash mode/size/frequency retained. Erased sectors 0x100000–0x1b0fff only. esptool verified the hash. Five `KB1 READY` messages after reset. Separate 921600 readback of all 723472 app bytes matched `cmp` and SHA-256. No full erase, loader, partition, OTA, Xiaozhi or eFuse operation. No claim of full post-install flash comparison.

## Observer device preflight

The LAN preview and physical panel have shown
real turn activity from the profile observer. The current live pilot
observes turns only; tools and prompts are off.
The [current handoff](plans/handoffs/CURRENT.md) records the verified offline
firmware candidate and the limits of the live evidence.

1. With approval for serial access, confirm which process will own the port.
   Keep one profile bridge on the observer socket; do not start a competing
   bridge against the same socket. On the installed firmware, verify coarse
   Working and Reply ready for a real turn, then confirm stale status clears
   on link loss. Opening the port can reset the board.
2. Before requesting separate app-write approval, check the candidate hash,
   board and slot, take a fresh private capture covering every affected
   sector, and verify the previous app and rollback bytes. Follow the
   app-only checklist below; a passed RAM rehearsal does not verify live
   flash or establish the current boot slot.
3. If approved and flashed, independently read back the app and confirm
   cold boot, USB reconnect, KB4 negotiation, touch, Limited status and
   live Working to Reply ready. Check recovery after a bridge restart
   while a turn is running, without a duplicate cue. Check speaker/mute
   and confirm the mic starts off. A heartbeat or stopped display counter
   does not verify microphone DMA shutdown.

## Repeat on this board only

1. Get release-specific authorization. Test the [shared UI](PANEL-LAB-0.2.md) and `make test`, review diffs, build from clean staged sources twice, compare images, locks and manifest. Verify version on screen matches release. Check the new artifact with `scripts/layout.py` against the original captures as an **offline** layout rehearsal. It does not validate the live running version or grant permission. Keep the original stock geometry. Never run a full generated flash command.
2. Record the active paired session privately; stop only the verified project LAN bridge, verify `fuser` reports the adapter free. Confirm serial by-id and physical USB path, permissions, chip, flash size, security, stable power and expected active slot. Opening the port may reset the panel. Secure a fresh private backup of the installed working version and any changed data before each update; compare to the **previous working release**, not to the stock demo header. Check stock loader/table/selection independently; stop for unknown changes. Never overwrite old backups. Verify rollback bytes, not just the source tree.
3. Only with these gates satisfied, reproduce the following **recorded shape**, not a blind script. Supply the verified by-id `PORT`, absolute reviewed `APP`, independent `EXPECTED_SHA` and unused private `RUN` directory. Never substitute a merged image. Verify partition bounds, ESP32-S3 app descriptor, factory offset, original table and sector rounding separately. No `--force` or `--erase-all`.

```bash
set -euo pipefail
umask 077
: "${PORT:?}" "${APP:?}" "${RUN:?}" "${EXPECTED_SHA:?}"
bytes=$(stat -c %s "$APP")
(( bytes > 0 && bytes <= 0x500000 ))
test ! -e "$RUN/readback.bin"
printf '%s  %s\n' "$EXPECTED_SHA" "$APP" | sha256sum -c -
tool=(uvx --offline --from esptool==5.7.0 esptool --chip esp32s3 --port "$PORT")
"${tool[@]}" --baud 460800 --after hard-reset write-flash --no-progress --flash-mode keep --flash-size keep --flash-freq keep 0x100000 "$APP"
"${tool[@]}" --baud 921600 --after hard-reset read-flash --no-progress 0x100000 "$bytes" "$RUN/readback.bin"
cmp "$APP" "$RUN/readback.bin"
sha256sum "$RUN/readback.bin"
```

4. Confirm normal boot via repeated `KB1 READY` at 115200 8N1. No concurrent readers. From the repo root, use the profile bridge environment described in the [Hermes setup guide](../integrations/hermes/README.md#enable-live-presence-on-another-hermes-agent), configure `KITBOX_HOST_IP` and `KITBOX_LAN_SUBNET` privately, then start only one LAN server with the approved device path, e.g. `KITBOX_SERIAL="${PORT:?}" node server.mjs "$KITBOX_HOST_IP"`. Verify `stty -F "$PORT" speed` reports 115200. Repeated presence checks should show USB linked. Re-identify the adapter and ACL after unplugging.
5. Verify LCD orientation, version, animation, diagnostics/Back, Working → Reply, Seen → Tapped and dashboard USB receipt in the same state, plus expiry after stopping just the bridge. Record hardware vs simulated results separately. Update [checklist](TASKS.md) and [handoff](plans/handoffs/CURRENT.md). No automatic rollback from factory. On mismatch or boot failure, retain evidence, stop the bridge and review the previous app and current data for compatibility. Only restore after explicit approval; prefer the previous validated app at its verified offset over full flash restoration, which overwrites settings. Never erase or alter security settings to troubleshoot.

References: [Waveshare](https://www.waveshare.com/wiki/ESP32-S3-Touch-LCD-4B) · [esptool](https://docs.espressif.com/projects/esptool/en/latest/esp32s3/esptool/basic-commands.html) · [USB protocol](PANEL.md).
