// What this device has already seen in each chat, per account: { 'user:<id>' | 'group:<id>': ms }.
//
// Direct messages also carry read_at on the server, but it is never set for people who turned read
// receipts off, and group (trip) chats have no read state on the server at all. A message counts as
// unread only if it arrived after the time stored here.

const SEEN_LIMIT = 500;
const seenKey = (userId) => `caspian.chat.seen.${userId}`;
const sinceKey = (userId) => `caspian.chat.since.${userId}`;
// Written by the chat screen's "Delete for you".
const hiddenKey = (userId) => `caspian.dm.hidden.${userId}`;

const readJson = (key, fallback) => {
  try {
    const raw = window.localStorage.getItem(key);
    const value = raw ? JSON.parse(raw) : fallback;
    return value ?? fallback;
  } catch {
    return fallback;
  }
};

export const chatKeyFor = (row) => (row?.group_id ? `group:${row.group_id}` : `user:${row?.sender_id}`);
export const toMs = (value) => {
  const ms = typeof value === 'number' ? value : Date.parse(value || '');
  return Number.isFinite(ms) ? ms : 0;
};

export function readChatSeen(userId) {
  if (!userId) return {};
  const seen = readJson(seenKey(userId), {});
  return seen && typeof seen === 'object' && !Array.isArray(seen) ? seen : {};
}

/** Moves a chat's "seen up to" mark forward (never back) and returns the updated map. */
export function markChatSeen(userId, chatKey, at = Date.now()) {
  const seen = readChatSeen(userId);
  if (!userId || !chatKey) return seen;
  const ms = Math.max(toMs(at), toMs(seen[chatKey]));
  if (ms === toMs(seen[chatKey])) return seen;
  seen[chatKey] = ms;
  const keys = Object.keys(seen);
  if (keys.length > SEEN_LIMIT) {
    keys.sort((a, b) => seen[a] - seen[b]).slice(0, keys.length - SEEN_LIMIT).forEach((key) => { delete seen[key]; });
  }
  try {
    window.localStorage.setItem(seenKey(userId), JSON.stringify(seen));
  } catch (storageError) {
    console.warn('Chat read state could not be saved on this device:', storageError);
  }
  return seen;
}

/**
 * When this device started keeping read state for the account. Older messages without a server
 * read mark (trip chats, and direct messages of people with read receipts off) count as read:
 * whether they were seen before cannot be known.
 */
export function chatTrackingSince(userId) {
  if (!userId) return Date.now();
  try {
    const stored = toMs(Number(window.localStorage.getItem(sinceKey(userId))));
    if (stored) return stored;
    const now = Date.now();
    window.localStorage.setItem(sinceKey(userId), String(now));
    return now;
  } catch {
    return Date.now();
  }
}

export function readHiddenMessageIds(userId) {
  const ids = userId ? readJson(hiddenKey(userId), []) : [];
  return new Set(Array.isArray(ids) ? ids : []);
}
