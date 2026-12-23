// Server push on Android (Firebase Cloud Messaging): new messages in direct messages, group chats
// and travel communities reach the phone while the app is in the background or closed.
//
// After sign-in the app asks for the notification permission (once, shared with its own alerts in
// systemNotifications.js), registers with FCM and saves this phone's token for the account through
// caspian_register_push_token, together with the chats muted on this phone and whether its alerts
// are silent (supabase/migrations/20261231050000_push_notifications.sql). The send-push Edge
// Function sends the pushes. Signing out deletes the token on the server and on the phone.
//
// Android shows a push only while the app is in the background or closed. In the foreground the
// push comes to the app instead (capacitor.config.json sets no presentationOptions), so nothing
// doubles the app's own banner, and nothing shows for the chat already open.
import { useEffect, useMemo, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { prepareSystemNotifications } from './systemNotifications';

// Set by vite.config.js: true only when android/app/google-services.json was there at build time,
// the file Gradle needs to set up Firebase. Without Firebase, register() crashes the app, so
// nothing below touches the plugin. VITE_FCM_ENABLED=false in .env turns push off anyway.
export const PUSH_CONFIGURED = typeof __FCM_ENABLED__ === 'boolean' && __FCM_ENABLED__;

const TOKEN_KEY = 'caspian.push.token';
const REMOVE_TIMEOUT_MS = 4000;
// Lets the first screen settle before Android's permission question.
const START_DELAY_MS = 1500;
// A push that reached this phone within this time shows that server push works here.
const DELIVERY_PROOF_MS = 14 * 24 * 60 * 60 * 1000;

export const pushAvailable = () => (
  PUSH_CONFIGURED && Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('PushNotifications')
);

const state = {
  supabase: null,
  userId: '',
  token: '',
  mutedChats: [],
  silent: false,
  savedKey: '',
  // A push from the server has reached this phone (user_push_tokens.last_push_at).
  delivered: false
};

const readStoredToken = () => {
  try { return window.localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
};
const storeToken = (token) => {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable */ }
};

let saving = null;
let saveAgain = false;
// Saves the token with this phone's muted chats and sound setting; skips a save identical to the last.
function saveToken() {
  const { supabase, userId, token } = state;
  if (!supabase || !userId || !token) return Promise.resolve();
  if (saving) {
    saveAgain = true;
    return saving;
  }
  const mutedChats = [...state.mutedChats].sort();
  const key = JSON.stringify([userId, token, mutedChats, state.silent]);
  if (key === state.savedKey) return Promise.resolve();
  saving = (async () => {
    const { data, error } = await supabase.rpc('caspian_register_push_token', {
      p_token: token,
      p_platform: 'android',
      p_muted_chats: mutedChats,
      p_silent: state.silent
    });
    if (error) {
      console.warn('Push notifications could not be switched on for this phone:', error.message);
      return;
    }
    if (state.userId !== userId || state.token !== token) return;
    state.savedKey = key;
    const lastPushAt = data ? Date.parse(data) : NaN;
    state.delivered = state.delivered || (Number.isFinite(lastPushAt) && Date.now() - lastPushAt < DELIVERY_PROOF_MS);
  })().finally(() => {
    saving = null;
    if (saveAgain) {
      saveAgain = false;
      void saveToken();
    }
  });
  return saving;
}

/**
 * Registers this phone for pushes to `userId` and listens for taps. Returns a function that stops
 * listening (the registration stays, so pushes keep arriving while the app is closed).
 */
export async function startPushNotifications({ supabase, userId, mutedChats = [], silent = false, onOpen, onReceive, isActive = () => true }) {
  if (!pushAvailable() || !userId) return () => {};
  if (state.userId !== userId) {
    state.savedKey = '';
    state.delivered = false;
  }
  Object.assign(state, { supabase, userId, mutedChats: [...mutedChats], silent: Boolean(silent) });

  let stopped = false;
  const handles = [];
  const stop = () => {
    stopped = true;
    handles.splice(0).forEach((handle) => { void handle?.remove?.(); });
  };
  const gone = () => stopped || !isActive() || state.userId !== userId;
  try {
    handles.push(await PushNotifications.addListener('registration', ({ value }) => {
      if (!value || state.userId !== userId) return;
      if (value !== state.token) state.savedKey = '';
      state.token = value;
      storeToken(value);
      void saveToken();
    }));
    handles.push(await PushNotifications.addListener('registrationError', (error) => {
      console.warn('This phone could not register for push notifications:', error?.error || error);
    }));
    // A tap on a push, also one that started the app (the plugin keeps it until this listener).
    handles.push(await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      if (state.userId === userId) state.delivered = true;
      onOpen?.(action?.notification?.data || {});
    }));
    // A push that arrived while the app was open (Android did not show it).
    handles.push(await PushNotifications.addListener('pushNotificationReceived', (notification) => {
      if (state.userId === userId) state.delivered = true;
      onReceive?.(notification || {});
    }));
    if (gone()) return stop;
    await new Promise((resolve) => { window.setTimeout(resolve, START_DELAY_MS); });
    if (gone()) return stop;
    // Asks for the permission once (Android 13+); the same permission covers pushes.
    const granted = await prepareSystemNotifications();
    if (granted && !gone()) await PushNotifications.register();
  } catch (error) {
    console.warn('Push notifications are not available:', error);
  }
  return stop;
}

