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
from collections import OrderedDict

TOOL_CATEGORIES = {
    "read_file": "file", "search_files": "search", "web_search": "web",
    "web_extract": "web", "terminal": "run", "execute_code": "run",
    "patch": "edit", "write_file": "edit",
}
logger = logging.getLogger(__name__)


def identity(value):
    return (isinstance(value, str) and 0 < len(value) <= 256
            and all(ord(char) >= 32 and ord(char) != 127 for char in value))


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
                logger.debug("KitBox observer stream unavailable; retrying")
            finally:
                with self.lock:
                    self.pending = None
            self.stop.wait(delay)
            delay = min(delay * 2, 2)


class ProfilePublisher(Publisher):
    """Retain bounded observations independently of the socket connection."""

    def __init__(self, path, key, profile, source, clock=time.monotonic):
        super().__init__(path, key, profile, source=source)
        self.version = 3
        self.clock = clock
        self.tracker = secrets.token_hex(16)
        self.revision = 0
        self.turns = {}
        self.prompts = {}
        self.turn_history = OrderedDict()
        self.prompt_history = OrderedDict()

    def remember(self, history, key, limit=4096):
        history[key] = None
        history.move_to_end(key)
        if len(history) > limit:
            history.popitem(last=False)

    def expire(self, now):
        expired = False
        for key, turn in list(self.turns.items()):
            if now - turn["started"] >= 1800:
                del self.turns[key]
                self.remember(self.turn_history, key)
                expired = True
        for key, prompt in list(self.prompts.items()):
            if now - prompt["opened"] >= 300:
                del self.prompts[key]
                self.remember(self.prompt_history, key)
                expired = True
        if expired:
            self.pending = None

    def put(self, event):
        with self.lock:
            now = self.clock()
            self.expire(now)
            kind = event["kind"]
            key = (event["session"], event.get("turn"))
            prompt_key = (event["session"], event.get("id"))
            turn = self.turns.get(key)
            if kind == "turn_start":
                if turn or key in self.turn_history:
                    return
                if len(self.turns) >= 256:
                    self.remember(self.turn_history, key)
                    self.pending = None
                    return
                self.turns[key] = {"started": now, "tools": {}, "history": OrderedDict()}
            elif kind == "turn_end":
                if not turn:
                    self.remember(self.turn_history, key)
                    return
                del self.turns[key]
                self.remember(self.turn_history, key)
            elif kind in ("tool_start", "tool_end"):
                if not turn:
                    return
                tool = event["id"]
                if kind == "tool_start":
                    if tool in turn["tools"] or tool in turn["history"]:
                        return
                    if (len(turn["tools"]) >= 128 or
                            sum(len(item["tools"]) for item in self.turns.values()) >= 512):
                        del self.turns[key]
                        self.remember(self.turn_history, key)
                        self.pending = None
                        return
                    turn["tools"][tool] = event["category"]
                else:
                    if tool not in turn["tools"]:
                        self.remember(turn["history"], tool, 512)
                        return
                    del turn["tools"][tool]
                    self.remember(turn["history"], tool, 512)
            elif kind == "prompt_open":
                if prompt_key in self.prompts or prompt_key in self.prompt_history:
                    return
                if len(self.prompts) >= 128:
                    self.remember(self.prompt_history, prompt_key)
                    self.pending = None
                    return
                card = secrets.token_hex(8)
                while card == "0" * 16:
                    card = secrets.token_hex(8)
                self.prompts[prompt_key] = {"opened": now, "card": card}
                event = {**event, "card": self.prompts[prompt_key]["card"]}
            elif kind == "prompt_settled":
                if prompt_key not in self.prompts:
                    self.remember(self.prompt_history, prompt_key)
                    return
                del self.prompts[prompt_key]
                self.remember(self.prompt_history, prompt_key)
            else:
                return
            self.revision += 1
            if self.pending is not None:
                try:
                    self.pending.put_nowait((now, self.revision, event))
                except queue.Full:
                    self.pending = None

    def stream(self, client):
        epoch = secrets.token_hex(16)
        sequence = 0

        def send(event):
            nonlocal sequence
            frame = dict(v=3, scope=self.scope, source=self.source, tracker=self.tracker,
                         epoch=epoch, seq=sequence, **event)
            encoded = json.dumps(frame, separators=(",", ":")).encode("ascii") + b"\n"
            if len(encoded) > 1024:
                raise OSError("Observer frame exceeds limit")
            client.sendall(encoded)
            sequence += 1

        send({"kind": "hello"})
        if client.recv(1) != b"+":
            return
        pending = queue.Queue(256)
        with self.lock:
            now = self.clock()
            self.expire(now)
            revision = self.revision
            turns = [(key, value["started"], list(value["tools"].items()))
                     for key, value in self.turns.items()]
            prompts = [(key, value["opened"], value["card"]) for key, value in self.prompts.items()]
            self.pending = pending
        send({"kind": "snapshot_begin", "rev": revision, "coverage": "limited"})
        counts = [0, 0, 0]
        for (session, turn), started, tools in turns:
            age = int((now - started) * 1000)
            if not 0 <= age < 1800000:
                return
            send({"kind": "snapshot_turn", "session": session, "turn": turn, "age": age})
            counts[0] += 1
            for tool, category in tools:
                send({"kind": "snapshot_tool", "session": session, "turn": turn,
                      "id": tool, "category": category})
                counts[1] += 1
        for (session, prompt), opened, card in prompts:
            age = int((now - opened) * 1000)
            if not 0 <= age < 300000:
                return
            send({"kind": "snapshot_prompt", "session": session, "id": prompt,
                  "card": card, "age": age})
            counts[2] += 1
        with self.lock:
            if self.pending is not pending:
                return
        send({"kind": "snapshot_end", "rev": revision, "turns": counts[0],
              "tools": counts[1], "prompts": counts[2]})
        while not self.stop.is_set():
            try:
                queued_at, revision, event = pending.get(timeout=1)
            except queue.Empty:
                with self.lock:
                    self.expire(self.clock())
                    if self.pending is not pending:
                        return
                send({"kind": "heartbeat"})
                continue
            with self.lock:
                if self.pending is not pending:
                    return
            age = int((self.clock() - queued_at) * 1000)
            if not 0 <= age < 2000:
                return
            send({"kind": "delta", "rev": revision, "age": age, "event": event})


