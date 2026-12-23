// Hooks for the Reels tab: the member's feed preferences, the daily time limit and whether
// the page is in view (the app in the background pauses every reel).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DEFAULT_PREFS, loadReelPrefs, saveReelPrefs } from './reelsApi';

export function useReelPrefs(userId) {
  const [state, setState] = useState({ userId: '', prefs: DEFAULT_PREFS, ready: false });
  const latest = useRef(DEFAULT_PREFS);

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    void loadReelPrefs(userId).then(({ prefs, error }) => {
      if (cancelled) return;
      if (error) console.warn('Reel preferences could not load:', error.message);
      latest.current = prefs;
      setState({ userId, prefs, ready: true });
    });
    return () => { cancelled = true; };
  }, [userId]);

  // Applies at once and saves in the background. Resolves to the save error, if any.
  const update = useCallback(async (change) => {
    const next = { ...latest.current, ...change, saved: true };
    latest.current = next;
    setState((current) => ({ ...current, prefs: next }));
    if (!userId) return null;
    const { error } = await saveReelPrefs(userId, next);
    if (error) console.warn('Reel preferences could not be saved:', error.message);
    return error;
  }, [userId]);

  const prefs = state.userId === userId ? state.prefs : DEFAULT_PREFS;
  return { prefs, ready: state.userId === userId && state.ready, update };
}

const dayKey = (userId) => {
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return `caspian.reels.watch.${userId}.${day}`;
};
const readSeconds = (key) => {
  try {
    return Number(window.localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
};

// Counts today's watch time on this device. With a limit set, `reached` turns true once it is
// used up; "Keep watching" snoozes the reminder for 15 minutes.
export function useDailyWatch(userId, limitMinutes) {
  const seconds = useRef(0);
  const lastSaved = useRef(0);
  const snoozeUntil = useRef(0);
  const [reached, setReached] = useState(false);

  useEffect(() => {
    if (!userId) return;
    seconds.current = readSeconds(dayKey(userId));
    lastSaved.current = seconds.current;
  }, [userId]);

  const tick = useCallback((delta) => {
    if (!userId || !(delta > 0)) return;
    seconds.current += delta;
    if (seconds.current - lastSaved.current >= 5) {
      lastSaved.current = seconds.current;
      try {
        window.localStorage.setItem(dayKey(userId), String(Math.round(seconds.current)));
      } catch {
        // Storage full or blocked: the limit still works for this session.
      }
    }
    if (limitMinutes > 0 && seconds.current >= limitMinutes * 60 && Date.now() > snoozeUntil.current) setReached(true);
  }, [limitMinutes, userId]);

  const snooze = useCallback(() => {
    snoozeUntil.current = Date.now() + 15 * 60 * 1000;
    setReached(false);
  }, []);

  return { tick, reached: reached && limitMinutes > 0, snooze, minutesToday: () => Math.round(seconds.current / 60) };
}

const subscribeVisibility = (callback) => {
  document.addEventListener('visibilitychange', callback);
  return () => document.removeEventListener('visibilitychange', callback);
};
const pageVisible = () => document.visibilityState !== 'hidden';
export const usePageVisible = () => useSyncExternalStore(subscribeVisibility, pageVisible, () => true);
