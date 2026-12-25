// Which travel topics a post or Reel is about, from its own words: caption, #hashtags,
// location, the Reel's topic and its audio title. Shared by Search's category chips and
// the Home feed's "For You" ranking.

// Keys match the trip types in tripUtils.TRIP_TYPE_CATALOG (plus "Travel"). A trip type of the
// traveller's own (no list here) matches its own words.
export const TOPIC_TERMS = {
  Travel: ['travel', 'travelling', 'traveling', 'traveller', 'traveler', 'trip', 'vacation', 'holiday', 'journey', 'destination', 'wanderlust', 'explore', 'exploring', 'tour'],
  Mountains: ['mountain', 'hill', 'himalaya', 'himalayan', 'manali', 'shimla', 'spiti', 'ladakh', 'leh', 'snow', 'peak', 'valley', 'kasol', 'mussoorie', 'darjeeling', 'sikkim', 'kashmir', 'gulmarg', 'auli'],
  Beach: ['beach', 'goa', 'sea', 'ocean', 'coast', 'island', 'gokarna', 'varkala', 'andaman', 'pondicherry', 'puducherry', 'surf', 'shore'],
  Trekking: ['trek', 'trekking', 'trekker', 'hike', 'hiking', 'hiker', 'trail', 'summit', 'kedarkantha', 'triund', 'hampta', 'basecamp'],
  Solo: ['solo', 'solotravel', 'solotrip', 'alone', 'myself', 'solo trip'],
  Budget: ['budget', 'cheap', 'hostel', 'backpack', 'backpacking', 'zostel', 'under ₹'],
  'Bike Trip': ['bike', 'biking', 'biker', 'ride', 'riding', 'rider', 'motorcycle', 'enfield', 'bike trip'],
  Backpacking: ['backpack', 'backpacking', 'backpacker', 'hostel', 'zostel'],
  'Road Trip': ['road trip', 'roadtrip', 'drive', 'driving', 'highway', 'road'],
  Camping: ['camp', 'camping', 'tent', 'bonfire', 'campfire'],
  Spiritual: ['temple', 'rishikesh', 'varanasi', 'ganga', 'aarti', 'monastery', 'kedarnath', 'pilgrimage'],
  Food: ['food', 'foodie', 'street food', 'cafe', 'maggi', 'thali', 'restaurant'],
  Heritage: ['fort', 'palace', 'heritage', 'jaipur', 'udaipur', 'hampi', 'museum', 'monument'],
  Wildlife: ['wildlife', 'safari', 'tiger', 'corbett', 'birding', 'jungle'],
  Adventure: ['adventure', 'rafting', 'paragliding', 'bungee', 'scuba', 'skydiving', 'zipline'],
  'Darshan & Pilgrimage': ['darshan', 'pilgrimage', 'pilgrim', 'yatra', 'tirth', 'tirtha', 'dham', 'shrine', 'mandir'],
  'Temples & Jyotirlinga': ['temple', 'mandir', 'jyotirlinga', 'somnath', 'mahakal', 'mahakaleshwar', 'omkareshwar', 'kashi vishwanath', 'trimbakeshwar', 'rameshwaram', 'tirupati', 'madurai'],
  'Char Dham & Yatras': ['char dham', 'chardham', 'yatra', 'kedarnath', 'badrinath', 'gangotri', 'yamunotri', 'amarnath', 'vaishno devi'],
  'Snow & Winter': ['snow', 'snowfall', 'winter', 'ski', 'skiing', 'gulmarg', 'auli', 'solang'],
  'Hill Stations': ['hill station', 'hill', 'manali', 'shimla', 'mussoorie', 'ooty', 'munnar', 'kodaikanal', 'darjeeling', 'nainital', 'coorg'],
  Waterfalls: ['waterfall', 'falls', 'dudhsagar', 'athirappilly'],
  'Desert & Dunes': ['desert', 'dune', 'jaisalmer', 'thar', 'kutch', 'rann'],
  Islands: ['island', 'andaman', 'lakshadweep', 'havelock'],
  'Lakes & Rivers': ['lake', 'river', 'pangong', 'backwater', 'houseboat', 'ganga'],
  Photography: ['photography', 'photographer', 'photo', 'sunrise', 'sunset', 'landscape'],
  'Culture & Festivals': ['festival', 'culture', 'mela', 'kumbh', 'holi', 'diwali', 'durga puja', 'hornbill', 'navratri', 'pushkar'],
  'Wellness & Yoga': ['yoga', 'wellness', 'retreat', 'ayurveda', 'meditation', 'spa'],
  'Weekend Getaway': ['weekend', 'getaway', 'staycation', 'short trip'],
  Luxury: ['luxury', 'resort', 'villa', 'five star', 'boutique hotel']
};

// Search chip labels that differ from the topic keys.
const TOPIC_ALIASES = { 'road trips': 'Road Trip' };

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Whole words with common endings ("mountains", "beaches"), so "sea" never matches "season".
const topicPatterns = new Map(Object.entries(TOPIC_TERMS).map(([topic, terms]) => [
  topic,
  new RegExp(`(^|[^\\p{L}\\p{N}])(${terms.map(escapeRegExp).join('|')})(s|es|ing)?(?=$|[^\\p{L}\\p{N}])`, 'iu')
]));

export const canonicalTopic = (topic) => {
  const name = String(topic || '').trim();
  return TOPIC_ALIASES[name.toLowerCase()] || name;
};

const extractHashtags = (caption = '') => [...String(caption).matchAll(/#([\p{L}\p{M}\p{N}_\u200c\u200d]+)/gu)].map((match) => match[1].toLowerCase());

/** The searchable words of a post or Reel, computed once per item. */
export function topicText(item) {
  const caption = String(item?.caption || '');
  return {
    text: [caption, item?.location, item?.topic, item?.audio_track].filter(Boolean).join(' \n '),
    hashtags: extractHashtags(caption),
    topic: String(item?.topic || '').toLowerCase(),
    location: String(item?.location || '').toLowerCase()
  };
}

/** Whether a post or Reel is about `topic` (an interest name or a Search chip label). */
export function matchesTopic(item, topic, words = topicText(item)) {
  const name = canonicalTopic(topic);
  if (!name) return false;
  if (words.topic && words.topic === name.toLowerCase()) return true;
  const pattern = topicPatterns.get(name);
  if (!pattern) {
    // An interest without a keyword list: match its own name.
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(name)}`, 'iu').test(words.text);
  }
  if (pattern.test(words.text)) return true;
  // Hashtags are run together (#mountainlife, #goadiaries), so they match on prefix.
  const terms = TOPIC_TERMS[name].map((term) => term.replace(/\s+/g, ''));
  if (words.hashtags.some((tag) => terms.some((term) => term.length >= 3 && tag.startsWith(term)))) return true;
  // Everything with a place on it counts as travel.
  return name === 'Travel' && Boolean(words.location);
}

/**
 * How well an item fits someone's travel taste: one point per matching interest and two for a
 * place they have been. `places` is a Set of lower-case place names.
 */
export function tasteScore(item, { interests = [], places = new Set() } = {}, words = topicText(item)) {
  let score = 0;
  interests.forEach((interest) => { if (matchesTopic(item, interest, words)) score += 1; });
  if (words.location && places.size) {
    for (const place of places) {
      if (place && words.location.includes(place)) { score += 2; break; }
    }
  }
  return score;
}
