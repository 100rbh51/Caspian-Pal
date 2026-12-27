// Trip links: caspianpal.me/t/<trip code>, from "Share trip link" on a trip. A code opens a public
// preview only after the host or a companion has shared that trip (20261231248000).
//
// The web app reads the code from the address; the Android app gets the same link as an App Link
// (AndroidManifest.xml and public/.well-known/assetlinks.json). Signed out, the preview card
// (TripLinkCard.jsx) comes first and the code is kept in this tab so the trip opens after sign-in.
import { profileHandleFrom } from './profileLink';

const CODE_RE = /^[A-Z0-9-]{3,40}$/;
const PENDING_KEY = 'caspian.pendingTrip';
const PENDING_FOR_MS = 30 * 60 * 1000;
const SITE_HOST = /^(www\.)?caspianpal\.me$/i;

export const tripLinkFor = (code) => `https://caspianpal.me/t/${encodeURIComponent(code)}`;

/** The trip code an address names, upper case, or ''. */
export function tripCodeFrom(location) {
  let path = String(location?.pathname || '');
  try {
    path = decodeURIComponent(path);
  } catch {
    // A broken escape: read the path as it is.
  }
  const match = /^\/t\/([^/]+)\/?$/i.exec(path);
  const code = match ? match[1].trim().toUpperCase() : '';
  return CODE_RE.test(code) ? code : '';
}

/** What an https caspianpal.me link opened in the Android app names: { tripCode, handle } or null. */
export function appLinkFrom(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !SITE_HOST.test(parsed.hostname)) return null;
    const tripCode = tripCodeFrom(parsed);
    const handle = tripCode ? '' : profileHandleFrom(parsed);
    return tripCode || handle ? { tripCode, handle } : null;
  } catch {
    return null;
  }
}

export function rememberTripLink(code) {
  if (!CODE_RE.test(String(code || ''))) return;
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    // Storage blocked: the trip just won't open by itself after sign-in.
  }
}

/** The code waiting from before sign-in (within the last 30 minutes), or ''. */
export function pendingTripLink() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
    if (!saved || !CODE_RE.test(String(saved.code || '')) || !(Date.now() - Number(saved.at) < PENDING_FOR_MS)) return '';
    return saved.code;
  } catch {
    return '';
  }
}

export function forgetTripLink() {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Once the link is handled the address says /app, so a reload stays put. */
export function leaveTripLinkAddress() {
  if (typeof window === 'undefined' || !tripCodeFrom(window.location)) return;
  try {
    const url = new URL(window.location.href);
    url.pathname = '/app';
    window.history.replaceState(window.history.state, document.title, url.toString());
  } catch {
    // The address keeps the link; the trip is open either way.
  }
}

/** The public preview: { trip } (null when the link isn't open), or { error } if it couldn't be checked. */
export async function fetchTripPreview(supabase, code) {
  const { data, error } = await supabase.rpc('get_shared_trip_preview', { p_trip_code: code });
  if (error) return { trip: null, error };
  const row = Array.isArray(data) ? data[0] : data;
  return { trip: row?.trip_code ? row : null, error: null };
}

/** Opens the preview for a trip you host or travel on; returns its link. */
export async function shareTripLink(supabase, tripId) {
  const { data, error } = await supabase.rpc('caspian_share_trip', { p_trip_id: tripId });
  if (error) return { link: '', error };
  return { link: tripLinkFor(data), error: null };
}

/** The trip's id for a code ('' when there is none). Signed in only (trips RLS). */
export async function tripIdForCode(supabase, code) {
  const { data, error } = await supabase.from('trips').select('id').eq('trip_code', code).limit(1);
  return { id: data?.[0]?.id || '', error };
}
