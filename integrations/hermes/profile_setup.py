"""Prepare KitBox's user plugin and launcher settings without contacting Hermes."""

import argparse
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import stat
import sys
import tempfile

NAME = "kitbox-observer"
FILES = ("__init__.py", "plugin.yaml")
PAYLOAD = Path(__file__).with_name("kitbox_observer")


def fail(message):
    raise ValueError(message)


def owned(path, *, directory=False, private=False):
    info = path.lstat()
    kind = stat.S_ISDIR if directory else stat.S_ISREG
    if not kind(info.st_mode) or info.st_uid != os.getuid() or (private and info.st_mode & 0o077):
        fail("Expected an owned, non-symlink path with appropriate permissions")
    return info


def exists(path):
    return path.exists() or path.is_symlink()


def write(path, data, mode=0o600):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as handle:
        temp = Path(handle.name)
        try:
            os.fchmod(handle.fileno(), mode)
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)


def fingerprint(data):
    return hashlib.sha256(data).hexdigest()


def check_runtime(runtime):
    required = {
        "hermes_constants.py": ("def get_hermes_home_override", "def get_process_hermes_home"),
        "hermes_cli/plugins_context.py": ("def on_unload", "def register_hook"),
        "hermes_cli/plugins_discovery.py": ("plugins.enabled", "plugins.disabled", '/ "plugins"'),
        "agent/turn_context.py": ('"pre_llm_call"',),
        "agent/turn_finalizer.py": ('"on_session_end"',),
        "tools/calls.py": ('"on_tool_start"', '"post_tool_call"'),
        "gateway/session_prompt_hooks.py": ('"on_session_prompt"', '"on_session_prompt_settled"'),
    }
    for relative, symbols in required.items():
        file = runtime / relative
        if not file.is_file() or not all(symbol in file.read_text() for symbol in symbols):
            fail(f"Incompatible Hermes source: missing the expected contract in {relative}")


