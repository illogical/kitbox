# KitBox Panel Lab 0.2 · 2026-12-14

The same KitBox panel is available at `/` and `/panel`. On the current LAN preview, **Live** shows coarse profile-wide Hermes activity and **Details** shows bridge, observer and tracking state. **Replay** is synthetic and does not send anything to Hermes. See the [current handoff](plans/handoffs/CURRENT.md) for what has been verified; the paired walkthrough below is historical.

The mic starts at **MIC OFF**. Tap it to switch the spectrum to generated samples, or press M with the panel focused. Select **Enable browser sound** to hear the click, attention, reply and failure cues. Tap the version or press I with the panel focused to open Settings and mute them. Enter activates Dismiss or Back when available.

Open the configured LAN panel · [USB design](PANEL.md) · [Recovery review](RECOVERY-REVIEW.md)

## Historical 0.2 walkthrough

1. The prepared **Brief** is a deliberately written two-line handoff. Tap **Seen** inside the display. LVGL receives press and release coordinates. A matching one-time receipt appears outside the panel. Nothing is approved, sent to an agent or written to a device.
2. Tap the wave or version label for Panel check; Back restores the last face. Keyboard: focus the glass and press I for diagnostics, Enter for Seen/Back. External controls also work without a mouse.
3. **Replay** is synthetic: six seconds of work, then a short result. **Unplug** simulates a lost heartbeat. Wait four seconds; the old action disappears. Brief reconnects.
4. **Try your own two-line brief** tests the exact 18px Montserrat glyph widths. Up to 36 printable ASCII characters per line; no vertical bars, maximum 420 pixels per line. Wide strings can be rejected before 36 characters. The simulator does not save or transmit drafts. Avoid secrets on a shared machine or plain HTTP LAN. Brief resets the displayed card.
5. **Live** reads only the existing paired chat's presence endpoint. The WASM input receives only working, reply or unknown and elapsed time, not the activity log. A quiet morning may show unknown because the last reply ages out after 15 minutes. Send a new message in the same paired session to test. No automated summarizer or second agent was enabled.

The matched web server process is intended to stay up through the morning, not start at boot. Re-pair from the intended Hermes turn per [README](../README.md) after restart. A separate, self-contained file `build/kitbox-panel.html` works offline except for Live; it includes the binary and notices. No WAN hosting, auth changes or extra firewall rule.

## Simulator source and build

The simulator is part of the KitBox repository. The [HTML template](../firmware/host/panel.template.html) contains the browser UI, replay and rendering code. The [web adapter](../firmware/host/web.c) connects it to the same [LVGL panel](../firmware/main/panel.c) used on the physical KitBox.

`make panel-lab` runs the [WebAssembly build](../firmware/host/webbuild.py) and [packager](../firmware/host/package.py) to generate `build/kitbox-panel.html`. Git tracks the source and build scripts. The generated HTML embeds the WebAssembly, JavaScript fallback and license notices, and is ignored with the rest of `build/`. The [KitBox server](../server.mjs) loads that bundle at startup and serves it at both `/` and `/panel`. Open the generated HTML directly for standalone Replay.

KB2 reply-only frames extend KB1: `KB2 <8 lowercase hex> R <0–99999> <line1>|<line2>` followed by LF. Nonzero token, no control bytes. Invalid frames do not refresh freshness. Host-side explicit producer must supply a short-lived deadline (up to five minutes); never infer a brief from transcript or `summary` properties. Caller must bind any future production producer to the correct paired turn. Current serial path has no real brief producer; the fixture is opt-in on a pseudo-terminal. No arbitrary web POST. Tap is a local receipt, not a permission or acknowledgment of delivery to Hermes. Trust only a paired local cable in a future hardware test.

## Rebuild and test

Use the scratch `OUT` and `LVGL_DIR` from [Panel](PANEL.md), plus the LVGL font notices and a private Zig compiler. The following setup requires downloads on a new machine. No global package install. Toolchain here: Linux x86_64, clang, llvm-ar, Zig 0.14.1 via the ziglang wheel, Node 26, Python 3, socat. Build checks LVGL commit `85aa60d18b3d5e5588d7b247abf90198f07c8a63`. Only use trusted source and a clean scratch directory.

```sh
git -C "$LVGL_DIR" sparse-checkout add scripts/built_in_font/font_license
uv pip install --no-deps --only-binary=:all: --target "$OUT/wasm-tool" ziglang==0.14.1 --index-url https://pypi.org/simple
export ZIG="$OUT/wasm-tool/ziglang/zig"
npm install --prefix "$OUT/compat" --ignore-scripts --no-audit --no-fund binaryen@123.0.0
make test-lab
make test
# Run with the LAN preview up as needed, and keep loopback 18405 free for the fixture:
KITBOX_PRESENCE_BRIDGE_URL="http://$KITBOX_HOST_IP:18404/presence" node firmware/host/verify.mjs
python3 -B firmware/host/observer_test.py
```

`make panel-lab` builds, tests and embeds the WASM. `make test-lab` also builds the Linux renderer and tests KB2 over a private pseudo-terminal. Restart the intended preview after packaging; HTML is loaded on startup. Do not set KITBOX_SERIAL for the browser lab. The network listener is still unauthenticated and restricted to the configured LAN subnet; use only on a trusted LAN.

## Verified results

- WebAssembly: input rejection, pointer bounds, real LVGL event handling, duplicate suppression, animation, diagnostics and stale-state handling. WASM SHA-256 `18f82072e31966d6c4a9c00c6e143283f87afe64a28f87c36ac1628b1b0b39d8`.
- Real paired status through a private Node instance and PTY, simulated LVGL touch, receipt back to `/presence`, then heartbeat expiry. Separate KB2 fixture went over a PTY and two taps produced one matching receipt.
- Chromium on the LAN URL: Brief, Seen, Panel check, Back, intentional overflow rejection, valid local draft with zero network requests, Replay working → result, Unplug → offline and Live → working. Local and served HTML SHA-256 `ee6ef223387ba824c6f5a198d3eace3fe10521ebf2463074523651a34feb51c6`.
- User-facing acceptance on the owner's other PC and actual device remain separate. See [build and layout evidence](RECOVERY-REVIEW.md).