def install(ctx, publish, key, current_profile, profile, session, features):
    # Record first starts even while disconnected. A repeat for in-flight work
    # after reconnection cannot establish a fresh observation.
    starts = {}
    start_lock = threading.Lock()
    def register_hook(hook, kind):
        def callback(**fields):
            actual_session = fields.get("session_id")
            profile_mode = session is None
            if (not identity(actual_session) or (not profile_mode and actual_session != session)
                    or current_profile() != profile):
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
                    if profile_mode:
                        publish(event)
                        return None
                    with start_lock:
                        if event["turn"] in starts:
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
    mode = os.environ.get("KITBOX_OBSERVER_MODE", "paired")
    source = os.environ.get("KITBOX_OBSERVER_SOURCE", "")
    if not (os.path.isabs(path) and re.fullmatch(r"[0-9a-f]{64}", token)
            and os.path.isabs(profile) and
            ((mode == "paired" and identity(session)) or
             (mode == "profile" and not session and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", source)))):
        logger.warning("KitBox observer configuration is incomplete or conflicting")
        return
    if mode == "profile" and not callable(getattr(ctx, "on_unload", None)):
        logger.warning("KitBox profile observer requires plugin unload support")
        return
    # Compare Hermes' context-local profile path lexically. Configuration must
    # use the exact absolute path Hermes supplies. No filesystem API in hooks.
    publisher = (ProfilePublisher(path, bytes.fromhex(token), profile, source)
                 if mode == "profile" else Publisher(path, bytes.fromhex(token), profile, session))
    features = os.environ.get("KITBOX_OBSERVER_FEATURES", "").split(",")
    process_profile = str(get_process_hermes_home())

    def current_profile():
        return get_hermes_home_override() or os.environ.get("HERMES_HOME") or process_profile

    install(ctx, publisher.put, publisher.key, current_profile, profile,
            None if mode == "profile" else session, features)
    worker = threading.Thread(target=publisher.run, daemon=True, name="kitbox-observer")
    if callable(getattr(ctx, "on_unload", None)):
        def unload():
            publisher.stop.set()
            worker.join(3)
            if worker.is_alive():
                logger.warning("KitBox observer worker did not stop")
        ctx.on_unload(unload)
    worker.start()
