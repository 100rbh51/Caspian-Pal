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

export const POPULAR_ORIGINS = ['Delhi/NCR', 'Chandigarh', 'Mumbai', 'Pune', 'Bengaluru', 'Hyderabad', 'Kolkata', 'Jaipur', 'Lucknow'];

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

export const TRIP_COLUMNS = 'id,trip_code,creator_id,title,destination,origin_city,start_date,end_date,budget_per_person,max_companions,gender_preference,verified_only,description,status,budget_spent,companions_count,group_chat_id,created_at,updated_at';
export const TRAVELLER_COLUMNS = 'id,username,full_name,avatar_url,is_verified,gender';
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
      reason: spotsLeft(trip) === 0 ? 'All spots are filled. Lock the group?' : 'Your trip starts soon. Lock the group?'
    };
  }
  return null;
};

// Client-side mirror of public.caspian_trip_join_block_code(), used only to explain
// why the Request button is disabled. The database is the real gatekeeper.
export const joinBlockReason = (trip, viewer, { isMember = false, today = todayIST() } = {}) => {
  if (!viewer?.id) return 'Sign in to request to join this trip.';
  if (trip.creator_id === viewer.id) return 'You are hosting this trip.';
  if (isMember) return 'You are already on this trip.';
  if (trip.status !== 'Planning') return 'This trip is no longer accepting companions.';
  if (trip.start_date < today) return 'This trip has already started.';
  if (spotsLeft(trip) === 0) return 'This trip is full.';
  if (trip.gender_preference === 'Girls Only' && viewer.gender !== 'Female') return 'This trip is for girls only.';
  if (trip.gender_preference === 'Boys Only' && viewer.gender !== 'Male') return 'This trip is for boys only.';
  if (trip.verified_only && !viewer.is_verified) return 'Only verified members can request to join this trip.';
  return '';
};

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

export const friendlyTripError = (error, fallback = 'Something went wrong. Please try again.') => {
  if (!error) return fallback;
  if (isNetworkError(error)) return OFFLINE_MESSAGE;
  if (isMissingSchemaError(error)) return 'Trips are not available right now. Please try again later.';
  if (error.code === '23505') return 'You have already sent a request for this trip.';
  if (isPolicyError(error)) return fallback;
  // Keeps messages written for people (the database's own trip rules, app checks); hides technical ones.
  const reason = errorReason(error);
  return reason === 'Please try again.' ? fallback : reason;
};

export const statsById = (rows) => new Map((rows || []).map((row) => [row.user_id, row]));
