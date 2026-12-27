"""Prepare private recordings and score transcripts for the dictation accuracy test.

Everything lives in a folder outside this repository:
  recordings/              copied in by the owner, never changed
  prepared/<id>.wav        16 kHz mono copies, made by `prep`
  reference/<id>.txt       what was really said, checked by the owner
  transcripts/<engine>/<id>.txt   one folder per engine, Superwhisper included
  names.txt                optional: one project name per line

Usage: dictation_eval.py prep|score FOLDER
Reads and writes local files only. Installs nothing and sends nothing.
"""
from difflib import SequenceMatcher
from pathlib import Path
import re
import subprocess
import sys

AUDIO = {'.wav', '.m4a', '.mp3', '.flac', '.ogg', '.opus', '.aac', '.caf', '.webm'}
NAMES = ['KitBox', 'Hermes', 'AgentVault', 'VaultKeeper', 'VaultView', 'MemoryAPI', 'LMApi', 'LMEval',
         'OpenViking', 'Omarchy', 'Resn8', 'Plaud']


def words(text, names=NAMES):
    """Lowercase words. A name written as several words ("agent vault") counts as the name."""
    raw = re.findall(r"[a-z0-9]+(?:'[a-z]+)?", text.lower().replace('\u2019', "'"))
    known = {re.sub(r'[^a-z0-9]', '', name.lower()) for name in names}
    out, at = [], 0
    while at < len(raw):
        size = next((n for n in (4, 3, 2) if at + n <= len(raw) and ''.join(raw[at:at + n]) in known), 1)
        out.append(''.join(raw[at:at + size]))
        at += size
    return out


def errors(truth, heard):
    """Fewest word changes, additions and omissions that turn heard into truth."""
    row = list(range(len(heard) + 1))
    for i, word in enumerate(truth, 1):
        last, row[0] = row[0], i
        for j, other in enumerate(heard, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (word != other))
    return row[-1]


def score(truth_text, heard_text, names=NAMES):
    truth, heard = words(truth_text, names), words(heard_text, names)
    said = right = 0
    for name in {re.sub(r'[^a-z0-9]', '', name.lower()) for name in names}:
        said += truth.count(name)
        right += min(truth.count(name), heard.count(name))
    gap = max((b - a - (d - c) for tag, a, b, c, d in SequenceMatcher(None, truth, heard, autojunk=False).get_opcodes()
               if tag in ('delete', 'replace')), default=0)
    return {'words': len(truth), 'errors': errors(truth, heard), 'names_said': said, 'names_right': right, 'longest_gap': max(gap, 0)}


def prep(folder):
    source, target = folder / 'recordings', folder / 'prepared'
    target.mkdir(mode=0o700, exist_ok=True)
    found = sorted(p for p in source.rglob('*') if p.suffix.lower() in AUDIO and not p.name.startswith('.'))
    if not found:
        raise SystemExit(f'No audio found in {source}')
    for file in found:
        name = re.sub(r'[^A-Za-z0-9]+', '-', str(file.relative_to(source).with_suffix(''))).strip('-')
        output = target / f'{name}.wav'
        subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-y', '-i', str(file), '-ac', '1', '-ar', '16000',
                        '-c:a', 'pcm_s16le', str(output)], check=True)
        seconds = (output.stat().st_size - 44) / 32000
        print(f'{name}  {int(seconds // 60)}:{int(seconds % 60):02d}')


def report(folder):
    listed = folder / 'names.txt'
    names = [line.strip() for line in listed.read_text().splitlines() if line.strip()] if listed.is_file() else NAMES
    truths = {p.stem: p.read_text() for p in sorted((folder / 'reference').glob('*.txt'))}
    if not truths:
        raise SystemExit(f'No checked transcripts in {folder / "reference"}')
    print(f'{"engine":24}{"word errors":>12}{"names right":>13}{"longest gap":>13}{"recordings":>12}')
    for engine in sorted(p for p in (folder / 'transcripts').iterdir() if p.is_dir()):
        results = [score(text, (engine / f'{key}.txt').read_text(), names) for key, text in truths.items()
                   if (engine / f'{key}.txt').is_file()]
        if not results:
            continue
        total = {key: sum(r[key] for r in results) for key in results[0]}
        print(f'{engine.name:24}{total["errors"] / max(1, total["words"]):>12.1%}'
              f'{str(total["names_right"]) + "/" + str(total["names_said"]):>13}'
              f'{max(r["longest_gap"] for r in results):>13}{str(len(results)) + "/" + str(len(truths)):>12}')


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('prep', 'score'):
        raise SystemExit(__doc__)
    {'prep': prep, 'score': report}[sys.argv[1]](Path(sys.argv[2]).expanduser())
