import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, FlipHorizontal, Mic, Music2, Pause, Play,
  RotateCw, Search, Sparkles, Upload, Volume2, X
} from 'lucide-react';
import { prepareMediaForUpload } from './mediaUploadUtils';

const CLIP_LENGTHS = [5, 15, 30, 60, 90];
const ASPECT_RATIOS = {
  '1:1': 1,
  '4:5': 4 / 5,
  '9:16': 9 / 16,
  '16:9': 16 / 9
};
const FILTERS = {
  Normal: '',
  Vivid: 'saturate(1.3) contrast(1.08)',
  'Golden Hour': 'sepia(.24) saturate(1.2) brightness(1.05)',
  Moody: 'contrast(1.2) saturate(.78) brightness(.92)',
  Vintage: 'sepia(.4) saturate(.78) contrast(.94)',
  'B&W': 'grayscale(1) contrast(1.12)',
  Cyberpunk: 'hue-rotate(285deg) saturate(1.55) contrast(1.1)'
};

const makeFilter = (filter, brightness, contrast, saturation) => {
  const preset = FILTERS[filter] || '';
  return `${preset} brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`.trim();
};

const loadImage = (src) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('Could not read one of the selected photos.'));
  image.src = src;
});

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
  const audioRef = useRef(null);

  useEffect(() => {
    setPlaying(autoPlay);
  }, [autoPlay, src]);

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
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/60 bg-black/60 text-white"
      >
        {playing ? <Volume2 size={17} /> : <Play size={16} fill="currentColor" />}
      </button>
    </span>
  );
}

