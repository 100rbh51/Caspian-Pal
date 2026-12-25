// "Verify it's you" before sensitive account actions.
//
// Supabase writes each sign-in (password, email code, Google) into the session token's `amr`
// claim with its time. Signing in again with the current password or a fresh email code adds a
// new entry, so "recently verified" is simply the newest of those times. The server reads the
// same claim (caspian_recent_auth) and refuses to deactivate or delete without it.
import { OFFLINE_MESSAGE, isNetworkError } from './userMessages';

// The app asks again after 5 minutes; the server accepts up to 10, so a slow tap never fails.
export const REAUTH_FRESH_SECONDS = 5 * 60;

const decodeSegment = (segment) => {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
};

/** The claims inside a session's access token, or null. */
export function tokenClaims(accessToken) {
  const parts = String(accessToken || '').split('.');
  if (parts.length !== 3) return null;
  try {
    return decodeSegment(parts[1]);
  } catch {
    return null;
  }
}

/** Seconds since 1970 of the newest sign-in recorded in this session, or 0. */
export function lastSignInSeconds(session) {
  const amr = tokenClaims(session?.access_token)?.amr;
  if (!Array.isArray(amr)) return 0;
  return amr.reduce((latest, entry) => {
    const time = Number(entry?.timestamp);
    return Number.isFinite(time) && time > latest ? time : latest;
  }, 0);
}

/** True when this session signed in within the window (and not in the future). */
export function recentlyVerified(session, nowMs = Date.now(), windowSeconds = REAUTH_FRESH_SECONDS) {
  const last = lastSignInSeconds(session);
  const now = nowMs / 1000;
  return last > 0 && last <= now + 60 && now - last <= windowSeconds;
}

/** How this member can verify: their email, and whether the account has a password. */
export function reauthOptionsFor(authUser) {
  const providers = new Set([
    ...(Array.isArray(authUser?.app_metadata?.providers) ? authUser.app_metadata.providers : []),
    authUser?.app_metadata?.provider,
    ...(Array.isArray(authUser?.identities) ? authUser.identities.map((identity) => identity?.provider) : [])
  ].filter(Boolean));
  const email = String(authUser?.email || '').trim();
  return { email, hasPassword: providers.has('email') && Boolean(email), canEmailCode: Boolean(email) };
}

/** "s•••@gmail.com": enough to recognise your own address. */
export function maskEmail(email) {
  const [name = '', domain = ''] = String(email || '').split('@');
  if (!name || !domain) return '';
  return `${name.slice(0, 1)}${'•'.repeat(Math.min(5, Math.max(3, name.length - 1)))}@${domain}`;
}

/** Plain words for a failed password or code check. */
export function reauthErrorText(error, fallback = 'Could not verify it’s you. Try again.') {
  if (!error) return fallback;
  if (isNetworkError(error)) return OFFLINE_MESSAGE;
  const code = String(error.code || '');
  const message = String(error.message || '');
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(message)) return 'That password isn’t right. Try again.';
  if (code === 'otp_expired' || /token has expired|invalid.*(token|otp)|otp.*invalid/i.test(message)) return 'That code isn’t right or has expired. Send a new one.';
  if (code.startsWith('over_') || Number(error.status) === 429 || /rate limit|too many/i.test(message)) return 'Too many tries for now. Wait a few minutes and try again.';
  if (/email logins are disabled|signups not allowed|otp.*disabled/i.test(message)) return 'Email codes are not available for this account. Use your password.';
  return fallback;
}

/** True when the server refused an action because the sign-in is not recent (caspian_recent_auth). */
export const needsFreshSignIn = (error) => error?.code === '28000' || /verify it.s you/i.test(String(error?.message || ''));
