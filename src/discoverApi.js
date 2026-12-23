import { POPULAR_DESTINATIONS, TRAVEL_INTERESTS, isMissingSchemaError } from './tripUtils';

// Traveller discovery reads public.profiles under its existing RLS policy (any signed-in
// member can read profiles). Visibility rules applied here:
//  - the Search directory and "Suggested for you" show public accounts only (is_private = false);
//  - private accounts appear by typed name/@username and in the Connect member list, without their
//    bio, interests or places, and follow via request;
//  - anyone the viewer blocked, or who blocked the viewer, is never shown;
//  - members who turned off Settings → Account suggestions are hidden unless the viewer already follows them;
//  - accounts without a username (onboarding not finished) are skipped.

const BASE_COLUMNS = 'id,username,full_name,avatar_url,bio,is_private,privacy_settings,blocked_users,created_at';
const TRAVEL_COLUMNS = `${BASE_COLUMNS},is_verified,travel_interests,visited_places`;
const ACTIVE_WINDOW_DAYS = 14;
const NEW_MEMBER_DAYS = 7;
export const DISCOVER_PAGE_SIZE = 24;

// Databases without the trips migration lack the travel columns; remember that after the first miss.
let travelColumnsMissing = false;
export const hasTravelColumns = () => !travelColumnsMissing;

/** Runs a profiles query with the travel columns, falling back to the base columns when they don't exist. */
export async function queryProfiles(supabase, build) {
  if (!travelColumnsMissing) {
    const result = await build(supabase.from('profiles').select(TRAVEL_COLUMNS));
    if (!isMissingSchemaError(result.error)) return result;
    travelColumnsMissing = true;
  }
  return build(supabase.from('profiles').select(BASE_COLUMNS));
}

