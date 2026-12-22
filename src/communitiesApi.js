// Travel communities (supabase/migrations/20261230000000_travel_communities.sql): the directory,
// joining, and each community's chat. Until that migration runs, every call reports `missing`
// so the Community tab can show the Global Travellers Lounge alone instead of an error.
import { isMissingSchemaError } from './tripUtils';
import { userError } from './userMessages';

const COMMUNITY_COLUMNS = 'id,name,tag,description,verified_only,created_by,member_count,created_at';
const MESSAGE_COLUMNS = 'id,community_id,user_id,sender_name,body,created_at';

export const COMMUNITY_NAME_MIN = 3;
export const COMMUNITY_NAME_MAX = 60;
export const COMMUNITY_TAG_MAX = 40;
export const COMMUNITY_ABOUT_MAX = 280;
export const COMMUNITY_TAGS = ['Himalayas', 'Beaches', 'Solo travel', 'Backpacking', 'Road trips', 'Treks', 'Food trails', 'Spiritual', 'Women travellers', 'Budget'];

export const COMMUNITIES_PENDING = 'Travel communities are almost ready. Until they switch on, the Global Travellers Lounge works as usual.';

export const isMissingCommunities = (error) => isMissingSchemaError(error);

/** Friendly text for a failed community action; `policyReason` explains a permission refusal. */
export function communityError(firstSentence, error, policyReason = '') {
  if (error?.code === '23505') return 'A community with that name already exists. Try another name.';
  if (error?.code === '42501' && policyReason) return `${firstSentence} ${policyReason}`;
  if (error?.code === '23514') return `${firstSentence} Check the name and description lengths.`;
  return userError(firstSentence, error);
}

/** Every community, most members first, with the ones you joined marked. */
export async function listCommunities(supabase, userId) {
  const [list, mine] = await Promise.all([
    supabase.from('travel_communities').select(COMMUNITY_COLUMNS)
      .order('member_count', { ascending: false }).order('created_at', { ascending: false }).limit(200),
    supabase.from('travel_community_members').select('community_id,role').eq('user_id', userId)
  ]);
  const error = list.error || mine.error;
  if (error) return { communities: [], missing: isMissingCommunities(error), error };
  const roles = new Map((mine.data || []).map((row) => [row.community_id, row.role]));
  return {
    communities: (list.data || []).map((community) => ({ ...community, role: roles.get(community.id) || null })),
    missing: false,
    error: null
  };
}

export async function createCommunity(supabase, { name, tag, description, verifiedOnly }) {
  const { data, error } = await supabase.from('travel_communities')
    .insert({
      name: name.trim().replace(/\s+/g, ' '),
      tag: tag.trim().slice(0, COMMUNITY_TAG_MAX),
      description: description.trim().slice(0, COMMUNITY_ABOUT_MAX),
      verified_only: Boolean(verifiedOnly)
    })
    .select(COMMUNITY_COLUMNS).single();
  if (error) return { community: null, missing: isMissingCommunities(error), error };
  // The creator joins as owner in the same insert (a database trigger).
  return { community: { ...data, member_count: Math.max(1, data.member_count || 0), role: 'owner' }, missing: false, error: null };
}

export async function joinCommunity(supabase, communityId) {
  const { error } = await supabase.from('travel_community_members').insert({ community_id: communityId });
  // Joined already (another device): that's the outcome they wanted.
  if (error?.code === '23505') return { error: null };
  return { error };
}

export async function leaveCommunity(supabase, communityId, userId) {
  const { error } = await supabase.from('travel_community_members').delete()
    .eq('community_id', communityId).eq('user_id', userId);
  return { error };
}

/** The latest 150 messages, oldest first. */
export async function loadCommunityMessages(supabase, communityId) {
  const { data, error } = await supabase.from('travel_community_messages').select(MESSAGE_COLUMNS)
    .eq('community_id', communityId).order('created_at', { ascending: false }).limit(150);
  return { messages: (data || []).slice().reverse(), error };
}

export async function sendCommunityMessage(supabase, communityId, body) {
  const { data, error } = await supabase.from('travel_community_messages')
    .insert({ community_id: communityId, body: body.trim() })
    .select(MESSAGE_COLUMNS).single();
  return { message: data || null, error };
}

/** Adds a message once, keeping the list in time order. */
export function mergeCommunityMessage(list, message) {
  if (!message?.id || list.some((item) => item.id === message.id)) return list;
  return [...list, message].sort((first, second) => new Date(first.created_at) - new Date(second.created_at));
}