/** The chats muted on this phone and its Message sound setting changed: tell the server. */
export function updatePushPrefs({ mutedChats = [], silent = false }) {
  if (!pushAvailable()) return;
  state.mutedChats = [...mutedChats];
  state.silent = Boolean(silent);
  void saveToken();
}

/** Server push has reached this phone at least once, so it covers alerts while the app is away. */
export const pushReachesThisPhone = () => pushAvailable() && state.delivered && Boolean(state.token);

/** Removes a chat's push from the status bar (pushes are tagged with their chat key). */
export function clearPushNotification(chatKey) {
  if (!chatKey || !pushAvailable()) return;
  void PushNotifications.removeDeliveredNotifications({
    // Firebase shows a push as notification 0 under its tag.
    notifications: [{ id: 0, tag: chatKey, title: '', body: '', data: {} }]
  }).catch(() => undefined);
}

/**
 * The session on this phone ended (signed out here or elsewhere, or expired): forget the token and
 * delete it at FCM, so any copy left on the server stops working and is cleaned up on the next send.
 */
export function forgetPushRegistration() {
  if (!pushAvailable()) return;
  const hadToken = state.token || readStoredToken();
  Object.assign(state, { supabase: null, userId: '', token: '', savedKey: '', delivered: false, mutedChats: [] });
  storeToken('');
  if (hadToken) void PushNotifications.unregister().catch(() => undefined);
}

/** Signing out: delete this phone's token on the server while the session still works, then forget it. */
export async function removePushRegistration(supabase) {
  if (!pushAvailable()) return;
  const token = state.token || readStoredToken();
  if (token && supabase) {
    const removal = supabase.from('user_push_tokens').delete().eq('token', token);
    const timeout = new Promise((resolve) => { window.setTimeout(() => resolve({ error: { message: 'timed out' } }), REMOVE_TIMEOUT_MS); });
    const { error } = await Promise.race([removal, timeout]);
    if (error) console.warn('This phone could not be removed from push notifications:', error.message);
  }
  forgetPushRegistration();
}

/**
 * Pushes for the signed-in account (Android app only). onOpen(data) runs for a tapped push and
 * onReceive(notification) for one that arrived while the app was open.
 */
export function usePushNotifications({ supabase, userId, mutedChats, silent = false, onOpen, onReceive }) {
  const handlersRef = useRef({ onOpen, onReceive });
  useEffect(() => { handlersRef.current = { onOpen, onReceive }; });
  const muted = useMemo(() => [...(mutedChats || [])].sort(), [mutedChats]);
  const prefsRef = useRef({ muted, silent });
  useEffect(() => { prefsRef.current = { muted, silent }; });

  useEffect(() => {
    if (!userId || !pushAvailable()) return undefined;
    let stop = () => {};
    let cancelled = false;
    void startPushNotifications({
      supabase,
      userId,
      mutedChats: prefsRef.current.muted,
      silent: prefsRef.current.silent,
      onOpen: (data) => handlersRef.current.onOpen?.(data),
      onReceive: (notification) => handlersRef.current.onReceive?.(notification),
      isActive: () => !cancelled
    }).then((stopListening) => {
      if (cancelled) stopListening();
      else stop = stopListening;
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [supabase, userId]);

  useEffect(() => {
    if (userId) updatePushPrefs({ mutedChats: muted, silent });
  }, [muted, silent, userId]);
}
