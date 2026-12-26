// Travel communities (supabase/migrations/20261230000000_travel_communities.sql): your communities
// and each community's chat. Until that migration runs, every call reports `missing` so the
// Community tab can say they are on their way instead of showing an error.
//
// Communities are private: you see one only once you are in it (you created it, or a member added
// you from Community info through caspian_add_community_members). There is no directory of every
// community; 20261231040000_realtime_typing_and_private_communities.sql makes the database refuse
// one, and until it runs the app still lists only your own communities.
//
// One explicit opt-in on top (20261231200000_discoverable_communities.sql): admins can switch on
// "Public community" (is_discoverable). Such a community appears in caspian_suggested_communities
// (name, region or interest, description, photo and member count only) and travellers join it with
// one tap through caspian_join_community. Its chat stays members only. Every community starts members
// only, whatever the insert says (20261231234500_private_communities_visibility.sql). Before 200000
// runs, the list is empty and the switch says a database update is needed.
//
// Community info, admins, groups inside a community and rich messages (photos, videos, locations,
// polls, trips) come from 20261231020000_community_info_and_rich_messages.sql. Before it runs, the chat
// keeps working with text (a location or trip is sent as text with its link), and the rest says a
// database update is needed. Replies (reply_to_id) come from 20261231030000_community_message_replies.sql;
// before it runs, a reply says so and messages load without the quote.
import { isMissingSchemaError } from './tripUtils';
import { errorReason, userError } from './userMessages';
import { newMessageId } from './dmApi';
import { MAX_VIDEO_UPLOAD_BYTES, prepareMediaForUpload } from './mediaUploadUtils';
import { WEBSITE_URL } from './privacyDefaults';
import { removeUploadedPhoto, uploadGroupPhoto } from './groupApi';
import { isMissingColumnError, isMissingFunctionError } from './richMessages';

const BASE_COMMUNITY_COLUMNS = 'id,name,tag,description,verified_only,created_by,member_count,created_at';
const COMMUNITY_COLUMN_SETS = [
  `${BASE_COMMUNITY_COLUMNS},avatar_url,admins_only_edit,admins_only_add,is_discoverable`,
  `${BASE_COMMUNITY_COLUMNS},avatar_url,admins_only_edit,admins_only_add`,
  BASE_COMMUNITY_COLUMNS
];
const BASE_MESSAGE_COLUMNS = 'id,community_id,user_id,sender_name,body,created_at';
const RICH_MESSAGE_COLUMNS = `${BASE_MESSAGE_COLUMNS},message_type,metadata,media_url,media_type,poll_options,poll_votes,is_vanish`;
const MEDIA_BUCKET = 'social-media';
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

export const COMMUNITY_NAME_MIN = 3;
export const COMMUNITY_NAME_MAX = 60;
export const COMMUNITY_TAG_MAX = 40;
export const COMMUNITY_ABOUT_MAX = 280;
export const COMMUNITY_GROUP_NAME_MAX = 80;
export const COMMUNITY_TAGS = ['Himalayas', 'Beaches', 'Solo travel', 'Backpacking', 'Road trips', 'Treks', 'Food trails', 'Spiritual', 'Women travellers', 'Budget'];
export const COMMUNITY_GROUP_SUGGESTIONS = ['General', 'Weekend batch', 'Ride share', 'Stays and hostels', 'Photography'];

