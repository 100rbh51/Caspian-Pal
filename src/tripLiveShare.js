// Live location sharing with trip companions: the GPS side. One manager for the whole app, so
// sharing keeps going while you move around the app. It stops when you turn it off, leave the
// trip, the trip finishes or you log out.
//
// It runs while Caspian Pal is open: the GPS is let go when the app goes to the background and
// picked up again when it comes back (companions then see "Last seen 5 min ago"). There is one GPS
// watch however many trips you share in, and a point goes to the server at most every 10 seconds,
// and only after moving 15 m (or once a minute when standing still), to save battery.
//
// The trips this phone shares in are remembered on the phone, so sharing picks up again when the
// app is reopened, and another phone signed in to the same account does not start sharing too.
import { Capacitor } from '@capacitor/core';
import { LIVE_HEARTBEAT_MS, LIVE_MIN_INTERVAL_MS, LIVE_MIN_MOVE_M, metresBetween, shouldSendPoint } from './tripLive';
import { LOCATION_ERRORS } from './richMessages';
import { isNetworkError } from './userMessages';

const SHARING_KEY = 'cp-live-share:';
const STOPS_KEY = 'cp-live-stop:';
const FIX_REUSE_MS = 15_000;
const BEAT_MS = 15_000;

const shares = new Map();
const listeners = new Set();
let snapshot = {};
let session = null;
let watcher = null;
let watchToken = 0;
let beatTimer = 0;
let deferTimer = 0;
let lastFix = null;
let clockOffset = 0;
let visibilityBound = false;

const publish = () => {
  snapshot = Object.fromEntries([...shares].map(([tripId, entry]) => [tripId, {
    status: entry.status, error: entry.error, sentAt: entry.sentAt, point: entry.point
  }]));
  listeners.forEach((listener) => listener());
};

/** For useSyncExternalStore: { [tripId]: { status: 'starting' | 'on' | 'error', error, sentAt, point } }. */
export const subscribeLiveShare = (listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const getLiveShareSnapshot = () => snapshot;

/** The server's clock, as learned from the last point it stored (so "8s ago" is right on a phone whose clock is off). */
export const serverNow = () => Date.now() + clockOffset;

const newEntry = () => ({ status: 'starting', error: '', sentAt: 0, point: null, lastSent: null, inflight: null });
const isSharing = (entry) => entry.status === 'starting' || entry.status === 'on';
const sharingTrips = () => [...shares].filter(([, entry]) => isSharing(entry)).map(([tripId]) => tripId);
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

const readList = (key) => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
};
const writeList = (key, list) => {
  try {
    if (list.length) localStorage.setItem(key, JSON.stringify([...new Set(list)]));
    else localStorage.removeItem(key);
  } catch {
    // Private browsing: sharing still works, it just is not picked up again after a restart.
  }
};
const saveSharing = () => {
  if (session?.userId) writeList(`${SHARING_KEY}${session.userId}`, sharingTrips());
};

// ---------- The GPS ----------

const fixOf = (position) => ({
  lat: position.coords.latitude,
  lng: position.coords.longitude,
  accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
  at: Date.now()
});

// 1 permission, 2 unavailable, 3 timeout, as the browser numbers them. The phone plugin sends text.
const errorCode = (error) => {
  if (typeof error?.code === 'number') return error.code;
  const text = String(error?.message || error || '').toLowerCase();
  if (/denied|permission|not authori[sz]ed/.test(text)) return 1;
  if (/time ?out|timed out/.test(text)) return 3;
  return 2;
};
const locationError = (code) => new Error(LOCATION_ERRORS[code] || LOCATION_ERRORS[2]);

async function openWatch(onFix, onFail, prompt) {
  if (Capacitor.isNativePlatform()) {
    const { Geolocation } = await import('@capacitor/geolocation');
    const granted = (state) => state && (state.location === 'granted' || state.coarseLocation === 'granted');
    let permission = await Geolocation.checkPermissions().catch(() => null);
    if (!granted(permission)) {
      if (!prompt) throw locationError(1);
      permission = await Geolocation.requestPermissions({ permissions: ['location', 'coarseLocation'] }).catch(() => null);
      if (!granted(permission)) throw locationError(1);
    }
    const id = await Geolocation.watchPosition({
      enableHighAccuracy: true, timeout: 20_000, maximumAge: 5_000, interval: LIVE_MIN_INTERVAL_MS, minimumUpdateInterval: 5_000
    }, (position, error) => {
      if (error) onFail(error);
      else if (position) onFix(fixOf(position));
    });
    return {
      stop: () => { void Geolocation.clearWatch({ id }).catch(() => undefined); },
      once: () => Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 15_000, maximumAge: FIX_REUSE_MS }).then(fixOf)
    };
  }
  const geo = typeof navigator !== 'undefined' ? navigator.geolocation : null;
  if (!geo) throw new Error('This device cannot share its location.');
  if (!prompt && navigator.permissions?.query) {
    const state = await navigator.permissions.query({ name: 'geolocation' }).then((result) => result.state, () => '');
    if (state && state !== 'granted') throw locationError(1);
  }
  const options = { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 };
  const id = geo.watchPosition((position) => onFix(fixOf(position)), onFail, options);
  return {
    stop: () => geo.clearWatch(id),
    once: () => new Promise((resolve, reject) => {
      geo.getCurrentPosition((position) => resolve(fixOf(position)), reject, { ...options, maximumAge: FIX_REUSE_MS });
    })
  };
}

