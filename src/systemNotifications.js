// Phone notifications (the Android status bar), plus a browser fallback.
//
// In the Android app, alerts go through @capacitor/local-notifications. They are posted by the app
// itself, so they arrive while the app is open, on another tab or in the background, as long as
// Android keeps the app's connection alive. Alerts for an app that Android has stopped need
// server push through Firebase Cloud Messaging: see registerPushNotifications below and
// docs/push-notifications.md.
//
// In a browser, a hidden tab shows a system notification only if this site already has the
// browser's notification permission. The web app never asks for it.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

export const CHANNELS = {
  messages: 'messages',
  quiet: 'messages_quiet',
  activity: 'activity'
};
const ASKED_KEY = 'caspian.notifications.asked';
const WEB_ICON = `${import.meta.env.BASE_URL}icons/icon-192.png`;

const isNativeApp = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications');

/** A stable positive 31-bit id, so a chat's newest alert replaces its previous one. */
export function notificationIdFor(key) {
  let hash = 0;
  for (const char of String(key)) hash = (Math.imul(31, hash) + char.codePointAt(0)) | 0;
  return (hash & 0x7fffffff) || 1;
}

let preparing = null;
/**
 * Creates the Android channels and, the first time only, asks for permission (Android 13+).
 * Safe to call often; does nothing outside the Android app.
 */
export function prepareSystemNotifications() {
  if (!isNativeApp()) return Promise.resolve(false);
  if (!preparing) {
    preparing = (async () => {
      try {
        await Promise.all([
          LocalNotifications.createChannel({ id: CHANNELS.messages, name: 'Messages', description: 'New direct and trip chat messages', importance: 4, visibility: 0, vibration: true }),
          LocalNotifications.createChannel({ id: CHANNELS.quiet, name: 'Messages while the app is open', description: 'Kept in the status bar without a sound', importance: 2, visibility: 0, vibration: false }),
          LocalNotifications.createChannel({ id: CHANNELS.activity, name: 'Trip requests and activity', description: 'Join requests and answers to yours', importance: 4, visibility: 0, vibration: true })
        ]);
        let { display } = await LocalNotifications.checkPermissions();
        if ((display === 'prompt' || display === 'prompt-with-rationale') && !window.localStorage.getItem(ASKED_KEY)) {
          window.localStorage.setItem(ASKED_KEY, '1');
          ({ display } = await LocalNotifications.requestPermissions());
        }
        return display === 'granted';
      } catch (error) {
        console.warn('Phone notifications could not be set up:', error);
        return false;
      }
    })();
  }
  return preparing;
}

const tapHandlers = new Set();
const webNotifications = new Map();
const emitTap = (extra) => tapHandlers.forEach((handler) => handler(extra || {}));

/**
 * Posts a notification now. key identifies what it is about (a chat or a notification row); a newer
 * one with the same key replaces the older. extra comes back to onSystemNotificationTap.
 * Returns 'native', 'web' or '' (nothing shown).
 */
export async function showSystemNotification({ key, title, body, channel = CHANNELS.messages, extra = {} }) {
  if (isNativeApp()) {
    try {
      await prepareSystemNotifications();
      await LocalNotifications.schedule({
        notifications: [{
          id: notificationIdFor(key),
          title,
          body,
          largeBody: body,
          channelId: channel,
          smallIcon: channel === CHANNELS.activity ? 'ic_stat_activity' : 'ic_stat_message',
          iconColor: '#2563EB',
          autoCancel: true,
          extra
        }]
      });
      return 'native';
    } catch (error) {
      console.warn('Phone notification could not be shown:', error);
      return '';
    }
  }
  if (channel === CHANNELS.quiet || document.visibilityState !== 'hidden') return '';
  if (typeof window.Notification !== 'function' || window.Notification.permission !== 'granted') return '';
  try {
    webNotifications.get(key)?.close();
    const notification = new window.Notification(title, { body, tag: key, icon: WEB_ICON });
    notification.onclick = () => {
      window.focus();
      notification.close();
      emitTap(extra);
    };
    webNotifications.set(key, notification);
    return 'web';
  } catch (error) {
    console.warn('Browser notification could not be shown:', error);
    return '';
  }
}

/** Removes a shown notification (for example once its chat is opened). */
export function clearSystemNotification(key) {
  webNotifications.get(key)?.close();
  webNotifications.delete(key);
  if (!isNativeApp()) return;
  void LocalNotifications.removeDeliveredNotifications({
    notifications: [{ id: notificationIdFor(key), title: '', body: '' }]
  }).catch(() => undefined);
}

/**
 * Calls handler(extra) when a notification is tapped. On Android a tap that started the app is
 * kept by the plugin until a listener is added, so it still arrives after sign-in.
 */
export function onSystemNotificationTap(handler) {
  tapHandlers.add(handler);
  let nativeHandle = null;
  if (isNativeApp()) {
    nativeHandle = LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      handler(action?.notification?.extra || {});
    });
  }
  return () => {
    tapHandlers.delete(handler);
    void nativeHandle?.then((handle) => handle.remove());
  };
}

// ---------------------------------------------------------------------------------------------
// Server push (Firebase Cloud Messaging). Off until it is set up; see docs/push-notifications.md.
// It needs all of: android/app/google-services.json, the @capacitor/push-notifications plugin
// (npm install + npx cap sync android) and VITE_FCM_ENABLED=true when building. Without them this
// returns at once, so register() (which crashes the app when Firebase is missing) is never called.
const PushNotifications = registerPlugin('PushNotifications');
const FCM_ENABLED = import.meta.env.VITE_FCM_ENABLED === 'true';

export async function registerPushNotifications({ supabase, userId, onOpen }) {
  if (!FCM_ENABLED || !userId || !Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('PushNotifications')) {
    return () => {};
  }
  const handles = [];
  try {
    await prepareSystemNotifications();
    handles.push(await PushNotifications.addListener('registration', async ({ value }) => {
      const { error } = await supabase.from('device_push_tokens').upsert({
        token: value,
        user_id: userId,
        platform: Capacitor.getPlatform(),
        updated_at: new Date().toISOString()
      }, { onConflict: 'token' });
      if (error) console.warn('Push token could not be saved:', error.message);
    }));
    handles.push(await PushNotifications.addListener('registrationError', (error) => {
      console.warn('Push registration failed:', error?.error || error);
    }));
    // The server sends the same extra fields as the local alerts: { kind: 'chat', chatKey } or
    // { kind: 'notification', id, type, trip_id }.
    handles.push(await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      onOpen?.(action?.notification?.data || {});
    }));
    let { receive } = await PushNotifications.checkPermissions();
    if (receive === 'prompt' || receive === 'prompt-with-rationale') ({ receive } = await PushNotifications.requestPermissions());
    if (receive === 'granted') await PushNotifications.register();
  } catch (error) {
    console.warn('Push notifications are not available:', error);
  }
  return () => handles.forEach((handle) => { void handle?.remove?.(); });
}
