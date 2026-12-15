# Kit · ideas parking lot

[Tasks](TASKS.md) are commitments; this page is not. When an experiment earns a place, define an acceptance test and move it there.

## Personality
Kit is the assistant nickname. KitBox is the device. The angled white enclosure and black bezel in the product photo suggest a miniature desktop stereo. Treat the pictured UI as advertising, not evidence of firmware features. Think of the friendly voice in a late-night drive, a 90s hi-fi display and the satisfaction of assembling a kit. A warm amber scan across a segmented display could mark a **confirmed** task start. Test it against a quiet clock face at room distance. Reserve actual spectrum bars for measured input, never pretend to listen. The nickname is not a configured wake word.

## Experiments
- **Short reply cards (opt-in, not live yet):** Agent instruction: “Write one standalone outcome or next action suitable for a room display, up to 72 characters. Omit names, paths, secrets and private details. Omit the card if sensitive or uncertain.” Use a dedicated structured field, not a transcript excerpt. Validate length and rendered two-line fit; tie to agent, session and turn, expire and clear on next turn. Require trusted delivery before exposing personal summaries; fall back to Reply ready. Done demo fits 65 characters in two lines at 480px.
- **Decision shelf:** one expiring question with Discuss, Later and Open on desktop. Could this reduce checking chat without creating new interruptions?
- **Keep this thought:** bookmark the unresolved question, preview a proposed note, confirm before saving. Explicit Finish for long brainstorming pauses.
- **Local model lab:** blind listening comparisons owned by LMEval; LMApi supplies availability. Don't rebuild either service.
- **Room modes:** bedside dim, portable power, privacy clock. Test power-bank cutoff before promising battery life.
- **Local wake:** evaluate ESP-SR supported models, TV false wakes and first-word clipping. No guarantee that “Kit” is a supported phrase.
- **References, not dependencies:** inspect Xiaozhi for board initialization, PiDog Web for interaction ideas. A local Whisper/TTS fallback and a Tiny-Tower gateway are separate experiments. No model-routing changes assumed.
