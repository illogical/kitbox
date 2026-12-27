import http.client
import io
import json
import threading
import unittest
import wave

import server


def wav(rate=16000, frames=1600):
    out = io.BytesIO()
    with wave.open(out, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(rate)
        audio.writeframes(b"\0\0" * frames)
    return out.getvalue()


class ServiceTest(unittest.TestCase):
    def setUp(self):
        self.seen = []

        def transcribe(pcm):
            self.seen.append(len(pcm))
            if len(pcm) == 4:
                raise RuntimeError("SYNTHETIC-DETAIL")
            return "fixture words"

        self.server = server.create_server(transcribe, 0)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.port = self.server.server_address[1]

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def call(self, method="POST", path="/transcribe", body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        connection.request(method, path, body=body, headers={"Content-Type": "audio/wav", **(headers or {})})
        response = connection.getresponse()
        result = response.status, json.loads(response.read())
        connection.close()
        return result

    def test_health_and_transcribe(self):
        self.assertEqual(self.call("GET", "/health")[0], 200)
        self.assertEqual(self.call(body=wav()), (200, {"text": "fixture words", "model": server.MODEL}))
        self.assertEqual(self.seen, [3200])

    def test_empty_recording_needs_no_model(self):
        self.assertEqual(self.call(body=wav(frames=0)), (200, {"text": "", "model": server.MODEL}))
        self.assertEqual(self.seen, [])

    def test_refusals(self):
        self.assertEqual(self.call(body=wav(rate=48000))[0], 400)
        self.assertEqual(self.call(body=b"not audio")[0], 400)
        self.assertEqual(self.call(body=wav(), headers={"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(self.call(body=wav(), headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.call("GET", "/health", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.call(body=b"", headers={"Content-Length": str(server.MAX_BYTES + 1)})[0], 413)
        self.assertEqual(self.seen, [])

    def test_failure_hides_detail(self):
        self.assertEqual(self.call(body=wav(frames=2)), (500, {"error": "transcription failed"}))


if __name__ == "__main__":
    unittest.main()
