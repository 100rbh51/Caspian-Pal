import { placeNameOf } from '../tripUtils';
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Heart, MapPin, MessageCircle, MoreVertical, Music2, Pause, Play, RotateCcw, Share2, Volume2, VolumeX } from 'lucide-react';
import { openLocationSheet } from '../components/locationSheet';
import { VerifiedBadge } from '../travelUi';
import RepostIcon from '../RepostIcon';
import { QUALIFIED_VIEW_SECONDS, captionParts, categoryLabel, compactCount, formatClock } from './reelsApi';
import { useCentered } from '../audio/AudioPlaybackManager';

const DOUBLE_TAP_MS = 280;
const TAP_SLOP = 12;
const SLIDE_MS = 3000;

const MEDIA_FILTERS = {
  Vivid: 'saturate(1.3) contrast(1.08)',
  'Golden Hour': 'sepia(.24) saturate(1.2) brightness(1.05)',
  Moody: 'contrast(1.2) saturate(.78) brightness(.92)',
  Vintage: 'sepia(.4) saturate(.78) contrast(.94)',
  'B&W': 'grayscale(1) contrast(1.12)',
  Cyberpunk: 'hue-rotate(285deg) saturate(1.55) contrast(1.1)'
};
const mediaFilter = (edits = {}) => {
  const parts = [MEDIA_FILTERS[edits.filter] || ''];
  if (edits.brightness != null && edits.brightness !== 100) parts.push(`brightness(${edits.brightness}%)`);
  if (edits.contrast != null && edits.contrast !== 100) parts.push(`contrast(${edits.contrast}%)`);
  if (edits.saturation != null && edits.saturation !== 100) parts.push(`saturate(${edits.saturation}%)`);
  return parts.filter(Boolean).join(' ') || undefined;
};

const SHADOW_TEXT = '[text-shadow:0_1px_3px_rgba(0,0,0,0.75)]';
// A hashtag or mention inside the open caption: its tap area is at least 44 px square without
// changing the line it sits on.
const LINK_HIT = "relative after:absolute after:left-1/2 after:top-1/2 after:h-11 after:w-full after:min-w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-['']";
const SHADOW_ICON = 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]';

// One control in the right rail: a 22px icon in a 36px circle with its count underneath. The whole
// button (icon and count) is the tap target, 44 x 48 px.
const RAIL_ICON = 22;
const RailButton = ({ label, count, pressed, onClick, children }) => (
  <button
    type="button"
    aria-label={label}
    aria-pressed={pressed}
    onClick={onClick}
    className="cp-hit pointer-events-auto flex w-11 flex-col items-center gap-px text-white"
  >
    <span className="flex h-9 w-9 items-center justify-center rounded-full transition-transform duration-150 active:scale-90">{children}</span>
    {count != null && <span className={`text-[11px] font-semibold leading-none tabular-nums ${SHADOW_TEXT}`}>{count}</span>}
  </button>
);

/**
 * One full-screen reel. `playing` says the reel is the one in view and nothing covers it;
 * `paused` is the member's own tap. Only cards with `loadVideo` hold a video element, so at
 * most the visible reel and the next one use memory; leaving that window frees the buffer.
 */
