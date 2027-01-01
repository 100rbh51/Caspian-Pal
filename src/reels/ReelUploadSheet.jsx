import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Camera, Globe2, ImagePlus, Lock, Music2, Play, Route, Save, UserPlus, Users, X } from 'lucide-react';
import { ui } from '../travelTheme';
import { userError } from '../userMessages';
import {
  DEFAULT_CATEGORY, REEL_CAPTION_MAX, REEL_LENGTH_MESSAGE, REEL_MAX_BYTES, REEL_MAX_SECONDS, REEL_MIN_SECONDS, REEL_VIDEO_TYPES,
  categoryLabel, formatClock, insertReel, isCategory, parseHashtags, reelAuthor, reelMediaUrl, removeReelFiles, uploadReelFile
} from './reelsApi';
import { deleteDraft, newDraftId, saveDraft } from './reelDrafts';
import PlaceInput from '../components/PlaceInput';
import MentionInput from './MentionInput';
import TopicPicker from '../components/TopicPicker';
import { Choice } from './ReelTiles';
import CameraRecorder from './CameraRecorder';
import Filmstrip from './Filmstrip';
import { TagPeopleSheet, TripLinkSheet } from '../home/PostEditSheets';
import { useWideLayout } from '../desktop/wide';
import { addReelTags, reelExtrasSupported } from './reelTags';
import { useBackLayer } from '../backStack';

const MAX_SOURCE_SECONDS = 600;
const COVER_MAX_SIDE = 1080;
const EXTENSIONS = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

const typeOf = (file) => {
  if (REEL_VIDEO_TYPES.includes(file.type)) return file.type;
  const extension = file.name.split('.').pop()?.toLowerCase();
  return { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' }[extension] || '';
};
const randomPart = () => Math.random().toString(36).slice(2, 10);
const round1 = (value) => Math.round(value * 10) / 10;

// The frame on screen as a JPEG, at most 1080 px on its long side.
const captureFrame = (video) => new Promise((resolve) => {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) {
    resolve(null);
    return;
  }
  const scale = Math.min(1, COVER_MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) {
    resolve(null);
    return;
  }
  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.86);
  } catch {
    resolve(null);
  }
});


/**
 * Create a Reel: record or pick a video, trim it, pick a cover, add details and post. Opens a
 * saved draft (from Creator studio) where it was left, and a sound picked on an audio page
 * ("Use this audio") is already filled in. Drafts stay on this device.
 */
