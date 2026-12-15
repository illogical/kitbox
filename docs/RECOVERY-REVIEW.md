# KitBox 0.2 · offline recovery review · 2026-12-14

**Decision: no device write.** Original firmware retained. No physical serial access, boot test, factory reset, eFuse operation, mic activation or credentials in this iteration. The [new layout](../firmware/partitions.csv) fixes the overlap in the [old build](ESP32-BUILD-2026-12-14.md), but does not provide an empty slot. [Checklist](TASKS.md) · [Panel Lab](PANEL-LAB-0.2.md)

## Evidence from the existing private captures

The two saved 16 MiB files match byte-for-byte and pass their local checksum manifest. The separate vendor image also passes its own local check. Only one physical NVMe disk was identified for the captures. Another partition on that drive is not another backup. No copy was sent off-host.

The [offline checker](../scripts/layout.py) accepts regular files only, verifies table integrity and a known table hash, and checks chip headers, lengths and appended SHA-256 for the original bootloader and both installed app images. The saved bootloader image is 22,512 bytes. The factory slot contains `phone_s3_box_3` at 0x100000 (5,125,280 image bytes). `ota_0` contains Xiaozhi 1.8.5 at 0x600000 (5,484,384 image bytes). Both are occupied. The full 8,192 bytes of OTA selection storage were erased in the captured state. [ESP-IDF's documented normal behavior](https://docs.espressif.com/projects/esp-idf/en/v5.5.5/esp32s3/api-reference/system/ota.html) suggests factory boot, not proof of the current running application or vendor-specific behavior. Factory partitions do not receive automatic OTA rollback.

## Compile-only candidate

Two fresh offline jobs under `~/.cache/kitbox/`: `panel-ir_qlqt2` and `panel-nbfemdgo`. The app, generated bootloader, table and initial OTA data were compared individually with `cmp` and matched byte for byte. Source manifests match. Reproducible-build configuration enabled. ESP-IDF 5.5.5, LVGL 9.5.0, Waveshare BSP 2.0.0, target ESP32-S3. Build log reported 79,927 static DIRAM bytes used, 261,833 remaining, not a runtime heap measurement. Symbols include `panel_input`, `panel_init`, `app_main`, GT911 and UART driver. ESP-IDF needed esp_err.h before the Waveshare display header; preserve this ordering. The earlier header-order failure was fixed before these two final builds.

| File | SHA-256 |
|---|---|
| kitbox_panel.bin (723,472 bytes) | `fd4df5b879a4799028ba201cfeccc88817abddefdc6b6c6377152fe9fc8b5090` |
| partition-table.bin (3,072 bytes, matches stock) | `b83a54378181ce4410a9dd5a6754d7903e8c27c0d8372704b83f1de0cb196a80` |
| generated bootloader.bin (not the factory loader) | `4cdc97989e1968a65c250b0e0e492955329ea34678189244002613d7886072a0` |
| generated ota_data_initial.bin | `7d2c7ac4888bfd75cd5f56e8d61f69595121183afc81556c876732fd3782c62f` |
| dependencies.lock | `bcd438d1b6022cfa91849a570afeb85c13db9edbcf078789dcb1dd87950de3a1` |
| first build.log | `418af54b3836fd3eb498d45e043fd9613a290f6c3a4e59d57ffc19846c60de5d` |
| repeat build.log | `de3591c8bd568f5134bdca1dff79abc46a98d406df9ac629661c6ff6226458d1` |

Reproduce with an existing trusted component cache and the [pinned SDK](BUILD.md). `--offline-from` verifies the lock against the project copy, rejects symlinks and special files in the component tree, and stages components without old build outputs. This is not an independent signature check of the cached components. Use a clean trusted job. The container runs with network disabled and one isolated directory, never the captures.

```sh
python3 -B scripts/sdk.py build-panel --offline-from "$HOME/.cache/kitbox/panel-5h80g5hi"
# Audit the final verified repeat, or substitute the printed new job:
python3 -B scripts/layout.py "$HOME/backups/esp32/ESP32-S3-Touch-LCD-4B/20261213-212947" "$HOME/.cache/kitbox/panel-nbfemdgo/work/build"
```

## What the simulation proved

The old 0.1 candidate was rejected by the checker. With 0.2 a hypothetical application-only change in a local byte array covered 177 sectors in [0x100000, 0x1b1000). The checker verified the remainder was unchanged, replaced those sectors from the source and compared the entire result to the untouched original. No combined image was written. This demonstrates bounds, not hardware restoration, current state, bootloader compatibility, runtime behavior or recovery after power loss. The first part of the original factory app would be destroyed by this change. A full generated deployment would additionally replace the loader, table and OTA metadata; do not use it.

## Next decision with Matt

1. Identify independent, private, preferably encrypted storage. With approval, copy one complete verified original plus its recovery notes and checksum record; compare the destination to the original and recheck from the destination. Do not publish these files, including in the project repo or LAN preview.
2. Verify the PCB revision, power source and recovery access. Obtain separate approval for serial identification and a fresh read-only capture; opening the port can reset the board. Compare current bootloader, security state, slot selection, table and changed data against the backup. Keep any newer state separately. Stop on unexplained differences.
3. If both factory programs must remain intact, use a spare board for testing. No spare slot or verified volatile-only RGB boot path has been established here. Otherwise review a scoped factory-app replacement and exact restoration plan with Matt. Confirm whether the existing loader accepts this ESP-IDF target and flash mode. Preserve original bootloader, table, OTA selection, other app and user data. Do not assume there is automatic rollback. Obtain explicit, separate write authorization; no flash action is implemented in the helper.
4. Only after hardware deployment: verify display power and orientation, memory headroom, touch corners, stable reboot, and wired Working → Reply → Seen → Offline with Matt present. No microphone test as part of this milestone.