export default function MediaEditorStudio({
  files = [],
  mode = 'post',
  initialMusic = null,
  initialEdits = {},
  onClose,
  onApply
}) {
  const [tab, setTab] = useState('Music');
  const [search, setSearch] = useState('');
  const [tracks, setTracks] = useState([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [selectedTrack, setSelectedTrack] = useState(initialMusic);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [clipDuration, setClipDuration] = useState(initialMusic?.duration || 15);
  const [musicStart, setMusicStart] = useState(initialMusic?.startSec || 0);
  const [filter, setFilter] = useState(initialEdits.filter || 'Normal');
  const [brightness, setBrightness] = useState(initialEdits.brightness ?? 100);
  const [contrast, setContrast] = useState(initialEdits.contrast ?? 100);
  const [saturation, setSaturation] = useState(initialEdits.saturation ?? 100);
  const [vignette, setVignette] = useState(initialEdits.vignette ?? 0);
  const [aspectRatio, setAspectRatio] = useState(initialEdits.aspectRatio || '1:1');
  const [rotation, setRotation] = useState(initialEdits.rotation || 0);
  const [flipped, setFlipped] = useState(Boolean(initialEdits.flipped));
  const [overlayText, setOverlayText] = useState(initialEdits.overlayText || '');
  const [overlayEmoji, setOverlayEmoji] = useState(initialEdits.overlayEmoji || '');
  const [overlayX, setOverlayX] = useState(initialEdits.overlayPosition?.x ?? 50);
  const [overlayY, setOverlayY] = useState(initialEdits.overlayPosition?.y ?? 75);
  const [font, setFont] = useState(initialEdits.font || 'Arial');
  const [pillBackground, setPillBackground] = useState(initialEdits.pillBackground ?? true);
  const [trimStart, setTrimStart] = useState(initialEdits.trimStart || 0);
  const [trimEnd, setTrimEnd] = useState(initialEdits.trimEnd || 0);
  const [speed, setSpeed] = useState(initialEdits.speed || 1);
  const [originalVolume, setOriginalVolume] = useState(initialEdits.originalVolume ?? 100);
  const [musicVolume, setMusicVolume] = useState(initialEdits.musicVolume ?? 100);
  const [soundEffect, setSoundEffect] = useState(initialEdits.soundEffect || '');
  const [recording, setRecording] = useState(false);
  const [working, setWorking] = useState(false);
  const [previews, setPreviews] = useState([]);

  const audioRef = useRef(null);
  const audioFileRef = useRef(null);
  const videoRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const voiceStreamRef = useRef(null);
  const voiceChunksRef = useRef([]);
  const dragPointerRef = useRef(null);
  const previewUrlsRef = useRef([]);

  const isVideo = files.some((file) => file.type.startsWith('video/'));
  const currentPreview = previews[0] || '';
  const clipSourceLength = selectedTrack?.file
    ? selectedTrack.durationSec || 90
    : selectedTrack ? 30 : 0;
  const maxClipStart = Math.max(0, clipSourceLength - Math.min(clipDuration, clipSourceLength || clipDuration));
  const videoFilter = makeFilter(filter, brightness, contrast, saturation);

  const searchSongs = useCallback(async (term) => {
    if (!term.trim()) {
      setTracks([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    setError('');
    try {
      const params = new URLSearchParams({
        term: term.trim(),
        media: 'music',
        entity: 'song',
        limit: '20'
      });
      const response = await fetch(`https://itunes.apple.com/search?${params.toString()}`);
      if (!response.ok) throw new Error(`Song search failed (${response.status}).`);
      const result = await response.json();
      setTracks((result.results || []).filter((track) => track.previewUrl).map((track) => ({
        title: track.trackName,
        artist: track.artistName,
        cover: track.artworkUrl100?.replace('100x100bb', '300x300bb') || '',
        previewUrl: track.previewUrl,
        durationSec: 30,
        source: 'iTunes'
      })));
    } catch (searchError) {
      setError(`Could not search songs. ${searchError.message}`);
      setTracks([]);
    } finally {
      setSearching(false);
    }
  }, []);

  const chooseTrack = useCallback((track) => {
    setSelectedTrack(track);
    setMusicStart(0);
    setClipDuration((current) => Math.min(current, track.durationSec || 30));
    setPreviewPlaying(true);
    setError('');
  }, []);

  const acceptAudioFile = useCallback((file) => {
    if (!file) return;
    const extension = file.name.split('.').pop()?.toLowerCase();
    const audioType = file.type || ({
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
      wav: 'audio/wav',
      webm: 'audio/webm'
    }[extension] || '');
    if (!['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/webm'].includes(audioType)
      || file.size > 50 * 1024 * 1024) {
      setError('Choose an MP3, M4A, or supported audio file under 50 MB.');
      return;
    }
    const audioFile = file.type ? file : new File([file], file.name, { type: audioType });
    const previewUrl = URL.createObjectURL(audioFile);
    previewUrlsRef.current.push(previewUrl);
    setSelectedTrack({
      title: audioFile.name.replace(/\.[^.]+$/, ''),
      artist: 'My Audio',
      cover: '',
      previewUrl,
      file: audioFile,
      durationSec: 90,
      source: 'upload'
    });
    setMusicStart(0);
    setClipDuration(15);
    setPreviewPlaying(true);
    setError('');
  }, []);

  const toggleVoiceover = useCallback(async () => {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording is not supported on this device or connection.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size) voiceChunksRef.current.push(event.data);
      };
      recorder.onerror = (event) => setError(`Voice recording failed. ${event.error?.message || 'Try again.'}`);
      recorder.onstop = () => {
        const type = recorder.mimeType || 'audio/webm';
        const extension = type.includes('mp4') ? 'm4a' : 'webm';
        const file = new File(voiceChunksRef.current, `voiceover-${Date.now()}.${extension}`, { type });
        acceptAudioFile(file);
        stream.getTracks().forEach((track) => track.stop());
        voiceStreamRef.current = null;
        setRecording(false);
      };
      recorder.start();
      setRecording(true);
      setError('');
    } catch (recordError) {
      setError(`Microphone access failed. ${recordError.message}`);
    }
  }, [acceptAudioFile, recording]);

  const updateOverlayFromPointer = useCallback((event) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    setOverlayX(Math.max(5, Math.min(95, ((event.clientX - bounds.left) / bounds.width) * 100)));
    setOverlayY(Math.max(8, Math.min(92, ((event.clientY - bounds.top) / bounds.height) * 100)));
  }, []);

  const beginOverlayDrag = useCallback((event) => {
    dragPointerRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateOverlayFromPointer(event);
  }, [updateOverlayFromPointer]);

  const playSoundEffect = useCallback((effect) => {
    setSoundEffect(effect);
    try {
      const context = new window.AudioContext();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime;
      const config = {
        Whoosh: { type: 'sawtooth', from: 900, to: 100, duration: 0.5 },
        Pop: { type: 'sine', from: 720, to: 180, duration: 0.16 },
        'Bass Drop': { type: 'sine', from: 150, to: 38, duration: 0.65 },
        Applause: { type: 'triangle', from: 520, to: 780, duration: 0.8 }
      }[effect];
      if (!config) return;
      oscillator.type = config.type;
      oscillator.frequency.setValueAtTime(config.from, start);
      oscillator.frequency.exponentialRampToValueAtTime(config.to, start + config.duration);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + config.duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + config.duration);
      oscillator.onended = () => void context.close();
    } catch (soundError) {
      setError(`Sound effect preview failed. ${soundError.message}`);
    }
  }, []);

  const exportEditedFiles = useCallback(async () => {
    if (isVideo) return files;
    return Promise.all(files.map(async (file) => {
      const sourceUrl = URL.createObjectURL(file);
      try {
        const image = await loadImage(sourceUrl);
        const ratio = ASPECT_RATIOS[aspectRatio];
        let sourceWidth = image.width;
        let sourceHeight = image.height;
        if (image.width / image.height > ratio) sourceWidth = image.height * ratio;
        else sourceHeight = image.width / ratio;
        const sourceX = (image.width - sourceWidth) / 2;
        const sourceY = (image.height - sourceHeight) / 2;
        const baseWidth = 1080;
        const baseHeight = Math.round(baseWidth / ratio);
        const quarterTurn = Math.abs(rotation) % 180 === 90;
        const canvas = document.createElement('canvas');
        canvas.width = quarterTurn ? baseHeight : baseWidth;
        canvas.height = quarterTurn ? baseWidth : baseHeight;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Photo editor canvas is unavailable.');
        context.translate(canvas.width / 2, canvas.height / 2);
        context.rotate((rotation * Math.PI) / 180);
        context.scale(flipped ? -1 : 1, 1);
        context.filter = videoFilter;
        context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, -baseWidth / 2, -baseHeight / 2, baseWidth, baseHeight);
        context.filter = 'none';
        context.setTransform(1, 0, 0, 1, 0, 0);
        if (vignette > 0) {
          const gradient = context.createRadialGradient(
            canvas.width / 2, canvas.height / 2, Math.min(canvas.width, canvas.height) * 0.22,
            canvas.width / 2, canvas.height / 2, Math.max(canvas.width, canvas.height) * 0.72
          );
          gradient.addColorStop(0, 'rgba(0,0,0,0)');
          gradient.addColorStop(1, `rgba(0,0,0,${vignette / 100})`);
          context.fillStyle = gradient;
          context.fillRect(0, 0, canvas.width, canvas.height);
        }
        const label = [overlayText.trim(), overlayEmoji.trim()].filter(Boolean).join(' ');
        if (label) {
          const fontSize = Math.round(canvas.width * 0.045);
          context.font = `700 ${fontSize}px ${font}`;
          context.textAlign = 'center';
          context.textBaseline = 'middle';
          const x = canvas.width * overlayX / 100;
          const y = canvas.height * overlayY / 100;
          const textWidth = context.measureText(label).width;
          if (pillBackground) {
            context.fillStyle = 'rgba(0,0,0,.62)';
            context.beginPath();
            context.roundRect(x - textWidth / 2 - 22, y - fontSize * 0.8, textWidth + 44, fontSize * 1.6, 18);
            context.fill();
          }
          context.fillStyle = '#fff';
          context.fillText(label, x, y);
        }
        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Could not export the edited photo.')), 'image/jpeg', 0.92);
        });
        const basename = file.name.replace(/\.[^.]+$/, '') || 'edited-photo';
        const editedFile = new File([blob], `${basename}-edited.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
        return prepareMediaForUpload(editedFile);
      } finally {
        URL.revokeObjectURL(sourceUrl);
      }
    }));
  }, [aspectRatio, files, flipped, font, isVideo, overlayEmoji, overlayText, overlayX, overlayY, pillBackground, rotation, videoFilter, vignette]);

  const applyEdits = useCallback(async () => {
    setWorking(true);
    setError('');
    try {
      const editedFiles = await exportEditedFiles();
      await onApply({
        files: editedFiles,
        music: selectedTrack ? {
          title: selectedTrack.title,
          artist: selectedTrack.artist,
          cover: selectedTrack.cover || '',
          previewUrl: selectedTrack.previewUrl,
          file: selectedTrack.file || null,
          startSec: Math.round(musicStart),
          duration: clipDuration
        } : null,
        edits: {
          filter, brightness, contrast, saturation, vignette, aspectRatio, rotation, flipped,
          overlayText, overlayEmoji, overlayPosition: { x: overlayX, y: overlayY },
          font, pillBackground, trimStart, trimEnd, speed,
          originalVolume, musicVolume, soundEffect
        }
      });
    } catch (applyError) {
      setError(`Could not apply media edits. ${applyError.message}`);
    } finally {
      setWorking(false);
    }
  }, [
    aspectRatio, clipDuration, exportEditedFiles,
    brightness, contrast, filter, flipped, font, musicStart, musicVolume, onApply, originalVolume,
    overlayEmoji, overlayText, overlayX, overlayY, pillBackground, rotation,
    saturation, selectedTrack, soundEffect, speed, trimEnd, trimStart, vignette
  ]);

  useEffect(() => {
    if (!search.trim()) {
      setTracks([]);
      return undefined;
    }
    const timer = window.setTimeout(() => { void searchSongs(search); }, 250);
    return () => window.clearTimeout(timer);
  }, [search, searchSongs]);

  useEffect(() => {
    if (!initialMusic) return undefined;
    const previewUrl = initialMusic.file
      ? URL.createObjectURL(initialMusic.file)
      : initialMusic.previewUrl;
    if (initialMusic.file && previewUrl) previewUrlsRef.current.push(previewUrl);
    setSelectedTrack({ ...initialMusic, previewUrl });
    return () => {
      if (initialMusic.file && previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [initialMusic]);

  useEffect(() => {
    const urls = files.map((file) => URL.createObjectURL(file));
    previewUrlsRef.current = [...previewUrlsRef.current, ...urls];
    setPreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !selectedTrack) return undefined;
    if (previewPlaying) {
      const start = () => {
        audio.currentTime = Math.max(0, Math.min(musicStart, Math.max(0, audio.duration - 0.1)));
        audio.volume = Math.max(0, Math.min(1, musicVolume / 100));
        void audio.play().catch(() => setPreviewPlaying(false));
      };
      if (audio.readyState >= 1) start();
      else audio.addEventListener('loadedmetadata', start, { once: true });
      return () => audio.removeEventListener('loadedmetadata', start);
    }
    audio.pause();
    return undefined;
  }, [musicStart, musicVolume, previewPlaying, selectedTrack]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = Number(speed);
    video.volume = originalVolume / 100;
  }, [originalVolume, speed]);

  useEffect(() => () => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.ondataavailable = null;
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
    previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  const previewFilter = videoFilter;

  return (
    <div className="fixed inset-0 z-[110] flex flex-col bg-[#08090d] text-white">
      <header className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-4 py-3">
        <button type="button" aria-label="Close media editor" onClick={onClose} className="flex items-center gap-2 text-sm text-zinc-300"><ArrowLeft size={19} />Back</button>
        <h2 className="m-0 text-sm font-bold">Creative Studio · {mode}</h2>
        <button type="button" disabled={working} onClick={() => void applyEdits()} className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold disabled:opacity-50">{working ? 'Exporting…' : 'Done'}</button>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto p-4">
        {files.length > 0 && (
          <div className="mx-auto mb-4 max-w-md">
            <div
              className="relative mx-auto max-h-[42vh] overflow-hidden rounded-xl bg-black"
              style={{ aspectRatio: aspectRatio.replace(':', ' / ') }}
            >
              {isVideo
                ? <video
                    ref={videoRef}
                    src={currentPreview}
                    controls
                    playsInline
                    onLoadedMetadata={(event) => {
                      const duration = event.currentTarget.duration || 0;
                      setTrimEnd((current) => current > 0 ? Math.min(current, duration) : duration);
                    }}
                    onTimeUpdate={(event) => {
                      if (trimEnd > trimStart && event.currentTarget.currentTime >= trimEnd) {
                        event.currentTarget.currentTime = trimStart;
                        event.currentTarget.pause();
                      }
                    }}
                    className="h-full w-full object-contain"
                    style={{ filter: previewFilter }}
                  />
                : currentPreview && <img src={currentPreview} alt="Selected media preview" className="h-full w-full object-contain" style={{ filter: previewFilter }} />}
              {(overlayText || overlayEmoji) && <span
                onPointerDown={beginOverlayDrag}
                onPointerMove={(event) => { if (dragPointerRef.current === event.pointerId) updateOverlayFromPointer(event); }}
                onPointerUp={() => { dragPointerRef.current = null; }}
                className={`absolute max-w-[90%] -translate-x-1/2 -translate-y-1/2 touch-none px-3 py-1.5 text-center text-sm font-bold ${pillBackground ? 'rounded-full bg-black/65' : ''}`}
                style={{ left: `${overlayX}%`, top: `${overlayY}%`, fontFamily: font }}
              >{overlayText} {overlayEmoji}</span>}
              {vignette > 0 && <span className="pointer-events-none absolute inset-0" style={{ boxShadow: `inset 0 0 80px rgba(0,0,0,${vignette / 100})` }} />}
            </div>
            {files.length > 1 && <div className="mt-2 flex gap-2 overflow-x-auto">{previews.map((url, index) => <img key={url} src={url} alt={`Selected photo ${index + 1}`} className="h-14 w-14 shrink-0 rounded-lg object-cover" />)}</div>}
          </div>
        )}

        <nav className="mb-4 grid grid-cols-2 gap-2">
          {['Music', 'Photo / Video'].map((name) => <button key={name} type="button" onClick={() => setTab(name)} className={`rounded-lg py-2.5 text-xs font-semibold ${tab === name ? 'bg-sky-500 text-white' : 'bg-zinc-900 text-zinc-400'}`}>{name}</button>)}
        </nav>

        {tab === 'Music' ? (
          <section className="mx-auto max-w-xl space-y-4">
            <label className="flex h-11 items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3">
              <Search size={16} className="text-zinc-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search songs, artists…" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
              {search && <button type="button" aria-label="Clear song search" onClick={() => setSearch('')}><X size={15} /></button>}
            </label>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => document.getElementById('media-editor-audio')?.click()} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-zinc-900 px-3 py-2.5 text-xs font-semibold"><Upload size={15} />My Audio / Upload MP3</button>
              <button type="button" onClick={() => void toggleVoiceover()} className={`flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold ${recording ? 'bg-rose-600' : 'bg-zinc-900'}`}><Mic size={15} />{recording ? 'Stop voiceover' : 'Record voiceover'}</button>
              <input id="media-editor-audio" ref={audioFileRef} type="file" accept=".mp3,.m4a,audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/webm" className="hidden" onChange={(event) => { acceptAudioFile(event.target.files?.[0]); event.target.value = ''; }} />
            </div>
            {selectedTrack && (
              <div className="rounded-xl border border-sky-500/40 bg-sky-950/30 p-3">
                <div className="flex items-center gap-3">
                  {selectedTrack.cover ? <img src={selectedTrack.cover} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-zinc-800"><Music2 size={19} /></span>}
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{selectedTrack.title}</p><p className="truncate text-xs text-zinc-400">{selectedTrack.artist}</p></div>
                  <button type="button" aria-label={previewPlaying ? 'Pause preview' : 'Play preview'} onClick={() => setPreviewPlaying((value) => !value)} className="rounded-full bg-zinc-800 p-2">{previewPlaying ? <Pause size={17} /> : <Play size={17} />}</button>
                  <button type="button" aria-label="Remove selected track" onClick={() => { setSelectedTrack(null); setPreviewPlaying(false); }} className="text-zinc-500"><X size={17} /></button>
                </div>
                <label className="mt-4 block text-[11px] text-zinc-400">Clip length · {clipDuration}s</label>
                {!selectedTrack.file && <p className="mt-1 text-[10px] text-zinc-500">Apple provides 30-second previews; use My Audio for clips up to 90 seconds.</p>}
                <div className="mt-1 flex flex-wrap gap-2">
                  {CLIP_LENGTHS.map((length) => <button key={length} type="button" disabled={length > clipSourceLength} onClick={() => { setClipDuration(length); setMusicStart((value) => Math.min(value, Math.max(0, clipSourceLength - length))); }} className={`rounded-full px-3 py-1.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-35 ${clipDuration === length ? 'bg-sky-500 text-white' : 'bg-zinc-800 text-zinc-300'}`}>{length}s</button>)}
                </div>
                <label className="mt-4 block text-[11px] text-zinc-400">Drag to choose the starting second · {musicStart.toFixed(1)}s</label>
                <div className="mt-2 flex h-9 items-center gap-[2px] overflow-hidden rounded-md bg-zinc-900 px-2">
                  {Array.from({ length: 48 }, (_, index) => <span key={index} className={`h-3 flex-1 rounded-full ${index / 48 >= musicStart / Math.max(1, clipSourceLength) && index / 48 <= (musicStart + clipDuration) / Math.max(1, clipSourceLength) ? 'bg-sky-400' : 'bg-zinc-700'}`} />)}
                </div>
                <input aria-label="Music clip start time" type="range" min="0" max={maxClipStart} step="0.1" value={Math.min(musicStart, maxClipStart)} onChange={(event) => { setMusicStart(Number(event.target.value)); setPreviewPlaying(false); }} className="mt-2 w-full accent-sky-500" />
                <label className="mt-3 flex items-center justify-between text-[11px] text-zinc-400">Added song / voiceover <span>{musicVolume}%</span></label>
                <input aria-label="Added song volume" type="range" min="0" max="100" value={musicVolume} onChange={(event) => setMusicVolume(Number(event.target.value))} className="w-full accent-sky-500" />
              </div>
            )}
            {searching && <p className="text-center text-xs text-zinc-500">Searching Apple Music previews…</p>}
            {tracks.length > 0 && <div className="max-h-64 divide-y divide-zinc-800 overflow-y-auto rounded-xl border border-zinc-800">
              {tracks.map((track) => <button key={`${track.title}-${track.artist}-${track.previewUrl}`} type="button" onClick={() => chooseTrack(track)} className="flex w-full items-center gap-3 p-2.5 text-left hover:bg-zinc-900">
                <img src={track.cover} alt="" className="h-11 w-11 rounded-md object-cover" />
                <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{track.title}</span><span className="block truncate text-[10px] text-zinc-400">{track.artist}</span></span>
                <span className="rounded-full bg-zinc-800 p-2"><Play size={14} /></span>
              </button>)}
            </div>}
            {!searching && search.trim() && tracks.length === 0 && !error && <p className="text-center text-xs text-zinc-500">No song previews found.</p>}
            {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
          </section>
        ) : (
          <section className="mx-auto max-w-xl space-y-4">
            {!isVideo && <section className="space-y-3 rounded-xl border border-zinc-800 p-3">
              <h3 className="m-0 flex items-center gap-2 text-xs font-bold"><Sparkles size={14} />Photo filters & crop</h3>
              <div className="grid grid-cols-4 gap-2">
                {Object.keys(FILTERS).map((name) => <button key={name} type="button" onClick={() => setFilter(name)} className={`rounded-lg px-2 py-2 text-[10px] ${filter === name ? 'bg-sky-500' : 'bg-zinc-900'}`}>{name}</button>)}
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                {[['Brightness', brightness, setBrightness], ['Contrast', contrast, setContrast], ['Saturation', saturation, setSaturation], ['Vignette', vignette, setVignette]].map(([label, value, setter]) => <label key={label} className="text-[10px] text-zinc-400">{label} · {value}{label === 'Vignette' ? '%' : '%'}<input type="range" min={label === 'Vignette' ? 0 : 50} max={label === 'Vignette' ? 100 : 150} value={value} onChange={(event) => setter(Number(event.target.value))} className="w-full accent-sky-500" /></label>)}
              </div>
              <div className="flex flex-wrap gap-2">
                {Object.keys(ASPECT_RATIOS).map((ratio) => <button key={ratio} type="button" onClick={() => setAspectRatio(ratio)} className={`rounded-md px-3 py-1.5 text-[10px] ${aspectRatio === ratio ? 'bg-sky-500' : 'bg-zinc-800'}`}>{ratio}</button>)}
                <button type="button" onClick={() => setRotation((value) => (value + 90) % 360)} className="flex items-center gap-1 rounded-md bg-zinc-800 px-3 py-1.5 text-[10px]"><RotateCw size={13} />Rotate</button>
                <button type="button" onClick={() => setFlipped((value) => !value)} className="flex items-center gap-1 rounded-md bg-zinc-800 px-3 py-1.5 text-[10px]"><FlipHorizontal size={13} />Flip</button>
              </div>
            </section>}

            {isVideo && <section className="space-y-3 rounded-xl border border-zinc-800 p-3">
              <h3 className="m-0 text-xs font-bold">Video trim & sound</h3>
              <label className="block text-[10px] text-zinc-400">Start · {trimStart.toFixed(1)}s<input type="range" min="0" max={Math.max(trimEnd, 1)} step="0.1" value={trimStart} onChange={(event) => setTrimStart(Math.min(Number(event.target.value), Math.max(0, trimEnd - 0.1)))} className="w-full accent-sky-500" /></label>
              <label className="block text-[10px] text-zinc-400">End · {trimEnd.toFixed(1)}s<input type="range" min={trimStart + 0.1} max={Math.max(trimEnd, 1)} step="0.1" value={trimEnd} onChange={(event) => setTrimEnd(Number(event.target.value))} className="w-full accent-sky-500" /></label>
              <label className="block text-[10px] text-zinc-400">Playback speed
                <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))} className="mt-1 w-full rounded-lg bg-zinc-900 px-3 py-2 text-xs text-white"><option value="0.3">0.3x</option><option value="0.5">0.5x</option><option value="1">1x</option><option value="1.5">1.5x</option><option value="2">2x</option></select>
              </label>
              <label className="block text-[10px] text-zinc-400">Original video audio · {originalVolume}%<input type="range" min="0" max="100" value={originalVolume} onChange={(event) => setOriginalVolume(Number(event.target.value))} className="w-full accent-sky-500" /></label>
              <label className="block text-[10px] text-zinc-400">Video filter<select value={filter} onChange={(event) => setFilter(event.target.value)} className="mt-1 w-full rounded-lg bg-zinc-900 px-3 py-2 text-xs text-white">{Object.keys(FILTERS).map((name) => <option key={name}>{name}</option>)}</select></label>
              <div className="grid grid-cols-4 gap-2">{['Whoosh', 'Pop', 'Bass Drop', 'Applause'].map((name) => <button key={name} type="button" onClick={() => playSoundEffect(name)} className="rounded-md bg-zinc-900 px-2 py-2 text-[10px]">{soundEffect === name ? '▶ ' : ''}{name}</button>)}</div>
            </section>}

            <section className="space-y-3 rounded-xl border border-zinc-800 p-3">
              <h3 className="m-0 text-xs font-bold">Text, lyrics & stickers</h3>
              <input value={overlayText} onChange={(event) => setOverlayText(event.target.value.slice(0, 100))} placeholder="Add text or lyrics" className="w-full rounded-lg bg-zinc-900 px-3 py-2.5 text-xs outline-none" />
              <div className="grid grid-cols-2 gap-2">
                <input value={overlayEmoji} onChange={(event) => setOverlayEmoji(event.target.value.slice(0, 12))} placeholder="Emoji sticker" className="rounded-lg bg-zinc-900 px-3 py-2 text-xs outline-none" />
                <select value={font} onChange={(event) => setFont(event.target.value)} className="rounded-lg bg-zinc-900 px-3 py-2 text-xs"><option value="Arial">Classic</option><option value="Georgia">Serif</option><option value="Impact">Bold</option><option value="cursive">Handwritten</option></select>
              </div>
              <label className="flex items-center gap-2 text-[10px] text-zinc-400"><input type="checkbox" checked={pillBackground} onChange={(event) => setPillBackground(event.target.checked)} />Pill background</label>
              <p className="text-[10px] text-zinc-500">Drag the overlay on the preview to position it.</p>
            </section>
          </section>
        )}
        {isVideo && !selectedTrack && <p className="mx-auto mt-3 max-w-xl text-[10px] text-zinc-500">Trim, speed and filter choices are saved with the Reel and applied during playback. Sound effect previews are synthesized in your browser.</p>}
      </main>
      {selectedTrack && <audio ref={audioRef} src={selectedTrack.previewUrl} onTimeUpdate={(event) => {
        const end = Math.min(event.currentTarget.duration || Infinity, musicStart + clipDuration);
        if (event.currentTarget.currentTime >= end) {
          event.currentTarget.pause();
          setPreviewPlaying(false);
        }
      }} onLoadedMetadata={(event) => {
        const duration = event.currentTarget.duration || 30;
        if (selectedTrack.file) {
          setSelectedTrack((current) => current ? { ...current, durationSec: duration } : current);
          setClipDuration((current) => current <= duration ? current : CLIP_LENGTHS.filter((length) => length <= duration).pop() || Math.max(1, Math.floor(duration)));
        }
      }} className="hidden" />}
      <footer className="flex shrink-0 items-center justify-between border-t border-zinc-800 px-4 py-3 text-[10px] text-zinc-500">
        <span>{files.length} media item{files.length === 1 ? '' : 's'} · Edits are saved with your post</span>
        <button type="button" onClick={onClose} className="rounded-lg bg-zinc-800 px-3 py-2 text-zinc-300">Cancel</button>
      </footer>
    </div>
  );
}
