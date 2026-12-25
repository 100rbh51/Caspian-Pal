// Direct-message helpers shared by Messages, the share sheet and public profiles.
//
// A 1-on-1 chat is the pair of users in public.direct_messages (no conversation table).
// Opening and sending never depend on database functions: everything is read from plain
// tables, every read is best-effort, and only two things stop a message:
//   * a block, in either direction;
//   * the recipient's "Who can message me" set to "No one" (unless they wrote to you first).
// Anything else is sent; the database's insert policy stays the final judge, and its exact
// error is shown if it refuses.

import { isNetworkError } from './userMessages';
import { placeholderFor } from './accountLifecycle';

/** The SQL file that sets up (or repairs) direct messages in Supabase. */
export const DM_FIX_MIGRATION = 'supabase/migrations/20261224000000_dm_one_shot_fix.sql';

export const DM_PROFILE_COLUMNS = 'id,username,full_name,avatar_url,profile_note,note_expires_at,privacy_settings,blocked_users,muted_users';
const DM_PROFILE_BASE_COLUMNS = 'id,username,full_name,avatar_url,privacy_settings,blocked_users';
// Columns every Caspian database has had since direct messages were added.
const REQUIRED_COLUMNS = new Set(['sender_id', 'recipient_id', 'body']);

/** Never rejects: a failed or thrown query becomes { data: null, error }. */
const settle = (query) => Promise.resolve(query).then((result) => result, (error) => ({ data: null, error }));

export function dmUnavailableText(reason, profile) {
  const name = profile?.username ? profile.username : 'This traveller';
  if (reason === 'deactivated') return 'This account is deactivated, so it can’t get messages right now.';
  if (reason === 'deleted') return 'This account is being deleted, so it can’t get messages.';
  if (reason === 'blocked') return 'You can’t message this account.';
  if (reason === 'no_one') return `${name} isn’t accepting messages.`;
  if (reason === 'verified') return `${name} only accepts messages from verified travellers.`;
  if (reason === 'companions') return `${name} only accepts messages from trip companions.`;
  if (reason === 'companions_followers') return `${name} only accepts messages from trip companions and followers.`;
  return `You can’t message ${name} right now.`;
}

/** "CODE: message" for toasts and logs. */
export function formatSupabaseError(error) {
  if (!error) return '';
  const code = error.code ? `${error.code}: ` : '';
  return `${code}${error.message || String(error)}`;
}

/** An Error that carries a code, for refusals decided before reaching the database. */
export function dmError(code, message) {
  return Object.assign(new Error(message), { code });
}

/** The exact Supabase error for the chat banner, plus what it usually means. */
export function describeDmError(error) {
  // A dropped connection is not a setup problem: say so plainly instead of showing technical details.
  if (isNetworkError(error)) {
    return { code: '', message: 'You seem to be offline. Check your connection, then tap Retry.', details: '', hint: '', help: '' };
  }
  const code = error?.code || '';
  const message = error?.message || String(error || 'Unknown error');
  let help = '';
  if (code === '42501' && /row-level security/i.test(message)) {
    help = 'The database refused this message (row-level security). If neither of you blocked the other, the direct-message policy in Supabase is out of date.';
  } else if (code === '42501') {
    help = 'Your account is missing a database permission for direct messages.';
  } else if (['PGRST202', '42883'].includes(code)) {
    help = 'A direct-message database function is missing.';
  } else if (['PGRST204', '42703'].includes(code)) {
    help = 'A direct-message column is missing in the database.';
  } else if (['PGRST205', '42P01'].includes(code)) {
    help = 'The direct-message table is missing in the database.';
  } else if (code === '23514') {
    help = 'The message broke a database rule (it must be 1–2000 characters and to someone else).';
  } else if (code === '23503') {
    help = 'This account no longer exists.';
  }
  const setupProblem = ['42501', 'PGRST202', '42883', 'PGRST204', '42703', 'PGRST205', '42P01'].includes(code);
  return {
    code,
    message,
    details: error?.details || '',
    hint: error?.hint || '',
    help: setupProblem ? `${help} Run ${DM_FIX_MIGRATION} in the Supabase SQL Editor.` : help
  };
}

