// Road and walking routes for in-app directions, from OSRM (the open-source routing engine on
// OpenStreetMap data). Driving uses the OSRM demo server, walking the OpenStreetMap community's
// foot router; both are free and keyless, so calls are kept at least 1.1 s apart and each route is
// remembered for the session. Only the two points of the route are sent.

const SERVERS = {
  driving: 'https://router.project-osrm.org/route/v1/driving',
  walking: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot'
};
const MIN_GAP_MS = 1100;
const routeCache = new Map();
let lastCall = 0;

const EARTH_M = 6_371_000;
const toRad = (degrees) => (degrees * Math.PI) / 180;

/** Metres between two [lat, lng] points. */
export function metresBetween(a, b) {
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Metres from a point to the nearest part of a line of [lat, lng] points. */
export function metresFromLine(point, line) {
  if (!line?.length) return Infinity;
  if (line.length === 1) return metresBetween(point, line[0]);
  // A flat projection around the point is accurate enough at these distances.
  const scale = Math.cos(toRad(point[0]));
  const project = ([lat, lng]) => [toRad(lng - point[1]) * scale * EARTH_M, toRad(lat - point[0]) * EARTH_M];
  let best = Infinity;
  for (let index = 1; index < line.length; index += 1) {
    const [ax, ay] = project(line[index - 1]);
    const [bx, by] = project(line[index]);
    const dx = bx - ax;
    const dy = by - ay;
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

export const formatDistance = (metres) => {
  const value = Math.max(0, Number(metres) || 0);
  if (value < 1000) return `${Math.max(10, Math.round(value / 10) * 10)} m`;
  return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)} km`;
};

export const formatDuration = (seconds) => {
  const minutes = Math.max(1, Math.round((Number(seconds) || 0) / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
};

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const compass = (bearing) => COMPASS[Math.round((((Number(bearing) || 0) % 360) + 360) % 360 / 45) % 8];
const TURNS = {
  left: 'Turn left', right: 'Turn right', 'slight left': 'Bear left', 'slight right': 'Bear right',
  'sharp left': 'Turn sharp left', 'sharp right': 'Turn sharp right', straight: 'Go straight', uturn: 'Make a U-turn'
};
const sideOf = (modifier) => (/left/.test(modifier || '') ? 'left' : /right/.test(modifier || '') ? 'right' : 'straight');
const ordinal = (n) => {
  const value = Math.max(1, Number(n) || 1);
  const suffix = value % 100 >= 11 && value % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[value % 10] || 'th');
  return `${value}${suffix}`;
};

/** One plain instruction for an OSRM step. */
export function stepText(step, destination = 'your destination') {
  const { type = '', modifier = '', bearing_after: bearing, exit } = step?.maneuver || {};
  const name = step?.name || step?.ref || '';
  const onto = name ? ` onto ${name}` : '';
  const turn = TURNS[modifier] || 'Continue';
  switch (type) {
    case 'depart': return `Head ${compass(bearing)}${name ? ` on ${name}` : ''}`;
    case 'arrive': return `Arrive at ${destination}`;
    case 'turn': return `${turn}${onto}`;
    case 'new name': return `Continue${onto}`;
    case 'continue': return modifier && modifier !== 'straight' ? `${turn}${onto}` : `Continue${name ? ` on ${name}` : ''}`;
    case 'merge': return `Merge ${sideOf(modifier) === 'straight' ? 'ahead' : sideOf(modifier)}${onto}`;
    case 'on ramp': return `Take the ramp${sideOf(modifier) === 'straight' ? '' : ` on the ${sideOf(modifier)}`}${onto}`;
    case 'off ramp': return `Take the exit${sideOf(modifier) === 'straight' ? '' : ` on the ${sideOf(modifier)}`}${onto}`;
    case 'fork': return `Keep ${sideOf(modifier) === 'straight' ? 'straight' : sideOf(modifier)} at the fork${onto}`;
    case 'end of road': return `At the end of the road, turn ${sideOf(modifier)}${onto}`;
    case 'roundabout':
    case 'rotary':
    case 'roundabout turn': return `At the roundabout, take the ${ordinal(exit)} exit${onto}`;
    case 'exit roundabout':
    case 'exit rotary': return `Leave the roundabout${onto}`;
    default: return name ? `Continue on ${name}` : 'Continue';
  }
}

const keyOf = (from, to, profile) => `${profile}|${from.map((v) => v.toFixed(4)).join(',')}|${to.map((v) => v.toFixed(4)).join(',')}`;
const wait = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });

/**
 * The route from `from` to `to` ([lat, lng] each): { distance (m), duration (s), line: [[lat, lng]],
 * steps: [{ text, distance, duration, point: [lat, lng], type, modifier }] }.
 * profile: 'driving' | 'walking'. Throws an Error whose message is 'no-route', 'busy' or 'route'.
 */
export async function fetchRoute(from, to, profile = 'driving', { destination = 'your destination', signal } = {}) {
  const key = keyOf(from, to, profile);
  if (routeCache.has(key)) return routeCache.get(key);
  const gap = lastCall + MIN_GAP_MS - Date.now();
  if (gap > 0) await wait(gap);
  lastCall = Date.now();
  const base = SERVERS[profile] || SERVERS.driving;
  const url = `${base}/${from[1].toFixed(6)},${from[0].toFixed(6)};${to[1].toFixed(6)},${to[0].toFixed(6)}?overview=full&geometries=geojson&steps=true&alternatives=false`;
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(response.status === 429 ? 'busy' : 'route');
  const data = await response.json();
  const route = data?.code === 'Ok' ? data.routes?.[0] : null;
  if (!route) throw new Error('no-route');
  const steps = (route.legs || []).flatMap((leg) => leg.steps || []).map((step) => ({
    text: stepText(step, destination),
    distance: Number(step.distance) || 0,
    duration: Number(step.duration) || 0,
    point: [step.maneuver.location[1], step.maneuver.location[0]],
    type: step.maneuver.type || '',
    modifier: step.maneuver.modifier || ''
  }));
  const result = {
    distance: Number(route.distance) || 0,
    duration: Number(route.duration) || 0,
    line: (route.geometry?.coordinates || []).map(([lng, lat]) => [lat, lng]),
    steps
  };
  routeCache.set(key, result);
  return result;
}

/** The phone's own maps app (Android geo: link) for a point, with a label. */
export const geoUri = (lat, lng, label = '') => `geo:${lat},${lng}?q=${lat},${lng}${label ? `(${encodeURIComponent(label)})` : ''}`;

/** Directions on the Maps website, for a browser (no maps app to hand off to). */
export const webDirectionsUrl = (lat, lng, profile = 'driving') => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=${profile === 'walking' ? 'walking' : 'driving'}`;

/**
 * A place in the phone's own maps app on Android, or the Maps website in a browser: by point when
 * we have one, else by what to look for ("hostels and homestays in Sahson"). Only for an explicit
 * "Open in external maps app" tap; everything else stays in the app.
 */
export const externalPlaceHref = ({ lat, lng, label = '', query = '' }, native) => {
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lng);
  if (native) return hasPoint && !query ? geoUri(lat, lng, label) : `geo:0,0?q=${encodeURIComponent(query || label)}`;
  const target = hasPoint && !query ? `${lat},${lng}` : encodeURIComponent(query || label);
  return `https://www.google.com/maps/search/?api=1&query=${target}`;
};
