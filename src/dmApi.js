// Direct-message helpers shared by Messages, the share sheet and public profiles.
//
// A 1-on-1 chat is the pair of users in public.direct_messages (no conversation table).
// Opening and sending never depend on database functions: everything is read from plain
// tables, every read is best-effort, and only two things stop a message:
//   * a block, in either direction;
//   * the recipient's "Who can message me" set to "No one" (unless they wrote to you first).
// Anything else is sent; the database's insert policy stays the final judge, and its exact
// error is shown if it refuses.

/** The SQL file that sets up (or repairs) direct messages in Supabase. */
export const DM_FIX_MIGRATION = 'supabase/migrations/20261223000000_dm_messaging_fix.sql';

export const DM_PROFILE_COLUMNS = 'id,username,full_name,avatar_url,profile_note,note_expires_at,privacy_settings,blocked_users,muted_users';
const DM_PROFILE_BASE_COLUMNS = 'id,username,full_name,avatar_url,privacy_settings,blocked_users';
// Columns every Caspian database has had since direct messages were added.
const REQUIRED_COLUMNS = new Set(['sender_id', 'recipient_id', 'body']);

/** Never rejects: a failed or thrown query becomes { data: null, error }. */
const settle = (query) => Promise.resolve(query).then((result) => result, (error) => ({ data: null, error }));

export function dmUnavailableText(reason, profile) {
  const name = profile?.username ? `@${profile.username}` : 'This traveller';
  if (reason === 'blocked') return 'You can’t message this account.';
  if (reason === 'no_one') return `${name} isn’t accepting messages.`;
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
 * Returns { canMessage, reason ('blocked' | 'no_one' | null), isRequest, other, profileError }.
 * canMessage is false only for a block or "No one"; when unsure it is true.
 */
export async function openDmThread(supabase, { userId, targetId }) {
  const [targetResult, ownResult, blockResult, ownFollow, theirFollow, theirMessage] = await Promise.all([
    settle(supabase.from('profiles').select(DM_PROFILE_COLUMNS).eq('id', targetId).maybeSingle()),
    settle(supabase.from('profiles').select('blocked_users').eq('id', userId).maybeSingle()),
    settle(supabase.from('blocked_users').select('user_id')
      .or(`and(user_id.eq.${userId},blocked_user_id.eq.${targetId}),and(user_id.eq.${targetId},blocked_user_id.eq.${userId})`)
      .limit(1)),
    settle(supabase.from('follows').select('following_id').eq('follower_id', userId).eq('following_id', targetId).eq('status', 'accepted').limit(1)),
    settle(supabase.from('follows').select('follower_id').eq('follower_id', targetId).eq('following_id', userId).eq('status', 'accepted').limit(1)),
    settle(supabase.from('direct_messages').select('id').eq('sender_id', targetId).eq('recipient_id', userId).limit(1))
  ]);

  let target = targetResult.data || null;
  let profileError = targetResult.error || null;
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
  const reason = blocked ? 'blocked' : rule === 'no_one' && !theyWrote ? 'no_one' : null;

  const iFollow = found(ownFollow);
  const theyFollow = found(theirFollow);
  // Strangers land in Requests, as do people the recipient doesn't follow when they only
  // accept messages from people they follow. A reply is never a request.
  const isRequest = !theyWrote && (!(iFollow || theyFollow) || (rule === 'people_you_follow' && !theyFollow));

  return {
    canMessage: !reason,
    reason,
    isRequest,
    other: blocked ? null : target,
    profileError: target ? null : profileError || dmError('P0002', 'This account could not be found.')
  };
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
  viewOnce = false, vanish = false, replyToId = '', isRequest = false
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
  return row;
}

const missingColumnOf = (error) => {
  if (!error || !['PGRST204', '42703'].includes(error.code)) return '';
  const match = /'([a-z0-9_]+)' column|column "?([a-z0-9_]+)"? of relation/i.exec(error.message || '');
  return match ? (match[1] || match[2]) : '';
};

/**
 * Inserts a direct message. If the database lacks an optional column (an older schema),
 * the insert is retried without it instead of failing. Returns { error, dropped }.
 */
export async function insertDirectMessage(supabase, row) {
  const attempt = { ...row };
  const dropped = [];
  for (let tries = 0; tries < 10; tries += 1) {
    const { error } = await settle(supabase.from('direct_messages').insert(attempt));
    if (!error) return { error: null, dropped };
    const column = missingColumnOf(error);
    if (!column || REQUIRED_COLUMNS.has(column) || !(column in attempt)) return { error, dropped };
    console.warn(`Direct messages: column "${column}" is missing; sending without it.`);
    delete attempt[column];
    dropped.push(column);
  }
  return { error: dmError('DM_RETRY_LIMIT', 'Too many missing columns in direct_messages.'), dropped };
}
