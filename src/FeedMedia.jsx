import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight, Heart, Play, Volume2, VolumeX } from 'lucide-react';
import { useDevicePrefs } from './devicePrefs';
import { captionParts } from './reels/reelsApi';
import { FeedPlaybackContext, observeCentered } from './audio/AudioPlaybackManager';

const DOUBLE_TAP_MS = 280;
// A Reel or a post counts as viewed after this long on screen (videos, slideshows and photos).
const VIEW_AFTER_MS = 1200;
// A Reel's view counts once it has played this long (seconds), added up across pauses.
const QUALIFIED_VIEW_SECONDS = 10;

const subscribeVisibility = (callback) => {
  document.addEventListener('visibilitychange', callback);
  return () => document.removeEventListener('visibilitychange', callback);
};
const pageVisibleSnapshot = () => document.visibilityState !== 'hidden';
const serverVisibleSnapshot = () => true;

/**
 * Media for one Home feed card.
 * Posts: 4:5 photos (swipe between several). Reels: 9:16 video or slideshow.
 * Videos autoplay muted while on screen; tap plays/pauses, double-tap likes.
 * With onOpen (Reels on Home) the Reel is a 4:5 preview: one tap opens it in the full screen
 * Reels player, a double-tap still likes it. The card's header already says "Reel", so the preview
 * carries no extra play mark.
 * Every position here uses insets and flexbox.
 */
