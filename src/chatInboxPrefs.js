// Your choices for each chat in the inbox, kept on this device per account (like "Delete for you"
// and pinned messages): pinned chats, muted chats, chats marked unread, and deleted chats.
//
// Chats are keyed 'user:<id>' or 'group:<id>' (see chatKeyFor in chatReadState).
// - pinned:  { chatKey: when it was pinned (ms) }; the latest pin sits on top.
// - muted:   chat keys whose new messages bring no banner or phone notification.
// - unread:  chat keys marked unread by hand; opening or marking the chat read clears it.
// - cleared: { chatKey: ms }; messages up to then are gone from the inbox and the chat, while
//            anything newer starts the chat afresh.
import { useCallback, useEffect, useMemo, useState } from 'react';

const LIMIT = 500;
const storageKey = (userId) => `caspian.chat.inbox.${userId}`;
const EMPTY = Object.freeze({ pinned: {}, muted: [], unread: [], cleared: {} });

const asMap = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key, ms]) => key && Number.isFinite(ms)));
};
const asKeys = (value) => (Array.isArray(value) ? [...new Set(value.filter((key) => typeof key === 'string' && key))] : []);
// Keeps the newest LIMIT entries of a { key: ms } map.
const capMap = (map) => {
  const entries = Object.entries(map);
  if (entries.length <= LIMIT) return map;
  return Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).slice(0, LIMIT));
};

export function readChatInboxPrefs(userId) {
  if (!userId) return EMPTY;
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey(userId)) || 'null') || {};
    return {
      pinned: asMap(stored.pinned),
      muted: asKeys(stored.muted),
      unread: asKeys(stored.unread),
      cleared: asMap(stored.cleared)
    };
  } catch {
    return EMPTY;
  }
}

function writeChatInboxPrefs(userId, prefs) {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(prefs));
  } catch (storageError) {
    console.warn('Chat settings could not be saved on this device:', storageError);
  }
}

const withKey = (keys, key, on) => {
  const has = keys.includes(key);
  if (has === on) return keys;
  return on ? [...keys, key].slice(-LIMIT) : keys.filter((item) => item !== key);
};
const withoutKey = (map, key) => {
  if (!(key in map)) return map;
  const next = { ...map };
  delete next[key];
  return next;
};

export function useChatInboxPrefs(userId) {
  const [state, setState] = useState(() => ({ userId, prefs: readChatInboxPrefs(userId) }));
  if (state.userId !== userId) setState({ userId, prefs: readChatInboxPrefs(userId) });
  const prefs = state.userId === userId ? state.prefs : EMPTY;

  // Another tab of the app changed them.
  useEffect(() => {
    if (!userId) return undefined;
    const onStorage = (event) => {
      if (event.key === storageKey(userId)) setState({ userId, prefs: readChatInboxPrefs(userId) });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [userId]);

  // Every change starts from what is stored, so two quick changes never undo each other.
  const update = useCallback((change) => {
    if (!userId) return;
    const current = readChatInboxPrefs(userId);
    const next = change(current);
    if (next === current) return;
    writeChatInboxPrefs(userId, next);
    setState({ userId, prefs: next });
  }, [userId]);

  const setPinned = useCallback((chatKey, on) => update((current) => {
    if (!chatKey || Boolean(current.pinned[chatKey]) === on) return current;
    return { ...current, pinned: on ? capMap({ ...current.pinned, [chatKey]: Date.now() }) : withoutKey(current.pinned, chatKey) };
  }), [update]);

  const setMuted = useCallback((chatKey, on) => update((current) => {
    const muted = withKey(current.muted, chatKey, on);
    return !chatKey || muted === current.muted ? current : { ...current, muted };
  }), [update]);

  const setUnread = useCallback((chatKey, on) => update((current) => {
    const unread = withKey(current.unread, chatKey, on);
    return !chatKey || unread === current.unread ? current : { ...current, unread };
  }), [update]);

  // Deleting a chat also drops its pin and unread mark; muting stays (it is about the person).
  // upTo: the newest message's time; without one (an empty chat), now.
  const clearChat = useCallback((chatKey, upTo) => update((current) => {
    const at = Math.max(Number(upTo) || Date.now(), current.cleared[chatKey] || 0);
    if (!chatKey || !at) return current;
    return {
      ...current,
      cleared: capMap({ ...current.cleared, [chatKey]: at }),
      pinned: withoutKey(current.pinned, chatKey),
      unread: withKey(current.unread, chatKey, false)
    };
  }), [update]);

  // Settings → Chat and messages: brings every deleted chat back (pins, mutes and unread marks stay).
  const restoreCleared = useCallback(() => update((current) => (
    Object.keys(current.cleared).length ? { ...current, cleared: {} } : current
  )), [update]);

  return useMemo(() => ({
    pinned: prefs.pinned,
    muted: new Set(prefs.muted),
    unread: new Set(prefs.unread),
    cleared: prefs.cleared,
    setPinned,
    setMuted,
    setUnread,
    clearChat,
    restoreCleared
  }), [clearChat, prefs, restoreCleared, setMuted, setPinned, setUnread]);
}
