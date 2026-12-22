# KitBox Status · Hermes dashboard demo

**Status:** Planned 2026-12-21, revised twice the same day. Kit (Hermes, on its normal ChatGPT model) performs real, harmless activity in its usual chats, so the live observer reports it to `/status`. There's no separate profile, fake model or bridge change. It uses some tokens; the prompt keeps replies short. The owner sent it and ran the `steps` scenario from Discord on 2026-12-21; with presence alone `/status` showed little, which led to the session feed.

## What it does

The status lab showed the themes with scripted activity. This does the same with Kit producing real turns:
- tool calls in a throwaway sandbox (search, read, `sleep`, write), paced with `sleep` so each step lasts long enough to watch;
- helpers through `delegate_task`;
- a question that waits for the owner;
- a handled tool error;
- a long run for the owner to interrupt.

Kit saves the scenarios as a Hermes skill, so a later run is just "run the dashboard demo: tour".

**What appears where**

| Shown | Source |
|---|---|
| Working, active turn count, Needs you, the 20 s finish cue, stale or lost feed | Presence (the live observer) |
| Every step with its label and duration, failed steps, outcomes, chat titles and sources, helpers, today's turns | The [Hermes session feed](2026-12-21-status-themes-implementation.md#hermes-session-feed-built-2026-12-21) (Talk reads Hermes's session database read-only; built 2026-12-21) |
| Codex 5-hour and weekly allowance | S3, not started |

The same scenarios work through every stage, so each phase can be checked by rerunning them. Kit's activity also shows on the KitBox panel and in Raycast, as normal activity.

## Prompt for Kit

```text
Help me test my KitBox status dashboards. I want visible, varied "Working" activity from you, using simple harmless tools, so I can watch the dashboard react. The work itself is fake; what matters is the activity pattern. Keep every reply to one short line, to save tokens.

## Sandbox and rules
- Work only in ~/dev/kitbox-demo/ (create it, with a few small text fixture files to search and read).
- Allowed: search_files and read_file inside the sandbox, write_file into ~/dev/kitbox-demo/scratch/, and terminal limited to `sleep N`, `ls`, `cat` and `grep` inside the sandbox.
- Never: network or web tools, git, package installs, anything outside the sandbox, any command that needs an approval, and any change to Hermes config, the gateway or KitBox files.

## Scenarios
Save these as a Hermes skill named `kitbox-dashboard-demo`, so that later I can just say "run the dashboard demo: <scenario>". Then reply with the list and wait for me to pick one; don't run any yet. Vary every sleep by about ±30%, so runs differ.
- **tour** (about 1 minute): search the sandbox → read two files → `sleep 10` → write a short note to scratch → `sleep 5` → done.
- **steps** (about 2 minutes): 8–10 separate small tool calls, alternating search, read, write and short sleeps (3–15 s), so each step is visible.
- **helpers** (about 2 minutes): delegate two helpers at once with goals like "Demo helper A: read and summarize fixture 1" and "Demo helper B: search the fixtures, then sleep 20". Each uses only the sandbox tools above. Wait for both, then finish.
- **attention**: do two steps, then ask me a simple clarify question ("Demo: pick A or B?") and wait. After I answer, do one more step and finish.
- **error**: read a file that doesn't exist in the sandbox (a handled tool error), then continue with two normal steps and finish.
- **long**: `sleep 60` three times in a row, as separate calls. I'll press stop partway through to test the interrupted state.
- **all**: tour, steps, error and helpers in sequence, with `sleep 20` between them so the 20-second finish cue shows each time.

## For parallel activity
I'll start scenarios in two chats at once (for example Hermes Web and Discord). Nothing extra is needed from you.

## Report
After each run, one line: the scenario, the number of tool calls, the number of helpers and how long it took. Don't include file contents.
```

## Owner checklist

1. Send the prompt once. Kit creates the sandbox and the skill and lists the scenarios.
2. With `/status` open on the MacBook Air and the iPad, run `tour`, then `helpers`, then two scenarios in parallel from two chats, then `long` with a stop.
3. Note what each theme shows: steps with labels as they run, the chat's title and source, helpers, outcomes and today's turns, plus Needs you from presence.
4. Record what you observed in the [themes plan](2026-12-21-status-themes-implementation.md), separately from fixture results.

A fully offline alternative remains possible later: a script that drives the observer plugin's hooks with no Hermes at all, extending [profile_simulator.py](../../integrations/hermes/profile_simulator.py). It isn't planned now.
