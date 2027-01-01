// Voice notes for every chat: records from the microphone and, when stopped, hands back the recording
// as a file with a 32-bar waveform (each bar 0.12 to 1) for drawing it in the bubble.

const BARS = 32;

async function waveformFor(blob) {
  const context = new window.AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const samples = decoded.getChannelData(0);
    const size = Math.max(1, Math.floor(samples.length / BARS));
    return Array.from({ length: BARS }, (_, index) => {
      const start = index * size;
      let sum = 0;
      for (let sample = start; sample < Math.min(start + size, samples.length); sample += 1) sum += samples[sample] ** 2;
      return Math.max(0.12, Math.sqrt(sum / size));
    });
  } finally {
    await context.close();
  }
}

/**
 * Starts recording. Resolves to the MediaRecorder (call stop() to finish); `onRecorded(file, waveform)`
 * runs once the recording is ready. Rejects when the device can't record or the microphone is refused.
 */
export async function startVoiceRecording({ onRecorded }) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw Object.assign(new Error('Voice recording is not supported on this device.'), { unsupported: true });
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  let recorder;
  try {
    recorder = new MediaRecorder(stream);
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
  const chunks = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.onstop = () => {
    stream.getTracks().forEach((track) => track.stop());
    // "audio/webm;codecs=opus" is stored as plain "audio/webm", the type storage lists.
    const type = String(recorder.mimeType || '').split(';')[0].trim() || 'audio/webm';
    const blob = new Blob(chunks, { type });
    const extension = type === 'audio/mp4' ? 'm4a' : type === 'audio/ogg' ? 'ogg' : 'webm';
    const file = new File([blob], `voice-note-${Date.now()}.${extension}`, { type });
    void waveformFor(blob)
      .then((waveform) => onRecorded(file, waveform))
      .catch((error) => {
        console.error('Voice note waveform error:', error?.message || error);
        onRecorded(file, []);
      });
  };
  recorder.start();
  return recorder;
}
