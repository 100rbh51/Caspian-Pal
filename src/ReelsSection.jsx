import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Bookmark, Camera, Heart, ImagePlus, MapPin, MessageCircle,
  MoreHorizontal, Music2, Pause, Play, Send, SlidersHorizontal, Tag, Timer, Upload, X, Volume2, VolumeX, Repeat2, Clapperboard,
  Check, ChevronDown, Users
} from 'lucide-react';
import { supabase } from './supabase';
import { EmptyState, ListRowSkeleton, Skeleton, SkeletonGroup } from './travelUi';
import { MAX_VIDEO_UPLOAD_BYTES, prepareMediaForUpload } from './mediaUploadUtils';
import { userError } from './userMessages';
import { useDevicePrefs } from './devicePrefs';
import { APP_FRAME } from './appFrame';

const MediaEditorStudio = lazy(() => import('./MediaEditorStudio'));

const REELS_BUCKET = 'reels';
const MAX_VIDEO_BYTES = MAX_VIDEO_UPLOAD_BYTES;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_MEDIA_FILES = 10;
// Travel-first topics. Older reels tagged with other topics still show under "For You".
const TOPICS = ['For You', 'Travel', 'Mountains', 'Beach', 'Trekking', 'Road Trip', 'Food', 'Heritage', 'Lifestyle', 'Entertainment'];
// The feed dropdown: everything, mutual friends' activity, then one topic.
const FEED_FILTERS = ['For You', 'Friends', ...TOPICS.filter((item) => item !== 'For You')];
const FILTER_NOTES = { 'For You': 'Everything new on Caspian', Friends: 'Posted or liked by mutual friends' };
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const AUDIO_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/webm', 'audio/wav', 'audio/x-wav'];
const MEDIA_FILTERS = {
  Normal: '',
  Vivid: 'saturate(1.3) contrast(1.08)',
  'Golden Hour': 'sepia(.24) saturate(1.2) brightness(1.05)',
  Moody: 'contrast(1.2) saturate(.78) brightness(.92)',
  Vintage: 'sepia(.4) saturate(.78) contrast(.94)',
  'B&W': 'grayscale(1) contrast(1.12)',
  Cyberpunk: 'hue-rotate(285deg) saturate(1.55) contrast(1.1)'
};

const reelFilter = (edits = {}) => {
  const preset = MEDIA_FILTERS[edits.filter] || '';
  return `${preset} brightness(${edits.brightness ?? 100}%) contrast(${edits.contrast ?? 100}%) saturate(${edits.saturation ?? 100}%)`.trim();
};

const getExtension = (file) => {
  const extension = file.name.split('.').pop()?.toLowerCase();
  return extension && /^[a-z0-9]{2,5}$/.test(extension) ? extension : 'bin';
};

const publicUrl = (path) => path
  ? supabase.storage.from(REELS_BUCKET).getPublicUrl(path).data.publicUrl
  : '';

