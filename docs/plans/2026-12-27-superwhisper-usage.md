# Superwhisper usage baseline

**Status:** Measured 2026-12-27. This snapshot describes the owner's use of Superwhisper on a Mac. Use it to choose realistic tests, recording limits and response times for [long dictation](2026-12-27-long-dictation.md). The recommendations are design suggestions, not agreed requirements.

**The typical recording lasted 27 seconds, but one in six exceeded a minute.** A 60-second cutoff would have interrupted 109 recordings. A two-minute limit would have fit 98.7%, and five minutes would have fit every recording observed.

## What this means for KitBox

| Finding | Meaning for the dictation plan |
| --- | --- |
| Median 27 s; 84% are 60 s or less | Short bursts are the common case. The wait after Stop matters as much as handling long rambles |
| 9 of 667 exceed 120 s | Hermes Web's [default 120-second limit](2026-12-27-long-dictation.md#what-hermes-web-already-does) would have cut these off |
| The longest is 4m 32s | The goals of 5–10 minutes and an hour go beyond observed use. They remain owner goals: this data only shows use of Superwhisper, so it neither supports nor rules them out |
| Superwhisper reports a median of 2.15 s and a 95th percentile of 4.36 s | A provisional comparison point for the wait after Stop, until the timing boundaries are matched |
| The [host timing](2026-12-27-long-dictation.md#which-computer-transcribes) used one 297-second clip | Short clips are untimed. Scaling by speed suggests about 1 s for Parakeet and 9 s for Whisper Large V3 Turbo on a 27-second clip, excluding model loading. This is an estimate to test |

## Suggested tests

- **Typical input:** 27–30 seconds, roughly 43 words. Check accuracy and the time until the text is available.
- **Long input:** 90–120 seconds. The longest tenth averaged 95 seconds and 166 words. Check that the full thought arrives, including the last sentence.
- **Upper bound:** support at least five minutes if feasible. Test 4m 32s with roughly 546 words, and a full five minutes. Check for truncation, timeouts and lost audio.
- **Pauses:** test pauses within a thought separately. File duration alone cannot establish a safe silence threshold for ending a turn.

The dictation plan's own goals need longer tests as well.

## What the data cannot answer

- Transcription accuracy, or how often project names come out wrong.
- How long the pauses within a thought are.
- A typical day: 75.3% of the recordings come from two days.
- Use on an iPad or phone, or how long spoken turns are in a live KitBox call.

## Sample

- The local archive held 668 primary audio files, totaling 92.7 MB. One was an import. All statistics use the 667 direct recordings, including eight with zero recorded words.
- Recordings span January 10 through December 27, 2026. December 26 accounts for 365 and December 27 for 137, up to the time of analysis.

## Recording length and word count

| Metric | All direct recordings | Longest 10% by duration |
| --- | ---: | ---: |
| Recordings | 667 | 67 |
| Total audio | 6h 19m 32s | 1h 45m 43s |
| Shortest | 0.95s | 1m 11.4s |
| Median | 27.2s | 1m 25.5s |
| Mean | 34.1s | 1m 34.7s |
| Longest | 4m 32.2s | 4m 32.2s |
| Total raw words | 39,372 | 11,113 |
| Median words | 43 | 155 |
| Mean words | 59 | 166 |
| Words per recorded minute, including pauses | 104 | 105 |

The longest 67 recordings hold 27.9% of recorded time and 28.2% of raw words. The longest recording also has the most words, 546.

## Durations and possible cutoffs

Each row includes recordings up to and including its upper bound. The last two columns show the effect of a hard limit at that bound.

| Duration band | Recordings | Share | Cumulative share that fits | Recordings exceeding limit |
| --- | ---: | ---: | ---: | ---: |
| Up to 15s | 164 | 24.6% | 24.6% | 503 |
| Over 15s to 30s | 207 | 31.0% | 55.6% | 296 |
| Over 30s to 60s | 187 | 28.0% | 83.7% | 109 |
| Over 60s to 90s | 80 | 12.0% | 95.7% | 29 |
| Over 90s to 120s | 20 | 3.0% | 98.7% | 9 |
| Over 120s to 180s | 7 | 1.0% | 99.7% | 2 |
| Over 180s to 300s | 2 | 0.3% | 100% | 0 |

At a 60-second cutoff, the audio beyond the limit would total 41m 34.6s, including pauses.

## Active application

| Application | Recordings | Share |
| --- | ---: | ---: |
| Code | 334 | 50.1% |
| ChatGPT | 206 | 30.9% |
| Unknown | 60 | 9.0% |
| Vivaldi | 36 | 5.4% |
| Discord | 22 | 3.3% |
| Other | 9 | 1.3% |

Code and ChatGPT together account for 540 recordings (81.0%). This metadata cannot confirm where the text was sent or what the owner was doing.

## Processing time

Superwhisper reported `roundTripTime` for 599 of the 667 recordings. Missing values were excluded.

| Percentile | Reported round trip |
| --- | ---: |
| 50th (median) | 2.15s |
| 90th | 3.90s |
| 95th | 4.36s |

The exact start and end events for this field were not independently verified. Compare it with KitBox only when the timing boundaries match. For live voice, measure the delay from end of speech to first audible response separately.

## Method

- Durations came from inspecting each primary OGG or WAV file with `ffprobe`. Converted copies were excluded.
- Word counts came from Superwhisper's `rawWordCount` field, before language model editing. They may differ from the words actually spoken.
- Overall words per minute is total raw words divided by total recorded minutes.
- The longest tenth came from sorting direct recordings by duration and rounding the group size up to 67.
- The analysis ran locally on the owner's Mac. Its supporting files include timestamps and application metadata, and are not in this repository. This page contains no audio or transcript text.
