# KitBox · Wi-Fi onboarding and portable bridge implementation plan

**Priority:** after [microphone shutdown](2026-12-15-microphone-shutdown.md)
has been verified or its remaining risk explicitly accepted.  
**Status:** offline work (packages 1–5) is implemented and compile-verified; see
[Implementation status](#implementation-status). Matt approved all offline code,
tests, docs and compile-only builds on 2026-12-16 without further prompts. Still
needing explicit approval: any flash or serial access to the board, real Wi-Fi
credentials, eFuse changes, dependency downloads and a real LAN listener.

## Goal

Carry the panel to another room, plug it into any USB power source, and have it
rejoin home Wi-Fi and show Hermes status and Seen with no UART data cable and
no re-visit to the Hermes PC. USB power remains necessary unless a power bank is
tested separately.

Out of scope: automatic provisioning AP, public HTTP control, transcripts,
remote mic activation, audio streaming, Bluetooth audio, permission/approval
actions, and any change to the direct USB path, spectrum, speaker or
microphone-off behavior.

## Decisions (Matt, 2026-12-16)

| Topic | Decision | Why |
|---|---|---|
| First onboarding | **USB pairing from the host.** A one-time host command sends Wi-Fi name and password, the host certificate pin and a device credential over the already trusted cable. No on-screen keyboard. | No typing on a 480×480 screen, no phone app, no new dependency. |
| Later onboarding | **Tabled:** SoftAP or other onboarding to join additional networks. Revisit after the first portable milestone. | Needs a phone client or captive page. |
| Storage | **Durable, unencrypted, KitBox-owned NVS entries.** RAM-only is only an optional labeled connectivity test, never the design: unplugging cuts power, so RAM-only forces a return to the Hermes PC for every move. | Matt accepts that a flash dump could reveal the password because the device stays in his home. |
| Encrypted storage / eFuses | **Deferred.** Revisit only if the device leaves the house. Any fuse needs separate explicit approval. | Irreversible; flash encryption also breaks plaintext readback and restore. |
| Transport | **TLS 1.2 with a per-device pre-shared key (TLS-PSK)** over a plain socket, using ESP-IDF `esp-tls` (mbedTLS) and Node's built-in `node:tls`, carrying the existing `KB` lines. No WebSocket component and no new packages. | Refines the earlier "certificates on both sides": the PSK gives the same mutual authentication and per-device revocation with no certificates, no clock and no openssl. |
| Credentials in source | **Never.** See [Secret handling](#secret-handling). | |

Compensating controls for stored credentials: a separate IoT or guest SSID,
client isolation, a firewall rule limiting the panel to the bridge address and
port, a per-device or MAC-bound PSK if the router supports it, and rotating the
password if the device is lost.

## Glossary

- **eFuse:** one-time programmable bit on the chip; burned bits never reset.
- **NVS:** the key-value flash partition at 0x9000 (0x6000 bytes).
- **SoftAP:** the device creating its own temporary Wi-Fi network for setup.
- **TLS-PSK:** both ends prove they hold the same random 256-bit key (plus a
  16-hex identity naming the device), so neither needs a certificate or a clock.
  The host keeps one key per paired device and can revoke any of them.

## Research and constraints

- The [Waveshare board](https://github.com/waveshareteam/ESP32-S3-Touch-LCD-4B)
  has 2.4 GHz Wi-Fi and BLE. BLE provisioning is distinct from Bluetooth
  speaker/headset audio.
- **Verified in the pinned ESP-IDF 5.5.5 image:** `wifi_provisioning/src/manager.c`
  calls `esp_wifi_set_storage(WIFI_STORAGE_FLASH)` and writes station config before
  connection success. Do not use the stock provisioning manager. Its debug logger
  can reveal an SSID and partly masked password.
- **Verified:** `ESP_PHY_CALIBRATION_AND_DATA_STORAGE` and `ESP_WIFI_NVS_ENABLED`
  both default to **y**. Starting Wi-Fi therefore writes radio calibration and Wi-Fi
  data to NVS even if the code selects RAM storage. Until package 5 is approved,
  set both to `n` in [sdkconfig.defaults](../../firmware/sdkconfig.defaults) and
  verify no NVS write. The firmware currently never calls `nvs_flash_init`.
- In package 5 the Wi-Fi driver stays on RAM storage and KitBox code alone decides
  what is persisted, in its own namespace.
- Existing NVS may hold vendor data. Secure boot and flash encryption are
  disabled. Never erase NVS, reformat on error, modify partitions or change
  eFuses as a shortcut. Fail visibly on NVS errors.
- The [wire format](../PANEL.md) is a trusted UART protocol: `KB1`–`KB4` ASCII
  lines, heartbeat about 750 ms, 4 s expiry, `KB1 SEEN`. The 8-hex token is
  correlation, **not authentication**. `server.mjs` serves an unauthenticated,
  LAN-restricted dashboard; never reuse it as a device-control endpoint.
- `link.mjs` already produces the frames and `main.c` already feeds lines to
  `panel_input()`. Reuse them: the firmware gets a transport-neutral line source
  (UART or TLS) and the host emits the same lines. Authentication comes from the
  TLS channel.
- Clocks: do not rely on SNTP. TLS-PSK needs no clock. Only forward-secret suites
  are allowed (`ECDHE-PSK-AES128-CBC-SHA256`, which the panel's mbedTLS supports,
  and `DHE-PSK-AES128-GCM-SHA256`); plain PSK suites are refused. Never fall back
  to plaintext.
- Budget: the current app is 964,608 bytes in a 5 MB slot. Measure the added flash,
  heap and PSRAM for Wi-Fi plus mbedTLS before any hardware test.
- Wi-Fi power save can delay frames against the 750 ms heartbeat and 4 s expiry;
  measure and choose the mode explicitly.

## Secret handling

One rule set for every package:

- Credentials come only from a hidden prompt or a local read at pairing time
  (for example NetworkManager). Never from chat, argv, environment files in the
  repo, shell history, source, fixtures, build inputs, logs, screenshots or
  recordings. Tests use synthetic values clearly marked fake.
- Never print an SSID or password in firmware logs or UI errors; use coded labels.
- Mask any entry, bound lengths, clear application-owned buffers. Do not claim
  library-owned buffers are erased without evidence.
- Private pairing material and NVS backups stay outside Git, build contexts and
  HTTP. A guard test scans tracked files and fixtures for credential-shaped values.

## Implementation status

| Package | State |
|---|---|
| 1 Plan revision | Done. |
| 2 State machine | Done: `wifi_sm.h` with C tests; PHY and Wi-Fi NVS options disabled in `sdkconfig.defaults`. |
| 3 Guard and USB pairing | Done: `scripts/test_secrets.py`, `pairing.mjs`, `pair.mjs` (private registry, hidden prompt, PTY tests), `wifi_pair.h` (UART-only, 120 s window). |
| 4 TLS-PSK bridge | Done on the host (`tls_bridge.mjs`, opt-in `KITBOX_TLS_PORT`, tests). Firmware client in `wifi_esp.c`, `kb_link.h` one-active-transport rule in `main.c`. |
| 5 Durable storage | Implemented in `wifi_esp.c`: own `kitbox` NVS namespace, CRC-checked single blob, never erases NVS. `wifi_esp_forget()` exists but has **no UI gesture yet**. |
| 6 Hardware acceptance | In progress. Image (1,609,712 bytes, SHA-256 `f7ff2ab8…225d`) flashed app-only and readback-verified; pairing and Wi-Fi tests pending with Matt. |
| 7 Record results | Done for offline work. |

Compile check: two offline builds gave identical bytes, 1,609,664 bytes (SHA-256
`2326a08d…8408`; the header-fix rebuild is 1,609,712 bytes, `f7ff2ab8…225d`), up from 964,608 and well inside the 5 MB slot; no warnings in
KitBox sources. **Not hardware-tested.** Known unverified points: the panel's
mbedTLS handshake against the Node server (`ECDHE-PSK-AES128-CBC-SHA256`), and a
wrong password may surface as a 4-way handshake timeout, which the firmware treats
as a bad password and stops retrying until re-paired. Settings gets a
"Wi-Fi: <status>" button that opens the pairing window; the layout has not been
checked on the screen.

## Work packages

### 1 · Plan revision (this document)
Update [TASKS](../TASKS.md) and the [handoff](handoffs/CURRENT.md). Docs only.

### 2 · Offline Wi-Fi state machine
1. Read the [handoff](handoffs/CURRENT.md), [spec](../SPECIFICATION.md),
   [deployment](../DEPLOYMENT.md), `main.c`, `panel.c`, `mic_esp.c`, `scripts/sdk.py`
   and tests. Check `git status -sb`; preserve existing work. Run
   `TMPDIR=/tmp make test`. Touch no live network, USB device or bridge.
2. Event-driven state machine with fake IDF calls, tests first: disabled, awaiting
   pairing, connecting, IP acquired, retry, disconnected, error. Radio is off at
   boot unless credentials exist and the behavior is enabled. Never claim connected
   before IP acquisition. Cover duplicate or out-of-order events, wrong password, AP
   loss, DHCP loss, backoff caps, cancellation and reconnect.
3. Keep LVGL and audio nonblocking; pass bounded, sanitized state to the UI. Show
   **Wi-Fi connected** separately from **Kit linked**. Preserve boot, touch, USB
   KB1–KB4, mic and sound gating.
4. Disable the PHY and Wi-Fi NVS options; update CMake and the staging allowlist;
   compile twice from isolated inputs, compare artifacts, rehearse the stock layout.
   Never run generated flash commands. Stop for review.

### 3 · Credential guard and USB pairing
1. Add the repo guard (gitignore for private material, tracked-file scan test).
2. Host pairing command: hidden prompt, then a bounded versioned frame over the
   cable; the panel holds it in RAM for a labeled connectivity test. Tests on a
   private PTY. The command is a separate tool, never an HTTP route.
3. Generate the host certificate or key and device credential locally; store them
   privately outside the repository; document rotation and revocation.

### 4 · Authenticated mTLS bridge
1. Transport-neutral line source in firmware; `esp-tls` client with pinned host
   certificate and client credential. Host: separate opt-in `node:tls` listener on
   the trusted LAN address, authenticating the client before reading frames. Do not
   expand `/presence` or give the panel Hermes credentials.
2. Exactly one active transport with a defined safe handover. Never merge USB and
   network streams, let stale packets refresh the other, or start capture on
   reconnect.
3. Bounded versioned messages: fresh snapshot on connect, sequence and expiry,
   one-time Seen receipt. Reject malformed, oversized, replayed and stale frames;
   resync on gaps; cap queues and backoff; clear stale UI on disconnect.
4. For [profile activity](2026-12-15-hermes-profile-observer.md) the panel is only a
   consumer. Losing Wi-Fi must not reset bridge or plugin tracking. Refresh on
   reconnect without replaying sounds. Distinguish panel Offline, a reachable bridge
   waiting for Hermes, and Limited tracking. Dismiss stays local.
5. Loopback tests: right and wrong hostname, untrusted or expired certificate,
   missing, wrong or revoked client credential, duplicate, stale, fragmented and
   interrupted frames, slow consumer, host restart, transport handover. Failure is
   visible and never downgrades. Preserve UART tests and mic-stop behavior on
   Wi-Fi loss.

### 5 · Durable storage
- KitBox-owned keys in the existing NVS only: SSID, password, certificate pin,
  device credential. Initialize non-destructively; never erase or touch vendor keys.
- Boot reads stored config and joins automatically; no radio if nothing is stored.
- A local factory-reset gesture clears only KitBox keys.
- Test write failure, power loss mid-write (old config or none, never a corrupt
  half), vendor-data compatibility and re-pairing. Backups of the NVS sector are
  secrets.

### 6 · Supervised hardware acceptance
Follow the full [deployment checklist](../DEPLOYMENT.md): bridge ownership,
temporary serial ACL, fresh private affected-sector backup, app-only write,
independent readback, bridge restoration. Do not assume prior permission.

Use a test AP and synthetic credentials first, then the home IoT SSID. Confirm
pairing over USB, IP state, wrong-password recovery, router loss and reconnect,
responsive UI and mic OFF. Portable milestone: after a safe independent power
connection is confirmed for this board, unplug **only the UART data path**, then
confirm authenticated status and Seen, a known Wi-Fi outage, host restart, stale UI
expiry and no automatic mic restart. Then a **cold power cycle in another room with
no Hermes PC**, confirming auto-rejoin and factory reset. Test power bank, range
and idle cutoff separately. Keep USB recovery available.

### 7 · Record results
Update [TASKS](../TASKS.md), [CHANGELOG](../CHANGELOG.md),
[DEPLOYMENT](../DEPLOYMENT.md), [SPECIFICATION](../SPECIFICATION.md) and the
[handoff](handoffs/CURRENT.md). No secrets.

## Later options

- SoftAP or another onboarding path to join additional networks (tabled).
- Encrypted storage (HMAC-derived NVS encryption, flash encryption, secure boot) if
  the device leaves the house; each is irreversible or breaks the readback and
  restore model, and needs a dedicated review.
