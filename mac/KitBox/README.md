# KitBox Mac · synthetic M1 target

**Paused · 2026-12-21, owner decision.** Voice on the Mac goes through Talk for now; see the [Raycast conversations plan](../../docs/plans/2026-12-21-raycast-conversations.md). This target is kept as it is and may be revisited.

This initial Swift/AppKit executable owns a resizable WKWebView and persistent menu bar item. It runs an embedded synthetic page and a fake asynchronous call owner. It does **not** connect to Talk, play audio or capture a microphone. All WebKit media permission requests are denied. No dependency downloads are needed.

Build a local ad-hoc signed app with `./mac/KitBox/build-app.sh`, then open `/tmp/kitbox-mac/KitBox.app`. Build artifacts stay outside Git. This signature is for local testing; upgrade identity, distribution signing and microphone entitlements remain open. No login item is installed. Quit through the menu bar; remove that app directory to uninstall.

Run coordinator tests from the repository root:

```sh
CLANG_MODULE_CACHE_PATH=/tmp/kitbox-clang-cache SWIFTPM_MODULECACHE_OVERRIDE=/tmp/kitbox-swift-cache swift test --disable-sandbox --package-path mac/KitBox --scratch-path /tmp/kitbox-swift-build --cache-path /tmp/kitbox-spm-cache
```

Start fixture enters Connecting, then Active after a synthetic 350 ms permission delay. End invalidates the generation synchronously. Late acknowledgments cannot revive an ended generation. Missing setup expires after five seconds. The menu bar always says Mic off because the fake owner never captures anything. Window close, minimization, app deactivation, sleep and user-session resignation end the fixture. Background operation is deliberately unqualified.

The menu offers an opt-in Control Option K global shortcut, registered with Carbon without broad input monitoring. Registration failure shows an alert. Key release clears the held-key guard. The Shortcut key menu chooses Control Option K or Control Option J; selecting a chord disables the prior binding. Arbitrary chords and persistence remain open. It is disabled on each launch. Avoid assigning the same chord to Raycast.

## Mac qualification record · 2026-12-19

Environment: macOS 27.3 (26C62), arm64, Raycast 2.18.1.0, Swift 6.4.4, Command Line Tools selected, system Node 24.12.0. Approved temporary Node 26.13.1 and pnpm 10.30.3 were installed for workspace checks. Raycast UI automation timed out before returning app state. No Free account status, local loading, widget layout, live origin, global shortcut or browser launch behavior has been observed.

M1 is partial. Pending: native UI observation, synthetic duplex playback/interruption, configurable shortcut, lifecycle matrix and OS release evidence. M2/M3 require the versioned origin-bound Talk adapter and capture supervision before enabling live media. Ordinary Talk is unchanged and retains end-on-hide. Never treat this fixture as a background voice implementation. Obtain separate authorization for real microphone capture, dependency installations and host deployment.

Validation: four Swift coordinator tests passed; the release app compiled and ad-hoc signature verification passed. Initial Swift cache access and release dsymutil failed within the sandbox; temporary cache paths and an authorized release build resolved those failures. Native app access then timed out, so no window, keyboard or media behavior is claimed. Web typecheck, 73 unit tests, four deploy-script tests, production build and Raycast lint/SDK build passed. Raycast development compilation succeeded, but local rendering and settings remain unverified.

Browser qualification: all nine Chromium and all nine WebKit synthetic scenarios passed. Firefox failed before tests could run (profile-folder launch error); retrying with `/tmp` profiles did not resolve it. One read-only live presence request returned HTTP 200 and validated against the shared schema. This proves endpoint reachability only, not Raycast preference setup or live state transitions.

Native access retest: after the owner expanded Computer Use availability, the fixture window and embedded page were observed. Start fixture transitioned to Active; End returned both native and embedded state to Ready. Mic off remained explicit throughout. Raycast local command installation, fixture status and live status were observed; the private origin was saved only in Raycast preferences, demo was disabled afterward, and Kit Presence was added through Manage Widgets. Shortcut, media and background qualification remain open.
