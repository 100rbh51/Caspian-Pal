// Hands a link to the phone's own share menu. In the Android app that is the native share sheet
// (the Capacitor Share plugin, loaded only there); in a browser it is the Web Share API, where the
// browser has one.
import { Capacitor } from '@capacitor/core';

export const isNativeApp = () => Capacitor.isNativePlatform();
export const hasWebShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/**
 * Opens the device share menu. Resolves to 'shared', 'cancelled' (the person closed the menu) or
 * 'unavailable' (no share menu here); rejects only when sharing itself failed.
 * `url` must be an https link; the Android plugin refuses anything else.
 */
export async function shareWithDevice({ title, text, url, dialogTitle = 'Share' }) {
  if (isNativeApp()) {
    const { Share } = await import('@capacitor/share');
    try {
      await Share.share({ title, text, url, dialogTitle });
      return 'shared';
    } catch (error) {
      if (/cancel/i.test(String(error?.message || error || ''))) return 'cancelled';
      throw error;
    }
  }
  if (!hasWebShare()) return 'unavailable';
  try {
    await navigator.share({ title, text, url });
    return 'shared';
  } catch (error) {
    if (error?.name === 'AbortError') return 'cancelled';
    throw error;
  }
}

/** A mailto: link with the subject and body filled in; the mail app opens with no recipient. */
export const emailShareHref = ({ subject, body }) => `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
