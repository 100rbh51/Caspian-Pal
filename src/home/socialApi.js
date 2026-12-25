import { supabase } from '../supabase';
import { isMissingSchemaError } from '../tripUtils';
import { listCommunities } from '../communitiesApi';
import { messagePreview } from '../useChatAlerts';

// Home add-ons for a travel crowd: quick travel polls, quote posts, post views, "Not interested",
// a one-tap trip join request and the latest talk in your travel communities. The rules live in
// 20261231130000_home_travel_social.sql.

export const POLL_MIN = 2;
export const POLL_MAX = 4;
export const POLL_OPTION_MAX = 60;
const SOCIAL_MEDIA_BUCKET = 'social-media';
const mediaUrl = (path) => supabase.storage.from(SOCIAL_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;

// ---------------------------------------------------------------------------
// Travel polls
// ---------------------------------------------------------------------------

const toPoll = (row) => (row ? {
  options: (Array.isArray(row.options) ? row.options : []).map((option) => ({
    id: option.id,
    label: option.label,
    position: Number(option.position) || 0,
    votes: Number(option.votes) || 0
  })),
  total: Number(row.total_votes) || 0,
  myOption: row.my_option || null
} : null);

/** Polls for these posts: Map of post id to { options, total, myOption }. */
export async function fetchPostPolls(postIds) {
  const ids = [...new Set(postIds)].filter(Boolean).slice(0, 100);
  if (!ids.length) return { polls: new Map(), error: null };
  const { data, error } = await supabase.rpc('caspian_post_polls', { p_post_ids: ids });
  if (error) return { polls: new Map(), error: isMissingSchemaError(error) ? null : error };
  return { polls: new Map((data || []).map((row) => [row.post_id, toPoll(row)])), error: null };
}

/** Vote, switch, or take the vote back (optionId null). Returns the poll as it is now. */
export async function votePostPoll(postId, optionId) {
  const { data, error } = await supabase.rpc('caspian_vote_post_poll', { p_post_id: postId, p_option_id: optionId || null });
  return { poll: error ? null : toPoll(data), error };
}

/** The author adds the options once, right after sharing the post as a poll. */
export async function setPostPoll(postId, labels) {
  const { data, error } = await supabase.rpc('caspian_set_post_poll', { p_post_id: postId, p_labels: labels });
  return { poll: error ? null : toPoll(data), error };
}

/**
 * The sentence our own database functions wrote for people ("A poll needs 2 to 4 options."), or ''
 * for anything else, which callers turn into their usual friendly message.
 */
export function dbReason(error) {
  const message = String(error?.message || '');
  return ['22023', '42501', 'P0001'].includes(error?.code) && /^[A-Z][^\n]{2,160}\.$/.test(message) ? message : '';
}

/** Clean options for the composer: trimmed, no blanks, no repeats. */
export const cleanPollOptions = (labels) => {
  const seen = new Set();
  return labels.map((label) => String(label || '').trim()).filter((label) => {
    const key = label.toLowerCase();
    if (!label || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** What a poll looks like after your vote (shown at once, before the database answers). */
export function pollWithVote(poll, optionId) {
  if (!poll) return poll;
  const previous = poll.myOption;
  if (previous === optionId) return poll;
  const options = poll.options.map((option) => ({
    ...option,
    votes: Math.max(0, option.votes - (option.id === previous ? 1 : 0) + (option.id === optionId ? 1 : 0))
  }));
  const total = Math.max(0, poll.total - (previous ? 1 : 0) + (optionId ? 1 : 0));
  return { ...poll, options, total, myOption: optionId || null };
}

/** Whole percentages that add up to 100 (largest remainders get the leftover points). */
export function pollPercents(poll) {
  const total = poll?.total || 0;
  if (!total) return (poll?.options || []).map(() => 0);
  const raw = poll.options.map((option) => (option.votes * 100) / total);
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = raw.map((value, index) => [value - floors[index], index]).sort((a, b) => b[0] - a[0]);
  for (const [, index] of order) {
    if (left <= 0) break;
    if (poll.options[index].votes > 0) {
      floors[index] += 1;
      left -= 1;
    }
  }
  return floors;
}

// ---------------------------------------------------------------------------
// Quote posts: the post or trip a post shares, read with your own access
// ---------------------------------------------------------------------------

/**
 * The originals quoted by these posts. Only what you may see comes back; anything missing shows
 * as no longer available.
 */
export async function fetchQuotedItems({ postIds = [], tripIds = [] }) {
  const posts = [...new Set(postIds)].filter(Boolean).slice(0, 100);
  const trips = [...new Set(tripIds)].filter(Boolean).slice(0, 100);
  const [postResult, tripResult] = await Promise.all([
    posts.length
      ? supabase.from('posts').select('id, user_id, username, avatar_url, media_paths, caption, location, created_at, has_poll, quote_kind').in('id', posts)
      : { data: [] },
    trips.length
      ? supabase.from('trips').select('id, creator_id, title, destination, origin_city, start_date, end_date, status, trip_code, budget_per_person, max_companions, companions_count').in('id', trips)
      : { data: [] }
  ]);
  const people = [...new Set([
    ...(postResult.data || []).map((row) => row.user_id),
    ...(tripResult.data || []).map((row) => row.creator_id)
  ])];
  const profiles = people.length
    ? await supabase.from('profiles').select('id, username, avatar_url, is_verified').in('id', people)
    : { data: [] };
  const byId = new Map((profiles.data || []).map((row) => [row.id, row]));
  return {
    posts: new Map((postResult.data || []).map((row) => [row.id, {
      ...row,
      kind: 'post',
      username: byId.get(row.user_id)?.username || row.username,
      avatar_url: byId.get(row.user_id)?.avatar_url || row.avatar_url,
      is_verified: byId.get(row.user_id)?.is_verified === true,
      media: (row.media_paths || []).map(mediaUrl)
    }])),
    trips: new Map((tripResult.data || []).map((row) => [row.id, {
      ...row,
      kind: 'trip',
      user_id: row.creator_id,
      username: byId.get(row.creator_id)?.username || '',
      avatar_url: byId.get(row.creator_id)?.avatar_url || ''
    }])),
    error: postResult.error || tripResult.error || null
  };
}

// ---------------------------------------------------------------------------
// Views and "Not interested"
// ---------------------------------------------------------------------------

/** One view per person and post; the author's own views don't count (record_post_view). */
export async function recordPostView(postId) {
  const { error } = await supabase.rpc('record_post_view', { p_post_id: postId });
  if (!error) return { error: null };
  if (!isMissingSchemaError(error)) return { error };
  // An older database without the function: the table still counts it.
  const { error: insertError } = await supabase.from('post_views')
    .upsert({ post_id: postId }, { onConflict: 'post_id,user_id', ignoreDuplicates: true });
  return { error: insertError && !isMissingSchemaError(insertError) ? insertError : null };
}

export async function setPostNotInterested(userId, postId, notInterested) {
  const { error } = notInterested
    ? await supabase.from('post_feedback').insert({ post_id: postId, reason: 'not_interested' })
    : await supabase.from('post_feedback').delete().eq('user_id', userId).eq('post_id', postId).eq('reason', 'not_interested');
  return { error: error?.code === '23505' ? null : error };
}

// ---------------------------------------------------------------------------
// Trips: a join request straight from Home
// ---------------------------------------------------------------------------

/**
 * Asks to join a trip with no note. When the trip's rules say no (verified members only, full,
 * requests closed), reason says why in the trip's own words.
 */
export async function requestTripJoin(userId, tripId) {
  const { data, error } = await supabase.from('trip_requests')
    .insert({ trip_id: tripId, requester_id: userId, intro_note: '' })
    .select('id, status').single();
  if (!error) return { status: data?.status || 'pending', reason: '', error: null };
  if (error.code === '23505') return { status: 'pending', reason: '', error: null };
  const { data: reason } = await supabase.rpc('caspian_trip_join_block_reason', { p_trip_id: tripId });
  return { status: '', reason: typeof reason === 'string' ? reason : '', error };
}

// ---------------------------------------------------------------------------
// Communities: the latest talk in the travel communities you are in
// ---------------------------------------------------------------------------

const DISCUSSION_COLUMNS = 'id,community_id,user_id,sender_name,body,created_at,message_type,media_type,is_vanish';
const DISCUSSION_COLUMNS_BASE = 'id,community_id,user_id,sender_name,body,created_at';

/**
 * Your communities (most members first) and, for each with recent talk, its latest messages
 * (vanishing ones left out), newest community first.
 */
export async function fetchCommunityDiscussions(userId, { perCommunity = 2, limit = 60 } = {}) {
  if (!userId) return { communities: [], discussions: [], error: null };
  const { communities, error } = await listCommunities(supabase, userId);
  if (error) return { communities: [], discussions: [], error: isMissingSchemaError(error) ? null : error };
  if (!communities.length) return { communities: [], discussions: [], error: null };
  const ids = communities.map((community) => community.id);
  let result = await supabase.from('travel_community_messages').select(DISCUSSION_COLUMNS)
    .in('community_id', ids).order('created_at', { ascending: false }).limit(limit);
  if (result.error && isMissingSchemaError(result.error)) {
    result = await supabase.from('travel_community_messages').select(DISCUSSION_COLUMNS_BASE)
      .in('community_id', ids).order('created_at', { ascending: false }).limit(limit);
  }
  if (result.error) return { communities, discussions: [], error: result.error };
  const byCommunity = new Map();
  for (const row of result.data || []) {
    if (row.is_vanish) continue;
    const list = byCommunity.get(row.community_id) || [];
    if (list.length >= perCommunity) continue;
    list.push({ ...row, preview: messagePreview(row) });
    byCommunity.set(row.community_id, list);
  }
  const people = [...new Set([...byCommunity.values()].flat().map((row) => row.user_id))];
  const profiles = people.length
    ? await supabase.from('profiles').select('id, username, avatar_url').in('id', people)
    : { data: [] };
  const byId = new Map((profiles.data || []).map((row) => [row.id, row]));
  const discussions = communities
    .filter((community) => byCommunity.has(community.id))
    .map((community) => ({
      community,
      messages: byCommunity.get(community.id).map((row) => ({
        ...row,
        username: byId.get(row.user_id)?.username || '',
        avatar_url: byId.get(row.user_id)?.avatar_url || ''
      }))
    }))
    .sort((first, second) => String(second.messages[0].created_at).localeCompare(String(first.messages[0].created_at)));
  return { communities, discussions, error: null };
}
