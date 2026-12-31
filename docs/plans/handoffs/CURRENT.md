# KitBox · current handoff

## 2026-12-30 11:57 PM ET · Milestone · Chat, dictation and the container work are committed

**Now:** `/chat` (with questions, approvals and a context meter), dictation and the optional Podman container are all committed and pushed. Older entries that say "nothing committed" or "uncommitted" are out of date.
**State:**
- Talk serves the working tree, so saved `web/` changes are live.
- The owner confirmed dictation with a real microphone. Chat questions, approvals and the context meter have not been seen with the real Hermes.
- The container has only run in simulation and was not opened in a browser.
- The duplicate working phrase is removed (not committed): `phrases.test.ts` passes 4 of 4 and typecheck is clean.

**Next:** the owner tries one harmless question and one approval in Chat, and after that Away Inbox row designs.
**Waiting on the owner:** the live checks in [tasks](../../TASKS.md) (Chat on real devices, meter figures, dictation on the iPad and a long ramble, `/status`, Tools terminal).
**Ready to build:** [panel step tail](../2026-12-22-panel-step-tail.md) phase 2, [Raycast conversations](../2026-12-21-raycast-conversations.md) RC1.
**Careful:**
- Make no live Hermes calls unless the owner asks; use the scripted Hermes in `chat-fixture.ts`.
- Build in a copy, or check that no call is open, before saving server files.
- Panel and bridge state is in [deployment](../../DEPLOYMENT.md). Device actions need their own approval.

**Older entries:** [handoff changelog](CHANGELOG.md).
