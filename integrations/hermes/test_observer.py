"""Exercise the registered hook contract without loading or installing Hermes."""

import json
import queue
import threading
import unittest

from kitbox_observer import Publisher, digest, install, install_profile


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

    def test_profile_events_are_scoped_and_correlated(self):
        context = Context()
        events = []
        install_profile(context, events.append, self.publisher.key, lambda: self.profile,
                        self.profile, ("tools", "prompts"))
        start = context.hooks["pre_llm_call"]
        end = context.hooks["on_session_end"]
        opened = context.hooks["on_session_prompt"]
        closed = context.hooks["on_session_prompt_settled"]
        start(session_id="first", turn_id="same", user_message="PRIVATE")
        start(session_id="second", turn_id="same")
        start(session_id="first", turn_id="same")
        end(session_id="first", turn_id="same", completed=True)
        opened(session_id="first", prompt_id="prompt", kind="clarify", params="PRIVATE")
        closed(session_id="first", prompt_id="prompt", kind="clarify", answer="PRIVATE")
        self.assertEqual(len(events), 5)
        self.assertNotEqual(events[0]["session"], events[1]["session"])
        self.assertNotEqual(events[0]["turn"], events[1]["turn"])
        self.assertEqual(events[0]["turn"], events[2]["turn"])
        self.assertEqual(events[3]["id"], events[4]["id"])
        self.assertNotIn("PRIVATE", json.dumps(events))
        self.assertNotIn("first", json.dumps(events))

    def test_profile_publisher_uses_distinct_version_and_source(self):
        publisher = Publisher("/missing/socket", self.publisher.key, self.profile, source="gateway")
        class Wire:
            def sendall(self, data):
                self.hello = json.loads(data)

            def recv(self, size):
                return b"-"

        wire = Wire()
        publisher.stream(wire)
        self.assertEqual(wire.hello["v"], 2)
        self.assertEqual(wire.hello["scope"], digest(publisher.key, "scope", self.profile))
        self.assertEqual(wire.hello["source"], digest(publisher.key, "source", self.profile, "gateway"))
        self.assertEqual(wire.hello["kind"], "hello")
        self.assertNotIn("gateway", json.dumps(wire.hello))


if __name__ == "__main__":
    unittest.main()
