# Long dictation

**Status:** Planned 2026-12-27. Nothing is implemented. This is step 3 of the [Aura and Think aloud direction](2026-12-27-aura-and-think-aloud.md), and it follows the [Chat page](2026-12-27-text-chat.md). Claims are marked **confirmed** (read in source or official documentation), **reported** (vendor pages, papers or community) or **untested**.

## Goal

Speak for 5–10 minutes at a time, in bursts, and get accurate text in the Chat page's message box. Pause to think, add more, review, then send. An hour must also work. This replaces Superwhisper where it works poorly (iPad, iPhone, Aura) and reduces reliance on Plaud's 300 free minutes a month.

A voice call is the wrong tool for this. Kit talks back, and only the newest 6,000 characters of conversation reach Hermes.

## How it works

1. **Save first, then transcribe.** Audio is written to the device every few seconds, so losing Wi-Fi delays the text and never the recording. Numbered pieces upload when the connection returns, each well under Hermes's 25 MB upload limit (confirmed).
2. **Silence is removed** before transcription, because speech models can invent words during it. The saved audio keeps the pauses.
3. **Rough text appears live.** Each passage is then redone accurately after a pause, in the same message box.
4. **Speak in bursts.** Each recording is added at the cursor and never replaces what is there.
5. **Review, then send.** Dictation never sends by itself.
6. The complete transcript is saved on the KitBox host with its audio, whatever the message box or one message can hold. Both are deleted after **7 days** (owner decision), or with **Delete now**.
7. Unclear passages can be replayed and transcribed again. Project-name corrections are visible and can be undone. The list of names is in the [Aura checklist](2026-12-27-aura-and-think-aloud.md#step-0--aura-checklist).

A visible recording light and timer, a low-storage warning, and safe handling of phone calls and microphone changes are required. Nothing records without a deliberate tap.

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

None of these has been timed. Use the first that passes the accuracy test.

| Order | Option | Why |
| --- | --- | --- |
| 1 | KitBox host (Ryzen 7840HS) | Always on; nothing else to run |
| 2 | M1 Mac, 16 GB | Best dedicated choice if the host is slow. An M4 Pro is [reported](https://huggingface.co/FluidInference/parakeet-tdt-0.6b-v3-coreml) at about 110× real time with Parakeet, so an M1 can be much slower and still suit |
| 3 | OpenRouter | Cheap fallback: listed on 2026-12-27 at about $0.04 an hour for [Whisper Large V3 Turbo](https://openrouter.ai/models/openai/whisper-large-v3-turbo) and $0.09–0.12 for [Parakeet v3](https://openrouter.ai/nvidia/parakeet-tdt-0.6b-v3/api). Audio leaves the owner's machines |
| 4 | RTX 3090 PC | Probably the fastest, but must be booted. Good for large imports |

- **Models to compare:** Parakeet TDT 0.6B v3 and Whisper Large V3 Turbo. Parakeet is faster and scores slightly better in [published tests](https://arxiv.org/html/2510.06961v2). Whisper accepts a short list of names to expect.
- **ChatGPT subscription:** Hermes uses it for live voice calls. No way was found in Hermes to use it for transcription alone.
- **Accuracy test:** about five of the owner's recordings, including the test names, a long ramble and a noisy one. Compare word errors, names, missed passages and delay against Superwhisper. Keep the recordings out of Git.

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
| D1 | Recorder that saves first, tested with synthetic audio | No live microphone |
| D2 | Upload, transcription and progress; 7-day storage with Delete now | Owner approval for microphone access on the Chat page |
| D3 | Live rough text, corrections, replaying a passage | |
| D4 | Import recording (Plaud) | Plaud export confirmed |
| D5 | Owner checks on the iPad, Aura, a phone and a computer | Owner |

**Done when** the owner has dictated five real rambles of 5–10 minutes, one across a dropped connection, with no lost audio and names right after corrections.

## Boundaries

- Audio and transcripts travel only on the owner-authenticated Talk path. They never reach presence, the panel, Panel Lab, logs or Git.
- Sending audio to any outside service needs the owner's approval first.
- Hermes setting changes need their own approval.
