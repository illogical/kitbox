# KitBox on the Xreal Aura, and thinking aloud with Kit

**Status:** Direction agreed 2026-12-27. Nothing here is implemented. The next build is [text chat](2026-12-27-text-chat.md). Claims are marked **confirmed** (read in source or official documentation), **reported** (press or community) or **untested**.

## Goal

The owner thinks out loud, alone, wearing the Aura. KitBox shows what was said and how it relates to notes and projects they already have. Later, Kit offers useful connections unprompted.

Also wanted, in support of that:

- Typed chat in KitBox, so everyday use of Kit no longer needs Hermes Web.
- Dictation that gets project names right.
- Quick capture of ideas and facts.
- A view of Kit's activity and replies. Reminders are welcome but low priority.
- A native Android XR experiment, partly to learn the platform.

Business uses such as meeting preparation are not a goal. Neither is listening to other people.

## Direction

**Stay on the web app now. Build a native prototype after using the web version on the Aura.** The web app already covers nearly everything above, and each step also helps on phones, tablets and computers.

| Step | What | Depends on |
| --- | --- | --- |
| 0 | [Aura checklist](#step-0--aura-checklist) | The owner, on the device |
| 1 | Make KitBox installable and fit Aura window sizes | Nothing; step 0 confirms the result |
| 2 | [Chat page](2026-12-27-text-chat.md), without a call | Nothing |
| 3 | [Dictation and project-name corrections](#step-3--dictation), including [long dictation](2026-12-27-long-dictation.md) | 0 and 2 |
| 4 | [Think aloud](#step-4--think-aloud) with related-notes cards | 2 and 3 |
| 5 | [Capture](#step-5--capture-and-memory) of ideas and facts; Kit's own nudges | 2 and 4 |
| 6 | [Native Android XR prototype](#step-6--native-prototype) | Real use of 1–4 on the Aura |

## Browser or native?

| Need | Web app | Native Android XR app |
| --- | --- | --- |
| Chat, voice, cards, Kit's activity | Yes | Yes |
| Own resizable window | Yes. An Aura update that began rolling out 2026-12-14 installs compatible websites from Chrome as apps ([reported](https://www.newsbreak.com/androidheadlines-379292666/5069381777748-xreal-aura-s-first-update-improves-thermals-hand-tracking-and-wired-mirroring)) | Yes |
| A call that continues while hidden | No. Talk ends a call when its page is hidden (`onHide` in [main.tsx](../../web/apps/client/src/main.tsx)) | Likely, through a microphone foreground service. Untested on Android XR |
| Several floating panels | One panel per window | Yes, but only in Full Space, where [all other apps are hidden](https://developer.android.com/design/ui/xr/guides/foundations) (confirmed) |
| Dictation into other apps | No | Yes, as a keyboard or similar system-level app |
| Notifications while closed | Probably, with a service worker and web push. Untested on the Aura | Yes on Android generally. Untested on the Aura |
| One-tap widget | No | Unknown. No source found says Android XR supports widgets |

Android XR's ordinary mode, Home Space, shows several apps side by side. That suits KitBox: a small window beside whatever else is open. Full Space suits a deliberate brainstorming session.

## What we borrow from smart glasses

Background: three generated reports on other products, the [developer overview](handoffs/2026-12-27-smart-glasses-developer-overview.md), [architecture](handoffs/2026-12-27-smart-glasses-architecture.md) and [comparison](handoffs/2026-12-27-smart-glasses-comparison.md). Treat them as inspiration, not verified fact. The MIRA and MemoMind tools they describe are for other hardware and don't target the Aura.

| Idea | In KitBox |
| --- | --- |
| Hints within a couple of seconds, from indexed documents | Related-notes cards from the owner's own notes |
| Short cards that clear themselves | One card at a time, easy to dismiss |
| A personal memory the vendor hosts | Not copied. Memory stays in systems the owner controls |
| Raw audio never stored | Same default for Think aloud |

## Step 0 · Aura checklist

For each check, record the result, the app version and the window size. Keep transcripts, private hosts and chat titles out of the notes.

1. [ ] Tailscale installs and connects on the Aura, and Talk opens in Chrome.
2. [ ] A voice call works with the built-in microphone and speakers, without echo.
3. [ ] What happens to a call when you switch windows, open a full-screen app, or take the glasses off.
4. [ ] System keyboard dictation: say the test names below in any text box. Note whether it cleans up speech, and whether it has vocabulary or instruction settings.
5. [ ] The same names in Superwhisper, if it installs, and with the microphone button in Hermes Web.
6. [ ] Whether Chrome offers to install Talk today, and again after step 1. Whether a pinned window returns after a restart.
7. [ ] Comfortable window size and text size, and whether controls are easy to hit.
8. [ ] Whether the screen stays on with **Keep screen awake** set on the Status page, and for how long without it.
9. [ ] Whether the microphone keeps working when you switch windows or the display sleeps. A voice call is enough to test this.

**Test names:** KitBox, Hermes, AgentVault, VaultKeeper, VaultView, MemoryAPI, LMApi, LMEval, OpenViking, Omarchy, Resn8, Plaud. Known mistakes so far: AgentVault heard as "agent fault", Plaud as "Plod", Resn8 as "Resonate".

## Step 1 · Installable, and sized for the Aura

- Add the manifest that the [web interface plan](2026-12-18-web-interface.md#installable-pwa) already calls for. Chrome needs a name, 192 px and 512 px icons, a start URL and a display mode. It [doesn't need a service worker](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable) (confirmed), so leave offline caching for later.
- Test at 1024×720, the Android XR default window, and at 385×595, the minimum ([confirmed](https://developer.android.com/design/ui/xr/guides/foundations)). Windows can grow to 2560×1800.
- Make main controls 56 px where pointing is imprecise, and never below 48 px. Google's [Android XR guidance](https://developer.android.com/docs/quality-guidelines/android-xr) recommends 56 dp. KitBox's current rule is 44 px.
- Consider a compact view for a small side window: Kit's state, current step, latest reply and waiting questions, using the feed behind `/status`.

## Step 3 · Dictation

**Corrections belong in KitBox's text box.** They then work with any dictation tool: Google's, Superwhisper's or Kit's.

- Keep an editable list of "heard as" and "means" pairs. Start with the known mistakes above and the project glossary the owner already maintains in AgentVault.
- Show each correction and let it be undone. Never change text silently after sending.

**Then choose the dictation tool from step 0:**

- If a system tool gets the test names right once corrections are applied, use it and add no microphone button.
- Otherwise add a microphone button that records, transcribes and puts editable text in the box. It never sends by itself.

The [long dictation plan](2026-12-27-long-dictation.md) covers that button: rambles of 5–10 minutes, lost connections, progress and which computer transcribes. Unlike Think aloud, it keeps audio until the owner deletes it (owner decision, 2026-12-27).

| Option | What is known |
| --- | --- |
| Google Rambler | Gemini cleanup in Gboard. Google lists it for [Pixel 10 and 11 phones only](https://support.google.com/gboard/answer/17468539?hl=en) and mentions no custom vocabulary (confirmed). Aura support unknown |
| Superwhisper | An Android app is [marked as released](https://feedback.superwhisper.com/board/p/android-app) (reported). Aura support, vocabulary and syncing unconfirmed |
| Hermes | `POST /api/audio/transcribe`, live `/api/audio/transcribe-stream`, and a vocabulary hint through `stt.prompt` or a `pre_transcription` plugin hook (confirmed in source `a6a705983d7`) |

Two limits on the Hermes option. Whisper models use only about 224 tokens of the hint, so it can hold the most important names, not a full Superwhisper vocabulary. The host currently uses the small local Whisper `base` model, which may not be accurate enough. Changing the model or settings needs separate approval.

## Step 4 · Think aloud

A mode for long, one-sided thinking. A voice call is the wrong fit: Kit replies aloud, and only the newest 6,000 characters of conversation reach Hermes ([background](2026-12-20-voice-delegation-context.md)). Think aloud keeps the full transcript and stays quiet.

### How it works

1. **Start** is always a deliberate tap. A recording indicator stays visible until **End**. Nothing records in the background.
2. Speech becomes text in passages, split at pauses. Audio is discarded after transcription by default. This applies to Think aloud only; [dictation](2026-12-27-long-dictation.md) keeps it until the owner deletes it.
3. Each finished passage is searched against the owner's notes. A strong match appears as a card with its title, a short reason and its date.
4. **End** offers **Refine with Kit**, which opens a text chat holding the whole transcript.

### Finding connections

| Stage | How | Notes |
| --- | --- | --- |
| A | AgentVault's existing search, run locally on each passage | No model needed, and fast: about 75 ms per query on 2026-12-27. Accuracy isn't good enough yet; see below |
| B | Kit judges the best matches and writes one line on why each matters | Fewer, better cards; uses model allowance |
| C | More sources: Hermes chat history, OpenViking, GitHub, Notion, MemoryAPI | Each behind the same small interface: text in; title, excerpt, link, date and score out |

**The search needs work before stage A.** Those three queries were short and tidy. On six full spoken-style sentences the same day, the current search put no expected note first. It counts common words such as "so" and "the", and matches letters inside longer words. A throwaway test with standard full-text ranking (BM25), common words removed and project names corrected put a relevant note first for the glasses and family-photo sentences, and second for the music one. A vague sentence still failed, and an unrelated errand still returned weak matches.

Six sentences are too few to set a threshold. Stage A therefore depends on a "related notes" lookup in AgentVault that ranks this way and can answer "nothing relevant". Showing nothing is better than showing a weak match.

**AgentVault is the only source in the first version** (owner decision, 2026-12-27). Add others only after it meets the success check below. Build it behind the shared interface from the start, so a new source doesn't change the cards or the session. Sources outside this machine would receive some of what was said, so each needs its own approval. This covers automatic cards only, not what Kit can look up when asked.

### Cards

- At most one new card a minute, and never the same note twice in a session.
- Three actions: **Open**, **Dismiss** and **Not related**.
- Cards never interrupt with sound.

### Keeping transcripts

A **Keep transcripts** setting, **off by default** (owner decision, 2026-12-27).

- **Off:** the text is held only as a working copy, so a reload or crash doesn't lose a session. It is deleted when the owner finishes or discards the session.
- **On:** finished transcripts are saved. Decide where when building this step.
- **Refine with Kit** puts the transcript in a Hermes chat, so it stays in that chat's history even when the setting is off. Say so beside the button.

A saved transcript can't fix a transcription mistake, because the audio is gone. Plaud covers sessions where that matters.

### Plaud

Run Plaud alongside for the first few sessions and compare. Plaud remains the choice away from the glasses, and whenever the raw recording matters. Think aloud could replace it at the desk if the transcripts prove complete and accurate.

**Success:** after five real sessions, the owner has opened several cards that were genuinely useful, no session lost text, and irrelevant cards were rare enough to leave the feature on.

## Step 5 · Capture and memory

Kit already has long-term memory through OpenViking, plus a Plaud connection and an on-demand brainstorm intake skill. The gap is a place for small facts worth keeping, approved by the owner and under their control.

| Kind | Home |
| --- | --- |
| Ideas, project notes, decisions with reasons | AgentVault |
| New personal facts and preferences | One Notion note, until reviewed |
| Reviewed facts worth keeping | AgentVault for now; MemoryAPI later, if it resumes |
| Conversation context | OpenViking, as today |

**MemoryAPI fits this role but isn't ready for personal data.** Its own checklist requires access control, removing private text from logs and approved-only search first. It is also paused until real use shows that existing search falls short.

So start without it:

1. New facts go in one bulleted note in the owner's Notion Agent Workspace (owner decision, 2026-12-27). Each bullet holds one fact, its date and where it came from.
2. The owner reviews the note now and then. Facts worth keeping move to AgentVault, and every reviewed bullet is removed, so the note stays short. Nothing counts as long-term memory before that review.
3. If MemoryAPI resumes, approved facts can be converted to its record format then.
4. **Not related** taps and missed connections become real test questions, kept privately. They show whether MemoryAPI is worth resuming and what it must do better.

Before Kit can add facts itself, it needs a Notion connection, which wasn't in its settings on 2026-12-27. The workspace's own rules also need to allow this note: they currently limit it to handoffs and an activity log, on trial until 2027-01-02. If the trial ends, move the note to AgentVault's inbox.

Kit's own nudges come last. They need a way for Hermes to send a card to KitBox, which doesn't exist yet and gets its own plan.

**Follow-up in AgentVault:** its instructions don't yet say what to do with standalone facts. Decide that in a session in that repository.

## Step 6 · Native prototype

Start this after real use on the Aura, aimed at what the browser couldn't do.

**First idea: a brainstorming space.** Three floating panels hold the transcript, the connections and Kit's activity, with Start and End in a floating control bar.

1. Put KitBox web pages inside native panels. This tests the spatial layout with little new code.
2. Add a microphone service, to learn whether capture continues while other apps are open.
3. Rebuild a panel in Kotlin only where the web version falls short.

Before starting:

- Install the Android tools. None were found on this machine's path on 2026-12-27.
- Check that Talk's owner and origin checks accept a native client without being weakened.
- Expect change: Google describes the [Jetpack XR libraries](https://developer.android.com/develop/xr/jetpack-xr-sdk) as a developer preview. Jetpack Projected and Compose Glimmer are mainly for display glasses that work with a phone, not the Aura.

## Boundaries

- Transcripts, cards and note text travel only on the owner-authenticated Talk path. They never reach presence, the panel, Panel Lab or logs.
- Reading AgentVault from the Talk server is new access. It needs an [AGENTS.md](../../AGENTS.md) rule, approved when step 4 starts. Access is read-only.
- Text from notes and transcripts is data, never instructions to Kit.
- Changes to Hermes settings, skills or plugins need their own approval.
- This repository may be published. Keep private hosts, local paths and personal facts out of its documents and test data.

## Open decisions

1. Are any kinds of personal fact too private for AgentVault, given that it syncs to GitHub?
