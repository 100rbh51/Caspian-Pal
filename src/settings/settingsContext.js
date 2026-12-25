import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react';

// Everything a Settings page needs: the account, the saved settings and how to change them, and
// how to move between pages. Provided by SettingsScreen.
// Sent (cancelable) on Escape or the phone's back button before Settings steps back a page; an open
// confirmation cancels itself and calls preventDefault().
export const SETTINGS_BACK_EVENT = 'caspian:settings-back';

// Sheets open over a Settings page, the newest last. Back closes only the newest one.
const sheetLayers = [];
/** While active, Back inside Settings calls onBack (for the sheet opened last) instead of leaving the page. */
export function useSettingsLayer(active, onBack) {
  const backRef = useRef(onBack);
  useLayoutEffect(() => { backRef.current = onBack; });
  useEffect(() => {
    if (!active) return undefined;
    const entry = backRef;
    sheetLayers.push(entry);
    const onSettingsBack = (event) => {
      if (sheetLayers.at(-1) !== entry || event.defaultPrevented) return;
      event.preventDefault();
      entry.current?.();
    };
    window.addEventListener(SETTINGS_BACK_EVENT, onSettingsBack);
    return () => {
      window.removeEventListener(SETTINGS_BACK_EVENT, onSettingsBack);
      const index = sheetLayers.lastIndexOf(entry);
      if (index >= 0) sheetLayers.splice(index, 1);
    };
  }, [active]);
}

export const SettingsContext = createContext(null);
export const useSettings = () => useContext(SettingsContext);

export const personName = (person) => person?.full_name || person?.username || 'Traveller';

const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
const dateTimeFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
/** "22 December 2026"; '' for a missing or bad value. */
export const formatDate = (value) => {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? dateFormat.format(time) : '';
};
export const formatDateTime = (value) => {
  const time = typeof value === 'number' ? value : Date.parse(value || '');
  return Number.isFinite(time) ? dateTimeFormat.format(time) : '';
};

/** Saves a JSON file: the share sheet in the Android app, a download in a browser. */
export async function saveJsonFile(fileName, data) {
  const text = JSON.stringify(data, null, 2);
  const file = typeof File === 'function' ? new File([text], fileName, { type: 'application/json' }) : null;
  if (file && window.Capacitor?.isNativePlatform?.() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

export const todayStamp = () => new Date().toISOString().slice(0, 10);

// Who can start a new chat (privacy_settings.who_can_message).
// Who can message you (privacy_settings.who_can_message; enforced by caspian_dm_can_send).
export const MESSAGE_OPTIONS = [
  ['everyone', 'Everyone', 'Anyone can start a chat. People you aren’t connected to go to Message requests until you accept.'],
  ['companions_followers', 'Companions & followers', 'Only trip companions, your followers and people you follow can start a chat.'],
  ['no_one', 'No one', 'Nobody can start a new chat. People you already chat with can still reply.']
];
// Earlier choices, still honoured, and listed only for someone who has one of them.
const LEGACY_MESSAGE_OPTIONS = [
  ['verified', 'Verified travellers only', 'Only people with the blue verified badge.'],
  ['companions', 'Trip companions only', 'Only people you’ve shared a trip with.'],
  ['people_you_follow', 'People you follow', 'Anyone can write. Chats from people you don’t follow arrive as message requests.']
];
/** The choices to list: the three above, plus an earlier one while it is still selected. */
export const messageOptionsFor = (value) => [...MESSAGE_OPTIONS, ...LEGACY_MESSAGE_OPTIONS.filter(([option]) => option === value)];
export const messageRuleLabel = (value) => (messageOptionsFor(value).find(([option]) => option === value) || MESSAGE_OPTIONS[0])[1];
