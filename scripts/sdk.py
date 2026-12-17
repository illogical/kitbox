"""Kit compile-only helper. No hardware actions, implicit pulls or source mounts."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shlex
import subprocess as sp
import tempfile
import shutil

ROOT = Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT / 'development/esp-idf.json').read_text())
IMAGE = CFG['image']


def blob(data):
    return hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest()


def container(work=None, build=False, offline=False):
    args = ['podman', 'run', '--rm', '--pull=never', '--http-proxy=false',
            '--label=project=kitbox', '--cap-drop=all',
            '--security-opt=no-new-privileges', '--pids-limit=512']
    if not build or offline:
        args.append('--network=none')
    if work:
        args += ['-v', f'{work}:/work:rw', '-w', '/work']
    command = ['bash', '-ec', 'idf.py set-target esp32s3 && idf.py build && idf.py size']
    return args + [IMAGE] + (command if build else ['idf.py', '--version'])


def stage():
    cache = Path.home() / '.cache/kitbox'
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    job = Path(tempfile.mkdtemp(dir=cache, prefix='lvgl-'))
    print('Job:', job, flush=True)
    work = job / 'work'
    work.mkdir()
    for name, expected in CFG['blobs'].items():
        path = work / name
        if not path.resolve().is_relative_to(work.resolve()):
            raise SystemExit('Unsafe source path')
        url = f"https://raw.githubusercontent.com/{CFG['repo']}/{CFG['commit']}/{CFG['example']}/{name}"
        data = sp.check_output(['curl', '-q', '-fsS', '--max-time', '30', '--retry', '2', url])
        if blob(data) != expected:
            raise SystemExit('Source mismatch: ' + name)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open('xb') as out:
            out.write(data)
        print('Verified:', name)
    (job / 'inputs.json').write_text(json.dumps(CFG, indent=2))
    return job


def stage_panel(cache=None):
    cache=cache or Path.home()/'.cache/kitbox'
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    job=Path(tempfile.mkdtemp(dir=cache,prefix='panel-'))
    print('Panel job:',job,flush=True)
    source=ROOT/'firmware'
    hashes={}
    for name in ('CMakeLists.txt','sdkconfig.defaults','main/CMakeLists.txt',
                 'main/idf_component.yml','main/main.c','main/panel.c','main/panel.h','main/meter.c','main/meter.h','main/mic_gate.h','main/mic_esp.h','main/mic_esp.c','main/speaker_esp.h','main/speaker_esp.c','main/wifi_esp.c','main/wifi_esp.h','main/wifi_pair.h','main/wifi_sm.h','main/kb_link.h','partitions.csv'):
        src=source/name
        if src.resolve()!=src or not src.is_file():
            raise SystemExit('Invalid panel input: '+name)
        data=src.read_bytes()
        target=job/'work'/name
        target.parent.mkdir(parents=True,exist_ok=True)
        with target.open('xb') as f:
            f.write(data)
        hashes[name]=hashlib.sha256(data).hexdigest()
    for name in ('speaker-demo.wav', 'button-click.wav', 'attention.wav', 'error.wav'):
        data=(ROOT/'sounds'/name).read_bytes()
        with (job/'work/main'/name).open('xb') as f:
            f.write(data)
        hashes['main/'+name]=hashlib.sha256(data).hexdigest()
    (job/'inputs.json').write_text(json.dumps({'image':IMAGE,'sha256':hashes},indent=2))
    return job


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['check', 'stage', 'pull', 'build', 'stage-panel', 'build-panel'], default='check', nargs='?')
    parser.add_argument('--offline-from',type=Path,help='previous verified panel job; stage only locked components')
    options=parser.parse_args()
    action=options.action
    if options.offline_from and action!='build-panel':
        parser.error('--offline-from requires build-panel')
    os.umask(0o077)
    if action == 'stage-panel':
        stage_panel()
        return
    if action == 'stage':
        stage()
        return
    status = sp.check_output(['podman', 'info', '--format', '{{.Host.Security.Rootless}} {{.Host.OS}}/{{.Host.Arch}} {{.Host.ServiceIsRemote}}'], text=True).strip()
    print('Rootless / platform / remote:', status, flush=True)
    if os.geteuid() == 0 or status != f"true {CFG['platform']} false":
        raise SystemExit('Expected local rootless Podman on the pinned platform')
    present = sp.run(['podman', 'image', 'exists', IMAGE]).returncode
    if present not in (0, 1):
        raise SystemExit('Cannot check Podman image store')
    if action == 'check':
        print('Image:', 'absent' if present else 'cached')
        print('Proposed build:', shlex.join(container('JOB/work', build=True)))
        return
    if action == 'pull':
        sp.run(['podman', 'pull', IMAGE], check=True)
    elif present:
        raise SystemExit('Image absent. No automatic download. Review size and authorize pull first.')
    sp.run(['podman', 'image', 'inspect', IMAGE, '--format', '{{.Id}} {{.Architecture}} {{.Size}}'], check=True)
    version = sp.check_output(container(), text=True)
    print(version)
    if CFG['version'] not in version:
        raise SystemExit('Unexpected ESP-IDF version')
    if action == 'pull':
        return
    panel = action == 'build-panel'
    job = stage_panel() if panel else stage()
    work = job / 'work'
    if options.offline_from:
        src=options.offline_from.resolve()
        if src.parent!=(Path.home()/'.cache/kitbox').resolve() or not src.name.startswith('panel-'):
            raise SystemExit('Use an existing local panel job')
        components=src/'work/managed_components'
        lock=src/'work/dependencies.lock'
        if lock.resolve()!=lock or lock.read_bytes()!=(ROOT/'development/locks/panel.lock').read_bytes():
            raise SystemExit('Unexpected component lock')
        if components.resolve()!=components or not components.is_dir() or any(
                p.is_symlink() or not (p.is_file() or p.is_dir()) for p in components.rglob('*')):
            raise SystemExit('Invalid component cache')
        shutil.copytree(components,work/'managed_components',symlinks=True)
        shutil.copyfile(lock,work/'dependencies.lock')
    with (job / 'build.log').open('xb') as log:
        sp.run(container(work, build=True, offline=bool(options.offline_from)), stdout=log, stderr=sp.STDOUT, check=True)
    build = work / 'build'
    if json.loads((build / 'project_description.json').read_text())['target'] != 'esp32s3':
        raise SystemExit('Unexpected build target')
    for file in [work / 'dependencies.lock', build / 'flasher_args.json', build / ('kitbox_panel.bin' if panel else 'lvgl_demo_v9.bin')]:
        if not file.resolve().is_relative_to(work.resolve()) or not file.is_file() or not file.stat().st_size:
            raise SystemExit(f'Invalid artifact: {file}')
        print(file.name, file.stat().st_size, hashlib.sha256(file.read_bytes()).hexdigest())
    print('Compile only. Inspect flash layout before any separate deployment decision.')


if __name__ == '__main__':
    main()