// Ideas for a first community, shown on Home while there is no public community to join. Each one
// opens Create community filled in; the traveller can change everything before creating it. Every
// idea is named after a place and a way of travelling, so the name says who it is for.
export const COMMUNITY_STARTERS = [
  { name: 'Himachal Backpackers', tag: 'Backpacking', description: 'Manali, Kasol, Spiti and Bir on a budget: hostels, overnight buses, treks and backpacking partners.' },
  { name: 'Ladakh Road Riders', tag: 'Road trips', description: 'Leh, Khardung La, Nubra and Pangong by bike or car: permits, acclimatisation, fuel stops and riding partners.' },
  { name: 'Konkan Coastal Riders', tag: 'Beaches', description: 'Coastal rides and beach hopping from Alibaug to Goa: monsoon routes, shacks and quiet coves.' },
  { name: 'Char Dham Yatris', tag: 'Spiritual', description: 'Darshan, yatra routes, stays and weather updates for Yamunotri, Gangotri, Kedarnath and Badrinath.' },
  { name: 'Rajasthan Desert Trails', tag: 'Food trails', description: 'Jaipur, Jodhpur and Jaisalmer: forts, desert camps, food walks and travel buddies.' },
  { name: 'Northeast Women Travellers', tag: 'Women travellers', description: 'Meghalaya, Sikkim and Arunachal for women: safe stays, permits and travel buddies.' }
];
export const SUGGESTIONS_PENDING = 'Public communities need a database update.';

export const COMMUNITIES_PENDING = 'Travel communities are almost ready. Check back soon.';
const UPDATE_NEEDED = 'Community chats need a database update';

export const isMissingCommunities = (error) => isMissingSchemaError(error);

/** Friendly text for a failed community action; `policyReason` explains a permission refusal. */
export function communityError(firstSentence, error, policyReason = '') {
  if (error?.code === '23505') return 'A community with that name already exists. Try another name.';
  if (error?.code === '42501' && policyReason) return `${firstSentence} ${policyReason}`;
  if (error?.code === '23514') return `${firstSentence} Check the name and description lengths.`;
  return userError(firstSentence, error);
}

/** Like communityError, and says a database update is needed while 20261231020000 is pending. */
export function communityInfoErrorText(firstSentence, error, migrationPending = false) {
  if (error?.code === '23505') return `${firstSentence} A community with that name already exists.`;
  const reason = errorReason(error);
  if (reason !== 'Try again.') return `${firstSentence} ${reason}`;
  const code = error?.code || '';
  if (migrationPending || isMissingSchemaError(error)) return `${firstSentence} ${UPDATE_NEEDED} (error ${code || 'PGRST202'}).`;
  return code ? `${firstSentence} Try again (error ${code}).` : `${firstSentence} Try again.`;
}

// Which columns this database has: the newest set first, falling back once a column is missing.
let communityColumnSet = 0;
let richMessages = null; // null: not known yet; false: before 20261231020000.
let replyColumn = null; // null: not known yet; false: before 20261231030000.

const mentionsReplyColumn = (error) => isMissingColumnError(error) && /reply_to_id/.test(`${error.message || ''} ${error.details || ''}`);
const messageColumns = () => `${richMessages === false ? BASE_MESSAGE_COLUMNS : RICH_MESSAGE_COLUMNS}${replyColumn === false ? '' : ',reply_to_id'}`;

/** False once this database turns out not to have community replies yet. */
export const communityRepliesReady = () => replyColumn !== false;
export const COMMUNITY_REPLIES_PENDING = 'Replies in communities need a database update.';

async function selectCommunities(build) {
  for (;;) {
    const result = await build(COMMUNITY_COLUMN_SETS[communityColumnSet]);
    if (!isMissingColumnError(result.error) || communityColumnSet === COMMUNITY_COLUMN_SETS.length - 1) return result;
    communityColumnSet += 1;
  }
}

/** The communities you are in, most members first, each with your role in it. */
export async function listCommunities(supabase, userId) {
  const mine = await supabase.from('travel_community_members').select('community_id,role').eq('user_id', userId);
  if (mine.error) return { communities: [], missing: isMissingCommunities(mine.error), error: mine.error };
  const roles = new Map((mine.data || []).map((row) => [row.community_id, row.role]));
  if (!roles.size) return { communities: [], missing: false, error: null };
  const list = await selectCommunities((columns) => supabase.from('travel_communities').select(columns)
    .in('id', [...roles.keys()])
    .order('member_count', { ascending: false }).order('created_at', { ascending: false }).limit(500));
  if (list.error) return { communities: [], missing: isMissingCommunities(list.error), error: list.error };
  return {
    communities: (list.data || [])
      .filter((community) => roles.has(community.id))
      .map((community) => ({ ...community, role: roles.get(community.id) })),
    missing: false,
    error: null
  };
}