def configure(args, yaml):
    home = args.profile
    config, plugins = home / "config.yaml", home / "plugins"
    target, private = plugins / NAME, home / ".kitbox-observer"
    state_file = private / "setup.json"
    path = private / "events.sock"
    if len(os.fsencode(path)) >= 108 or any(c in str(home) for c in "\r\n"):
        fail("Profile path is too long for the Unix socket or cannot be represented safely")
    config_exists = exists(config)
    if config_exists:
        mode = stat.S_IMODE(owned(config).st_mode)
        original = config.read_bytes()
        doc = yaml.load(original.decode("utf-8"))
    else:
        mode, original, doc = 0o600, b"", None
    if doc is None:
        doc = {}
    if not isinstance(doc, dict):
        fail("Profile config is not a YAML mapping")
    had_section = "plugins" in doc
    section = doc.get("plugins", {})
    if not isinstance(section, dict):
        fail("Profile plugins config is not a mapping")
    had_enabled = "enabled" in section
    enabled, disabled = section.get("enabled", []), section.get("disabled", [])
    for names in (enabled, disabled):
        if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
            fail("Profile plugin allow/deny lists must contain only names")

    def save_config():
        current = config.read_bytes() if exists(config) else None
        if current != (original if config_exists else None):
            fail("Profile config changed during setup; inspect status and retry")
        stream = io.StringIO()
        yaml.dump(doc, stream)
        write(config, stream.getvalue().encode(), mode)

    if exists(plugins):
        owned(plugins, directory=True)
        for sibling in plugins.iterdir():
            if sibling == target or sibling.name.startswith("."):
                continue
            manifest = sibling / "plugin.yaml"
            if sibling.name == "kitbox_observer" or (manifest.is_file() and
                    re.search(r"(?m)^name:\s*['\"]?kitbox-observer['\"]?\s*(?:#.*)?$", manifest.read_text())):
                fail("A different KitBox plugin installation exists in this profile")
    if exists(private):
        owned(private, directory=True, private=True)
        if not exists(state_file):
            fail("Existing KitBox directory has no setup record; inspect it before changing anything")
        owned(state_file, private=True)
        state = json.loads(state_file.read_text())
        if state.get("format") != 1 or state.get("profile") != str(home):
            fail("Unexpected KitBox setup record")
    else:
        state = None
    if exists(target):
        owned(target, directory=True, private=True)
        if not state:
            fail("KitBox plugin directory exists but is not owned by this setup")
        if {p.name for p in target.iterdir()} - {*FILES, "__pycache__"}:
            fail("Unexpected files in the KitBox plugin; preserve them before update/remove")
        for name in FILES:
            file = target / name
            if exists(file):
                owned(file, private=True)
                if fingerprint(file.read_bytes()) not in state["files"].get(name, []):
                    fail("KitBox plugin has local edits; preserve them before update/remove")
    if exists(path) and args.action not in ("check", "status"):
        fail("KitBox socket exists; leave running services alone and inspect ownership separately")
    aliases = {NAME, "kitbox_observer"}
    if state is None and aliases.intersection(enabled):
        fail("Profile already enables an unmanaged KitBox plugin")
    if args.action != "remove" and aliases.intersection(disabled):
        fail("KitBox plugin is explicitly disabled; setup will not override the deny list")

    env_files = ("publisher.env", "bridge.env")
    present = state and target.is_dir() and all((target / name).is_file() for name in FILES)
    key_path = private / "key"
    key = None
    if state and exists(key_path):
        owned(key_path, private=True)
        key = key_path.read_text().strip()
        if not re.fullmatch(r"[a-f0-9]{64}", key):
            fail("Private KitBox key is malformed")
    for name in env_files:
        if exists(private / name):
            owned(private / name, private=True)
            if not state or fingerprint((private / name).read_bytes()) not in state["environments"].get(name, []):
                fail("A KitBox launcher file has local edits; preserve them before update/remove")
    ready = present and key and NAME in enabled and all((private / name).is_file() for name in env_files)
    if args.action in ("status", "check"):
        if args.action == "check":
            check_runtime(args.runtime)
        print("KitBox setup:", "ready" if ready else "incomplete; rerun install or remove" if state else "not installed")
        return
    if args.action == "remove":
        if not state:
            print("KitBox setup: not installed")
            return
        if NAME in enabled:
            enabled.remove(NAME)
            if not enabled and not state["had_enabled"]:
                section.pop("enabled", None)
            if not section and not state["had_section"]:
                doc.pop("plugins", None)
            if not state["had_config"] and state.get("created_config") == fingerprint(original) and not doc:
                if config.read_bytes() != original:
                    fail("Profile config changed during setup; inspect status and retry")
                config.unlink()
            else:
                save_config()
        if exists(target):
            cache = target / "__pycache__"
            if exists(cache):
                owned(cache, directory=True)
                for entry in cache.iterdir():
                    if not re.fullmatch(r"__init__\.cpython-\d+(?:\.opt-\d+)?\.pyc", entry.name):
                        fail("Unexpected file in plugin bytecode cache")
                    owned(entry)
                    entry.unlink()
                cache.rmdir()
            for name in FILES:
                (target / name).unlink(missing_ok=True)
            target.rmdir()
        for name in (*env_files, "key"):
            (private / name).unlink(missing_ok=True)
        if any(p != state_file for p in private.iterdir()):
            fail("Unmanaged files remain; setup record was retained")
        state_file.unlink()
        private.rmdir()
        print("KitBox setup removed")
        return

    check_runtime(args.runtime)
    source = args.source if args.source is not None else state["source"] if state else "gateway"
    features = args.features if args.features is not None else state["features"] if state else ""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", source) or features not in ("", "tools", "prompts", "tools,prompts", "prompts,tools"):
        fail("Use a unique publisher name and optional tools,prompts feature list")
    if args.action == "update" and not state:
        fail("No managed installation to update; use install")
    if not state:
        private.mkdir(mode=0o700)
        state = {"format": 1, "profile": str(home), "had_enabled": had_enabled,
                 "had_section": had_section, "had_config": config_exists}
    payload = {name: (PAYLOAD / name).read_bytes() for name in FILES}
    state.update(source=source, features=features)
    if not key:
        key = secrets.token_hex(32)
    common = {"KITBOX_OBSERVER_PROFILE": str(home), "KITBOX_OBSERVER_SOCKET": str(path),
              "KITBOX_OBSERVER_KEY": key, "KITBOX_SESSION": ""}
    env = {
        "publisher.env": dict(common, KITBOX_OBSERVER_MODE="profile", KITBOX_OBSERVER_SOURCE=source,
                              KITBOX_OBSERVER_FEATURES=features),
        "bridge.env": dict(common, KITBOX_PRESENCE_PROVIDER="profile", KITBOX_OBSERVER_SOURCES=source),
    }
    environments = {name: "".join(f"export {variable}={shlex.quote(value)}\n"
                                  for variable, value in values.items()).encode() for name, values in env.items()}

    def recovery_hashes(directory, files):
        return {name: sorted({fingerprint(data)} | ({fingerprint((directory / name).read_bytes())}
                             if exists(directory / name) else set())) for name, data in files.items()}

    # Keep both versions in the recovery record until every file is published.
    state["files"] = recovery_hashes(target, payload)
    state["environments"] = recovery_hashes(private, environments)
    write(state_file, json.dumps(state).encode())
    plugins.mkdir(mode=0o700, exist_ok=True)
    target.mkdir(mode=0o700, exist_ok=True)
    for name, data in payload.items():
        write(target / name, data)
    if not exists(key_path):
        write(key_path, (key + "\n").encode())
    for name, data in environments.items():
        write(private / name, data)
    if NAME not in enabled:
        section["enabled"] = [*enabled, NAME]
        doc["plugins"] = section
        save_config()
        if not config_exists:
            state["created_config"] = fingerprint(config.read_bytes())
    state["files"] = {name: [fingerprint(data)] for name, data in payload.items()}
    state["environments"] = {name: [fingerprint(data)] for name, data in environments.items()}
    write(state_file, json.dumps(state).encode())
    print("KitBox setup ready; no launcher or service was changed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("check", "status", "install", "update", "remove"))
    parser.add_argument("--profile", required=True, type=Path)
    parser.add_argument("--runtime", type=Path, help="Local compatible Hermes source checkout")
    parser.add_argument("--source")
    parser.add_argument("--features")
    args = parser.parse_args()
    if not args.profile.is_absolute() or args.profile.resolve() != args.profile:
        parser.error("--profile must be an absolute, canonical profile directory")
    if args.action in ("check", "install", "update") and args.runtime is None:
        parser.error("--runtime is required for compatibility checks")
    try:
        from ruamel.yaml import YAML
        from ruamel.yaml.error import YAMLError
    except ImportError:
        parser.exit(1, "Use the Hermes Python environment with its round-trip YAML dependency.\n")
    try:
        owned(args.profile, directory=True)
        fd = os.open(args.profile, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            configure(args, YAML())
        finally:
            os.close(fd)
    except (OSError, ValueError, YAMLError, KeyError) as error:
        message = str(error) if type(error) is ValueError else type(error).__name__
        parser.exit(1, f"KitBox setup stopped: {message}\n")


if __name__ == "__main__":
    main()
