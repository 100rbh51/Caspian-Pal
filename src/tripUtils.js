// Shared constants and helpers for trips, the journey tracker and travel profiles.
// Dates are plain 'YYYY-MM-DD' strings (Postgres `date`) and are compared in IST,
// matching public.caspian_today() in the database.

import { OFFLINE_MESSAGE, errorReason, isNetworkError } from './userMessages';

export const TRIP_STAGES = ['Planning', 'Companions Locked', 'Trip Started', 'Reached Destination', 'Trip Completed'];

export const STAGE_HINTS = {
  Planning: 'Finding companions',
  'Companions Locked': 'Group is final',
  'Trip Started': 'On the way',
  'Reached Destination': 'Exploring together',
  'Trip Completed': 'Back home safe'
};

export const GENDER_OPTIONS = ['Male', 'Female', 'Other', 'Prefer not to say'];
export const GENDER_PREFERENCES = ['Anyone', 'Boys Only', 'Girls Only'];

export const TRAVEL_INTERESTS = [
  'Mountains', 'Beach', 'Trekking', 'Solo', 'Budget', 'Bike Trip',
  'Backpacking', 'Road Trip', 'Camping', 'Spiritual', 'Food', 'Heritage', 'Wildlife', 'Adventure'
];

// Trip types to search in Travel preferences and Edit profile (TripTypePicker): the interests
// above and more travel styles. Travellers can add their own too, up to TRIP_TYPE_MAX in all
// (profiles.travel_interests allows 20). Each has keywords in travelTopics.js for Home and Search.
export const TRIP_TYPE_CATALOG = [
  ...TRAVEL_INTERESTS,
  'Darshan & Pilgrimage', 'Temples & Jyotirlinga', 'Char Dham & Yatras', 'Snow & Winter', 'Hill Stations',
  'Waterfalls', 'Desert & Dunes', 'Islands', 'Lakes & Rivers', 'Photography', 'Culture & Festivals',
  'Wellness & Yoga', 'Weekend Getaway', 'Luxury'
];
export const TRIP_TYPE_MAX = 10;
export const TRIP_TYPE_LENGTH = 30;

