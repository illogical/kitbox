"""Exercise the registered hook contract without loading or installing Hermes."""

import json
import queue
import threading
import unittest

from kitbox_observer import Publisher, install


class Context:
    def __init__(self):
        self.hooks = {}

    def register_hook(self, name, callback):
        self.hooks[name] = callback


class ObserverTest(unittest.TestCase):
    def setUp(self):
        self.ctx = Context()
        self.events = []
        self.profile = "/test/profile"
        self.publisher = Publisher("/missing/socket", b"a" * 32, self.profile, "test-session")
        install(self.ctx, self.events.append, self.publisher.key, lambda: self.profile,
                self.profile, "test-session", ("tools", "prompts"))

    def hook(self, name, **fields):
        return self.ctx.hooks[name](**{"session_id": "test-session", "turn_id": "private-turn", **fields})

    def test_metadata_only_and_correct_pairing(self):
        self.assertIsNone(self.hook("pre_llm_call", user_message="PRIVATE_USER", conversation_history=["PRIVATE"]))
        self.hook("pre_llm_call")
        self.hook("pre_llm_call", turn_id="")
        self.hook("pre_llm_call", session_id="another-session")
        self.profile = "/other/profile"
        self.hook("pre_llm_call", turn_id="other-turn")
        self.profile = "/test/profile"
        self.hook("on_tool_start", tool_call_id="call-1", tool_name="search_files", args="PRIVATE_ARGS")
        self.hook("on_tool_start", tool_call_id="", tool_name="terminal")
        self.hook("post_tool_call", tool_call_id="call-1", result="PRIVATE_RESULT", error_message="PRIVATE")
        self.hook("on_session_prompt", kind="secret", prompt_id="s-1")
        self.hook("on_session_prompt", kind="clarify", prompt_id="p-1", params="PRIVATE_PARAMS")
        self.hook("on_session_prompt_settled", kind="clarify", prompt_id="p-1", reason="PRIVATE_REASON")
        self.hook("on_session_end", completed=True, failed=False, interrupted=False)
        self.assertEqual([e["kind"] for e in self.events],
                         ["turn_start", "tool_start", "tool_end", "prompt_open", "prompt_settled", "turn_end"])
        self.assertEqual(self.events[1]["id"], self.events[2]["id"])
        self.assertEqual(self.events[3]["id"], self.events[4]["id"])
        self.assertEqual(self.events[-1]["status"], "finished")
        for raw in ("PRIVATE", "private-turn", "call-1", "p-1", "test-session", "search_files"):
            self.assertNotIn(raw, json.dumps(self.events))

    def test_overflow_discards_stream_and_does_not_wait_for_socket(self):
        self.publisher.pending = queue.Queue(1)
        self.publisher.put({"kind": "heartbeat"})
        self.publisher.put({"kind": "heartbeat"})
        self.assertIsNone(self.publisher.pending)
        worker = threading.Thread(target=self.publisher.run)
        worker.start()
        self.publisher.stop.set()
        worker.join(2)
        self.assertFalse(worker.is_alive())

    def test_wire_framing(self):
        self.hook("pre_llm_call", user_message="PRIVATE")
        class Wire:
            def __init__(self):
                self.frames = []

            def sendall(self, data):
                self.frames.append(data)
                if len(self.frames) == 2:
                    publisher.stop.set()

            def recv(self, size):
                self.assert_size = size
                return b"+"

        publisher = self.publisher
        wire = Wire()
        worker = threading.Thread(target=publisher.stream, args=(wire,))
        worker.start()
        # Wait briefly for the publisher to arm the queue after the handshake.
        for _ in range(100):
            if publisher.pending is not None:
                break
            worker.join(.005)
        self.assertIsNotNone(publisher.pending)
        publisher.put(self.events[0])
        worker.join(2)
        self.assertFalse(worker.is_alive())
        hello, event = map(json.loads, wire.frames)
        self.assertEqual(wire.assert_size, 1)
        self.assertEqual((hello["v"], hello["seq"], hello["kind"]), (1, 0, "hello"))
        self.assertNotIn(b"PRIVATE", wire.frames[1])
        self.assertEqual((event["seq"], event["epoch"], event["scope"]),
                         (1, hello["epoch"], hello["scope"]))
        self.assertEqual(event["kind"], "turn_start")


if __name__ == "__main__":
    unittest.main()