export async function createCommunity(supabase, { name, tag, description, verifiedOnly }) {
  const insert = supabase.from('travel_communities')
    .insert({
      name: name.trim().replace(/\s+/g, ' '),
      tag: tag.trim().slice(0, COMMUNITY_TAG_MAX),
      description: description.trim().slice(0, COMMUNITY_ABOUT_MAX),
      verified_only: Boolean(verifiedOnly)
    });
  const { data, error } = await insert.select(BASE_COMMUNITY_COLUMNS).single();
  if (error) return { community: null, missing: isMissingCommunities(error), error };
  // The creator joins as owner in the same insert (a database trigger).
  return {
    community: { admins_only_edit: true, admins_only_add: false, avatar_url: null, is_discoverable: false, ...data, member_count: Math.max(1, data.member_count || 0), role: 'owner' },
    missing: false,
    error: null
  };
}

export async function leaveCommunity(supabase, communityId, userId) {
  const { data, error } = await supabase.from('travel_community_members').delete()
    .eq('community_id', communityId).eq('user_id', userId).select('user_id');
  if (error) return { error };
  // Row-level security skips the row instead of refusing (an admin before 20261231020000).
  return data?.length ? { error: null } : { error: new Error('Admins can leave once communities are updated. Ask the creator to dismiss you as admin first.') };
}

// ----- Suggestions (20261231200000) -----

const SUGGESTION_KEYS = ['id', 'name', 'tag', 'description', 'avatar_url', 'verified_only', 'member_count', 'created_at', 'can_join'];

/**
 * Public communities you are not in, matched to your trip types first (never members-only ones).
 * `missing` is true before 20261231200000 runs (the list is then empty, not an error).
 */
export async function listSuggestedCommunities(supabase, limit = 8) {
  const { data, error, migrationPending } = await callCommunityFunction(supabase, 'caspian_suggested_communities', { p_limit: limit });
  if (error) return { communities: [], missing: migrationPending || isMissingCommunities(error), error: migrationPending ? null : error };
  const communities = (Array.isArray(data) ? data : [])
    .filter((row) => row && row.id && row.name)
    .map((row) => Object.fromEntries(SUGGESTION_KEYS.map((key) => [key, row[key] ?? null])))
    .map((row) => ({ ...row, tag: row.tag || '', description: row.description || '', member_count: Number(row.member_count) || 0, verified_only: Boolean(row.verified_only), can_join: row.can_join !== false }));
  return { communities, missing: false, error: null };
}

/** Joins a public community as a member and returns it as listCommunities would (with your role). */
export async function joinCommunity(supabase, communityId) {
  const { data, error, migrationPending } = await callCommunityFunction(supabase, 'caspian_join_community', { p_community_id: communityId });
  if (error) return { community: null, error, migrationPending };
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.id) return { community: null, error: new Error('This community isn’t open to join. A member can add you.'), migrationPending: false };
  return { community: { ...row, member_count: Math.max(1, Number(row.member_count) || 0), role: row.role || 'member' }, error: null, migrationPending: false };
}

/** Admins only: makes the community public (or members only again). */
export function setCommunityDiscoverable(supabase, communityId, discoverable) {
  return callCommunityFunction(supabase, 'caspian_set_community_discoverable', { p_community_id: communityId, p_discoverable: Boolean(discoverable) });
}

