// Where the phone is, once: { lat, lng, accuracy }. In the Android app this uses the location plugin
// (and asks for permission the first time); in a browser, the browser's own location. A rough
// position is enough, so it accepts a recent fix and does not wait for full GPS accuracy.
import { Capacitor } from '@capacitor/core';
import { LOCATION_ERRORS, getCurrentLocation } from './richMessages';

export async function getDevicePosition({ timeout = 15_000 } = {}) {
  if (!Capacitor.isNativePlatform()) return getCurrentLocation({ timeout });
  const { Geolocation } = await import('@capacitor/geolocation');
  const granted = (state) => state && (state.location === 'granted' || state.coarseLocation === 'granted');
  let permission = await Geolocation.checkPermissions().catch(() => null);
  if (!granted(permission)) permission = await Geolocation.requestPermissions({ permissions: ['coarseLocation'] }).catch(() => null);
  if (!granted(permission)) throw new Error(LOCATION_ERRORS[1]);
  try {
    const position = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout, maximumAge: 5 * 60_000 });
    return {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: Number.isFinite(position.coords.accuracy) ? Math.round(position.coords.accuracy) : null
    };
  } catch (error) {
    throw new Error(/time ?out/i.test(String(error?.message || '')) ? LOCATION_ERRORS[3] : LOCATION_ERRORS[2]);
  }
}
