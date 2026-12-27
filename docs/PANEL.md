# KitBox 0.2 — physical display bring-up

[Panel Lab and KB2](PANEL-LAB-0.2.md) · **[ESP32-S3 build verified](RECOVERY-REVIEW.md); [installed and touch-tested](DEPLOYMENT.md). No automatic flash target.** [Checklist](TASKS.md) · [Recovery and SDK boundaries](BUILD.md). Goal: live state via USB, one Seen tap returned to the browser. No microphone, audio capture, Wi-Fi, agent permissions or conversation text. The animated dots are synthetic. Kit is the only identity in the first panel build.

## What runs where

- [panel.c](../firmware/main/panel.c) is the shared LVGL 9.5 UI. [main.c](../firmware/main/main.c) is the deployed ESP-IDF entry point for the Waveshare 4B. Uses the [2.0.0 BSP](https://components.espressif.com/components/waveshare/esp32_s3_touch_lcd_4b/versions/2.0.0/readme) display, touch, and LVGL lock. It assumes UART0 console at 115200 8N1 via the WCH adapter. Verify on target; a serial open may reset the board. No board serial access until separately authorized.
- [display.c](../firmware/host/display.c) supplies a host RGB565 framebuffer and simulated pointer in place of the BSP. Test-only commands tap, frame and timeout never reach the hardware parser.
- [Link](../firmware/host/link.mjs) and [serial](../firmware/host/serial.mjs) run beside the Node preview, off by default. KITBOX_SERIAL is only for a separately approved board already running Kit firmware, or a test PTY. No web route enables it. No writes until a READY line. Never aim this at factory firmware. A test receiver is labeled TEST PANEL, not USB PANEL.

## Reproduce on the host (no SDK or board)

Use an empty private build directory for each LVGL revision or flags change. Requires gcc, Python, Git, Node 26, socat, the paired LAN preview and an active or recently finished Hermes turn. The clone downloads LVGL source into scratch, not system packages. The optional virtual test binds only loopback port 18405 for the duration; the ordinary LAN server is separate.

```bash
umask 077
export OUT=$(mktemp -d "${TMPDIR:?}/kit-native.XXXXXXXX")
export LVGL_DIR="$OUT/lvgl"
git clone --filter=blob:none --depth=1 --branch v9.5.0 --sparse https://github.com/lvgl/lvgl.git "$LVGL_DIR"
git -C "$LVGL_DIR" sparse-checkout set src include
bash firmware/host/build.sh
KITBOX_PRESENCE_BRIDGE_URL="http://$KITBOX_HOST_IP:18404/presence" node firmware/host/verify.mjs
python3 -B firmware/host/observer_test.py
make test
```

The verifier reads the LAN status, checks separate animation frames and one LVGL pointer receipt, rejects malformed input and tests loss of link. It saves four frames as `$OUT/frames.rgb565`. The observer fixture uses an isolated loopback bridge, synthetic Hermes hooks, a private pseudoterminal and the host LVGL executable. Neither verifies UART wiring, panel power, actual touch or board memory use.

## Wire format

ASCII lines terminated by LF. Panel announces `KB1 READY` each second. Bridge replies every 750 ms with `KB1 <8 lowercase hex> <W|R|U> <seconds>` for working, reply ready or unknown; seconds 0–99999. Panel sends `KB1 SEEN <token>` on tap. The display says Tapped locally, not delivered. The token correlates state, is not authentication, and must never authorize actions. Both ends expire after 4 seconds without their respective heartbeat. Transport is for a trusted direct cable, not LAN routing.

**Planned KB5 step tail** (not implemented): a display-only line the bridge sends after KB4 once the panel announces `KB5 READY`. It carries shortened step labels and the chat title for the panel only, never `/presence`. Format, limits and precedence are in the [step tail plan](plans/2026-12-22-panel-step-tail.md#wire-format-kb5-display-only-negotiated).

## Next gate

`make stage-panel` copies eight ESP-IDF inputs. Use the verified [offline compile recipe](RECOVERY-REVIEW.md). Review the component lock, UART assumptions, BSP defaults, generated maps, flash size, free PSRAM and boot paths. **The current table matches stock but the factory app would be replaced. The 0.1 single-app layout is obsolete.** Do not use generated flash commands. Use the [deployment checklist](DEPLOYMENT.md) for future releases; the owner accepted verified local backups. On-device acceptance: wait for the owner, show real working/ready states, tap Seen, verify browser receipt, remove link and verify offline. No microphone test in this milestone.