function releaseWatch() {
  watchToken += 1;
  if (watcher) watcher.stop();
  watcher = null;
  if (beatTimer) window.clearInterval(beatTimer);
  if (deferTimer) window.clearTimeout(deferTimer);
  beatTimer = 0;
  deferTimer = 0;
  lastFix = null;
}

async function ensureWatching(prompt = false) {
  if (watcher || !sharingTrips().length || hidden()) return;
  watchToken += 1;
  const token = watchToken;
  let opened = null;
  try {
    opened = await openWatch(onFix, onWatchError, prompt);
  } catch (error) {
    if (token === watchToken) await failAll(error?.message || LOCATION_ERRORS[2]);
    return;
  }
  if (token !== watchToken || !sharingTrips().length || hidden()) {
    opened.stop();
    return;
  }
  watcher = opened;
  beatTimer = window.setInterval(beat, BEAT_MS);
}

/** A fresh point for a trip that just started sharing, without waiting for the GPS to move. */
function pointNow() {
  if (lastFix && Date.now() - lastFix.at < FIX_REUSE_MS) onFix({ ...lastFix });
  else watcher?.once().then(onFix, () => undefined);
}

// Standing still: the GPS may go quiet, so once a minute ask for a point to stay "Live".
function beat() {
  const now = Date.now();
  const due = sharingTrips().some((tripId) => {
    const entry = shares.get(tripId);
    return !entry.inflight && (!entry.lastSent || now - entry.lastSent.at >= LIVE_HEARTBEAT_MS);
  });
  if (due) pointNow();
}

function onFix(fix) {
  if (!session || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) return;
  lastFix = fix;
  const now = Date.now();
  let wait = Infinity;
  for (const tripId of sharingTrips()) {
    const entry = shares.get(tripId);
    if (entry.inflight) continue;
    if (shouldSendPoint(entry.lastSent, fix, now)) void send(tripId, entry, fix);
    else if (entry.lastSent && metresBetween(entry.lastSent, fix) >= LIVE_MIN_MOVE_M) wait = Math.min(wait, entry.lastSent.at + LIVE_MIN_INTERVAL_MS - now);
  }
  // Moved too soon after the last point: send the newest one when the 10 seconds are up, even if
  // the GPS says nothing more by then (a browser only reports changes).
  if (Number.isFinite(wait) && !deferTimer) {
    deferTimer = window.setTimeout(() => {
      deferTimer = 0;
      if (lastFix) onFix({ ...lastFix });
    }, Math.max(250, wait + 50));
  }
}

function onWatchError(error) {
  const code = errorCode(error);
  if (code === 1) {
    void failAll(LOCATION_ERRORS[1]);
    return;
  }
  // Out of signal for a moment: keep watching, and say so.
  for (const tripId of sharingTrips()) shares.get(tripId).error = LOCATION_ERRORS[code];
  publish();
}

// ---------- The server ----------

