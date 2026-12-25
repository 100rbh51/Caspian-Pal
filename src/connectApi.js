// People recommendations and search for the Connect screen (20261231140000). Both run on the
// server under the viewer's own rules: never yourself, never anyone you are blocked with either
// way, people who turned account suggestions off only if you already follow them, and private
// accounts without their city or interests.

import { readTravelStyle, styleMatchLabel } from './travelStyle';

export const SUGGESTION_COUNT = 18;
export const SEARCH_LIMIT = 25;
export const QUERY_MAX = 60;

const titleCase = (value) => String(value || '').trim().toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (match, gap, letter) => `${gap}${letter.toUpperCase()}`);
const list = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item.trim()) : []);

const toPerson = (row) => ({
  ...row,
  full_name: row.full_name || '',
  username: row.username || '',
  is_private: Boolean(row.is_private),
  is_verified: Boolean(row.is_verified),
  city: row.city ? titleCase(row.city) : '',
  mutual_count: Number(row.mutual_count) || 0,
  shared_interests: list(row.shared_interests).map(titleCase),
  interests: list(row.interests),
  follows_you: Boolean(row.follows_you),
  messages_open: row.messages_open !== false
});

/**
 * Up to `limit` people to follow, best first. focus 'interests' keeps people who share an
 * interest with you, 'nearby' people from your home city.
 */
export async function fetchSuggestedTravelers(supabase, { focus = '', limit = SUGGESTION_COUNT } = {}) {
  const { data, error } = await supabase.rpc('get_suggested_travelers', { p_limit: limit, p_focus: focus || null });
  if (error) throw error;
  return (data || []).map(toPerson).filter((person) => person.id && person.username);
}

/**
 * Adds the travel style (pace, budget, transport) of public accounts, read from
 * privacy_settings.travel_style alone. Private accounts keep theirs to themselves, like their city
 * and interests. If it cannot load, the people come back as they were.
 */
export async function withTravelStyles(supabase, people) {
  const ids = people.filter((person) => !person.is_private).map((person) => person.id);
  if (!ids.length) return people;
  const { data, error } = await supabase.from('profiles').select('id,travel_style:privacy_settings->travel_style').in('id', ids);
  if (error) return people;
  const styles = new Map((data || []).map((row) => [row.id, readTravelStyle({ travel_style: row.travel_style })]));
  return people.map((person) => (styles.has(person.id) ? { ...person, travel_style: styles.get(person.id) } : person));
}

/** People whose travel style matches yours first; everyone else keeps their order. */
export function rankByTravelStyle(people, myStyle) {
  const matched = people.filter((person) => styleMatchLabel(myStyle, person.travel_style));
  if (!matched.length || matched.length === people.length) return people;
  return [...matched, ...people.filter((person) => !matched.includes(person))];
}

/** The search text as the server takes it: no leading @ or #, at most 60 characters. */
export const cleanQuery = (term) => String(term || '').trim().replace(/^[@#]+/, '').trim().slice(0, QUERY_MAX);

/** People by @username, name, city or interest (% and _ match only themselves). */
export async function searchPeople(supabase, term, limit = SEARCH_LIMIT) {
  const query = cleanQuery(term);
  if (!query) return [];
  const { data, error } = await supabase.rpc('search_people_connect', { p_query: query, p_limit: limit });
  if (error) throw error;
  return (data || []).map(toPerson).filter((person) => person.id && person.username);
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * Why someone is recommended, in a few words: { kind, label } or null. The filter you picked
 * leads ("Nearby" shows the city first).
 */
export function recommendationReason(person, focus = '', myStyle = null) {
  const interest = person.shared_interests?.[0];
  const style = styleMatchLabel(myStyle, person.travel_style);
  const reasons = [
    person.mutual_count > 0 && { kind: 'mutual', label: plural(person.mutual_count, 'mutual') },
    person.follows_you && { kind: 'follows', label: 'Follows you' },
    style && { kind: 'style', label: style },
    interest && { kind: 'interest', label: `Likes ${interest}` },
    person.same_city && person.city && { kind: 'city', label: `From ${person.city}` },
    person.active_traveler && { kind: 'active', label: 'Active traveller' },
    person.is_new && { kind: 'new', label: 'New on Caspian' }
  ].filter(Boolean);
  const lead = focus === 'nearby' ? 'city' : focus === 'interests' ? (interest ? 'interest' : 'style') : '';
  return reasons.find((reason) => reason.kind === lead) || reasons[0] || null;
}

/** Why a search result matched, when it wasn't the name: a city or an interest. */
export function searchReason(person, term) {
  const lower = cleanQuery(term).toLowerCase();
  if (person.matched === 'city' && person.city) return { kind: 'city', label: `From ${person.city}` };
  if (person.matched === 'interest') {
    const interest = person.interests.find((value) => value.toLowerCase().includes(lower));
    if (interest) return { kind: 'interest', label: `Likes ${titleCase(interest)}` };
  }
  if (person.follows_you) return { kind: 'follows', label: 'Follows you' };
  return null;
}