/** Text for a failed join: the database's own sentence when it has one. */
export function joinErrorText(error, migrationPending = false) {
  if (migrationPending) return `Couldn’t join yet. ${SUGGESTIONS_PENDING}`;
  if (error?.code === 'P0001' && error.message) return error.message;
  return userError('Couldn’t join this community.', error);
}

// ----- Messages -----

/** The latest 150 messages, oldest first, with rich fields and replies once the database has them. */
export async function loadCommunityMessages(supabase, communityId) {
  const query = (columns) => supabase.from('travel_community_messages').select(columns)
    .eq('community_id', communityId).order('created_at', { ascending: false }).limit(150);
  let result = await query(messageColumns());
  // A missing column: drop replies, then rich fields, whichever the database is missing.
  for (let step = 0; step < 2 && isMissingColumnError(result.error); step += 1) {
    if (replyColumn !== false && mentionsReplyColumn(result.error)) replyColumn = false;
    else if (richMessages !== false) richMessages = false;
    else if (replyColumn !== false) replyColumn = false;
    else break;
    result = await query(messageColumns());
  }
  if (!result.error) {
    if (richMessages === null) richMessages = true;
    if (replyColumn === null) replyColumn = true;
  }
  return { messages: (result.data || []).slice().reverse(), error: result.error };
}

/**
 * The open chat's regular check, kept light: messages from `since` on (ISO time; the latest 150
 * when empty), and for `ids` (the newest on screen) only their votes, to spot new votes and
 * deleted messages. Resolves to { messages, fresh, error }; fresh is null when not checked.
 */
export async function syncCommunityMessages(supabase, communityId, { since = '', ids = [] } = {}) {
  if (!since || richMessages === null || replyColumn === null) {
    const { messages, error } = await loadCommunityMessages(supabase, communityId);
    return { messages, fresh: null, error };
  }
  const [newer, fresh] = await Promise.all([
    supabase.from('travel_community_messages').select(messageColumns()).eq('community_id', communityId).gte('created_at', since)
      .order('created_at', { ascending: true }).limit(200),
    ids.length
      ? supabase.from('travel_community_messages').select(richMessages ? 'id,poll_votes' : 'id').in('id', ids)
      : { data: null, error: null }
  ]);
  if (newer.error) return { messages: [], fresh: null, error: newer.error };
  return { messages: newer.data || [], fresh: fresh.error ? null : fresh.data, error: null };
}

// Inserts a message and reads it back. A reply on a database without reply_to_id goes again without
// it, and says so (replyDropped).
async function insertMessage(supabase, row, columns) {
  const replying = Boolean(row.reply_to_id);
  const insert = (values, select) => supabase.from('travel_community_messages').insert(values).select(select).single();
  const { data, error } = await insert(row, replying ? `${columns},reply_to_id` : columns);
  if (!replying || !mentionsReplyColumn(error)) {
    if (replying && !error) replyColumn = true;
    return { data, error, replyDropped: false };
  }
  replyColumn = false;
  const withoutReply = { ...row };
  delete withoutReply.reply_to_id;
  const retry = await insert(withoutReply, columns);
  return { data: retry.data, error: retry.error, replyDropped: !retry.error };
}

const pendingError = (what) => Object.assign(new Error(`${what} in communities need a database update.`), { code: 'PGRST204', pendingUpdate: true });

// What a rich message is called in a "needs a database update" message.
const richWhat = (rich) => (
  rich.vanish ? 'Disappearing messages' : rich.type === 'poll' ? 'Polls' : rich.type === 'file' ? 'Documents'
    : rich.mediaType === 'audio' ? 'Voice notes' : 'Photos and videos'
);

/**
 * Sends a message. `rich` (optional): { type: 'media' | 'file' | 'poll' | 'location' | 'trip', metadata,
 * mediaUrl, mediaType (image, video or audio), pollOptions, vanish }. Before the rich-message update, locations
 * and trips go out as text (their body says where, with a link) and the rest is refused with a clear reason;
 * so are documents and voice notes while the database has the first version of that update.
 * `replyToId` makes it a reply to that message; on a database without replies the message goes
 * without the quote (replyDropped). Resolves to { message, error, asText, replyDropped }.
 */
