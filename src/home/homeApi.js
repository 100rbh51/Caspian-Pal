import { supabase } from '../supabase';
import { isMissingSchemaError } from '../tripUtils';
import { COMMENT_MAX, SITE_URL } from '../reels/reelsApi';

// Home posts: links, loading one post, editing, comments with replies and likes, tags, trip links,
// "Hide post" and "Mute". Reads and writes go through the rules in the Home upgrade migration.

export const POST_CAPTION_MAX = 2200;
export const POST_LOCATION_MAX = 120;
export const POST_TAG_LIMIT = 20;
const SOCIAL_MEDIA_BUCKET = 'social-media';
const POST_COLUMNS_LEGACY = 'id, user_id, username, avatar_url, media_paths, caption, location, likes_count, comments_count, music_title, music_artist, music_cover, music_preview_url, music_start_sec, music_duration, media_edits, created_at';
const POST_COLUMNS = `${POST_COLUMNS_LEGACY}, trip_id, edited_at`;
// Polls, quotes and views (20261231130000).
const POST_COLUMNS_SOCIAL = `${POST_COLUMNS}, has_poll, quote_kind, quoted_post_id, quoted_trip_id, views_count`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isPostId = (value) => UUID.test(String(value || ''));
export const postLink = (postId) => `${SITE_URL}/?post=${postId}`;
const mediaUrl = (path) => supabase.storage.from(SOCIAL_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;

// The people tagged in posts (accepted tags, plus your own pending ones), with fresh names.
export async function fetchPostTags(postIds) {
  const ids = [...new Set(postIds)].filter(Boolean);
  if (!ids.length) return { tags: [], error: null };
  const { data, error } = await supabase.from('post_tags').select('post_id, tagged_user_id, status').in('post_id', ids);
  if (error) return { tags: [], error: isMissingSchemaError(error) ? null : error };
  const people = [...new Set((data || []).map((row) => row.tagged_user_id))];
  const profiles = people.length
    ? await supabase.from('profiles').select('id, username, avatar_url').in('id', people)
    : { data: [] };
  const byId = new Map((profiles.data || []).map((row) => [row.id, row]));
  const tags = (data || [])
    .map((row) => ({
      post_id: row.post_id,
      id: row.tagged_user_id,
      status: row.status,
      username: byId.get(row.tagged_user_id)?.username || '',
      avatar_url: byId.get(row.tagged_user_id)?.avatar_url || ''
    }))
    .filter((tag) => tag.username);
  return { tags, error: null };
}

// Titles of the trips posts are linked to (only trips you can see come back).
export async function fetchTripTitles(tripIds) {
  const ids = [...new Set(tripIds)].filter(Boolean);
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from('trips').select('id, title, destination').in('id', ids);
  if (error) return new Map();
  return new Map((data || []).map((trip) => [trip.id, trip]));
}

// One post, shaped like a Home card, for a notification or a shared link. post is null when it is
// gone or you may not see it (a private account you don't follow, a block).
export async function fetchPostById(postId) {
  if (!isPostId(postId)) return { post: null, error: null };
  let result = await supabase.from('posts').select(POST_COLUMNS_SOCIAL).eq('id', postId).maybeSingle();
  if (result.error && isMissingSchemaError(result.error)) {
    result = await supabase.from('posts').select(POST_COLUMNS).eq('id', postId).maybeSingle();
  }
  if (result.error && isMissingSchemaError(result.error)) {
    result = await supabase.from('posts').select(POST_COLUMNS_LEGACY).eq('id', postId).maybeSingle();
  }
  if (result.error) return { post: null, error: result.error };
  const row = result.data;
  if (!row) return { post: null, error: null };
  const [owner, tags, trips] = await Promise.all([
    supabase.from('profiles').select('id, username, avatar_url, is_verified, privacy_settings').eq('id', row.user_id).maybeSingle(),
    fetchPostTags([row.id]),
    fetchTripTitles([row.trip_id])
  ]);
  const media = (row.media_paths || []).map(mediaUrl);
  return {
    post: {
      ...row,
      kind: 'post',
      username: owner.data?.username || row.username,
      avatar_url: owner.data?.avatar_url || row.avatar_url,
      is_verified: owner.data?.is_verified === true,
      hide_like_counts: owner.data?.privacy_settings?.hide_like_counts === true,
      media,
      media_urls: media,
      tagged: tags.tags.filter((tag) => tag.status === 'accepted'),
      trip: row.trip_id ? trips.get(row.trip_id) || null : null
    },
    error: null
  };
}

// Owner only: caption, place and trip link. Returns the saved values.
export async function updatePostDetails({ postId, caption, location, tripId }) {
  const { data, error } = await supabase.rpc('update_post_details', {
    p_post_id: postId,
    p_caption: String(caption || '').slice(0, POST_CAPTION_MAX),
    p_location: String(location || '').slice(0, POST_LOCATION_MAX),
    p_trip_id: tripId || null
  });
  return { post: data || null, error };
}

// Tags people in your post, one at a time, so someone who doesn't allow tags (or has blocked you)
// doesn't stop the rest. Returns who could not be tagged.
export async function addPostTags(postId, people) {
  const refused = [];
  let firstError = null;
  for (const person of people) {
    const { error } = await supabase.from('post_tags').insert({ post_id: postId, tagged_user_id: person.id });
    if (error && error.code !== '23505') {
      refused.push(person);
      firstError = firstError || error;
    }
  }
  return { refused, error: firstError };
}

export const removePostTag = (postId, personId) => supabase.from('post_tags').delete()
  .eq('post_id', postId).eq('tagged_user_id', personId);

// A tag waiting for your approval ("Approve tags first"): approve shows it on your profile.
export const approvePostTag = (postId, userId) => supabase.from('post_tags').update({ status: 'accepted' })
  .eq('post_id', postId).eq('tagged_user_id', userId);

// Trips you created or joined, newest first, for "Link a trip".
export async function fetchMyTrips(userId) {
  if (!userId) return { trips: [], error: null };
  const [created, joined] = await Promise.all([
    supabase.from('trips').select('id, title, destination, start_date').eq('creator_id', userId)
      .order('start_date', { ascending: false }).limit(50),
    supabase.from('trip_members').select('trip_id').eq('user_id', userId).limit(100)
  ]);
  if (created.error) return { trips: [], error: created.error };
  const own = created.data || [];
  const known = new Set(own.map((trip) => trip.id));
  const otherIds = (joined.data || []).map((row) => row.trip_id).filter((id) => id && !known.has(id));
  const others = otherIds.length
    ? await supabase.from('trips').select('id, title, destination, start_date').in('id', otherIds)
    : { data: [] };
  const trips = [...own, ...(others.data || [])]
    .sort((first, second) => String(second.start_date || '').localeCompare(String(first.start_date || '')));
  return { trips, error: null };
}

// "Hide post": kept per account, so it stays hidden on every device.
export async function setFeedItemHidden(kind, itemId, hidden) {
  const column = kind === 'reel' ? 'reel_id' : 'post_id';
  const { error } = hidden
    ? await supabase.from('hidden_feed_items').insert({ [column]: itemId })
    : await supabase.from('hidden_feed_items').delete().eq(column, itemId);
  return { error: error?.code === '23505' ? null : error };
}

// "Mute": their posts, Reels and stories leave your feed and their activity stops notifying you.
// Returns your whole muted list.
export async function setMuted(targetId, muted) {
  const { data, error } = await supabase.rpc('caspian_set_muted', { p_target: targetId, p_muted: Boolean(muted) });
  return { muted: Array.isArray(data) ? data : null, error };
}

// ---------------------------------------------------------------------------
// The Home feed: one ranked stream of posts, Reels and open trips (get_home_feed). Trips is open
// trips with posts linked to a trip; Communities is what fellow community members share.
// ---------------------------------------------------------------------------

export const HOME_FEED_PAGE = 15;
const HOME_FEED_MODES = { Home: 'for_you', Following: 'following', Favorites: 'favorites', Trips: 'trips', Communities: 'communities' };
export const homeFeedMode = (feedMode) => HOME_FEED_MODES[feedMode] || 'for_you';

// One page of the feed. asOf pins later pages to the moment the first page was read, so new posts
// never shift what "load more" returns; the reply says which moment was used. missing: the
// database doesn't have the feed yet (the app then reads the tables directly).
export async function fetchHomeFeed({ mode = 'for_you', limit = HOME_FEED_PAGE, offset = 0, asOf = null } = {}) {
  const { data, error } = await supabase.rpc('get_home_feed', {
    p_mode: mode,
    p_limit: limit,
    p_offset: offset,
    p_as_of: asOf || null
  });
  if (error) return { rows: [], asOf: null, error, missing: isMissingSchemaError(error) };
  const rows = Array.isArray(data) ? data : [];
  return { rows, asOf: rows[0]?.feed_as_of || asOf || null, error: null, missing: false };
}

// "Trending now" on Home: the most used #hashtags and the busiest destinations this week, from
// the same search the Search tab uses (it already leaves out blocked and muted people).
export async function fetchHomeTrending(limit = 8) {
  const { data, error } = await supabase.rpc('search_caspian', { p_query: '', p_limit: limit });
  if (error) return { tags: [], places: [], error: isMissingSchemaError(error) ? null : error };
  const tags = (data?.trending_tags || [])
    .map((row) => String(row?.tag || '').replace(/^#/, '').trim())
    .filter(Boolean)
    .slice(0, limit);
  const places = (data?.trending_destinations || [])
    .map((row) => String(row?.name || '').trim())
    .filter(Boolean)
    .slice(0, limit);
  return { tags, places, error: null };
}

// ---------------------------------------------------------------------------
// Comments on posts: one level of replies, likes, owner hide and delete
// ---------------------------------------------------------------------------

const COMMENT_COLUMNS = 'id,post_id,user_id,username,avatar_url,body,created_at,parent_id,likes_count,replies_count,is_hidden';
const COMMENT_COLUMNS_V1 = 'id,post_id,user_id,username,avatar_url,body,created_at';
const chunks = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, index * size + size));
const normalizeComment = (row) => ({
  ...row,
  parent_id: row.parent_id || null,
  likes_count: Number(row.likes_count) || 0,
  replies_count: Number(row.replies_count) || 0,
  is_hidden: Boolean(row.is_hidden)
});

export async function fetchPostComments(postId, userId) {
  let threaded = true;
  let result = await supabase.from('post_comments').select(COMMENT_COLUMNS)
    .eq('post_id', postId).order('created_at', { ascending: true }).limit(400);
  if (result.error && isMissingSchemaError(result.error)) {
    threaded = false;
    result = await supabase.from('post_comments').select(COMMENT_COLUMNS_V1)
      .eq('post_id', postId).order('created_at', { ascending: true }).limit(400);
  }
  if (result.error) return { comments: [], liked: new Set(), threaded, error: result.error };
  const rows = (result.data || []).map(normalizeComment);
  const liked = new Set();
  if (threaded && userId && rows.length) {
    for (const ids of chunks(rows.map((row) => row.id), 150)) {
      const likes = await supabase.from('post_comment_likes').select('comment_id').eq('user_id', userId).in('comment_id', ids);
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

async function commentAuthor(userId, fallbackUsername) {
  const { data } = await supabase.from('profiles').select('username, avatar_url').eq('id', userId).maybeSingle();
  return { username: data?.username || fallbackUsername || 'member', avatarUrl: data?.avatar_url || null };
}

export async function postPostComment({ userId, fallbackUsername = '', targetId, body, parentId = null }) {
  const author = await commentAuthor(userId, fallbackUsername);
  const row = { post_id: targetId, user_id: userId, username: author.username, avatar_url: author.avatarUrl, body: String(body).slice(0, COMMENT_MAX) };
  if (parentId) row.parent_id = parentId;
  const { data, error } = await supabase.from('post_comments').insert(row).select('*').single();
  return { comment: data ? normalizeComment(data) : null, error };
}

export async function setPostCommentLike(userId, commentId, liked) {
  const { error } = liked
    ? await supabase.from('post_comment_likes').insert({ comment_id: commentId })
    : await supabase.from('post_comment_likes').delete().eq('comment_id', commentId).eq('user_id', userId);
  return { error: error?.code === '23505' ? null : error };
}

export const setPostCommentHidden = (commentId, hidden) => supabase.rpc('caspian_set_post_comment_hidden', {
  p_comment_id: commentId,
  p_hidden: Boolean(hidden)
});

export async function deletePostComment(commentId) {
  const { data, error } = await supabase.from('post_comments').delete().eq('id', commentId).select('id');
  if (error) return { error };
  return { error: data?.length ? null : { code: '42501', message: 'That comment could not be deleted.' } };
}

// What the comments sheet calls for a post (see ReelCommentsSheet's api prop).
export const POST_COMMENT_API = Object.freeze({
  fetch: fetchPostComments,
  post: postPostComment,
  like: setPostCommentLike,
  hide: setPostCommentHidden,
  remove: deletePostComment
});
