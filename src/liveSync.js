// Live chats on phones. Android WebView pauses timers and can drop the Realtime connection while the
// app is in the background or the phone sleeps, without always noticing. useLiveResume tells an open
// chat the moment the app is back, so it syncs at once and, after a pause, rebuilds its live channels;
// ACTIVE_SYNC_MS is how often an open chat on screen checks for what live updates missed.
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';

/** While a chat is open and on screen, it checks this often for new messages, votes and reactions. */
export const ACTIVE_SYNC_MS = 3000;

/** How many of the newest messages on screen that check looks at for votes, reactions, edits and deletes. */
export const RECENT_SYNC_COUNT = 30;

// Hidden at least this long, channels are rebuilt; this long, the connection is opened afresh too.
const REBUILD_AFTER_HIDDEN_MS = 5000;
const RECONNECT_AFTER_HIDDEN_MS = 30000;
// Focus, visibility and resume often fire together; one sync (and one rebuild) covers them.
const MIN_GAP_MS = 1500;

// A connection that dropped keeps waiting out its retry delay (up to 10 s), and one left over from
// before the phone slept or the network changed can look open while it is dead. This closes it and
// opens a new one at once, shared by every chat that asks at the same moment.
let reconnecting = null;
function reconnectRealtime(realtime) {
  if (!reconnecting) {
    reconnecting = Promise.resolve()
      .then(() => realtime.disconnect())
      .catch(() => { /* already closed */ })
      .then(() => {
        try { realtime.connect(); } catch { /* the next subscribe connects */ }
      })
      .finally(() => { reconnecting = null; });
  }
  return reconnecting;
}

/**
 * Calls onWake() when the app is back: shown again, the window focused, the network back, or the
 * Android app resumed. Returns a number that goes up when live channels should be rebuilt (back after
 * a pause, back online, resumed, or the live connection closed), for the effects that own them to
 * list as a dependency. Pass supabase to also reopen its live connection when it may be dead.
 */
export function useLiveResume(onWake, supabase = null) {
  const [resumeKey, setResumeKey] = useState(0);
  const wakeRef = useRef(onWake);
  useEffect(() => { wakeRef.current = onWake; });

  useEffect(() => {
    let hiddenAt = document.visibilityState === 'visible' ? 0 : Date.now();
    let lastWake = 0;
    let lastRebuild = 0;
    let active = true;
    const rebuild = () => { if (active) setResumeKey((key) => key + 1); };
    // rebuildWanted: channels should be joined again; fresh: the connection itself may be dead.
    const wake = (rebuildWanted, fresh = false) => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      const realtime = supabase?.realtime;
      const state = realtime?.connectionState?.();
      const reconnect = Boolean(realtime) && (fresh || (state !== 'open' && state !== 'connecting'));
      if ((rebuildWanted || reconnect) && now - lastRebuild >= MIN_GAP_MS) {
        lastRebuild = now;
        if (reconnect) void reconnectRealtime(realtime).then(rebuild);
        else rebuild();
      }
      if (now - lastWake < MIN_GAP_MS) return;
      lastWake = now;
      wakeRef.current?.();
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') {
        hiddenAt = Date.now();
        return;
      }
      const away = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      wake(away >= REBUILD_AFTER_HIDDEN_MS, away >= RECONNECT_AFTER_HIDDEN_MS);
    };
    const onFocus = () => wake(false);
    const onOnline = () => wake(true, true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    const resume = Capacitor.isNativePlatform() ? CapApp.addListener('resume', () => wake(true, true)) : null;
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      void resume?.then((handle) => handle.remove());
    };
  }, [supabase]);

  return resumeKey;
}
