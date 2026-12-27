// Places a road route from here makes no sense for: outside India, or too far to drive.
import { metresBetween } from './routing';

const DELHI = [28.6139, 77.209];
const MAX_ROAD_METRES = 3_500_000;
const NEIGHBOURS = /\b(nepal|bhutan|bangladesh|pakistan|sri lanka|myanmar|china|maldives)\b/i;
const inIndiaBox = ({ lat, lng }) => lat >= 6 && lat <= 37.6 && lng >= 68 && lng <= 97.5;

/** null when a road route is fine, else { km, fromName, abroad }. place: { lat, lng, name, country }. */
export function flightOnly(place, origin = null) {
  if (!Number.isFinite(place?.lat) || !Number.isFinite(place?.lng)) return null;
  const hasOrigin = Number.isFinite(origin?.lat) && Number.isFinite(origin?.lng);
  const metres = metresBetween(hasOrigin ? [origin.lat, origin.lng] : DELHI, [place.lat, place.lng]);
  const country = String(place.country || '');
  const abroad = !inIndiaBox(place) || NEIGHBOURS.test(`${country} ${place.name || ''}`) || Boolean(country && country !== 'India');
  if (!abroad && !(hasOrigin && metres > MAX_ROAD_METRES)) return null;
  return { km: Math.round(metres / 10_000) * 10, fromName: hasOrigin ? '' : 'Delhi', abroad };
}
