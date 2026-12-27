// Full place names for trips: "Sahson, Prayagraj, Uttar Pradesh", "Manali, Himachal Pradesh",
// "Bali, Indonesia". A place from the built-in list gets its district and state from there; a place
// found on the map brings its own. Delhi stays "Delhi" because the territory has the same name.
import { placeByName } from './placeSearch';
import { stateOf } from './originFilter';

const fold = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const MAX_LABEL = 80;

/** { name, district, state, country } for a place from a suggestion, the map or the list. */
export function placeParts(place) {
  const name = String(place?.place_name || place?.name || '').split(',')[0].trim();
  if (!name) return { name: '', district: '', state: '', country: '' };
  const listed = place?.source === 'map' ? null : placeByName(name);
  const country = String(place?.country || listed?.country || '').trim();
  const district = String(place?.district || listed?.district || '').trim();
  const state = String(place?.state || (country === 'India' || !country ? stateOf({ name: listed?.place_name || name })?.name || '' : '')).trim();
  return { name, district, state, country };
}

/** The full name a trip stores: the place, then its district and state (or country abroad). */
export function fullPlaceLabel(place) {
  const { name, district, state, country } = placeParts(place);
  if (!name) return '';
  const parts = [name];
  const seen = new Set([fold(name)]);
  const add = (value) => {
    const key = fold(value);
    if (!key || seen.has(key)) return;
    seen.add(key);
    parts.push(value);
  };
  // In India: district and state. Abroad: region and country ("Ubud, Bali, Indonesia").
  if (country && country !== 'India') {
    add(state);
    add(country);
  } else {
    add(district);
    add(state);
  }
  return parts.join(', ').slice(0, MAX_LABEL);
}

/** The line under a place in a list: "Prayagraj, Uttar Pradesh", or the country abroad. */
export function placeDetailLine(place) {
  const { name, district, state, country } = placeParts(place);
  return [district, state, country && country !== 'India' ? country : '']
    .filter((value, index, list) => value && fold(value) !== fold(name) && list.findIndex((other) => fold(other) === fold(value)) === index)
    .join(', ');
}
