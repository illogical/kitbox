# KitBox · Wi-Fi onboarding and portable bridge implementation plan

**Priority:** after [microphone shutdown](2026-12-15-microphone-shutdown.md)
has been verified or its remaining risk explicitly accepted.  
**Status:** researched proposal; implementation, radio use, credential
storage, pairing, dependency downloads, physical tests and deployment need
their own approval.

## Goal and milestones

1. **Network only:** owner deliberately configures 2.4 GHz Wi-Fi and sees
   connecting, connected and error states locally. This does **not** yet
   replace USB or make the panel a wireless assistant.
2. **Portable panel:** the device initiates an authenticated, TLS-validated
   connection to its paired host; existing status and Seen behavior work
   without the UART data cable. USB power remains necessary unless separately
   tested with a power bank.
3. **Durable onboarding:** credentials and per-device pairing survive reboot
   only after Matt chooses an acceptable storage and recovery design. Until
   then an explicitly temporary, RAM-only experiment must be labeled as such.

No automatic provisioning AP on every boot, public HTTP control, exposed
transcripts, remote mic activation, audio streaming, Bluetooth audio, or
permission/approval actions. Preserve the existing direct USB path, visual
spectrum, speaker and microphone-off behavior.

## Research and constraints

- The [Waveshare board](https://github.com/waveshareteam/ESP32-S3-Touch-LCD-4B)
  has 2.4 GHz Wi-Fi and BLE. BLE provisioning is distinct from Bluetooth
  speaker/headset audio. Prefer Wi-Fi SoftAP onboarding for this project;
  BLE provisioning remains an alternative, not a promise of audio support.
- ESP-IDF 5.5 includes `wifi_provisioning`: SoftAP plus protocomm or BLE,
  with [Security 2](https://docs.espressif.com/projects/esp-idf/en/v5.5/esp32s3/api-reference/provisioning/provisioning.html)
  (SRP6a/AES-GCM). A unique WPA2 SoftAP password protects the transport too.
  Phone apps and `tools/esp_prov` are provided by Espressif, but validate a
  specific client/version's Security 2, SoftAP and recovery UX before adopting
  it. The pinned SDK includes `tools/esp_prov`; its interactive prompts can
  avoid passing passwords as process arguments. Never use verbose logging
  with real secrets. SoftAP and station share a radio/channel, so provisioning
  feedback can be interrupted as the device joins the home network.
- **Important verified SDK behavior:** pinned ESP-IDF 5.5.5
  `components/wifi_provisioning/src/manager.c` explicitly switches to
  `WIFI_STORAGE_FLASH` and writes station config when credentials are
  received, *before* connection success. Merely setting
  `WIFI_STORAGE_RAM` beforehand does not make this manager RAM-only.
  Its debug logger can reveal an SSID and partially masked password. Do not
  copy examples that print credentials or assume their defaults are safe.
- The installed layout's default NVS is at 0x9000, size 0x6000; it may contain
  other applications' data. The most recent board evidence has flash
  encryption and secure boot disabled. Wi-Fi credentials stored in ordinary
  NVS must be treated as recoverable by someone with physical flash access;
  application-layer network security does not encrypt data at rest.
  Never erase NVS, initialize by destructive fallback, modify partitions or
  change eFuses as an onboarding shortcut. Fail visibly on NVS errors.
- ESP-IDF's [NVS encryption](https://docs.espressif.com/projects/esp-idf/en/v5.5/esp32s3/api-reference/storage/nvs_encryption.html)
  can use flash encryption plus a key partition or HMAC-derived keys without
  flash encryption, but the latter can program an irreversible eFuse and
  neither automatically provides an in-place migration of existing NVS.
  Both require a separate security, recovery and migration decision.
- Current [wire format](../PANEL.md) is a trusted UART cable protocol:
  `KB1 READY`, 750 ms frames, a 4 s expiry and `KB1 SEEN`. Its eight-hex
  token is correlation, **not authentication**. `server.mjs` serves a
  restricted but unauthenticated HTTP dashboard; do not expose or repurpose
  that API as a wireless device-control endpoint.
- The pinned SDK contains the provisioning component but not a built-in
  `esp_websocket_client` component. Evaluate and pin the managed component
  and lock its transitive dependencies before using it. Its
  [documentation](https://docs.espressif.com/projects/esp-protocols/esp_websocket_client/docs/latest/)
  says TLS verification is not required by default if no certificate is
  provided: explicitly enable and test certificate **and hostname**
  verification; never fall back to `ws://` or insecure TLS.

## Decisions to take to Matt before a real network test

1. **First UX:** recommend local touch to enter temporary credentials for a
   first, RAM-only connectivity test; alternatively use an authenticated,
   short-lived SoftAP provisioning flow after resolving persistence. Compare
   keyboard accessibility on the 480×480 screen against installing a
   compatible client. No password in an agent chat, shell history, command
   arguments, source, logs, screenshots or demo recordings.
2. **Persistence and recovery:** recommend start RAM-only, knowingly requiring
   re-entry after power loss. For durable use, explicitly choose between
   accepting recoverable plaintext NVS on this device (ideally a separate
   IoT network), or a separately reviewed encrypted-storage migration with
   irreversible-operation and rollback implications. Do not imply the
   RAM-only phase fulfills reboot acceptance. Scope clearing to credentials
   owned by KitBox and confirm it does not erase vendor data.
3. **Bridge identity/trust:** approve how the host certificate identity and a
   unique revocable device credential are provisioned, how host relocation,
   rotation and revocation work, and where each secret is stored. Default the
   first supervised pairing to memory-only if persistent secrets have not
   been approved. A QR code on the panel is visible to anyone nearby; display
   it only on local request, temporarily, and do not log or photograph it.
   TLS host authentication is separate from authentication of the panel.

## A · State machine and network-only prototype, offline first

1. Read [handoff](handoffs/CURRENT.md), [spec](../SPECIFICATION.md),
   [deployment](../DEPLOYMENT.md), `firmware/main/main.c`, `panel.c`,
   `mic_esp.c`, `scripts/sdk.py` and tests. Check `git status -sb`; preserve
   existing staged and unstaged work. Run `TMPDIR=/tmp make test`. Do not
   touch a live network, USB device or paired bridge.
2. Add a small event-driven Wi-Fi state machine with fake IDF calls and tests
   first: disabled, awaiting local setup, connecting, IP acquired, retry,
   disconnected and error. At boot radio remains off until the selected,
   approved behavior is enabled. Keep LVGL and audio tasks nonblocking; marshal
   bounded, sanitized state to the UI. Duplicate/out-of-order events, invalid
   SSIDs, password errors, AP loss, DHCP loss, backoff caps, cancellation and
   reconnect must not claim connected before IP acquisition.
3. For the temporary local-entry path, set Wi-Fi storage to RAM before applying
   station configuration, handle all IDF return codes, and verify in the
   pinned driver that initialization/configuration cannot write or erase NVS
   under this mode. If that cannot be established, stop. A hardware test must
   use a separate test AP and synthetic credentials first. Do not invoke the
   stock provisioning manager for this phase. Mask input, bound lengths, clear
   application-owned secret buffers, avoid logging and ensure cancellation
   shuts down Wi-Fi. Do not promise that library-owned buffers are erased
   without evidence.
4. Preserve boot, touch, USB KB1/KB2 behavior, local mic and sound gating.
   Clearly show **Wi-Fi connected** separately from **Kit linked**. Add
   focused state/driver and native LVGL tests, with no secrets in fixtures.
   Compile twice from isolated inputs using the locked SDK, compare artifacts
   and rehearse the stock partition layout. Update CMake and staging allowlist
   if files/dependencies are added; never run generated flash commands.
   Stop for review.

## B · Secure durable provisioning, separately gated

1. After a storage decision, prototype the recommended locally enabled,
   time-limited, uniquely password-protected SoftAP and Security 2
   provisioning. Specify how the one-time SRP username/password and
   salt/verifier are generated or provisioned, entropy, display and
   expiration; never bake shared credentials into the binary. Ensure setup
   can be cancelled and re-entered locally after wrong credentials, failed
   DHCP or a client disconnect; do not assume the stock manager's default
   retry behavior handles these cases.
2. Audit the chosen client and pinned manager for persistence, debug logs,
   password arguments and NVS writes. Test wrong/absent SRP credentials, session replay,
   expiry, unauthorized clients, interrupted provisioning, wrong Wi-Fi
   password, device and client reboot, no network, retry/reprovision and
   cleanup. Keep SoftAP lifetime bounded, stop it after completion and
   release temporary provisioning resources. Never put a real credential in
   tests, traces or build artifacts.
3. Specify and test non-destructive NVS initialization, ownership,
   compatibility with existing vendor data, factory reset scope, write
   failure, power loss during write and rollback. Backups may now contain
   secrets; keep them private and outside Git, build contexts and HTTP.
   Do not enable HMAC/NVS encryption or touch eFuses merely to make a test
   pass. If storage approval or recovery evidence is missing, stop at A.

## C · Authenticated wireless host bridge, independent review gate

1. Select and pin the ESP WebSocket client and a host-side implementation
   compatible with the project's Node version. Validate licenses, source,
   lock and offline build before adding dependencies. Make a separate opt-in
   device endpoint rather than expanding `/presence` or giving the panel
   access to Hermes credentials.
2. Use device-initiated WSS with validated host CA/certificate, DNS/IP subject
   alternative name and a reviewed time bootstrap for certificate validity.
   A device-specific high-entropy revocable credential or client certificate
   must authenticate the device to the host **after** server verification;
   never send it over an unverified connection. Define first pairing,
   out-of-band trust, time-not-set, rotation, credential revocation, rejection
   and recovery before implementation. At-rest limitations apply to both Wi-Fi
   and pairing secrets.
3. Specify bounded versioned messages for a fresh snapshot, state/sequence,
   expiry and one-time Seen receipt. Authenticate before accepting frames,
   reject malformed, oversized, replayed and stale data, resync on gaps,
   cap queues/backoff and clear stale UI on disconnect. Keep only the current
   paired scope and sanitized status; no transcripts, secrets, arbitrary
   commands, mic control or approval semantics. Explicitly define one active
   transport and safe handover: do not merge unauthenticated USB/network
   streams, let stale packets refresh the other, or start capture on reconnect.
   For [profile activity](2026-12-15-hermes-profile-observer.md), the panel
   is a consumer. Losing Wi-Fi must not reset bridge or plugin tracking.
   Refresh from the bridge on reconnect without replaying sounds. Distinguish
   panel Offline from a reachable bridge waiting for Hermes and from Limited
   tracking. Dismiss stays local and is not a Seen receipt.
4. Test with loopback fake TLS server/client: correct and incorrect hostnames,
   untrusted/expired certificates, missing/wrong/revoked device credential,
   duplicate frames, stale snapshots, interrupted or fragmented frames,
   slow consumers, host restart and transport handover. Verify failure is
   visible and never downgrades security. Preserve existing UART tests and
   physical mic-stop behavior under Wi-Fi disconnect.

## D · Supervised hardware acceptance, separately approved

Follow the full [deployment checklist](../DEPLOYMENT.md), including bridge
ownership, temporary serial ACL after reconnect, fresh private affected-sector
backup, app-only write, independent readback and bridge restoration. Do not
assume previous permission or a cache path is current. No Wi-Fi credentials
or pairing values in logs or backups shared with others.

Use a test AP and synthetic credentials before asking to join the home
network. Confirm local opt-in, IP state, wrong-password recovery, router loss,
reconnect, responsive UI and mic OFF behavior. For the portable milestone,
confirm authenticated status and Seen receipt after disconnecting **only the
UART data path while maintaining power**, only after confirming a safe,
independent power connection for this particular board; test a known Wi-Fi outage, host
restart, stale UI expiry, explicit reconnect and no automatic mic restart.
Test a battery/power bank, range and idle cutoff separately if available.
If durable storage was selected, additionally verify a cold power cycle and
credential reset; if RAM-only, explicitly expect re-entry. Keep USB recovery
available. Record what worked and failed in
[TASKS](../TASKS.md), [CHANGELOG](../CHANGELOG.md),
[DEPLOYMENT](../DEPLOYMENT.md), [SPECIFICATION](../SPECIFICATION.md) and
[handoff](handoffs/CURRENT.md), not secrets.
