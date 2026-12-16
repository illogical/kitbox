"""Exercise registration, retained state, bridge restart and public privacy offline."""

import json
import os
from pathlib import Path
import select
import subprocess
import sys
import tempfile
import time
import types
import unittest
import urllib.request
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "integrations/hermes"))
from kitbox_observer import register


class Context:
    def __init__(self):
        self.hooks = {}
        self.unload = None

    def register_hook(self, name, callback):
        self.hooks[name] = callback

    def on_unload(self, callback):
        self.unload = callback


def wait_for(predicate, timeout=8):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = predicate()
        if result:
            return result
        time.sleep(.025)
    raise AssertionError("timed out waiting for isolated profile fixture")


class ProfileIntegration(unittest.TestCase):
    def test_registered_tracker_recovers_across_bridge_restart(self):
        with tempfile.TemporaryDirectory(prefix="kitbox-profile-") as directory:
            profile = "/synthetic/profile"
            environment = {key: value for key, value in os.environ.items()
                           if not key.startswith("KITBOX_") and key != "HERMES_HOME"}
            environment.update(KITBOX_LINK_TEST="1", KITBOX_PRESENCE_PROVIDER="profile",
                               KITBOX_OBSERVER_MODE="profile", KITBOX_OBSERVER_SOURCE="gateway",
                               KITBOX_OBSERVER_SOURCES="gateway", KITBOX_OBSERVER_PROFILE=profile,
                               KITBOX_OBSERVER_SOCKET=str(Path(directory) / "observer.sock"),
                               KITBOX_OBSERVER_KEY="ab" * 32, KITBOX_OBSERVER_FEATURES="tools,prompts")
            constants = types.ModuleType("hermes_constants")
            constants.get_process_hermes_home = lambda: profile
            constants.get_hermes_home_override = lambda: profile
            ctx = Context()
            bridge = None
            captured = []

            def start_bridge():
                process = subprocess.Popen(["node", "server.mjs"], cwd=ROOT, env=environment,
                                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                ready, _, _ = select.select([process.stdout], [], [], 5)
                if not ready or process.stdout.readline().strip() != b"http://127.0.0.1:18405/":
                    process.terminate()
                    out, err = process.communicate(timeout=5)
                    raise AssertionError(f"isolated bridge failed: {out!r} {err!r}")
                return process

            def stop_bridge(process):
                process.terminate()
                out, err = process.communicate(timeout=5)
                captured.extend((out, err))
                self.assertEqual(process.returncode, 0)

            def presence():
                with urllib.request.urlopen("http://127.0.0.1:18405/presence", timeout=1) as response:
                    payload = response.read()
                self.assertNotIn(b"PRIVATE", payload)
                return json.loads(payload)

            def current(count):
                snapshot = presence()
                return snapshot if snapshot.get("observedActive") == count else None

            try:
                bridge = start_bridge()
                self.assertEqual(presence()["observerConnection"], "none")
                with patch.dict(os.environ, environment, clear=True), \
                     patch.dict(sys.modules, {"hermes_constants": constants}):
                    register(ctx)
                self.assertIsNotNone(ctx.unload)
                wait_for(lambda: current(0))
                self.assertEqual(presence()["tracking"], "limited")
                start = ctx.hooks["pre_llm_call"]
                end = ctx.hooks["on_session_end"]
                start(session_id="PRIVATE-chat", turn_id="PRIVATE-same", user_message="PRIVATE-text")
                start(session_id="PRIVATE-cron", turn_id="PRIVATE-same", user_message="PRIVATE-text")
                wait_for(lambda: current(2))
                end(session_id="PRIVATE-chat", turn_id="PRIVATE-same", failed=True)
                wait_for(lambda: current(1))
                ctx.hooks["on_tool_start"](session_id="PRIVATE-cron", turn_id="PRIVATE-same",
                                            tool_call_id="PRIVATE-tool", tool_name="search_files",
                                            args="PRIVATE-arguments")
                wait_for(lambda: presence().get("current") == "Searching files")
                elapsed = wait_for(lambda: (value if (value := presence()).get("seconds", 0) >= 1 else None))
                stop_bridge(bridge)
                bridge = None
                ctx.hooks["post_tool_call"](session_id="PRIVATE-cron", turn_id="PRIVATE-same",
                                            tool_call_id="PRIVATE-tool", result="PRIVATE-result")
                bridge = start_bridge()
                restored = wait_for(lambda: current(1))
                self.assertEqual(restored["state"], "working")
                self.assertEqual(restored["tracking"], "limited")
                self.assertGreaterEqual(restored["seconds"], elapsed["seconds"])
                self.assertNotIn("current", restored)
                end(session_id="PRIVATE-cron", turn_id="PRIVATE-same", completed=True)
                wait_for(lambda: presence().get("state") == "finished")
                start(session_id="PRIVATE-cron", turn_id="PRIVATE-old")
                wait_for(lambda: current(1))
                ctx.unload()
                ctx = Context()
                with patch.dict(os.environ, environment, clear=True), \
                     patch.dict(sys.modules, {"hermes_constants": constants}):
                    register(ctx)
                wait_for(lambda: current(0))
                ctx.hooks["on_session_end"](session_id="PRIVATE-cron", turn_id="PRIVATE-old", completed=True)
                self.assertEqual(presence()["state"], "unknown")
                ctx.hooks["pre_llm_call"](session_id="PRIVATE-new", turn_id="PRIVATE-fresh")
                wait_for(lambda: current(1))
            finally:
                if ctx.unload:
                    ctx.unload()
                if bridge:
                    stop_bridge(bridge)
            self.assertNotIn(b"PRIVATE", b"".join(captured))


if __name__ == "__main__":
    unittest.main()