const relativeTime = (value) => {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

const profileName = (profile, fallback = '') =>
  String(profile?.username || fallback || '').trim() || 'Member';

const REEL_COLUMNS = 'id, user_id, username, avatar_url, media_type, media_paths, video_path, caption, topic, location, audio_track, audio_path, cover_path, collaborator_id, trial_reel, source_reel_id, text_overlay, sticker, likes_count, comments_count, views_count, music_title, music_artist, music_cover, music_preview_url, music_start_sec, music_duration, media_edits, created_at';

// Adds your likes, saves, reposts, votes and author details to reel rows, and drops Reels you may
// not see (blocks either way, private accounts you don't follow, accounts hidden from suggestions).
async function enrichReelRows(rows, userId) {
  const reelIds = rows.map((reel) => reel.id);
  const emptyResult = Promise.resolve({ data: [], error: null });
  const [likesResult, savesResult, repostsResult, followsResult, votesResult] = await Promise.all([
    reelIds.length ? supabase.from('reel_likes').select('reel_id').eq('user_id', userId).in('reel_id', reelIds) : emptyResult,
    reelIds.length ? supabase.from('reel_saves').select('reel_id').eq('user_id', userId).in('reel_id', reelIds) : emptyResult,
    reelIds.length ? supabase.from('reposts').select('user_id,reel_id,created_at').in('reel_id', reelIds).order('created_at', { ascending: false }).limit(2000) : emptyResult,
    supabase.from('follows').select('following_id,status').eq('follower_id', userId),
    reelIds.length ? supabase.rpc('get_reel_vote_results', { p_reel_ids: reelIds }) : emptyResult
  ]);
  const latestRepostersByReel = new Map();
  (repostsResult.data || []).forEach((repost) => {
    if (repost.reel_id && !latestRepostersByReel.has(repost.reel_id)) {
      latestRepostersByReel.set(repost.reel_id, repost.user_id);
    }
  });
  const profileIds = [...new Set([
    userId,
    ...rows.flatMap((reel) => [reel.user_id, reel.collaborator_id].filter(Boolean)),
    ...latestRepostersByReel.values()
  ])];
  const profilesResult = profileIds.length
    ? await supabase.from('profiles').select('id, username, avatar_url, is_private, privacy_settings, blocked_users, muted_users').in('id', profileIds)
    : { data: [], error: null };
  const relatedError = likesResult.error || savesResult.error || repostsResult.error || followsResult.error || profilesResult.error || votesResult.error;
  const profiles = new Map((profilesResult.data || []).map((profile) => [profile.id, profile]));
  const voteResults = new Map((votesResult.data || []).map((result) => [result.reel_id, result]));
  const acceptedFollowing = new Set((followsResult.data || []).filter((row) => row.status === 'accepted').map((row) => row.following_id));
  const pendingFollowing = new Set((followsResult.data || []).filter((row) => row.status === 'pending').map((row) => row.following_id));
  const ownProfile = profiles.get(userId);
  const blockedIds = new Set(ownProfile?.blocked_users || []);
  const loadedReels = rows.filter((reel) => {
    if (reel.user_id === userId) return true;
    const owner = profiles.get(reel.user_id);
    if (blockedIds.has(reel.user_id) || (owner?.blocked_users || []).includes(userId)) return false;
    if (owner?.is_private && !acceptedFollowing.has(reel.user_id)) return false;
    if (!acceptedFollowing.has(reel.user_id) && owner?.privacy_settings?.account_suggestions === false) return false;
    return true;
  }).map((reel) => {
    const paths = reel.media_paths?.length ? reel.media_paths : reel.video_path ? [reel.video_path] : [];
    const author = profiles.get(reel.user_id);
    const collaborator = reel.collaborator_id ? profiles.get(reel.collaborator_id) : null;
    const reelReposts = (repostsResult.data || []).filter((repost) => repost.reel_id === reel.id);
    const visibleReposter = reelReposts.find((repost) => {
      if (repost.user_id === userId) return true;
      const reposter = profiles.get(repost.user_id);
      return !blockedIds.has(repost.user_id)
        && !(reposter?.blocked_users || []).includes(userId);
    });
    return {
      ...reel,
      media_type: reel.media_type || 'video',
      media_urls: paths.map(publicUrl),
      cover_url: publicUrl(reel.cover_path),
      audio_url: reel.music_preview_url || publicUrl(reel.audio_path),
      audio_track: reel.music_title || reel.audio_track,
      author_username: profileName(author, reel.username),
      author_avatar: author?.avatar_url || reel.avatar_url || '',
      author_is_private: Boolean(author?.is_private),
      author_privacy_settings: author?.privacy_settings || {},
      collaborator_username: collaborator?.username || '',
      liked_by_me: (likesResult.data || []).some((like) => like.reel_id === reel.id),
      saved_by_me: (savesResult.data || []).some((save) => save.reel_id === reel.id),
      reposted_by_me: reelReposts.some((repost) => repost.user_id === userId),
      repost_count: reelReposts.length,
      reposted_by_username: visibleReposter
        ? profileName(profiles.get(visibleReposter.user_id))
        : '',
      vote_counts: voteResults.get(reel.id)?.option_counts || [0, 0],
      vote_total: voteResults.get(reel.id)?.vote_total || 0,
      slider_average: voteResults.get(reel.id)?.slider_average || 0,
      current_vote: voteResults.get(reel.id)?.current_option_index !== null
        && voteResults.get(reel.id)?.current_option_index !== undefined
        ? {
            user_id: userId,
            option_index: voteResults.get(reel.id).current_option_index,
            slider_value: voteResults.get(reel.id).current_slider_value
          }
        : voteResults.get(reel.id)?.current_slider_value !== null
          && voteResults.get(reel.id)?.current_slider_value !== undefined
          ? {
              user_id: userId,
              option_index: null,
              slider_value: voteResults.get(reel.id).current_slider_value
            }
          : null
    };
  });
  return {
    reels: loadedReels,
    likedIds: (likesResult.data || []).map((like) => like.reel_id),
    savedIds: (savesResult.data || []).map((save) => save.reel_id),
    following: [...acceptedFollowing],
    pending: [...pendingFollowing],
    error: relatedError || null
  };
}

const fitCover = (context, source, width, height) => {
  const sourceWidth = source.videoWidth || source.naturalWidth || source.width;
  const sourceHeight = source.videoHeight || source.naturalHeight || source.height;
  if (!sourceWidth || !sourceHeight) return;
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  context.drawImage(source, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
};

const createRoyaltyFreeTrack = async (style) => {
  const AudioContextConstructor = window.OfflineAudioContext;
  if (!AudioContextConstructor) throw new Error('Built-in audio generation is not supported in this browser.');
  const sampleRate = 22050;
  const duration = 8;
  const context = new AudioContextConstructor(1, sampleRate * duration, sampleRate);
  const master = context.createGain();
  master.gain.value = 0.45;
  master.connect(context.destination);
  const ambient = style === 'Ambient pad';
  const notes = ambient ? [130.81, 164.81, 196, 146.83] : [261.63, 329.63, 392, 329.63, 293.66, 349.23, 440, 349.23];
  const interval = ambient ? 1.8 : 0.8;
  notes.forEach((frequency, index) => {
    const start = index * interval;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = ambient ? 'sine' : 'triangle';
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.linearRampToValueAtTime(ambient ? 0.12 : 0.07, start + 0.12);
    envelope.gain.exponentialRampToValueAtTime(0.0001, Math.min(start + (ambient ? 2.2 : 0.62), duration));
    oscillator.connect(envelope);
    envelope.connect(master);
    oscillator.start(start);
    oscillator.stop(Math.min(start + (ambient ? 2.25 : 0.68), duration));
  });
  const audio = await context.startRendering();
  const samples = audio.getChannelData(0);
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset, value) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(44 + index * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return new File([buffer], `${style.toLowerCase().replace(/\s+/g, '-')}.wav`, { type: 'audio/wav' });
};

// "For You ▾": picks the Reels feed. A small menu under the pill, inside the Reels screen.
function FeedFilterMenu({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-reels-filter={value}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Reels feed: ${value}`}
        onClick={() => setOpen((current) => !current)}
        className="flex h-8 items-center gap-1 rounded-full bg-white/10 pl-3.5 pr-2.5 text-[13px] font-semibold text-white transition active:scale-95"
      >
        {value}
        <ChevronDown size={15} strokeWidth={2.4} className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" aria-label="Choose Reels feed" data-reels-filter-menu="" className="cp-pop-in absolute left-0 top-[calc(100%+8px)] z-30 w-56 overflow-hidden rounded-2xl border border-white/[0.1] bg-zinc-900 py-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
          {FEED_FILTERS.map((option) => (
            <React.Fragment key={option}>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={value === option}
                onClick={() => { setOpen(false); onChange(option); }}
                className="flex w-full items-center gap-3 px-3.5 py-2 text-left transition hover:bg-white/[0.05] active:bg-white/[0.08]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-white">{option}</span>
                  {FILTER_NOTES[option] && <span className="block text-[11px] text-zinc-400">{FILTER_NOTES[option]}</span>}
                </span>
                {value === option && <Check size={16} strokeWidth={2.6} className="shrink-0 text-[#60A5FA]" />}
              </button>
              {option === 'Friends' && <div role="separator" className="mx-3.5 my-1 h-px bg-white/[0.08]" />}
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

function ReelCard({
  reel,
  userId,
  scrollerRef,
  activeReelId,
  isTabActive,
  onVisibilityChange,
  isFollowing,
  isFollowPending,
  onLike,
  onComment,
  onShare,
  onSave,
  onRepost,
  onFollow,
  onMore,
  onVote,
  onView,
  likedBusy,
  savedBusy,
  repostBusy,
  friendTag = null
}) {
  const [visible, setVisible] = useState(false);
  // Within about one screen of the viewport: only then does the card hold its video source.
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  const [muted, setMuted] = useState(true);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [sliderDraft, setSliderDraft] = useState(50);
  const [menuOpen, setMenuOpen] = useState(false);
  const [heartPop, setHeartPop] = useState(false);
  const cardRef = useRef(null);
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const lastTapAt = useRef(0);
  const touchStartX = useRef(null);
  const currentVote = reel.current_vote;
  const sticker = reel.sticker;
  const mediaEdits = reel.media_edits || {};
  const trimStart = Number(mediaEdits.trimStart) || 0;
  const trimEnd = Number(mediaEdits.trimEnd) || 0;
  const musicStart = Number(reel.music_start_sec) || 0;
  const musicDuration = Number(reel.music_duration) || 30;
  const originalVolume = Math.max(0, Math.min(100, Number(mediaEdits.originalVolume ?? 100)));
  const addedMusicVolume = Math.max(0, Math.min(100, Number(mediaEdits.musicVolume ?? 100)));
  const optionVotes = reel.vote_counts || [0, 0];
  const voteTotal = reel.vote_total || 0;

  const handleMediaTap = () => {
    const now = Date.now();
    if (now - lastTapAt.current < 350) {
      onLike(reel.id, true);
      setHeartPop(true);
      window.setTimeout(() => setHeartPop(false), 850);
    }
    lastTapAt.current = now;
  };

  const handleAudio = () => {
    if (reel.audio_url) {
      setAudioPlaying((playing) => !playing);
      return;
    }
    setMuted((previous) => !previous);
  };

  const handleTouchEnd = (event) => {
    if (touchStartX.current === null || reel.media_type !== 'slideshow') return;
    const delta = event.changedTouches[0].clientX - touchStartX.current;
    if (Math.abs(delta) > 40) {
      setSlideIndex((index) => Math.min(
        reel.media_urls.length - 1,
        Math.max(0, index + (delta < 0 ? 1 : -1))
      ));
    }
    touchStartX.current = null;
  };

  useEffect(() => {
    if (!cardRef.current || !('IntersectionObserver' in window)) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      const isNowVisible = entry.isIntersecting && entry.intersectionRatio >= 0.6;
      setVisible(isNowVisible);
      onVisibilityChange?.(reel.id, isNowVisible);
    }, { root: scrollerRef?.current || null, threshold: [0, 0.6, 1] });
    observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, [onVisibilityChange, reel.id, scrollerRef]);

  useEffect(() => {
    if (!cardRef.current || reel.media_type !== 'video' || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: scrollerRef?.current || null,
      rootMargin: '100% 0px'
    });
    observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, [reel.media_type, scrollerRef]);

  const isActiveReel = visible && isTabActive && activeReelId === reel.id;
  // Data saver (Settings → Storage and data): only the Reel on screen loads.
  const { dataSaver } = useDevicePrefs();
  const loadMedia = dataSaver ? visible : near || visible;

  // Far-away reels drop their source; load() with no source frees the buffered video and its decoder.
  useEffect(() => {
    const video = videoRef.current;
    if (!loadMedia && video && video.currentSrc) video.load();
  }, [loadMedia]);

  useEffect(() => {
    if (!isActiveReel) {
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.muted = true;
      }
      audioRef.current?.pause();
      return undefined;
    }
    if (reel.media_type === 'video' && videoRef.current) {
      const video = videoRef.current;
      video.muted = muted;
      video.playbackRate = Number(mediaEdits.speed) || 1;
      video.volume = originalVolume / 100;
      const segmentStart = Math.min(trimStart, video.duration || trimStart);
      if (video.currentTime < segmentStart || (trimEnd > segmentStart && video.currentTime >= trimEnd)) {
        video.currentTime = segmentStart;
      }
      video.play().catch(() => {});
    }
    const timer = setTimeout(() => onView(reel.id), 2000);
    return () => clearTimeout(timer);
  }, [isActiveReel, loadMedia, muted, reel.id, reel.media_type, onView, mediaEdits.speed, originalVolume, trimEnd, trimStart]);

  useEffect(() => {
    if (!isActiveReel || reel.media_type !== 'slideshow' || reel.media_urls.length < 2) return undefined;
    const timer = setInterval(() => {
      setSlideIndex((index) => (index + 1) % reel.media_urls.length);
    }, 3500);
    return () => clearInterval(timer);
  }, [isActiveReel, reel.media_type, reel.media_urls.length]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;
    if (!isActiveReel || !audioPlaying) {
      audio.pause();
      return undefined;
    }
    const start = () => {
      audio.currentTime = Math.min(musicStart, Math.max(0, audio.duration - 0.1));
      audio.volume = addedMusicVolume / 100;
      audio.play().catch(() => setAudioPlaying(false));
    };
    const stopAtClipEnd = () => {
      if (audio.currentTime >= Math.min(audio.duration || Infinity, musicStart + musicDuration)) {
        audio.pause();
        setAudioPlaying(false);
      }
    };
    if (audio.readyState >= 1) start();
    else audio.addEventListener('loadedmetadata', start, { once: true });
    audio.addEventListener('timeupdate', stopAtClipEnd);
    return () => {
      audio.removeEventListener('loadedmetadata', start);
      audio.removeEventListener('timeupdate', stopAtClipEnd);
    };
  }, [addedMusicVolume, audioPlaying, isActiveReel, musicDuration, musicStart]);

  return (
    <article ref={cardRef} className="relative h-full min-h-full snap-start overflow-hidden bg-black text-white">
      <div
        className="absolute inset-0 bg-black"
        onClick={handleMediaTap}
        onTouchStart={(event) => { touchStartX.current = event.touches[0].clientX; }}
        onTouchEnd={handleTouchEnd}
      >
        {reel.media_type === 'video'
          ?           <video
              ref={videoRef}
              src={loadMedia ? reel.media_urls[0] : undefined}
              poster={reel.cover_url || undefined}
              autoPlay={isActiveReel}
              muted={!isActiveReel || muted}
              playsInline
              preload={isActiveReel ? (dataSaver ? 'metadata' : 'auto') : loadMedia && !dataSaver ? 'metadata' : 'none'}
              onLoadedMetadata={(event) => {
                if (trimStart > 0) event.currentTarget.currentTime = Math.min(trimStart, event.currentTarget.duration || trimStart);
                event.currentTarget.playbackRate = Number(mediaEdits.speed) || 1;
                event.currentTarget.volume = originalVolume / 100;
              }}
              onTimeUpdate={(event) => {
                if (trimEnd > trimStart && event.currentTarget.currentTime >= trimEnd) {
                  event.currentTarget.currentTime = trimStart;
                  if (isActiveReel) event.currentTarget.play().catch(() => {});
                }
              }}
              onEnded={(event) => {
                event.currentTarget.currentTime = trimEnd > trimStart ? trimStart : 0;
                if (isActiveReel) event.currentTarget.play().catch(() => {});
              }}
              className="h-full w-full object-cover"
              style={{ filter: reelFilter(mediaEdits) }}
            />
          : <img
              src={reel.media_urls[slideIndex] || reel.cover_url}
              alt=""
              loading="lazy"
              decoding="async"
              draggable="false"
              className="h-full w-full object-cover"
              style={{ filter: reelFilter(reel.media_edits || {}) }}
            />}
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,0.25),transparent,rgba(0,0,0,0.75))]" />
        {(mediaEdits.overlayText || reel.text_overlay?.text) && <span
          className="pointer-events-none absolute z-[2] max-w-[85%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/55 px-3 py-1.5 text-center text-sm font-bold"
          style={{
            left: `${mediaEdits.overlayPosition?.x ?? reel.text_overlay?.position?.x ?? 50}%`,
            top: `${mediaEdits.overlayPosition?.y ?? reel.text_overlay?.position?.y ?? 50}%`,
            fontFamily: mediaEdits.font || 'Arial'
          }}
        >{mediaEdits.overlayText || reel.text_overlay?.text}{mediaEdits.overlayEmoji ? ` ${mediaEdits.overlayEmoji}` : ''}</span>}
      </div>

      {/* Scrims keep controls and captions readable on bright footage. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[linear-gradient(to_bottom,rgba(0,0,0,0.6),transparent)]" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-[linear-gradient(to_top,rgba(0,0,0,0.85),rgba(0,0,0,0.4),transparent)]" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-[linear-gradient(to_left,rgba(0,0,0,0.35),transparent)]" />
      <div className="absolute bottom-4 right-2 z-10 flex flex-col items-center gap-4 tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)]">
        <button aria-label={reel.liked_by_me ? 'Unlike Reel' : 'Like Reel'} onClick={() => onLike(reel.id, false)} disabled={likedBusy} className="flex flex-col items-center gap-1">
          <Heart size={27} fill={reel.liked_by_me ? 'currentColor' : 'none'} className={reel.liked_by_me ? 'text-rose-500' : 'text-white'} />
          <span className="text-[11px] font-semibold">{reel.author_privacy_settings?.hide_like_counts && reel.user_id !== userId ? '—' : reel.likes_count || 0}</span>
        </button>
        <button aria-label="View comments" onClick={() => onComment(reel)} className="flex flex-col items-center gap-1">
          <MessageCircle size={26} />
          <span className="text-[11px] font-semibold">{reel.comments_count || 0}</span>
        </button>
        <button
          aria-label={reel.reposted_by_me ? 'Reposted ✓, undo Reel repost' : 'Repost Reel'}
          aria-pressed={Boolean(reel.reposted_by_me)}
          onClick={() => onRepost(reel.id)}
          disabled={repostBusy}
          className={`flex flex-col items-center gap-1 disabled:opacity-60 ${reel.reposted_by_me ? 'text-emerald-400' : 'text-white'}`}
        >
          <Repeat2 size={25} />
          <span className="text-[10px]">{reel.repost_count || 0}</span>
          {reel.reposted_by_me && <span className="text-[9px]">Reposted ✓</span>}
        </button>
        <button aria-label="Share Reel" onClick={() => onShare(reel)} className="flex flex-col items-center gap-1">
          <Send size={25} />
          <span className="text-[10px]">Share</span>
        </button>
        <button aria-label={reel.saved_by_me ? 'Unsave Reel' : 'Save Reel'} onClick={() => onSave(reel.id)} disabled={savedBusy} className="flex flex-col items-center gap-1">
          <Bookmark size={25} fill={reel.saved_by_me ? 'currentColor' : 'none'} />
          <span className="text-[10px]">Save</span>
        </button>
        <div className="relative">
          <button aria-label="Reel options" onClick={() => setMenuOpen((open) => !open)} className="p-1">
            <MoreHorizontal size={27} />
          </button>
          {menuOpen && (
            <div className="absolute bottom-0 right-10 z-30 w-52 overflow-hidden rounded-2xl border border-white/[0.08] bg-cp-card py-1 shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
              {reel.author_privacy_settings?.allow_remix !== false && <button onClick={() => { setMenuOpen(false); onMore(reel, 'remix'); }} className="w-full px-3 py-2.5 text-left text-xs text-white hover:bg-white/5">Remix / Stitch this Reel</button>}
              <button onClick={() => { setMenuOpen(false); onMore(reel, 'template'); }} className="w-full px-3 py-2.5 text-left text-xs text-white hover:bg-white/5">Use as Template</button>
              {reel.user_id === userId
                ? <button onClick={() => { setMenuOpen(false); onMore(reel, 'delete'); }} className="w-full px-3 py-2.5 text-left text-xs font-semibold text-rose-400 hover:bg-white/5">Delete</button>
                : <button onClick={() => { setMenuOpen(false); onMore(reel, 'not-interested'); }} className="w-full px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/5">Not interested</button>}
            </div>
          )}
        </div>
        <button aria-label={reel.audio_url ? 'Toggle added audio' : muted ? 'Unmute original audio' : 'Mute original audio'} onClick={handleAudio} className="relative flex h-10 w-10 items-center justify-center rounded-full border border-white/60 bg-black/50">
          <span className="absolute inset-0 rounded-full border border-dashed border-white/60 animate-spin" />
          <Music2 size={17} />
          {reel.audio_url && <audio ref={audioRef} src={reel.audio_url} />}
        </button>
        {reel.audio_url && reel.media_type === 'video' && <button
          aria-label={muted ? 'Unmute original video audio' : 'Mute original video audio'}
          onClick={(event) => { event.stopPropagation(); setMuted((value) => !value); }}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-white/50 bg-black/50"
        >{muted ? <VolumeX size={15} /> : <Volume2 size={15} />}</button>}
      </div>

      <div className="absolute bottom-5 left-3 right-[4.5rem] z-10 space-y-3 [text-shadow:0_1px_3px_rgba(0,0,0,0.65)]">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-cp-raised text-xs font-bold ring-2 ring-white/80">
            {reel.author_avatar
              ? <img src={reel.author_avatar} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              : reel.author_username.slice(0, 1).toUpperCase()}
          </span>
          <span className="max-w-[45%] truncate text-sm font-bold">@{reel.author_username}</span>
          {reel.collaborator_username && (
            <span className="rounded-full border border-white/60 px-2 py-0.5 text-[9px] font-semibold">with @{reel.collaborator_username}</span>
          )}
          {reel.user_id !== userId && (
            <button onClick={() => onFollow(reel.user_id)} className="shrink-0 rounded-full border border-white/70 bg-white/10 px-2.5 py-1 text-[10px] font-bold backdrop-blur-sm transition active:scale-95">
              {isFollowing ? 'Following' : isFollowPending ? 'Requested' : 'Follow'}
            </button>
          )}
        </div>
        {friendTag && (
          <p data-friend-tag={friendTag.kind} className="flex w-fit max-w-full items-center gap-1.5 rounded-full bg-black/40 px-2 py-0.5 text-[10px] font-semibold text-white/90 backdrop-blur-sm">
            {friendTag.kind === 'liked'
              ? <Heart size={11} fill="currentColor" className="shrink-0 text-rose-400" />
              : friendTag.kind === 'reposted'
                ? <Repeat2 size={11} className="shrink-0 text-emerald-400" />
                : <Users size={11} className="shrink-0 text-sky-300" />}
            <span className="truncate">{friendTag.kind === 'liked' ? 'Liked by' : friendTag.kind === 'reposted' ? 'Reposted by' : 'Posted by'} @{friendTag.username.replace(/^@/, '')}</span>
          </p>
        )}
        {reel.caption && <p className="line-clamp-3 text-left text-[13px] leading-snug">{reel.caption}</p>}
        {reel.location && <p className="flex items-center gap-1 text-[11px]"><MapPin size={12} />{reel.location}</p>}
        {/* In Friends, the friend tag already names who reposted it. */}
        {reel.repost_count > 0 && reel.reposted_by_username && friendTag?.kind !== 'reposted' && (
          <p className="flex items-center gap-1.5 text-[10px] text-white/70">
            <Repeat2 size={12} className="text-emerald-400" />
            Reposted by @{reel.reposted_by_username.replace(/^@/, '')}
          </p>
        )}

        {sticker?.type && (
          <div className="max-w-[250px] rounded-xl border border-white/20 bg-zinc-950/95 p-3">
            <p className="mb-2 text-left text-xs font-bold">{sticker.question || sticker.emoji || 'Vote'}</p>
            {sticker.type === 'slider' ? (
              <div>
                <input aria-label="Emoji slider vote" type="range" min="0" max="100" value={currentVote?.slider_value ?? sliderDraft} onChange={(event) => setSliderDraft(Number(event.target.value))} className="w-full accent-pink-500" />
                <div className="flex items-center justify-between text-[10px] text-zinc-300">
                  <span>{sticker.emoji || '😍'}</span>
                  {currentVote
                    ? <span>Average {Math.round(reel.slider_average || 0)}%</span>
                    : <button onClick={() => onVote(reel.id, null, sliderDraft)} className="font-bold text-sky-300">Submit</button>}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                {(sticker.options || []).map((option, index) => {
                  const percentage = voteTotal ? Math.round((optionVotes[index] / voteTotal) * 100) : 0;
                  return (
                    <button
                      key={`${option}-${index}`}
                      disabled={Boolean(currentVote)}
                      onClick={() => onVote(reel.id, index, null)}
                      className="relative w-full overflow-hidden rounded-md border border-white/20 px-2.5 py-2 text-left text-[11px] disabled:opacity-100"
                    >
                      {currentVote && <span className="absolute inset-y-0 left-0 bg-white/15" style={{ width: `${percentage}%` }} />}
                      <span className="relative flex items-center justify-between gap-2">
                        <span>{option}</span>
                        {currentVote && <span>{percentage}%</span>}
                      </span>
                    </button>
                  );
                })}
                {currentVote && <p className="text-right text-[9px] text-zinc-400">{voteTotal} votes</p>}
              </div>
            )}
          </div>
        )}
        <div className="flex items-center gap-2 overflow-hidden text-[11px] text-white/85">
          <Music2 size={13} className="shrink-0" />
          <span className="reel-marquee whitespace-nowrap">{reel.music_title ? `${reel.music_title}${reel.music_artist ? ` · ${reel.music_artist}` : ''}` : reel.audio_track || `Original audio · @${reel.author_username}`}</span>
        </div>
        <p className="text-[10px] font-medium text-white/75">{reel.author_privacy_settings?.hide_like_counts && reel.user_id !== userId ? 'Views hidden' : `${reel.views_count || 0} views`} · {relativeTime(reel.created_at)}</p>
      </div>

      {reel.media_type === 'slideshow' && reel.media_urls.length > 1 && (
        <div className="absolute top-1/2 left-1/2 z-10 flex -translate-x-1/2 gap-1.5">
          {reel.media_urls.map((_, index) => (
            <button key={index} aria-label={`Show slide ${index + 1}`} onClick={() => setSlideIndex(index)} className={`h-1.5 w-1.5 rounded-full ${index === slideIndex ? 'bg-white' : 'bg-white/50'}`} />
          ))}
        </div>
      )}
      {reel.trial_reel && <span className="absolute left-3 top-3 z-10 rounded-full bg-black/50 px-2 py-1 text-[9px] font-semibold">Trial Reel</span>}
      {heartPop && <span className="pointer-events-none absolute left-1/2 top-1/3 z-20 -translate-x-1/2 rounded-full bg-black/35 p-4 text-rose-500 animate-[postHeartPop_850ms_ease-out_forwards]"><Heart size={54} fill="currentColor" /></span>}
    </article>
  );
}

export default function ReelsSection({ currentUser, onShareToMessages = null, refreshToken = 0, isActive = true, openStudioToken = 0 }) {
  const [reels, setReels] = useState([]);
  const [activeReelId, setActiveReelId] = useState(null);
  const [likedReelIds, setLikedReelIds] = useState([]);
  const [savedReelIds, setSavedReelIds] = useState([]);
  const [followingIds, setFollowingIds] = useState([]);
  const [pendingFollowIds, setPendingFollowIds] = useState([]);
  const [loading, setLoading] = useState(Boolean(currentUser?.id));
  const [error, setError] = useState('');
  const [topic, setTopic] = useState('For You');
  // Friends feed: its own list, since friends' Reels and likes reach past the pages loaded for For You.
  const [friendFeed, setFriendFeed] = useState({ status: 'idle', reels: [], activity: {}, friends: 0, message: '' });
  const [hiddenReelIds, setHiddenReelIds] = useState([]);
  const [studioOpen, setStudioOpen] = useState(false);
  const [sourceReel, setSourceReel] = useState(null);
  const [commentsReel, setCommentsReel] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentError, setCommentError] = useState('');
  const [toast, setToast] = useState('');
  const [busyLikeId, setBusyLikeId] = useState(null);
  const [busySaveId, setBusySaveId] = useState(null);
  const [busyRepostId, setBusyRepostId] = useState(null);
  const [hasMoreReels, setHasMoreReels] = useState(true);
  const [loadingMoreReels, setLoadingMoreReels] = useState(false);
  const userId = currentUser?.id || null;
  const feedLoading = Boolean(userId && loading);
  const likedPending = useRef(new Set());
  const savedPending = useRef(new Set());
  const repostPending = useRef(new Set());
  const viewPending = useRef(new Set());
  const viewedThisSession = useRef(new Set());
  const commentSending = useRef(false);
  const scrollerRef = useRef(null);
  const reelPageRef = useRef(0);
  const loadMorePendingRef = useRef(false);
  const refreshTokenRef = useRef(refreshToken);
  const friendMode = topic === 'Friends';

  // A like, save, repost, comment, view or delete changes the Reel in both lists.
  const updateReels = useCallback((change) => {
    setReels(change);
    setFriendFeed((feed) => ({ ...feed, reels: change(feed.reels) }));
  }, []);
  const findReel = (reelId) => reels.find((reel) => reel.id === reelId) || friendFeed.reels.find((reel) => reel.id === reelId);

  const notify = useCallback((text) => {
    setToast(text);
    window.setTimeout(() => setToast(''), 3000);
  }, []);

  const loadReels = useCallback(async (silent = false, append = false) => {
    if (!userId) {
      setReels([]);
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    setError('');
    const page = append ? reelPageRef.current + 1 : 0;
    if (!append) reelPageRef.current = 0;
    const { data: rows, error: loadError } = await supabase
      .from('reels')
      .select(REEL_COLUMNS)
      .order('created_at', { ascending: false })
      .range(page * 10, page * 10 + 9);
    if (loadError) {
      console.error('Reels load error:', loadError.message);
      setError(userError(`Could not load Reels.`, loadError));
      setLoading(false);
      return;
    }
    reelPageRef.current = page;
    setHasMoreReels((rows || []).length === 10);

    const enriched = await enrichReelRows(rows || [], userId);
    if (enriched.error) {
      console.error('Reels related data load error:', enriched.error.message);
      setError(userError(`Could not load all Reel activity.`, enriched.error));
    }
    const loadedReels = enriched.reels;
    setReels((previous) => append
      ? [...previous, ...loadedReels.filter((reel) => !previous.some((item) => item.id === reel.id))]
      : loadedReels);
    setLikedReelIds((previous) => append
      ? [...new Set([...previous, ...enriched.likedIds])]
      : enriched.likedIds);
    setSavedReelIds((previous) => append
      ? [...new Set([...previous, ...enriched.savedIds])]
      : enriched.savedIds);
    setFollowingIds(enriched.following);
    setPendingFollowIds(enriched.pending);
    setLoading(false);
  }, [userId]);

  // Friends: Reels posted by mutual friends (you follow each other) and Reels they liked or
  // reposted, newest activity first. A friend who turned off activity status doesn't share likes.
  const loadFriendReels = useCallback(async () => {
    if (!userId) return;
    setFriendFeed((feed) => ({ ...feed, status: feed.status === 'ready' ? 'refreshing' : 'loading' }));
    const fail = (stage, failure) => {
      console.error(`Friends Reels: ${stage} could not load:`, failure.message);
      setFriendFeed((feed) => ({ ...feed, status: 'error', message: userError('Could not load Reels from friends.', failure) }));
    };
    const [followingResult, followersResult] = await Promise.all([
      supabase.from('follows').select('following_id').eq('follower_id', userId).eq('status', 'accepted'),
      supabase.from('follows').select('follower_id').eq('following_id', userId).eq('status', 'accepted')
    ]);
    if (followingResult.error || followersResult.error) {
      fail('follows', followingResult.error || followersResult.error);
      return;
    }
    const following = new Set((followingResult.data || []).map((row) => row.following_id));
    const mutual = [...new Set((followersResult.data || []).map((row) => row.follower_id))]
      .filter((id) => id !== userId && following.has(id))
      .slice(0, 300);
    if (!mutual.length) {
      setFriendFeed({ status: 'ready', reels: [], activity: {}, friends: 0, message: '' });
      return;
    }
    const [postedResult, likedResult, repostedResult, friendsResult] = await Promise.all([
      supabase.from('reels').select(REEL_COLUMNS).in('user_id', mutual).order('created_at', { ascending: false }).limit(30),
      supabase.from('reel_likes').select('reel_id,user_id,created_at').in('user_id', mutual).order('created_at', { ascending: false }).limit(80),
      supabase.from('reposts').select('reel_id,user_id,created_at').in('user_id', mutual).not('reel_id', 'is', null).order('created_at', { ascending: false }).limit(80),
      supabase.from('profiles').select('id,username,privacy_settings').in('id', mutual)
    ]);
    const activityError = postedResult.error || likedResult.error || repostedResult.error || friendsResult.error;
    if (activityError) {
      fail('activity', activityError);
      return;
    }
    const friends = new Map((friendsResult.data || []).map((profile) => [profile.id, profile]));
    const RANK = { posted: 3, reposted: 2, liked: 1 };
    const activity = {};
    // One tag per Reel (posted beats reposted beats liked); its newest activity sets the order.
    const note = (reelId, kind, friendId, at) => {
      const time = Date.parse(at) || 0;
      const current = activity[reelId];
      if (!current) {
        activity[reelId] = { kind, username: profileName(friends.get(friendId)), at: time };
        return;
      }
      if (RANK[kind] > RANK[current.kind]) Object.assign(current, { kind, username: profileName(friends.get(friendId)) });
      current.at = Math.max(current.at, time);
    };
    (postedResult.data || []).forEach((reel) => note(reel.id, 'posted', reel.user_id, reel.created_at));
    (repostedResult.data || []).forEach((row) => note(row.reel_id, 'reposted', row.user_id, row.created_at));
    (likedResult.data || []).forEach((row) => {
      if (friends.get(row.user_id)?.privacy_settings?.activity_feed !== false) note(row.reel_id, 'liked', row.user_id, row.created_at);
    });
    const postedIds = new Set((postedResult.data || []).map((reel) => reel.id));
    const missingIds = Object.keys(activity).filter((id) => !postedIds.has(id)).slice(0, 60);
    const extraResult = missingIds.length
      ? await supabase.from('reels').select(REEL_COLUMNS).in('id', missingIds)
      : { data: [], error: null };
    if (extraResult.error) {
      fail('liked Reels', extraResult.error);
      return;
    }
    const enriched = await enrichReelRows([...(postedResult.data || []), ...(extraResult.data || [])], userId);
    if (enriched.error) console.error('Friends Reels: related data load error:', enriched.error.message);
    const ordered = enriched.reels
      .filter((reel) => activity[reel.id])
      .sort((first, second) => activity[second.id].at - activity[first.id].at);
    setLikedReelIds((previous) => [...new Set([...previous, ...enriched.likedIds])]);
    setSavedReelIds((previous) => [...new Set([...previous, ...enriched.savedIds])]);
    setFriendFeed({ status: 'ready', reels: ordered, activity, friends: mutual.length, message: '' });
  }, [userId]);

  const selectTopic = (next) => {
    setTopic(next);
    setActiveReelId(null);
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
    if (next === 'Friends') void loadFriendReels();
  };

  const loadMoreReels = useCallback(async () => {
    if (!hasMoreReels || loading || error || loadMorePendingRef.current) return;
    loadMorePendingRef.current = true;
    setLoadingMoreReels(true);
    try {
      await loadReels(true, true);
    } finally {
      loadMorePendingRef.current = false;
      setLoadingMoreReels(false);
    }
  }, [error, hasMoreReels, loadReels, loading]);

  const handleLike = async (reelId, forceLike = false) => {
    if (!userId || likedPending.current.has(reelId)) return;
    const shownLike = findReel(reelId);
    const wasLiked = shownLike ? Boolean(shownLike.liked_by_me) : likedReelIds.includes(reelId);
    if (forceLike && wasLiked) return;
    const nextLiked = forceLike || !wasLiked;
    likedPending.current.add(reelId);
    setBusyLikeId(reelId);
    setLikedReelIds((previous) => nextLiked
      ? [...previous.filter((id) => id !== reelId), reelId]
      : previous.filter((id) => id !== reelId));
    updateReels((previous) => previous.map((reel) => reel.id === reelId
      ? { ...reel, liked_by_me: nextLiked, likes_count: Math.max(0, reel.likes_count + (nextLiked ? 1 : -1)) }
      : reel));
    const result = nextLiked
      ? await supabase.from('reel_likes').insert({ reel_id: reelId, user_id: userId })
      : await supabase.from('reel_likes').delete().eq('reel_id', reelId).eq('user_id', userId);
    likedPending.current.delete(reelId);
    setBusyLikeId(null);
    if (result.error) {
      console.error('Reel like error:', result.error.message);
      setLikedReelIds((previous) => wasLiked
        ? [...previous.filter((id) => id !== reelId), reelId]
        : previous.filter((id) => id !== reelId));
      updateReels((previous) => previous.map((reel) => reel.id === reelId
        ? { ...reel, liked_by_me: wasLiked, likes_count: Math.max(0, reel.likes_count + (wasLiked ? 1 : -1)) }
        : reel));
      notify(userError(`Reel like could not be saved.`, result.error));
    }
  };

  const handleSave = async (reelId) => {
    if (!userId || savedPending.current.has(reelId)) return;
    const shownSave = findReel(reelId);
    const wasSaved = shownSave ? Boolean(shownSave.saved_by_me) : savedReelIds.includes(reelId);
    savedPending.current.add(reelId);
    setBusySaveId(reelId);
    setSavedReelIds((previous) => wasSaved
      ? previous.filter((id) => id !== reelId)
      : [...previous, reelId]);
    updateReels((previous) => previous.map((reel) => reel.id === reelId ? { ...reel, saved_by_me: !wasSaved } : reel));
    const result = wasSaved
      ? await supabase.from('reel_saves').delete().eq('reel_id', reelId).eq('user_id', userId)
      : await supabase.from('reel_saves').insert({ reel_id: reelId, user_id: userId });
    savedPending.current.delete(reelId);
    setBusySaveId(null);
    if (result.error) {
      console.error('Reel save error:', result.error.message);
      setSavedReelIds((previous) => wasSaved
        ? [...previous.filter((id) => id !== reelId), reelId]
        : previous.filter((id) => id !== reelId));
      updateReels((previous) => previous.map((reel) => reel.id === reelId ? { ...reel, saved_by_me: wasSaved } : reel));
      notify(userError(`Reel save could not be updated.`, result.error));
    }
  };

  const handleRepost = async (reelId) => {
    if (!userId || repostPending.current.has(reelId)) return;
    const reel = findReel(reelId);
    if (!reel) return;
    const wasReposted = Boolean(reel.reposted_by_me);
    repostPending.current.add(reelId);
    setBusyRepostId(reelId);
    updateReels((previous) => previous.map((item) => item.id === reelId
      ? {
        ...item,
        reposted_by_me: !wasReposted,
        repost_count: Math.max(0, (item.repost_count || 0) + (wasReposted ? -1 : 1)),
        reposted_by_username: wasReposted ? '' : profileName(currentUser, '')
      }
      : item));
    const result = wasReposted
      ? await supabase.from('reposts').delete().eq('user_id', userId).eq('reel_id', reelId)
      : await supabase.from('reposts').insert({ user_id: userId, reel_id: reelId });
    repostPending.current.delete(reelId);
    setBusyRepostId(null);
    if (result.error) {
      console.error('Reel repost error:', result.error.message);
      updateReels((previous) => previous.map((item) => item.id === reelId
        ? {
          ...item,
          reposted_by_me: wasReposted,
          repost_count: Math.max(0, (item.repost_count || 0) + (wasReposted ? 1 : -1))
        }
        : item));
      notify(userError(`Reel repost could not be updated.`, result.error));
      return;
    }
    loadReels(true);
  };

  const handleFollow = async (creatorId) => {
    if (!userId || creatorId === userId) return;
    const wasFollowing = followingIds.includes(creatorId);
    const requestPending = pendingFollowIds.includes(creatorId);
    if (wasFollowing || requestPending) {
      const { error: deleteError } = await supabase.from('follows').delete()
        .eq('follower_id', userId).eq('following_id', creatorId);
      if (deleteError) {
        notify(userError(`Follow could not be updated.`, deleteError));
        return;
      }
      if (wasFollowing) setFollowingIds((previous) => previous.filter((id) => id !== creatorId));
      if (requestPending) setPendingFollowIds((previous) => previous.filter((id) => id !== creatorId));
      return;
    }
    const target = [...reels, ...friendFeed.reels].find((reel) => reel.user_id === creatorId);
    const status = target?.author_is_private ? 'pending' : 'accepted';
    const { error: insertError } = await supabase.from('follows').insert({ follower_id: userId, following_id: creatorId, status });
    if (insertError) {
      notify(userError(`Follow could not be updated.`, insertError));
      return;
    }
    if (status === 'pending') setPendingFollowIds((previous) => [...new Set([...previous, creatorId])]);
    else setFollowingIds((previous) => [...new Set([...previous, creatorId])]);
  };

  const handleView = useCallback(async (reelId) => {
    if (!userId || viewedThisSession.current.has(reelId) || viewPending.current.has(reelId)) return;
    viewedThisSession.current.add(reelId);
    viewPending.current.add(reelId);
    const { error: viewError } = await supabase.from('reel_views').insert({ reel_id: reelId, user_id: userId });
    viewPending.current.delete(reelId);
    if (viewError && viewError.code !== '23505') {
      viewedThisSession.current.delete(reelId);
      console.error('Reel view count error:', viewError.message);
      return;
    }
    if (!viewError) {
      updateReels((previous) => previous.map((reel) => reel.id === reelId
        ? { ...reel, views_count: reel.views_count + 1 }
        : reel));
    }
  }, [updateReels, userId]);

  const handleVote = async (reelId, optionIndex, sliderValue) => {
    if (!userId) return;
    const { error: voteError } = await supabase.from('reel_votes').upsert({
      reel_id: reelId,
      user_id: userId,
      option_index: optionIndex,
      slider_value: sliderValue
    }, { onConflict: 'reel_id,user_id' });
    if (voteError) {
      console.error('Reel vote error:', voteError.message);
      notify(userError(`Vote could not be saved.`, voteError));
      return;
    }
    await loadReels(true);
  };

  const openComments = async (reel) => {
    setCommentsReel(reel);
    setCommentDraft('');
    setCommentError('');
    setCommentsLoading(true);
    const { data, error: commentsError } = await supabase
      .from('reel_comments')
      .select('id, reel_id, user_id, username, avatar_url, body, created_at')
      .eq('reel_id', reel.id)
      .order('created_at', { ascending: true })
      .limit(200);
    if (commentsError) {
      console.error('Reel comments load error:', commentsError.message);
      setComments([]);
      setCommentError(userError('Comments could not be loaded.', commentsError));
      setCommentsLoading(false);
      return;
    }
    const rows = data || [];
    const authorIds = [...new Set(rows.map((comment) => comment.user_id))];
    const profilesResult = authorIds.length
      ? await supabase.from('profiles').select('id, username, avatar_url').in('id', authorIds)
      : { data: [], error: null };
    const profileMap = new Map((profilesResult.data || []).map((profile) => [profile.id, profile]));
    setComments(rows.map((comment) => ({
      ...comment,
      username: profileName(profileMap.get(comment.user_id), comment.username),
      avatar_url: profileMap.get(comment.user_id)?.avatar_url || comment.avatar_url
    })));
    if (profilesResult.error) setCommentError(userError(`Some commenter profiles could not be loaded.`, profilesResult.error));
    setCommentsLoading(false);
  };

  const submitComment = async (event) => {
    event.preventDefault();
    if (!userId || !commentsReel || !commentDraft.trim() || commentSending.current) return;
    commentSending.current = true;
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('username, avatar_url')
      .eq('id', userId)
      .maybeSingle();
    if (profileError) {
      setCommentError(userError('Comment could not be posted.', profileError));
      commentSending.current = false;
      return;
    }
    const username = profileName(profile, currentUser?.username || `member_${userId.slice(0, 8)}`);
    const { data, error: insertError } = await supabase.from('reel_comments').insert({
      reel_id: commentsReel.id,
      user_id: userId,
      username,
      avatar_url: profile?.avatar_url || currentUser?.avatar_url || null,
      body: commentDraft.trim()
    }).select('id, reel_id, user_id, username, avatar_url, body, created_at').single();
    commentSending.current = false;
    if (insertError) {
      console.error('Reel comment insert error:', insertError.message);
      setCommentError(userError('Comment could not be posted.', insertError));
      return;
    }
    setComments((previous) => [...previous, data]);
    updateReels((previous) => previous.map((reel) => reel.id === commentsReel.id
      ? { ...reel, comments_count: reel.comments_count + 1 }
      : reel));
    setCommentDraft('');
    setCommentError('');
  };

  const share = (reel) => {
    if (onShareToMessages) {
      onShareToMessages(reel);
      return;
    }
    if (!navigator.share) {
      notify('System sharing is not available on this device.');
      return;
    }
    void navigator.share({
      title: 'Caspian Reel',
      text: `${reel.caption || ''}${reel.caption ? '\n\n' : ''}https://caspianpal.me`,
      url: 'https://caspianpal.me'
    }).catch((shareError) => {
      if (shareError.name !== 'AbortError') notify(`Could not share the Reel. ${shareError.message}`);
    });
  };

  const deleteReel = async (reel) => {
    if (reel.user_id !== userId) return;
    const { error: deleteError } = await supabase.from('reels').delete().eq('id', reel.id).eq('user_id', userId);
    if (deleteError) {
      console.error('Reel delete error:', deleteError.message);
      notify(userError(`Reel could not be deleted.`, deleteError));
      return;
    }
    updateReels((previous) => previous.filter((item) => item.id !== reel.id));
    const paths = [...(reel.media_paths || []), reel.cover_path, reel.audio_path].filter(Boolean);
    if (paths.length) {
      const { error: removeError } = await supabase.storage.from(REELS_BUCKET).remove(paths);
      if (removeError) {
        console.error('Reel media cleanup error:', removeError.message);
        notify(userError(`Reel deleted, but some media could not be removed.`, removeError));
        return;
      }
    }
    notify('Reel deleted.');
  };

  const handleMore = (reel, action) => {
    if (action === 'not-interested') {
      setHiddenReelIds((previous) => [...previous, reel.id]);
      return;
    }
    if (action === 'delete') {
      deleteReel(reel);
      return;
    }
    setSourceReel({ ...reel, createMode: action });
    setStudioOpen(true);
  };

  const openStudio = () => {
    setSourceReel(null);
    setStudioOpen(true);
  };

  // The app-wide "+" → "Post a Reel" bumps this token to open the studio directly.
  // Starts at 0 so the request also works when this tab is mounted by that same tap.
  const openStudioTokenRef = useRef(0);
  useEffect(() => {
    if (!openStudioToken || openStudioTokenRef.current === openStudioToken) return;
    openStudioTokenRef.current = openStudioToken;
    setSourceReel(null);
    setStudioOpen(true);
  }, [openStudioToken]);

  const filteredReels = useMemo(() => (friendMode ? friendFeed.reels : reels).filter((reel) => {
    if (hiddenReelIds.includes(reel.id)) return false;
    if (reel.trial_reel && reel.user_id !== userId && followingIds.includes(reel.user_id)) return false;
    return friendMode || topic === 'For You' || (reel.topic || '').toLowerCase() === topic.toLowerCase();
  }), [friendFeed.reels, friendMode, reels, hiddenReelIds, followingIds, topic, userId]);
  const showFeedSkeleton = friendMode ? friendFeed.status === 'loading' || friendFeed.status === 'idle' : feedLoading;

  useEffect(() => {
    if (refreshTokenRef.current === refreshToken) return;
    refreshTokenRef.current = refreshToken;
    void loadReels(true);
  }, [loadReels, refreshToken]);

  useEffect(() => {
    const node = scrollerRef.current;
    if (!node) return undefined;
    const checkNearBottom = () => {
      if (loading || friendMode) return;
      if (node.scrollHeight - node.scrollTop - node.clientHeight < 700) void loadMoreReels();
    };
    node.addEventListener('scroll', checkNearBottom, { passive: true });
    checkNearBottom();
    return () => node.removeEventListener('scroll', checkNearBottom);
  }, [filteredReels.length, friendMode, loadMoreReels, loading, loadingMoreReels]);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    const initialLoad = window.setTimeout(() => {
      if (active) loadReels();
    }, 0);
    const channel = supabase
      .channel(`reel-feed-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reels' }, () => {
        if (active) loadReels(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reel_likes' }, () => {
        if (active) loadReels(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reposts' }, () => {
        if (active) loadReels(true);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reel_comments' }, () => {
        if (active) loadReels(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reel_votes' }, () => {
        if (active) loadReels(true);
      })
      .subscribe((status) => {
        if (active && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT')) {
          // Supabase reconnects by itself; the Reels already on screen keep working.
          console.warn('Reels realtime status:', status);
        }
      });
    return () => {
      active = false;
      window.clearTimeout(initialLoad);
      supabase.removeChannel(channel);
    };
  }, [userId, loadReels]);

  const handleReelVisibility = useCallback((reelId, isVisible) => {
    setActiveReelId((current) => {
      if (isVisible) return reelId;
      return current === reelId ? null : current;
    });
  }, []);

  return (
    <section className="cp-keep-dark relative flex h-full min-h-0 flex-col overflow-hidden bg-black text-white">
      <header className="z-20 shrink-0 border-b border-white/[0.08] bg-cp-bg px-3 pb-2 pt-2 will-change-transform">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 className="m-0 text-lg font-bold text-white">Reels</h2>
            <FeedFilterMenu value={topic} onChange={selectTopic} />
          </div>
          <button aria-label="Open Reels creation studio" onClick={openStudio} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white active:scale-95">
            <Camera size={21} />
          </button>
        </div>
      </header>

      <div ref={scrollerRef} className="native-scrollbar-hidden min-h-0 flex-1 snap-y snap-mandatory overflow-y-scroll">
        {filteredReels.map((reel) => (
          <ReelCard
            key={reel.id}
            reel={reel}
            userId={userId}
            scrollerRef={scrollerRef}
            activeReelId={activeReelId || filteredReels[0]?.id || null}
            isTabActive={isActive && !studioOpen}
            onVisibilityChange={handleReelVisibility}
            isFollowing={followingIds.includes(reel.user_id)}
            isFollowPending={pendingFollowIds.includes(reel.user_id)}
            onLike={handleLike}
            onComment={openComments}
            onShare={share}
            onSave={handleSave}
            onRepost={handleRepost}
            onFollow={handleFollow}
            onMore={handleMore}
            onVote={handleVote}
            onView={handleView}
            likedBusy={busyLikeId === reel.id}
            savedBusy={busySaveId === reel.id}
            repostBusy={busyRepostId === reel.id}
            friendTag={friendMode ? friendFeed.activity[reel.id] || null : null}
          />
        ))}
        {showFeedSkeleton && (
          <SkeletonGroup label="Loading Reels" className="relative h-full min-h-full snap-start overflow-hidden">
            <Skeleton className="absolute inset-0 rounded-none" />
            <div className="absolute bottom-24 left-4 right-20 space-y-2.5">
              <div className="flex items-center gap-2.5"><Skeleton className="h-9 w-9 rounded-full bg-white/10" /><Skeleton className="h-3.5 w-28 bg-white/10" /></div>
              <Skeleton className="h-3 w-4/5 bg-white/10" />
              <Skeleton className="h-3 w-1/2 bg-white/10" />
            </div>
            <div className="absolute bottom-28 right-4 space-y-5">
              {[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-10 w-10 rounded-full bg-white/10" />)}
            </div>
          </SkeletonGroup>
        )}
        {!friendMode && !feedLoading && error && (
          <div role="alert" className="flex h-full min-h-full snap-start flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-sm text-rose-300">{error}</p>
            <button onClick={() => loadReels()} className="rounded-full bg-white px-4 py-2 text-xs font-bold text-black">Retry</button>
          </div>
        )}
        {!friendMode && !feedLoading && !error && reels.length === 0 && (
          <div className="flex h-full min-h-full snap-start items-center justify-center">
            <EmptyState icon={Play} title="No Reels yet" description="Post a short clip from your last trip." actionLabel="Create a Reel" onAction={openStudio} />
          </div>
        )}
        {friendMode && friendFeed.status === 'error' && (
          <div role="alert" className="flex h-full min-h-full snap-start flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-sm text-rose-300">{friendFeed.message}</p>
            <button onClick={() => void loadFriendReels()} className="rounded-full bg-white px-4 py-2 text-xs font-bold text-black">Retry</button>
          </div>
        )}
        {friendMode && (friendFeed.status === 'ready' || friendFeed.status === 'refreshing') && filteredReels.length === 0 && (
          <div className="flex h-full min-h-full snap-start items-center justify-center" data-friends-empty="">
            <EmptyState
              icon={Users}
              title={friendFeed.friends ? 'Nothing from friends yet' : 'No mutual friends yet'}
              description={friendFeed.friends
                ? 'When your mutual friends post or like Reels, they show up here.'
                : 'Friends shows Reels from people you follow who follow you back, and the Reels they like.'}
              actionLabel="Back to For You"
              onAction={() => selectTopic('For You')}
            />
          </div>
        )}
        {!friendMode && !feedLoading && !error && reels.length > 0 && filteredReels.length === 0 && (
          <div className="flex h-full min-h-full snap-start items-center justify-center">
            <EmptyState icon={Clapperboard} title={`No Reels in ${topic} yet`} description="Try another topic, or be the first to post one here." actionLabel="Create a Reel" onAction={openStudio} />
          </div>
        )}
        {!friendMode && loadingMoreReels && <SkeletonGroup label="Loading more Reels" className="flex h-24 items-center justify-center gap-2">{[0, 1, 2].map((dot) => <Skeleton key={dot} className="h-2 w-2 rounded-full" />)}</SkeletonGroup>}
        {/* Every full-height block above is a snap point, so mandatory snapping never jumps to this short row. */}
        {!friendMode && !feedLoading && !loadingMoreReels && hasMoreReels && !error && (
          <div className="flex h-24 snap-start items-center justify-center">
            <button onClick={() => void loadMoreReels()} className="rounded-full border border-white/[0.16] bg-white/[0.06] px-5 py-2 text-xs font-semibold text-white backdrop-blur transition active:scale-95">Load more</button>
          </div>
        )}
      </div>

      {toast && <div role="status" className="absolute bottom-4 left-1/2 z-[90] -translate-x-1/2 rounded-full bg-zinc-100 px-4 py-2 text-xs font-semibold text-black shadow-lg">{toast}</div>}
      {studioOpen && (
        <ReelsStudio
          userId={userId}
          currentUser={currentUser}
          sourceReel={sourceReel}
          onClose={() => setStudioOpen(false)}
          onPublished={async () => {
            setStudioOpen(false);
            await loadReels(true);
            scrollerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
            notify('Your Reel is live.');
          }}
        />
      )}

      {commentsReel && (
        <div className="absolute inset-0 z-[70] flex items-end bg-black/70" onClick={() => setCommentsReel(null)}>
          <section aria-label="Reel comments" className="flex max-h-[82%] w-full flex-col rounded-t-2xl bg-cp-card pb-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }} onClick={(event) => event.stopPropagation()}>
            <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-zinc-600" />
            <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
              <h3 className="m-0 text-sm font-bold text-white">Comments</h3>
              <button aria-label="Close comments" onClick={() => setCommentsReel(null)}><X size={19} /></button>
            </header>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {commentsLoading && <SkeletonGroup label="Loading comments"><ListRowSkeleton rows={3} /></SkeletonGroup>}
              {!commentsLoading && comments.length === 0 && !commentError && <p className="text-center text-sm text-cp-faint">No comments yet.</p>}
              {comments.map((comment) => (
                <div key={comment.id} className="flex gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-xs font-bold">
                    {comment.avatar_url ? <img src={comment.avatar_url} alt="" className="h-full w-full object-cover" /> : comment.username.slice(0, 1).toUpperCase()}
                  </span>
                  <p className="text-left text-[13px] leading-relaxed text-zinc-300"><span className="font-bold text-white">@{comment.username}</span><span className="ml-1.5 text-[10px] text-cp-faint">{relativeTime(comment.created_at)}</span><span className="ml-1.5">{comment.body}</span></p>
                </div>
              ))}
              {commentError && <p role="alert" className="text-xs text-rose-300">{commentError}</p>}
            </div>
            <form onSubmit={submitComment} className="flex items-center gap-2 border-t border-zinc-800 px-3 pt-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-xs font-bold">
                {currentUser?.avatar_url ? <img src={currentUser.avatar_url} alt="" className="h-full w-full object-cover" /> : (currentUser?.username || 'M').slice(0, 1).toUpperCase()}
              </span>
              <input value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} maxLength={2000} placeholder="Add a comment…" className="h-10 min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-cp-faint outline-none" />
              <button type="submit" disabled={!commentDraft.trim() || commentsLoading} className="text-sm font-bold text-sky-400 disabled:opacity-40">Post</button>
            </form>
          </section>
        </div>
      )}

    </section>
  );
}

function ReelsStudio({ userId, currentUser, sourceReel, onClose, onPublished }) {
  const [sourceMode, setSourceMode] = useState('gallery');
  const [mediaFiles, setMediaFiles] = useState([]);
  const [mediaPreviews, setMediaPreviews] = useState([]);
  const [coverFile, setCoverFile] = useState(null);
  const [coverPreview, setCoverPreview] = useState('');
  const [audioFile, setAudioFile] = useState(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState('');
  const [audioTrack, setAudioTrack] = useState('');
  const [caption, setCaption] = useState(sourceReel?.createMode === 'remix' ? `Remix of @${sourceReel.author_username}` : '');
  const [topic, setTopic] = useState(TOPICS.includes(sourceReel?.topic) && sourceReel.topic !== 'For You' ? sourceReel.topic : 'Travel');
  const [location, setLocation] = useState('');
  const [collaborator, setCollaborator] = useState('');
  const [trialReel, setTrialReel] = useState(false);
  const [coverIndex, setCoverIndex] = useState(0);
  const [overlayText, setOverlayText] = useState('');
  const [overlayPosition, setOverlayPosition] = useState({ x: 50, y: 50 });
  const [stickerType, setStickerType] = useState('none');
  const [stickerQuestion, setStickerQuestion] = useState('');
  const [stickerOptionOne, setStickerOptionOne] = useState('');
  const [stickerOptionTwo, setStickerOptionTwo] = useState('');
  const [stickerEmoji, setStickerEmoji] = useState('😍');
  const [recordSpeed, setRecordSpeed] = useState('1');
  const [countdownSeconds, setCountdownSeconds] = useState('3');
  const [greenScreenEnabled, setGreenScreenEnabled] = useState(false);
  const [backgroundColor, setBackgroundColor] = useState('#151525');
  const [backgroundImageUrl, setBackgroundImageUrl] = useState('');
  const [cameraStream, setCameraStream] = useState(null);
  const [secondaryStream, setSecondaryStream] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [countdown, setCountdown] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [studioError, setStudioError] = useState('');
  const [coverFrameSeconds, setCoverFrameSeconds] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMusic, setEditorMusic] = useState(null);
  const [mediaEdits, setMediaEdits] = useState({});
  const videoInputRef = useRef(null);
  const coverInputRef = useRef(null);
  const audioInputRef = useRef(null);
  const backgroundInputRef = useRef(null);
  const cameraVideoRef = useRef(null);
  const secondaryVideoRef = useRef(null);
  const previewVideoRef = useRef(null);
  const previewStageRef = useRef(null);
  const compositeCanvasRef = useRef(null);
  const compositeStreamRef = useRef(null);
  const cameraStreamRef = useRef(null);
  const secondaryStreamRef = useRef(null);
  const recorderRef = useRef(null);
  const drawOptionsRef = useRef({});
  const isMountedRef = useRef(true);
  const recordingLockRef = useRef(false);
  const overlayDragPointer = useRef(null);
  const cameraRequestId = useRef(0);

  const clearCamera = useCallback(() => {
    recorderRef.current = null;
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (secondaryStreamRef.current) {
      secondaryStreamRef.current.getTracks().forEach((track) => track.stop());
      secondaryStreamRef.current = null;
    }
    if (compositeStreamRef.current) {
      compositeStreamRef.current.getTracks().forEach((track) => track.stop());
      compositeStreamRef.current = null;
    }
    recordingLockRef.current = false;
    if (isMountedRef.current) {
      setCameraStream(null);
      setSecondaryStream(null);
      setCameraActive(false);
      setRecording(false);
      setCountdown(null);
    }
  }, []);

  const updateOverlayPosition = (event) => {
    const bounds = previewStageRef.current?.getBoundingClientRect();
    if (!bounds) return;
    setOverlayPosition({
      x: Math.max(5, Math.min(95, ((event.clientX - bounds.left) / bounds.width) * 100)),
      y: Math.max(8, Math.min(92, ((event.clientY - bounds.top) / bounds.height) * 100))
    });
  };

  const handleOverlayPointerDown = (event) => {
    if (!overlayText) return;
    overlayDragPointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateOverlayPosition(event);
  };

  const handleOverlayPointerMove = (event) => {
    if (overlayDragPointer.current === event.pointerId) updateOverlayPosition(event);
  };

  const replaceMediaFiles = (files) => {
    const chosen = Array.from(files || []);
    if (!chosen.length) return;
    if (chosen.length > MAX_MEDIA_FILES) {
      setStudioError(`Choose no more than ${MAX_MEDIA_FILES} files.`);
      return;
    }
    const hasVideo = chosen.some((file) => VIDEO_TYPES.includes(file.type));
    const hasInvalidType = chosen.some((file) => !VIDEO_TYPES.includes(file.type) && !IMAGE_TYPES.includes(file.type));
    if (hasInvalidType || (hasVideo && (chosen.length !== 1 || !VIDEO_TYPES.includes(chosen[0].type)))) {
      setStudioError('Choose one MP4/WebM video or up to 10 image files for a slideshow.');
      return;
    }
    const oversizedFile = chosen.find((file) => file.size > (VIDEO_TYPES.includes(file.type) ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES));
    if (oversizedFile) {
      setStudioError(VIDEO_TYPES.includes(oversizedFile.type)
        ? 'Please choose a video under 25 MB'
        : `${oversizedFile.name} is too large. Images must be under 15 MB.`);
      return;
    }
    setStudioError('');
    setMediaFiles(chosen);
    setMediaPreviews(chosen.map((file) => URL.createObjectURL(file)));
    setCoverIndex(0);
    setCoverFrameSeconds(0);
    setVideoDuration(0);
    if (hasVideo) {
      setSourceMode('gallery');
    }
  };

  const removeMedia = (index) => {
    const lastValidIndex = Math.max(0, mediaFiles.length - 2);
    setMediaFiles((previous) => previous.filter((_, fileIndex) => fileIndex !== index));
    setMediaPreviews((previous) => previous.filter((_, previewIndex) => previewIndex !== index));
    setCoverIndex((previous) => Math.min(lastValidIndex, Math.max(0, previous > index ? previous - 1 : previous)));
  };

  const selectCover = (file) => {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
      setStudioError('Custom cover must be an image smaller than 15 MB.');
      return;
    }
    setCoverFile(file);
    setCoverPreview(URL.createObjectURL(file));
    setStudioError('');
  };

  const selectBackground = (file) => {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
      setStudioError('Choose a supported background image smaller than 15 MB.');
      return;
    }
    setBackgroundImageUrl(URL.createObjectURL(file));
    setStudioError('');
  };

  const startCamera = async () => {
    const requestId = ++cameraRequestId.current;
    setStudioError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setStudioError('Live camera capture is not supported in this browser or connection. Use Gallery instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 1280 } },
        audio: true
      });
      if (!isMountedRef.current || requestId !== cameraRequestId.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      cameraStreamRef.current = stream;
      setCameraStream(stream);
      setSourceMode('camera');
      setCameraActive(true);
      if (cameraVideoRef.current) {
        cameraVideoRef.current.srcObject = stream;
        await cameraVideoRef.current.play();
      }
    } catch (cameraError) {
      console.error('Reels camera error:', cameraError);
      if (isMountedRef.current && requestId === cameraRequestId.current) {
        setStudioError(`Camera access failed. Allow camera and microphone permissions or upload a file instead. ${cameraError.message}`);
      }
    }
  };

  const toggleDualCamera = async () => {
    if (secondaryStreamRef.current) {
      secondaryStreamRef.current.getTracks().forEach((track) => track.stop());
      secondaryStreamRef.current = null;
      setSecondaryStream(null);
      return;
    }
    if (!cameraStream) {
      setStudioError('Start the camera before enabling dual-camera preview.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 480 }, height: { ideal: 640 } },
        audio: false
      });
      if (!isMountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      secondaryStreamRef.current = stream;
      setSecondaryStream(stream);
    } catch (cameraError) {
      console.error('Dual camera error:', cameraError);
      setStudioError(`The second camera is unavailable on this device. ${cameraError.message}`);
    }
  };

  const stopCamera = () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    else clearCamera();
  };

  const startRecording = async () => {
    if (recordingLockRef.current || !cameraStreamRef.current) return;
    if (typeof MediaRecorder === 'undefined') {
      setStudioError('Video recording is not supported by this browser. Use Gallery instead.');
      return;
    }
    recordingLockRef.current = true;
    const remaining = Number(countdownSeconds);
    for (let seconds = remaining; seconds > 0; seconds -= 1) {
      if (!isMountedRef.current || !recordingLockRef.current) {
        recordingLockRef.current = false;
        if (isMountedRef.current) setCountdown(null);
        return;
      }
      setCountdown(seconds);
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
    if (!isMountedRef.current || !recordingLockRef.current) {
      recordingLockRef.current = false;
      return;
    }
    setCountdown(null);
    const sourceStream = compositeStreamRef.current || cameraStreamRef.current;
    if (!sourceStream) {
      recordingLockRef.current = false;
      setStudioError('Camera stream ended before recording could start.');
      return;
    }
    const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      .find((type) => MediaRecorder.isTypeSupported(type));
    const chunks = [];
    let recordedBytes = 0;
    let recordingLimitExceeded = false;
    try {
      const recorder = new MediaRecorder(sourceStream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (!event.data.size) return;
        recordedBytes += event.data.size;
        if (recordedBytes > MAX_VIDEO_BYTES) {
          recordingLimitExceeded = true;
          if (isMountedRef.current) setStudioError('Please choose a video under 25 MB');
          if (recorder.state === 'recording') recorder.stop();
          return;
        }
        chunks.push(event.data);
      };
      recorder.onerror = (event) => {
        console.error('Reels recorder error:', event.error);
        if (isMountedRef.current) setStudioError(`Recording failed. ${event.error?.message || 'Try Gallery instead.'}`);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
        if (recordingLimitExceeded || blob.size > MAX_VIDEO_BYTES) {
          if (isMountedRef.current) setStudioError('Please choose a video under 25 MB');
        } else if (blob.size && isMountedRef.current) {
          const extension = blob.type.includes('mp4') ? 'mp4' : 'webm';
          replaceMediaFiles([new File([blob], `caspian-reel-${Date.now()}.${extension}`, { type: blob.type })]);
        }
        clearCamera();
      };
      recorder.start(1000);
      setRecording(true);
    } catch (recordError) {
      recordingLockRef.current = false;
      console.error('Reels recording start error:', recordError);
      setStudioError(`Could not start recording. ${recordError.message}`);
    }
  };

  const playTextPreview = () => {
    if (!overlayText.trim() || !window.speechSynthesis) {
      setStudioError('Add overlay text first. Speech preview is unavailable in this browser.');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(overlayText);
    utterance.onerror = (event) => setStudioError(`Text-to-speech preview failed. ${event.error}`);
    window.speechSynthesis.speak(utterance);
  };

  const chooseRoyaltyFreeTrack = async (style) => {
    setStudioError('');
    try {
      const file = await createRoyaltyFreeTrack(style);
      setAudioFile(file);
      setAudioTrack(style);
      setAudioPreviewUrl(URL.createObjectURL(file));
    } catch (audioError) {
      console.error('Built-in audio generation error:', audioError);
      setStudioError(audioError.message);
    }
  };

  const buildSticker = () => {
    if (stickerType === 'none') return null;
    if (stickerType === 'slider') return { type: 'slider', question: stickerQuestion.trim(), emoji: stickerEmoji };
    const options = [stickerOptionOne.trim(), stickerOptionTwo.trim()];
    if (!stickerQuestion.trim() || options.some((option) => !option)) return false;
    return { type: stickerType, question: stickerQuestion.trim(), options };
  };

  const ensureUserProfile = async () => {
    const { data: existing, error: profileError } = await supabase
      .from('profiles')
      .select('id, username, avatar_url, full_name')
      .eq('id', userId)
      .maybeSingle();
    if (profileError) throw profileError;
    const username = profileName(existing, currentUser?.username || `member_${userId.replace(/-/g, '').slice(0, 12)}`);
    const avatarUrl = existing?.avatar_url || currentUser?.avatar_url || null;
    if (!existing?.username) {
      const { error: upsertError } = await supabase.from('profiles').upsert({
        id: userId,
        username,
        full_name: existing?.full_name || currentUser?.name || null,
        avatar_url: avatarUrl
      });
      if (upsertError) throw upsertError;
    }
    return { username, avatarUrl };
  };

  const uploadFile = async (file, path) => {
    if (VIDEO_TYPES.includes(file.type) && file.size > MAX_VIDEO_BYTES) {
      throw new Error('Please choose a video under 25 MB');
    }
    const uploadFile = await prepareMediaForUpload(file);
    const uploadPath = path.replace(/\.[^.]+$/, `.${getExtension(uploadFile)}`);
    const { error: uploadError } = await supabase.storage.from(REELS_BUCKET).upload(uploadPath, uploadFile, {
      cacheControl: '3600',
      upsert: false,
      contentType: uploadFile.type
    });
    if (uploadError) throw uploadError;
    return uploadPath;
  };

  const makeSelectedVideoCover = async () => {
    const video = previewVideoRef.current;
    if (!video?.videoWidth || !video.videoHeight) return null;
    if (Math.abs(video.currentTime - coverFrameSeconds) > 0.05) {
      await new Promise((resolve, reject) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
          resolve();
        };
        const onError = () => {
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
          reject(new Error('Could not seek to the selected cover frame.'));
        };
        video.addEventListener('seeked', onSeeked, { once: true });
        video.addEventListener('error', onError, { once: true });
        video.currentTime = coverFrameSeconds;
      });
    }
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 640;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare the selected cover frame.');
    fitCover(context, video, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error('Could not export the selected cover frame.'));
      }, 'image/jpeg', 0.9);
    });
    return new File([blob], `reel-cover-${Date.now()}.jpg`, { type: 'image/jpeg' });
  };

  const publishReel = async (event) => {
    event.preventDefault();
    setStudioError('');
    if (!userId) {
      setStudioError('Sign in before publishing a Reel.');
      return;
    }
    if (!mediaFiles.length) {
      setStudioError('Choose a video or one or more photos first.');
      return;
    }
    if (mediaFiles.some((file) => VIDEO_TYPES.includes(file.type)) && mediaFiles.length !== 1) {
      setStudioError('A video Reel can contain only one video file.');
      return;
    }
    const sticker = buildSticker();
    if (sticker === false) {
      setStudioError('Add a question and two options to your poll or quiz.');
      return;
    }
    if (stickerQuestion.length > 120 || stickerOptionOne.length > 60 || stickerOptionTwo.length > 60) {
      setStudioError('Sticker questions must be under 120 characters and options under 60 characters.');
      return;
    }
    setUploading(true);
    const uploadedPaths = [];
    try {
      const profile = await ensureUserProfile();
      const mediaPaths = [];
      for (const file of mediaFiles) {
        const path = `${userId}/media/${crypto.randomUUID()}.${getExtension(file)}`;
        const uploadedPath = await uploadFile(file, path);
        mediaPaths.push(uploadedPath);
        uploadedPaths.push(uploadedPath);
      }
      const selectedCoverFile = coverFile || (VIDEO_TYPES.includes(mediaFiles[0].type)
        ? await makeSelectedVideoCover()
        : mediaFiles[coverIndex]);
      let coverPath = null;
      if (selectedCoverFile) {
        const path = `${userId}/covers/${crypto.randomUUID()}.${getExtension(selectedCoverFile)}`;
        coverPath = await uploadFile(selectedCoverFile, path);
        uploadedPaths.push(coverPath);
      }
      let audioPath = null;
      if (audioFile) {
        const path = `${userId}/audio/${crypto.randomUUID()}.${getExtension(audioFile)}`;
        audioPath = await uploadFile(audioFile, path);
        uploadedPaths.push(audioPath);
      }
      const collaboratorHandle = collaborator.trim().replace(/^@/, '');
      let collaboratorId = null;
      if (collaboratorHandle) {
        const { data: collaboratorProfile, error: collaboratorError } = await supabase
          .from('profiles')
          .select('id')
          .ilike('username', collaboratorHandle)
          .maybeSingle();
        if (collaboratorError) throw collaboratorError;
        if (!collaboratorProfile) throw new Error(`No registered user found for @${collaboratorHandle}.`);
        collaboratorId = collaboratorProfile.id;
      }
      const { data: createdReel, error: insertError } = await supabase.from('reels').insert({
        user_id: userId,
        username: profile.username,
        avatar_url: profile.avatarUrl,
        media_type: VIDEO_TYPES.includes(mediaFiles[0].type) ? 'video' : 'slideshow',
        media_paths: mediaPaths,
        video_path: mediaPaths[0],
        caption: caption.trim(),
        topic,
        location: location.trim() || null,
        audio_track: audioTrack.trim() || (audioFile ? audioFile.name.replace(/\.[^.]+$/, '') : 'Original audio'),
        audio_path: audioPath,
        music_title: editorMusic?.title || (audioFile ? audioTrack.trim() || audioFile.name.replace(/\.[^.]+$/, '') : null),
        music_artist: editorMusic?.artist || (audioFile ? 'Original audio' : null),
        music_cover: editorMusic?.cover || null,
        music_preview_url: editorMusic?.file
          ? publicUrl(audioPath)
          : editorMusic?.previewUrl || (audioPath ? publicUrl(audioPath) : null),
        music_start_sec: editorMusic?.startSec || 0,
        music_duration: editorMusic?.duration || 30,
        media_edits: mediaEdits,
        cover_path: coverPath,
        collaborator_id: collaboratorId,
        trial_reel: trialReel,
        source_reel_id: sourceReel?.id || null,
        text_overlay: overlayText.trim() ? { text: overlayText.trim(), position: overlayPosition } : null,
        sticker,
        capture_speed: Number(recordSpeed),
        likes_count: 0,
        comments_count: 0,
        views_count: 0
      }).select('id').single();
      if (insertError) throw insertError;
      if (!createdReel?.id) throw new Error('The new Reel could not be confirmed. Please try again.');
      setUploading(false);
      await onPublished();
    } catch (publishError) {
      console.error('Reel publish error:', publishError);
      if (uploadedPaths.length) {
        const { error: cleanupError } = await supabase.storage.from(REELS_BUCKET).remove(uploadedPaths);
        if (cleanupError) console.error('Reel upload cleanup error:', cleanupError.message);
      }
      setStudioError(userError(`Could not publish the Reel.`, publishError));
      setUploading(false);
    }
  };

  useEffect(() => {
    drawOptionsRef.current = {
      greenScreenEnabled,
      backgroundColor,
      backgroundImageUrl,
      overlayText,
      overlayPosition
    };
  }, [greenScreenEnabled, backgroundColor, backgroundImageUrl, overlayText, overlayPosition]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      cameraRequestId.current += 1;
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      [cameraStreamRef.current, secondaryStreamRef.current, compositeStreamRef.current]
        .filter(Boolean)
        .forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    };
  }, []);

  useEffect(() => () => {
    if (coverPreview) URL.revokeObjectURL(coverPreview);
  }, [coverPreview]);

  useEffect(() => () => {
    if (backgroundImageUrl) URL.revokeObjectURL(backgroundImageUrl);
  }, [backgroundImageUrl]);

  useEffect(() => () => {
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
  }, [audioPreviewUrl]);

  useEffect(() => () => {
    mediaPreviews.forEach((url) => URL.revokeObjectURL(url));
  }, [mediaPreviews]);

  useEffect(() => {
    if (cameraVideoRef.current && cameraStream) {
      cameraVideoRef.current.srcObject = cameraStream;
      cameraVideoRef.current.playbackRate = Number(recordSpeed);
      cameraVideoRef.current.play().catch(() => {});
    }
    if (secondaryVideoRef.current && secondaryStream) {
      secondaryVideoRef.current.srcObject = secondaryStream;
      secondaryVideoRef.current.play().catch(() => {});
    }
  }, [cameraStream, secondaryStream, recordSpeed]);

  useEffect(() => {
    if (!cameraStream || !compositeCanvasRef.current) return undefined;
    const canvas = compositeCanvasRef.current;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const video = cameraVideoRef.current;
    const secondaryVideo = secondaryVideoRef.current;
    const foreground = document.createElement('canvas');
    foreground.width = canvas.width;
    foreground.height = canvas.height;
    const foregroundContext = foreground.getContext('2d', { willReadFrequently: true });
    let active = true;
    let backgroundImage = null;
    let loadedBackgroundUrl = '';
    const draw = () => {
      if (!active || !context || !video?.videoWidth) return;
      const options = drawOptionsRef.current;
      if (options.backgroundImageUrl !== loadedBackgroundUrl) {
        loadedBackgroundUrl = options.backgroundImageUrl;
        backgroundImage = null;
        if (loadedBackgroundUrl) {
          backgroundImage = new Image();
          backgroundImage.src = loadedBackgroundUrl;
        }
      }
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (options.greenScreenEnabled && backgroundImage?.complete && backgroundImage.naturalWidth) {
        fitCover(context, backgroundImage, canvas.width, canvas.height);
      } else {
        context.fillStyle = options.greenScreenEnabled ? options.backgroundColor : '#050505';
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      if (foregroundContext) {
        fitCover(foregroundContext, video, foreground.width, foreground.height);
        if (options.greenScreenEnabled) {
          const imageData = foregroundContext.getImageData(0, 0, foreground.width, foreground.height);
          const pixels = imageData.data;
          for (let index = 0; index < pixels.length; index += 4) {
            const red = pixels[index];
            const green = pixels[index + 1];
            const blue = pixels[index + 2];
            if (green > 75 && green > red * 1.28 && green > blue * 1.18) pixels[index + 3] = 0;
          }
          foregroundContext.putImageData(imageData, 0, 0);
        }
        context.drawImage(foreground, 0, 0);
      }
      if (secondaryVideo?.videoWidth) {
        const pipWidth = Math.round(canvas.width * 0.26);
        const pipHeight = Math.round(pipWidth * 1.35);
        context.save();
        context.beginPath();
        context.roundRect(canvas.width - pipWidth - 14, 18, pipWidth, pipHeight, 14);
        context.clip();
        fitCover(context, secondaryVideo, pipWidth, pipHeight);
        context.restore();
        context.strokeStyle = '#ffffff';
        context.lineWidth = 3;
        context.strokeRect(canvas.width - pipWidth - 14, 18, pipWidth, pipHeight);
      }
      if (options.overlayText) {
        context.font = 'bold 24px sans-serif';
        context.textAlign = 'center';
        context.fillStyle = '#ffffff';
        context.shadowColor = '#000000';
        context.shadowBlur = 6;
        const overlayX = canvas.width * options.overlayPosition.x / 100;
        const overlayY = canvas.height * options.overlayPosition.y / 100;
        context.fillText(options.overlayText.slice(0, 60), overlayX, overlayY, canvas.width - 30);
        context.shadowBlur = 0;
      }
    };
    const drawTimer = window.setInterval(draw, 33);
    const composite = canvas.captureStream(30);
    cameraStream.getAudioTracks().forEach((track) => {
      const clonedTrack = track.clone();
      try {
        composite.addTrack(clonedTrack);
      } catch {
        clonedTrack.stop();
      }
    });
    compositeStreamRef.current = composite;
    return () => {
      active = false;
      window.clearInterval(drawTimer);
      composite.getTracks().forEach((track) => track.stop());
      if (compositeStreamRef.current === composite) compositeStreamRef.current = null;
    };
  }, [cameraStream, secondaryStream]);

  const canRecord = cameraActive && !recording && !uploading;
  const videoSource = mediaFiles[0] && VIDEO_TYPES.includes(mediaFiles[0].type);
  const videoPreviewUrl = videoSource ? mediaPreviews[0] : '';

  return (
    <div className="absolute inset-0 z-[60] overflow-y-auto bg-cp-bg text-white">
      <header className="safe-top-header sticky top-0 z-30 flex items-center justify-between border-b border-zinc-800 bg-black px-3 pb-3 will-change-transform">
        <button aria-label="Close Reels studio" onClick={onClose} disabled={recording || uploading} className="p-1 disabled:opacity-40"><ArrowLeft size={21} /></button>
        <div className="text-center">
          <h2 className="m-0 text-sm font-bold">{sourceReel?.createMode === 'remix' ? 'Remix Reel' : sourceReel?.createMode === 'template' ? 'Use Reel Template' : 'Create Reel'}</h2>
          <p className="m-0 text-[9px] text-cp-faint">Share something real</p>
        </div>
        <button form="reels-create-form" type="submit" disabled={!mediaFiles.length || uploading || recording} className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-bold disabled:opacity-40">
          {uploading ? 'Sharing…' : 'Share'}
        </button>
      </header>

      <main className="mx-auto max-w-xl space-y-4 p-3 pb-10">
        <div className="flex rounded-xl bg-zinc-900 p-1">
          <button onClick={() => { cameraRequestId.current += 1; if (cameraActive) stopCamera(); setSourceMode('gallery'); }} disabled={recording || uploading} className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold disabled:opacity-40 ${sourceMode === 'gallery' ? 'bg-zinc-700 text-white' : 'text-zinc-400'}`}><ImagePlus size={15} />Gallery</button>
          <button onClick={() => { setSourceMode('camera'); if (!cameraActive) startCamera(); }} disabled={uploading} className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold disabled:opacity-40 ${sourceMode === 'camera' ? 'bg-zinc-700 text-white' : 'text-zinc-400'}`}><Camera size={15} />Camera</button>
        </div>

        {sourceMode === 'camera' && (
          <section className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3">
            <div
              ref={previewStageRef}
              onPointerDown={handleOverlayPointerDown}
              onPointerMove={handleOverlayPointerMove}
              onPointerUp={() => { overlayDragPointer.current = null; }}
              onPointerCancel={() => { overlayDragPointer.current = null; }}
              className="relative mx-auto aspect-[9/16] max-h-[58vh] overflow-hidden rounded-xl bg-black"
              style={{ touchAction: overlayText ? 'none' : undefined }}
            >
              <video ref={cameraVideoRef} muted playsInline className="hidden" />
              <video ref={secondaryVideoRef} muted playsInline className="hidden" />
              {cameraActive
                ? <canvas ref={compositeCanvasRef} width="360" height="640" className="h-full w-full object-cover" />
                : <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-xs text-cp-faint"><Camera size={36} /><span>Start the camera to see the live preview.</span></div>}
              {countdown !== null && <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-7xl font-black">{countdown}</span>}
              {recording && <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-bold"><span className="h-2 w-2 animate-pulse rounded-full bg-white" />REC</span>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center justify-between rounded-lg bg-zinc-800 px-3 py-2 text-xs">Speed
                <select value={recordSpeed} onChange={(event) => setRecordSpeed(event.target.value)} className="bg-transparent text-right text-xs text-white outline-none">
                  <option value="0.5">0.5×</option><option value="1">1×</option><option value="2">2×</option>
                </select>
              </label>
              <label className="flex items-center justify-between rounded-lg bg-zinc-800 px-3 py-2 text-xs"><span className="flex items-center gap-1"><Timer size={14} />Timer</span>
                <select value={countdownSeconds} onChange={(event) => setCountdownSeconds(event.target.value)} className="bg-transparent text-right text-xs text-white outline-none">
                  <option value="3">3s</option><option value="10">10s</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={toggleDualCamera} disabled={!cameraActive || recording} className="rounded-full bg-zinc-800 px-3 py-2 text-[10px] font-semibold disabled:opacity-40">{secondaryStream ? 'Turn off dual cam' : 'Dual-Cam PiP'}</button>
              <button onClick={() => setGreenScreenEnabled((enabled) => !enabled)} disabled={!cameraActive || recording} className={`rounded-full px-3 py-2 text-[10px] font-semibold disabled:opacity-40 ${greenScreenEnabled ? 'bg-emerald-700' : 'bg-zinc-800'}`}>Green Screen {greenScreenEnabled ? 'On' : 'Off'}</button>
              <button onClick={() => backgroundInputRef.current?.click()} disabled={recording} className="rounded-full bg-zinc-800 px-3 py-2 text-[10px] font-semibold disabled:opacity-40">Background image</button>
              <input ref={backgroundInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => selectBackground(event.target.files?.[0])} />
            </div>
            {greenScreenEnabled && (
              <label className="flex items-center gap-2 text-xs text-zinc-300">Background color
                <input type="color" value={backgroundColor} onChange={(event) => setBackgroundColor(event.target.value)} className="h-8 w-10 rounded border-0 bg-transparent" />
              </label>
            )}
            <div className="flex gap-2">
              {!cameraActive
                ? <button onClick={startCamera} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-zinc-700 py-2.5 text-xs font-bold"><Camera size={15} />Start camera</button>
                : recording
                  ? <button onClick={stopCamera} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 py-2.5 text-xs font-bold"><Pause size={15} />Stop recording</button>
                  : <button onClick={startRecording} disabled={!canRecord} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 py-2.5 text-xs font-bold disabled:opacity-50"><span className="h-2.5 w-2.5 rounded-full bg-white" />Record Reel</button>}
              {cameraActive && !recording && <button onClick={stopCamera} className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-semibold">Stop camera</button>}
            </div>
            <p className="text-[10px] leading-relaxed text-cp-faint">Camera recording uses the browser MediaRecorder and canvas preview. Green-screen keying works best with an evenly lit green background.</p>
          </section>
        )}

        {sourceMode === 'gallery' && (
          <button onClick={() => videoInputRef.current?.click()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/50 py-4 text-xs font-semibold text-zinc-300">
            <Upload size={16} />Choose video or photos
          </button>
        )}
        <input ref={videoInputRef} type="file" accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp,image/gif" multiple className="hidden" onChange={(event) => replaceMediaFiles(event.target.files)} />

        {mediaFiles.length > 0 && (
          <section className="space-y-2">
            <div
              ref={previewStageRef}
              onPointerDown={handleOverlayPointerDown}
              onPointerMove={handleOverlayPointerMove}
              onPointerUp={() => { overlayDragPointer.current = null; }}
              onPointerCancel={() => { overlayDragPointer.current = null; }}
              className="relative mx-auto aspect-[9/16] max-h-[56vh] overflow-hidden rounded-xl bg-zinc-900"
              style={{ touchAction: overlayText ? 'none' : undefined }}
            >
              {videoSource
                ? <video
                    ref={previewVideoRef}
                    src={videoPreviewUrl}
                    controls
                    playsInline
                    className="h-full w-full object-contain"
                    onLoadedMetadata={(event) => {
                      setVideoDuration(event.currentTarget.duration || 0);
                      setCoverFrameSeconds(0);
                    }}
                  />
                : <img src={mediaPreviews[coverIndex] || mediaPreviews[0]} alt="Reel preview" className="h-full w-full object-cover" />}
              {overlayText && <span className="pointer-events-none absolute max-w-[85%] -translate-x-1/2 -translate-y-1/2 rounded bg-black/40 px-2 py-1 text-center text-sm font-bold" style={{ left: `${overlayPosition.x}%`, top: `${overlayPosition.y}%` }}>{overlayText}</span>}
            </div>
            <div className="flex gap-2 overflow-x-auto">
              {mediaPreviews.map((preview, index) => (
                <div key={preview} className="relative h-16 w-16 shrink-0">
                  <button type="button" aria-label={`Set slide ${index + 1} as cover`} onClick={() => setCoverIndex(index)} className={`h-full w-full overflow-hidden rounded-lg border-2 ${coverIndex === index && !coverFile ? 'border-sky-400' : 'border-transparent'}`}>
                    {videoSource ? <video src={preview} muted className="h-full w-full object-cover" /> : <img src={preview} alt="" className="h-full w-full object-cover" />}
                  </button>
                  <button type="button" aria-label={`Remove media ${index + 1}`} onClick={() => removeMedia(index)} className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/80"><X size={12} /></button>
                </div>
              ))}
            </div>
            {videoSource && <label className="block text-[10px] text-zinc-400">Cover frame · {coverFrameSeconds.toFixed(1)}s
              <input type="range" min="0" max={videoDuration || 1} step="0.1" value={coverFrameSeconds} onChange={(event) => {
                const time = Number(event.target.value);
                setCoverFrameSeconds(time);
                if (previewVideoRef.current) previewVideoRef.current.currentTime = time;
              }} className="ml-2 align-middle accent-sky-500" />
            </label>}
          </section>
        )}

        <form id="reels-create-form" onSubmit={publishReel} className="space-y-4">
          <section className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3">
            <h3 className="m-0 flex items-center gap-2 text-xs font-bold"><SlidersHorizontal size={14} />Edit Reel</h3>
            <button type="button" disabled={!mediaFiles.length} onClick={() => setEditorOpen(true)} className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600/20 px-3 py-2.5 text-xs font-semibold text-sky-200 disabled:opacity-40">
              <Music2 size={15} />{editorMusic?.title ? `Open Creative Studio · ${editorMusic.title}` : 'Open Pro Photo, Video & Music Studio'}
            </button>
            <label className="block space-y-1 text-[10px] text-zinc-400">Text overlay
              <div className="flex gap-2">
                <input value={overlayText} onChange={(event) => setOverlayText(event.target.value.slice(0, 60))} placeholder="Add text to your Reel" className="min-w-0 flex-1 rounded-lg bg-zinc-800 px-3 py-2 text-xs text-white outline-none" />
              </div>
            </label>
            <p className="text-[10px] text-cp-faint">Drag anywhere on the preview to position the text overlay.</p>
            <button type="button" onClick={playTextPreview} className="rounded-lg bg-zinc-800 px-3 py-2 text-[10px] font-semibold">Preview text-to-speech</button>
            <label className="block space-y-1 text-[10px] text-zinc-400">Audio / voiceover track name
              <input value={audioTrack} onChange={(event) => setAudioTrack(event.target.value.slice(0, 100))} placeholder="Original audio or track title" className="w-full rounded-lg bg-zinc-800 px-3 py-2.5 text-xs text-white outline-none" />
            </label>
            <label className="block text-[10px] text-zinc-400">Built-in royalty-free vibe
              <select defaultValue="" onChange={(event) => {
                if (event.target.value) chooseRoyaltyFreeTrack(event.target.value);
              }} className="mt-1 w-full rounded-lg bg-zinc-800 px-3 py-2.5 text-xs text-white outline-none">
                <option value="">Choose a generated track</option><option value="Ambient pad">Ambient pad</option><option value="Lo-fi notes">Lo-fi notes</option>
              </select>
            </label>
            <input ref={audioInputRef} type="file" accept="audio/mpeg,audio/mp4,audio/webm,audio/wav,audio/x-wav" className="hidden" onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              if (!AUDIO_TYPES.includes(file.type) || file.size > 25 * 1024 * 1024) {
                setStudioError('Choose an MP3, MP4, WebM, or WAV audio file under 25 MB.');
                return;
              }
              setAudioFile(file);
              setAudioPreviewUrl(URL.createObjectURL(file));
              if (!audioTrack) setAudioTrack(file.name.replace(/\.[^.]+$/, ''));
              setStudioError('');
            }} />
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => audioInputRef.current?.click()} className="rounded-lg bg-zinc-800 px-3 py-2 text-[10px] font-semibold">Upload audio / voiceover</button>
              {audioFile && <span className="min-w-0 flex-1 truncate text-[10px] text-zinc-400">{audioFile.name}</span>}
              {audioFile && <button type="button" aria-label="Remove audio track" onClick={() => { setAudioFile(null); setAudioTrack(''); setAudioPreviewUrl(''); }}><X size={14} /></button>}
            </div>
            {audioPreviewUrl && <audio src={audioPreviewUrl} controls loop className="h-9 w-full" />}
            <div className="space-y-2 border-t border-zinc-800 pt-3">
              <label className="block text-[10px] text-zinc-400">Interactive sticker
                <select value={stickerType} onChange={(event) => setStickerType(event.target.value)} className="mt-1 w-full rounded-lg bg-zinc-800 px-3 py-2.5 text-xs text-white outline-none">
                  <option value="none">No sticker</option><option value="poll">Poll</option><option value="quiz">Quiz</option><option value="slider">Emoji slider</option>
                </select>
              </label>
              {stickerType !== 'none' && (
                <>
                  <input value={stickerQuestion} onChange={(event) => setStickerQuestion(event.target.value.slice(0, 120))} placeholder={stickerType === 'slider' ? 'Slider question (optional)' : 'Ask a question'} className="w-full rounded-lg bg-zinc-800 px-3 py-2.5 text-xs text-white outline-none" />
                  {stickerType === 'slider'
                    ? <input value={stickerEmoji} onChange={(event) => setStickerEmoji(event.target.value.slice(0, 8))} aria-label="Slider emoji" className="w-20 rounded-lg bg-zinc-800 px-3 py-2 text-center text-lg outline-none" />
                    : <div className="grid grid-cols-2 gap-2"><input value={stickerOptionOne} onChange={(event) => setStickerOptionOne(event.target.value.slice(0, 60))} placeholder="Option 1" className="rounded-lg bg-zinc-800 px-3 py-2.5 text-xs text-white outline-none" /><input value={stickerOptionTwo} onChange={(event) => setStickerOptionTwo(event.target.value.slice(0, 60))} placeholder="Option 2" className="rounded-lg bg-zinc-800 px-3 py-2.5 text-xs text-white outline-none" /></div>}
                </>
              )}
            </div>
          </section>

          <section className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3">
            <h3 className="m-0 text-xs font-bold">Details</h3>
            <textarea value={caption} onChange={(event) => setCaption(event.target.value.slice(0, 2200))} rows={3} placeholder="Write a caption…" className="w-full resize-y rounded-lg bg-zinc-800 px-3 py-2.5 text-left text-xs text-white outline-none placeholder:text-cp-faint" />
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-2 rounded-lg bg-zinc-800 px-3"><Tag size={14} className="text-zinc-400" /><select value={topic} onChange={(event) => setTopic(event.target.value)} className="h-10 min-w-0 flex-1 bg-transparent text-xs text-white outline-none">{TOPICS.filter((item) => item !== 'For You').map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
              <label className="flex items-center gap-2 rounded-lg bg-zinc-800 px-3"><MapPin size={14} className="text-zinc-400" /><input value={location} onChange={(event) => setLocation(event.target.value.slice(0, 120))} placeholder="Location" className="h-10 min-w-0 flex-1 bg-transparent text-xs text-white outline-none" /></label>
            </div>
            <label className="block text-[10px] text-zinc-400">Invite collaborator
              <input value={collaborator} onChange={(event) => setCollaborator(event.target.value.slice(0, 40))} placeholder="@username (registered users only)" className="mt-1 w-full rounded-lg bg-zinc-800 px-3 py-2.5 text-xs text-white outline-none" />
            </label>
            <input ref={coverInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(event) => selectCover(event.target.files?.[0])} />
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => coverInputRef.current?.click()} className="rounded-lg bg-zinc-800 px-3 py-2 text-[10px] font-semibold">Choose custom cover</button>
              {coverPreview && (
                <span className="flex items-center gap-2 text-[10px] text-zinc-400">
                  <img src={coverPreview} alt="" className="h-9 w-9 rounded object-cover" />
                  <button type="button" onClick={() => { setCoverFile(null); setCoverPreview(''); }} className="text-zinc-300">Remove</button>
                </span>
              )}
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <input type="checkbox" checked={trialReel} onChange={(event) => setTrialReel(event.target.checked)} className="accent-sky-500" />
              Trial Reel — test with non-followers first
            </label>
          </section>

          {studioError && <p role="alert" className="rounded-lg border border-rose-900 bg-rose-950/30 p-3 text-left text-xs text-rose-300">{studioError}</p>}
          <button type="submit" disabled={!mediaFiles.length || uploading || recording} className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 py-3 text-sm font-bold disabled:opacity-40">
            {uploading ? <><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />Uploading & sharing…</> : <><Send size={16} />Share Reel</>}
          </button>
        </form>
      </main>
      {editorOpen && (
        <Suspense fallback={<div className={`cp-keep-dark ${APP_FRAME} z-[70] flex items-center justify-center bg-black text-sm text-zinc-400`}>Loading editor…</div>}>
          <MediaEditorStudio
            mode="reel"
            files={mediaFiles}
            initialMusic={editorMusic}
            initialEdits={mediaEdits}
            onClose={() => setEditorOpen(false)}
            onApply={({ files, music, edits }) => {
              replaceMediaFiles(files);
              setMediaEdits(edits);
              setOverlayText(edits.overlayText || '');
              setOverlayPosition(edits.overlayPosition || { x: 50, y: 50 });
              if (music) {
                setEditorMusic(music);
                setAudioTrack(music.title);
                if (music.file) {
                  setAudioFile(music.file);
                  setAudioPreviewUrl(URL.createObjectURL(music.file));
                } else {
                  setAudioFile(null);
                  setAudioPreviewUrl('');
                }
              }
              setStudioError('');
              setEditorOpen(false);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