export default function ReelUploadSheet({ userId, fallbackUsername = '', draft = null, presetAudio = null, onClose, onPublished, onDraftSaved }) {
  const [step, setStep] = useState(draft ? 'edit' : 'pick');
  const [file, setFile] = useState(() => (draft ? { blob: draft.video, type: draft.videoType } : null));
  const [src, setSrc] = useState(() => (draft ? URL.createObjectURL(draft.video) : ''));
  const [problem, setProblem] = useState('');
  const [length, setLength] = useState(0);
  const [trim, setTrim] = useState({ start: 0, end: 0 });
  const [coverAt, setCoverAt] = useState(0);
  const [cover, setCover] = useState({ blob: null, url: '' });
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [caption, setCaption] = useState(draft?.caption || '');
  const [tags, setTags] = useState(draft?.tags || '');
  const [location, setLocation] = useState(typeof draft?.location === 'string' ? draft.location : '');
  const [category, setCategory] = useState(isCategory(draft?.category) ? draft.category : DEFAULT_CATEGORY);
  const [originalAudio, setOriginalAudio] = useState(() => (presetAudio?.name ? false : draft ? draft.audio?.original !== false : true));
  const [audioName, setAudioName] = useState(presetAudio?.name || draft?.audio?.name || '');
  const [audioArtist, setAudioArtist] = useState(presetAudio?.name ? presetAudio.artist || '' : draft?.audio?.artist || '');
  const [visibility, setVisibility] = useState(draft?.visibility || 'public');
  const [draftId, setDraftId] = useState(draft?.id || '');
  const [leaving, setLeaving] = useState(false);
  const [draftState, setDraftState] = useState({ busy: false, error: '' });
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [people, setPeople] = useState(draft?.people || []);
  const [trip, setTrip] = useState(draft?.trip || null);
  const [picker, setPicker] = useState('');
  const [camera, setCamera] = useState(false);
  const wide = useWideLayout();
  const [extras, setExtras] = useState(false);
  useEffect(() => { void reelExtrasSupported().then(setExtras); }, []);
  const videoRef = useRef(null);
  const galleryRef = useRef(null);
  const abortRef = useRef(null);
  const captureTimer = useRef(0);
  const wantCover = useRef(false);
  // A draft's trim and cover, put back once its video has loaded.
  const restoreRef = useRef(draft ? { trim: draft.trim, coverAt: draft.coverAt } : null);

  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  useEffect(() => () => { if (cover.url) URL.revokeObjectURL(cover.url); }, [cover.url]);
  useEffect(() => () => {
    abortRef.current?.abort();
    window.clearTimeout(captureTimer.current);
  }, []);

  const selected = round1(Math.max(trim.end - trim.start, 0));
  // The part that will play must be 15 seconds to 3 minutes; Next and Share wait until it is.
  const badLength = selected < REEL_MIN_SECONDS || selected > REEL_MAX_SECONDS;
  const parsedTags = useMemo(() => parseHashtags(tags), [tags]);

  const choose = (event) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (picked) takeVideo(picked);
  };
  const takeVideo = (picked) => {
    setProblem('');
    const type = typeOf(picked);
    if (!type) {
      setProblem('Choose an MP4, WebM or MOV video.');
      return;
    }
    if (picked.size > REEL_MAX_BYTES) {
      setProblem('This video is over 40 MB. Choose a shorter or smaller one.');
      return;
    }
    setFile({ blob: picked, type });
    setSrc(URL.createObjectURL(picked));
    setLength(0);
    setCover({ blob: null, url: '' });
    setStep('edit');
  };

  // Some recorders save WebM without a length: seeking far ahead makes the browser find it.
  const onMetadata = (event) => {
    const video = event.currentTarget;
    const settle = (duration) => {
      if (!Number.isFinite(duration) || duration <= 0) {
        setProblem('This video could not be read. Try another one.');
        setStep('pick');
        return;
      }
      // A video under 15 seconds can't be trimmed into a Reel. A longer one opens with its first
      // 3 minutes selected, to trim.
      if (duration < REEL_MIN_SECONDS) {
        setProblem(REEL_LENGTH_MESSAGE);
        setStep('pick');
        return;
      }
      if (duration > MAX_SOURCE_SECONDS) {
        setProblem('Choose a video under 10 minutes, then trim it to 3 minutes or less.');
        setStep('pick');
        return;
      }
      setLength(duration);
      const saved = restoreRef.current;
      restoreRef.current = null;
      const savedStart = Math.min(Math.max(Number(saved?.trim?.start) || 0, 0), Math.max(duration - 1, 0));
      const savedEnd = Math.min(Number(saved?.trim?.end) || 0, duration);
      const end = saved && savedEnd > savedStart ? savedEnd : Math.min(duration, REEL_MAX_SECONDS);
      const start = saved && savedEnd > savedStart ? savedStart : 0;
      setTrim({ start: round1(start), end: round1(end) });
      const at = saved ? Math.min(Math.max(Number(saved.coverAt) || start, start), end) : Math.min(1, duration / 2);
      setCoverAt(at);
      wantCover.current = true;
      video.currentTime = at;
    };
    if (Number.isFinite(video.duration)) {
      settle(video.duration);
      return;
    }
    const onChange = () => {
      if (!Number.isFinite(video.duration)) return;
      video.removeEventListener('durationchange', onChange);
      settle(video.duration);
    };
    video.addEventListener('durationchange', onChange);
    video.currentTime = 1e7;
  };

  // Only seeks made for the cover (or that moved it) take a new cover picture.
  const grabCover = () => {
    if (!wantCover.current) return;
    wantCover.current = false;
    window.clearTimeout(captureTimer.current);
    captureTimer.current = window.setTimeout(async () => {
      const video = videoRef.current;
      if (!video) return;
      const blob = await captureFrame(video);
      if (!blob) return;
      setCover({ blob, url: URL.createObjectURL(blob) });
    }, 120);
  };

  const seek = (time) => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    setPreviewPlaying(false);
    video.currentTime = Math.min(Math.max(time, 0), Math.max(length - 0.05, 0));
  };

  const togglePreview = () => {
    const video = videoRef.current;
    if (!video) return;
    if (previewPlaying) {
      video.pause();
      setPreviewPlaying(false);
      return;
    }
    if (video.currentTime < trim.start || video.currentTime >= trim.end - 0.1) video.currentTime = trim.start;
    void video.play().then(() => setPreviewPlaying(true)).catch(() => {});
  };

  const onPreviewTime = (event) => {
    const video = event.currentTarget;
    if (previewPlaying && video.currentTime >= trim.end) video.currentTime = trim.start;
  };

  const setStart = (value) => {
    const start = Math.min(round1(value), round1(trim.end - 1));
    setTrim((current) => ({ ...current, start }));
    if (coverAt < start) {
      setCoverAt(start);
      wantCover.current = true;
    }
    seek(start);
  };
  const setEnd = (value) => {
    const end = Math.max(round1(value), round1(trim.start + 1));
    setTrim((current) => ({ ...current, end }));
    if (coverAt > end) {
      setCoverAt(end);
      wantCover.current = true;
    }
    seek(end);
  };
  const setCoverTime = (value) => {
    const at = Math.min(Math.max(round1(value), trim.start), trim.end);
    setCoverAt(at);
    wantCover.current = true;
    seek(at);
  };

  const publish = async () => {
    if (!file || !cover.blob || badLength) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setStep('uploading');
    setUploadError('');
    setProgress(0);
    const stamp = Date.now();
    const videoPath = `${userId}/media/${stamp}-${randomPart()}.${EXTENSIONS[file.type]}`;
    const coverPath = `${userId}/covers/${stamp}-${randomPart()}.jpg`;
    const uploaded = [];
    try {
      const author = await reelAuthor(userId, fallbackUsername);
      const coverFile = new File([cover.blob], 'cover.jpg', { type: 'image/jpeg' });
      await uploadReelFile(coverPath, coverFile, { signal: controller.signal, onProgress: (ratio) => setProgress(ratio * 0.05) });
      uploaded.push(coverPath);
      const videoFile = file.blob.type === file.type ? file.blob : new File([file.blob], file.blob.name, { type: file.type });
      await uploadReelFile(videoPath, videoFile, { signal: controller.signal, onProgress: (ratio) => setProgress(0.05 + ratio * 0.93) });
      uploaded.push(videoPath);
      const whole = trim.start <= 0.05 && trim.end >= length - 0.05;
      const { id, error } = await insertReel({
        user_id: userId,
        username: author.username,
        avatar_url: author.avatarUrl,
        media_type: 'video',
        media_paths: [videoPath],
        video_path: videoPath,
        cover_path: coverPath,
        video_url: reelMediaUrl(videoPath),
        thumbnail_url: reelMediaUrl(coverPath),
        caption: caption.trim().slice(0, REEL_CAPTION_MAX),
        topic: categoryLabel(category),
        category,
        hashtags: parsedTags,
        location: location.trim().slice(0, 120) || null,
        duration_sec: Math.min(Math.max(selected, 0.1), REEL_MAX_SECONDS),
        trim_start_sec: whole ? 0 : trim.start,
        trim_end_sec: whole ? null : trim.end,
        visibility,
        is_original_audio: originalAudio,
        audio_name: originalAudio ? null : audioName.trim().slice(0, 120) || null,
        audio_artist: originalAudio ? null : audioArtist.trim().slice(0, 120) || null,
        ...(extras && trip ? { trip_id: trip.id } : {})
      });
      if (error) throw error;
      // The Reel is up; tags are added after it.
      if (extras) await addReelTags(id, people);
      setProgress(1);
      if (draftId) await deleteDraft(draftId).catch(() => {});
      onPublished(id);
    } catch (error) {
      if (uploaded.length) void removeReelFiles(uploaded);
      if (error?.name === 'AbortError') {
        setStep('details');
        return;
      }
      setUploadError(error?.status || error?.name === 'NetworkError' ? error.message : userError('Your Reel could not be posted.', error));
    } finally {
      abortRef.current = null;
    }
  };

  const discardVideo = () => {
    videoRef.current?.pause();
    setLeaving(false);
    if (draft) {
      onClose();
      return;
    }
    setStep('pick');
    setFile(null);
    setSrc('');
    setDraftId('');
  };

  const back = () => {
    if (step === 'details') setStep('edit');
    else if (step === 'edit') {
      videoRef.current?.pause();
      setPreviewPlaying(false);
      setLeaving(true);
    } else onClose();
  };

  // Keeps the Reel on this device to finish later (Creator studio, Drafts).
  const saveAsDraft = async () => {
    if (!file || draftState.busy) return;
    videoRef.current?.pause();
    setDraftState({ busy: true, error: '' });
    try {
      const saved = await saveDraft({
        id: draftId || newDraftId(),
        userId,
        createdAt: draft?.createdAt,
        video: file.blob,
        videoType: file.type,
        cover: cover.blob,
        coverAt,
        trim,
        length,
        caption,
        tags,
        location,
        category,
        audio: { original: originalAudio, name: audioName, artist: audioArtist },
        visibility,
        people,
        trip
      });
      setDraftId(saved.id);
      setDraftState({ busy: false, error: '', saved: true });
      onDraftSaved?.(saved, leaving);
      if (leaving) onClose();
    } catch (error) {
      setDraftState({ busy: false, error: error?.message || 'The draft could not be saved.' });
    }
  };

  const busy = step === 'uploading' && !uploadError;
  // Android back and Escape do what the header button does: a step back, the save-as-draft question
  // before leaving a trimmed video, then close. Nothing happens while the Reel is posting.
  // On a laptop the video and its details share one screen.
  const editing = step === 'edit' || step === 'details';
  const showStage = wide ? editing : step === 'edit';
  const showDetails = wide ? editing : step === 'details';
  useBackLayer(true, () => {
    if (busy || draftState.busy || picker || camera) return;
    if (leaving) setLeaving(false);
    else if (step === 'pick' || step === 'uploading') onClose();
    else back();
  });
  const title = step === 'pick' || (wide && editing) ? 'New Reel' : step === 'edit' ? 'Trim and cover' : step === 'details' ? 'Details' : 'Posting';

  return (
    <div className={`${wide ? '' : 'cp-page '}fixed inset-0 z-[90] flex flex-col bg-cp-bg text-cp-ink`} role="dialog" aria-modal="true" aria-label="Create a Reel">
      <header className="flex shrink-0 items-center gap-2 px-3 pb-2" style={{ paddingTop: 'max(calc(0.5rem + var(--cp-safe-top)), 12px)' }}>
        <button type="button" disabled={busy} onClick={step === 'pick' || step === 'uploading' ? onClose : back} aria-label={step === 'pick' || step === 'uploading' ? 'Close' : 'Back'} className="flex h-10 w-10 items-center justify-center rounded-full text-cp-ink transition active:scale-90 disabled:opacity-40 cp-hit">
          {step === 'pick' || step === 'uploading' ? <X size={22} /> : <ArrowLeft size={22} />}
        </button>
        <h2 className="m-0 min-w-0 flex-1 truncate text-lg font-bold">{title}</h2>
        {step === 'edit' && !wide && (
          <button type="button" disabled={!cover.blob || badLength || !length} onClick={() => { videoRef.current?.pause(); setPreviewPlaying(false); setStep('details'); }} className={`${ui.primary} h-9 px-4 text-sm cp-hit`}>Next</button>
        )}
        {showDetails && (
          <button type="button" data-reel-share="" disabled={!cover.blob || badLength || !length} onClick={() => void publish()} className={`${ui.primary} h-9 px-4 text-sm cp-hit`}>Share</button>
        )}
      </header>

      <input ref={galleryRef} type="file" accept="video/mp4,video/webm,video/quicktime,video/*" className="hidden" onChange={choose} />

      <div data-reel-columns={wide && editing ? '' : undefined} className={wide && editing ? 'grid min-h-0 flex-1 grid-cols-[minmax(0,11fr)_minmax(0,9fr)]' : 'native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-4'} style={wide && editing ? undefined : { paddingBottom: 'max(1rem, var(--cp-safe-bottom))' }}>
        {step === 'pick' && (
          <div className="mx-auto flex max-w-[520px] flex-col gap-3 pt-6">
            {presetAudio?.name && (
              <p className="m-0 flex items-center gap-2 rounded-xl bg-[#2563EB]/10 px-3 py-2.5 text-sm text-cp-ink">
                <Music2 size={16} className="shrink-0 text-cp-link" aria-hidden />
                <span className="min-w-0">Using <span className="font-semibold">{presetAudio.name}</span>{presetAudio.artist ? ` · ${presetAudio.artist}` : ''}. Pick a video to go with it.</span>
              </p>
            )}
            <button type="button" data-record-video="" onClick={() => { setProblem(''); setCamera(true); }} className="flex items-center gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4 text-left transition active:scale-[0.99]">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white"><Camera size={22} /></span>
              <span><span className="block text-base font-semibold">Record a video</span><span className="block text-xs text-cp-sub">Record here in the app</span></span>
            </button>
            <button type="button" onClick={() => galleryRef.current?.click()} className="flex items-center gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4 text-left transition active:scale-[0.99]">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10 text-cp-ink"><ImagePlus size={22} /></span>
              <span><span className="block text-base font-semibold">Choose from gallery</span><span className="block text-xs text-cp-sub">MP4, WebM or MOV</span></span>
            </button>
            <p className="m-0 mt-1 text-center text-xs text-cp-sub">Reels are 15 seconds to 3 minutes long, up to 40 MB.</p>
            {problem && <p role="alert" className="m-0 rounded-xl bg-rose-500/10 px-3 py-2.5 text-center text-sm text-rose-300">{problem}</p>}
          </div>
        )}

        {(step === 'edit' || step === 'details' || step === 'uploading') && src && (
          <div data-reel-stage="" className={showStage ? (wide ? 'native-scrollbar-hidden min-h-0 overflow-y-auto px-6' : 'block') : 'hidden'}>
            <div className={`relative mx-auto mt-1 aspect-[9/16] overflow-hidden rounded-2xl bg-black ${wide ? 'h-[calc(100vh-360px)] min-h-[320px]' : 'max-h-[52dvh]'}`}>
              <video
                ref={videoRef}
                src={src}
                playsInline
                muted={false}
                preload="auto"
                className="h-full w-full object-contain"
                onLoadedMetadata={onMetadata}
                onSeeked={grabCover}
                onTimeUpdate={onPreviewTime}
                onPause={() => setPreviewPlaying(false)}
              />
              {length > 0 && (
                <button type="button" onClick={togglePreview} aria-label={previewPlaying ? 'Pause preview' : 'Play preview'} className="absolute inset-0 flex items-center justify-center">
                  {!previewPlaying && <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/50 text-white"><Play size={26} fill="currentColor" className="ml-1" /></span>}
                </button>
              )}
            </div>

            {length > 0 ? (
              <div className="mx-auto max-w-[640px] space-y-4 pb-4 pt-4">
                <Filmstrip src={src} length={length} trim={trim} coverAt={coverAt} onCover={setCoverTime} />
                <div>
                  <div className="flex items-baseline justify-between">
                    <span className={ui.label}>Trim</span>
                    <span className={`text-xs font-semibold tabular-nums ${badLength ? 'text-rose-300' : 'text-cp-sub'}`}>{formatClock(selected)} selected</span>
                  </div>
                  <label className="mt-2 flex items-center gap-3 text-xs text-cp-sub">
                    <span className="w-9">Start</span>
                    <input type="range" min={0} max={round1(length)} step={0.1} value={trim.start} onChange={(event) => setStart(Number(event.target.value))} className="min-w-0 flex-1 accent-[#2563EB]" aria-label="Trim start" />
                    <span className="w-9 text-right tabular-nums">{formatClock(trim.start)}</span>
                  </label>
                  <label className="mt-1 flex items-center gap-3 text-xs text-cp-sub">
                    <span className="w-9">End</span>
                    <input type="range" min={0} max={round1(length)} step={0.1} value={trim.end} onChange={(event) => setEnd(Number(event.target.value))} className="min-w-0 flex-1 accent-[#2563EB]" aria-label="Trim end" />
                    <span className="w-9 text-right tabular-nums">{formatClock(trim.end)}</span>
                  </label>
                  {badLength && length > 0 && <p role="alert" data-reel-length-alert="" className="m-0 mt-1 text-xs text-rose-300">{REEL_LENGTH_MESSAGE} {selected > REEL_MAX_SECONDS ? 'Move the start or end to shorten it.' : 'Move the start or end to make it longer.'}</p>}
                </div>
                <div className="flex items-center gap-3">
                  <span className="relative aspect-[9/16] w-14 shrink-0 overflow-hidden rounded-lg bg-black">
                    {cover.url && <img decoding="async" src={cover.url} alt="Cover" className="h-full w-full object-cover" />}
                  </span>
                  <label className="min-w-0 flex-1">
                    <span className={ui.label}>Cover frame</span>
                    <input type="range" min={trim.start} max={trim.end} step={0.1} value={Math.min(Math.max(coverAt, trim.start), trim.end)} onChange={(event) => setCoverTime(Number(event.target.value))} className="mt-2 w-full accent-[#2563EB]" aria-label="Cover frame" />
                  </label>
                </div>
                <button type="button" disabled={draftState.busy} onClick={() => void saveAsDraft()} className={`${ui.secondary} h-10 w-full text-sm`}><Save size={15} aria-hidden /> {draftState.busy ? 'Saving…' : draftId ? 'Save draft changes' : 'Save draft'}</button>
                {draftState.error && !leaving && <p role="alert" className="m-0 text-xs text-rose-300">{draftState.error}</p>}
                {draftState.saved && !draftState.error && !leaving && <p role="status" className="m-0 text-center text-xs text-cp-sub">Draft saved on this phone. Find it in Creator studio.</p>}
              </div>
            ) : (
              <p role="status" className="py-6 text-center text-sm text-cp-sub">Reading your video…</p>
            )}
          </div>
        )}

        {showDetails && (
          <div data-reel-inspector="" className={wide ? 'native-scrollbar-hidden min-h-0 space-y-5 overflow-y-auto border-l border-white/[0.08] px-6 pb-6 pt-3' : 'space-y-5 pb-4 pt-2'}>
            <div className="flex gap-3">
              <span className="aspect-[9/16] w-16 shrink-0 overflow-hidden rounded-lg bg-black">
                {cover.url && <img decoding="async" src={cover.url} alt="Cover" className="h-full w-full object-cover" />}
              </span>
              <div className="min-w-0 flex-1">
                <MentionInput
                  multiline
                  userId={userId}
                  value={caption}
                  onChange={(text) => setCaption(text.slice(0, REEL_CAPTION_MAX))}
                  maxLength={REEL_CAPTION_MAX}
                  rows={4}
                  aria-label="Caption"
                  placeholder="Write a caption. Add #hashtags and @mentions."
                  className={ui.textarea}
                />
                <span className="mt-1 block text-right text-[11px] text-cp-faint">{caption.length}/{REEL_CAPTION_MAX}</span>
              </div>
            </div>

            <label className="block">
              <span className={ui.label}>Hashtags</span>
              <input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="#spiti #roadtrip" className={`${ui.input} mt-1.5`} />
              {parsedTags.length > 0 && (
                <span className="mt-2 flex flex-wrap gap-1.5">
                  {parsedTags.map((tag) => <span key={tag} className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-cp-ink">#{tag}</span>)}
                </span>
              )}
            </label>

            <div>
              <span className={ui.label} aria-hidden>Place</span>
              <PlaceInput value={location} onChange={setLocation} label="Place" placeholder="Where was this? e.g. Sahson, Prayagraj" className={`${ui.input} mt-1.5`} />
            </div>

            <TopicPicker caption={caption} onCaption={setCaption} maxLength={REEL_CAPTION_MAX} category={category} onCategory={setCategory} />

            {extras && <div className="grid grid-cols-2 gap-2">
              <button type="button" data-reel-tag-people="" onClick={() => setPicker('tags')} className={`${ui.secondary} h-11 min-w-0 text-sm`}><UserPlus size={15} aria-hidden /><span className="truncate">{people.length ? `${people.length} tagged` : 'Tag people'}</span></button>
              <button type="button" data-reel-link-trip="" onClick={() => setPicker('trip')} className={`${ui.secondary} h-11 min-w-0 text-sm`}><Route size={15} aria-hidden /><span className="truncate">{trip ? trip.title || 'Trip linked' : 'Link a trip'}</span></button>
            </div>}

            <fieldset className="m-0 border-0 p-0">
              <legend className={ui.label}>Audio</legend>
              <div role="radiogroup" aria-label="Audio" className="mt-2 flex gap-2">
                <button type="button" role="radio" aria-checked={originalAudio} onClick={() => setOriginalAudio(true)} className={`h-9 flex-1 rounded-xl text-sm font-semibold ${originalAudio ? 'bg-[#2563EB] text-white' : 'border border-white/[0.08] bg-white/[0.04] text-cp-ink'}`}>Original audio</button>
                <button type="button" role="radio" aria-checked={!originalAudio} onClick={() => setOriginalAudio(false)} className={`h-9 flex-1 rounded-xl text-sm font-semibold ${!originalAudio ? 'bg-[#2563EB] text-white' : 'border border-white/[0.08] bg-white/[0.04] text-cp-ink'}`}>Name the audio</button>
              </div>
              {!originalAudio && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <input value={audioName} onChange={(event) => setAudioName(event.target.value)} maxLength={120} placeholder="Song or sound" aria-label="Song or sound" className={ui.input} />
                  <input value={audioArtist} onChange={(event) => setAudioArtist(event.target.value)} maxLength={120} placeholder="Artist" aria-label="Artist" className={ui.input} />
                </div>
              )}
              <p className="m-0 mt-1.5 text-[11px] text-cp-faint">The label shows on your Reel. The sound is the one in your video.</p>
            </fieldset>

            <fieldset className="m-0 border-0 p-0">
              <legend className={ui.label}>Who can watch</legend>
              <div role="radiogroup" aria-label="Who can watch" className="mt-2 flex gap-2">
                <Choice selected={visibility === 'public'} onClick={() => setVisibility('public')} icon={Globe2} title="Public" note="Anyone on Caspian Pal" />
                <Choice selected={visibility === 'followers'} onClick={() => setVisibility('followers')} icon={Users} title="Followers only" note="People who follow you" />
              </div>
              <p className="m-0 mt-1.5 flex items-center gap-1 text-[11px] text-cp-faint"><Lock size={11} aria-hidden /> A private account always shares with followers only.</p>
            </fieldset>

            <button type="button" disabled={draftState.busy} onClick={() => void saveAsDraft()} className={`${ui.secondary} h-10 w-full text-sm`}><Save size={15} aria-hidden /> {draftState.busy ? 'Saving…' : draftId ? 'Save draft changes' : 'Save draft'}</button>
            {draftState.error && !leaving && <p role="alert" className="m-0 text-xs text-rose-300">{draftState.error}</p>}
                {draftState.saved && !draftState.error && !leaving && <p role="status" className="m-0 text-center text-xs text-cp-sub">Draft saved on this phone. Find it in Creator studio.</p>}
          </div>
        )}

        {step === 'uploading' && (
          <div className="flex flex-col items-center gap-4 pt-16 text-center">
            {cover.url && <img decoding="async" src={cover.url} alt="" className="aspect-[9/16] w-24 rounded-xl object-cover" />}
            {uploadError ? (
              <>
                <p role="alert" className="m-0 max-w-[280px] text-sm text-rose-300">{uploadError}</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setStep('details')} className={`${ui.secondary} h-10 px-4 text-sm cp-hit`}>Back</button>
                  <button type="button" onClick={() => void publish()} className={`${ui.primary} h-10 px-4 text-sm cp-hit`}>Try again</button>
                </div>
              </>
            ) : (
              <>
                <p className="m-0 text-sm font-semibold">{progress < 0.05 ? 'Uploading cover…' : progress < 0.98 ? 'Uploading video…' : 'Finishing…'}</p>
                <div className="h-2 w-full max-w-[280px] overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label="Upload progress">
                  <div className="h-full origin-left rounded-full bg-[#2563EB] transition-transform duration-200" style={{ transform: `scaleX(${progress})` }} />
                </div>
                <p className="m-0 text-xs tabular-nums text-cp-sub">{Math.round(progress * 100)}%</p>
                <button type="button" onClick={() => abortRef.current?.abort()} className={`${ui.secondary} h-9 px-4 text-xs cp-hit`}>Cancel</button>
              </>
            )}
          </div>
        )}
      </div>

      {camera && <CameraRecorder onClose={() => setCamera(false)} onGallery={() => { setCamera(false); galleryRef.current?.click(); }} onDone={(file) => { setCamera(false); takeVideo(file); }} />}
      {picker === 'tags' && <TagPeopleSheet userId={userId} selected={people} onChange={setPeople} onClose={() => setPicker('')} />}
      {picker === 'trip' && <TripLinkSheet userId={userId} value={trip?.id || ''} onPick={setTrip} onClose={() => setPicker('')} />}

      {leaving && (
        <div className="absolute inset-0 z-10 flex items-end justify-center bg-black/60" onClick={() => !draftState.busy && setLeaving(false)}>
          <section
            role="alertdialog"
            aria-modal="true"
            aria-label={draft ? 'Save changes to this draft?' : 'Save this Reel as a draft?'}
            onClick={(event) => event.stopPropagation()}
            className="cp-sheet-up w-full max-w-lg rounded-t-[20px] border border-white/[0.08] bg-cp-card px-5 pt-5"
            style={{ paddingBottom: 'max(1.25rem, var(--cp-safe-bottom))' }}
          >
            <h3 className="m-0 text-lg font-bold">{draft ? 'Save changes to this draft?' : 'Save this Reel as a draft?'}</h3>
            <p className="m-0 mt-1 text-sm text-cp-sub">Drafts stay on this phone. Finish them later in Creator studio.</p>
            {draftState.error && <p role="alert" className="m-0 mt-2 text-xs text-rose-300">{draftState.error}</p>}
            <div className="mt-4 flex flex-col gap-2">
              <button type="button" disabled={draftState.busy} onClick={() => void saveAsDraft()} className={`${ui.primary} h-11 text-sm`}>{draftState.busy ? 'Saving…' : 'Save draft'}</button>
              <button type="button" disabled={draftState.busy} onClick={discardVideo} className={`${ui.secondary} h-11 text-sm`}>{draft ? 'Close without saving' : 'Discard video'}</button>
              <button type="button" disabled={draftState.busy} onClick={() => setLeaving(false)} className="h-10 text-sm font-semibold text-cp-sub cp-hit">Keep editing</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
