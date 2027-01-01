// Record a Reel with the camera inside the app: live preview, switch camera, microphone on or off,
// a countdown and a running timer. The clip stays on the device until the Reel is shared.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, MicOff, SwitchCamera, Timer, X } from 'lucide-react';
import { useBackLayer } from '../backStack';
import { APP_FRAME } from '../appFrame';
import { REEL_MAX_SECONDS, REEL_MIN_SECONDS, formatClock } from './reelsApi';

const FORMATS = ['video/mp4;codecs=avc1,mp4a', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const round = 'flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white transition active:scale-90 disabled:opacity-40';

export default function CameraRecorder({ onDone, onClose, onGallery }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const [facing, setFacing] = useState('user');
  const [mic, setMic] = useState(true);
  const [countdownOn, setCountdownOn] = useState(true);
  const [count, setCount] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [status, setStatus] = useState('starting'); // starting | ready | counting | recording | error
  const [error, setError] = useState('');
  useBackLayer(true, onClose);

  useEffect(() => {
    let live = true;
    const start = async () => {
      setStatus('starting');
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        setError('This device or browser cannot record here. Choose a video from your gallery instead.');
        setStatus('error');
        return;
      }
      try {
        const video = { facingMode: facing, width: { ideal: 720 }, height: { ideal: 1280 } };
        // A device with no microphone can still record a silent clip.
        const stream = await navigator.mediaDevices.getUserMedia({ video, audio: true })
          .catch((first) => { if (first?.name !== 'NotFoundError') throw first; return navigator.mediaDevices.getUserMedia({ video }); });
        if (!live) { stream.getTracks().forEach((track) => track.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
        setError('');
        setStatus('ready');
      } catch (cameraError) {
        if (!live) return;
        setError(cameraError?.name === 'NotAllowedError'
          ? 'Camera and microphone access is off. Allow it in your device settings, then try again.'
          : 'The camera could not start. Another app may be using it.');
        setStatus('error');
      }
    };
    void start();
    return () => {
      live = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [facing]);

  useEffect(() => { streamRef.current?.getAudioTracks().forEach((track) => { track.enabled = mic; }); }, [mic, status]);

  // Leaving while recording throws the clip away.
  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      recorder.stop();
    }
  }, []);

  const begin = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    const mimeType = FORMATS.find((type) => MediaRecorder.isTypeSupported(type));
    // About 33 MB for three minutes, inside the 40 MB limit.
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 1_350_000, audioBitsPerSecond: 96_000 });
    } catch {
      setError('This device cannot record here. Choose a video from your gallery instead.');
      setStatus('error');
      return;
    }
    chunksRef.current = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
    recorder.onstop = () => {
      const type = (recorder.mimeType || mimeType || 'video/webm').split(';')[0];
      const file = new File(chunksRef.current, `reel-${Date.now()}.${type === 'video/mp4' ? 'mp4' : 'webm'}`, { type });
      onDone(file);
    };
    recorderRef.current = recorder;
    recorder.start(1000);
    setSeconds(0);
    setStatus('recording');
  }, [onDone]);

  useEffect(() => {
    if (status !== 'counting') return undefined;
    const timer = window.setTimeout(() => {
      if (count <= 1) begin();
      else setCount(count - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [begin, count, status]);

  useEffect(() => {
    if (status !== 'recording') return undefined;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - started) / 1000;
      setSeconds(elapsed);
      if (elapsed >= REEL_MAX_SECONDS && recorderRef.current?.state === 'recording') recorderRef.current.stop();
    }, 250);
    return () => window.clearInterval(timer);
  }, [status]);

  const press = () => {
    if (status === 'recording') {
      if (seconds >= REEL_MIN_SECONDS) recorderRef.current?.stop();
    } else if (status === 'counting') setStatus('ready');
    else if (countdownOn) { setCount(3); setStatus('counting'); }
    else begin();
  };
  const recording = status === 'recording';
  const short = recording && seconds < REEL_MIN_SECONDS;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Record a video" data-camera-recorder="" className={`cp-keep-dark ${APP_FRAME} z-[120] flex flex-col items-center bg-black text-white`}>
      <div className="relative flex min-h-0 w-full max-w-[520px] flex-1 flex-col">
        <video ref={videoRef} autoPlay muted playsInline data-camera-preview="" className={`absolute inset-0 h-full w-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`} />
        <header className="relative z-10 flex items-center justify-between p-3" style={{ paddingTop: 'max(0.75rem, var(--cp-safe-top))' }}>
          <button type="button" aria-label="Close camera" onClick={onClose} className={round}><X size={22} /></button>
          <span role="timer" data-camera-timer="" className={`rounded-full px-3 py-1.5 text-sm font-bold tabular-nums ${recording ? 'bg-rose-600' : 'bg-black/55'}`}>{formatClock(recording ? seconds : 0)}</span>
          <button type="button" aria-label="Three second countdown" aria-pressed={countdownOn} disabled={recording} onClick={() => setCountdownOn((on) => !on)} className={`${round} ${countdownOn ? 'ring-2 ring-[#2563EB]' : ''}`}><Timer size={20} /></button>
        </header>
        <div className="relative z-10 flex flex-1 items-center justify-center px-6 text-center">
          {status === 'counting' && <p aria-live="assertive" className="m-0 text-8xl font-extrabold tabular-nums drop-shadow-lg">{count}</p>}
          {status === 'starting' && <p role="status" className="m-0 text-sm">Starting the camera…</p>}
          {status === 'error' && (
            <div className="space-y-3">
              <p role="alert" className="m-0 text-sm leading-relaxed">{error}</p>
              <button type="button" onClick={onGallery} className="h-11 rounded-full bg-[#2563EB] px-5 text-sm font-bold text-white">Choose from gallery</button>
            </div>
          )}
        </div>
        <footer className="relative z-10 px-4 pb-4" style={{ paddingBottom: 'max(1rem, var(--cp-safe-bottom))' }}>
          <p className="m-0 mb-2 text-center text-xs font-semibold drop-shadow">{short ? `Keep going: Reels are at least ${REEL_MIN_SECONDS} seconds` : recording ? 'Tap to stop' : 'Up to 3 minutes'}</p>
          <div className="flex items-center justify-around">
            <button type="button" aria-label={mic ? 'Turn microphone off' : 'Turn microphone on'} aria-pressed={!mic} onClick={() => setMic((on) => !on)} className={round}>{mic ? <Mic size={20} /> : <MicOff size={20} />}</button>
            <button type="button" aria-label={recording ? 'Stop recording' : 'Start recording'} data-camera-record="" disabled={status === 'starting' || status === 'error' || short} onClick={press} className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white transition active:scale-95 disabled:opacity-50">
              <span className={recording ? 'h-8 w-8 rounded-lg bg-rose-600' : 'h-16 w-16 rounded-full bg-rose-600'} />
            </button>
            <button type="button" aria-label="Switch camera" disabled={recording || status === 'counting'} onClick={() => setFacing((now) => (now === 'user' ? 'environment' : 'user'))} className={round}><SwitchCamera size={20} /></button>
          </div>
        </footer>
      </div>
    </div>,
    document.querySelector('[data-device-frame]') || document.body
  );
}