export async function sendCommunityMessage(supabase, communityId, body, rich = null, { replyToId = '' } = {}) {
  const base = { community_id: communityId, body: String(body || '').trim().slice(0, 2000) };
  if (replyToId && replyColumn !== false) base.reply_to_id = replyToId;
  const replyDropped = Boolean(replyToId) && replyColumn === false;
  const plain = async () => {
    const result = await insertMessage(supabase, base, BASE_MESSAGE_COLUMNS);
    return { ...result, replyDropped: replyDropped || result.replyDropped };
  };
  const textOnly = !rich || ['location', 'trip'].includes(rich.type);
  const fallback = async () => {
    if (!textOnly) return { message: null, error: pendingError(richWhat(rich)), asText: false, replyDropped: false };
    if (rich?.vanish) return { message: null, error: pendingError('Disappearing messages'), asText: false, replyDropped: false };
    const { data, error, replyDropped: dropped } = await plain();
    return { message: data || null, error, asText: Boolean(rich) && !error, replyDropped: dropped && !error };
  };
  if (!rich) {
    if (richMessages === false) return fallback();
    const { data, error, replyDropped: dropped } = await plain();
    return { message: data || null, error, asText: false, replyDropped: dropped && !error };
  }
  if (richMessages === false) return fallback();
  const row = {
    ...base,
    message_type: rich.type === 'text' ? 'text' : rich.type,
    metadata: rich.metadata || {},
    is_vanish: Boolean(rich.vanish)
  };
  if (rich.type === 'media' || rich.type === 'file') {
    row.media_url = rich.mediaUrl;
    row.media_type = rich.type === 'file' ? 'file' : rich.mediaType;
  }
  if (rich.type === 'poll') row.poll_options = rich.pollOptions || [];
  const { data, error, replyDropped: dropped } = await insertMessage(supabase, row, RICH_MESSAGE_COLUMNS);
  if (isMissingColumnError(error)) {
    richMessages = false;
    return fallback();
  }
  if (!error) richMessages = true;
  // The first version of the update knows neither documents nor voice notes (its check refuses them).
  if (error?.code === '23514' && (rich.type === 'file' || rich.mediaType === 'audio')) {
    return { message: null, error: pendingError(richWhat(rich)), asText: false, replyDropped: false };
  }
  return { message: data || null, error, asText: false, replyDropped: (replyDropped || dropped) && !error };
}

/**
 * Uploads a photo, video or voice note for a community message to your messages folder; resolves to
 * { url, path, mediaType }. Voice notes go up as recorded.
 */
export async function uploadCommunityMedia(supabase, userId, file) {
  const isVideo = file?.type?.startsWith('video/');
  const isAudio = file?.type?.startsWith('audio/');
  if (!file || !(isVideo || isAudio || file.type?.startsWith('image/'))) throw new Error('Choose a photo or a video.');
  if (isVideo && file.size > MAX_VIDEO_UPLOAD_BYTES) throw new Error('Choose a video under 25 MB.');
  if (!isVideo && file.size > MAX_IMAGE_BYTES) throw new Error('Photos must be 50 MB or smaller.');
  const upload = isAudio ? file : await prepareMediaForUpload(file);
  const path = `${userId}/messages/${newMessageId()}-${String(upload.name || 'media').replace(/[^\w.-]/g, '_')}`;
  const bucket = supabase.storage.from(MEDIA_BUCKET);
  const { error } = await bucket.upload(path, upload, { contentType: upload.type, upsert: false });
  if (error) throw error;
  return { url: bucket.getPublicUrl(path).data.publicUrl, path, mediaType: isVideo ? 'video' : isAudio ? 'audio' : 'image' };
}

