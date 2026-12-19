// Normalize RMS in decibels, gating low background noise and leaving
// headroom for loud speech. Only the normalized number reaches the canvas.
export function speechLevel(samples: Float32Array): number {
  let power = 0;
  for (const sample of samples) power += sample * sample;
  const db = 10 * Math.log10(power / samples.length);
  return Math.max(0, Math.min(1, (db + 48) / 36));
}

// Called synchronously from the owner's Start gesture. The analyser has no
// playback destination and its samples never leave this disposable input.
export async function openMeter(signal: AbortSignal, onLost: () => void) {
  const context = new AudioContext();
  let stream: MediaStream | undefined;
  function dispose() {
    signal.removeEventListener('abort', dispose);
    for (const track of stream?.getTracks() ?? []) {
      track.removeEventListener('ended', onLost);
      track.stop();
    }
    stream = undefined;
    if (context.state !== 'closed') void context.close().catch(() => {});
  }
  signal.addEventListener('abort', dispose, { once: true });
  try {
    void context.resume().catch(() => { if (!signal.aborted) onLost(); });
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    signal.throwIfAborted();
    const track = stream.getAudioTracks()[0];
    if (!track || track.readyState !== 'live') throw new Error('Missing input');
    track.addEventListener('ended', onLost);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    return {
      dispose, stream, context,
      readLevel() {
        if (!stream || track.muted || context.state !== 'running') return 0;
        analyser.getFloatTimeDomainData(samples);
        return speechLevel(samples);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
