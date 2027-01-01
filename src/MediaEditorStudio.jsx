import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, FlipHorizontal, Mic, Music2, Pause, Play,
  RotateCw, Search, Upload, X
} from 'lucide-react';
import { prepareMediaForUpload } from './mediaUploadUtils';
import { userError, deviceError } from './userMessages';
import { APP_FRAME } from './appFrame';
import { ASPECTS, renderPhoto } from './create/photoRender';
import { useWideLayout } from './desktop/wide';
import { useBackLayer } from './backStack';

const CLIP_LENGTHS = [5, 15, 30, 60, 90];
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

export { MusicSegmentPlayer } from './MusicSegmentPlayer';

export default function MediaEditorStudio({
  files = [],
  mode = 'post',
  initialMusic = null,
  initialEdits = {},
  onClose,
  onApply
}) {
  const [tab, setTab] = useState('Crop & Adjust');
  const wide = useWideLayout();
  const [shown, setShown] = useState(0);
  const [zoom, setZoom] = useState(initialEdits.zoom || 1);
  const [offset, setOffset] = useState(initialEdits.offset || { x: 0, y: 0 });
  const canvasRef = useRef(null);
  const panRef = useRef(null);
  const [image, setImage] = useState(null);
  useBackLayer(true, onClose);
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
  const [aspectRatio, setAspectRatio] = useState(ASPECTS.includes(initialEdits.aspectRatio) ? initialEdits.aspectRatio : 'Original');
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
  const openRef = useRef(true);
  useEffect(() => {
    openRef.current = true;
    return () => { openRef.current = false; };
  }, []);
  const voiceChunksRef = useRef([]);
  const dragPointerRef = useRef(null);
  const previewUrlsRef = useRef([]);

  const isVideo = files.some((file) => file.type.startsWith('video/'));
  const currentPreview = previews[Math.min(shown, previews.length - 1)] || '';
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
      setError(userError(`Could not search songs.`, searchError));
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
      // The editor closed while the permission question was open: let the microphone go.
      if (!openRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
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
      setError(deviceError('Microphone', recordError));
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
    return Promise.all(files.map(async (edited) => {
      // Edits always start again from the photo as it was chosen.
      const file = edited.original || edited;
      const sourceUrl = URL.createObjectURL(file);
      try {
        const source = await loadImage(sourceUrl);
        const canvas = document.createElement('canvas');
        const context = renderPhoto(canvas, source, { aspect: aspectRatio, rotation, flipped, zoom, offset, filter: videoFilter, vignette });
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
        const ready = await prepareMediaForUpload(editedFile);
        ready.original = file;
        return ready;
      } finally {
        URL.revokeObjectURL(sourceUrl);
      }
    }));
  }, [aspectRatio, files, flipped, font, isVideo, offset, overlayEmoji, overlayText, overlayX, overlayY, pillBackground, rotation, videoFilter, vignette, zoom]);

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
          filter, brightness, contrast, saturation, vignette, aspectRatio, rotation, flipped, zoom, offset,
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
    saturation, selectedTrack, soundEffect, speed, trimEnd, trimStart, vignette, zoom, offset
  ]);

  // Clearing the song search clears its results.
  if (!search.trim() && tracks.length > 0) setTracks([]);

  useEffect(() => {
    if (!search.trim()) return undefined;
    const timer = window.setTimeout(() => { void searchSongs(search); }, 250);
    return () => window.clearTimeout(timer);
  }, [search, searchSongs]);

  useEffect(() => {
    if (!initialMusic) return undefined;
    const previewUrl = initialMusic.file
      ? URL.createObjectURL(initialMusic.file)
      : initialMusic.previewUrl;
    if (initialMusic.file && previewUrl) previewUrlsRef.current.push(previewUrl);
    // oxlint-disable-next-line react/set-state-in-effect -- the object URL is created and revoked by this effect.
    setSelectedTrack({ ...initialMusic, previewUrl });
    return () => {
      if (initialMusic.file && previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [initialMusic]);

  useEffect(() => {
    const urls = files.map((file) => URL.createObjectURL(file.original || file));
    previewUrlsRef.current = [...previewUrlsRef.current, ...urls];
    // oxlint-disable-next-line react/set-state-in-effect -- the object URLs are created and revoked by this effect.
    setPreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);

  useEffect(() => {
    if (isVideo || !currentPreview) return undefined;
    let live = true;
    void loadImage(currentPreview).then((loaded) => { if (live) setImage(loaded); }).catch((loadError) => { if (live) setError(loadError.message); });
    return () => { live = false; };
  }, [currentPreview, isVideo]);
  useEffect(() => {
    if (!image || !canvasRef.current) return;
    renderPhoto(canvasRef.current, image, { aspect: aspectRatio, rotation, flipped, zoom, offset, filter: videoFilter, vignette }, 1000);
  }, [aspectRatio, flipped, image, offset, rotation, videoFilter, vignette, zoom, wide]);

  // Dragging a zoomed photo moves the crop.
  const pan = (event) => {
    const from = panRef.current;
    if (!from || zoom <= 1) return;
    const box = event.currentTarget.getBoundingClientRect();
    const within = (value) => Math.min(1, Math.max(-1, value));
    let dx = -(event.clientX - from.x) / box.width;
    let dy = -(event.clientY - from.y) / box.height;
    if (flipped) dx = -dx;
    const turn = ((rotation % 360) + 360) % 360;
    if (turn === 90) [dx, dy] = [dy, -dx];
    else if (turn === 180) [dx, dy] = [-dx, -dy];
    else if (turn === 270) [dx, dy] = [-dy, dx];
    setOffset({ x: within(from.offset.x + (dx * 2) / (zoom - 1)), y: within(from.offset.y + (dy * 2) / (zoom - 1)) });
  };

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
    <div data-media-studio="" className={`cp-keep-dark ${APP_FRAME} z-[110] flex flex-col bg-cp-bg text-white`}>
      <header className="safe-top-header flex shrink-0 items-center justify-between border-b border-zinc-800 bg-black px-4 pb-3">
        <button type="button" aria-label="Close media editor" onClick={onClose} className="flex items-center gap-2 text-sm text-zinc-300"><ArrowLeft size={19} />Back</button>
        <h2 className="m-0 text-sm font-bold">{mode === 'story' ? 'Edit story' : 'Edit photos'}</h2>
        <button type="button" disabled={working} onClick={() => void applyEdits()} className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-bold disabled:opacity-50 cp-hit">{working ? 'Exporting…' : 'Done'}</button>
      </header>

      <main data-editor-columns="" className={wide ? 'grid min-h-0 flex-1 grid-cols-[minmax(0,65fr)_minmax(0,35fr)]' : 'flex min-h-0 flex-1 flex-col'}>
        <div data-editor-stage="" className={`flex min-h-0 min-w-0 flex-col items-center justify-center gap-3 bg-black p-3 ${wide ? '' : 'h-[46%] shrink-0'}`}>
          <div className="flex min-h-0 w-full flex-1 items-center justify-center">
            <div className="relative flex min-h-0 max-w-full items-center justify-center">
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
                    className={wide ? 'max-h-[calc(100vh-270px)] max-w-full' : 'max-h-[36vh] max-w-full'}
                    style={{ filter: previewFilter }}
                  />
                : <canvas
                    ref={canvasRef}
                    role="img"
                    aria-label="Selected media preview"
                    data-editor-canvas=""
                    onPointerDown={(event) => { event.currentTarget.setPointerCapture?.(event.pointerId); panRef.current = { x: event.clientX, y: event.clientY, offset }; }}
                    onPointerMove={pan}
                    onPointerUp={() => { panRef.current = null; }}
                    onPointerCancel={() => { panRef.current = null; }}
                    className={`block h-auto w-auto rounded-lg ${wide ? 'max-h-[calc(100vh-270px)]' : 'max-h-[36vh]'} max-w-full ${zoom > 1 ? 'cursor-grab touch-none' : ''}`}
                  />}
              {(overlayText || overlayEmoji) && <span
                onPointerDown={beginOverlayDrag}
                onPointerMove={(event) => { if (dragPointerRef.current === event.pointerId) updateOverlayFromPointer(event); }}
                onPointerUp={() => { dragPointerRef.current = null; }}
                className={`absolute max-w-[90%] -translate-x-1/2 -translate-y-1/2 touch-none px-3 py-1.5 text-center text-sm font-bold ${pillBackground ? 'rounded-full bg-black/65' : ''}`}
                style={{ left: `${overlayX}%`, top: `${overlayY}%`, fontFamily: font }}
              >{overlayText} {overlayEmoji}</span>}
            </div>
          </div>
          {files.length > 1 && (
            <div className="flex max-w-full shrink-0 gap-2 overflow-x-auto" role="group" aria-label="Photos">
              {previews.map((url, index) => (
                <button key={url} type="button" aria-label={`Show photo ${index + 1}`} aria-pressed={index === shown} onClick={() => { setShown(index); setOffset({ x: 0, y: 0 }); }} className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 ${index === shown ? 'border-[#2563EB]' : 'border-transparent'}`}>
                  <img src={url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div data-editor-inspector="" className={`flex min-h-0 min-w-0 flex-1 flex-col ${wide ? 'border-l border-zinc-800' : ''}`}>
          <nav className="grid shrink-0 grid-cols-3 gap-1.5 p-3" aria-label="Editing tools">
            {['Crop & Adjust', 'Filters', 'Music & Voiceover'].map((name) => <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)} className={`min-h-10 rounded-lg px-1 text-[11px] font-semibold leading-tight ${tab === name ? 'bg-[#2563EB] text-white' : 'bg-zinc-900 text-zinc-300'}`}>{name}</button>)}
          </nav>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-4">
            {tab === 'Music & Voiceover' && (
          <section className="space-y-4">
            <label className="flex h-11 items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3">
              <Search size={16} className="text-zinc-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search songs, artists…" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
              {search && <button type="button" aria-label="Clear song search" onClick={() => setSearch('')}><X size={15} /></button>}
            </label>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => document.getElementById('media-editor-audio')?.click()} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-zinc-900 px-3 py-2.5 text-xs font-semibold"><Upload size={15} />My audio (MP3)</button>
              <button type="button" onClick={() => void toggleVoiceover()} className={`flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold ${recording ? 'bg-rose-600' : 'bg-zinc-900'}`}><Mic size={15} />{recording ? 'Stop voiceover' : 'Record voiceover'}</button>
              <input id="media-editor-audio" ref={audioFileRef} type="file" accept=".mp3,.m4a,audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/webm" className="hidden" onChange={(event) => { acceptAudioFile(event.target.files?.[0]); event.target.value = ''; }} />
            </div>
            {selectedTrack && (
              <div className="rounded-xl border border-sky-500/40 bg-sky-950/30 p-3">
                <div className="flex items-center gap-3">
                  {selectedTrack.cover ? <img src={selectedTrack.cover} alt="" loading="lazy" decoding="async" className="h-12 w-12 rounded-lg object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-zinc-800"><Music2 size={19} /></span>}
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{selectedTrack.title}</p><p className="truncate text-xs text-zinc-400">{selectedTrack.artist}</p></div>
                  <button type="button" aria-label={previewPlaying ? 'Pause preview' : 'Play preview'} onClick={() => setPreviewPlaying((value) => !value)} className="rounded-full bg-zinc-800 p-2">{previewPlaying ? <Pause size={17} /> : <Play size={17} />}</button>
                  <button type="button" aria-label="Remove selected track" onClick={() => { setSelectedTrack(null); setPreviewPlaying(false); }} className="text-cp-faint"><X size={17} /></button>
                </div>
                <label className="mt-4 block text-[11px] text-zinc-400">Clip length · {clipDuration}s</label>
                {!selectedTrack.file && <p className="mt-1 text-[10px] text-cp-faint">Apple provides 30-second previews; use My audio for clips up to 90 seconds.</p>}
                <div className="mt-1 flex flex-wrap gap-2">
                  {CLIP_LENGTHS.map((length) => <button key={length} type="button" disabled={length > clipSourceLength} onClick={() => { setClipDuration(length); setMusicStart((value) => Math.min(value, Math.max(0, clipSourceLength - length))); }} className={`rounded-full px-3 py-1.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-35 ${clipDuration === length ? 'bg-[#2563EB] text-white' : 'bg-zinc-800 text-zinc-300'} cp-hit`}>{length}s</button>)}
                </div>
                <label className="mt-4 block text-[11px] text-zinc-400">Drag to choose the starting second · {musicStart.toFixed(1)}s</label>
                <div className="mt-2 flex h-9 items-center gap-[2px] overflow-hidden rounded-md bg-zinc-900 px-2">
                  {Array.from({ length: 48 }, (_, index) => <span key={index} className={`h-3 flex-1 rounded-full ${index / 48 >= musicStart / Math.max(1, clipSourceLength) && index / 48 <= (musicStart + clipDuration) / Math.max(1, clipSourceLength) ? 'bg-sky-400' : 'bg-zinc-700'}`} />)}
                </div>
                <input aria-label="Music clip start time" type="range" min="0" max={maxClipStart} step="0.1" value={Math.min(musicStart, maxClipStart)} onChange={(event) => { setMusicStart(Number(event.target.value)); setPreviewPlaying(false); }} className="mt-2 w-full accent-[#2563EB]" />
                <label className="mt-3 flex items-center justify-between text-[11px] text-zinc-400">Added song / voiceover <span>{musicVolume}%</span></label>
                <input aria-label="Added song volume" type="range" min="0" max="100" value={musicVolume} onChange={(event) => setMusicVolume(Number(event.target.value))} className="w-full accent-[#2563EB]" />
              </div>
            )}
            {searching && <p className="text-center text-xs text-cp-faint">Searching Apple Music previews…</p>}
            {tracks.length > 0 && <div className="max-h-64 divide-y divide-zinc-800 overflow-y-auto rounded-xl border border-zinc-800">
              {tracks.map((track) => <button key={`${track.title}-${track.artist}-${track.previewUrl}`} type="button" onClick={() => chooseTrack(track)} className="flex w-full items-center gap-3 p-2.5 text-left hover:bg-zinc-900">
                <img src={track.cover} alt="" loading="lazy" decoding="async" className="h-11 w-11 rounded-md object-cover" />
                <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{track.title}</span><span className="block truncate text-[10px] text-zinc-400">{track.artist}</span></span>
                <span className="rounded-full bg-zinc-800 p-2"><Play size={14} /></span>
              </button>)}
            </div>}
            {!searching && search.trim() && tracks.length === 0 && !error && <p className="text-center text-xs text-cp-faint">No song previews found.</p>}
            {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
          </section>
            )}

            {tab === 'Filters' && (
              <section className="space-y-4" data-editor-filters="">
                <div className="grid grid-cols-3 gap-2">
                  {Object.entries(FILTERS).map(([name, css]) => (
                    <button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)} className={`overflow-hidden rounded-xl border-2 text-[11px] font-semibold ${filter === name ? 'border-[#2563EB]' : 'border-zinc-800'}`}>
                      {!isVideo && currentPreview && <img src={currentPreview} alt="" decoding="async" className="aspect-square w-full object-cover" style={{ filter: css || undefined }} />}
                      <span className="block py-1.5">{name}</span>
                    </button>
                  ))}
                </div>
                {!isVideo && [['Brightness', brightness, setBrightness, 50, 150], ['Contrast', contrast, setContrast, 50, 150], ['Saturation', saturation, setSaturation, 50, 150], ['Vignette', vignette, setVignette, 0, 100]].map(([label, value, setter, min, max]) => (
                  <label key={label} className="block text-[12px] text-zinc-400">{label} · {value}%<input type="range" min={min} max={max} value={value} onChange={(event) => setter(Number(event.target.value))} className="w-full accent-[#2563EB]" /></label>
                ))}
              </section>
            )}

            {tab === 'Crop & Adjust' && (
              <section className="space-y-4">
                {!isVideo && (
                  <div className="space-y-3" data-editor-crop="">
                    <div role="group" aria-label="Aspect ratio" className="grid grid-cols-5 gap-1.5">
                      {ASPECTS.map((ratio) => <button key={ratio} type="button" data-aspect={ratio} aria-pressed={aspectRatio === ratio} onClick={() => { setAspectRatio(ratio); setOffset({ x: 0, y: 0 }); }} className={`h-10 rounded-xl border px-0 text-[12px] font-semibold transition active:scale-95 ${aspectRatio === ratio ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-zinc-800 bg-zinc-900 text-zinc-200'}`}>{ratio}</button>)}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button type="button" data-editor-rotate="" onClick={() => setRotation((value) => (value + 90) % 360)} className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 text-[12px] font-semibold"><RotateCw size={14} aria-hidden />Rotate</button>
                      <button type="button" aria-pressed={flipped} onClick={() => setFlipped((value) => !value)} className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 text-[12px] font-semibold"><FlipHorizontal size={14} aria-hidden />Flip</button>
                    </div>
                    <label className="block text-[12px] text-zinc-400">Zoom · {zoom.toFixed(1)}x<input type="range" min="1" max="3" step="0.1" value={zoom} onChange={(event) => { const next = Number(event.target.value); setZoom(next); if (next === 1) setOffset({ x: 0, y: 0 }); }} className="w-full accent-[#2563EB]" aria-label="Zoom" /></label>
                    {zoom > 1 && <p className="m-0 text-[11px] text-cp-faint">Drag the photo to choose what stays in view.</p>}
                    {files.length > 1 && <p className="m-0 text-[11px] text-cp-faint">These settings apply to all {files.length} photos.</p>}
                  </div>
                )}
            {isVideo && <section className="space-y-3 rounded-xl border border-zinc-800 p-3">
              <h3 className="m-0 text-xs font-bold">Video trim & sound</h3>
              <label className="block text-[10px] text-zinc-400">Start · {trimStart.toFixed(1)}s<input type="range" min="0" max={Math.max(trimEnd, 1)} step="0.1" value={trimStart} onChange={(event) => setTrimStart(Math.min(Number(event.target.value), Math.max(0, trimEnd - 0.1)))} className="w-full accent-[#2563EB]" /></label>
              <label className="block text-[10px] text-zinc-400">End · {trimEnd.toFixed(1)}s<input type="range" min={trimStart + 0.1} max={Math.max(trimEnd, 1)} step="0.1" value={trimEnd} onChange={(event) => setTrimEnd(Number(event.target.value))} className="w-full accent-[#2563EB]" /></label>
              <label className="block text-[10px] text-zinc-400">Playback speed
                <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))} className="mt-1 w-full rounded-lg bg-zinc-900 px-3 py-2 text-xs text-white"><option value="0.3">0.3x</option><option value="0.5">0.5x</option><option value="1">1x</option><option value="1.5">1.5x</option><option value="2">2x</option></select>
              </label>
              <label className="block text-[10px] text-zinc-400">Original video audio · {originalVolume}%<input type="range" min="0" max="100" value={originalVolume} onChange={(event) => setOriginalVolume(Number(event.target.value))} className="w-full accent-[#2563EB]" /></label>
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
              <p className="text-[10px] text-cp-faint">Drag the overlay on the preview to position it.</p>
            </section>
              </section>
            )}
            {tab !== 'Music & Voiceover' && error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
            {isVideo && !selectedTrack && <p className="text-[10px] text-cp-faint">Trim, speed and filter choices are applied during playback.</p>}
          </div>
        </div>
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
      <footer className="shrink-0 border-t border-zinc-800 px-4 pt-3 text-[12px] text-cp-faint" style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}>
        Done keeps your edits. Back leaves them out.
      </footer>
    </div>
  );
}