/** A traveller's own trip style, tidied: letters, numbers, spaces, & ' and - only, 30 characters at most. */
export const cleanTripType = (value) => String(value || '')
  .replace(/[^\p{L}\p{M}\p{N}&'’ -]/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, TRIP_TYPE_LENGTH)
  .trim();

// Quick region filters. A trip matches when its destination contains one of the places.
export const DESTINATION_REGIONS = {
  Himachal: ['Himachal', 'Manali', 'Kasol', 'Shimla', 'Spiti', 'Dharamshala', 'McLeod', 'Kasauli', 'Bir', 'Tosh', 'Kullu', 'Dalhousie', 'Jibhi', 'Chitkul', 'Kinnaur'],
  Uttarakhand: ['Uttarakhand', 'Rishikesh', 'Mussoorie', 'Nainital', 'Auli', 'Kedarnath', 'Badrinath', 'Chopta', 'Haridwar', 'Dehradun', 'Corbett', 'Valley of Flowers', 'Lansdowne', 'Kedarkantha'],
  'Ladakh & Kashmir': ['Ladakh', 'Leh', 'Kashmir', 'Srinagar', 'Gulmarg', 'Pahalgam', 'Sonmarg'],
  Goa: ['Goa'],
  Rajasthan: ['Rajasthan', 'Jaipur', 'Udaipur', 'Jaisalmer', 'Jodhpur', 'Pushkar']
};

export const POPULAR_DESTINATIONS = [
  'Manali', 'Kasol', 'Spiti Valley', 'Shimla', 'Rishikesh', 'Mussoorie', 'Nainital', 'Auli',
  'Kedarkantha', 'Ladakh', 'Goa', 'Jaipur', 'Udaipur', 'Varanasi'
];

export const TRIP_COLUMNS = 'id,trip_code,creator_id,title,destination,origin_city,start_date,end_date,budget_per_person,max_companions,gender_preference,verified_only,trusted_only,est_cab,est_stay,est_trek,est_food,description,status,budget_spent,companions_count,group_chat_id,created_at,updated_at';
export const TRAVELLER_COLUMNS = 'id,username,full_name,avatar_url,is_verified,gender';

// What companions share on a trip (trips.cost_split), shown as "Cab split", "Stay split", …
export const COST_SPLIT_OPTIONS = [
  { key: 'cab', label: 'Cab' },
  { key: 'stay', label: 'Stay' },
  { key: 'trek', label: 'Trek' },
  { key: 'food', label: 'Food' }
];
export const costSplitOf = (trip) => COST_SPLIT_OPTIONS.filter((option) => (trip?.cost_split || []).includes(option.key));
/** "cab", "cab & stay", "cab, stay & food" */
export const costSplitPhrase = (trip) => {
  const words = costSplitOf(trip).map((option) => option.label.toLowerCase());
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} & ${words.at(-1)}` : words[0] || '';
};

// trips.cost_split comes with the 20261225 migration. Until it is applied, a query asking for it
// is retried once without it, and the tags stay hidden for the rest of the session.
let costSplitColumn = true;
export const costSplitSupported = () => costSplitColumn;
export const isMissingCostSplit = (error) => isMissingSchemaError(error)
  && /cost_split/i.test(`${error.message || ''} ${error.details || ''} ${error.hint || ''}`);
export const markCostSplitMissing = () => { costSplitColumn = false; };
// trips.cover_url (the host's own cover photo) comes with 20261231245000, the same way: until it is
// applied, reads leave it out and Post a trip offers the place photo only.
let coverColumn = true;
export const coverSupported = () => coverColumn;
export const isMissingCover = (error) => isMissingSchemaError(error)
  && /cover_url/i.test(`${error.message || ''} ${error.details || ''} ${error.hint || ''}`);
export const markCoverMissing = () => { coverColumn = false; };
// trips.party_size (the host plus co-travellers) comes with 20261231260000.
let partyColumn = true;
export const partySupported = () => partyColumn;
export const isMissingParty = (error) => isMissingSchemaError(error)
  && /party_size/i.test(`${error.message || ''} ${error.details || ''} ${error.hint || ''}`);
export const markPartyMissing = () => { partyColumn = false; };
/** The trip columns plus the newer ones the database has: cost_split, cover_url and party_size. */
export const tripColumnsWithExtras = () => [TRIP_COLUMNS, costSplitColumn && 'cost_split', coverColumn && 'cover_url', partyColumn && 'party_size'].filter(Boolean).join(',');
/** Runs `build(columns)`, a trips query, with the cost-split and cover columns when the database has them. */
export const selectTripsWithCostSplit = async (build) => {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const result = await build(tripColumnsWithExtras());
    if (isMissingParty(result.error) && partyColumn) { partyColumn = false; continue; }
    if (isMissingCover(result.error) && coverColumn) { coverColumn = false; continue; }
    if (isMissingCostSplit(result.error) && costSplitColumn) { costSplitColumn = false; continue; }
    return result;
  }
  return build(TRIP_COLUMNS);
};
export const TRAVEL_PROFILE_COLUMNS = 'id,username,full_name,avatar_url,bio,gender,is_verified,travel_interests,visited_places,blocked_users';

const DAY_MS = 86_400_000;
const istFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });

export const todayIST = () => istFormatter.format(new Date());

export const addDays = (isoDate, days) => {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const daysBetween = (fromIso, toIso) => Math.round(
  (new Date(`${toIso}T00:00:00Z`).getTime() - new Date(`${fromIso}T00:00:00Z`).getTime()) / DAY_MS
);

export const tripLengthDays = (trip) => daysBetween(trip.start_date, trip.end_date) + 1;

export const formatTripDate = (isoDate, withYear = false) => new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-IN', {
  day: 'numeric', month: 'short', year: withYear ? 'numeric' : undefined, timeZone: 'UTC'
});

export const formatDateRange = (trip) => {
  const sameYear = trip.start_date.slice(0, 4) === trip.end_date.slice(0, 4);
  const showYear = !sameYear || trip.start_date.slice(0, 4) !== todayIST().slice(0, 4);
  if (trip.start_date === trip.end_date) return formatTripDate(trip.start_date, showYear);
  return `${formatTripDate(trip.start_date, !sameYear && showYear)} – ${formatTripDate(trip.end_date, showYear)}`;
};

export const formatINR = (amount) => `₹${Math.max(0, Math.round(Number(amount) || 0)).toLocaleString('en-IN')}`;

export const formatTimestamp = (value) => new Date(value).toLocaleString('en-IN', {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'
});

export const spotsLeft = (trip) => Math.max(0, (trip.max_companions || 0) - (trip.companions_count || 0));

// Open seats on a trip that is still taking companions, e.g. "3 seats left", "1 seat left" or "Full".
export const seatsLabel = (trip) => {
  const left = spotsLeft(trip);
  if (left === 0) return 'Full';
  return `${left} ${left === 1 ? 'seat' : 'seats'} left`;
};

// The place part of a destination, capitalised: "manali, Himachal Pradesh" reads "Manali".
export const placeNameOf = (destination) => {
  const place = String(destination || '').split(',')[0].trim();
  return place ? place[0].toUpperCase() + place.slice(1) : '';
};

// Whether a title reads as a name: it has letters, and it isn't a trip ID. "10000", "₹50,000" and
// "CP-TRIP-001" are not names.
export const isNamedTitle = (title, tripCode = '') => {
  const value = String(title || '').trim();
  return Boolean(value) && /\p{L}/u.test(value) && !/^cp-trip-\d+$/i.test(value)
    && value.toUpperCase() !== String(tripCode || '').trim().toUpperCase();
};

// A trip's name as people read it. The trip ID (CP-TRIP-001) is for search and sharing, never a
// title, and neither is a number: a missing, numeric or code-like title reads "<Place> getaway",
// the same rule as caspian_trip_name on the server.
export const tripTitleOf = (trip) => {
  const title = String(trip?.title || trip?.trip_title || '').trim();
  if (isNamedTitle(title, trip?.trip_code)) return title;
  const place = placeNameOf(trip?.destination || trip?.trip_destination);
  return place ? `${place} getaway` : 'Untitled trip';
};

// A price per person as cards show it: "₹10,000 / person".
export const perPersonLabel = (amount) => `${formatINR(amount)} / person`;

export const stageIndex = (stage) => TRIP_STAGES.indexOf(stage);

// Human-readable timing, e.g. "Starts in 6 days", "Day 2 of 5 · 3 days left", "Ended 4 days ago".
export const tripTiming = (trip, today = todayIST()) => {
  const untilStart = daysBetween(today, trip.start_date);
  const total = tripLengthDays(trip);
  if (trip.status === 'Trip Completed') return { phase: 'done', label: 'Trip completed', daysLeft: 0 };
  if (untilStart > 1) return { phase: 'upcoming', label: `Starts in ${untilStart} days`, daysLeft: untilStart };
  if (untilStart === 1) return { phase: 'upcoming', label: 'Starts tomorrow', daysLeft: 1 };
  const dayNumber = daysBetween(trip.start_date, today) + 1;
  if (dayNumber <= total) {
    const left = total - dayNumber;
    return {
      phase: 'live',
      label: untilStart === 0 ? `Starts today · ${total} day${total === 1 ? '' : 's'}` : `Day ${dayNumber} of ${total}${left ? ` · ${left} day${left === 1 ? '' : 's'} left` : ' · last day'}`,
      daysLeft: left
    };
  }
  const ago = daysBetween(trip.end_date, today);
  return { phase: 'ended', label: `Ended ${ago} day${ago === 1 ? '' : 's'} ago`, daysLeft: 0 };
};

// Date-based nudge for the trip creator. Never moves a stage by itself.
export const suggestNextStage = (trip, today = todayIST()) => {
  const current = stageIndex(trip.status);
  const untilStart = daysBetween(today, trip.start_date);
  const afterEnd = daysBetween(trip.end_date, today);
  if (trip.status === 'Trip Completed') return null;
  if (afterEnd > 0) {
    return { stage: 'Trip Completed', reason: `Your trip ended on ${formatTripDate(trip.end_date)}. Back home safe?` };
  }
  if (untilStart <= 0 && current < stageIndex('Trip Started')) {
    return { stage: 'Trip Started', reason: untilStart === 0 ? 'Today is the start date. Have you set off?' : 'Your start date has passed. Have you set off?' };
  }
  if (trip.status === 'Trip Started' && daysBetween(trip.start_date, today) >= 1) {
    return { stage: 'Reached Destination', reason: `Reached ${trip.destination}? Let your companions know.` };
  }
  if (trip.status === 'Planning' && (spotsLeft(trip) === 0 || untilStart <= 2)) {
    return {
      stage: 'Companions Locked',
      reason: spotsLeft(trip) === 0 ? 'All seats are filled. Lock the group?' : 'Your trip starts soon. Lock the group?'
    };
  }
  return null;
};

// Client-side mirror of public.caspian_trip_join_block_code(), used only to explain
// why the Request button is disabled. The database is the real gatekeeper.
const JOIN_BLOCK_MESSAGES = {
  signed_out: 'Sign in to request to join this trip.',
  own_trip: 'You are hosting this trip.',
  member: 'You are already on this trip.',
  closed: 'This trip is no longer accepting companions.',
  started: 'This trip has already started.',
  full: 'This trip is full.',
  girls_only: 'This trip is for girls only.',
  boys_only: 'This trip is for boys only.',
  not_verified: 'Verify your government ID to join trips.',
  verified_only: 'Verify your government ID to join trips.'
};

/** Why the viewer can't request to join (a key of JOIN_BLOCK_MESSAGES), or '' when they can. */
export const joinBlockCode = (trip, viewer, { isMember = false, today = todayIST() } = {}) => {
  if (!viewer?.id) return 'signed_out';
  if (trip.creator_id === viewer.id) return 'own_trip';
  if (isMember) return 'member';
  if (trip.status !== 'Planning') return 'closed';
  if (trip.start_date < today) return 'started';
  if (spotsLeft(trip) === 0) return 'full';
  // Everyone needs a verified government ID to join a trip (20261231160000).
  if (!viewer.is_verified) return 'not_verified';
  if (trip.gender_preference === 'Girls Only' && viewer.gender !== 'Female') return 'girls_only';
  if (trip.gender_preference === 'Boys Only' && viewer.gender !== 'Male') return 'boys_only';
  return '';
};

export const joinBlockReason = (trip, viewer, options) => JOIN_BLOCK_MESSAGES[joinBlockCode(trip, viewer, options)] || '';

export const hostGenderAllows = (hostGender, preference) => (
  preference === 'Girls Only' ? hostGender === 'Female'
    : preference === 'Boys Only' ? hostGender === 'Male'
      : true
);

export const matchesRegion = (destination, region) => {
  const places = DESTINATION_REGIONS[region];
  if (!places) return true;
  const value = String(destination || '').toLowerCase();
  return places.some((place) => value.includes(place.toLowerCase()));
};

export const isTripCode = (value) => /^cp-trip-\d{1,6}$/i.test(String(value || '').trim());
export const normalizeTripCode = (value) => String(value || '').trim().toUpperCase();

// Strips characters that PostgREST treats specially inside filter values.
export const cleanSearchTerm = (value) => String(value || '').replace(/[%*,()\\]/g, ' ').trim().slice(0, 60);

export const isMissingSchemaError = (error) => Boolean(error) && (
  ['42P01', '42703', 'PGRST202', 'PGRST204', 'PGRST205'].includes(error.code)
  || /does not exist|schema cache/i.test(error.message || '')
);

export const isPolicyError = (error) => Boolean(error) && (
  error.code === '42501' && /row-level security/i.test(error.message || '')
);

export const friendlyTripError = (error, fallback = 'That didn’t go through. Try again.') => {
  if (!error) return fallback;
  if (isNetworkError(error)) return OFFLINE_MESSAGE;
  if (isMissingSchemaError(error)) return 'Trips are not available right now. Try again in a little while.';
  if (error.code === '23505') return 'You have already sent a request for this trip.';
  if (isPolicyError(error)) return fallback;
  // Keeps messages written for people (the database's own trip rules, app checks); hides technical ones.
  const reason = errorReason(error);
  return reason === 'Try again.' ? fallback : reason;
};

export const statsById = (rows) => new Map((rows || []).map((row) => [row.user_id, row]));
