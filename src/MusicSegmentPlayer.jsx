import React, { useEffect, useRef, useState } from 'react';
import { Play, Volume2 } from 'lucide-react';

export function MusicSegmentPlayer({
  src,
  title,
  artist,
  startSec = 0,
  duration = 30,
  volume = 100,
  autoPlay = false,
  className = ''
}) {
  const [playing, setPlaying] = useState(autoPlay);
  const [playbackSource, setPlaybackSource] = useState({ src, autoPlay });
  const audioRef = useRef(null);

  // A new track (or a new autoPlay choice) resets the play state.
  if (playbackSource.src !== src || playbackSource.autoPlay !== autoPlay) {
    setPlaybackSource({ src, autoPlay });
    setPlaying(autoPlay);
  }

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !src || !playing) {
      audio?.pause();
      return undefined;
    }

    let active = true;
    const start = () => {
      const startAt = Math.max(0, Math.min(Number(startSec) || 0, audio.duration || Number(startSec) || 0));
      audio.currentTime = startAt;
      audio.volume = Math.max(0, Math.min(1, Number(volume) / 100));
      void audio.play().catch(() => {
        if (active) setPlaying(false);
      });
    };
    const stopAtSegmentEnd = () => {
      const endAt = Math.min(audio.duration || Infinity, (Number(startSec) || 0) + (Number(duration) || 30));
      if (audio.currentTime >= endAt) {
        audio.pause();
        setPlaying(false);
      }
    };

    if (audio.readyState >= 1) start();
    else audio.addEventListener('loadedmetadata', start, { once: true });
    audio.addEventListener('timeupdate', stopAtSegmentEnd);
    return () => {
      active = false;
      audio.removeEventListener('loadedmetadata', start);
      audio.removeEventListener('timeupdate', stopAtSegmentEnd);
      audio.pause();
    };
  }, [duration, playing, src, startSec, volume]);

  if (!src) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <audio ref={audioRef} src={src} preload="metadata" />
      <button
        type="button"
        aria-label={`${playing ? 'Pause' : 'Play'} ${title || 'music'}${artist ? ` by ${artist}` : ''}`}
        onClick={(event) => {
          event.stopPropagation();
          setPlaying((current) => !current);
        }}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/60 bg-black/60 text-white cp-hit"
      >
        {playing ? <Volume2 size={17} /> : <Play size={16} fill="currentColor" />}
      </button>
    </span>
  );
}
