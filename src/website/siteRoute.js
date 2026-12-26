// Which experience an address opens on the web: the Caspian Pal website or the app.
//
// - The Android app always opens the app.
// - caspianpal.me/ and caspianpal.me/home always show the website, signed in or not. The website
//   reads the saved sign-in only to offer "Open web app" in place of "Log in" (hasSavedSession).
// - caspianpal.me/app and every other path open the app. Once the app is on screen its address
//   says /app (moveOffHomePath), so a reload or a bookmark stays in the app.
// - The home page also opens the app when the address carries something for it: a sign-in
//   return (#access_token, ?code, ?error), a shared post or Reel (?post, ?reel) or any other
//   parameter the app may read. Campaign tags (utm_*) don't count.
//
// index.html repeats this check in a few lines so the first paint already matches; this file is
// what decides.

export const APP_PATH = '/app';
export const SITE_HOME_PATH = '/home';
const HOME_PATHS = new Set(['/', '/index.html']);
const NEUTRAL_PARAM = /^(utm_[a-z0-9_]+|gclid|msclkid)$/i;
const AUTH_HASH = /(^|[#&])(access_token|refresh_token|error|error_description|type)=/;

/** True when Supabase has a saved sign-in in this browser (sb-<project>-auth-token). */
export function hasSavedSession(storage = globalThis.localStorage) {
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key?.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
      const stored = JSON.parse(storage.getItem(key) || 'null');
      if (stored?.user?.id && stored.refresh_token) return true;
    }
  } catch {
    // Storage blocked or bad JSON: treat as signed out.
  }
  return false;
}

/** 'site' or 'app' for this address. */
export function routeFor(location, { native = false } = {}) {
  if (native) return 'app';
  const path = String(location?.pathname || '/').replace(/\/+$/, '') || '/';
  if (path === SITE_HOME_PATH) return 'site';
  if (!HOME_PATHS.has(path)) return 'app';
  if (AUTH_HASH.test(String(location?.hash || ''))) return 'app';
  for (const key of new URLSearchParams(String(location?.search || '')).keys()) {
    if (!NEUTRAL_PARAM.test(key)) return 'app';
  }
  return 'site';
}

/**
 * The app opened at the website's home address (a sign-in return, a shared post or Reel link):
 * the address becomes /app, keeping its query and hash for whatever still reads them.
 */
export function moveOffHomePath() {
  if (typeof window === 'undefined' || !HOME_PATHS.has(window.location.pathname)) return;
  const { search, hash } = window.location;
  window.history.replaceState(window.history.state, '', `${APP_PATH}${search}${hash}`);
}

const NAVIGATE_EVENT = 'caspian:navigate';

/** Moves between the website and the app without reloading the page. */
export function navigate(path) {
  if (typeof window === 'undefined') return;
  if (window.location.pathname !== path || window.location.search || window.location.hash) {
    window.history.pushState({}, '', path);
  }
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
  window.scrollTo(0, 0);
}

export const openWebApp = () => navigate(APP_PATH);
export const openWebsite = () => navigate('/');

/** Calls back whenever the address changes (back and forward, or navigate()). */
export function onRouteChange(callback) {
  window.addEventListener('popstate', callback);
  window.addEventListener(NAVIGATE_EVENT, callback);
  return () => {
    window.removeEventListener('popstate', callback);
    window.removeEventListener(NAVIGATE_EVENT, callback);
  };
}

/**
 * For links: a plain click moves in place; a click with a modifier key (new tab, new window) or
 * a middle click is left to the browser.
 */
export function inPlace(event, go) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  go();
}
