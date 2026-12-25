// DigiLocker ID check (API Setu), ready to switch on once Caspian Pal's DigiLocker access is approved.
//
// Switched on by two build settings in .env:
//   VITE_DIGILOCKER_CLIENT_ID     the client ID API Setu issues
//   VITE_DIGILOCKER_REDIRECT_URI  the callback registered with API Setu: me.caspianpal.app://digilocker-callback
//                                 for the Android app, or an https page on caspianpal.me for the web
//   VITE_DIGILOCKER_AUTHORIZE_URL optional, defaults to DigiLocker's OAuth 2 authorize page
//
// The flow: the app opens DigiLocker with a one-time state and a PKCE challenge, the member signs in
// and agrees to share their ID, and DigiLocker sends them back with a code. The app hands that code
// to the digilocker-verify server function, which holds the client secret, swaps the code for the
// member's verified details and marks the profile verified. Until both settings are present the
// app says so plainly and the government ID and selfie check stays the way to verify.
import { Capacitor } from '@capacitor/core';

export const DIGILOCKER_NATIVE_CALLBACK = 'me.caspianpal.app://digilocker-callback';
const DEFAULT_AUTHORIZE_URL = 'https://digilocker.meripehchaan.gov.in/public/oauth2/1/authorize';
const PENDING_KEY = 'caspian:digilocker-pending';
const PENDING_MAX_AGE_MS = 15 * 60 * 1000;

const env = (typeof import.meta !== 'undefined' && import.meta.env) || {};

export const DIGILOCKER_CONFIG = Object.freeze({
  clientId: String(env.VITE_DIGILOCKER_CLIENT_ID || '').trim(),
  redirectUri: String(env.VITE_DIGILOCKER_REDIRECT_URI || '').trim(),
  authorizeUrl: String(env.VITE_DIGILOCKER_AUTHORIZE_URL || DEFAULT_AUTHORIZE_URL).trim()
});

const validRedirect = (value) => value.startsWith(`${DIGILOCKER_NATIVE_CALLBACK}`) || /^https:\/\/[^\s]+$/.test(value);

/** True once the client ID and a usable callback are set for this build. */
export const digilockerReady = (config = DIGILOCKER_CONFIG) => Boolean(
  config.clientId && validRedirect(config.redirectUri) && /^https:\/\//.test(config.authorizeUrl)
);

const base64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomToken = (size) => base64Url(crypto.getRandomValues(new Uint8Array(size)));

/** The DigiLocker sign-in address, with a fresh state and PKCE (S256) pair. */
export async function buildDigilockerRequest(config = DIGILOCKER_CONFIG) {
  const state = randomToken(16);
  const verifier = randomToken(48);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const url = new URL(config.authorizeUrl);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', base64Url(new Uint8Array(digest)));
  url.searchParams.set('code_challenge_method', 'S256');
  return { url: url.toString(), state, verifier };
}

const readPending = () => {
  try {
    return JSON.parse(window.localStorage.getItem(PENDING_KEY) || 'null');
  } catch {
    return null;
  }
};

/** Opens DigiLocker. On the phone it opens in the in-app browser, on the web in this tab. */
export async function startDigilocker(userId) {
  if (!digilockerReady()) throw new Error('DigiLocker verification is not switched on yet.');
  const { url, state, verifier } = await buildDigilockerRequest();
  window.localStorage.setItem(PENDING_KEY, JSON.stringify({ state, verifier, userId, at: Date.now() }));
  if (Capacitor.isNativePlatform()) {
    const { Browser } = await import('@capacitor/browser');
    await Browser.open({ url });
  } else {
    window.location.assign(url);
  }
}

/** True when this address is DigiLocker sending the member back to the app. */
export const isDigilockerReturn = (href, config = DIGILOCKER_CONFIG) => {
  if (!href || !config.redirectUri) return false;
  const [base] = config.redirectUri.split('?');
  return href.startsWith(base) && /[?&](code|error)=/.test(href);
};

/**
 * Finishes a DigiLocker return: checks the state, then asks digilocker-verify to swap the code.
 * Resolves to { ok, message } for a toast; never throws.
 */
export async function finishDigilocker(supabase, href, userId) {
  const pending = readPending();
  window.localStorage.removeItem(PENDING_KEY);
  let params;
  try {
    params = new URL(href).searchParams;
  } catch {
    return { ok: false, message: 'That DigiLocker link did not work. Start again from ID verification.' };
  }
  if (params.get('error')) {
    return { ok: false, message: 'DigiLocker sign-in was cancelled. You can verify with your government ID and a selfie instead.' };
  }
  const fresh = pending && Date.now() - Number(pending.at || 0) < PENDING_MAX_AGE_MS;
  if (!fresh || pending.state !== params.get('state') || (userId && pending.userId !== userId)) {
    return { ok: false, message: 'That DigiLocker sign-in expired. Start again from ID verification.' };
  }
  const { data, error } = await supabase.functions.invoke('digilocker-verify', {
    body: { code: params.get('code'), code_verifier: pending.verifier, redirect_uri: DIGILOCKER_CONFIG.redirectUri }
  });
  if (error || !data?.verified) {
    return {
      ok: false,
      message: data?.message || 'Could not finish the DigiLocker check. You can verify with your government ID and a selfie instead.'
    };
  }
  return { ok: true, message: 'Your ID is verified through DigiLocker.' };
}