export const removeCommunityMedia = (supabase, path) => removeUploadedPhoto(supabase, path);

/** Your whole choice in a poll (empty takes your vote back); resolves to { votes, error, migrationPending }. */
export async function voteCommunityPoll(supabase, messageId, optionIds) {
  const { data, error } = await supabase.rpc('caspian_vote_community_poll', { p_message_id: messageId, p_option_ids: optionIds });
  return { votes: data && typeof data === 'object' ? data : null, error, migrationPending: isMissingFunctionError(error) };
}

/** Deletes the community's disappearing messages (leaving a chat with them on). */
export async function clearCommunityVanish(supabase, communityId) {
  const { error } = await supabase.from('travel_community_messages').delete().eq('community_id', communityId).eq('is_vanish', true);
  if (error && !isMissingColumnError(error)) console.warn('Disappearing community messages could not be cleared:', error.message);
}

/** Adds a message once, keeping the list in time order; a newer copy (a vote) replaces the old one. */
export function mergeCommunityMessage(list, message) {
  if (!message?.id) return list;
  const index = list.findIndex((item) => item.id === message.id);
  if (index >= 0) {
    const current = list[index];
    const changed = Object.keys(message).some((key) => JSON.stringify(message[key]) !== JSON.stringify(current[key]));
    if (!changed) return list;
    const next = list.slice();
    next[index] = { ...current, ...message };
    return next;
  }
  return [...list, message].sort((first, second) => new Date(first.created_at) - new Date(second.created_at));
}

// ----- Members -----

const PROFILE_COLUMNS = 'id,username,full_name,avatar_url,is_verified';

/** Up to 500 members with their profiles; resolves to { members, error }. */
export async function loadCommunityMembers(supabase, communityId) {
  const { data, error } = await supabase.from('travel_community_members').select('user_id,role,joined_at')
    .eq('community_id', communityId).order('joined_at', { ascending: true }).limit(500);
  if (error) return { members: [], error };
  const ids = (data || []).map((row) => row.user_id);
  const profiles = ids.length ? await supabase.from('profiles').select(PROFILE_COLUMNS).in('id', ids) : { data: [] };
  if (profiles.error) console.warn('Community member profiles could not load:', profiles.error.message);
  const byId = new Map((profiles.data || []).map((profile) => [profile.id, profile]));
  return { members: (data || []).map((row) => ({ ...row, profile: byId.get(row.user_id) || null })), error: null };
}

/** People you follow or who follow you, for Add members; resolves to { candidates, blockedIds }. */
export async function loadFollowCandidates(supabase, userId) {
  const [following, followers, me] = await Promise.all([
    supabase.from('follows').select('following_id,status').eq('follower_id', userId).limit(500),
    supabase.from('follows').select('follower_id,status').eq('following_id', userId).limit(500),
    supabase.from('profiles').select('blocked_users').eq('id', userId).maybeSingle()
  ]);
  const blockedIds = Array.isArray(me.data?.blocked_users) ? me.data.blocked_users : [];
  const followingIds = new Set((following.data || []).filter((row) => row.status === 'accepted').map((row) => row.following_id));
  const followerIds = new Set((followers.data || []).filter((row) => row.status === 'accepted').map((row) => row.follower_id));
  const ids = [...new Set([...followingIds, ...followerIds])].filter((id) => id && id !== userId && !blockedIds.includes(id));
  if (!ids.length) return { candidates: [], blockedIds };
  const { data } = await supabase.from('profiles').select('id,username,full_name,avatar_url,blocked_users').in('id', ids);
  const candidates = (data || [])
    .filter((person) => person.username && !(person.blocked_users || []).includes(userId))
    .map((person) => ({
      ...person,
      relation: followingIds.has(person.id) && followerIds.has(person.id) ? 'You follow each other' : followerIds.has(person.id) ? 'Follows you' : 'Following'
    }));
  return { candidates, blockedIds };
}

