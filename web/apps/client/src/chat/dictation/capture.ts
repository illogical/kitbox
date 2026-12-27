// The microphone, open only between Record and Stop.
export interface Capture { stop(): Promise<void> }
export type StartCapture = (onSamples: (samples: Float32Array, rate: number) => void, onLost: () => void) => Promise<Capture>;

const worklet = `registerProcessor('kitbox-dictation', class extends AudioWorkletProcessor {
  constructor() { super(); this.buffer = new Float32Array(2048); this.length = 0;
    this.port.onmessage = () => { this.port.postMessage(this.buffer.slice(0, this.length)); this.length = 0; this.port.postMessage(null); }; }
  process(inputs) {
    const input = inputs[0][0];
    if (input) for (const sample of input) {
      this.buffer[this.length++] = sample;
      if (this.length === this.buffer.length) { this.port.postMessage(this.buffer.slice()); this.length = 0; }
    }
    return true;
  }
});`;

export const microphoneAvailable = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== 'undefined';

export const startMicrophone: StartCapture = async (onSamples, onLost) => {
  // Created before any wait, while the browser still counts this as the owner's tap.
  const context = new AudioContext();
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const url = URL.createObjectURL(new Blob([worklet], { type: 'text/javascript' }));
    try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    await context.resume();
    const node = new AudioWorkletNode(context, 'kitbox-dictation');
    let flushed: (() => void) | undefined;
    let last = Date.now(), over = false;
    node.port.onmessage = event => {
      if (event.data === null) return flushed?.();
      last = Date.now();
      onSamples(event.data as Float32Array, context.sampleRate);
    };
    context.createMediaStreamSource(stream).connect(node);
    node.connect(context.destination); // the node writes no output, so nothing is heard
    const lost = () => { if (!over) { over = true; onLost(); } };
    stream.getAudioTracks()[0]!.addEventListener('ended', lost);
    // A call, a changed microphone or a sleeping device can stop the sound without saying so.
    const watch = setInterval(() => { if (Date.now() - last > 4000) lost(); }, 1000);
    const media = stream;
    return {
      async stop() {
        over = true;
        clearInterval(watch);
        await Promise.race([new Promise<void>(resolve => { flushed = resolve; node.port.postMessage('flush'); }), new Promise<void>(resolve => setTimeout(resolve, 300))]);
        media.getTracks().forEach(track => track.stop());
        await context.close().catch(() => undefined);
      },
    };
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    await context.close().catch(() => undefined);
    throw error;
  }
};
