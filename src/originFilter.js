// Explore's "From" filter: the places a trip can start from and how a choice becomes a filter on
// trips.origin_city. The choices are Anywhere, Near me, Delhi NCR, every Indian state and union
// territory, cities and travel hubs, countries abroad, where open trips start from, and places
// found on the map.
//
// Hosts type or pick the starting point, so it is plain text: "Ghaziabad", "ghazibad",
// "Meerut, Uttar Pradesh". A city matches its name and other names ("Gurgaon" for Gurugram),
// alone or followed by more ("Noida Sector 62", "Ghaziabad, UP"), but never inside another word.
// A state matches every listed place in it and any text that names the state. Starting points of
// open trips are matched to known places, small spelling slips included, so choosing a state or
// "Near me" also finds trips whose start was typed a little differently.
import { PLACES } from './placeSearch';

/** "Near me" covers places this close. */
export const NEAR_ME_KM = 150;
const MAX_NAMES = 60;

// [name, kind, other names, places in it]. Every Indian place in placeSearch.js is in exactly one
// state or union territory here (Delhi NCR overlaps on purpose).
const REGION_DATA = [
  ['Delhi NCR', 'region', ['NCR', 'Delhi/NCR', 'Delhi-NCR'], ['Delhi', 'Noida', 'Greater Noida', 'Ghaziabad', 'Gurugram', 'Faridabad']],
  ['Andhra Pradesh', 'state', ['AP'], ['Visakhapatnam', 'Tirupati', 'Araku Valley', 'Vijayawada', 'Guntur', 'Nellore']],
  ['Arunachal Pradesh', 'state', ['Arunachal'], ['Tawang', 'Ziro', 'Itanagar']],
  ['Assam', 'state', [], ['Guwahati', 'Kaziranga', 'Dibrugarh']],
  ['Bihar', 'state', [], ['Patna', 'Gaya', 'Bhagalpur', 'Muzaffarpur']],
  ['Chhattisgarh', 'state', ['Chattisgarh'], ['Raipur', 'Bhilai']],
  ['Goa', 'state', [], ['Goa', 'Panaji']],
  ['Gujarat', 'state', [], ['Ahmedabad', 'Surat', 'Vadodara', 'Rann of Kutch', 'Bhuj', 'Rajkot', 'Gandhinagar']],
  ['Haryana', 'state', [], ['Gurugram', 'Faridabad', 'Sonipat', 'Panipat', 'Karnal', 'Ambala', 'Rohtak', 'Hisar', 'Panchkula']],
  ['Himachal Pradesh', 'state', ['HP', 'Himachal'], ['Manali', 'Kasol', 'Tosh', 'Kullu', 'Shimla', 'Dharamshala', 'McLeod Ganj', 'Bir Billing', 'Spiti Valley', 'Kasauli', 'Dalhousie', 'Jibhi', 'Chitkul', 'Kinnaur', 'Solan', 'Mandi']],
  ['Jharkhand', 'state', [], ['Ranchi', 'Jamshedpur', 'Dhanbad']],
  ['Karnataka', 'state', [], ['Bengaluru', 'Mysuru', 'Gokarna', 'Hampi', 'Coorg', 'Mangaluru', 'Udupi', 'Hubballi', 'Belagavi']],
  ['Kerala', 'state', [], ['Kochi', 'Thiruvananthapuram', 'Munnar', 'Alleppey', 'Varkala', 'Kozhikode', 'Thrissur']],
  ['Madhya Pradesh', 'state', ['MP'], ['Bhopal', 'Indore', 'Khajuraho', 'Gwalior', 'Jabalpur', 'Ujjain']],
  ['Maharashtra', 'state', [], ['Mumbai', 'Pune', 'Nagpur', 'Mahabaleshwar', 'Lonavala', 'Thane', 'Navi Mumbai', 'Nashik', 'Aurangabad', 'Kolhapur']],
  ['Manipur', 'state', [], ['Imphal']],
  ['Meghalaya', 'state', [], ['Shillong', 'Cherrapunji']],
  ['Mizoram', 'state', [], ['Aizawl']],
  ['Nagaland', 'state', [], ['Kohima']],
  ['Odisha', 'state', ['Orissa'], ['Bhubaneswar', 'Puri', 'Cuttack']],
  ['Punjab', 'state', [], ['Amritsar', 'Mohali', 'Ludhiana', 'Jalandhar', 'Patiala']],
  ['Rajasthan', 'state', [], ['Jaipur', 'Udaipur', 'Jodhpur', 'Jaisalmer', 'Pushkar', 'Mount Abu', 'Ranthambore', 'Kota', 'Ajmer', 'Bikaner']],
  ['Sikkim', 'state', [], ['Gangtok']],
  ['Tamil Nadu', 'state', ['TN'], ['Chennai', 'Madurai', 'Ooty', 'Kodaikanal', 'Rameswaram', 'Kanyakumari', 'Coimbatore', 'Tiruchirappalli', 'Salem', 'Vellore']],
  ['Telangana', 'state', [], ['Hyderabad', 'Warangal']],
  ['Tripura', 'state', [], ['Agartala']],
  ['Uttar Pradesh', 'state', ['UP'], ['Lucknow', 'Noida', 'Greater Noida', 'Ghaziabad', 'Varanasi', 'Agra', 'Prayagraj', 'Ayodhya', 'Mathura', 'Vrindavan', 'Kanpur', 'Meerut', 'Bareilly', 'Aligarh', 'Gorakhpur', 'Jhansi', 'Sahson', 'Jhusi', 'Naini', 'Phaphamau', 'Phulpur', 'Handia']],
  ['Uttarakhand', 'state', ['Uttaranchal'], ['Dehradun', 'Rishikesh', 'Haridwar', 'Mussoorie', 'Nainital', 'Auli', 'Kedarnath', 'Badrinath', 'Chopta', 'Valley of Flowers', 'Kedarkantha', 'Jim Corbett', 'Lansdowne', 'Haldwani', 'Roorkee']],
  ['West Bengal', 'state', ['WB', 'Bengal'], ['Kolkata', 'Darjeeling', 'Siliguri']],
  ['Andaman and Nicobar Islands', 'ut', ['Andaman', 'Andamans', 'Andaman and Nicobar'], ['Port Blair', 'Havelock Island']],
  ['Chandigarh', 'ut', [], ['Chandigarh']],
  ['Dadra and Nagar Haveli and Daman and Diu', 'ut', ['Daman and Diu', 'Dadra and Nagar Haveli', 'DNH'], ['Silvassa', 'Daman', 'Diu']],
  ['Delhi', 'ut', ['New Delhi', 'NCT of Delhi'], ['Delhi']],
  ['Jammu and Kashmir', 'ut', ['J&K', 'Kashmir'], ['Srinagar', 'Gulmarg', 'Pahalgam', 'Sonmarg', 'Jammu']],
  ['Ladakh', 'ut', [], ['Leh', 'Nubra Valley', 'Pangong Lake']],
  ['Lakshadweep', 'ut', [], ['Lakshadweep']],
  ['Puducherry', 'ut', ['Pondicherry', 'Pondy'], ['Pondicherry']]
];

