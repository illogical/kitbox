#!/usr/bin/env bash
# Installs or updates the transcription service for this user and starts it at boot.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
home=$HOME/.local/share/kitbox-transcribe
unit=$HOME/.config/systemd/user/kitbox-transcribe.service

install -d -m 700 "$home" "$home/models"
[ -x "$home/venv/bin/python" ] || uv venv --python 3.12 "$home/venv"
uv pip install --python "$home/venv/bin/python" -r "$here/requirements.txt"

# Pinned revisions; files already present are not downloaded again.
"$home/venv/bin/python" -I - "$home/models" <<'PY'
import sys
from pathlib import Path
from huggingface_hub import snapshot_download
models = Path(sys.argv[1])
for name, repo, revision, files in (
    ("parakeet", "istupakov/parakeet-tdt-0.6b-v2-onnx", "13288b36e8b7a7e90d46f10cae60d9c5ec7b1d45",
     ["config.json", "vocab.txt", "encoder-model.int8.onnx", "decoder_joint-model.int8.onnx"]),
    ("silero", "istupakov/silero-vad-onnx", "4eb445749f1adca3812a6a971e870c7d344d733d",
     ["config.json", "silero_vad.onnx"]),
):
    if not all((models / name / file).is_file() for file in files):
        snapshot_download(repo, revision=revision, allow_patterns=files, local_dir=models / name)
PY

install -m 600 "$here/server.py" "$home/server.py"
install -D -m 644 "$here/kitbox-transcribe.service" "$unit"
systemctl --user daemon-reload
systemctl --user enable kitbox-transcribe.service
systemctl --user restart kitbox-transcribe.service
loginctl show-user "$USER" -p Linger | grep -q '=yes' ||
  echo "Note: without 'loginctl enable-linger' the service starts at login, not at boot."
