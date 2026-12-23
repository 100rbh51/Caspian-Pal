// Reels data: the ranked feed (get_reels_feed), cards, likes, saves, follows, watch time,
// "Your control" feedback and preferences, sharing, and uploads with progress.
// Server side: supabase/migrations/20261231070000_reels_phase1.sql.
import { supabase } from '../supabase';
import { isMissingSchemaError } from '../tripUtils';

export const REELS_BUCKET = 'reels';
export const REEL_MAX_BYTES = 40 * 1024 * 1024;
export const REEL_MAX_SECONDS = 90;
export const REEL_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
export const REEL_CAPTION_MAX = 2200;
export const REEL_PAGE_SIZE = 8;
export const SITE_URL = 'https://caspianpal.me';

export const CATEGORIES = [
  { id: 'travel', label: 'Travel' },
  { id: 'educational', label: 'Educational' },
  { id: 'tech', label: 'Tech' },
  { id: 'comedy', label: 'Comedy' },
  { id: 'music', label: 'Music' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'lifestyle', label: 'Lifestyle' }
];
export const CATEGORY_IDS = CATEGORIES.map((item) => item.id);
export const categoryLabel = (id) => CATEGORIES.find((item) => item.id === id)?.label || 'Lifestyle';

export const FEED_MODES = [
  { id: 'for_you', label: 'For you' },
  { id: 'following', label: 'Following' },
  { id: 'fresh', label: 'Fresh' }
];
export const DURATIONS = [
  { id: 'all', label: 'Any length' },
  { id: 'short', label: '30 s or less' },
  { id: 'medium', label: 'Over 30 s' }
];
export const DAILY_LIMITS = [0, 15, 30, 60, 90];