function ReelCard({
  reel, playing, paused, loadVideo, nearby, dataSaver, muted,
  onTogglePause, onToggleMute, onAutoplayBlocked, onLike, onComments, onRepost, onShare, onSave, onMore,
  onFollow, onHashtag, onCategory, onWatchTick, onWatchReport, onQualifiedWatch = null, onAudio, onMention, onOpenProfile, followBusy = false, theater = false, onExploreTrips, onOpenTrip
}) {
  const articleRef = useRef(null);
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const surfaceRef = useRef(null);
  const fillRef = useRef(null);
  const timers = useRef(new Set());
  const lastTap = useRef({ t: 0, x: 0, y: 0 });
  const tapTimer = useRef(0);
  const pointer = useRef(null);
  const watch = useRef({ seconds: 0, completed: false, last: null });
  // Watching adds up across pauses; at 10 seconds the view counts, once per Reel here.
  const qualify = useRef({ id: reel.id, seconds: 0, sent: false });
  const [flash, setFlash] = useState(null);
  const [bursts, setBursts] = useState([]);
  const [likePop, setLikePop] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [landscape, setLandscape] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [scrub, setScrub] = useState(null);
  const [slide, setSlide] = useState(0);
  const [length, setLength] = useState(() => Number(reel.duration_sec) || 0);

  const start = reel.trimStart;
  const end = reel.trimEnd ?? (length > 0 ? start + length : null);
  const span = end != null ? Math.max(end - start, 0.1) : 0;
  // At least 60% on screen (the app-wide observer): mid-swipe the Reel leaving stops at once and
  // the one arriving starts once it is mostly in view, so two never play together.
  const centered = useCentered(articleRef);
  const running = playing && !paused && !scrub && !failed && centered;

  const later = useCallback((fn, ms) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  }, []);
  useEffect(() => () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    window.clearTimeout(tapTimer.current);
  }, []);

  // Watch time for this stretch on screen; reported when the reel leaves the screen or pauses.
  useEffect(() => {
    if (!playing) return undefined;
    watch.current = { seconds: 0, completed: false, last: null };
    return () => {
      const { seconds, completed } = watch.current;
      if (seconds >= 1 || completed) onWatchReport(reel.id, seconds, completed);
    };
  }, [playing, reel.id, onWatchReport]);

  const addWatch = useCallback((delta) => {
    if (!(delta > 0) || delta > 1.5) return;
    watch.current.seconds += delta;
    onWatchTick(delta);
    if (qualify.current.id !== reel.id) qualify.current = { id: reel.id, seconds: 0, sent: false };
    const counted = qualify.current;
    counted.seconds += delta;
    if (!counted.sent && counted.seconds >= QUALIFIED_VIEW_SECONDS && onQualifiedWatch) {
      counted.sent = true;
      onQualifiedWatch(reel.id, counted.seconds);
    }
  }, [onWatchTick, onQualifiedWatch, reel.id]);

  const setFill = useCallback((ratio) => {
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${Math.min(Math.max(ratio, 0), 1)})`;
  }, []);

  // ---- Video ----
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = muted;
  }, [muted, loadVideo]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !reel.isVideo) return undefined;
    if (!running) {
      video.pause();
      return undefined;
    }
    const attempt = video.play();
    if (attempt?.catch) {
      attempt.catch((error) => {
        if (error?.name === 'NotAllowedError' && !video.muted) onAutoplayBlocked();
      });
    }
    let frame = 0;
    const step = () => {
      if (span > 0) setFill((video.currentTime - start) / span);
      frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [running, reel.isVideo, loadVideo, retryKey, span, start, setFill, onAutoplayBlocked]);

  // Off screen: back to the start for next time.
  useEffect(() => {
    const video = videoRef.current;
    if (playing || !video) return;
    if (video.readyState > 0 && Math.abs(video.currentTime - start) > 0.25) video.currentTime = start;
    setFill(0);
  }, [playing, start, setFill]);

  // Leaving the load window: drop the buffered video right away (low-memory phones).
  useEffect(() => {
    const video = videoRef.current;
    return () => {
      if (!video) return;
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [loadVideo, retryKey]);

  const onLoadedMetadata = (event) => {
    const video = event.currentTarget;
    if (Number.isFinite(video.duration) && video.duration > 0) setLength(Math.max(video.duration - start, 0.1));
    setLandscape(video.videoWidth > video.videoHeight * 1.05);
    if (start > 0 && video.currentTime < start) video.currentTime = start;
  };

  const onTimeUpdate = (event) => {
    const video = event.currentTarget;
    const now = video.currentTime;
    const previous = watch.current.last;
    if (previous != null && playing) addWatch(now - previous);
    watch.current.last = now;
    if (end != null && now >= end - 0.05) {
      watch.current.completed = true;
      watch.current.last = start;
      video.currentTime = start;
      if (running) void video.play().catch(() => {});
    }
  };

  const onEnded = (event) => {
    const video = event.currentTarget;
    watch.current.completed = true;
    watch.current.last = start;
    video.currentTime = start;
    if (running) void video.play().catch(() => {});
  };

  // ---- Photo slideshow (older reels) ----
  const slideCount = reel.imageSrcs.length;
  useEffect(() => {
    if (reel.isVideo || !running || slideCount === 0) return undefined;
    let frame = 0;
    let last = performance.now();
    let elapsed = 0;
    const step = (now) => {
      const delta = now - last;
      last = now;
      elapsed += delta;
      addWatch(delta / 1000);
      if (elapsed >= SLIDE_MS) {
        elapsed = 0;
        setSlide((current) => {
          const next = (current + 1) % slideCount;
          if (next === 0) watch.current.completed = true;
          return next;
        });
      }
      frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [reel.isVideo, running, slideCount, addWatch]);

  useEffect(() => {
    if (reel.isVideo) return;
    setFill(slideCount ? (slide + 1) / slideCount : 0);
  }, [reel.isVideo, slide, slideCount, setFill]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = muted;
    if (running) void audio.play().catch(() => {});
    else audio.pause();
  }, [running, muted]);

  // ---- Taps: one toggles pause, two like with a heart where the finger was ----
  const onPointerDown = (event) => {
    pointer.current = { x: event.clientX, y: event.clientY, t: Date.now() };
  };
  const onPointerCancel = () => { pointer.current = null; };
  const onPointerUp = (event) => {
    const down = pointer.current;
    pointer.current = null;
    if (!down) return;
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > TAP_SLOP || Date.now() - down.t > 500) return;
    const surface = surfaceRef.current;
    const rect = surface?.getBoundingClientRect();
    // In CSS pixels of the card (the zoomed desktop preview has fewer screen pixels per CSS pixel),
    // so the heart lands under the finger.
    const scale = rect && surface.offsetWidth ? rect.width / surface.offsetWidth || 1 : 1;
    const x = (event.clientX - (rect?.left || 0)) / scale;
    const y = (event.clientY - (rect?.top || 0)) / scale;
    const now = Date.now();
    if (now - lastTap.current.t < DOUBLE_TAP_MS && Math.hypot(x - lastTap.current.x, y - lastTap.current.y) < 60) {
      window.clearTimeout(tapTimer.current);
      lastTap.current = { t: 0, x: 0, y: 0 };
      const id = `${now}`;
      setBursts((list) => [...list.slice(-3), { id, x, y }]);
      later(() => setBursts((list) => list.filter((item) => item.id !== id)), 900);
      if (!reel.is_liked) {
        setLikePop((value) => value + 1);
        onLike(reel, true);
      }
      return;
    }
    lastTap.current = { t: now, x, y };
    window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => {
      const id = `${Date.now()}`;
      setFlash({ id, icon: paused ? 'play' : 'pause' });
      later(() => setFlash((current) => (current?.id === id ? null : current)), 700);
      onTogglePause(reel.id);
    }, DOUBLE_TAP_MS);
  };

  // ---- Scrubbing ----
  const ratioAt = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.min(Math.max((event.clientX - rect.left) / Math.max(rect.width, 1), 0), 1);
  };
  const seekTo = (ratio) => {
    const video = videoRef.current;
    if (!video || !(span > 0)) return;
    video.currentTime = start + ratio * span;
    watch.current.last = video.currentTime;
    setFill(ratio);
  };
  const onScrubDown = (event) => {
    if (!reel.isVideo || !(span > 0) || !videoRef.current) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const ratio = ratioAt(event);
    setScrub({ ratio });
    seekTo(ratio);
  };
  const onScrubMove = (event) => {
    if (!scrub) return;
    const ratio = ratioAt(event);
    setScrub({ ratio });
    seekTo(ratio);
  };
  const onScrubEnd = () => setScrub(null);

  const toggleLike = () => {
    if (!reel.is_liked) setLikePop((value) => value + 1);
    onLike(reel, !reel.is_liked);
  };

  const audioText = reel.is_original_audio || !reel.audio_name
    ? `Original audio · ${reel.username || 'Member'}`
    : `${reel.audio_name}${reel.audio_artist ? ` · ${reel.audio_artist}` : ''}`;
  const filter = mediaFilter(reel.media_edits);
  const parts = captionParts(reel.caption);
  const longCaption = (reel.caption || '').length > 90 || (reel.caption || '').includes('\n');
  // Closed, the caption is one control that opens it; open, its hashtags and mentions are controls.
  const captionLinks = parts.some((part) => part.tag || (part.mention && onMention));
  const captionText = (live) => parts.map((part, index) => {
    if (part.tag) {
      return live
        ? <button key={index} type="button" onClick={() => onHashtag(part.tag)} className={`${LINK_HIT} font-bold text-white`}>{part.text}</button>
        : <span key={index} className="font-bold">{part.text}</span>;
    }
    if (part.mention && onMention) {
      return live
        ? <button key={index} type="button" data-mention="" onClick={() => onMention(part.mention)} className={`${LINK_HIT} font-bold text-white`}>{part.text}</button>
        : <span key={index} data-mention="" className="font-bold">{part.text}</span>;
    }
    return <React.Fragment key={index}>{part.text}</React.Fragment>;
  });
  const showVideo = reel.isVideo && loadVideo && !failed;
  const poster = reel.posterSrc;

  return (
    <article
      ref={articleRef}
      className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-black"
      aria-label={`Reel by ${reel.username || 'a member'}`}
      data-reel-id={reel.id}
    >
      {/* On laptops the video is its own 9:16 card and the action buttons sit beside it. */}
      <div data-reel-frame="" className={theater ? 'absolute bottom-3 left-0 right-[76px] top-3 overflow-hidden rounded-[28px] bg-zinc-950 shadow-[0_0_90px_rgba(37,99,235,0.28)] ring-1 ring-white/10' : 'absolute inset-0'}>
      {/* Media */}
      <div className="absolute inset-0" style={filter ? { filter } : undefined}>
        {nearby && poster && reel.isVideo && (
          <img src={poster} alt="" aria-hidden decoding="async" className={`absolute inset-0 h-full w-full ${landscape ? 'object-contain' : 'object-cover'}`} />
        )}
        {showVideo && (
          <video
            key={retryKey}
            ref={videoRef}
            src={reel.videoSrc}
            poster={poster || undefined}
            muted={muted}
            playsInline
            preload={playing ? (dataSaver ? 'metadata' : 'auto') : 'auto'}
            disablePictureInPicture
            controlsList="nodownload noplaybackrate"
            className={`absolute inset-0 h-full w-full ${landscape ? 'object-contain' : 'object-cover'}`}
            onLoadedMetadata={onLoadedMetadata}
            onTimeUpdate={onTimeUpdate}
            onEnded={onEnded}
            onWaiting={() => setBuffering(true)}
            onPlaying={() => setBuffering(false)}
            onCanPlay={() => setBuffering(false)}
            onError={() => { setBuffering(false); setFailed(true); }}
          />
        )}
        {!reel.isVideo && nearby && reel.imageSrcs.map((src, index) => (
          <img
            key={src}
            src={src}
            alt={index === slide ? (reel.caption || 'Reel photo') : ''}
            aria-hidden={index !== slide}
            decoding="async"
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${index === slide ? 'opacity-100' : 'opacity-0'}`}
          />
        ))}
        {!reel.isVideo && loadVideo && reel.audioSrc && (
          <audio ref={audioRef} src={reel.audioSrc} loop preload={playing ? 'auto' : 'none'} />
        )}
      </div>

      {/* Tap surface: under the overlays, so their buttons keep their own taps. */}
      <div
        ref={surfaceRef}
        className="absolute inset-0 z-10"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onContextMenu={(event) => event.preventDefault()}
      />

      {playing && buffering && !failed && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center" role="status" aria-label="Loading video">
          <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-white/25 border-t-white" />
        </div>
      )}

      {failed && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/60 px-8 text-center" role="alert">
          <p className="text-sm font-semibold text-white">This video can't play right now.</p>
          <button type="button" onClick={() => { setFailed(false); setRetryKey((value) => value + 1); }} className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-xs font-bold text-black active:scale-95 cp-hit">
            <RotateCcw size={14} /> Try again
          </button>
        </div>
      )}

      {paused && playing && !flash && !failed && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/40 text-white"><Play size={30} fill="currentColor" className="ml-1" /></span>
        </div>
      )}
      {flash && (
        <div key={flash.id} className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <span className="cp-heart-pop flex h-16 w-16 items-center justify-center rounded-full bg-black/40 text-white">
            {flash.icon === 'pause' ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" className="ml-1" />}
          </span>
        </div>
      )}
      {bursts.map((burst) => (
        <div key={burst.id} className="pointer-events-none absolute z-20 flex h-28 w-28 items-center justify-center" style={{ left: burst.x - 56, top: burst.y - 56 }}>
          <Heart size={96} className={`cp-heart-pop text-rose-500 ${SHADOW_ICON}`} fill="currentColor" strokeWidth={1.5} />
        </div>
      ))}

      {/* A soft scrim under the text, so the caption and pills stay readable over a bright frame and
          never sit on top of captions or timestamps burned into the video. */}
      <div aria-hidden data-reel-scrim="" className="pointer-events-none absolute inset-x-0 bottom-0 z-[15] h-[46%] bg-[linear-gradient(to_top,rgba(0,0,0,0.66)_0%,rgba(0,0,0,0.38)_38%,rgba(0,0,0,0.12)_70%,transparent_100%)]" />

      {/* Right action rail */}
      </div>
      {/* Like, comment, repost, share, save and more, stacked tight so all six clear the caption. */}
      <div data-reel-rail="" className={`pointer-events-none absolute z-20 flex flex-col items-center ${theater ? 'bottom-8 right-3 gap-4' : 'bottom-6 right-1.5 gap-2'}`}>
        <button
          type="button"
          aria-label={muted ? 'Turn sound on' : 'Mute'}
          aria-pressed={!muted}
          onClick={onToggleMute}
          className="pointer-events-auto mb-0.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/40 text-white transition-transform active:scale-90 cp-hit"
        >
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
        <RailButton label={reel.is_liked ? 'Unlike' : 'Like'} pressed={reel.is_liked} count={compactCount(reel.likes_count)} onClick={toggleLike}>
          <Heart
            key={likePop}
            size={RAIL_ICON}
            strokeWidth={2}
            fill={reel.is_liked ? 'currentColor' : 'none'}
            className={`${reel.is_liked ? 'text-rose-500' : 'text-white'} ${likePop ? 'cp-heart-tap' : ''} ${SHADOW_ICON}`}
          />
        </RailButton>
        <RailButton label="Comments" count={compactCount(reel.comments_count)} onClick={() => onComments(reel)}>
          <MessageCircle size={RAIL_ICON} strokeWidth={2} className={SHADOW_ICON} />
        </RailButton>
        <RailButton label={reel.is_reposted ? 'Undo repost' : 'Repost'} pressed={Boolean(reel.is_reposted)} count={compactCount(reel.reposts_count)} onClick={() => onRepost?.(reel)}>
          <RepostIcon size={RAIL_ICON} active={Boolean(reel.is_reposted)} className={`${reel.is_reposted ? 'text-cp-link' : 'text-white'} ${SHADOW_ICON}`} />
        </RailButton>
        <RailButton label="Share" count={compactCount(reel.shares_count)} onClick={() => onShare(reel)}>
          <Share2 size={RAIL_ICON} strokeWidth={2} className={SHADOW_ICON} />
        </RailButton>
        <RailButton label={reel.is_saved ? 'Remove from saved' : 'Save'} pressed={reel.is_saved} count={compactCount(reel.saves_count)} onClick={() => onSave(reel)}>
          <Bookmark size={RAIL_ICON} strokeWidth={2} fill={reel.is_saved ? 'currentColor' : 'none'} className={SHADOW_ICON} />
        </RailButton>
        <RailButton label="More options" onClick={() => onMore(reel)}>
          <MoreVertical size={RAIL_ICON} strokeWidth={2} className={SHADOW_ICON} />
        </RailButton>
      </div>

      <div className={theater ? 'pointer-events-none absolute bottom-3 left-0 right-[76px] top-3 overflow-hidden rounded-[28px]' : 'contents'}>
      {/* Creator, caption, category and audio */}
      {/* Bottom-10 keeps the pills a clear 20px above the seek strip; while scrubbing the text steps
          aside for the time label. */}
      <div data-reel-overlay="" className={`pointer-events-none absolute bottom-10 left-3 ${theater ? 'right-3' : 'right-16'} z-20 text-white transition-opacity duration-150 ${scrub ? 'opacity-0' : ''}`}>
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            disabled={!onOpenProfile || !reel.user_id}
            onClick={() => onOpenProfile?.(reel.user_id)}
            aria-label={`Open ${reel.username || 'member'}'s profile`}
            className="pointer-events-auto flex min-w-0 items-center gap-2 text-left disabled:cursor-default cp-hit"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/40 bg-zinc-700 text-sm font-bold">
              {reel.avatar_url
                ? <img decoding="async" src={reel.avatar_url} alt="" className="h-full w-full object-cover" />
                : (reel.username || 'M').slice(0, 1).toUpperCase()}
            </span>
            <span className={`min-w-0 truncate text-sm font-bold ${SHADOW_TEXT}`}>{reel.username || 'Member'}</span>
          </button>
          <VerifiedBadge verified={reel.is_verified} size={14} className="shrink-0" />
          {reel.follow_status !== 'self' && (
            <button
              type="button"
              disabled={followBusy}
              onClick={() => onFollow(reel)}
              aria-pressed={reel.follow_status !== 'none'}
              className={`pointer-events-auto h-7 shrink-0 rounded-lg px-3 text-xs font-bold transition active:scale-95 disabled:opacity-60 ${
                reel.follow_status === 'none' ? 'border border-white/80 text-white' : 'bg-white/20 text-white'
              } cp-hit`}
            >
              {reel.follow_status === 'following' ? 'Following' : reel.follow_status === 'requested' ? 'Requested' : 'Follow'}
            </button>
          )}
        </div>

        {reel.location && (
          <button
            type="button"
            onClick={() => openLocationSheet(reel.location)}
            aria-label={`Place: ${reel.location}. Open the place`}
            data-reel-place=""
            className={`pointer-events-auto mt-1.5 flex max-w-full items-center gap-1 text-left text-[12px] font-semibold text-white/90 ${SHADOW_TEXT} cp-hit`}
          >
            <MapPin size={12} aria-hidden className="shrink-0" /><span className="truncate">{reel.location}</span>
          </button>
        )}

        {reel.tagged?.length > 0 && (
          <p data-reel-tagged="" className={`m-0 mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[12px] text-white/90 ${SHADOW_TEXT}`}>
            With
            {reel.tagged.map((person) => (
              <button key={person.id} type="button" onClick={() => onOpenProfile?.(person.id)} className="cp-hit pointer-events-auto font-semibold">{person.username}</button>
            ))}
          </p>
        )}
        {reel.trip && onOpenTrip && (
          <button type="button" data-reel-trip="" onClick={() => onOpenTrip(reel.trip.id)} className="cp-hit pointer-events-auto mt-2 flex h-7 max-w-full items-center rounded-full bg-black/55 px-3 text-[11.5px] font-semibold text-white">
            <span className="truncate">Trip: {reel.trip.title || reel.trip.destination}</span>
          </button>
        )}
        {reel.location && onExploreTrips && (
          <button type="button" onClick={() => onExploreTrips(placeNameOf(reel.location))} data-reel-explore="" className="cp-hit pointer-events-auto mt-2 flex h-7 max-w-full items-center rounded-full bg-[#2563EB] px-3 text-[11.5px] font-semibold text-white">
            <span className="truncate">Explore trips to this place</span>
          </button>
        )}

        {reel.caption && (expanded ? (
          <div data-reel-caption="open" className={`pointer-events-auto native-scrollbar-hidden mt-1 max-h-[38dvh] overflow-y-auto py-2.5 text-sm leading-relaxed ${SHADOW_TEXT}`}>
            <p className="m-0 whitespace-pre-line break-words">{captionText(true)}</p>
            <button type="button" onClick={() => setExpanded(false)} className="mt-1 flex h-11 min-w-11 items-center text-xs font-semibold text-white/80">Less</button>
          </div>
        ) : longCaption || captionLinks ? (
          <button
            type="button"
            data-reel-caption="closed"
            aria-expanded="false"
            onClick={() => setExpanded(true)}
            className={`pointer-events-auto mt-2.5 flex min-h-11 w-full min-w-0 flex-col justify-center text-left text-sm leading-snug ${SHADOW_TEXT}`}
          >
            <span className="line-clamp-2 min-w-0 whitespace-pre-line break-words">{captionText(false)}</span>
            {longCaption && <span className="mt-0.5 text-xs font-semibold text-white/80">More</span>}
          </button>
        ) : (
          <p data-reel-caption="plain" className={`pointer-events-auto m-0 mt-2 whitespace-pre-line break-words text-sm leading-snug ${SHADOW_TEXT}`}>{captionText(false)}</p>
        ))}

        <div className="mt-3 flex min-w-0 items-center gap-2" data-reel-pills="">
          <button type="button" onClick={() => onCategory(reel.category)} className="pointer-events-auto h-6 shrink-0 rounded-full bg-white/20 px-2.5 text-[11px] font-semibold text-white cp-hit">
            {categoryLabel(reel.category)}
          </button>
          <button
            type="button"
            disabled={!onAudio}
            onClick={() => onAudio?.(reel)}
            className="pointer-events-auto flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-full bg-black/35 px-2.5 text-[11px] font-medium text-white disabled:cursor-default cp-hit"
          >
            <Music2 size={12} className="shrink-0" aria-hidden />
            <span className="sr-only">Audio: </span>
            <span className="min-w-0 overflow-hidden whitespace-nowrap">
              <span className={`inline-block ${running && audioText.length > 26 ? 'reel-marquee' : ''}`}>{audioText}</span>
            </span>
          </button>
        </div>
      </div>

      {/* Progress and scrubbing */}
      <div
        className="pointer-events-auto absolute inset-x-0 bottom-0 z-30 h-5 touch-none"
        onPointerDown={onScrubDown}
        onPointerMove={onScrubMove}
        onPointerUp={onScrubEnd}
        onPointerCancel={onScrubEnd}
        role={reel.isVideo ? 'slider' : undefined}
        aria-label={reel.isVideo ? 'Seek' : undefined}
        aria-valuemin={reel.isVideo ? 0 : undefined}
        aria-valuemax={reel.isVideo ? Math.round(span) : undefined}
        aria-valuenow={reel.isVideo && scrub ? Math.round(scrub.ratio * span) : undefined}
      >
        <div className={`absolute inset-x-0 bottom-0 bg-white/25 transition-[height] duration-150 ${scrub ? 'h-1.5' : 'h-[3px]'}`}>
          <div ref={fillRef} className="h-full w-full origin-left bg-white" style={{ transform: 'scaleX(0)' }} />
        </div>
      </div>
      {scrub && (
        <div className="pointer-events-none absolute inset-x-0 bottom-12 z-30 flex justify-center">
          <span className="rounded-full bg-black/60 px-3 py-1 text-sm font-semibold tabular-nums text-white">
            {formatClock(scrub.ratio * span)} / {formatClock(span)}
          </span>
        </div>
      )}
      </div>
    </article>
  );
}

export default memo(ReelCard);