export function FeedMedia({
  kind = 'post',
  // Edge to edge: the photo or video runs the full width of the screen with square corners.
  bleed = true,
  urls = [],
  isVideo = false,
  poster = '',
  label = '',
  muted = true,
  onToggleMute = () => {},
  onMuteRequired = () => {},
  paused = false,
  audioPaused = false,
  onDoubleTap = () => {},
  onView = null,
  onWatched = null,
  onOpen = null,
  children = null
}) {
  const containerRef = useRef(null);
  const videoRef = useRef(null);
  const trackRef = useRef(null);
  const tapTimerRef = useRef(null);
  const lastTapRef = useRef(0);
  const viewedRef = useRef(false);
  const onViewRef = useRef(onView);
  const onWatchedRef = useRef(onWatched);
  const playedRef = useRef({ seconds: 0, last: null, sent: false });
  const onMuteRequiredRef = useRef(onMuteRequired);
  const [inView, setInView] = useState(false);
  // Within about one screen of the viewport: only then does a video hold its source.
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  const [userPaused, setUserPaused] = useState(false);
  const [manualPlay, setManualPlay] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [slide, setSlide] = useState(0);
  const [heartKey, setHeartKey] = useState(0);
  const pageVisible = useSyncExternalStore(subscribeVisibility, pageVisibleSnapshot, serverVisibleSnapshot);
  const hasOnView = Boolean(onView);

  useEffect(() => {
    onViewRef.current = onView;
    onWatchedRef.current = onWatched;
    onMuteRequiredRef.current = onMuteRequired;
  });

  // A video plays once 60% of it is on screen, from the app-wide observer (AudioPlaybackManager).
  useEffect(() => observeCentered(containerRef.current, (centered, entry) => {
    setInView(centered);
    // Scrolling away resets a manual pause, so the next view autoplays again.
    if (entry && !entry.isIntersecting) {
      setUserPaused(false);
      setManualPlay(false);
    }
  }), []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || !isVideo || typeof IntersectionObserver === 'undefined') return undefined;
    // The feed scrolls inside its own container, and a margin only widens the observer's root,
    // so the root has to be that container rather than the viewport.
    let root = node.parentElement;
    while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: root || null,
      rootMargin: '100% 0px'
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [isVideo]);

  useEffect(() => () => window.clearTimeout(tapTimerRef.current), []);

  // Data saver (Settings → Storage and data): videos wait for a tap and nothing loads ahead.
  const { dataSaver } = useDevicePrefs();
  const waitForTap = isVideo && dataSaver && !manualPlay;
  const loadMedia = dataSaver ? inView || manualPlay : near || inView || manualPlay;
  const shouldPlay = isVideo && (dataSaver ? manualPlay : inView || manualPlay) && !paused && pageVisible && !userPaused;

  // Far-away videos drop their source; load() with no source frees the buffered video and its decoder.
  useEffect(() => {
    const video = videoRef.current;
    if (!loadMedia && video && video.currentSrc) video.load();
  }, [loadMedia]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.muted = muted;
  }, [muted]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!shouldPlay) {
      video.pause();
      return;
    }
    const attempt = video.play();
    if (attempt?.catch) {
      attempt.catch((error) => {
        // Sound needs a user gesture on some browsers: fall back to muted playback.
        if (error?.name === 'NotAllowedError' && !video.muted) onMuteRequiredRef.current?.();
      });
    }
  }, [shouldPlay, muted]);

  useEffect(() => {
    // Reels and, on Home, posts count a view (onView is only given where views are kept).
    if (!hasOnView || !inView || paused || !pageVisible || viewedRef.current) return undefined;
    const timer = window.setTimeout(() => {
      viewedRef.current = true;
      onViewRef.current?.();
    }, VIEW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [hasOnView, inView, pageVisible, paused]);

  // Only time actually played counts: a jump (a loop back to the start, a seek) adds nothing.
  const handleTimeUpdate = (event) => {
    const played = playedRef.current;
    if (played.sent || !onWatchedRef.current) return;
    const now = event.currentTarget.currentTime;
    const delta = played.last === null ? 0 : now - played.last;
    played.last = now;
    if (delta > 0 && delta <= 1.5) played.seconds += delta;
    if (played.seconds >= QUALIFIED_VIEW_SECONDS) {
      played.sent = true;
      onWatchedRef.current(Math.round(played.seconds * 10) / 10);
    }
  };

  const handleTap = (event) => {
    const now = event.timeStamp || 0;
    if (lastTapRef.current && now - lastTapRef.current < DOUBLE_TAP_MS) {
      lastTapRef.current = 0;
      window.clearTimeout(tapTimerRef.current);
      setHeartKey((key) => key + 1);
      onDoubleTap();
      return;
    }
    lastTapRef.current = now;
    if (!isVideo && !onOpen) return;
    // Wait to see whether this is a double-tap before opening or toggling playback.
    window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      if (onOpen) {
        onOpen();
      } else if (playing) {
        setUserPaused(true);
      } else {
        setUserPaused(false);
        setManualPlay(true);
      }
    }, DOUBLE_TAP_MS);
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      setHeartKey((key) => key + 1);
      onDoubleTap();
    } else if (event.key === ' ' && onOpen) {
      event.preventDefault();
      onOpen();
    } else if (event.key === ' ' && isVideo) {
      event.preventDefault();
      if (playing) setUserPaused(true);
      else { setUserPaused(false); setManualPlay(true); }
    }
  };

  const goToSlide = (index) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: index * track.clientWidth, behavior: 'smooth' });
  };

  const handleTrackScroll = () => {
    const track = trackRef.current;
    if (!track || !track.clientWidth) return;
    const next = Math.round(track.scrollLeft / track.clientWidth);
    if (next !== slide) setSlide(next);
  };

  const isReel = kind === 'reel';
  const preview = isReel && Boolean(onOpen);
  const sizeClass = isReel && !preview ? 'aspect-[9/16] max-h-[78svh]' : 'aspect-[4/5]';
  const multiple = !isVideo && urls.length > 1;
  const tapHint = onOpen ? ', tap to open in Reels' : isVideo ? ', tap to play or pause' : '';

  return (
    <div
      ref={containerRef}
      role="button"
      tabIndex={0}
      data-reel-preview={preview || undefined}
      aria-label={`${label}${multiple ? `, photo ${slide + 1} of ${urls.length}` : ''}. Double-tap to like${tapHint}.`}
      onClick={handleTap}
      onKeyDown={handleKeyDown}
      className={`relative w-full select-none overflow-hidden bg-zinc-900 ${bleed ? '' : 'rounded-2xl'} ${sizeClass}`}
    >
      {isVideo ? (
        urls[0] ? (
          <video
            ref={videoRef}
            src={loadMedia ? urls[0] : undefined}
            poster={poster || undefined}
            muted
            loop
            playsInline
            preload={loadMedia ? 'metadata' : 'none'}
            onPlay={() => setPlaying(true)}
            onPause={() => { playedRef.current.last = null; setPlaying(false); }}
            onTimeUpdate={handleTimeUpdate}
            className="h-full w-full object-cover"
          />
        ) : <MediaUnavailable />
      ) : urls.length ? (
        <div
          ref={trackRef}
          onScroll={handleTrackScroll}
          className="native-scrollbar-hidden flex h-full w-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
        >
          {urls.map((url, index) => (
            <img
              key={`${index}-${url}`}
              src={url}
              alt=""
              draggable="false"
              loading={index === 0 ? 'eager' : 'lazy'}
              decoding="async"
              className="h-full w-full shrink-0 snap-center object-cover"
            />
          ))}
        </div>
      ) : <MediaUnavailable />}

      {multiple && (
        <>
          <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium tabular-nums text-white">{slide + 1}/{urls.length}</span>
          {slide > 0 && (
            <span className="absolute inset-y-0 left-2 flex items-center">
              <button type="button" aria-label="Previous photo" onClick={(event) => { event.stopPropagation(); goToSlide(slide - 1); }} className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white cp-hit">
                <ChevronLeft size={18} aria-hidden />
              </button>
            </span>
          )}
          {slide < urls.length - 1 && (
            <span className="absolute inset-y-0 right-2 flex items-center">
              <button type="button" aria-label="Next photo" onClick={(event) => { event.stopPropagation(); goToSlide(slide + 1); }} className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white cp-hit">
                <ChevronRight size={18} aria-hidden />
              </button>
            </span>
          )}
          <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-2.5 flex justify-center gap-1.5">
            {urls.map((url, index) => <span key={`${index}-${url}`} className={`h-1.5 w-1.5 rounded-full ${index === slide ? 'bg-[#2563EB]' : 'bg-white/55'}`} />)}
          </span>
        </>
      )}

      {isVideo && (userPaused || waitForTap) && !playing && (
        <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/45 text-white"><Play size={30} fill="currentColor" /></span>
        </span>
      )}

      {isVideo && urls[0] && (
        <button
          type="button"
          aria-label={muted ? 'Turn sound on' : 'Mute'}
          aria-pressed={!muted}
          onClick={(event) => { event.stopPropagation(); onToggleMute(); }}
          className="absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white transition active:scale-90 cp-hit"
        >
          {muted ? <VolumeX size={16} aria-hidden /> : <Volume2 size={16} aria-hidden />}
        </button>
      )}

      <FeedPlaybackContext.Provider value={inView && !paused && !audioPaused && pageVisible}>{children}</FeedPlaybackContext.Provider>

      {heartKey > 0 && (
        <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Heart key={heartKey} fill="white" className="cp-heart-pop h-24 w-24 text-white drop-shadow-lg" />
        </span>
      )}
    </div>
  );
}