export const DEFAULT_PREFS = Object.freeze({
  preferred: [], hidden: [], dataSaver: false, dailyLimit: 0, saved: false
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isReelId = (value) => UUID.test(String(value || ''));

export const reelMediaUrl = (path) => (path
  ? supabase.storage.from(REELS_BUCKET).getPublicUrl(path).data.publicUrl
  : '');

export const reelLink = (reelId) => `${SITE_URL}/?reel=${reelId}`;

export const compactCount = (value) => {
  const n = Number(value) || 0;
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
};

export const formatClock = (seconds) => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

// Hashtags typed in a field or a caption: lowercase, without '#', each once, at most 30.
export const parseHashtags = (text) => {
  const tags = [];
  for (const match of String(text || '').matchAll(/#?([\p{L}\p{N}_]{1,50})/gu)) {
    const tag = match[1].toLowerCase();
    if (!tags.includes(tag)) tags.push(tag);
    if (tags.length >= 30) break;
  }
  return tags;
};

// Caption text split into plain text and #hashtag parts, for clickable hashtags.
export const captionParts = (caption) => {
  const parts = [];
  const text = String(caption || '');
  const pattern = /#([\p{L}\p{N}_]{1,50})/gu;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: match[0], tag: match[1].toLowerCase() });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
};

// What the player needs from a card row.
export function normalizeReel(row) {
  const paths = row.media_paths?.length ? row.media_paths : row.video_path ? [row.video_path] : [];
  const isVideo = row.media_type !== 'slideshow';
  const trimStart = Math.max(0, Number(row.trim_start_sec) || 0);
  const trimEnd = Number(row.trim_end_sec) > trimStart ? Number(row.trim_end_sec) : null;
  return {
    ...row,
    isVideo,
    videoSrc: isVideo ? reelMediaUrl(row.video_path || paths[0]) : '',
    imageSrcs: isVideo ? [] : paths.map(reelMediaUrl),
    posterSrc: reelMediaUrl(row.cover_path) || (isVideo ? '' : reelMediaUrl(paths[0])),
    audioSrc: row.audio_path ? reelMediaUrl(row.audio_path) : (!isVideo && /^https:\/\//i.test(row.music_preview_url || '') ? row.music_preview_url : ''),
    trimStart,
    trimEnd,
    hashtags: row.hashtags || [],
    likes_count: Number(row.likes_count) || 0,
    comments_count: Number(row.comments_count) || 0,
    shares_count: Number(row.shares_count) || 0,
    saves_count: Number(row.saves_count) || 0,
    views_count: Number(row.views_count) || 0,
    follow_status: row.follow_status || 'none'
  };
}

const missingFeed = (error) => isMissingSchemaError(error) || ['PGRST202', '42883'].includes(error?.code);

export async function fetchReelsFeed({ mode, category, duration, hashtag, exclude = [], limit = REEL_PAGE_SIZE, offset = 0 }) {
  const { data, error } = await supabase.rpc('get_reels_feed', {
    p_mode: mode,
    p_category: category || 'all',
    p_duration: duration || 'all',
    p_limit: limit,
    p_offset: offset,
    p_exclude: exclude.slice(0, 300),
    p_hashtag: hashtag || null
  });
  if (error) return { reels: [], error, missing: missingFeed(error) };
  return { reels: (data || []).map(normalizeReel), error: null, missing: false };
}

export async function fetchReelCards(ids) {
  const { data, error } = await supabase.rpc('get_reel_cards', { p_ids: ids });
  return { reels: (data || []).map(normalizeReel), error };
}

export async function loadReelPrefs(userId) {
  const { data, error } = await supabase.from('user_reel_preferences')
    .select('preferred_categories,hidden_categories,data_saver,daily_limit_minutes')
    .eq('user_id', userId).maybeSingle();
  if (error) return { prefs: { ...DEFAULT_PREFS }, error };
  if (!data) return { prefs: { ...DEFAULT_PREFS }, error: null };
  return {
    prefs: {
      preferred: data.preferred_categories || [],
      hidden: data.hidden_categories || [],
      dataSaver: Boolean(data.data_saver),
      dailyLimit: Number(data.daily_limit_minutes) || 0,
      saved: true
    },
    error: null
  };
}

export async function saveReelPrefs(userId, prefs) {
  const { error } = await supabase.from('user_reel_preferences').upsert({
    user_id: userId,
    preferred_categories: prefs.preferred.filter((id) => !prefs.hidden.includes(id)),
    hidden_categories: prefs.hidden,
    data_saver: prefs.dataSaver,
    daily_limit_minutes: prefs.dailyLimit
  }, { onConflict: 'user_id' });
  return { error };
}

export const resetRecommendations = () => supabase.rpc('caspian_reset_reel_recommendations');

export async function setReelLike(userId, reelId, liked) {
  const { error } = liked
    ? await supabase.from('reel_likes').insert({ reel_id: reelId, user_id: userId })
    : await supabase.from('reel_likes').delete().eq('reel_id', reelId).eq('user_id', userId);
  return { error: error?.code === '23505' ? null : error };
}

export async function setReelSave(userId, reelId, saved) {
  const { error } = saved
    ? await supabase.from('reel_saves').insert({ reel_id: reelId, user_id: userId })
    : await supabase.from('reel_saves').delete().eq('reel_id', reelId).eq('user_id', userId);
  return { error: error?.code === '23505' ? null : error };
}

// Follow or unfollow. A private account turns the follow into a request.
export async function setFollow(userId, creatorId, follow) {
  if (!follow) {
    const { error } = await supabase.from('follows').delete().eq('follower_id', userId).eq('following_id', creatorId);
    return { status: 'none', error };
  }
  const accepted = await supabase.from('follows').insert({ follower_id: userId, following_id: creatorId, status: 'accepted' });
  if (!accepted.error) return { status: 'following', error: null };
  if (accepted.error.code === '23505') return currentFollow(userId, creatorId);
  if (accepted.error.code !== '42501') return { status: 'none', error: accepted.error };
  const pending = await supabase.from('follows').insert({ follower_id: userId, following_id: creatorId, status: 'pending' });
  if (pending.error?.code === '23505') return currentFollow(userId, creatorId);
  return pending.error ? { status: 'none', error: pending.error } : { status: 'requested', error: null };
}

// Already following or requested (another screen did it): read which.
async function currentFollow(userId, creatorId) {
  const { data, error } = await supabase.from('follows').select('status')
    .eq('follower_id', userId).eq('following_id', creatorId).maybeSingle();
  if (error) return { status: 'none', error };
  return { status: data?.status === 'pending' ? 'requested' : data ? 'following' : 'none', error: null };
}

export const recordReelView = (reelId, seconds, completed) => supabase.rpc('caspian_record_reel_view', {
  p_reel_id: reelId,
  p_watch_sec: Math.round(Math.min(Math.max(seconds, 0), 3600) * 10) / 10,
  p_completed: Boolean(completed)
});

export async function sendReelFeedback(reelId, type) {
  const { error } = await supabase.from('reel_feedback').insert({ reel_id: reelId, feedback_type: type });
  return { error: error?.code === '23505' ? null : error };
}

export const undoReelFeedback = (userId, reelId, type) => supabase.from('reel_feedback').delete()
  .eq('user_id', userId).eq('reel_id', reelId).eq('feedback_type', type);

export async function loadMutedCreators(userId) {
  const { data, error } = await supabase.from('reel_feedback').select('creator_id')
    .eq('user_id', userId).eq('feedback_type', 'mute_creator').limit(200);
  if (error) return { creators: [], error };
  const ids = [...new Set((data || []).map((row) => row.creator_id).filter(Boolean))];
  if (!ids.length) return { creators: [], error: null };
  const profiles = await supabase.from('profiles').select('id,username,full_name,avatar_url').in('id', ids);
  const byId = new Map((profiles.data || []).map((row) => [row.id, row]));
  return { creators: ids.map((id) => byId.get(id) || { id, username: '' }), error: profiles.error };
}

export const unmuteCreator = (userId, creatorId) => supabase.from('reel_feedback').delete()
  .eq('user_id', userId).eq('feedback_type', 'mute_creator').eq('creator_id', creatorId);

// Counts a share once per member and kind (chat, group, community, link, system sheet).
// Returns true when it was new, so the on-screen count can go up.
export async function recordReelShare(reelId, target) {
  const { error } = await supabase.from('reel_shares').insert({ reel_id: reelId, target });
  return !error;
}

export async function deleteOwnReel(userId, reel) {
  const { error } = await supabase.from('reels').delete().eq('id', reel.id).eq('user_id', userId);
  if (error) return { error, cleanupError: null };
  const paths = [...(reel.media_paths || []), reel.video_path, reel.cover_path, reel.audio_path].filter(Boolean);
  const unique = [...new Set(paths)];
  const cleanup = unique.length ? await supabase.storage.from(REELS_BUCKET).remove(unique) : { error: null };
  return { error: null, cleanupError: cleanup.error };
}

// Uploads one file into the reels bucket with progress (0..1). Abortable through `signal`.
export async function uploadReelFile(path, file, { onProgress, signal } = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('Your session has ended. Sign in again to post.');
  const base = String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const url = `${base}/storage/v1/object/${REELS_BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;
  await new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', url);
    request.setRequestHeader('Authorization', `Bearer ${token}`);
    request.setRequestHeader('apikey', import.meta.env.VITE_SUPABASE_ANON_KEY || '');
    request.setRequestHeader('x-upsert', 'false');
    request.setRequestHeader('cache-control', 'max-age=3600');
    request.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress?.(1);
        resolve();
        return;
      }
      let message = `Upload failed (${request.status}).`;
      try {
        const body = JSON.parse(request.responseText || '{}');
        if (body.message || body.error) message = String(body.message || body.error);
      } catch {
        // Not JSON: keep the status message.
      }
      if (request.status === 413 || /maximum allowed size|too large/i.test(message)) message = 'This file is over 40 MB.';
      if (/mime type/i.test(message)) message = 'This file type is not supported. Use an MP4, WebM or MOV video.';
      reject(Object.assign(new Error(message), { status: request.status }));
    };
    request.onerror = () => reject(Object.assign(new Error('Upload failed. Check your connection and try again.'), { name: 'NetworkError' }));
    request.onabort = () => reject(Object.assign(new Error('Upload cancelled.'), { name: 'AbortError' }));
    if (signal) {
      if (signal.aborted) {
        request.abort();
        return;
      }
      signal.addEventListener('abort', () => request.abort(), { once: true });
    }
    request.send(file);
  });
  return path;
}

export const removeReelFiles = (paths) => (paths.length
  ? supabase.storage.from(REELS_BUCKET).remove(paths)
  : Promise.resolve({ error: null }));

// The member's username and photo for a new reel; creates the username if the profile has none.
export async function reelAuthor(userId, fallbackUsername = '') {
  const { data, error } = await supabase.from('profiles').select('username,avatar_url').eq('id', userId).maybeSingle();
  if (error) throw error;
  const username = String(data?.username || fallbackUsername || `member_${userId.replace(/-/g, '').slice(0, 12)}`).trim();
  if (!data?.username) {
    const { error: upsertError } = await supabase.from('profiles').upsert({ id: userId, username });
    if (upsertError) throw upsertError;
  }
  return { username, avatarUrl: data?.avatar_url || null };
}

export async function insertReel(row) {
  const { data, error } = await supabase.from('reels').insert(row).select('id').single();
  return { id: data?.id || '', error };
}
