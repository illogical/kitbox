# KitBox 0.4 · From Kit — Outcome Briefs Implementation Plan

The Seen receipt below is the original transport proof. For the proposed
physical UI, follow the [feedback plan](2026-12-15-kitbox-feedback.md):
Dismiss hides the card locally and is not a rename of the Seen receipt.

> **For Hermes:** Use the subagent-driven-development skill if the owner requests delegated execution. Otherwise work directly, one increment at a time. This is a plan, not authorization to change the running bridge, record audio or flash firmware.

**Goal:** After a real paired reply, replace “Reply ready” with an intentionally authored two-line outcome on the physical 0.3 panel. Seen means receipt only.

**Architecture:** Keep the existing ESP32 image. A trusted local producer supplies a short-lived brief to the Node bridge, bound to one specific turn. The existing `startPanel(device, snapshot, briefFor)` callback can send KB2; `server.mjs` currently supplies only the first two arguments. No text enters the LAN API, logs or Hermes database from this feature.

**Tech Stack:** Node.js ESM, node:test, read-only SQLite metadata, Unix local IPC, existing KB1/KB2, native LVGL and Python PTY harness.

---

## What the user should see

Working → **From Kit** → two lines → **Seen** → **Tapped**. For example, only after those facts are verified:

    Mic spectrum works.
    Next: verify mute.

A blocker is also useful: “Build stopped.” / “Check the USB cable.” only if that is the actual cause. No progress feed. No card means the existing Reply ready screen. No changes to the spectrum, touch targets, browser simulator, agent identity or microphone.

## 0 · Protect the known-good baseline

From repo root run `git status -sb`, `git log -2 --oneline`, `make test`. Review [handoff](handoffs/CURRENT.md), [deployment](../DEPLOYMENT.md), [spec](../SPECIFICATION.md). Confirm the starting point includes `05c9af5`. Preserve any staged work. Ask the owner to confirm mute locally if convenient: check that blocks advance while on, stop increasing for 10 seconds after MIC OFF, and stay stopped on return from diagnostics. A stopped counter is not proof of DMA shutdown. If capture appears to persist, stop and investigate before feature work. Do not request audio files.

## 1 · First deliverable: one card across a virtual cable

