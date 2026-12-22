// Rich chat messages shared by group chats and travel communities: photos and videos, a current
// location, live polls and trip cards (supabase/migrations/20261231020000_community_info_and_rich_messages.sql).
//
// Every rich message also carries a plain body ("Location: Manali, Himachal Pradesh" and a maps link,
// "Trip: Spiti Valley ..."), so inbox previews, search and older app versions still make sense of it,
// and a location or trip can still be sent as text while the database update is pending.

import { newMessageId } from './dmApi';
import { formatDateRange } from './tripUtils';

export const RICH_MIGRATION = 'supabase/migrations/20261231020000_community_info_and_rich_messages.sql';
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 4;
export const POLL_QUESTION_MAX = 200;
export const POLL_OPTION_MAX = 80;
export const LOCATION_LABEL_MAX = 120;

const GEOCODE_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
const GEOCODE_TIMEOUT_MS = 6000;
const MISSING_COLUMN_CODES = ['42703', 'PGRST204'];
const MISSING_FUNCTION_CODES = ['PGRST202', '42883'];

export const isMissingColumnError = (error) => Boolean(error) && MISSING_COLUMN_CODES.includes(error.code);
export const isMissingFunctionError = (error) => Boolean(error) && MISSING_FUNCTION_CODES.includes(error.code);

/** Only web links are shown or opened from a message (never javascript: or data: links). */
export const safeWebUrl = (value) => (typeof value === 'string' && /^https?:\/\//i.test(value) && value.length <= 2000 ? value : '');

const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

// ----- Locations -----

export const mapsUrl = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;

/** "32.2432° N, 77.1892° E" */
export function formatCoordinates(lat, lng) {
  return `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(4)}° ${lng >= 0 ? 'E' : 'W'}`;
}

/** A message's location ({ lat, lng, label, accuracy }), or null when it has none. */
export function locationOf(message) {
  const metadata = asObject(message?.metadata);
  const lat = finite(metadata.lat);
  const lng = finite(metadata.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const label = typeof metadata.label === 'string' ? metadata.label.trim().slice(0, LOCATION_LABEL_MAX) : '';
  return { lat, lng, label, accuracy: finite(metadata.accuracy) };
}

export const locationBody = ({ lat, lng, label }) => `Location: ${label || formatCoordinates(lat, lng)}\n${mapsUrl(lat, lng)}`;

const LOCATION_ERRORS = {
  1: 'Location access is off for Caspian Pal. Allow it in your phone settings to share where you are.',
  2: 'Your location is not available right now. Check that location is on and try again.',
  3: 'Finding your location took too long. Try again in the open or near a window.'
};

/** The device's current position: { lat, lng, accuracy }. Rejects with a sentence people can act on. */
export function getCurrentLocation({ timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('This device cannot share its location.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: Number.isFinite(position.coords.accuracy) ? Math.round(position.coords.accuracy) : null
      }),
      (error) => reject(new Error(LOCATION_ERRORS[error?.code] || LOCATION_ERRORS[2])),
      { enableHighAccuracy: true, timeout, maximumAge: 30000 }
    );
  });
}

