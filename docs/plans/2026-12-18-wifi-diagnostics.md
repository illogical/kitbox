# KitBox · intermittent Wi-Fi investigation

**Planned · 2026-12-18.** USB is the preferred display connection. Spend one short investigation session on wireless reliability in parallel with web voice. Leave pairing intact. Stop after identifying a likely layer or the smallest missing measurement.

## Evidence and hypotheses

[Deployment history](../DEPLOYMENT.md) records an app-only flash, readback, USB pairing, Wi-Fi join and an established TLS-PSK connection while USB was active. The owner later observed recurring disconnects in a nearby room. The interval, exact status shown, power source and failing layer are unknown. Weak signal is one hypothesis.

- `firmware/main/kb_link.h` gives the first active transport a claim until four seconds of silence. Connecting USB alone does not force a handover. `panel.c` also expires displayed state after four seconds without updates and announces READY every second.
- `firmware/host/link.mjs` stops sending frames after four seconds without READY. `tls_bridge.mjs` normally ticks every 750 ms and closes on ten seconds without input, write backpressure or revoked identity. The firmware TLS reader also closes after ten seconds without incoming bytes.
- Settings **Online** means the station has an IP address. The current `/presence` panel field tracks the serial link. Neither proves the wireless data path is healthy. The connection count alone cannot establish which transport feeds the screen.

## First pass · host only

1. Review available bridge timestamps, listener status and known firewall/DHCP constraints. If available, compare access-point association and signal history. Never collect credentials, payloads or network identifiers in shared logs.
2. Reproduce missed READY, stalled frames, backpressure and socket replacement with fake clocks and the existing TLS bridge tests. Check behavior across four and ten seconds. Compare the observed interval before attributing a timeout.
3. If evidence is missing, design an opt-in loopback-only `GET /diagnostics/wifi` on a private diagnostics listener. Retain the bridge handle and report current TLS state, connection age, last READY and frame ages, reconnect count and last close category. Keep a small bounded history across reconnects. Return unknown for unavailable metrics. Do not publish this on the LAN preview or open an HTTP server on the panel.

## Second pass · only if needed

- With applicable permission, compare ten minutes near the access point and ten minutes in the destination room. Keep power source, orientation, workload and other conditions fixed. Use USB power without serial data for wireless-only tests. Separately observe USB data and dual-link behavior. Record times of screen changes, Settings status, TLS events and observer availability. Extend only if the reported interval requires it.
- If the host cannot distinguish radio and software failures, plan a separately approved firmware build. Sample RSSI in dBm and channel while associated, retain the station disconnect reason before it is collapsed in `wifi_esp.c`, and count IP loss, TLS reconnects and uptime resets. Include active transport and age of last accepted frame. Send bounded diagnostics over the authenticated link on recovery. Mark old samples stale. Validate frame size and compatibility before deployment.
- Correlate station loss and signal trend with location, IP loss with address changes, TLS closure with idle or write failures, and stale UI with healthy TLS, transport ownership or observer loss. A reboot calls for a power check. Never infer causation from a single RSSI value.

Record observations and confidence in the [portability plan](2026-12-15-wifi-portability.md). Propose one reproducible fix and repeat the same comparison if justified. Otherwise retain USB and park further work. No radio, firewall, service or firmware changes are authorized by this plan.
