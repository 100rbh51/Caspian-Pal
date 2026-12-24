// Live trip location: the rules that do not touch the device or the network, kept apart so they
// can be tested on their own. When to send a GPS point, how fresh a companion's pin is, where the
// group is on the route, "Open in Maps" links and the trip status message for family.
import { routeSummary, stopHasPoint } from './tripRoute';
import { formatTripDate } from './tripUtils';

/** Send at most this often... */
export const LIVE_MIN_INTERVAL_MS = 10_000;
/** ...and then only after moving this far... */
export const LIVE_MIN_MOVE_M = 15;
/** ...or when this long has passed, so a traveller standing still still shows as live. */
export const LIVE_HEARTBEAT_MS = 60_000;
/** A pin newer than this shows as "Live". */
export const LIVE_FRESH_MS = 2 * 60_000;

const toRad = (degrees) => (degrees * Math.PI) / 180;

/** Metres between two { lat, lng } points (great circle). */
export function metresBetween(from, to) {
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Whether a new GPS point should go to the server, given the last one sent ({ lat, lng, at }). */
export function shouldSendPoint(lastSent, point, now) {
  if (!lastSent) return true;
  const elapsed = now - lastSent.at;
  if (elapsed < LIVE_MIN_INTERVAL_MS) return false;
  return elapsed >= LIVE_HEARTBEAT_MS || metresBetween(lastSent, point) >= LIVE_MIN_MOVE_M;
}

const ago = (ms) => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
};

/** { fresh, label }: "Live · 8s ago" for a recent pin, "Last seen 12 min ago" for an older one. */
export function liveFreshness(updatedAt, now) {
  const time = typeof updatedAt === 'number' ? updatedAt : Date.parse(updatedAt || '');
  if (!Number.isFinite(time)) return { fresh: false, label: 'Last seen a while ago', short: '' };
  const age = now - time;
  const fresh = age < LIVE_FRESH_MS;
  const text = ago(age);
  return { fresh, label: fresh ? `Live · ${text}` : `Last seen ${text}`, short: text === 'just now' ? 'now' : text.replace(' ago', '') };
}

/** Up to two letters for a pin badge. */
export const initialsOf = (name = '') => {
  const parts = String(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : parts[0].slice(0, 2);
  return letters.toUpperCase();
};

/**
 * Where the group is on the route today: { index, phase }. phase is 'before' (not started yet),
 * 'heading' (on the way to that stop), 'at' (at that stop) or 'done'. Stop dates decide it when
 * the host added them; otherwise the trip's stage does. today is 'YYYY-MM-DD' in India.
 */
export function routeProgress(trip, stops, today) {
  const count = stops?.length || 0;
  if (!count) return { index: -1, phase: 'none' };
  if (trip?.status === 'Trip Completed') return { index: count - 1, phase: 'done' };
  if (trip?.status === 'Reached Destination') return { index: count - 1, phase: 'at' };
  const started = trip?.status === 'Trip Started';
  if (!started && (!trip?.start_date || today < trip.start_date)) return { index: 0, phase: 'before' };
  let dated = false;
  for (let index = 0; index < count; index += 1) {
    const stop = stops[index];
    const leave = stop.departure_date || stop.arrival_date;
    if (!leave) continue;
    dated = true;
    if (leave >= today) return { index, phase: stop.arrival_date && stop.arrival_date > today ? 'heading' : 'at' };
  }
  if (dated) return { index: count - 1, phase: 'at' };
  if (!started) return { index: 0, phase: 'at' };
  return count > 1 ? { index: 1, phase: 'heading' } : { index: 0, phase: 'at' };
}

const DIRECTION_MODES = { trek: 'walking', train: 'transit', road: 'driving' };
const coordinate = (value) => String(Number(Number(value).toFixed(6)));

/**
 * Turn-by-turn directions to a stop in the phone's maps app (a free link, no map key needed),
 * or '' when the stop has no place on the map.
 */
export function directionsUrl(stop) {
  if (!stopHasPoint(stop)) return '';
  const mode = DIRECTION_MODES[stop.travel_mode];
  return `https://www.google.com/maps/dir/?api=1&destination=${coordinate(stop.lat)},${coordinate(stop.lng)}${mode ? `&travelmode=${mode}` : ''}`;
}

/** A link that shows one point on a map. */
export const pointUrl = (point) => `https://www.google.com/maps/search/?api=1&query=${coordinate(point.lat)},${coordinate(point.lng)}`;

const placeOf = (stop) => (stop ? `${stop.place_name}${stop.country && stop.country !== 'India' ? `, ${stop.country}` : ''}` : '');

/** "At Manali", "Heading to Spiti", "Starts from Delhi"... or '' with no stops. */
export function progressText(progress, stops) {
  const stop = stops?.[progress?.index];
  if (!stop) return '';
  const place = placeOf(stop);
  if (progress.phase === 'before') return `Starts from ${place}`;
  if (progress.phase === 'heading') return `Heading to ${place}`;
  if (progress.phase === 'done') return `Finished at ${place}`;
  return `At ${place}`;
}

const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata'
});

/**
 * The trip status message for family or an emergency contact: the trip, where the group is, who
 * is travelling, the last shared point (only when the sender is sharing) and what to do if they
 * cannot reach the sender. companionNames is null when the roster is not known.
 */
export function tripStatusText({ trip, stops = [], today, hostName = '', companionNames = null, point = null, website = '' }) {
  const progress = routeProgress(trip, stops, today);
  const route = routeSummary(stops) || (trip.origin_city ? `${trip.origin_city} → ${trip.destination}` : trip.destination);
  const dates = trip.start_date === trip.end_date
    ? formatTripDate(trip.start_date, true)
    : `${formatTripDate(trip.start_date, true)} to ${formatTripDate(trip.end_date, true)}`;
  const stop = stops[progress.index];
  const stopDates = stop ? [stop.arrival_date && `arrive ${formatTripDate(stop.arrival_date)}`, stop.departure_date && `leave ${formatTripDate(stop.departure_date)}`].filter(Boolean).join(', ') : '';
  const where = progressText(progress, stops);
  const lines = [
    `Trip status: ${trip.title}`,
    `${trip.status}${trip.trip_code ? ` · Trip ID ${trip.trip_code}` : ''}`,
    `Route: ${route}`,
    `Dates: ${dates}`,
    where && `Now: ${where}${stopDates ? ` (${stopDates})` : ''}`,
    hostName && `Host: ${hostName}`,
    companionNames && (companionNames.length ? `Companions: ${companionNames.join(', ')}` : 'Companions: none yet'),
    point && `My last shared location (${timeFormatter.format(new Date(point.at))}): ${pointUrl(point)}`,
    'If you cannot reach me, call 112 (emergency services in India) and share this message with them.',
    website ? `Sent from Caspian Pal (${website})` : 'Sent from Caspian Pal'
  ];
  return lines.filter(Boolean).join('\n');
}
