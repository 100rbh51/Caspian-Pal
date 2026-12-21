// Background loads (waking up, reconnecting, live updates) often run a moment before the network or
// the sign-in is usable again. They should not show errors: they wait a little and try again.
//
// Supabase already retries a read that can't reach the server three times (after 1, 2 and 4 s)
// before reporting it, so one failed attempt usually means several seconds without a connection.

// Pauses between quiet retries. After the last one, reconnecting or returning to the app retries.
export const RETRY_DELAYS_MS = [1000, 2000, 5000, 10000, 20000, 30000];
// A screen with nothing on it yet swaps its loading rows for a "still connecting" note when the
// device is offline, when an attempt failed after this long, or after this many quick failures.
export const SLOW_ATTEMPT_MS = 3000;
export const QUICK_RETRIES = 2;
// "online" fires as soon as a network is picked, often just before requests get through
// (Wi-Fi hand-off, DNS), so refreshes triggered by it wait this long.
export const NETWORK_SETTLE_MS = 1000;

/**
 * True when a load can go out now: the device has a network and Supabase has a usable sign-in.
 * Right after waking up the token may still be refreshing; a query sent then goes out without it
 * and comes back empty instead of failing. Offline nothing is sent, since it could only fail after
 * the retries above; reconnecting starts the load again.
 */
export async function readyToLoad(supabase) {
  if (navigator.onLine === false) return false;
  try {
    const { data } = await supabase.auth.getSession();
    return Boolean(data?.session);
  } catch {
    return false;
  }
}

/** The error for "can't load yet" (offline, or the sign-in is still refreshing); shown as offline. */
export function notReadyError() {
  return Object.assign(new Error('Offline, or the sign-in is still being refreshed.'), { notReady: true });
}

/** Whether a screen with nothing on it should say it is still connecting instead of loading. */
export function showWaiting(pacer, attemptStartedAt) {
  return navigator.onLine === false
    || pacer.attempt >= QUICK_RETRIES
    || Date.now() - attemptStartedAt >= SLOW_ATTEMPT_MS;
}

/**
 * Paces quiet retries for one load. failed(run) schedules `run` after the next pause (skipped while
 * offline or in the background, where reconnecting or returning to the app takes over);
 * succeeded() resets it. `attempt` is how many retries have been scheduled since the last success.
 */
export function createRetryPacer() {
  let timer = 0;
  let attempt = 0;
  let pending = false;
  return {
    get attempt() { return attempt; },
    get pending() { return pending; },
    succeeded() {
      window.clearTimeout(timer);
      attempt = 0;
      pending = false;
    },
    failed(run) {
      pending = true;
      window.clearTimeout(timer);
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay === undefined) return;
      attempt += 1;
      timer = window.setTimeout(() => {
        if (navigator.onLine === false || document.visibilityState !== 'visible') return;
        run();
      }, delay);
    },
    cancel() {
      window.clearTimeout(timer);
    }
  };
}