1. Read `firmware/host/link.mjs`, `firmware/host/serial.mjs`, `firmware/host/brief_test.py`, `firmware/main/panel.c` (fits, panel_input, tapped). `panelLink` validates text and TTL, but does not know the Hermes turn. `presence.mjs` currently returns public metadata only. Do not send arbitrary `presence.summary`.
2. Create `firmware/host/brief.test.mjs` before `firmware/host/brief.mjs`. Use the following contract and run `node --test firmware/host/brief.test.mjs` for a missing-module RED:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {createBriefSlot} from './brief.mjs';
test('one turn only, no resurrection', () => {
  const s = createBriefSlot();
  const lines = ['Mic spectrum works.', 'Next: verify mute.'];
  s.observe({turn:'a',state:'working'}, 1000);
  assert.equal(s.offer('a', lines, 1100), true);
  assert.equal(s.observe({turn:'a',state:'working'}, 1200), null);
  assert.deepEqual(s.observe({turn:'a',state:'finished'}, 1300),
                   {lines,expires:61100});
  assert.equal(s.observe({turn:'b',state:'working'}, 1400), null);
  assert.equal(s.observe({turn:'a',state:'finished'}, 1500), null);
});
```

3. Implement one in-memory slot, default disabled outside tests. Bind to an observed working turn; permit one explicit offer only during that turn. Copy lines on input. Fixed 60 s TTL from offer, never refresh on polling. Require exactly two trimmed printable ASCII lines, 1–36 chars each, no pipe or controls; use conservative width checks before serialization. Clear permanently on unknown, interruption, new turn, expiry, clock reversal, disconnect or restart. Never infer success from finish_reason. Return only `{lines,expires}` or null.
4. Add tests for each rejection and for stable receipt token across repeated heartbeats, old-token rejection after replacement and no brief after reconnect. Verify `node --test firmware/host/{brief,link}.test.mjs`. Add the new suite to `Makefile` test.
5. Handle **pixel width**, not just character count. An overwide KB2 is rejected by C and repeated rejection can starve the heartbeat. Use a conservative bound based on the widest printable glyph measured by LVGL Montserrat 18, or a generated width table with spacing and margin. Test 36 W characters, valid short lines, and verify rejected content yields normal KB1, never a stalled link. The firmware limit is 420 px per line.
6. Extend `firmware/host/brief_test.py` to call the slot through the callback, keep the existing valid-card test, and verify working → finished → KB2 → one matching Seen → expiry → KB1. Test both taps; no duplicate effect. Use only `/dev/pts/` here. Follow [host build setup](../PANEL-LAB-0.2.md) for OUT/LVGL_DIR/ZIG; `make test-lab && make test && git diff --check`. If temporary dependencies expired, rebuild per guide rather than assuming the old scratch path. Report actual pass/fail and rendered text. **Stop here for the first review.**

## 2 · Bind to the right conversation, privately

1. Add failing cases in `presence.test.mjs`: two turns in the same second, overlapping sessions, expired lease, interrupted turn, missing user row, changed session and a newly started observer seeing an old reply. Use fixtures, not private chat contents. Run `node --test presence.test.mjs`.
2. In `presence.mjs` derive a private, stable turn key from the paired session and initiating user row ID, verified across lease and final stop. Prove the real event ordering before relying on it. If correlation is ambiguous, omit the card. Never use elapsed seconds alone. Keep internal correlation separate from the public snapshot; explicitly select public fields rather than spreading private values into `/presence`. No querying message content.
3. Test `server.mjs` with a fake provider in `test.mjs`: assert `/presence` and logs have no lines, session key, row IDs or tokens; POST still rejected. Wire the third callback in `server.mjs` behind an opt-in flag. Clear on USB disconnect even when no frame is being sent. Rerun `make test` and the PTY roundtrip. No live bridge changes yet.

## 3 · One supervised physical delivery, only with the owner’s go-ahead

1. Start with a manually authored, non-sensitive status for one actual turn. No automatic transcript summary, profile, plugin or model. For delivery, test a private per-user Unix socket in `firmware/host/brief-ipc.mjs` with `firmware/host/brief-ipc.test.mjs` and `scripts/brief.mjs`. Use a private runtime directory mode 0700/socket 0600, bounded JSON over stdin, one request per connection, timeout, invalid/stale turn rejection and no payload logging. Never open an HTTP write endpoint. Bind the sender to the intended paired session and active turn, not “latest available”. Local same-user processes are trusted; propose stronger authentication before expanding.
2. Show RED for wrong session, stale challenge, malformed and oversized requests, then implement and rerun. No text in command arguments or disk spool. With the feature off, no socket and unchanged legacy behavior. Provide a dry run on a PTY first.
3. Confirm the new conversation is intentionally paired; a new thread does **not** automatically follow the old one. Review `server.mjs`, `firmware/host/serial.mjs` and [deployment](../DEPLOYMENT.md). Confirm ownership of the one USB bridge, explain restart and get approval. Do not reflash. Recheck actual 115200 speed and a linked heartbeat.
4. Have Kit explicitly compose one display-safe update near the end of a turn. Only the matching completed reply may reveal it. Ask the owner to read both lines and tap Seen while the same reply is active. Check the receipt independently, then expiry and next-turn clearing. Separate queued/sent from seen; do not report delivery from a write alone. If faulty, disable the feature and restore the original bridge configuration.
5. Update [tasks](../TASKS.md), [changelog](../CHANGELOG.md) and [handoff](handoffs/CURRENT.md) with verified versus pending behavior. Review the diff with the owner before any commit. No publishing or Hermes core edits. Future automatic summaries, multi-agent switching, voice and wireless are separate decisions.
