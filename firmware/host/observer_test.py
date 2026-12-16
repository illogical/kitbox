"""Replay synthetic Hermes hooks through the real bridge, private PTY and LVGL."""

import json
import os
from pathlib import Path
import pty
import select
import signal
import stat
import subprocess
import sys
import tempfile
import termios
import threading
import time
import tty
import urllib.request

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "integrations/hermes"))
from kitbox_observer import Publisher, ProfilePublisher, install, install_profile


class Context:
    def __init__(self):
        self.hooks = {}

    def register_hook(self, name, callback):
        self.hooks[name] = callback


def wait_until(check, timeout=4):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(.025)
    raise AssertionError("timed out waiting for observer fixture")


def replay(directory, master, device):
    path = str(Path(directory) / "events.sock")
    key = bytes.fromhex("ab" * 32)
    profile, session, turn = "/synthetic/profile", "private-session", "private-turn"
    env = dict(os.environ, KITBOX_LINK_TEST="1", KITBOX_PRESENCE_PROVIDER="observer",
               KITBOX_OBSERVER_SOCKET=path, KITBOX_OBSERVER_KEY=key.hex(),
               KITBOX_OBSERVER_PROFILE=profile, KITBOX_SESSION=session, KITBOX_SERIAL=device,
               KITBOX_OBSERVER_PROBE="1")
    publisher = Publisher(path, key, profile, session)
    wrong = Publisher(path, key, "/other/profile", session)
    context = Context()
    install(context, publisher.put, key, lambda: profile, profile, session, ("tools", "prompts"))
    worker = threading.Thread(target=publisher.run)
    restarted = None
    other = threading.Thread(target=wrong.run)

    def hook(name, **fields):
        context.hooks[name](session_id=session, turn_id=turn, **fields)

    url = "http://127.0.0.1:18405/"
    def presence():
        with urllib.request.urlopen(url + "presence", timeout=2) as page:
            snapshot = json.load(page)
        assert set(snapshot) <= {"state", "seconds", "agent", "panel", "current"}
        assert "private-" not in json.dumps(snapshot)
        return snapshot

    def panel(data):
        exe = Path(os.environ["OUT"]) / "panel"
        return subprocess.run([exe], input=data, capture_output=True, check=True, timeout=4)

    def frame(predicate):
        tail = b""
        deadline = time.monotonic() + 4
        while time.monotonic() < deadline:
            os.write(master, b"KB1 READY\nKB3 READY\n")
            if select.select([master], [], [], .25)[0]:
                tail += os.read(master, 1024)
                while b"\n" in tail:
                    line, _, tail = tail.partition(b"\n")
                    if predicate(line):
                        return line + b"\n"
        raise AssertionError("missing expected observer frame")

    server = subprocess.Popen(["node", "server.mjs"], cwd=root, env=env,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    try:
        if server.stdout.readline().decode().strip() != url:
            raise RuntimeError("Could not start the private loopback bridge on port 18405")
        wait_until(lambda: Path(path).exists() and stat.S_IMODE(os.stat(path).st_mode) == 0o600)
        worker.start()
        wait_until(lambda: publisher.pending is not None)
        other.start()
        assert presence()["state"] == "unknown"
        hook("pre_llm_call", user_message="private-prompt")
        hook("on_tool_start", tool_name="search_files", tool_call_id="private-tool", args="private-args")
        working = frame(lambda line: line.startswith(b"KB3 W ") and line.split()[3] == b"S")
        hook("on_session_prompt", kind="clarify", prompt_id="private-clarification", params="private-question")
        attention = frame(lambda line: line.startswith(b"KB3 W ") and line.split()[5] == b"1")
        assert presence()["state"] == "working"
        shown = panel(working + attention + b"frame\n")
        dismissed = panel(working + attention + b"tap\n" + attention + b"frame\n")
        assert b"KB1 SEEN" not in dismissed.stdout
        # Compare title/controls separately from the animated wave.
        assert shown.stderr[268*960:] != dismissed.stderr[268*960:]
        # Local Dismiss leaves the actual observer prompt open.
        assert frame(lambda line: line.startswith(b"KB3 W ")).split()[5] == b"1"
        hook("on_session_prompt_settled", kind="clarify", prompt_id="private-clarification")
        frame(lambda line: line.startswith(b"KB3 W ") and line.split()[5] == b"0")
        hook("post_tool_call", tool_call_id="private-tool", result="private-output", status="error")
        hook("on_session_end", completed=True)
        reply = frame(lambda line: line.startswith(b"KB3 R "))
        assert reply.split()[5] == b"0"
        assert presence()["state"] == "finished"
        assert wrong.pending is None
        publisher.stop.set()
        worker.join(2)
        frame(lambda line: line.startswith(b"KB3 U "))
        assert presence()["state"] == "unknown"
        # Restart the same publisher: its first-start memory must survive reconnect.
        publisher.stop.clear()
        restarted = threading.Thread(target=publisher.run)
        restarted.start()
        wait_until(lambda: publisher.pending is not None)
        hook("pre_llm_call")
        hook("on_session_end", completed=True)
        frame(lambda line: line.startswith(b"KB3 U "))
        assert presence()["state"] == "unknown"
        context.hooks["pre_llm_call"](session_id=session, turn_id="private-next-turn")
        frame(lambda line: line.startswith(b"KB3 W "))
        print("Hermes fixture -> private socket -> bridge -> virtual serial -> LVGL Dismiss and source recovery")
    finally:
        publisher.stop.set()
        wrong.stop.set()
        for thread in (worker, other, restarted):
            if thread is not None and thread.ident is not None:
                thread.join(2)
        if server.poll() is None:
            os.killpg(server.pid, signal.SIGTERM)
        output, errors = server.communicate(timeout=4)
        assert b"private-" not in output + errors
        if server.returncode == 0:
            assert b"prompt_open turn=absent id=present" in output


def profile_replay(directory, master, device):
    path = str(Path(directory) / "profile.sock")
    key, profile = bytes.fromhex("cd" * 32), "/synthetic/profile"
    env = {name: value for name, value in os.environ.items()
           if not name.startswith("KITBOX_") and name != "HERMES_HOME"}
    env.update(KITBOX_LINK_TEST="1", KITBOX_PRESENCE_PROVIDER="profile",
               KITBOX_OBSERVER_SOCKET=path, KITBOX_OBSERVER_KEY=key.hex(),
               KITBOX_OBSERVER_PROFILE=profile, KITBOX_OBSERVER_SOURCES="gateway",
               KITBOX_SERIAL=device)
    publisher = ProfilePublisher(path, key, profile, "gateway")
    context = Context()
    install_profile(context, publisher.put, key, lambda: profile, profile, ("tools", "prompts"))
    worker = threading.Thread(target=publisher.run)
    server = None
    captured = []
    url = "http://127.0.0.1:18405/"

    def start():
        process = subprocess.Popen(["node", "server.mjs"], cwd=root, env=env,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if process.stdout.readline().decode().strip() != url:
            process.terminate()
            process.communicate(timeout=4)
            raise RuntimeError("Could not start the private profile bridge")
        return process

    def stop(process):
        process.terminate()
        out, err = process.communicate(timeout=4)
        captured.extend((out, err))
        assert process.returncode == 0

    def presence():
        with urllib.request.urlopen(url + "presence", timeout=2) as page:
            value = json.load(page)
        assert "PRIVATE" not in json.dumps(value)
        return value

    def frame(check):
        termios.tcflush(master, termios.TCIFLUSH)
        tail = b""
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            os.write(master, b"KB1 READY\nKB3 READY\nKB4 READY\n")
            if select.select([master], [], [], .25)[0]:
                tail += os.read(master, 2048)
                while b"\n" in tail:
                    line, _, tail = tail.partition(b"\n")
                    if check(line.split()):
                        assert b"PRIVATE" not in line
                        return line + b"\n"
        raise AssertionError("missing profile working frame")

    try:
        server = start()
        worker.start()
        wait_until(lambda: presence().get("observedActive") == 0, timeout=8)
        for session in ("PRIVATE-chat", "PRIVATE-cron"):
            context.hooks["pre_llm_call"](session_id=session, turn_id="PRIVATE-same", user_message="PRIVATE-text")
        wait_until(lambda: presence().get("observedActive") == 2, timeout=8)
        before = frame(lambda fields: fields[:4] == [b"KB4", b"A", b"L", b"2"])
        for prompt in ("PRIVATE-one", "PRIVATE-two"):
            context.hooks["on_session_prompt"](session_id="PRIVATE-cron", prompt_id=prompt, kind="clarify")
        attention = frame(lambda fields: fields[:4] == [b"KB4", b"A", b"L", b"2"]
                          and len(fields[-1]) == 34)
        context.hooks["on_session_end"](session_id="PRIVATE-chat", turn_id="PRIVATE-same", failed=True)
        wait_until(lambda: presence().get("observedActive") == 1, timeout=8)
        stop(server)
        server = None
        server = start()
        wait_until(lambda: presence().get("observedActive") == 1, timeout=8)
        restored = frame(lambda fields: fields[:4] == [b"KB4", b"A", b"L", b"1"]
                         and len(fields[-1]) == 34)
        assert restored.split()[-2] == b"0"
        assert attention.split()[-1] == restored.split()[-1]
        panel = Path(os.environ["OUT"]) / "panel"
        rendered = subprocess.run([panel], input=before + attention + b"tap\n" +
                                  restored + b"frame\ntap\nframe\n",
                                  capture_output=True, check=True, timeout=4)
        screen = 480 * 480 * 2
        assert len(rendered.stderr) == screen * 2
        assert rendered.stderr[268 * 960:screen] != rendered.stderr[screen + 268 * 960:]
        assert b"KB1 SEEN" not in rendered.stdout
        assert b"PRIVATE" not in rendered.stdout
        print("Profile fixture -> private socket -> two sessions -> bridge restart -> PTY -> LVGL")
    finally:
        publisher.stop.set()
        if worker.ident is not None:
            worker.join(3)
            assert not worker.is_alive()
        if server:
            stop(server)
        assert b"PRIVATE" not in b"".join(captured)


if __name__ == "__main__":
    master, slave = pty.openpty()
    try:
        tty.setraw(slave)
        device = os.ttyname(slave)
        assert device.startswith("/dev/pts/")
        with tempfile.TemporaryDirectory(prefix="kitbox-replay-") as directory:
            replay(directory, master, device)
            profile_replay(directory, master, device)
    finally:
        os.close(master)
        os.close(slave)
