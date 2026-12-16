"""Passive Hermes hooks. Callbacks only filter and enqueue bounded metadata."""

import hashlib
import hmac
import json
import logging
import os
import queue
import re
import secrets
import socket
import stat
import threading
import time

TOOL_CATEGORIES = {
    "read_file": "file", "search_files": "search", "web_search": "web",
    "web_extract": "web", "terminal": "run", "execute_code": "run",
    "patch": "edit", "write_file": "edit",
}
logger = logging.getLogger(__name__)


def identity(value):
    return isinstance(value, str) and 0 < len(value) <= 256


def digest(key, *parts):
    return hmac.new(key, "\0".join(parts).encode("utf-8", "surrogatepass"), hashlib.sha256).hexdigest()


class Publisher:
    def __init__(self, path, key, profile, session=None, source=None):
        self.path = path
        self.key = key
        self.version = 2 if source is not None else 1
        self.scope = digest(key, "scope", profile) if source is not None else digest(key, "scope", profile, session)
        self.source = digest(key, "source", profile, source) if source is not None else None
        self.lock = threading.Lock()
        self.pending = None
        self.stop = threading.Event()

    def put(self, event):
        with self.lock:
            if self.pending is not None:
                try:
                    self.pending.put_nowait((time.monotonic(), event))
                except queue.Full:
                    self.pending = None  # Worker drops this stream and its backlog.

    def stream(self, client):
        epoch = secrets.token_hex(16)
        sequence = 0

        def send(event):
            nonlocal sequence
            frame = dict(v=self.version, scope=self.scope, epoch=epoch, seq=sequence, **event)
            if self.source is not None:
                frame["source"] = self.source
            client.sendall(json.dumps(frame, separators=(",", ":")).encode("ascii") + b"\n")
            sequence += 1

        send({"kind": "hello"})
        if client.recv(1) != b"+":
            return
        pending = queue.Queue(64)
        with self.lock:
            self.pending = pending
        while not self.stop.is_set():
            try:
                queued_at, event = pending.get(timeout=1)
            except queue.Empty:
                queued_at, event = time.monotonic(), {"kind": "heartbeat"}
            with self.lock:
                if self.pending is not pending:
                    return
            if time.monotonic() - queued_at >= 2:
                return
            send(event)

    def run(self):
        delay = 0.25
        while not self.stop.is_set():
            try:
                directory = os.lstat(os.path.dirname(self.path))
                endpoint = os.lstat(self.path)
                if not (stat.S_ISDIR(directory.st_mode) and directory.st_uid == os.getuid()
                        and stat.S_IMODE(directory.st_mode) == 0o700
                        and stat.S_ISSOCK(endpoint.st_mode) and endpoint.st_uid == os.getuid()
                        and stat.S_IMODE(endpoint.st_mode) == 0o600):
                    raise OSError("KitBox socket is not private")
                with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
                    client.settimeout(0.5)
                    client.connect(self.path)
                    self.stream(client)
            except OSError:
                pass
            finally:
                with self.lock:
                    self.pending = None
            self.stop.wait(delay)
            delay = min(delay * 2, 2)


def install(ctx, publish, key, current_profile, profile, session, features):
    # Record first starts even while disconnected. A repeat for in-flight work
    # after reconnection cannot establish a fresh observation.
    starts = {}
    start_lock = threading.Lock()
    exhausted = False

    def register_hook(hook, kind):
        def callback(**fields):
            nonlocal exhausted
            actual_session = fields.get("session_id")
            profile_mode = session is None
            if (not identity(actual_session) or (not profile_mode and actual_session != session)
                    or current_profile() != profile or exhausted):
                return None
            event = {"kind": kind}
            if profile_mode:
                event["session"] = digest(key, "session", actual_session)
            if kind.startswith("prompt_"):
                prompt = fields.get("prompt_id")
                category = fields.get("kind")
                generation = fields.get("execution_generation")
                if not identity(prompt) or category not in ("approval", "clarify"):
                    return None
                if generation is not None and not (type(generation) is int and 0 <= generation < 2**53):
                    return None
                parts = (actual_session, str(generation), prompt) if profile_mode else (str(generation), prompt)
                event["id"] = digest(key, "prompt", *parts)
            else:
                turn = fields.get("turn_id")
                if not identity(turn):
                    return None
                event["turn"] = digest(key, "turn", *((actual_session, turn) if profile_mode else (turn,)))
                if kind == "turn_start":
                    with start_lock:
                        if event["turn"] in starts or exhausted:
                            return None
                        if profile_mode and len(starts) >= 4096:
                            exhausted = True
                            logger.warning("KitBox observer start history exhausted; restart the observer runtime")
                            publish({"kind": "invalid"})
                            return None
                        starts[event["turn"]] = None
                        if not profile_mode and len(starts) > 256:
                            del starts[next(iter(starts))]
                        publish(event)
                    return None
                if kind == "turn_end":
                    if fields.get("interrupted") is True:
                        event["status"] = "interrupted"
                    elif fields.get("failed") is True:
                        event["status"] = "failed"
                    elif fields.get("completed") is True:
                        event["status"] = "finished"
                    else:
                        event["status"] = "unknown"
                if kind.startswith("tool_"):
                    tool = fields.get("tool_call_id")
                    if not identity(tool):
                        return None
                    event["id"] = digest(key, "tool", *((actual_session, turn, tool) if profile_mode else (tool,)))
                    if kind == "tool_start":
                        name = fields.get("tool_name")
                        event["category"] = TOOL_CATEGORIES.get(name, "generic") if isinstance(name, str) else "generic"
            publish(event)
            return None

        ctx.register_hook(hook, callback)

    register_hook("pre_llm_call", "turn_start")
    register_hook("on_session_end", "turn_end")
    if "tools" in features:
        register_hook("on_tool_start", "tool_start")
        register_hook("post_tool_call", "tool_end")
    if "prompts" in features:
        register_hook("on_session_prompt", "prompt_open")
        register_hook("on_session_prompt_settled", "prompt_settled")


def install_profile(ctx, publish, key, current_profile, profile, features):
    install(ctx, publish, key, current_profile, profile, None, features)


def register(ctx):
    from hermes_constants import get_hermes_home_override, get_process_hermes_home

    path = os.environ.get("KITBOX_OBSERVER_SOCKET", "")
    token = os.environ.get("KITBOX_OBSERVER_KEY", "")
    profile = os.environ.get("KITBOX_OBSERVER_PROFILE", "")
    session = os.environ.get("KITBOX_SESSION", "")
    if not (os.path.isabs(path) and re.fullmatch(r"[0-9a-f]{64}", token)
            and os.path.isabs(profile) and identity(session)):
        return
    # Compare Hermes' context-local profile path lexically. Configuration must
    # use the exact absolute path Hermes supplies. No filesystem API in hooks.
    publisher = Publisher(path, bytes.fromhex(token), profile, session)
    features = os.environ.get("KITBOX_OBSERVER_FEATURES", "").split(",")
    process_profile = str(get_process_hermes_home())

    def current_profile():
        return get_hermes_home_override() or os.environ.get("HERMES_HOME") or process_profile

    install(ctx, publisher.put, publisher.key, current_profile, profile, session, features)
    threading.Thread(target=publisher.run, daemon=True, name="kitbox-observer").start()
