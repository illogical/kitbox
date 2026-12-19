# KitBox presence pilot implementation plan

> **For Hermes:** Use subagent-driven-development skill to implement this plan task-by-task. Use the requested Codex CLI worker for the isolated trial, not a second nested worker.

**Goal:** Make a 480 × 480 panel that tells the owner when to glance back at the desktop, without mistaking connectivity for activity.

**Architecture:** Compare the existing dot-field preview with a clock-first demo driven by synthetic events. Keep transport, hardware and real permissions outside the demo. This proposal does not replace [the checklist](../TASKS.md) or authorize the [compile milestone](handoffs/CURRENT.md).

**Tech Stack:** Existing Node, node:test, HTML/CSS, vanilla JS. No installs.

---

### 1. Lead: freeze the test contract (3 min)

After approval and away from an allowance reset, create two separate empty Git scratch directories under `$TMPDIR` with identical `presence.test.mjs` and a short contract. The project is uncommitted; do not use a checkout/reset or give the worker the repo or Vault. Test `import { createPresence } from './presence.mjs'`. Each instance exposes `apply(event, nowMs)` and `view(nowMs)` returning a state string. One paired source, one session, ordered stream; times are local monotonic milliseconds.

- Initially `unknown`. `{seq:1,kind:'snapshot',active:[]}` at 0 → `idle`. A fresh snapshot replaces the active set.
- Start A, start B, end A (seq 2–4, `id` strings) → `working`; replay seq 4 → still `working`; end B seq 5 → `idle`.
- Ignore old or duplicate sequence numbers without refreshing freshness. A gap or age ≥ 15000 ms → `unknown`; a heartbeat or increment alone cannot restore confidence. Only a newer snapshot can. Test resync with an active ID → `working`.

Run `node --test presence.test.mjs` in both copies; expect missing module. Keep one additional overlap/expiry replay for independent review.

### 2. One bounded comparison (up to 3 min per implementation)

Confirm subscription headroom and no paid fallback first. Baseline: Astra directly implements only `presence.mjs` in copy A. Separately, in copy B with the contract above in `brief.md`, run with PTY:

```sh
timeout 180s codex exec --sandbox workspace-write -m gpt-6-luna -c 'model_reasoning_effort="low"' 'Read brief.md and presence.test.mjs. Write only presence.mjs. Pure in-memory JS. No packages, network, services, devices, Git changes or subprocesses except node --test presence.test.mjs. Run that test and report the result and remaining limitations in three lines.'
```

No retries or switching models on failure. Time is not a spending cap. Record actual model, effort, time, allowance readings before/after each arm, test results, review minutes and fixes including lead overhead. Check `/status` or the usage dashboard. If readings are coarse, other work overlaps or a reset intervenes, report cost as inconclusive. No defaults changed. [Pricing](https://developers.openai.com/codex/pricing/).

### 3. Lead: independent review (3 min)

Inspect both directories and implementations before rerunning the same tests plus held-out replay. Reject unintended changes, side effects or incorrect states. Keep code out of the repo until reviewed. A passing worker is evidence of capability, not proven savings.

### 4. Next visible iteration (separate from benchmark)

Preserve `index.html` as A. Prototype `preview-02.html` as a standalone B with a large clock, small KIT / DEMO label, warm segmented amber sweep only on simulated task start, text + icon for Working, and persistent MIC OFF. On question, replace clock with one short card and Later / Seen; neither grants permission. On stale data, stop motion and show Status unknown. Never render a fake audio meter. Keep scenario controls outside the square. Test `working → overlap → one ends → still working → stale → unknown → snapshot` with the reviewed reducer before wiring the UI. Open via a loopback static server restricted to the prototype directory, not the whole repo. Check 480 × 480 bounds, touch targets, reduced motion and readability at room distance. Compare against [01](http://127.0.0.1:18404/). No live hooks, audio, serial, Wi-Fi, SDK or flash. Record verified outcomes only in the existing handoff and changelog after implementation.
