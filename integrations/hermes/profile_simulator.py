"""Run synthetic hooks against an isolated loopback bridge; no Hermes installation."""

import os
from pathlib import Path
import select
import subprocess
import sys
import tempfile
import types
from unittest.mock import patch

from kitbox_observer import register

ROOT = Path(__file__).resolve().parents[2]


class Context:
    def __init__(self):
        self.hooks = {}
        self.unload = None

    def register_hook(self, name, callback):
        self.hooks[name] = callback

    def on_unload(self, callback):
        self.unload = callback


def main():
    bundle = ROOT / "build/kitbox-panel.html"
    inputs = ("firmware/host/panel.template.html", "firmware/host/web.c",
              "firmware/main/panel.c", "firmware/main/panel.h")
    if not bundle.is_file() or any((ROOT / path).stat().st_mtime_ns > bundle.stat().st_mtime_ns for path in inputs):
        raise SystemExit("Build a fresh Panel Lab bundle before starting the simulator")
    with tempfile.TemporaryDirectory(prefix="kitbox-simulator-") as directory:
        profile = "/synthetic/profile"
        environment = {key: value for key, value in os.environ.items()
                       if not key.startswith("KITBOX_") and key != "HERMES_HOME"}
        environment.update(KITBOX_LINK_TEST="1", KITBOX_PROFILE_SIMULATION="1", KITBOX_PRESENCE_PROVIDER="profile",
                           KITBOX_OBSERVER_MODE="profile", KITBOX_OBSERVER_SOURCE="gateway",
                           KITBOX_OBSERVER_SOURCES="gateway", KITBOX_OBSERVER_PROFILE=profile,
                           KITBOX_OBSERVER_SOCKET=str(Path(directory) / "observer.sock"),
                           KITBOX_OBSERVER_KEY=os.urandom(32).hex(),
                           KITBOX_OBSERVER_FEATURES="tools,prompts")
        constants = types.ModuleType("hermes_constants")
        constants.get_process_hermes_home = lambda: profile
        constants.get_hermes_home_override = lambda: profile
        context = Context()
        bridge = None

        def start_bridge():
            process = subprocess.Popen(["node", "server.mjs"], cwd=ROOT, env=environment,
                                       stdout=subprocess.PIPE)
            ready, _, _ = select.select([process.stdout], [], [], 5)
            if not ready or process.stdout.readline().strip() != b"http://127.0.0.1:18405/":
                process.terminate()
                process.wait(timeout=5)
                raise RuntimeError("Could not start isolated bridge on loopback port 18405")
            return process

        def stop_bridge():
            bridge.terminate()
            bridge.wait(timeout=5)
            if bridge.returncode:
                raise RuntimeError("Isolated bridge did not exit cleanly")

        def hook(name, session="sim-cron", **values):
            context.hooks[name](session_id=session, turn_id="sim-turn", **values)

        try:
            bridge = start_bridge()
            with patch.dict(os.environ, environment, clear=True), \
                 patch.dict(sys.modules, {"hermes_constants": constants}):
                register(context)
            if context.unload is None:
                raise RuntimeError("Synthetic observer registration failed")
            print("Isolated simulator: http://127.0.0.1:18405/")
            print("a chat starts; b cron starts; f chat fails; p open two prompts;")
            print("s settle prompts; e cron finishes; r restart bridge; q quit")
            while True:
                try:
                    command = input("> ").strip()
                except EOFError:
                    break
                if command == "q":
                    break
                if command == "a":
                    hook("pre_llm_call", session="sim-chat")
                elif command == "b":
                    hook("pre_llm_call")
                elif command == "f":
                    hook("on_session_end", session="sim-chat", failed=True)
                elif command == "p":
                    hook("on_session_prompt", kind="clarify", prompt_id="sim-prompt-1")
                    hook("on_session_prompt", kind="approval", prompt_id="sim-prompt-2")
                elif command == "s":
                    hook("on_session_prompt_settled", kind="clarify", prompt_id="sim-prompt-1")
                    hook("on_session_prompt_settled", kind="approval", prompt_id="sim-prompt-2")
                elif command == "e":
                    hook("on_session_end", completed=True)
                elif command == "r":
                    stop_bridge()
                    bridge = None
                    bridge = start_bridge()
                    print("Bridge restarted; tracker retained.")
                else:
                    print("Choose a, b, f, p, s, e, r or q.")
        finally:
            if context.unload:
                context.unload()
            if bridge:
                stop_bridge()


if __name__ == "__main__":
    main()
