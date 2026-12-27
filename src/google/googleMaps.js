// Google Places and Google Maps, used only when the build has VITE_GOOGLE_MAPS_API_KEY. Without a
// key, or if Google rejects it, the app keeps its own search and OpenStreetMap maps.
export const GOOGLE_KEY = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

let failed = false;
let loading = null;
const listeners = new Set();

export const googleEnabled = () => Boolean(GOOGLE_KEY) && !failed;
export const onGoogleFailure = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const fail = () => {
  failed = true;
  listeners.forEach((listener) => listener());
};

/** Loads the Maps JavaScript API once. */
export function loadGoogle() {
  if (window.google?.maps?.importLibrary) return Promise.resolve(window.google);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const giveUp = () => { fail(); reject(new Error('Google Maps could not load.')); };
    window.gm_authFailure = giveUp;
    window.__cpGoogleReady = () => resolve(window.google);
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_KEY)}&loading=async&libraries=places&region=IN&language=en&callback=__cpGoogleReady`;
    script.async = true;
    script.onerror = () => { loading = null; reject(new Error('Google Maps could not load.')); };
    document.head.appendChild(script);
  });
  return loading;
}

// One session covers the typing and the place finally picked.
let session = null;

export async function searchGoogle(term) {
  const google = await loadGoogle();
  const { AutocompleteSuggestion, AutocompleteSessionToken } = await google.maps.importLibrary('places');
  session ||= new AutocompleteSessionToken();
  const { suggestions = [] } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({ input: term, includedRegionCodes: ['in'], sessionToken: session });
  return suggestions.flatMap(({ placePrediction: prediction }) => (prediction ? [{
    place_name: String(prediction.mainText?.text || prediction.text?.text || '').slice(0, 120),
    line: String(prediction.secondaryText?.text || '').replace(/,\s*India$/, ''),
    country: 'India', district: '', state: '', lat: null, lng: null, source: 'map', provider: 'google', prediction
  }] : []));
}

/** The picked suggestion with its point, district and state. */
export async function resolveGoogle(row) {
  const place = row.prediction.toPlace();
  await place.fetchFields({ fields: ['location', 'addressComponents'] });
  session = null;
  const part = (type) => place.addressComponents?.find((item) => item.types?.includes(type))?.longText || '';
  return {
    ...row,
    prediction: undefined,
    lat: Number(place.location.lat().toFixed(5)),
    lng: Number(place.location.lng().toFixed(5)),
    district: (part('administrative_area_level_3') || part('administrative_area_level_2')).replace(/\s+(district|division)$/i, ''),
    state: part('administrative_area_level_1')
  };
}
