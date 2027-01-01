// Turns a failed action into a sentence people can act on.
// Callers log the full technical error to the console; screens only show the friendly part.

const NETWORK_PATTERN = /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_(internet|network|connection|name_not_resolved)|timed? ?out|connection (was )?(lost|reset|refused|closed)/i;
const SERVER_ERROR_NAME = /^(Postgrest|Auth|Storage|Functions)\w*Error$/;
const SQLSTATE_OR_POSTGREST_CODE = /^([0-9A-Z]{5}|PGRST\d+)$/;

export const OFFLINE_REASON = 'Check your internet connection and try again.';
export const OFFLINE_MESSAGE = `You seem to be offline. ${OFFLINE_REASON}`;

/** True when the request never reached the server: no signal, airplane mode, flaky Wi-Fi. */
export function isNetworkError(error) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!error) return false;
  const text = typeof error === 'string' ? error : `${error.name || ''} ${error.message || ''} ${error.details || ''}`;
  return NETWORK_PATTERN.test(text);
}

/** Supabase (database, auth, storage) errors, as opposed to the app's own messages for people. */
function isServerError(error) {
  return Boolean(error) && typeof error === 'object' && (
    SQLSTATE_OR_POSTGREST_CODE.test(String(error.code || ''))
    || SERVER_ERROR_NAME.test(error.name || '')
    || 'details' in error || 'hint' in error || 'statusCode' in error || 'status' in error
  );
}

/** What to say after the first sentence: why it failed, in plain words. */
export function errorReason(error) {
  if (isNetworkError(error)) return OFFLINE_REASON;
  if (!error) return 'Try again.';
  if (typeof error === 'string') return error;
  // Caspian's database functions raise P0001 with messages written for people (e.g. "Trip title must be 3–80 characters.").
  if (error.code === 'P0001' && error.message) return error.message;
  // Server errors and JavaScript runtime errors ("Cannot read properties of undefined") mean nothing to people.
  if (isServerError(error) || error instanceof TypeError || error instanceof ReferenceError
    || error instanceof RangeError || error instanceof SyntaxError) return 'Try again.';
  // The app's own errors (validation, file size, "That username is already taken.") are already meant to be read.
  return error.message || 'Try again.';
}

/** Why the camera or microphone did not start, without the browser's own wording. */
export function deviceError(device, error) {
  if (error?.name === 'NotAllowedError') return `${device} access is off. Allow it in your device settings, then try again.`;
  if (error?.name === 'NotFoundError') return `No ${device.toLowerCase()} was found on this device.`;
  return `The ${device.toLowerCase()} could not start. Another app may be using it.`;
}

/** e.g. userError('Like could not be saved.', error) → "Like could not be saved. Check your internet connection and try again." */
export function userError(firstSentence, error) {
  return `${firstSentence} ${errorReason(error)}`;
}