/**
 * Opens the 1-on-1 chat with targetId using plain table reads (all best-effort).
 * Returns { canMessage, reason ('blocked' | 'no_one' | 'verified' | 'companions' | 'companions_followers' | null),
 * isRequest, other, profileError }. canMessage is false for a block, "No one", or a "Companions & followers",
 * "Verified travellers only" or "Trip companions only" rule you don't meet (checked by caspian_dm_can_send once 20261229000000_message_request_rules.sql
 * has run); when unsure it is true. A reply is always allowed.
 */
export async function openDmThread(supabase, { userId, targetId }) {
  const [targetResult, ownResult, blockResult, theirFollow, theirMessage] = await Promise.all([
    settle(supabase.from('profiles').select(DM_PROFILE_COLUMNS).eq('id', targetId).maybeSingle()),
    settle(supabase.from('profiles').select('blocked_users,is_verified').eq('id', userId).maybeSingle()),
    settle(supabase.from('blocked_users').select('user_id')
      .or(`and(user_id.eq.${userId},blocked_user_id.eq.${targetId}),and(user_id.eq.${targetId},blocked_user_id.eq.${userId})`)
      .limit(1)),
    settle(supabase.from('follows').select('follower_id').eq('follower_id', targetId).eq('following_id', userId).eq('status', 'accepted').limit(1)),
    settle(supabase.from('direct_messages').select('id').eq('sender_id', targetId).eq('recipient_id', userId).limit(1))
  ]);

  let target = targetResult.data || null;
  let profileError = targetResult.error || null;
  // No error and no row: the account is deactivated or waiting for deletion (hidden from everyone).
  if (!target && !profileError) {
    const states = await settle(supabase.rpc('caspian_account_states', { p_ids: [targetId] }));
    const state = !states.error && Array.isArray(states.data) ? states.data[0]?.account_status : '';
    if (state) {
      return {
        canMessage: false,
        reason: state,
        isRequest: false,
        other: { id: targetId, username: '', full_name: placeholderFor(state), avatar_url: '', account_state: state },
        profileError: null
      };
    }
  }
  if (!target && profileError) {
    // An older profiles table without note columns: try the basics.
    const basic = await settle(supabase.from('profiles').select(DM_PROFILE_BASE_COLUMNS).eq('id', targetId).maybeSingle());
    target = basic.data || null;
    profileError = basic.error || profileError;
  }

  const found = (result) => Array.isArray(result.data) && result.data.length > 0;
  const theyWrote = found(theirMessage);
  const blocked = Boolean(target && (target.blocked_users || []).includes(userId))
    || (ownResult.data?.blocked_users || []).includes(targetId)
    || found(blockResult);
  const rule = target?.privacy_settings?.who_can_message || 'everyone';
  let reason = blocked ? 'blocked' : rule === 'no_one' && !theyWrote ? 'no_one' : null;
  if (!reason && !theyWrote && rule === 'verified' && ownResult.data && ownResult.data.is_verified !== true) reason = 'verified';
  if (!reason && !theyWrote && rule === 'companions' && !(await sharesTrip(supabase, userId, targetId))) reason = 'companions';

  const theyFollow = found(theirFollow);
  // "Companions & followers": their followers, people they follow, and trip companions.
  if (!reason && !theyWrote && rule === 'companions_followers' && !theyFollow
    && !(await followsThem(supabase, userId, targetId)) && !(await sharesTrip(supabase, userId, targetId))) reason = 'companions_followers';
  // Messages go straight to the recipient's Primary inbox. Only someone who accepts messages
  // from "People you follow" and doesn't follow you gets yours in Requests. A reply never is.
  const isRequest = !theyWrote && rule === 'people_you_follow' && !theyFollow;

  return {
    canMessage: !reason,
    reason,
    isRequest,
    other: blocked ? null : target,
    profileError: target ? null : profileError || dmError('P0002', 'This account could not be found.')
  };
}

// Whether you follow targetId (accepted). Unsure counts as yes: the database decides.
async function followsThem(supabase, userId, targetId) {
  const result = await settle(supabase.from('follows').select('following_id').eq('follower_id', userId).eq('following_id', targetId).eq('status', 'accepted').limit(1));
  return result.error ? true : (result.data || []).length > 0;
}

// Whether two people are on the same trip (host or member). Unsure counts as yes: the database decides.
async function sharesTrip(supabase, userId, targetId) {
  const mine = await settle(supabase.from('trip_members').select('trip_id').eq('user_id', userId).limit(500));
  if (mine.error) return true;
  const tripIds = (mine.data || []).map((row) => row.trip_id);
  if (!tripIds.length) return false;
  const shared = await settle(supabase.from('trip_members').select('trip_id').eq('user_id', targetId).in('trip_id', tripIds).limit(1));
  return shared.error ? true : (shared.data || []).length > 0;
}