// Strips characters that would break a PostgREST array literal ({a,b}).
const arrayTerm = (value) => String(value || '').replace(/[{}",\\()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
const titleCase = (value) => value.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
const likePattern = (value) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;

/** Canonical interests that contain the typed text ("trek" → Trekking). */
export const matchingInterests = (term) => {
  const lower = arrayTerm(term).toLowerCase();
  return lower.length < 2 ? [] : TRAVEL_INTERESTS.filter((interest) => interest.toLowerCase().includes(lower));
};

/** Place spellings to look for: as typed, Title Case, and popular destinations containing the text. */
export const placeVariants = (term) => {
  const clean = arrayTerm(term);
  if (clean.length < 2) return [];
  const lower = clean.toLowerCase();
  return [...new Set([clean, titleCase(lower), ...POPULAR_DESTINATIONS.filter((place) => place.toLowerCase().includes(lower))])];
};

/** Mirrors the who_can_message check that MessagesSection enforces when sending. */
// Message buttons show for everyone except accounts that accept messages from no one
// ("People you follow" accounts still get your message, in their Requests). For "Companions &
// followers", "Verified travellers only" and "Trip companions only" the chat itself says whether
// you can write.
export const messageAllowed = (profile) => (
  (profile?.privacy_settings?.who_can_message || 'everyone') !== 'no_one'
);

/** The viewer's interests, places, block list, followers and who they already follow or requested. */
export async function loadViewerContext(supabase, userId) {
  const [ownResult, followersResult, followingResult] = await Promise.all([
    queryProfiles(supabase, (query) => query.eq('id', userId).maybeSingle()),
    supabase.from('follows').select('follower_id').eq('following_id', userId).eq('status', 'accepted').limit(5000),
    supabase.from('follows').select('following_id').eq('follower_id', userId).limit(5000)
  ]);
  if (ownResult.error) throw ownResult.error;
  const own = ownResult.data || {};
  return {
    interests: Array.isArray(own.travel_interests) ? own.travel_interests : [],
    places: new Set((Array.isArray(own.visited_places) ? own.visited_places : []).map((place) => place.toLowerCase())),
    blockedIds: new Set(own.blocked_users || []),
    // Follower lookups are best-effort: on failure "Follows you" is hidden and messaging falls back to the safe default.
    followerIds: new Set(followersResult.error ? [] : (followersResult.data || []).map((row) => row.follower_id)),
    followingIds: new Set(followingResult.error ? [] : (followingResult.data || []).map((row) => row.following_id))
  };
}

/** Posts + Reels per member in the last two weeks, used to rank active travellers first. Best-effort. */
export async function loadRecentActivity(supabase) {
  const since = new Date(Date.now() - ACTIVE_WINDOW_DAYS * 86_400_000).toISOString();
  const recent = (table) => supabase.from(table).select('user_id').gte('created_at', since)
    .order('created_at', { ascending: false }).limit(300);
  const results = await Promise.all([recent('posts'), recent('reels')]);
  const counts = new Map();
  results.forEach((result) => {
    (result.error ? [] : result.data || []).forEach((row) => counts.set(row.user_id, (counts.get(row.user_id) || 0) + 1));
  });
  return counts;
}

const isDiscoverable = (profile, userId, ctx) => Boolean(profile?.username)
  && profile.id !== userId
  && !ctx.blockedIds.has(profile.id)
  && !(profile.blocked_users || []).includes(userId)
  && (profile.privacy_settings?.account_suggestions !== false || ctx.followingIds.has(profile.id));

const toTraveler = (profile, ctx, activity) => {
  const interests = Array.isArray(profile.travel_interests) ? profile.travel_interests : [];
  const places = Array.isArray(profile.visited_places) ? profile.visited_places : [];
  const followsYou = ctx.followerIds.has(profile.id);
  const joinedAt = new Date(profile.created_at || 0).getTime();
  return {
    ...profile,
    interests,
    places,
    commonInterests: interests.filter((interest) => ctx.interests.includes(interest)),
    sharedPlaces: places.filter((place) => ctx.places.has(place.toLowerCase())),
    activity: activity.get(profile.id) || 0,
    isNew: joinedAt > Date.now() - NEW_MEMBER_DAYS * 86_400_000,
    followsYou,
    canMessage: messageAllowed(profile, followsYou)
  };
};

const newestFirst = (first, second) => new Date(second.created_at || 0) - new Date(first.created_at || 0);
export const byActivityThenNewest = (first, second) => (
  Math.min(second.activity, 5) - Math.min(first.activity, 5) || newestFirst(first, second)
);
const sharedCount = (traveler) => traveler.commonInterests.length + traveler.sharedPlaces.length;
export const bySuggestion = (first, second) => sharedCount(second) - sharedCount(first) || byActivityThenNewest(first, second);

/** One page of public travellers, newest sign-ups first, re-ranked by recent activity within the page. */
export async function fetchTravelersPage(supabase, { userId, ctx, activity, page = 0, pageSize = DISCOVER_PAGE_SIZE, interest = '' }) {
  const from = page * pageSize;
  const { data, error } = await queryProfiles(supabase, (query) => {
    let request = query.neq('id', userId).not('username', 'is', null).eq('is_private', false);
    if (interest) request = request.contains('travel_interests', [arrayTerm(interest)]);
    return request.order('created_at', { ascending: false }).range(from, from + pageSize - 1);
  });
  if (error) throw error;
  const rows = data || [];
  return {
    travelers: rows.filter((profile) => isDiscoverable(profile, userId, ctx))
      .map((profile) => toTraveler(profile, ctx, activity))
      .sort(byActivityThenNewest),
    hasMore: rows.length === pageSize
  };
}

/**
 * Typed search: name and @username (public and private accounts, as before), plus public
 * members whose bio, travel interests or visited places match.
 */
export async function searchTravelers(supabase, { userId, ctx, activity, term }) {
  const clean = String(term || '').trim().replace(/^[@#]/, '');
  if (!clean) return [];
  const pattern = likePattern(clean);
  const requests = [
    queryProfiles(supabase, (query) => query.ilike('username', pattern).limit(40)),
    queryProfiles(supabase, (query) => query.ilike('full_name', pattern).limit(40))
  ];
  if (clean.length >= 3) {
    requests.push(queryProfiles(supabase, (query) => query.ilike('bio', pattern).eq('is_private', false).limit(20)));
  }
  if (hasTravelColumns()) {
    const interests = matchingInterests(clean);
    const places = placeVariants(clean);
    if (interests.length) {
      requests.push(queryProfiles(supabase, (query) => query.overlaps('travel_interests', interests).eq('is_private', false)
        .order('created_at', { ascending: false }).limit(40)));
    }
    if (places.length) {
      requests.push(queryProfiles(supabase, (query) => query.overlaps('visited_places', places).eq('is_private', false)
        .order('created_at', { ascending: false }).limit(40)));
    }
  }
  const results = await Promise.all(requests);
  // Name searches must work; the bio/interest/place matches are extras.
  const failed = results.slice(0, 2).find((result) => result.error);
  if (failed) throw failed.error;
  const byId = new Map();
  results.forEach((result) => {
    (result.error ? [] : result.data || []).forEach((profile) => {
      if (isDiscoverable(profile, userId, ctx)) byId.set(profile.id, profile);
    });
  });
  return [...byId.values()].map((profile) => toTraveler(profile, ctx, activity));
}

/** True when a loaded traveller's interests, places or bio contain the typed text. */
export const travelerMatches = (traveler, term) => {
  const lower = String(term || '').trim().replace(/^[@#]/, '').toLowerCase();
  if (!lower) return true;
  return [traveler.username, traveler.full_name, traveler.bio, ...traveler.interests, ...traveler.places]
    .some((value) => String(value || '').toLowerCase().includes(lower));
};

/**
 * Every registered member except you and blocked accounts, newest sign-ups first (id breaks ties so
 * pages never overlap). Private accounts are included; the UI shows them without bio or interests.
 */
export async function fetchMembersPage(supabase, { userId, ctx, activity, page = 0, pageSize = DISCOVER_PAGE_SIZE }) {
  const from = page * pageSize;
  const { data, error } = await queryProfiles(supabase, (query) => query.neq('id', userId).not('username', 'is', null)
    .order('created_at', { ascending: false }).order('id', { ascending: true }).range(from, from + pageSize - 1));
  if (error) throw error;
  const rows = data || [];
  return {
    travelers: rows.filter((profile) => isDiscoverable(profile, userId, ctx)).map((profile) => toTraveler(profile, ctx, activity)),
    hasMore: rows.length === pageSize
  };
}

/** Public travellers you don't follow or haven't requested yet, shared interests and places first. */
export async function suggestTravelers(supabase, { userId, ctx, activity, limit = 12, pageSize = 40 }) {
  const { travelers } = await fetchTravelersPage(supabase, { userId, ctx, activity, page: 0, pageSize });
  return travelers.filter((traveler) => !ctx.followingIds.has(traveler.id)).sort(bySuggestion).slice(0, limit);
}
