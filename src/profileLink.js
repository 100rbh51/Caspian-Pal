// Profile links: caspianpal.me/@username (the profile QR code and Share profile) and
// caspianpal.me/?u=username. vercel.json sends every such address to the app.
//
// Signed in, the app opens that member's profile. Signed out, it shows a card (ProfileLinkCard.jsx)
// with the name and photo from caspian_public_profile_card (20261231235900) and a sign-in button;
// the handle is kept in this tab (sessionStorage) so the profile opens right after Google sign-in,
// which always returns to the home address.
import { USERNAME_RE } from './usernames';

const PENDING_KEY = 'caspian.pendingProfile';
const PENDING_FOR_MS = 30 * 60 * 1000;

/** The username a profile link names, lower case, or '' (not a profile link, or not a valid name). */
export function profileHandleFrom(location) {
  let path = String(location?.pathname || '');
  try {
    path = decodeURIComponent(path);
  } catch {
    // A broken escape: read the path as it is.
  }
  const match = /^\/@([^/]+)\/?$/.exec(path);
  let raw = match ? match[1] : '';
  if (!raw) {
    try {
      raw = new URLSearchParams(String(location?.search || '')).get('u') || '';
    } catch {
      raw = '';
    }
  }
  const handle = raw.trim().replace(/^@/, '').toLowerCase();
  return USERNAME_RE.test(handle) ? handle : '';
}

/** Keeps the handle in this tab so it opens once the visitor has signed in. */
export function rememberProfileLink(handle) {
  if (!USERNAME_RE.test(String(handle || ''))) return;
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ handle, at: Date.now() }));
  } catch {
    // Storage blocked: the profile just won't open by itself after sign-in.
  }
}

/** The handle waiting from before sign-in (within the last 30 minutes), or ''. */
export function pendingProfileLink() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
    if (!saved || !USERNAME_RE.test(String(saved.handle || '')) || !(Date.now() - Number(saved.at) < PENDING_FOR_MS)) return '';
    return saved.handle;
  } catch {
    return '';
  }
}

export function forgetProfileLink() {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Once the link is handled the address says /app (other parameters stay), so a reload stays put. */
export function leaveProfileLinkAddress() {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const onProfilePath = /^\/(@|%40)/i.test(url.pathname);
    if (!onProfilePath && !url.searchParams.has('u')) return;
    url.searchParams.delete('u');
    if (onProfilePath || url.pathname === '/' || url.pathname === '/index.html') url.pathname = '/app';
    window.history.replaceState(window.history.state, document.title, url.toString());
  } catch {
    // The address keeps the link; the profile is open either way.
  }
}

/** The member's id for a handle ('' when nobody active has it). Signed in only (profiles RLS). */
export async function profileIdForHandle(supabase, handle) {
  const { data, error } = await supabase.from('profiles').select('id').eq('username', handle).limit(1);
  return { id: data?.[0]?.id || '', error };
}

/**
 * The card a signed-out visitor sees: { username, full_name, avatar_url } or null when nobody active
 * has the handle. `error` is set when it couldn't be checked (offline, or before 20261231235900).
 */
export async function fetchProfileCard(supabase, handle) {
  const { data, error } = await supabase.rpc('caspian_public_profile_card', { p_username: handle });
  if (error) return { card: null, error };
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.username) return { card: null, error: null };
  return { card: { username: row.username, full_name: row.full_name || '', avatar_url: row.avatar_url || '' }, error: null };
}
