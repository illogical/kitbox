# Dictation transcription service

Turns dictation audio into text on the KitBox host, using Parakeet TDT 0.6B v2 (English) on the processor. It listens on `127.0.0.1:17121` only, keeps audio and text in memory, and logs neither. The web server is its only intended client; see the [long dictation plan](../../docs/plans/2026-12-27-long-dictation.md).

It is separate from Hermes, which transcribes voice messages with its own model. Hermes running says nothing about this service.

## Install or update

```sh
services/transcribe/install.sh
```

This needs `uv`. It copies the service to `~/.local/share/kitbox-transcribe/`, so changing branches doesn't affect the running copy. It downloads pinned model files (about 650 MB) if they are missing, then enables and restarts the `kitbox-transcribe` user service.

## When it runs

The service is enabled for `default.target`. With lingering on (`loginctl enable-linger`), it starts when the computer boots, without anyone logging in. Without lingering, it starts at login. It restarts after a crash. It uses about 1 GB of memory at rest and a little more while working.

```sh
systemctl --user status kitbox-transcribe
curl http://127.0.0.1:17121/health
journalctl --user -u kitbox-transcribe
systemctl --user disable --now kitbox-transcribe   # stop and keep it off
```

## Interface

- `GET /health` returns `{"ok": true, "model": "…"}`.
- `POST /transcribe` takes a 16 kHz mono 16-bit WAV, at most ten minutes, sent as `audio/wav`. It returns `{"text": "…", "model": "…"}`.

Audio up to 40 seconds goes to the model whole. Longer audio is split at silences first, to limit memory use. Splitting short passages broke sentences at every pause.

## Test

```sh
cd services/transcribe && python3 -B -m unittest test_server
```
