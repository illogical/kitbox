# KitBox · current handoff

## 2026-12-31 · Milestone · The bridge can send webhooks (source only)

**Now:** on branch `feature/webhooks`, uncommitted. The bridge can tell any listed URL what Kit is doing ([guide](../../WEBHOOKS.md)). Off unless `KITBOX_WEBHOOKS_FILE` is set. Nothing is deployed, and Hermes and the observer plugin are unchanged.
**Checks:** in a Linux container with Node 24, all webhook and observer tests, the C tests, the Python tests and the document check pass. Two pairing tests in `pair.test.mjs` fail there, and fail the same way on `13cdd60` without this work. Synthetic Hermes events reached a real receiver through the real bridge.
**Next:** the owner reviews the branch. Releasing the bridge, and turning on the observer's `prompts` and `tools` features, each need approval.
**Carried over:** the owner tries one harmless question and one approval in Chat, then Away Inbox row designs. The live checks in [tasks](../../TASKS.md) still wait on the owner. Ready to build: [panel step tail](../2026-12-22-panel-step-tail.md) phase 2, [Raycast conversations](../2026-12-21-raycast-conversations.md) RC1.
**Careful:**
- Make no live Hermes calls unless the owner asks; use the scripted Hermes in `chat-fixture.ts`.
- Talk serves the working tree, so saved `web/` changes are live on the host. Check that no call is open before saving server files.
- Panel and bridge state is in [deployment](../../DEPLOYMENT.md). Device actions need their own approval.

**Older entries:** [handoff changelog](CHANGELOG.md).
