// Places in India as you type. Two services built for that: Open-Meteo's place search (GeoNames data,
// knows villages and their districts) and Photon (OpenStreetMap data, knows landmarks, colonies and
// stations). The OpenStreetMap search in placeSearch.js is not used here: its rules forbid typeahead.
import { useEffect, useState } from 'react';
import { distanceKm } from './tripRoute';
import { googleEnabled, searchGoogle } from './google/googleMaps';

const OPEN_METEO = 'https://geocoding-api.open-meteo.com/v1/search';
const PHOTON = 'https://photon.komoot.io/api/';
const TIMEOUT_MS = 6000;
const SAME_PLACE_KM = 15;
const MAX_RESULTS = 6;
const cache = new Map();

/** "Hetāpatti" and "hetapatti" are the same name. */
export const foldPlace = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const plainName = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').trim();

// A Google suggestion has no point until it is picked, so its name alone decides.
export const samePlace = (first, second) => foldPlace(first.place_name) === foldPlace(second.place_name)
  && (first.lat === null || second.lat === null || distanceKm(first, second) < SAME_PLACE_KM);

const joined = (name, parts) => {
  const seen = new Set([foldPlace(name)]);
  return parts.filter((part) => part && !seen.has(foldPlace(part)) && seen.add(foldPlace(part))).join(', ');
};

// Marked as map results, so the built-in list never lends them a namesake's district.
const makePlace = ({ name, district, state, lat, lng, around, provider }) => ({
  place_name: plainName(name).slice(0, 120),
  country: 'India',
  district: plainName(district).replace(/\s+district$/i, '').slice(0, 60),
  state: plainName(state),
  lat: Number(Number(lat).toFixed(5)),
  lng: Number(Number(lng).toFixed(5)),
  line: joined(name, (around || [district, state]).map((part) => plainName(part).replace(/\s+district$/i, ''))),
  source: 'map',
  provider
});

const getJson = async (url, signal) => {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' }, referrerPolicy: 'strict-origin-when-cross-origin' });
  if (!response.ok) throw new Error('Place search is not available right now.');
  return response.json();
};

const fromOpenMeteo = async (name, signal) => {
  const data = await getJson(`${OPEN_METEO}?name=${encodeURIComponent(name)}&count=${MAX_RESULTS}&countryCode=IN&language=en&format=json`, signal);
  return (data?.results || []).map((row) => makePlace({ name: row.name, district: row.admin2, state: row.admin1, lat: row.latitude, lng: row.longitude, provider: 'geonames' }));
};

const fromPhoton = async (term, signal) => {
  const data = await getJson(`${PHOTON}?q=${encodeURIComponent(term)}&lat=22.5&lon=79.0&limit=${MAX_RESULTS}&countrycode=IN&lang=en`, signal);
  return (data?.features || []).flatMap(({ properties: p = {}, geometry }) => {
    const [lng, lat] = geometry?.coordinates || [];
    if (!p.name || p.countrycode !== 'IN' || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    // Its "county" is usually the tehsil, so it is shown in the list but never stored as the district.
    return [makePlace({ name: p.name, district: '', state: p.state, lat, lng, around: [p.district || p.locality, p.city, p.county, p.state], provider: 'photon' })];
  });
};

/** Up to 6 places for what is typed (3 letters or more). "Name, District" narrows by the rest. */
export const searchPlacesLive = async (query, { signal } = {}) => {
  const term = String(query || '').trim().slice(0, 120);
  const [name, ...rest] = term.split(',').map((part) => part.trim());
  if (name.length < 3) return [];
  const key = foldPlace(term);
  if (cache.has(key)) return cache.get(key);

  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener('abort', stop);
  const timer = window.setTimeout(stop, TIMEOUT_MS);
  let answers;
  try {
    answers = await Promise.allSettled([fromOpenMeteo(name, controller.signal), fromPhoton(term, controller.signal)]);
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
  if (answers.every((answer) => answer.status === 'rejected')) throw new Error('Place search is not available right now.');

  const [named, mapped] = answers.map((answer) => answer.value || []);
  const wanted = rest.map(foldPlace).filter(Boolean);
  const fits = (place) => wanted.every((part) => foldPlace(`${place.line}, ${place.state}`).includes(part));
  const exact = (place) => foldPlace(place.place_name) === foldPlace(name);
  const places = [...named.filter(exact), ...mapped.filter(exact), ...named.filter((place) => !exact(place)), ...mapped.filter((place) => !exact(place))]
    .filter(fits)
    .filter((place, index, list) => list.findIndex((other) => samePlace(other, place)) === index)
    .slice(0, MAX_RESULTS);
  if (answers.every((answer) => answer.status === 'fulfilled')) cache.set(key, places);
  return places;
};

/** Live places for a search box: asks 300 ms after typing stops, and keeps the last answer while the next loads. */
export function useLivePlaces(term, disabled = false, { google = false } = {}) {
  const [live, setLive] = useState({ term: '', results: [] });
  useEffect(() => {
    if (disabled || term.length < 3) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const open = () => searchPlacesLive(term, { signal: controller.signal });
      // With a Google key the route builder asks Google first, and falls back if that fails.
      (google && googleEnabled() ? searchGoogle(term).then((rows) => (rows.length ? rows : open()), open) : open())
        .then((results) => { if (!controller.signal.aborted) setLive({ term, results }); })
        .catch(() => { if (!controller.signal.aborted) setLive({ term, results: [] }); });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [disabled, google, term]);
  return term.length >= 3 && live.term && term.startsWith(live.term) ? live.results : [];
}
