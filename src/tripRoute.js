// Multi-stop trip routes (public.trip_stops): helpers shared by the route builder, the map and
// the trip timeline. A stop's travel_mode is how you get there from the stop before it, so the
// first stop has none.
import { Car, Footprints, Plane, Ship, TrainFront } from 'lucide-react';
import { placeByName } from './placeSearch';

export const MAX_STOPS = 20;

export const TRAVEL_MODES = [
  { key: 'flight', label: 'Flight', icon: Plane },
  { key: 'train', label: 'Train', icon: TrainFront },
  { key: 'road', label: 'Road', icon: Car },
  { key: 'trek', label: 'Trek', icon: Footprints },
  { key: 'sea', label: 'Sea', icon: Ship }
];
export const travelModeOf = (key) => TRAVEL_MODES.find((mode) => mode.key === key) || TRAVEL_MODES[2];

// A blank stop for the route builder (travel_mode null for the first stop).
let stopSeq = 0;
export const newStop = (place = {}, mode = 'road') => {
  stopSeq += 1;
  return {
    key: `new-${Date.now()}-${stopSeq}`,
    place_name: place.place_name || '',
    country: place.country || '',
    lat: Number.isFinite(place.lat) ? place.lat : null,
    lng: Number.isFinite(place.lng) ? place.lng : null,
    arrival_date: '',
    departure_date: '',
    travel_mode: mode
  };
};

/**
 * The stops to show: the saved route, or for a trip posted before routes existed, its start and
 * destination placed from the built-in list (marked as approximate).
 */
export const routeForTrip = (trip, rows) => {
  if (rows?.length) return { stops: rows, approximate: false };
  const start = trip.origin_city ? placeByName(trip.origin_city) || { place_name: trip.origin_city, country: '', lat: null, lng: null } : null;
  const end = placeByName(trip.destination) || { place_name: trip.destination, country: '', lat: null, lng: null };
  const stops = [start, end].filter(Boolean).map((stop, index) => ({ ...stop, key: `guess-${index}`, travel_mode: index ? 'road' : null }));
  return { stops, approximate: true };
};

export const STOP_COLUMNS = 'id,trip_id,stop_order,place_name,country,lat,lng,arrival_date,departure_date,travel_mode';

const hasPoint = (stop) => Number.isFinite(Number(stop?.lat)) && Number.isFinite(Number(stop?.lng))
  && stop?.lat !== null && stop?.lng !== null && stop?.lat !== '' && stop?.lng !== '';
export const stopHasPoint = hasPoint;

/** Stops in route order, as plain objects the builder can edit. */
export const normalizeStops = (rows = []) => [...rows]
  .sort((first, second) => (first.stop_order ?? 0) - (second.stop_order ?? 0))
  .map((row, index) => ({
    key: row.id || `stop-${index}-${row.place_name}`,
    place_name: row.place_name || '',
    country: row.country || '',
    lat: hasPoint(row) ? Number(row.lat) : null,
    lng: hasPoint(row) ? Number(row.lng) : null,
    arrival_date: row.arrival_date || '',
    departure_date: row.departure_date || '',
    travel_mode: index === 0 ? null : row.travel_mode || 'road'
  }));

/** What caspian_set_trip_stops expects. */
export const stopsPayload = (stops) => stops.map((stop, index) => ({
  place_name: String(stop.place_name || '').trim().slice(0, 120),
  country: String(stop.country || '').trim().slice(0, 60),
  lat: hasPoint(stop) ? Number(Number(stop.lat).toFixed(5)) : null,
  lng: hasPoint(stop) ? Number(Number(stop.lng).toFixed(5)) : null,
  arrival_date: stop.arrival_date || null,
  departure_date: stop.departure_date || null,
  travel_mode: index === 0 ? null : stop.travel_mode || 'road'
}));

const sameName = (first, second) => String(first || '').trim().toLowerCase() === String(second || '').trim().toLowerCase();

/** The trip's destination: the last stop, or for a round trip the last stop that isn't home. */
export const mainDestinationOf = (stops = []) => {
  const named = stops.filter((stop) => String(stop.place_name || '').trim());
  if (!named.length) return '';
  if (named.length === 1) return named[0].place_name.trim();
  for (let index = named.length - 1; index > 0; index -= 1) {
    if (!sameName(named[index].place_name, named[0].place_name)) return named[index].place_name.trim();
  }
  return named.at(-1).place_name.trim();
};

/** "Delhi → Chennai → New York" */
export const routeSummary = (stops = []) => stops.map((stop) => stop.place_name).filter(Boolean).join(' → ');

/** Legs between consecutive stops: [{ index, from, to, mode }] (index is the arriving stop). */
export const legsOf = (stops = []) => stops.slice(1).map((stop, offset) => ({
  index: offset + 1, from: stops[offset], to: stop, mode: stop.travel_mode || 'road'
}));

const toRad = (degrees) => (degrees * Math.PI) / 180;
/** Straight-line distance in km between two stops (0 without coordinates). */
export const distanceKm = (from, to) => {
  if (!hasPoint(from) || !hasPoint(to)) return 0;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

/**
 * Points for a leg on the map. Flights curve (an arc bowed to one side); other modes are straight.
 * Longitudes are unwrapped so a leg across the Pacific takes the short way.
 */
export const legPoints = (from, to, mode, segments = 40) => {
  const start = [Number(from.lat), Number(from.lng)];
  let endLng = Number(to.lng);
  if (endLng - start[1] > 180) endLng -= 360;
  else if (start[1] - endLng > 180) endLng += 360;
  const end = [Number(to.lat), endLng];
  if (mode !== 'flight') return [start, end];
  const mid = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
  const dLat = end[0] - start[0];
  const dLng = end[1] - start[1];
  const length = Math.hypot(dLat, dLng) || 1;
  // Bow to the left of the direction of travel: the middle of the arc sits about an eighth of
  // the distance off the straight line (a little more on short hops).
  const bow = Math.max(0.22, Math.min(0.3, 4 / length)) * length;
  const control = [
    Math.max(-80, Math.min(80, mid[0] + (-dLng / length) * bow)),
    mid[1] + (dLat / length) * bow
  ];
  const points = [];
  for (let step = 0; step <= segments; step += 1) {
    const t = step / segments;
    const u = 1 - t;
    points.push([
      u * u * start[0] + 2 * u * t * control[0] + t * t * end[0],
      u * u * start[1] + 2 * u * t * control[1] + t * t * end[1]
    ]);
  }
  return points;
};
