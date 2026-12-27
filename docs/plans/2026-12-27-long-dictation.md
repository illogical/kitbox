# Long dictation

**Status:** Planned 2026-12-27. The [transcription service](../../services/transcribe/README.md) runs on the KitBox host. The recorder is [built and on live Talk](#built-so-far), waiting for the owner's first tests. This is step 3 of the [Aura and Think aloud direction](2026-12-27-aura-and-think-aloud.md), and it follows the [Chat page](2026-12-27-text-chat.md). Claims are marked **confirmed** (read in source or official documentation), **reported** (vendor pages, papers or community) or **untested**.

## Goal

Speak for 5–10 minutes at a time, in bursts, and get accurate text in the Chat page's message box. Pause to think, add more, review, then send. An hour must also work. This replaces Superwhisper where it works poorly (iPad, iPhone, Aura) and reduces reliance on Plaud's 300 free minutes a month.

Short bursts must feel quick too. In the owner's [Superwhisper usage baseline](2026-12-27-superwhisper-usage.md) of 667 recordings, the median was 27 seconds, one in six exceeded a minute and the longest was 4m 32s.

A voice call is the wrong tool for this. Kit talks back, and only the newest 6,000 characters of conversation reach Hermes.

## How it works

1. **Save first, then transcribe.** Audio is written to the device every few seconds, so losing Wi-Fi delays the text and never the recording. Numbered pieces upload when the connection returns, each well under Hermes's 25 MB upload limit (confirmed).
2. **Passages are cut at pauses**, or at 30 seconds, and go to the model whole. Removing every short silence first broke sentences apart. Parakeet v2 returned no words for silence, hiss, noise or hum. The saved audio keeps the pauses.
3. **Rough text appears live.** Each passage is then redone accurately after a pause, in the same message box.
4. **Speak in bursts.** Each recording is added at the cursor and never replaces what is there.
5. **Review, then send.** Dictation never sends by itself.
6. The complete transcript is saved on the KitBox host with its audio, whatever the message box or one message can hold. Both are **kept until the owner deletes them** (owner decision, 2026-12-27, replacing 7 days), so later models can be compared on the same audio.
7. Unclear passages can be replayed and transcribed again. Project-name corrections are visible and can be undone. The list of names is in the [Aura checklist](2026-12-27-aura-and-think-aloud.md#step-0--aura-checklist).

A visible recording light and timer, a low-storage warning, and safe handling of phone calls and microphone changes are required. Nothing records without a deliberate tap.

## Built so far

2026-12-27. Built in a separate copy, then moved to live Talk the same day for the owner to test.

- A mic button beside Send. Audio is saved in the browser every second, uploaded in passages while recording continues, and added at the cursor when all passages are done. Send waits until then.
- The status line shows **Recording** (red, level, timer), **Transcribing** (violet, passages done), **Waiting for connection** or the failure, with Retry and a two-tap Discard.
- A reload or lost connection keeps the recording. Leaving Chat stops it and closes the microphone. It stops at one hour.
- Name corrections are listed with **Undo**. **Delete now** removes the last recording's audio and text from the host. Nothing else removes them.
- The KitBox server keeps each passage in a private folder outside the repository and sends it to the service on the same computer. Beside the audio and raw text it records the model, audio length and time taken. It refuses new audio when the disk has less than 10 GB free. Audio takes about 115 MB an hour.

**Checked:** unit tests, and browser tests with a generated tone in place of a microphone. A 45-second sample of public speech went through the page and the real service, and its text appeared 0.8 seconds after Stop. **Not checked:** any real microphone, the iPad, a phone or the Aura, screen lock, and a recording longer than a minute through the page.

**Not built:** rough text while speaking, replaying a passage and Plaud import.

## Later: cleanup and comparison

Owner ideas from 2026-12-27. **Not started. Test the basic recorder first.**

**Cleanup**, if raw transcripts aren't good enough:

- Ask Hermes to tidy the text without changing its meaning, using a cheaper model than the default, such as Terra or Luna. Check which models and which way of calling them Hermes offers.
- Write and test a strict prompt: fix punctuation, false starts and filler words; keep names, numbers and meaning; add nothing.
- Keep the raw transcript and let the owner switch back to it.
- Superwhisper counts words before its own language model editing (see the [usage baseline](2026-12-27-superwhisper-usage.md)), so some cleanup step is part of what it replaces.
- A voice recording's text would go to whichever provider runs that model, and use model allowance.

**Kept recordings**, to compare models over time:

- Keep audio, raw transcript, model name, audio length and time taken, as the owner's Superwhisper history of several hundred recordings does.
- A new open-source model can then be run over the same audio and compared.
- Judging accuracy needs a checked transcript or a second opinion. Having a language model judge it uses tokens.
- **Done:** audio, raw text and timings are now kept until deleted.
- **Not built:** a way to browse or delete older recordings, and a tool to run another model over them.

## What the page shows

Recording and transcribing use the Chat page's one status line, above the message box. They must look clearly different from each other and from Kit working.

| Stage | Shown |
| --- | --- |
| Recording | Red light, timer and sound level |
| Uploading | Exact progress |
| Transcribing | Spinner and passages finished out of the total, such as "7 of 12" |
| Time left | An estimate, once a few passages have finished |
| Waiting or failed | "Waiting for connection", or the reason and **Retry**. The recording is safe either way |

Most passages finish while the owner is still talking, so the wait after Stop should be short.

## Screen locking and sleep

Recording alone doesn't keep a device awake.

- Ask the browser to keep the screen on while recording, reusing [wake-lock.ts](../../web/apps/client/src/status/wake-lock.ts). It works only while the page is visible.
- **iPad:** this was [reported broken](https://bugs.webkit.org/show_bug.cgi?id=254545) for apps added to the Home Screen. A fix wasn't confirmed, so test both the Safari tab and the Home Screen app.
- **iPhone:** installed web apps are [reported](https://bugs.webkit.org/show_bug.cgi?id=236509) to lose the microphone when locked or hidden.
- **MacBook:** assume that closing the lid stops recording. Test display sleep.
- If recording is interrupted, everything up to that moment is kept, and the page says when it stopped.

## Which device

| Device | Use for |
| --- | --- |
| **11-inch iPad** | Main target, with the screen on |
| Computer | The simplest case: a visible browser tab |
| Android phone | Saves the iPhone's battery, and the better candidate for recording with the screen off, probably through a small native app (untested) |
| Aura | Same layout as the iPad. The checklist must show whether recording survives switching windows |
| iPhone | Quick thoughts with the screen on |
| Plaud | Pocket, offline and screen-off recording for now |

**Plaud without a subscription:** exporting its audio is [reported](https://support.plaud.ai/hc/en-us/articles/50835453223705) to be free, with the 300 minutes covering only Plaud's own transcription. An **Import recording** button would transcribe the exported file. Confirm this in the owner's account before relying on it.

KitBox can also record offline once it opens without a connection, which needs a service worker.

## Which computer transcribes

Only the KitBox host has been timed. Use the first that passes the accuracy test.

Host timing, 2026-12-27: a public 11-second clip repeated to 297 seconds, on the processor with 8 threads and `int8` models. This measures speed, not accuracy on real speech.

| Model | Time | Speed | Peak memory |
| --- | --- | --- | --- |
| Parakeet TDT 0.6B v3 | 8.7 s | 34× real time | 1.3 GB |
| Whisper Large V3 Turbo | 97.6 s | 3× real time | 1.6 GB |
| Whisper `base` (Hermes today) | 33.8 s | 9× real time | 0.6 GB |

Public TED talks with transcripts ([TED-LIUM long-form](https://huggingface.co/datasets/distil-whisper/tedlium-long-form)), same host and day:

| Model | Audio | Speed | Words differing from the transcript |
| --- | --- | --- | --- |
| Parakeet v2 (English only) | 6 recordings, 6 s to 25 min | about 30× | 6.4% |
| Parakeet v3 | the same 6 | about 30× | 10.7%, including dropped phrases |
| Parakeet v2 | one 7.7-minute talk | 28× | 6.1% |
| Parakeet v3 | the same talk | 28× | 9.1% |
| Whisper Large V3 Turbo | the same talk | 7× | 4.4% |

Some differences are only formatting, such as "2009" for "two thousand and nine". Rehearsed talks say nothing about project names or the owner's voice.

- **Suggested model: Parakeet v2** (not yet agreed). It's English only, and more accurate than v3 here at the same speed. Confirm on the owner's recordings.
- **Transcribe passages while recording.** Parakeet v2 takes 0.5 s for a 30-second passage, so little is left to do after Stop.
- **Parallel work gains little.** Several copies on short clips reached about 33×, against 25× for one. Splitting Whisper into 8 batches moved it from 7.2× to 7.8×. About 9 of 16 threads were busy for Parakeet.
- **No second computer is needed for Parakeet.** LMApi routes only Ollama servers, so spreading speech work across machines would need new speech servers and LMApi changes.

| Order | Option | Why |
| --- | --- | --- |
| 1 | KitBox host (Ryzen 7840HS) | Always on; nothing else to run |
| 2 | M1 Mac, 16 GB | Best dedicated choice if the host is slow. An M4 Pro is [reported](https://huggingface.co/FluidInference/parakeet-tdt-0.6b-v3-coreml) at about 110× real time with Parakeet, so an M1 can be much slower and still suit |
| 3 | OpenRouter | Cheap fallback: listed on 2026-12-27 at about $0.04 an hour for [Whisper Large V3 Turbo](https://openrouter.ai/models/openai/whisper-large-v3-turbo) and $0.09–0.12 for [Parakeet v3](https://openrouter.ai/nvidia/parakeet-tdt-0.6b-v3/api). Audio leaves the owner's machines |
| 4 | RTX 3090 PC | Probably the fastest, but must be booted. Good for large imports |

- **Models to compare:** Parakeet TDT 0.6B v3 and Whisper Large V3 Turbo. Parakeet is faster and scores slightly better in [published tests](https://arxiv.org/html/2510.06961v2). Whisper accepts a short list of names to expect.
- **ChatGPT subscription:** Hermes uses it for live voice calls. No way was found in Hermes to use it for transcription alone.
- **Accuracy test:** about five of the owner's recordings, including the test names, a long ramble and a noisy one. Choose lengths from the [usage baseline](2026-12-27-superwhisper-usage.md#suggested-tests): about 30 seconds, 90–120 seconds and 4.5–5 minutes. Time each length separately, with the model already loaded and from a cold start, and check that the last sentence survives. Compare word errors, names, missed passages and delay against Superwhisper. Keep the recordings out of Git.
- **Scoring:** [dictation_eval.py](../../scripts/dictation_eval.py) prepares recordings and compares engines on word errors, project names and missing passages. It needs a transcript of each recording that the owner has checked. Recordings and results stay in a private folder outside this repository.

### Time at the owner's recording lengths

Measured 2026-12-27 on the KitBox host with the model already loaded, using TED audio. Lengths follow the [Superwhisper usage baseline](2026-12-27-superwhisper-usage.md).

| Recording | Parakeet v2, processor | Whisper Turbo, processor | Whisper Turbo, graphics chip |
| --- | --- | --- | --- |
| 27 s (median) | 1.0 s | 6.4 s | about 2 s |
| 60 s (84% are no longer) | 2.1 s | 10.4 s | not timed |
| 95 s (average of the longest tenth) | 3.2 s | 17.2 s | about 5.5 s |
| 120 s | 3.9 s | 17.8 s | not timed |
| 300 s (above the longest, 4m 32s) | 10.4 s | 45.9 s | about 18 s |

- **Graphics chip:** transcription doesn't have to run on the processor. whisper.cpp built with Vulkan runs on the host's Radeon 780M. Graphics-chip figures here are its own total minus model loading, so they need a server that keeps the model loaded.
- **Parakeet on the graphics chip:** whisper.cpp has v3 converted, but not v2. v3 took 0.6 s, 1.6 s and 7.3 s for 27, 95 and 300 s.
- **Superwhisper reports** a median of 2.15 s. The two may not measure the same span, and these figures exclude upload.

**Accuracy on the graphics chip:** across the same six talks, whisper.cpp with Whisper Turbo differed on 8.3% of words and missed longer passages (up to 20 words in a row), against 6.4% and 10 for Parakeet v2. It ran at about 21×, without silence detection. The processor version, a different tool with silence detection, scored 4.4% on one talk where this scored 6.6%. Tune it before judging Whisper on the graphics chip.

### Other machines and paid services

- **Splitting across machines isn't worth building now.** 84% of recordings are 60 s or less, and transcribing while recording leaves about one passage to wait for.
- **Tiny Tower** (Strix Halo, Windows, always on) is untimed. One [community report](https://github.com/ggml-org/whisper.cpp/discussions/3536) has Whisper Turbo there at about 27× on an 80-minute file. It could later run a slower, more careful second pass.
- **M1 Mac** is untimed, and was last seen on Tailscale about four months before 2026-12-27.
- **Paying** costs little at the measured volume (about 6 hours: roughly $0.25 for Whisper Turbo, $1.40 for ElevenLabs Scribe v2, going by third-party price lists). Hosted Whisper Turbo is the same model, so it adds speed rather than accuracy. Decide after testing the owner's recordings. Audio would leave the owner's machines.

## What Hermes Web already does

Read in Hermes source `a6a705983d7`. None of it was tried live.

**Microphone button** (`use-voice-recorder.ts`, `use-mic-recorder.ts`). It records one clip in browser memory, shows recording and then transcribing, and puts the text in the message box. It can show live text if the transcription service supports it. The default recording limit is 120 seconds, so it isn't built for long rambles. Saving first is KitBox's main difference. The host's current transcription model is the small local Whisper `base`.

**Wake word** (`wake-client-capture.ts`, `speech/wake_word/`):

- It appears to work in the web app. The browser streams the microphone to the Hermes host, which listens for the phrase. Audio stays within the owner's setup, but it is sent continuously while the feature is on.
- Hermes includes a "Hey Hermes" model, and a second engine for other phrases. It is off in the owner's settings.
- It needs the page open and the microphone on, so it doesn't solve a locked iPad. True always-listening needs a native app or dedicated hardware.

An always-listening mode is in the [ideas list](../BRAINSTORM.md#always-listening--2026-12-27), not in this plan.

## Phases

| Phase | Scope | Gate |
| --- | --- | --- |
| D0 | Accuracy and speed test on the host, then the next option if needed | Owner approval for any install and for using their recordings |
| D1 | Recorder that saves first, tested with synthetic audio (built) | No live microphone |
| D2 | Upload, transcription and progress; storage until deleted, with Delete now (built in the copy) | Owner approval for microphone access on the live Chat page |
| D3 | Live rough text, corrections, replaying a passage | |
| D4 | Import recording (Plaud) | Plaud export confirmed |
| D5 | Owner checks on the iPad, Aura, a phone and a computer | Owner |

**Done when** the owner has dictated five real rambles of 5–10 minutes, one across a dropped connection, with no lost audio and names right after corrections.

## Boundaries

- Audio and transcripts travel only on the owner-authenticated Talk path. They never reach presence, the panel, Panel Lab, logs or Git.
- Sending audio to any outside service needs the owner's approval first.
- Hermes setting changes need their own approval.
