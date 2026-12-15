# Kit · build without the board

[Handoff](plans/handoffs/CURRENT.md) · [OCI configuration](../development/esp-idf.json) · [Helper](../scripts/sdk.py)

The pinned official Docker/OCI image already contains the compiler. Rootless Podman runs it directly. No custom Dockerfile, Compose daemon or host SDK installation is necessary. The JSON is our recipe input for the Python helper, not a Docker Compose file. `make build-demo` builds the reference; `make build-panel` builds Kit firmware. Both are compile-only. See [verified results and unsafe layouts](ESP32-BUILD-2026-12-14.md). Linux amd64, local rootless Podman, Python 3.10+, curl, GNU Make and Node 26 for tests. No global Python packages required.

## Commands from project root

| Command | Effect |
|---|---|
| `make test` | Local Node preview tests, Python command safety checks and docs link check. |
| `make check` | Verify rootless, architecture and local engine. Show image presence and proposed command. No pull. |
| `make stage-demo` | Download six public files from a pinned Waveshare commit and compare Git blob hashes. Unique private job, no SDK or board. |
| `make pull` | **Only after approval:** download the pinned linux/amd64 image, inspect it and run `idf.py --version` without network or mounts. Registry reported 5,116,085,060 bytes compressed; allow extra disk for extraction. |
| `make build-demo` | **After approval:** refuse if image absent. Check version; create a fresh verified source copy. Run set-target esp32s3, build and size with standard rootless networking for ESP-IDF component resolution. No device, port, credentials, socket or repo mounted. |

The [vendor source](https://github.com/waveshareteam/ESP32-S3-Touch-LCD-4B/tree/673532b0da8484ddf6b9623415d95dec46c6ff4b/examples/esp-idf/02_lvgl_demo_v9) declares BSP 2.0.0 and LVGL 9.5.0. Pin changes need fresh reviewed blob IDs, image digest and test evidence. Preserve upstream notices before redistributing anything. `make stage-demo` is independent; builds intentionally stage again. The job path is printed under `~/.cache/kitbox/`. Only its `work/` is writable by the compiler. Inspect `inputs.json`, `build.log`, `work/dependencies.lock`, `work/build/flasher_args.json`, map and binaries. Save provenance and evidence before cleanup. Don't execute generated scripts. A build is not a hardware test.

## Current KitBox build

Use `make stage-panel` to stage eight inputs. For a network-disabled compile and audit, see [Panel 0.2](RECOVERY-REVIEW.md). The generated table now matches stock but the factory slot is occupied and the generated full command would rewrite the bootloader and OTA data. Never use generated upload commands. Browser and host build steps: [Panel Lab](PANEL-LAB-0.2.md).

## Known partition conflict (vendor reference and historical KitBox 0.1)

The saved board has NVS at `0x9000`, OTA selection at `0xf000`, PHY at `0x11000`, model at `0x12000`, factory (`phone_s3_box_3`) at `0x100000`, Xiaozhi 1.8.5 at `0x600000` and storage at `0xc00000`. The vendor demo CSV places PHY at **0xf000** and defines one 8M factory app and 7M storage instead of these regions. A layout change risks losing data or bootability. Do not assume any OTA slot is free. Compare generated offsets including bootloader and partition table before a separate recovery/design review. There is deliberately no flash target.

## Teardown

Check `podman ps -a --filter label=project=kitbox` and `podman system df` before and after. `--rm` removes exited containers, not host directories or images. Confirm no dependent processes, review the exact printed job path, preserve needed evidence, then remove only that disposable directory with consent. If no other project needs the image, `podman image rm` with the exact reference from the JSON, without force, is sufficient. No broad prune, reset, persistent groups, system packages or services. Containers share a kernel; use a separate VM for unknown installers. Keep host USB and PipeWire outside the compiler.
