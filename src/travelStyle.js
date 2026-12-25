// A traveller's style: pace, budget tier and how they like to get around. Saved on the profile in
// privacy_settings.travel_style (next to feed_topics); trip types are the profile's travel_interests.
// Explore uses it to put matching trips first and Connect to explain a suggestion, unless the
// traveller turned `personalise` off.

export const PACES = [
  { id: 'relaxed', label: 'Relaxed', note: 'Fewer places, more time in each' },
  { id: 'balanced', label: 'Balanced', note: 'A mix of sights and slow days' },
  { id: 'packed', label: 'Packed', note: 'See as much as the days allow' }
];

// Per person, in rupees. `max` is inclusive; the last tier has no ceiling.
export const BUDGET_TIERS = [
  { id: 'backpacker', label: 'Backpacker', note: 'Up to ₹5,000', min: 0, max: 5000 },
  { id: 'midrange', label: 'Mid-range', note: '₹5,000 to ₹15,000', min: 5000, max: 15000 },
  { id: 'comfort', label: 'Comfort', note: '₹15,000 to ₹30,000', min: 15000, max: 30000 },
  { id: 'luxury', label: 'Luxury', note: 'Above ₹30,000', min: 30000, max: Infinity }
];

export const TRANSPORTS = [
  { id: 'bus', label: 'Bus' },
  { id: 'train', label: 'Train' },
  { id: 'car', label: 'Car' },
  { id: 'bike', label: 'Bike' },
  { id: 'flight', label: 'Flight' }
];

const PACE_IDS = PACES.map((item) => item.id);
const TIER_IDS = BUDGET_TIERS.map((item) => item.id);
const TRANSPORT_IDS = TRANSPORTS.map((item) => item.id);

export const EMPTY_STYLE = Object.freeze({ pace: '', budget: '', transport: [], personalise: true });

/** The saved style, with anything unknown dropped. */
export function readTravelStyle(privacySettings) {
  const raw = privacySettings && typeof privacySettings === 'object' ? privacySettings.travel_style : null;
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STYLE, transport: [] };
  // Suggestions use the style unless the traveller switched that off.
  return {
    pace: PACE_IDS.includes(raw.pace) ? raw.pace : '',
    budget: TIER_IDS.includes(raw.budget) ? raw.budget : '',
    transport: Array.isArray(raw.transport) ? TRANSPORT_IDS.filter((id) => raw.transport.includes(id)) : [],
    personalise: raw.personalise !== false
  };
}

/** What gets saved: only known values, transport in a fixed order. */
export const cleanTravelStyle = (style = {}) => readTravelStyle({ travel_style: style });

export const hasTravelStyle = (style) => Boolean(style && (style.pace || style.budget || style.transport?.length));

export const paceLabel = (id) => PACES.find((item) => item.id === id)?.label || '';
export const budgetLabel = (id) => BUDGET_TIERS.find((item) => item.id === id)?.label || '';
export const transportLabel = (id) => TRANSPORTS.find((item) => item.id === id)?.label || '';

/** The tier a per-person budget falls in ('' when unknown). */
export function budgetTierFor(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 0) return '';
  return BUDGET_TIERS.find((tier) => value <= tier.max)?.id || '';
}

// Words that show a trip is of a type, for the trip types a traveller picked.
const TYPE_WORDS = {
  mountains: ['mountain', 'himalaya', 'manali', 'spiti', 'ladakh', 'leh', 'kasol', 'shimla', 'kashmir', 'sikkim', 'darjeeling', 'auli', 'kedarnath', 'valley', 'hill'],
  beach: ['beach', 'goa', 'gokarna', 'varkala', 'andaman', 'pondicherry', 'puducherry', 'coast', 'island'],
  trekking: ['trek', 'hike', 'trail', 'summit', 'triund', 'kedarkantha', 'hampta'],
  solo: ['solo'],
  budget: ['budget', 'backpack', 'hostel'],
  'bike trip': ['bike', 'ride', 'motorcycle'],
  backpacking: ['backpack', 'hostel'],
  'road trip': ['road trip', 'roadtrip', 'drive', 'highway'],
  camping: ['camp', 'tent'],
  spiritual: ['temple', 'rishikesh', 'varanasi', 'haridwar', 'amritsar', 'spiritual', 'kedarnath', 'badrinath'],
  food: ['food', 'cafe', 'street food'],
  heritage: ['fort', 'palace', 'heritage', 'jaipur', 'udaipur', 'hampi', 'jodhpur'],
  wildlife: ['wildlife', 'safari', 'jim corbett', 'ranthambore', 'kaziranga', 'national park'],
  adventure: ['adventure', 'rafting', 'paragliding', 'bungee', 'scuba']
};

/** The trip types (from `interests`) a trip looks like, by its title and destination. */
export function matchingTripTypes(trip, interests = []) {
  const text = `${trip?.title || ''} ${trip?.destination || ''}`.toLowerCase();
  if (!text.trim()) return [];
  return interests.filter((interest) => (TYPE_WORDS[String(interest).toLowerCase()] || [String(interest).toLowerCase()])
    .some((word) => text.includes(word)));
}

/**
 * How well a trip fits a traveller: a budget in their tier counts 2, each matching trip type 1
 * (at most 2). Zero means no match.
 */
export function tripStyleScore(trip, style, interests = []) {
  let score = 0;
  if (style?.budget && budgetTierFor(trip?.budget_per_person) === style.budget) score += 2;
  score += Math.min(2, matchingTripTypes(trip, interests).length);
  return score;
}

/**
 * Trips that fit the traveller first; equal fits keep their order (soonest first from the
 * server). Without a style or interests the list comes back as it was.
 */
export function rankTripsForStyle(trips, style, interests = []) {
  if (style?.personalise === false || (!hasTravelStyle(style) && !interests.length)) return trips;
  return trips
    .map((trip, index) => ({ trip, index, score: tripStyleScore(trip, style, interests) }))
    .sort((first, second) => second.score - first.score || first.index - second.index)
    .map((entry) => entry.trip);
}

/** Why two travellers suit each other by style, in a few words, or ''. */
export function styleMatchLabel(mine, theirs) {
  if (mine?.personalise === false || !hasTravelStyle(mine) || !hasTravelStyle(theirs)) return '';
  if (mine.pace && mine.pace === theirs.pace) return `${paceLabel(mine.pace)} pace`;
  if (mine.budget && mine.budget === theirs.budget) return `${budgetLabel(mine.budget)} budget`;
  const transport = mine.transport.find((id) => theirs.transport.includes(id));
  return transport ? `Travels by ${transportLabel(transport).toLowerCase()}` : '';
}
