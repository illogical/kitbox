"""Loopback transcription service for KitBox dictation (Parakeet TDT 0.6B v2 on the CPU).

GET  /health      -> {"ok": true, "model": ...}
POST /transcribe  -> {"text": ...}; body is a 16 kHz mono 16-bit WAV sent as audio/wav.

Audio and text are held in memory only and are never logged.
"""
import argparse
import io
import json
import sys
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MODEL = "parakeet-tdt-0.6b-v2"
RATE = 16000
MAX_BYTES = RATE * 2 * 600 + 4096  # ten minutes; dictation sends passages of about 30 seconds


def read_wav(data):
    """Return the PCM bytes, or raise ValueError for anything but 16 kHz mono 16-bit."""
    try:
        with wave.open(io.BytesIO(data)) as audio:
            if (audio.getframerate(), audio.getnchannels(), audio.getsampwidth()) != (RATE, 1, 2):
                raise ValueError("expected 16 kHz mono 16-bit")
            return audio.readframes(audio.getnframes())
    except (wave.Error, EOFError) as error:
        raise ValueError("not a WAV file") from error


def create_server(transcribe, port):
    """`transcribe(pcm_bytes) -> str` runs one at a time."""
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        timeout = 30

        def reply(self, status, body):
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def local_host(self):
            # Refuses a web page that reaches this port through a name of its own (DNS rebinding).
            port = self.server.server_address[1]
            return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

        def do_GET(self):
            if not self.local_host():
                return self.reply(403, {"error": "forbidden host"})
            if self.path != "/health":
                return self.reply(404, {"error": "not found"})
            self.reply(200, {"ok": True, "model": MODEL})

        def do_POST(self):
            if not self.local_host():
                return self.reply(403, {"error": "forbidden host"})
            if self.path != "/transcribe":
                return self.reply(404, {"error": "not found"})
            # A browser cannot send this type to another origin without a preflight, which is never granted.
            if self.headers.get("Content-Type") != "audio/wav":
                return self.reply(415, {"error": "send audio/wav"})
            try:
                length = int(self.headers.get("Content-Length", ""))
            except ValueError:
                return self.reply(411, {"error": "length required"})
            if not 0 < length <= MAX_BYTES:
                return self.reply(413, {"error": "audio too large or empty"})
            try:
                pcm = read_wav(self.rfile.read(length))
            except ValueError as error:
                return self.reply(400, {"error": str(error)})
            try:
                with lock:
                    text = transcribe(pcm) if pcm else ""
            except Exception as error:  # the type only: a message could quote the audio or text
                print(f"transcription failed: {type(error).__name__}", file=sys.stderr, flush=True)
                return self.reply(500, {"error": "transcription failed"})
            self.reply(200, {"text": text, "model": MODEL})

        def log_message(self, *args):
            pass

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def load_parakeet(models, threads):
    import numpy
    import onnx_asr
    import onnxruntime

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = threads
    # Without the arena, memory used for one long recording is handed back afterwards.
    options.enable_cpu_mem_arena = False
    settings = {"sess_options": options, "providers": ["CPUExecutionProvider"]}
    vad = onnx_asr.load_vad("silero", models / "silero", **settings)
    model = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v2", models / "parakeet", quantization="int8", **settings)
    # A dictation passage goes in whole: splitting it at every short silence breaks sentences. Longer audio
    # is split so memory stays bounded.
    split = model.with_vad(vad)

    def transcribe(pcm):
        samples = numpy.frombuffer(pcm, dtype="<i2").astype(numpy.float32) / 32768
        if len(samples) <= 40 * RATE:
            return model.recognize(samples, sample_rate=RATE).strip()
        return " ".join(part.text.strip() for part in split.recognize(samples, sample_rate=RATE) if part.text.strip())

    return transcribe


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--port", type=int, default=17121)
    parser.add_argument("--threads", type=int, default=8)
    args = parser.parse_args()
    server = create_server(load_parakeet(args.models, args.threads), args.port)
    print(f"ready on 127.0.0.1:{args.port} ({MODEL})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
