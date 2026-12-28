# Answering Kit in Chat, and an away Inbox

**Status:** Agreed with the owner 2026-12-27. See [tasks](../TASKS.md) for progress. Questions and approvals are built; the Inbox is not. Nothing here has been seen with the real Hermes.

## Goal

1. Answer Kit's questions and approvals on the [Chat page](2026-12-27-text-chat.md), so Hermes Web isn't needed for them.
2. An **Inbox** button on every page that says what needs the owner or changed since they last looked. One row per chat, no tool calls. [Status](../../web/README.md#status-page) stays the live view of steps.

## Boundaries

- Hermes still decides and enforces every approval. KitBox sends the owner's answer. Voice calls and the panel can't approve.
- No Hermes, bridge, observer, panel or `state.db` writes.
- Prompt text and chat titles go only to owner sockets: never presence, logs or browser storage.

## Questions and approvals

From Hermes source `a6a705983d7`.

- `approval.request` and `clarify.request` carry `prompt_id`, `execution_generation` and `choices`; an approval has `command` and `description` (already redacted by Hermes), a question has `question` and `multi_select`. Timed prompts have `created_at` and `deadline_at`. `session.resume` returns the open ones in `prompts`, and `*.settled` removes one.
- Answer with `approval.respond {session_id, execution_generation, prompt_id, choice}` or `clarify.respond {…, answer}`. A multiple-choice answer is a JSON array string. An empty answer skips. A late answer returns `already_resolved`.
- The browser gets an opaque key for each prompt, never Hermes ids.
- All offered approval choices are shown (owner decision). **Always** needs a second tap.
- A countdown shows the time left. The owner's settings on 2026-12-27 gave an approval 60 seconds and a question 10 minutes. Nothing claims success before Hermes confirms.
- Discord chats stay read-only.

## Inbox

Order: **Needs you**, **Failed or stopped**, **Running long**, **Finished**. A row opens the chat on the Chat page.

| Shown | Source | Gap |
| --- | --- | --- |
| Finished, failed, stopped | Hermes session feed | Includes cron runs |
| Question waiting | A running `clarify` step in `state.db` | Confirm live |
| Approval waiting | Only chats KitBox is attached to | Others can't be seen; may appear only as running long |
| Running long | A running step over 60 seconds and 3 times that tool's median, with at least 5 samples | A guess, worded "longer than usual" |

- The feed keeps 48 hours of ended turns so overnight work shows. Status still shows today only.
- Only a last-seen time is stored, in `localStorage`. Closing the Inbox marks finished and failed rows seen. **Needs you** stays until resolved.
- During a call the Inbox opens, but rows don't navigate.
- Try row designs in the lab on port 17118 with synthetic data before building.

## Order of work

Prompts (server, scripted Hermes, card), then the owner tries them, then Inbox designs, then the Inbox.

## Live checks

Only when the owner asks: one harmless question and one harmless approval from a Chat message, and one question in a Hermes Web chat appearing in the Inbox.
