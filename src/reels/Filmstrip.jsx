// Frames of the chosen video in a row: the selected part is lit, a tap on a frame sets the cover.
import React, { useEffect, useState } from 'react';

const COUNT = 10;

export default function Filmstrip({ src, length, trim, coverAt, onCover }) {
  const [frames, setFrames] = useState([]);
  useEffect(() => {
    if (!src || !length) return undefined;
    let live = true;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const canvas = document.createElement('canvas');
    canvas.width = 72;
    canvas.height = 128;
    const seek = (time) => new Promise((resolve) => {
      const done = () => { window.clearTimeout(timer); video.removeEventListener('seeked', done); resolve(); };
      const timer = window.setTimeout(done, 2000);
      video.addEventListener('seeked', done);
      video.currentTime = time;
    });
    const run = async () => {
      await new Promise((resolve) => { video.onloadeddata = resolve; video.onerror = resolve; video.src = src; });
      const context = canvas.getContext('2d');
      const found = [];
      for (let index = 0; index < COUNT && live && video.videoWidth; index += 1) {
        const at = ((index + 0.5) / COUNT) * length;
        await seek(at);
        const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        context.drawImage(video, (canvas.width - video.videoWidth * scale) / 2, (canvas.height - video.videoHeight * scale) / 2, video.videoWidth * scale, video.videoHeight * scale);
        found.push({ at, url: canvas.toDataURL('image/jpeg', 0.6) });
        if (live) setFrames([...found]);
      }
    };
    void run();
    return () => { live = false; video.removeAttribute('src'); video.load(); };
  }, [src, length]);

  const percent = (time) => (length ? (time / length) * 100 : 0);
  return (
    <div data-filmstrip="" className="relative flex h-16 w-full overflow-hidden rounded-lg bg-black" role="group" aria-label="Video frames">
      {frames.map((frame, index) => (
        <button key={frame.at} type="button" aria-label={`Use frame ${index + 1} as the cover`} disabled={frame.at < trim.start || frame.at > trim.end} onClick={() => onCover(frame.at)} className="h-full min-w-0 flex-1">
          <img src={frame.url} alt="" className="h-full w-full object-cover" />
        </button>
      ))}
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 bg-black/70" style={{ width: `${percent(trim.start)}%` }} />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 bg-black/70" style={{ width: `${Math.max(0, 100 - percent(trim.end))}%` }} />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 rounded-lg border-2 border-[#2563EB]" style={{ left: `${percent(trim.start)}%`, width: `${Math.max(0, percent(trim.end) - percent(trim.start))}%` }} />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 bg-white" style={{ left: `${percent(coverAt)}%` }} />
    </div>
  );
}