async function send(tripId, entry, fix) {
  const previous = entry.lastSent;
  entry.lastSent = { lat: fix.lat, lng: fix.lng, at: Date.now() };
  const client = session.client;
  entry.inflight = Promise.resolve(client.rpc('upsert_trip_live_location', {
    p_trip_id: tripId, p_lat: fix.lat, p_lng: fix.lng, p_accuracy: fix.accuracy
  })).catch((error) => ({ data: null, error }));
  const { data, error } = await entry.inflight;
  entry.inflight = null;
  if (shares.get(tripId) !== entry) return;
  if (error) {
    const ends = error.code === '42501' || (error.code === '22023' && /finished/i.test(error.message || ''));
    if (ends) {
      await endShare(tripId, error.message || 'Live location is off for this trip.');
      return;
    }
    entry.lastSent = previous;
    entry.error = isNetworkError(error)
      ? 'No connection right now. Your pin updates again when you are back online.'
      : error.code === '22023' && error.message ? error.message : 'Could not update your location. Trying again soon.';
    publish();
    return;
  }
  const row = Array.isArray(data) ? data[0] : data;
  const stored = Date.parse(row?.updated_at || '');
  // A write the server skipped returns the earlier point, so only a match tells the clock.
  if (Number.isFinite(stored) && row?.lat === fix.lat && row?.lng === fix.lng) clockOffset = stored - Date.now();
  entry.status = 'on';
  entry.error = '';
  entry.sentAt = Number.isFinite(stored) ? stored : serverNow();
  entry.point = { lat: Number(row?.lat ?? fix.lat), lng: Number(row?.lng ?? fix.lng), at: entry.sentAt };
  publish();
}

async function serverStop(client, userId, tripId) {
  const { error } = await Promise.resolve(client.rpc('stop_trip_live_location', { p_trip_id: tripId }))
    .catch((failure) => ({ error: failure }));
  // Offline: try again the next time the app opens, so a stale pin does not linger.
  if (error && userId) writeList(`${STOPS_KEY}${userId}`, [...readList(`${STOPS_KEY}${userId}`), tripId]);
  return { error: error || null };
}

async function endShare(tripId, message) {
  const entry = shares.get(tripId);
  if (!entry) return;
  entry.status = 'error';
  entry.error = message;
  entry.point = null;
  saveSharing();
  publish();
  if (!sharingTrips().length) releaseWatch();
  if (session) await serverStop(session.client, session.userId, tripId);
}

async function failAll(message) {
  const trips = sharingTrips();
  releaseWatch();
  await Promise.all(trips.map((tripId) => endShare(tripId, message)));
}

function bind(client, userId) {
  if (session && session.userId !== userId) {
    shares.clear();
    releaseWatch();
    publish();
  }
  session = { client, userId };
  if (!visibilityBound && typeof document !== 'undefined') {
    visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (hidden()) releaseWatch();
      else void ensureWatching(false);
    });
  }
}

// ---------- What the app calls ----------

/** Turns sharing on for a trip (asks for location permission if needed). */
export async function startLiveShare(client, userId, tripId) {
  if (!client || !userId || !tripId) return;
  bind(client, userId);
  const existing = shares.get(tripId);
  if (existing && isSharing(existing)) return;
  shares.set(tripId, newEntry());
  saveSharing();
  publish();
  if (watcher) pointNow();
  else await ensureWatching(true);
}

/** Turns sharing off for a trip and clears the point on the server. Returns { error }. */
export async function stopLiveShare(client, tripId, { server = true } = {}) {
  const entry = shares.get(tripId);
  shares.delete(tripId);
  saveSharing();
  publish();
  if (!sharingTrips().length) releaseWatch();
  if (entry?.inflight) await entry.inflight;
  const db = client || session?.client;
  if (!server || !db) return { error: null };
  return serverStop(db, session?.userId, tripId);
}

/** After sign-in or app start: carries on sharing in the trips this phone was sharing in. */
export async function resumeLiveShares(client, userId) {
  if (!client || !userId) return;
  bind(client, userId);
  const pendingStops = readList(`${STOPS_KEY}${userId}`);
  if (pendingStops.length) {
    writeList(`${STOPS_KEY}${userId}`, []);
    await Promise.all(pendingStops.map((tripId) => serverStop(client, userId, tripId)));
  }
  const saved = readList(`${SHARING_KEY}${userId}`).filter((tripId) => !shares.has(tripId));
  if (!saved.length) return;
  const { data, error } = await client.from('trip_live_locations').select('trip_id')
    .eq('user_id', userId).eq('is_sharing', true).in('trip_id', saved);
  if (error || session?.userId !== userId) return;
  (data || []).forEach((row) => { if (!shares.has(row.trip_id)) shares.set(row.trip_id, newEntry()); });
  saveSharing();
  publish();
  await ensureWatching(false);
}

/** Logging out: stops sharing everywhere on this phone before the session ends. */
export async function stopAllLiveShares(client) {
  const trips = [...shares.keys()];
  const userId = session?.userId;
  const db = client || session?.client;
  shares.clear();
  releaseWatch();
  publish();
  if (userId) writeList(`${SHARING_KEY}${userId}`, []);
  if (db) await Promise.all(trips.map((tripId) => serverStop(db, userId, tripId)));
  session = null;
}
