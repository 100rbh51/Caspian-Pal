// Reels data: the ranked feed (get_reels_feed), cards, likes, saves, follows, watch time,
// "Your control" feedback and preferences, sharing, and uploads with progress (phase 1), then
// comments with replies and likes, saved collections, watch history, creator analytics and
// audio pages (phase 2).
// Server side: supabase/migrations/20261231070000_reels_phase1.sql and 20261231080000_reels_phase2.sql.
import { supabase } from '../supabase';
import { withReelExtras } from './reelTags';
import { isMissingSchemaError } from '../tripUtils';

export const REELS_BUCKET = 'reels';
export const REEL_MAX_BYTES = 40 * 1024 * 1024;
// Every new Reel is 15 seconds to 3 minutes long (20261231230000 checks it too).
export const REEL_MIN_SECONDS = 15;
export const REEL_MAX_SECONDS = 180;
export const REEL_LENGTH_MESSAGE = 'Reels must be between 15 seconds and 3 minutes long.';
// A view counts once someone else has watched a Reel for this long, once per account.
export const QUALIFIED_VIEW_SECONDS = 10;
export const REEL_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
export const REEL_CAPTION_MAX = 2200;
export const REEL_PAGE_SIZE = 8;
export const SITE_URL = 'https://caspianpal.me';

export { CATEGORIES, CATEGORY_IDS, DEFAULT_CATEGORY, categoryChoices, categoryLabel, isCategory } from './reelCategories';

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
  for (const match of String(text || '').matchAll(/#?([\p{L}\p{M}\p{N}_\u200c\u200d]{1,50})/gu)) {
    const tag = match[1].toLowerCase();
    if (!tags.includes(tag)) tags.push(tag);
    if (tags.length >= 30) break;
  }
  return tags;
};

