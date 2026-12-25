// A live selfie with the front camera, inside the app: the picture is taken from the camera there
// and then, so a saved photo or a screenshot can't be used. When the camera can't open (no
// permission, no camera, an older phone), it offers the phone's own camera instead.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, X } from 'lucide-react';
import { useBackLayer } from '../backStack';
import { APP_FRAME } from '../appFrame';

const cameraMessage = (error) => {
  const name = String(error?.name || '');
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access is off for Caspian Pal. You can allow it in your phone’s settings, or use the camera app.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No front camera was found. Use the camera app instead.';
  return 'The camera could not start. Use the camera app instead.';
};

/** onCapture(blob): the selfie as a JPEG. onUseCameraApp(): open the phone's camera instead (a tap). */
export default function LiveSelfieCamera({ onCapture, onCancel, onUseCameraApp, hint = 'Your face inside the oval, in good light.' }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState('');
  const [taking, setTaking] = useState(false);
  useBackLayer(true, onCancel);

  useEffect(() => {
    let cancelled = false;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          void video.play().catch(() => {});
        }
      })
      .catch((error) => { if (!cancelled) setProblem(cameraMessage(error)); });
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  const take = () => {
    const video = videoRef.current;
    if (!video || !ready || taking) return;
    setTaking(true);
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      setTaking(false);
      if (blob) onCapture(blob);
      else setProblem('The selfie could not be saved. Try again.');
    }, 'image/jpeg', 0.92);
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Live selfie" data-live-selfie={problem ? 'problem' : ready ? 'ready' : 'starting'} className={`${APP_FRAME} cp-keep-dark z-[160] flex flex-col bg-black text-white`}>
      <div className="safe-top flex items-center justify-between px-4 pb-2 pt-3">
        <p className="text-[15px] font-semibold">Live selfie</p>
        <button type="button" aria-label="Close the camera" onClick={onCancel} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 active:scale-95 cp-hit"><X size={20} /></button>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {!problem && (
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            data-audio-exempt=""
            onLoadedData={() => setReady(true)}
            className="h-full w-full -scale-x-100 object-cover"
          />
        )}
        {!problem && (
          <span aria-hidden className="pointer-events-none absolute left-1/2 top-[44%] h-[58%] w-[64%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-white/70 shadow-[0_0_0_200vmax_rgba(0,0,0,0.35)]" />
        )}
        {problem && (
          <div className="flex h-full flex-col items-center justify-center px-8 text-center">
            <p role="alert" className="text-[15px] leading-relaxed text-white/85">{problem}</p>
            <button type="button" data-live-selfie-fallback="" onClick={onUseCameraApp} className="mt-5 h-12 rounded-full bg-[#2563EB] px-6 text-[15px] font-semibold active:scale-95">Use the camera app</button>
          </div>
        )}
      </div>
      {!problem && (
        <div className="flex flex-col items-center gap-3 px-6 pt-4" style={{ paddingBottom: 'max(1.5rem, var(--cp-safe-bottom))' }}>
          <p className="text-center text-[13px] text-white/75">{hint}</p>
          <button
            type="button"
            aria-label="Take the selfie"
            data-live-selfie-shutter=""
            disabled={!ready || taking}
            onClick={take}
            className="flex h-[68px] w-[68px] items-center justify-center rounded-full border-4 border-white/85 bg-white/15 transition active:scale-90 disabled:opacity-40"
          >
            <Camera size={26} />
          </button>
        </div>
      )}
    </div>,
    document.body
  );
}
