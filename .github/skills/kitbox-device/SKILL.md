---
name: kitbox-device
description: Safely build, review, deploy, recover, and verify KitBox firmware on the Waveshare ESP32-S3-Touch-LCD-4B. Use for physical device, serial bridge, audio, flash, or recovery work.
---

# KitBox device workflow

## Establish the current state

Read [current handoff](../../../docs/plans/handoffs/CURRENT.md), [tasks](../../../docs/TASKS.md), and [deployment checklist](../../../docs/DEPLOYMENT.md). Check `git status -sb` and preserve staged and unstaged work. Treat old plans, build hashes, cache paths, approvals, and device state as historical evidence, not current facts.

The board and running serial bridge are shared resources. Opening the serial port can reset the device. Do not stop the bridge, access serial, reset, capture audio, install dependencies, flash, or change wireless settings without the applicable current authorization. A request to develop or compile is not authorization to deploy.

## Build and rehearse without the board

- Run the relevant tests, including `make test` and the shared UI tests in [Panel Lab](../../../docs/PANEL-LAB-0.2.md) when changing the panel. Report missing prerequisites rather than assuming old scratch directories still exist.
- Follow [build instructions](../../../docs/BUILD.md) and [recovery review](../../../docs/RECOVERY-REVIEW.md). The SDK helper stages isolated source; do not mount the repository, backup files, or USB devices into the compiler. Use a verified existing locked component cache for offline builds when available.
- For deployment candidates, build twice from fresh staged inputs and compare manifests, dependencies, app, bootloader, partition table, and OTA initializer. Compare the table with the saved original and use `scripts/layout.py` for an app-only RAM rehearsal. This proves neither live flash contents nor physical recovery.
- Inspect the binary, target, slot, offsets, sector-rounded range and size. Do not use generated full-flash commands. Do not assume an OTA slot is free or that automatic rollback exists.

## Physical deployment and verification

Only after explicit release-specific approval, follow the current [deployment checklist](../../../docs/DEPLOYMENT.md), including bridge ownership, serial identification, chip/security checks, stable power, fresh private backup covering all affected sectors, verified rollback bytes, and a reviewed app-only write. Preserve the bootloader, partition table, OTA data, other applications and user data. Stop on unexplained differences; do not erase or change security settings.

Verify the written bytes independently, then check boot, heartbeat, physical touch, display, link and the feature with the user. A build, successful write, or heartbeat alone does not prove a speaker, microphone, touch action, agent delivery, or rollback works. Record observed and unverified outcomes separately in project docs.

## Audio and privacy

Microphone capture is local and opt-in; never equate a static animation or counter with confirmed DMA shutdown. Preserve stop/fault behavior and test capture shutdown, buffer clearing and link loss separately. Ask before recording or sharing any speech; keep private captures out of Git and logs.

The vendor speaker helper initializes both I2S directions and enables the amplifier. Review the current microphone and speaker ownership, shared clocks, codec and amplifier teardown before changing audio; never introduce a second unsynchronized owner or silently start RX. Physical sound levels and microphone range require supervised hardware testing.
