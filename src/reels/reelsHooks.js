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

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const dayKey = (userId, day) => `caspian.reels.watch.${userId}.${day}`;
const readSeconds = (key) => {
  try {
    return Number(window.localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
};
const NOT_REACHED = Object.freeze({ userId: '', limit: 0 });

// Counts today's watch time on this device. With a limit set, `reached` turns true once it is
// used up. A higher limit, or none, lifts the break at once, a new day starts from zero, and
// "Keep watching" snoozes the reminder for 15 minutes.
export function useDailyWatch(userId, limitMinutes) {
  const seconds = useRef(0);
  const lastSaved = useRef(0);
  const day = useRef('');
  const snoozeUntil = useRef(0);
  // Whose limit was used up, and which limit in minutes.
  const [usedUp, setUsedUp] = useState(NOT_REACHED);

  const save = useCallback(() => {
    if (!userId || !day.current) return;
    lastSaved.current = seconds.current;
    try {
      window.localStorage.setItem(dayKey(userId, day.current), String(Math.round(seconds.current)));
    } catch {
      // Storage full or blocked: the limit still works for this session.
    }
  }, [userId]);

  const load = useCallback((date) => {
    day.current = date;
    seconds.current = readSeconds(dayKey(userId, date));
    lastSaved.current = seconds.current;
  }, [userId]);

  useEffect(() => {
    if (!userId) return undefined;
    load(today());
    return () => {
      if (seconds.current > lastSaved.current) save();
    };
  }, [load, save, userId]);

  // After midnight: the old day keeps its last seconds and the new one starts without a break.
  const rollOver = useCallback(() => {
    const date = today();
    if (!userId || date === day.current) return;
    if (seconds.current > lastSaved.current) save();
    load(date);
    snoozeUntil.current = 0;
    setUsedUp(NOT_REACHED);
  }, [load, save, userId]);

  const tick = useCallback((delta) => {
    if (!userId || !(delta > 0)) return;
    rollOver();
    // Another player (the Reels tab, or a Reel opened from Search) may have counted time since.
    const stored = readSeconds(dayKey(userId, day.current));
    if (stored > seconds.current) {
      seconds.current = stored;
      lastSaved.current = stored;
    }
    seconds.current += delta;
    if (seconds.current - lastSaved.current >= 5) save();
    if (limitMinutes > 0 && seconds.current >= limitMinutes * 60 && Date.now() > snoozeUntil.current) {
      setUsedUp((current) => (current.userId === userId && current.limit === limitMinutes ? current : { userId, limit: limitMinutes }));
    }
  }, [limitMinutes, rollOver, save, userId]);

  const snooze = useCallback(() => {
    snoozeUntil.current = Date.now() + 15 * 60 * 1000;
    setUsedUp(NOT_REACHED);
  }, []);

  // Still over when the limit is the same or lower; a higher limit waits for the next tick.
  const reached = usedUp.userId === userId && limitMinutes > 0 && limitMinutes <= usedUp.limit;

  // Nothing plays behind the break, so check for a new day once a minute while it shows.
  useEffect(() => {
    if (!reached) return undefined;
    const timer = window.setInterval(rollOver, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [reached, rollOver]);

  return { tick, reached, snooze, minutesToday: () => Math.round(seconds.current / 60) };
}

const subscribeVisibility = (callback) => {
  document.addEventListener('visibilitychange', callback);
  return () => document.removeEventListener('visibilitychange', callback);
};
const pageVisible = () => document.visibilityState !== 'hidden';
export const usePageVisible = () => useSyncExternalStore(subscribeVisibility, pageVisible, () => true);