function MediaUnavailable() {
  return <span className="flex h-full w-full items-center justify-center text-xs text-cp-faint">Media unavailable</span>;
}

/** Caption with the author's name, clamped to two lines until "more" is tapped. */
// A caption under a card: two lines, then "more". With onOpenTag / onOpenMention its #hashtags
// and @mentions are tappable.
// lead: the words are the post (a poll question or a quote without photos), so they read larger,
// without the name in front (the card's header already shows it).
export function ExpandableCaption({ username, text, onOpenProfile = null, onOpenTag = null, onOpenMention = null, lead = false }) {
  const [expanded, setExpanded] = useState(false);
  const body = String(text || '').trim();
  if (!body) return null;
  const long = lead ? body.length > 320 || body.split('\n').length > 6 : body.length > 110 || body.split('\n').length > 2;
  const clamped = long && !expanded;
  const size = lead ? 'text-[16px] leading-relaxed text-cp-ink' : 'text-[15px] leading-[1.4] text-cp-ink';
  return (
    <div className="mt-1">
      <p className={`whitespace-pre-line break-words text-left ${size} ${clamped ? (lead ? 'line-clamp-6' : 'line-clamp-2') : ''}`}>
        {lead ? null : onOpenProfile
          ? <button type="button" onClick={onOpenProfile} className="mr-1 font-semibold text-white">{username}</button>
          : <span className="mr-1 font-semibold text-white">{username}</span>}
        {onOpenTag || onOpenMention ? captionParts(body).map((part, index) => {
          if (part.tag && onOpenTag) {
            return <button key={index} type="button" onClick={() => onOpenTag(part.tag)} className="font-semibold text-cp-link">{part.text}</button>;
          }
          if (part.mention && onOpenMention) {
            return <button key={index} type="button" data-mention="" onClick={() => onOpenMention(part.mention)} className="font-semibold text-cp-link">{part.text}</button>;
          }
          return <React.Fragment key={index}>{part.text}</React.Fragment>;
        }) : body}
      </p>
      {clamped && (
        <button type="button" onClick={() => setExpanded(true)} className="text-[15px] font-medium text-cp-faint">more</button>
      )}
    </div>
  );
}