/** A new message id (UUID v4), also where crypto.randomUUID is missing (plain-http pages). */
export function newMessageId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes);
  else for (let index = 0; index < 16; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The smallest valid row: sender, recipient and body, plus optional fields only when they
 * carry something. Pass a client-made id so the sent message can be shown immediately.
 */
export function buildDirectMessageRow({
  id, senderId, recipientId, body, sharedPostId = '', mediaUrl = '', mediaType = '', waveform = null,
  viewOnce = false, vanish = false, replyToId = '', isRequest = false, messageType = '', metadata = null, pollOptions = null,
  storyId = '', storyKind = ''
}) {
  const row = { sender_id: senderId, recipient_id: recipientId, body };
  if (id) row.id = id;
  if (sharedPostId) row.shared_post_id = sharedPostId;
  if (mediaUrl) {
    row.media_url = mediaUrl;
    if (mediaType) row.media_type = mediaType;
  }
  if (Array.isArray(waveform) && waveform.length) row.waveform = waveform;
  if (viewOnce) row.is_view_once = true;
  if (vanish) row.is_vanish = true;
  if (replyToId) row.reply_to_id = replyToId;
  if (isRequest) row.is_request = true;
  // Rich messages (20261231020000): a poll, location, trip or document.
  if (messageType) row.message_type = messageType;
  if (metadata && typeof metadata === 'object') row.metadata = metadata;
  if (Array.isArray(pollOptions)) row.poll_options = pollOptions;
  // A reply or reaction to a story (20261231140000): the database keeps it only for a story you may see.
  if (storyId) {
    row.story_id = storyId;
    row.story_kind = storyKind === 'reaction' ? 'reaction' : 'reply';
  }
  return row;
}

const missingColumnOf = (error) => {
  if (!error || !['PGRST204', '42703'].includes(error.code)) return '';
  const match = /'([a-z0-9_]+)' column|column "?([a-z0-9_]+)"? of relation/i.exec(error.message || '');
  return match ? (match[1] || match[2]) : '';
};

// Columns every Caspian database has had since each table was added.
const REQUIRED_COLUMNS_BY_TABLE = {
  direct_messages: REQUIRED_COLUMNS,
  group_messages: new Set(['group_id', 'sender_id', 'body'])
};

/**
 * Inserts a chat message (direct_messages or group_messages).
 * With returnRow, the saved row comes back (.select().single()) so it can replace the
 * on-screen copy. Self-healing:
 *   * an optional column the database lacks is dropped and the insert retried;
 *   * if only reading the new row back is refused (RLS on RETURNING), it is sent without
 *     reading it back -- the row carries a client-made id, so a retry never duplicates, and a
 *     duplicate-id answer (23505) means the message is already saved.
 * Returns { data (saved row or null), error, dropped }.
 */
export async function insertMessageRow(supabase, table, row, { returnRow = false, keep = [] } = {}) {
  const required = REQUIRED_COLUMNS_BY_TABLE[table] || REQUIRED_COLUMNS;
  const attempt = { ...row };
  const dropped = [];
  let readBack = returnRow;
  let retriedWithoutReadBack = false;
  for (let tries = 0; tries < 12; tries += 1) {
    const insert = supabase.from(table).insert(attempt);
    const { data, error } = await settle(readBack ? insert.select().single() : insert);
    if (!error) return { data: readBack ? data || null : null, error: null, dropped };
    // Same client id already saved (an earlier attempt got through): the message is sent.
    const duplicateId = error.code === '23505' && attempt.id
      && (retriedWithoutReadBack || /_pkey/.test(`${error.message || ''} ${error.details || ''}`));
    if (duplicateId) return { data: null, error: null, dropped };
    const column = missingColumnOf(error);
    // Columns in `keep` are what the message is (a poll's options): without them it is not sent at all.
    if (column && !required.has(column) && !keep.includes(column) && column in attempt) {
      console.warn(`${table}: column "${column}" is missing; sending without it.`);
      delete attempt[column];
      dropped.push(column);
      continue;
    }
    // An older table whose id isn't a uuid (or is always generated): let the database pick it.
    if (attempt.id && (error.code === '428C9' || (error.code === '22P02' && /bigint|integer|smallint/i.test(error.message || '')))) {
      console.warn(`${table}: the id column does not take client ids; letting the database choose.`);
      delete attempt.id;
      dropped.push('id');
      continue;
    }
    if (readBack && attempt.id && ['42501', 'PGRST116'].includes(error.code)) {
      readBack = false;
      retriedWithoutReadBack = true;
      continue;
    }
    return { data: null, error, dropped };
  }
  return { data: null, error: dmError('DM_RETRY_LIMIT', `Too many missing columns in ${table}.`), dropped };
}

/** Inserts a direct message; see insertMessageRow. */
export function insertDirectMessage(supabase, row, options) {
  return insertMessageRow(supabase, 'direct_messages', row, options);
}

// ---------------------------------------------------------------------------
// Keeping the on-screen message list steady
// ---------------------------------------------------------------------------

/** How long a message added on this device (sent, or received live) survives a refetch that lacks it. */
export const RECENT_MESSAGE_MS = 10000;

const messageTime = (message) => Date.parse(message?.created_at) || 0;

const isPending = (message) => message.localStatus === 'sending' || message.localStatus === 'failed';

/** Oldest first; messages still being sent (or not sent) stay at the bottom. */
export function orderMessages(list) {
  return [...list].sort((a, b) => Number(isPending(a)) - Number(isPending(b)) || messageTime(a) - messageTime(b));
}

/** The same message saved under another id: same sender, chat and text, within 10 seconds. */
export function isSameMessage(a, b) {
  return a.sender_id === b.sender_id
    && (a.group_id || a.recipient_id) === (b.group_id || b.recipient_id)
    && String(a.body || '') === String(b.body || '')
    && Math.abs(messageTime(a) - messageTime(b)) < RECENT_MESSAGE_MS;
}

/**
 * Adds or updates rows by id (from a send or a live event). An update keeps on-screen fields
 * the event lacks; a confirmed row is no longer "sending". Unchanged lists are returned as-is.
 */
export function upsertMessages(previous, rows, now = Date.now()) {
  if (!rows.length) return previous;
  const next = [...previous];
  for (const row of rows) {
    if (!row?.id) continue;
    const index = next.findIndex((message) => message.id === row.id);
    if (index >= 0) {
      next[index] = { ...next[index], ...row, localStatus: row.localStatus || '', localAt: next[index].localAt };
    } else {
      // A row saved under a different id than its on-screen copy replaces that copy.
      const twin = next.findIndex((message) => isPending(message) && isSameMessage(message, row));
      if (twin >= 0) next[twin] = { ...next[twin], ...row, localStatus: row.localStatus || '' };
      else next.push({ ...row, localAt: row.localAt || now });
    }
  }
  return orderMessages(next);
}

/**
 * Swaps the on-screen copy (localId) for the saved row. If a live event already added the
 * saved row under its own id, the copy is dropped instead, so nothing appears twice.
 */
export function confirmMessage(previous, localId, saved) {
  const done = { localStatus: '', localError: null };
  if (!saved?.id) return previous.map((message) => (message.id === localId ? { ...message, ...done } : message));
  const alreadyShown = saved.id !== localId && previous.some((message) => message.id === saved.id);
  const next = alreadyShown
    ? previous.filter((message) => message.id !== localId)
      .map((message) => (message.id === saved.id ? { ...message, ...saved, ...done } : message))
    : previous.map((message) => (message.id === localId ? { ...message, ...saved, ...done } : message));
  return orderMessages(next);
}

// ---------------------------------------------------------------------------
// Catching up on what live updates missed
// ---------------------------------------------------------------------------
// Supabase Realtime only pushes changes to an open connection and never replays them. A chat
// that was opening, reconnecting, or in the background (locked phone, hidden tab) misses
// whatever was sent meanwhile, so the open chat fetches anything newer than what it shows.

/** Columns a chat shows, for 1-on-1 and group chats. */
export const DM_MESSAGE_COLUMNS = 'id,sender_id,recipient_id,body,read_at,shared_post_id,media_url,media_type,waveform,is_view_once,viewed_at,is_vanish,reply_to_id,reactions,edited_at,is_request,created_at';
export const GROUP_MESSAGE_COLUMNS = 'id,group_id,sender_id,body,media_url,media_type,waveform,is_vanish,reply_to_id,reactions,edited_at,message_type,poll_options,poll_votes,created_at';

const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// What can change on a message after it is sent (seen, opened, reactions, edits, votes): the open
// chat's regular check reads only these for its newest messages, and whole rows only where they differ.
export const DM_FRESH_FIELDS = 'id,read_at,viewed_at,reactions,edited_at';
export const GROUP_FRESH_FIELDS = 'id,reactions,edited_at,poll_votes';

/** Ids of the newest `count` saved messages on screen (not sending, not failed), oldest first. */
export function recentSavedIds(messages, count) {
  const ids = [];
  for (let index = messages.length - 1; index >= 0 && ids.length < count; index -= 1) {
    const message = messages[index];
    if (message?.id && !message.localStatus) ids.unshift(message.id);
  }
  return ids;
}

/**
 * Compares a narrow fetch of `ids` (the fields in `columns`) with what is on screen: `changed` are
 * the ids to fetch again in full, `gone` the ones no longer on the server (deleted for everyone,
 * or a disappearing message cleared).
 */
export function compareFreshFields(previous, ids, rows, columns) {
  const fields = String(columns).split(',').filter((field) => field && field !== 'id');
  const byId = new Map(previous.map((message) => [message.id, message]));
  const fetched = new Map((rows || []).map((row) => [row?.id, row]));
  const changed = [];
  const gone = [];
  for (const id of ids) {
    const row = fetched.get(id);
    const current = byId.get(id);
    if (!current) continue;
    if (!row) gone.push(id);
    else if (fields.some((field) => !sameValue(current[field], row[field]))) changed.push(id);
  }
  return { changed, gone };
}

// created_at is when the sender's transaction started, so a row can be saved a moment after a
// newer one; the catch-up looks this far back past the newest saved message.
const CATCH_UP_MARGIN_MS = 60000;

/** Where a catch-up fetch starts (ISO time), or '' to fetch the whole chat. */
export function catchUpSince(messages, marginMs = CATCH_UP_MARGIN_MS) {
  let newest = 0;
  for (const message of messages) {
    if (!message.localStatus) newest = Math.max(newest, messageTime(message));
  }
  return newest ? new Date(newest - marginMs).toISOString() : '';
}

const SAVED_FIELDS = ['body', 'read_at', 'viewed_at', 'edited_at', 'reactions', 'media_url', 'poll_votes'];

/**
 * The fetched rows that change what is on screen: new ones, ones still shown as sending or
 * not sent, and ones whose saved fields differ. Everything else is left alone, so a quiet
 * chat does not re-render on every check.
 */
export function changedMessages(previous, fetched) {
  const byId = new Map(previous.map((message) => [message.id, message]));
  return fetched.filter((row) => {
    const current = byId.get(row?.id);
    if (!current) return Boolean(row?.id);
    if (current.localStatus) return true;
    return SAVED_FIELDS.some((field) => !sameValue(current[field], row[field]));
  });
}

/**
 * Merges a fetched conversation into what is on screen. The fetch is the truth for what it
 * contains; a message added on this device in the last 10 seconds (or still sending) that
 * the fetch lacks -- because the fetch started before it was saved -- is kept, unless the
 * fetch has it under another id. Nothing appears twice.
 */
export function mergeFetchedMessages(previous, fetched, now = Date.now()) {
  const previousIds = new Set(previous.map((message) => message.id));
  const fetchedIds = new Set(fetched.map((message) => message.id));
  // Only rows never seen on screen may stand in for an on-screen copy with another id.
  const unclaimed = fetched.filter((row) => !previousIds.has(row.id));
  const byId = new Map(previous.map((message) => [message.id, message]));
  const kept = [];
  for (const message of previous) {
    if (fetchedIds.has(message.id)) continue;
    // Unsent and failed copies stay until they are sent or discarded.
    const recent = isPending(message) || (message.localAt && now - message.localAt < RECENT_MESSAGE_MS);
    if (!recent) continue;
    const twin = unclaimed.findIndex((row) => isSameMessage(row, message));
    if (twin >= 0) {
      unclaimed.splice(twin, 1);
      continue;
    }
    kept.push(message);
  }
  const merged = fetched.map((row) => {
    const onScreen = byId.get(row.id);
    return onScreen?.localAt ? { ...row, localAt: onScreen.localAt } : row;
  });
  return orderMessages([...merged, ...kept]);
}
