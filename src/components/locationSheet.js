// Opens the in-app place sheet (InAppLocationSheet) from anywhere: a location tag on a post, a Reel,
// a trip's route, or a "Find stays" row. App.jsx listens for the event and shows the sheet, so the
// map code loads only when someone taps a place and nothing has to be passed down to the tag.
import { placeByName } from '../placeSearch';
import { stopHasPoint } from '../tripRoute';
import { placeNameOf } from '../tripUtils';

export const LOCATION_SHEET_EVENT = 'cp:open-location';

const finite = (value) => (value === null || value === undefined || value === '' ? NaN : Number(value));
const point = (value) => {
  if (!value) return null;
  const lat = finite(value.lat);
  const lng = finite(value.lng);
  const name = String(value.name || value.place_name || '').trim().slice(0, 120);
  if (!name && !(Number.isFinite(lat) && Number.isFinite(lng))) return null;
  return { name, lat: Number.isFinite(lat) ? lat : null, lng: Number.isFinite(lng) ? lng : null };
};

/**
 * place: a name ("Sahson, Prayagraj, Uttar Pradesh") or
 * { name, lat, lng, origin: { name, lat, lng }, tripId, query, queryLabel }.
 * origin draws the route from a trip's start; tripId leaves that trip out of "Open trips";
 * query and queryLabel are what "Open in external maps app" looks for ("hostels in Sahson").
 */
export function openLocationSheet(place) {
  const detail = typeof place === 'string' ? { name: place } : { ...(place || {}) };
  const target = point(detail);
  if (!target?.name || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(LOCATION_SHEET_EVENT, {
    detail: {
      ...target,
      origin: point(detail.origin),
      tripId: detail.tripId ? String(detail.tripId) : '',
      query: String(detail.query || '').trim().slice(0, 160),
      queryLabel: String(detail.queryLabel || '').trim().slice(0, 60)
    }
  }));
}

// ---- A trip's place: its destination, with the road route from its start. A point comes from the
// saved stop with that name (never another stop's point under the destination's name), else the
// built-in place list; the sheet looks up the rest.
const sameName = (first, second) => placeNameOf(first).toLowerCase() === placeNameOf(second).toLowerCase();
const pointOf = (stop, name) => {
  if (stop && stopHasPoint(stop)) return { name: name || stop.place_name, lat: Number(stop.lat), lng: Number(stop.lng) };
  const listed = name ? placeByName(name) : null;
  return listed ? { name, lat: listed.lat, lng: listed.lng } : { name };
};

/** Opens a trip's destination; extra ({ query, queryLabel }) is passed through. */
export function openTripPlace(trip, stops = [], extra = {}) {
  if (!trip?.destination) return;
  const end = [...stops].reverse().find((stop) => sameName(stop.place_name, trip.destination));
  const first = stops[0];
  const startName = trip.origin_city || (first && !sameName(first.place_name, trip.destination) ? first.place_name : '');
  const start = startName ? pointOf(first && sameName(first.place_name, startName) ? first : null, startName) : null;
  openLocationSheet({ ...pointOf(end, trip.destination), origin: start, tripId: trip.id, ...extra });
}