/** A place name for coordinates ("Manali, Himachal Pradesh"), or '' if it can't be found quickly. */
export async function reverseGeocode(lat, lng) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), GEOCODE_TIMEOUT_MS) : 0;
  try {
    const url = `${GEOCODE_URL}?latitude=${lat.toFixed(5)}&longitude=${lng.toFixed(5)}&localityLanguage=en`;
    const response = await fetch(url, controller ? { signal: controller.signal } : undefined);
    if (!response.ok) return '';
    const place = await response.json();
    const parts = [place?.locality || place?.city, place?.principalSubdivision || place?.countryName]
      .map((part) => (typeof part === 'string' ? part.trim() : ''))
      .filter(Boolean);
    return [...new Set(parts)].join(', ').slice(0, LOCATION_LABEL_MAX);
  } catch {
    return '';
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

// ----- Polls -----

/** A poll's question, options ({ id, label }), votes ({ optionId: [voter ids] }) and whether it is multiple choice. */
export function pollOf(message) {
  const options = (Array.isArray(message?.poll_options) ? message.poll_options : [])
    .filter((option) => option && typeof option.id === 'string' && typeof option.label === 'string');
  const votes = asObject(message?.poll_votes);
  return {
    question: message?.body || '',
    options,
    votes,
    multiple: asObject(message?.metadata).multiple === true
  };
}

export function newPollOptions(labels) {
  return labels.map((label) => ({ id: newMessageId(), label: label.trim().slice(0, POLL_OPTION_MAX) }));
}

/** Vote counts per option, everyone who voted, and which options you chose. */
export function pollTally(poll, userId) {
  const counts = {};
  const voters = new Set();
  const mine = new Set();
  poll.options.forEach((option) => {
    const ids = Array.isArray(poll.votes[option.id]) ? poll.votes[option.id].filter((id) => typeof id === 'string') : [];
    counts[option.id] = ids.length;
    ids.forEach((id) => voters.add(id));
    if (userId && ids.includes(userId)) mine.add(option.id);
  });
  return { counts, voters: voters.size, mine };
}

/** Your choice after tapping an option: one at a time (tap again to take it back), or several. */
export function nextPollChoice(poll, userId, optionId) {
  const { mine } = pollTally(poll, userId);
  if (poll.multiple) {
    const next = new Set(mine);
    if (next.has(optionId)) next.delete(optionId); else next.add(optionId);
    return [...next];
  }
  return mine.has(optionId) && mine.size === 1 ? [] : [optionId];
}

/** The votes with your choice in place of your old one (what the database will store). */
export function votesWithChoice(poll, userId, chosen) {
  const next = {};
  poll.options.forEach((option) => {
    const others = (Array.isArray(poll.votes[option.id]) ? poll.votes[option.id] : []).filter((id) => id !== userId);
    const ids = chosen.includes(option.id) ? [...others, userId] : others;
    if (ids.length) next[option.id] = ids;
  });
  return next;
}

// ----- Trips -----

const TRIP_CARD_COLUMNS = 'id,trip_code,creator_id,title,destination,start_date,end_date,status,companions_count,max_companions';

/** A message's trip card, or null. */
export function tripOf(message) {
  const metadata = asObject(message?.metadata);
  if (typeof metadata.trip_id !== 'string' || !metadata.trip_id) return null;
  const text = (value) => (typeof value === 'string' ? value : '');
  return {
    id: metadata.trip_id,
    title: text(metadata.title) || 'Trip',
    destination: text(metadata.destination),
    start_date: text(metadata.start_date),
    end_date: text(metadata.end_date),
    status: text(metadata.status),
    trip_code: text(metadata.trip_code)
  };
}

export const tripDates = (trip) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trip?.start_date || '') || !/^\d{4}-\d{2}-\d{2}$/.test(trip?.end_date || '')) return '';
  try {
    return formatDateRange(trip);
  } catch {
    return '';
  }
};

export const tripBody = (trip) => [`Trip: ${trip.title}`, [trip.destination, tripDates(trip)].filter(Boolean).join(' · ')].filter(Boolean).join('\n');

export const tripMetadata = (trip) => ({
  trip_id: trip.id,
  title: trip.title,
  destination: trip.destination,
  start_date: trip.start_date,
  end_date: trip.end_date,
  status: trip.status,
  trip_code: trip.trip_code
});

/** Trips you host or joined, soonest first; resolves to { trips, error }. */
export async function loadMyTrips(supabase, userId) {
  const memberships = await supabase.from('trip_members').select('trip_id').eq('user_id', userId).limit(100);
  const hosted = await supabase.from('trips').select(TRIP_CARD_COLUMNS).eq('creator_id', userId).limit(100);
  const ids = [...new Set((memberships.data || []).map((row) => row.trip_id))];
  const joined = ids.length ? await supabase.from('trips').select(TRIP_CARD_COLUMNS).in('id', ids) : { data: [], error: null };
  const byId = new Map();
  [...(hosted.data || []), ...(joined.data || [])].forEach((trip) => { if (trip?.id) byId.set(trip.id, trip); });
  const trips = [...byId.values()].sort((first, second) => String(first.start_date).localeCompare(String(second.start_date)));
  return { trips, error: trips.length ? null : hosted.error || memberships.error || joined.error || null };
}

// ----- Any message -----

/** What a message is, for picking how to draw it. */
export function richKind(message) {
  const type = message?.message_type;
  if (type === 'poll') return 'poll';
  if (type === 'location' && locationOf(message)) return 'location';
  if (type === 'trip' && tripOf(message)) return 'trip';
  if (message?.media_url && message.media_type === 'audio') return 'audio';
  if (message?.media_url && message.media_type === 'video') return 'video';
  if (message?.media_url && message.media_type === 'image') return 'image';
  return 'text';
}

/** One line about a message for previews, reply bars and pins. */
export function richSnippet(message) {
  const kind = richKind(message);
  if (kind === 'poll') return `Poll: ${message.body || ''}`.trim();
  if (kind === 'location') {
    const place = locationOf(message);
    return `Location: ${place.label || formatCoordinates(place.lat, place.lng)}`;
  }
  if (kind === 'trip') return `Trip: ${tripOf(message).title}`;
  if (kind === 'audio') return 'Voice note';
  if (kind === 'video') return message.body && message.body !== 'Shared media' ? message.body : 'Video';
  if (kind === 'image') return message.body && message.body !== 'Shared media' ? message.body : 'Photo';
  return firstLine(message?.body || '');
}

/** The first line of a body (a location's maps link sits on the second). */
export const firstLine = (text) => String(text || '').split('\n')[0];