// ----- Groups inside a community -----

async function callCommunityFunction(supabase, name, args) {
  const { data, error } = await supabase.rpc(name, args);
  return { data: error ? null : data, error, migrationPending: isMissingFunctionError(error) };
}

/** The community's groups ({ id, name, avatar_url, member_count, is_member }); members only. */
export function listCommunityGroups(supabase, communityId) {
  return callCommunityFunction(supabase, 'caspian_community_groups', { p_community_id: communityId });
}

export function createCommunityGroup(supabase, communityId, name) {
  return callCommunityFunction(supabase, 'caspian_create_community_group', { p_community_id: communityId, p_name: name });
}

export function joinCommunityGroup(supabase, groupId) {
  return callCommunityFunction(supabase, 'caspian_join_community_group', { p_group_id: groupId });
}

// ----- Community info -----

/** Plain text about the community for the share sheet or the clipboard. */
export function communityShareText({ title, description, tag, total, discoverable = false }) {
  return [
    `“${title}” on Caspian Pal`,
    description || '',
    [tag, `${total} ${total === 1 ? 'traveller' : 'travellers'}`].filter(Boolean).join(' · '),
    discoverable
      ? `A public community: join it from Public communities in the app, or ask a member to add you. Caspian Pal: ${WEBSITE_URL}`
      : `A members-only community: ask a member to add you. Caspian Pal: ${WEBSITE_URL}`
  ].filter(Boolean).join('\n');
}

/** What Community info (GroupInfoScreen with kind "community") calls; see groupInfoApi in groupApi.js. */
export function communityInfoApi(supabase, userId, community) {
  const communityId = community.id;
  return {
    kind: 'community',
    maxPeople: Infinity,
    nameMin: COMMUNITY_NAME_MIN,
    nameMax: COMMUNITY_NAME_MAX,
    descriptionMax: COMMUNITY_ABOUT_MAX,
    update: (current, { name, description, avatarUrl }) => callCommunityFunction(supabase, 'caspian_update_community', {
      p_community_id: communityId, p_name: name, p_description: description || '', p_avatar_url: avatarUrl || ''
    }),
    uploadPhoto: (file) => uploadGroupPhoto(supabase, { userId, groupId: communityId, file, prefix: 'community' }),
    removePhoto: (path) => removeUploadedPhoto(supabase, path),
    addMembers: (ids) => callCommunityFunction(supabase, 'caspian_add_community_members', { p_community_id: communityId, p_member_ids: ids }),
    setPermissions: ({ adminsOnlyEdit, adminsOnlyAdd }) => callCommunityFunction(supabase, 'caspian_set_community_permissions', {
      p_community_id: communityId, p_admins_only_edit: Boolean(adminsOnlyEdit), p_admins_only_add: Boolean(adminsOnlyAdd)
    }),
    setRole: (memberId, role) => callCommunityFunction(supabase, 'caspian_set_community_member_role', {
      p_community_id: communityId, p_user_id: memberId, p_role: role
    }),
    removeMember: (memberId) => callCommunityFunction(supabase, 'caspian_remove_community_member', { p_community_id: communityId, p_user_id: memberId }),
    setDiscoverable: (discoverable) => setCommunityDiscoverable(supabase, communityId, discoverable),
    leave: async () => {
      const { error } = await leaveCommunity(supabase, communityId, userId);
      return { data: null, error, migrationPending: false };
    },
    remove: async () => {
      const { data, error } = await supabase.from('travel_communities').delete().eq('id', communityId).select('id');
      if (error) return { data: null, error, migrationPending: false };
      return data?.length ? { data, error: null, migrationPending: false } : { data: null, error: new Error('Only the community creator can delete it.'), migrationPending: false };
    },
    errorText: communityInfoErrorText,
    shareText: ({ title, description, total }) => communityShareText({ title, description, tag: community.tag, total, discoverable: community.is_discoverable === true })
  };
}