// Text a search looks through: caption, creator, tags, sound and category.
export const reelMatches = (reel, query, extra = '') => {
  const needle = query.trim().toLowerCase().replace(/^[#@]/, '');
  if (!needle) return true;
  return [reel.caption, reel.username, reel.full_name, reel.audio_name, reel.audio_artist, reel.category, (reel.hashtags || []).join(' '), extra]
    .some((value) => String(value || '').toLowerCase().includes(needle));
};

export const timeAgo = (value) => {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (!Number.isFinite(seconds) || seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  return `${Math.floor(seconds / 604800)}w`;
};

// "5m ago", or "just now".
export const agoLabel = (value) => {
  const ago = timeAgo(value);
  return ago === 'now' ? 'just now' : `${ago} ago`;
};

// Text split into plain parts, #hashtags and @mentions, for clickable tags and names. A mention
// needs a space or the start before '@' (so emails stay text) and drops a trailing full stop.
export const captionParts = (caption) => {
  const parts = [];
  const text = String(caption || '');
  // Vowel signs and joiners (\p{M}, U+200C, U+200D) keep Hindi tags like #मनाली whole.
  const pattern = /((?<![\p{L}\p{M}\p{N}_.@])@|#)([\p{L}\p{M}\p{N}_.\u200c\u200d]{1,50})/gu;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const kind = match[1];
    const word = kind === '@' ? match[2].replace(/\.+$/, '') : match[2].split('.')[0];
    if (!word) continue;
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push(kind === '#' ? { text: `#${word}`, tag: word.toLowerCase() } : { text: `@${word}`, mention: word });
    last = match.index + 1 + word.length;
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
    reposts_count: Number(row.reposts_count) || 0,
    is_reposted: Boolean(row.is_reposted),
    views_count: Number(row.views_count) || 0,
    follow_status: row.follow_status || 'none'
  };
}

// Reposts live in the shared reposts table (one row per person per Reel), which profiles read for
// their reposts too. The feed functions don't count them, so cards get the count and your own
// repost from one query per page. A failed lookup leaves the cards at zero rather than failing.
async function withReposts(reels) {
  if (!reels.length) return reels;
  const [{ data: auth }, { data, error }] = await Promise.all([
    supabase.auth.getSession(),
    supabase.from('reposts').select('reel_id,user_id').in('reel_id', reels.map((reel) => reel.id)).limit(5000)
  ]);
  if (error) return reels;
  const me = auth?.session?.user?.id || '';
  const counts = new Map();
  const mine = new Set();
  for (const row of data || []) {
    counts.set(row.reel_id, (counts.get(row.reel_id) || 0) + 1);
    if (row.user_id === me) mine.add(row.reel_id);
  }
  return reels.map((reel) => ({ ...reel, reposts_count: counts.get(reel.id) || 0, is_reposted: mine.has(reel.id) }));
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
  return { reels: await withReelExtras(await withReposts((data || []).map(normalizeReel))), error: null, missing: false };
}

export async function fetchReelCards(ids) {
  const { data, error } = await supabase.rpc('get_reel_cards', { p_ids: ids });
  return { reels: await withReelExtras(await withReposts((data || []).map(normalizeReel))), error };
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

export async function setReelRepost(userId, reelId, reposted) {
  const { error } = reposted
    ? await supabase.from('reposts').insert({ user_id: userId, reel_id: reelId })
    : await supabase.from('reposts').delete().eq('user_id', userId).eq('reel_id', reelId);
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

/** Counts a qualified view after 10 seconds of watching. data is true when it counted now. */
export const recordQualifiedReelView = (reelId, seconds) => supabase.rpc('record_reel_view', {
  p_reel_id: reelId,
  p_watch_seconds: Math.round(Math.min(Math.max(seconds, 0), 3600) * 10) / 10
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

// ---------------------------------------------------------------------------
// Phase 2: comments with replies and likes
// ---------------------------------------------------------------------------

export const COMMENT_MAX = 2000;
const COMMENT_COLUMNS = 'id,reel_id,user_id,username,avatar_url,body,created_at,parent_id,likes_count,replies_count,is_hidden';
const COMMENT_COLUMNS_V1 = 'id,reel_id,user_id,username,avatar_url,body,created_at';
const chunks = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, index * size + size));
const normalizeComment = (row) => ({
  ...row,
  parent_id: row.parent_id || null,
  likes_count: Number(row.likes_count) || 0,
  replies_count: Number(row.replies_count) || 0,
  is_hidden: Boolean(row.is_hidden)
});

// Comments on a reel, oldest first, with fresh names and photos and the ones you liked.
// Works against a database without replies (phase 1) by reading the older columns.
export async function fetchReelComments(reelId, userId) {
  let threaded = true;
  let result = await supabase.from('reel_comments').select(COMMENT_COLUMNS)
    .eq('reel_id', reelId).order('created_at', { ascending: true }).limit(400);
  if (result.error && isMissingSchemaError(result.error)) {
    threaded = false;
    result = await supabase.from('reel_comments').select(COMMENT_COLUMNS_V1)
      .eq('reel_id', reelId).order('created_at', { ascending: true }).limit(400);
  }
  if (result.error) return { comments: [], liked: new Set(), threaded, error: result.error };
  const rows = (result.data || []).map(normalizeComment);
  const liked = new Set();
  if (threaded && userId && rows.length) {
    for (const ids of chunks(rows.map((row) => row.id), 150)) {
      const likes = await supabase.from('reel_comment_likes').select('comment_id').eq('user_id', userId).in('comment_id', ids);
      if (likes.error) {
        if (isMissingSchemaError(likes.error)) threaded = false;
        break;
      }
      for (const like of likes.data || []) liked.add(like.comment_id);
    }
  }
  const people = [...new Set(rows.map((row) => row.user_id))];
  const profiles = people.length ? await supabase.from('profiles').select('id,username,avatar_url').in('id', people) : { data: [] };
  const byId = new Map((profiles.data || []).map((row) => [row.id, row]));
  const comments = rows.map((row) => ({
    ...row,
    username: byId.get(row.user_id)?.username || row.username,
    avatar_url: byId.get(row.user_id)?.avatar_url || row.avatar_url
  }));
  return { comments, liked, threaded, error: null };
}

export async function postReelComment({ userId, fallbackUsername = '', reelId, body, parentId = null }) {
  const author = await reelAuthor(userId, fallbackUsername);
  const row = { reel_id: reelId, user_id: userId, username: author.username, avatar_url: author.avatarUrl, body: String(body).slice(0, COMMENT_MAX) };
  if (parentId) row.parent_id = parentId;
  const { data, error } = await supabase.from('reel_comments').insert(row).select('*').single();
  return { comment: data ? normalizeComment(data) : null, error };
}

export async function setCommentLike(userId, commentId, liked) {
  const { error } = liked
    ? await supabase.from('reel_comment_likes').insert({ comment_id: commentId })
    : await supabase.from('reel_comment_likes').delete().eq('comment_id', commentId).eq('user_id', userId);
  return { error: error?.code === '23505' ? null : error };
}

// Creator only: hide a comment on your reel from everyone but its writer, or show it again.
export const setCommentHidden = (commentId, hidden) => supabase.rpc('caspian_set_reel_comment_hidden', {
  p_comment_id: commentId,
  p_hidden: Boolean(hidden)
});

// Deletes your comment, or any comment on your own reel. Replies go with it.
export async function deleteReelComment(commentId) {
  const { data, error } = await supabase.from('reel_comments').delete().eq('id', commentId).select('id');
  if (error) return { error };
  return { error: data?.length ? null : { code: '42501', message: 'That comment could not be deleted.' } };
}

// The member behind an @mention, or '' when nobody has that username.
export async function profileIdByUsername(username) {
  const name = String(username || '').replace(/^@/, '').trim();
  if (!name) return { id: '', error: null };
  const { data, error } = await supabase.from('profiles').select('id').ilike('username', name.replace(/[\\%_]/g, (match) => `\\${match}`)).limit(1);
  return { id: data?.[0]?.id || '', error };
}

// ---------------------------------------------------------------------------
// Phase 2: saved collections
// ---------------------------------------------------------------------------

export const COLLECTION_NAME_MAX = 40;
export const COLLECTION_LIMIT = 50;

export async function listCollections(userId) {
  const { data, error } = await supabase.from('reel_collections').select('id,name,created_at,updated_at')
    .eq('user_id', userId).order('created_at', { ascending: true }).limit(COLLECTION_LIMIT);
  return { collections: data || [], error, missing: isMissingSchemaError(error) };
}

const collectionError = (error) => (error?.code === '23505'
  ? { ...error, message: 'You already have a collection with that name.' }
  : error);

export async function createCollection(name) {
  const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, COLLECTION_NAME_MAX);
  const { data, error } = await supabase.from('reel_collections').insert({ name: clean }).select('id,name,created_at,updated_at').single();
  return { collection: data || null, error: collectionError(error) };
}

export async function renameCollection(id, name) {
  const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, COLLECTION_NAME_MAX);
  const { data, error } = await supabase.from('reel_collections').update({ name: clean }).eq('id', id).select('id,name,created_at,updated_at').single();
  return { collection: data || null, error: collectionError(error) };
}

// Deleting a collection keeps its reels in All saved.
export const deleteCollection = (id) => supabase.from('reel_collections').delete().eq('id', id);

// Is this reel saved, and in which collection (null = All saved only).
export async function fetchSaveState(userId, reelId) {
  const { data, error } = await supabase.from('reel_saves').select('collection_id').eq('user_id', userId).eq('reel_id', reelId).maybeSingle();
  return { saved: Boolean(data), collectionId: data?.collection_id || null, error };
}

// Saves the reel (when it is not saved yet) and puts it in a collection, or back in All saved.
export async function saveReelTo(userId, reelId, collectionId) {
  const inserted = await supabase.from('reel_saves').insert({ reel_id: reelId, user_id: userId, collection_id: collectionId || null });
  if (!inserted.error) return { created: true, error: null };
  if (inserted.error.code !== '23505') return { created: false, error: inserted.error };
  const { error } = await supabase.from('reel_saves').update({ collection_id: collectionId || null }).eq('user_id', userId).eq('reel_id', reelId);
  return { created: false, error };
}

// Saved reels newest first, as cards, each with its collection.
export async function fetchSavedReels(userId) {
  const { data, error } = await supabase.from('reel_saves').select('reel_id,collection_id,created_at')
    .eq('user_id', userId).order('created_at', { ascending: false }).limit(300);
  if (error) return { reels: [], error };
  const rows = data || [];
  const cards = new Map();
  for (const ids of chunks(rows.map((row) => row.reel_id), 100)) {
    const result = await fetchReelCards(ids);
    if (result.error) return { reels: [], error: result.error };
    for (const card of result.reels) cards.set(card.id, card);
  }
  return {
    reels: rows.filter((row) => cards.has(row.reel_id)).map((row) => ({ ...cards.get(row.reel_id), collection_id: row.collection_id || null, saved_at: row.created_at })),
    error: null
  };
}

// ---------------------------------------------------------------------------
// Phase 2: watch history
// ---------------------------------------------------------------------------

export async function fetchWatchHistory(userId, limit = 120) {
  const { data, error } = await supabase.from('reel_views').select('reel_id,viewed_at,watch_duration_sec,completed')
    .eq('user_id', userId).order('viewed_at', { ascending: false }).limit(limit);
  if (error) return { items: [], error };
  const rows = data || [];
  const cards = new Map();
  for (const ids of chunks(rows.map((row) => row.reel_id), 100)) {
    const result = await fetchReelCards(ids);
    if (result.error) return { items: [], error: result.error };
    for (const card of result.reels) cards.set(card.id, card);
  }
  return {
    items: rows.filter((row) => cards.has(row.reel_id)).map((row) => ({
      ...cards.get(row.reel_id),
      viewed_at: row.viewed_at,
      watched_sec: Number(row.watch_duration_sec) || 0,
      completed: Boolean(row.completed)
    })),
    error: null
  };
}

export const removeFromHistory = (userId, reelId) => supabase.from('reel_views').delete().eq('user_id', userId).eq('reel_id', reelId);
export const clearWatchHistory = (userId) => supabase.from('reel_views').delete().eq('user_id', userId);

// ---------------------------------------------------------------------------
// Phase 2: creator analytics and audio pages
// ---------------------------------------------------------------------------

const num = (value) => Number(value) || 0;

export async function fetchCreatorAnalytics() {
  const { data, error } = await supabase.rpc('get_creator_reel_analytics');
  if (error) return { stats: null, error, missing: missingFeed(error) };
  const totals = data?.totals || {};
  return {
    stats: {
      totals: Object.fromEntries(['reels', 'views', 'plays', 'likes', 'comments', 'shares', 'saves', 'reach', 'avg_watch_sec', 'completion_rate', 'engagement_rate'].map((key) => [key, num(totals[key])])),
      reels: (data?.reels || []).map((row) => ({
        ...normalizeReel({ ...row, views_count: row.views, likes_count: row.likes, comments_count: row.comments, shares_count: row.shares, saves_count: row.saves }),
        plays: num(row.plays),
        avg_watch_sec: num(row.avg_watch_sec),
        completion_rate: num(row.completion_rate),
        engagement_rate: num(row.engagement_rate)
      })),
      generatedAt: data?.generated_at || null
    },
    error: null,
    missing: false
  };
}

export const isOriginalAudio = (reel) => Boolean(reel?.is_original_audio)
  || !String(reel?.audio_name || '').trim()
  || String(reel?.audio_name || '').trim().toLowerCase() === 'original audio';

export async function fetchReelsByAudio({ name, artist = null, limit = 24, offset = 0 }) {
  const { data, error } = await supabase.rpc('get_reels_by_audio', {
    p_audio_name: name,
    p_limit: limit,
    p_offset: offset,
    p_audio_artist: artist || null
  });
  if (error) return { total: 0, reels: [], error, missing: missingFeed(error) };
  return { total: num(data?.total), reels: (data?.reels || []).map(normalizeReel), error: null, missing: false };
}

// ---------------------------------------------------------------------------
// Phase 3: editing a posted Reel, @mention suggestions and trending
// ---------------------------------------------------------------------------

// Caption (hashtags follow it), category and visibility. Returns the saved values.
export async function updateReelDetails({ reelId, caption, category, visibility }) {
  const { data, error } = await supabase.rpc('update_reel_details', {
    p_reel_id: reelId,
    p_caption: caption,
    p_category: category,
    p_visibility: visibility
  });
  if (error) return { reel: null, error, missing: missingFeed(error) };
  return { reel: data || null, error: null, missing: false };
}

export async function fetchAccountPrivate(userId) {
  const { data } = await supabase.from('profiles').select('is_private').eq('id', userId).maybeSingle();
  return Boolean(data?.is_private);
}

// Tags written in a caption, as the server reads them (letters with their vowel signs, digits and _).
export const captionHashtags = (caption) => {
  const tags = [];
  for (const part of captionParts(caption)) {
    const tag = part.tag?.toLowerCase();
    if (tag && /^[\p{L}\p{M}\p{N}_\u200c\u200d]{1,50}$/u.test(tag) && !tags.includes(tag)) tags.push(tag);
  }
  return tags;
};

// What an edit saves as hashtags: tags added separately when posting stay, and the caption's own
// tags follow the new caption (the same rule as update_reel_details).
export const editedHashtags = (reel, caption) => {
  const oldCaptionTags = captionHashtags(reel.caption);
  const kept = (reel.hashtags || []).filter((tag) => !oldCaptionTags.includes(tag));
  return [...new Set([...kept, ...captionHashtags(caption)])].slice(0, 30);
};

// The @name being typed just before the caret, if any: { start, query }.
const MENTION_BEFORE_CARET = /(^|[^\p{L}\p{N}_.@])@([\p{L}\p{N}_.]{0,30})$/u;
export const activeMention = (text, caret) => {
  const before = String(text || '').slice(0, Math.max(0, caret ?? 0));
  const match = MENTION_BEFORE_CARET.exec(before);
  return match ? { start: before.length - match[2].length - 1, query: match[2] } : null;
};

// Puts @username in place of the name being typed (and the rest of that word), with a space after.
export const insertMention = (text, mention, caret, username) => {
  const value = String(text || '');
  const rest = value.slice(caret).replace(/^[\p{L}\p{N}_.]+/u, '').replace(/^ /, '');
  const inserted = `@${username} `;
  return { text: `${value.slice(0, mention.start)}${inserted}${rest}`, caret: mention.start + inserted.length };
};

const mentionCache = new Map();
// Members to suggest after @: people you follow first, then your followers, then everyone else
// whose username or name starts with the query.
export async function fetchMentionSuggestions(query, userId) {
  const wanted = String(query || '').toLowerCase();
  const key = `${userId}|${wanted}`;
  if (mentionCache.has(key)) return { people: mentionCache.get(key), error: null };
  let { data, error } = await supabase.rpc('caspian_mention_suggestions', { p_query: wanted, p_limit: 6 });
  if (error && ['PGRST202', '42883'].includes(error.code)) {
    if (!wanted) return { people: [], error: null };
    ({ data, error } = await supabase
      .from('profiles')
      .select('id, username, full_name, avatar_url, is_verified')
      .ilike('username', `${wanted.replace(/[\\%_]/g, (match) => `\\${match}`)}%`)
      .neq('id', userId)
      .order('username')
      .limit(6));
  }
  if (error) return { people: [], error };
  const people = (data || []).filter((person) => person?.username);
  if (mentionCache.size > 80) mentionCache.clear();
  mentionCache.set(key, people);
  return { people, error: null };
}

// The hashtags and tracks used most in the last 30 days, in Reels you can see.
export async function fetchReelsTrending() {
  const { data, error } = await supabase.rpc('get_reels_trending', { p_days: 30, p_limit: 8 });
  if (error) return { hashtags: [], audio: [], error, missing: missingFeed(error) };
  return {
    hashtags: (data?.hashtags || []).filter((item) => item?.tag),
    audio: (data?.audio || []).filter((item) => item?.name),
    error: null,
    missing: false
  };
}