const COUNTRY_ALIASES = {
  'United Arab Emirates': ['UAE', 'Emirates'],
  'United Kingdom': ['UK', 'England', 'Britain'],
  'United States': ['USA', 'US', 'America'],
  'South Korea': ['Korea'],
  Turkey: ['Türkiye']
};

export const KIND_LABEL = { region: 'Region', state: 'State', ut: 'Union territory', country: 'Country' };

/** Lower case, no accents, punctuation as spaces: "Delhi/NCR" → "delhi ncr". */
export const fold = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Kept as written ("Delhi/NCR" and "Delhi NCR" both stay), so each can match the text it came from.
const unique = (items) => {
  const seen = new Set();
  return items.filter((item) => {
    const key = String(item || '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
const titleCase = (text) => String(text).trim().replace(/\s+/g, ' ').replace(/(^|[\s-])(\p{L})/gu, (all, gap, letter) => gap + letter.toUpperCase());
/** A place's, state's or country's name and its other names. */
export const namesOf = (item) => [item.name, ...(item.aliases || [])];
/** The key a choice is known by, so a list can mark the one in use. */
export const choiceKey = (kind, label) => `${kind}:${fold(label)}`;

const PLACE_BY_NAME = new Map(PLACES.map((place) => [place.name, place]));
export const REGIONS = REGION_DATA.map(([name, kind, aliases, places]) => ({ name, kind, aliases, places }));
const STATE_OF = new Map();
REGIONS.filter((region) => region.kind !== 'region').forEach((region) => region.places.forEach((name) => STATE_OF.set(name, region)));
export const stateOf = (place) => STATE_OF.get(place?.name) || null;

export const COUNTRIES = [...new Set(PLACES.filter((place) => place.country !== 'India').map((place) => place.country))]
  .sort((first, second) => first.localeCompare(second))
  .map((name) => ({ name, kind: 'country', aliases: COUNTRY_ALIASES[name] || [], places: PLACES.filter((place) => place.country === name).map((place) => place.name) }));

// Places whose name is also a state's or territory's (Delhi, Goa, Chandigarh...) are listed once,
// as the state or territory.
const REGION_KEYS = new Set(REGIONS.flatMap((region) => namesOf(region).map(fold)));
export const INDIA_PLACES = PLACES.filter((place) => place.country === 'India' && !REGION_KEYS.has(fold(place.name)))
  .sort((first, second) => first.name.localeCompare(second.name));
const COUNTRY_KEYS = new Set(COUNTRIES.flatMap((country) => namesOf(country).map(fold)));
export const ABROAD_PLACES = PLACES.filter((place) => place.country !== 'India' && !COUNTRY_KEYS.has(fold(place.name)));

// ---------- Matching what hosts typed to known places ----------

const PLACE_NAMES = PLACES.map((place) => ({ key: fold(place.name), place }));
const PLACE_ALIASES = PLACES.flatMap((place) => (place.aliases || []).map((alias) => ({ key: fold(alias), place })));
const REGION_NAMES = REGIONS.flatMap((region) => namesOf(region).map((name) => ({ key: fold(name), region })));
const COUNTRY_NAMES = COUNTRIES.flatMap((country) => namesOf(country).map((name) => ({ key: fold(name), country })));
const COUNTRY_BY_NAME = new Map(COUNTRIES.map((country) => [country.name, country]));

const placeHit = (place) => ({ place, region: place.country === 'India' ? stateOf(place) : null, country: place.country === 'India' ? null : COUNTRY_BY_NAME.get(place.country) || null });

// Exact names first, then states and countries, then other names (some places list a country as
// another name, and "Nepal" should mean the country).
const lookup = (key) => {
  if (!key) return null;
  const place = PLACE_NAMES.find((entry) => entry.key === key);
  if (place) return placeHit(place.place);
  const region = REGION_NAMES.find((entry) => entry.key === key);
  if (region) return { place: null, region: region.region, country: null };
  const country = COUNTRY_NAMES.find((entry) => entry.key === key);
  if (country) return { place: null, region: null, country: country.country };
  const alias = PLACE_ALIASES.find((entry) => entry.key === key);
  return alias ? placeHit(alias.place) : null;
};

// Edits needed to turn one word into the other (letters added, dropped, changed or swapped),
// giving up once it passes `limit`.
const editDistance = (first, second, limit) => {
  if (Math.abs(first.length - second.length) > limit) return limit + 1;
  let before = null;
  let previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let i = 1; i <= first.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= second.length; j += 1) {
      const cost = first[i - 1] === second[j - 1] ? 0 : 1;
      let value = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + cost);
      if (before && i > 1 && j > 1 && first[i - 1] === second[j - 2] && first[i - 2] === second[j - 1]) value = Math.min(value, before[j - 2] + 1);
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > limit) return limit + 1;
    before = previous;
    previous = row;
  }
  return previous[second.length];
};

const FUZZY = [
  ...PLACE_NAMES.map((entry) => ({ key: entry.key, hit: () => placeHit(entry.place), id: `p:${entry.place.name}` })),
  ...PLACE_ALIASES.filter((entry) => entry.key.length >= 5).map((entry) => ({ key: entry.key, hit: () => placeHit(entry.place), id: `p:${entry.place.name}` })),
  ...REGION_NAMES.filter((entry) => entry.key.length >= 5).map((entry) => ({ key: entry.key, hit: () => ({ place: null, region: entry.region, country: null }), id: `r:${entry.region.name}` }))
];

const fuzzy = (key) => {
  if (key.length < 5) return null;
  const limit = key.length >= 8 ? 2 : 1;
  let best = limit + 1;
  let found = null;
  let tie = false;
  for (const entry of FUZZY) {
    if (Math.abs(entry.key.length - key.length) > limit) continue;
    const distance = editDistance(key, entry.key, limit);
    if (distance < best) {
      best = distance;
      found = entry;
      tie = false;
    } else if (distance === best && found && found.id !== entry.id) {
      tie = true;
    }
  }
  return found && !tie && best <= limit ? found.hit() : null;
};

/**
 * The known place, state or country a typed starting point means, or null:
 * "ghazibad" → Ghaziabad (Uttar Pradesh), "Noida Sector 62" → Noida, "Jhusi, Uttar Pradesh" →
 * Uttar Pradesh. Returns { place, region, country }.
 */
export function resolveOrigin(text) {
  const key = fold(text).replace(/ india$/, '');
  if (!key) return null;
  const direct = lookup(key);
  if (direct) return direct;
  const parts = String(text).split(',').map(fold).filter(Boolean);
  if (parts.length > 1) {
    const head = lookup(parts[0]) || fuzzy(parts[0]);
    if (head) return head;
    const tail = lookup(parts.slice(1).join(' ').replace(/ india$/, ''));
    if (tail && !tail.place) return tail;
  }
  // The longest known name the text starts with: "New Delhi Railway Station" → Delhi.
  let longest = null;
  for (const entry of [...PLACE_NAMES, ...PLACE_ALIASES]) {
    if (key.startsWith(`${entry.key} `) && (!longest || entry.key.length > longest.key.length)) longest = entry;
  }
  if (longest) return placeHit(longest.place);
  return fuzzy(key);
}

/**
 * Where open trips start from, grouped by the place each means: [{ key, label, count, raws, hit }],
 * most trips first. raws are the texts as typed, so a filter can match them exactly.
 */
export function groupOrigins(origins = []) {
  const groups = new Map();
  for (const value of origins) {
    const text = String(value || '').trim().replace(/\s+/g, ' ');
    if (!text) continue;
    const hit = resolveOrigin(text);
    const key = hit?.place ? `place:${hit.place.name}` : hit?.region ? `region:${hit.region.name}` : hit?.country ? `country:${hit.country.name}` : `text:${fold(text)}`;
    const group = groups.get(key) || { key, hit, label: hit?.place?.name || hit?.region?.name || hit?.country?.name || titleCase(text), count: 0, raws: [] };
    group.count += 1;
    if (!group.raws.includes(text)) group.raws.push(text);
    groups.set(key, group);
  }
  return [...groups.values()].sort((first, second) => second.count - first.count || first.label.localeCompare(second.label));
}

const inRegion = (hit, region) => Boolean(hit) && (hit.region === region || (hit.place && region.places.includes(hit.place.name)));
const inCountry = (hit, country) => Boolean(hit) && (hit.country === country || hit.place?.country === country.name);

/** Open trips counted for a place, state or country: { place, region, country } → number. */
export const countFor = (groups, { place = null, region = null, country = null }) => groups
  .filter((group) => (place ? group.hit?.place === place : region ? inRegion(group.hit, region) : country ? inCountry(group.hit, country) : false))
  .reduce((sum, group) => sum + group.count, 0);

// ---------- Choices ----------

const choice = (kind, label, detail, names, contains = [], extra = {}) => ({
  key: choiceKey(kind, label),
  kind,
  label,
  detail,
  names: unique(names).slice(0, MAX_NAMES),
  contains: unique(contains).filter((text) => fold(text).length >= 5),
  ...extra
});

const rawsWhere = (groups, test) => groups.filter((group) => test(group.hit)).flatMap((group) => group.raws);

export function placeChoice(place, groups = []) {
  const region = stateOf(place);
  return choice('place', place.name, region?.name || place.country, [...namesOf(place), ...rawsWhere(groups, (hit) => hit?.place === place)]);
}

export function regionChoice(region, groups = []) {
  const places = region.places.map((name) => PLACE_BY_NAME.get(name)).filter(Boolean);
  return choice('region', region.name, KIND_LABEL[region.kind],
    [...namesOf(region), ...places.flatMap(namesOf), ...rawsWhere(groups, (hit) => inRegion(hit, region))],
    namesOf(region));
}

export function countryChoice(country, groups = []) {
  const places = country.places.map((name) => PLACE_BY_NAME.get(name)).filter(Boolean);
  return choice('country', country.name, KIND_LABEL.country,
    [...namesOf(country), ...places.flatMap(namesOf), ...rawsWhere(groups, (hit) => inCountry(hit, country))],
    namesOf(country));
}

/** A starting point of open trips, as listed in the picker. */
export function groupChoice(group, groups = []) {
  if (group.hit?.place) return placeChoice(group.hit.place, groups);
  if (group.hit?.region) return regionChoice(group.hit.region, groups);
  if (group.hit?.country) return countryChoice(group.hit.country, groups);
  return choice('place', group.label, '', group.raws);
}

/** Whatever was typed, matched anywhere in the starting point. */
export const textChoice = (text) => {
  const clean = String(text || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  return { key: choiceKey('text', clean), kind: 'text', label: clean, detail: 'Typed', names: [clean], contains: fold(clean).length >= 3 ? [clean] : [] };
};

const toRad = (degrees) => (degrees * Math.PI) / 180;
export const kmBetween = (from, to) => {
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

/** The listed place nearest a point, if one is within `maxKm`. */
export function nearestPlace(point, maxKm = 60) {
  let best = null;
  for (const place of PLACES) {
    const km = kmBetween(point, place);
    if (km <= maxKm && (!best || km < best.km)) best = { place, km };
  }
  return best?.place || null;
}

/** Trips starting within NEAR_ME_KM of a point. `where` names the point ("Ghaziabad"). */
export function nearChoice(point, where, groups = [], radiusKm = NEAR_ME_KM) {
  const near = PLACES.map((place) => ({ place, km: kmBetween(point, place) }))
    .filter((entry) => entry.km <= radiusKm)
    .sort((first, second) => first.km - second.km)
    .map((entry) => entry.place);
  const nearSet = new Set(near);
  return choice('near', where ? `Near ${where}` : 'Near me', `Within ${radiusKm} km`,
    [...(where ? [where] : []), ...rawsWhere(groups, (hit) => hit?.place && nearSet.has(hit.place)), ...near.flatMap(namesOf)],
    [], { center: { lat: point.lat, lng: point.lng } });
}

const STATE_KINDS = new Set(['state', 'province', 'region', 'state_district', 'territory']);

/** A place found on the map (searchPlacesOnline) as a choice. */
export function onlineChoice(result, groups = []) {
  const name = String(result?.place_name || '').trim();
  if (!name) return null;
  const known = lookup(fold(name));
  if (result.kind === 'country') {
    if (known?.country) return countryChoice(known.country, groups);
    return choice('country', name, KIND_LABEL.country, [name], [name]);
  }
  if (STATE_KINDS.has(result.kind)) {
    if (known?.region) return regionChoice(known.region, groups);
    return choice('area', name, result.country || '', [name], [name]);
  }
  if (known?.place && (!result.country || known.place.country === result.country)) return placeChoice(known.place, groups);
  return choice('place', name, [result.state, result.country].filter(Boolean).join(', '), [name]);
}

// ---------- The filter ----------

// A name as written, with pattern characters (and quotes) turned into "any character", so no
// backslashes are needed and nothing typed can change what the pattern means. Runs of spaces match
// one or more spaces.
const patternWord = (text) => String(text || '').trim().toLowerCase()
  .replace(/["\\^$.|?*+()[\]{}]/g, '.')
  .replace(/\s+/g, ' +');

/**
 * The case-insensitive pattern a choice filters origin_city with (PostgREST imatch): a name on its
 * own or followed by a space or comma, or text naming the state or country anywhere. '' for
 * Anywhere.
 */
export function originPattern(selected) {
  if (!selected) return '';
  const names = unique(selected.names.map(patternWord)).filter((name) => fold(name).length >= 2);
  const contains = unique(selected.contains.map(patternWord)).filter((name) => fold(name).length >= 3);
  const parts = [];
  if (names.length) parts.push(`(${names.join('|')})([ ,].*)?`);
  if (contains.length) parts.push(`.*(${contains.join('|')}).*`);
  return parts.length ? `^ *(${parts.join('|')})$` : '';
}

/** The same test in the app (for checks): does a trip starting from `origin` match? */
export function originMatches(origin, selected) {
  const pattern = originPattern(selected);
  if (!pattern) return true;
  if (!origin) return false;
  return new RegExp(pattern, 'i').test(String(origin));
}

// ---------- Search in the picker ----------

/** How well an option's names match what's typed (0 = not at all). */
export function matchScore(names, query) {
  const term = fold(query);
  if (!term) return 0;
  let score = 0;
  for (const [index, name] of names.entries()) {
    const key = fold(name);
    const alias = index > 0;
    if (key === term) score = Math.max(score, alias ? 90 : 100);
    else if (key.startsWith(term)) score = Math.max(score, alias ? 60 : 70);
    else if (key.split(' ').some((word) => word.startsWith(term))) score = Math.max(score, 40);
    else if (term.length > 2 && key.includes(term)) score = Math.max(score, 20);
  }
  return score;
}
