// Rich chat messages shared by direct messages, group chats and travel communities: photos and videos,
// voice notes, documents, a current location, live polls and trip cards
// (supabase/migrations/20261231020000_community_info_and_rich_messages.sql).
//
// Every rich message also carries a plain body ("Location: Manali, Himachal Pradesh" and a maps link,
// "Trip: Spiti Valley ...", a document's name), so inbox previews, search and older app versions still
// make sense of it, and a location or trip can still be sent as text while the database update is pending.

import { newMessageId } from './dmApi';
import { formatDateRange } from './tripUtils';

const MEDIA_BUCKET = 'social-media';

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

export const LOCATION_ERRORS = {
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

// ----- Documents -----

// Travel tickets, bookings and notes: what the Document picker offers and storage accepts.
const DOCUMENT_TYPES = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pkpass: 'application/vnd.apple.pkpass',
  ics: 'text/calendar'
};
const DOCUMENT_MIMES = new Set(Object.values(DOCUMENT_TYPES));
export const DOCUMENT_ACCEPT = [...Object.keys(DOCUMENT_TYPES).map((ext) => `.${ext}`), ...DOCUMENT_MIMES].join(',');
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const FILE_NAME_MAX = 120;

/** Photos, videos and voice notes are media; anything else picked to share is a document. */
export const isMediaFile = (file) => /^(image|video|audio)\//.test(file?.type || '');

const extensionOf = (name) => {
  const match = /\.([a-z0-9]{1,8})$/i.exec(String(name || ''));
  return match ? match[1].toLowerCase() : '';
};

/** "240 KB", "1.4 MB". */
export function formatBytes(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** A picked document's name, size and type, or the reason it can't be shared. */
export function documentInfo(file) {
  const name = String(file?.name || 'Document').trim().slice(-FILE_NAME_MAX) || 'Document';
  const ext = extensionOf(name);
  const mime = DOCUMENT_MIMES.has(file?.type) ? file.type : DOCUMENT_TYPES[ext] || '';
  if (!file) return { error: 'Choose a document to share.' };
  if (!mime) return { error: 'Share a PDF, document, spreadsheet, text file, boarding pass or calendar file.' };
  if (file.size > MAX_DOCUMENT_BYTES) return { error: 'Documents must be 20 MB or smaller.' };
  if (!file.size) return { error: 'This file is empty.' };
  return { name, size: file.size, mime, ext, error: '' };
}

const storagePath = (userId, name) => `${userId}/messages/${newMessageId()}-${String(name || 'file').replace(/[^\w.-]/g, '_').slice(-80)}`;

// Storage refuses a type its bucket doesn't list yet (documents, before the database update).
const isTypeRefused = (error) => Boolean(error) && (/mime type|invalid_mime_type/i.test(`${error.message || ''} ${error.error || ''}`)
  || String(error.statusCode || error.status || '') === '415');

/**
 * Uploads a document to your messages folder as it is (no compression). Resolves to
 * { url, path, metadata: { name, size, mime } }; rejects with a sentence people can act on.
 */
export async function uploadChatDocument(supabase, userId, file) {
  const info = documentInfo(file);
  if (info.error) throw new Error(info.error);
  const path = storagePath(userId, info.name);
  const bucket = supabase.storage.from(MEDIA_BUCKET);
  // A file goes up as a form whose type is the file's own, so a file the device left untyped (a boarding
  // pass, a calendar file) gets the type that matches its extension.
  const body = file.type === info.mime ? file : new File([file], info.name, { type: info.mime });
  const { error } = await bucket.upload(path, body, { contentType: info.mime, upsert: false });
  if (isTypeRefused(error)) {
    throw Object.assign(new Error('Sharing documents needs a database update. Photos and videos still work.'), { pendingUpdate: true });
  }
  if (error) throw error;
  return { url: bucket.getPublicUrl(path).data.publicUrl, path, metadata: { name: info.name, size: info.size, mime: info.mime } };
}

/** A shared document ({ url, name, size, mime, ext }), or null when the message isn't one. */
export function fileOf(message) {
  const url = safeWebUrl(message?.media_url);
  if (!url || (message.message_type !== 'file' && message.media_type !== 'file')) return null;
  const metadata = asObject(message.metadata);
  let name = typeof metadata.name === 'string' ? metadata.name.trim() : '';
  if (!name) {
    // Before the database update the name lives in the file's path: <id>-<name>.
    const last = decodeURIComponent(url.split('?')[0].split('/').pop() || '');
    name = last.replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i, '') || 'Document';
  }
  return { url, name: name.slice(0, FILE_NAME_MAX), size: finite(metadata.size), mime: typeof metadata.mime === 'string' ? metadata.mime : '', ext: extensionOf(name) };
}

// ----- Voice notes -----

/** A voice note's waveform (0 to 1 per bar): the waveform column, or metadata in communities. */
export function waveformOf(message) {
  const raw = Array.isArray(message?.waveform) ? message.waveform : asObject(message?.metadata).waveform;
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 64).map((value) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0));
}

// ----- Any message -----

/** What a message is, for picking how to draw it. */
export function richKind(message) {
  const type = message?.message_type;
  if (type === 'poll') return 'poll';
  if (type === 'location' && locationOf(message)) return 'location';
  if (type === 'trip' && tripOf(message)) return 'trip';
  if (fileOf(message)) return 'file';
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
  if (kind === 'file') return `File: ${fileOf(message).name}`;
  if (kind === 'audio') return 'Voice note';
  if (kind === 'video') return message.body && message.body !== 'Shared media' ? message.body : 'Video';
  if (kind === 'image') return message.body && message.body !== 'Shared media' ? message.body : 'Photo';
  return firstLine(message?.body || '');
}

/** The first line of a body (a location's maps link sits on the second). */
export const firstLine = (text) => String(text || '').split('\n')[0];
