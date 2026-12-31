# KitBox · current handoff

## 2026-12-31 · Milestone · Webhooks running on the bridge for Watchtower testing

**Now:** the live bridge runs `feature/webhooks` (`3c35d15`) from a private snapshot and reports to Watchtower ([guide](../../WEBHOOKS.md), [deployment](../../DEPLOYMENT.md)). Not merged. Hermes and the observer plugin are unchanged.
**Checks:** `TMPDIR=/tmp make test` passed with Node 26. After the restart the bridge logged `Webhook watchtower: connected`. No real turn has been checked in Watchtower.
**Next:** the owner tries real turns in Watchtower, then decides on the merge. If not merging, roll the bridge back. Turning on the observer's `prompts` and `tools` features needs approval; until then there are no step or waiting reports.
**Carried over:** the owner tries one harmless question and one approval in Chat, then Away Inbox row designs. The live checks in [tasks](../../TASKS.md) still wait on the owner. Ready to build: [panel step tail](../2026-12-22-panel-step-tail.md) phase 2, [Raycast conversations](../2026-12-21-raycast-conversations.md) RC1.
**Careful:**
- Make no live Hermes calls unless the owner asks; use the scripted Hermes in `chat-fixture.ts`.
- Talk serves the working tree, so saved `web/` changes are live on the host. Check that no call is open before saving server files.
- The bridge override is runtime-scoped. Device actions need their own approval.

**Older entries:** [handoff changelog](CHANGELOG.md).
