// Direct-message helpers shared by Messages, the share sheet and public profiles.
//
// A 1-on-1 chat is the pair of users in public.direct_messages (no conversation table).
// get_or_create_dm_thread(target_user_id) answers "may I message this person, and does it
// land in Requests?". Its reply is only trusted when it has the expected shape; if the
// function is missing, refuses, or is a different version, the same facts are read directly
// and the database's insert policy stays the final judge. Nothing here ever blocks a send
// just because the function is unavailable.

/** The SQL file that sets up (or repairs) direct messages in Supabase. */
export const DM_FIX_MIGRATION = 'supabase/migrations/20261223000000_dm_messaging_fix.sql';

export const DM_PROFILE_COLUMNS = 'id,username,full_name,avatar_url,profile_note,note_expires_at,privacy_settings,blocked_users,muted_users';
// Columns every Caspian database has had since direct messages were added.
const REQUIRED_COLUMNS = new Set(['sender_id', 'recipient_id', 'body']);

/** get_or_create_dm_thread's reply, or null when it is not the expected version. */
export function readThreadReply(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.can_message !== 'boolean') return null;
  return {
    canMessage: data.can_message,
    reason: data.reason || null,
    isRequest: Boolean(data.is_request),
    other: data.other_user && typeof data.other_user === 'object' ? data.other_user : null
  };
}

export function dmUnavailableText(reason, profile) {
  const name = profile?.username ? `@${profile.username}` : 'This traveller';
  if (reason === 'blocked') return 'You can’t message this account.';
  if (reason === 'people_you_follow') return `${name} only accepts messages from people they follow.`;
  if (reason === 'no_one') return `${name} isn’t accepting new messages.`;
  if (reason === 'limited') return `${name} is limiting messages from new followers for now.`;
  return `You can’t message ${name} right now.`;
}

/** "CODE: message" for toasts and logs. */
export function formatSupabaseError(error) {
  if (!error) return '';
  const code = error.code ? `${error.code}: ` : '';
  return `${code}${error.message || String(error)}`;
}

/**
 * Everything needed to show a failed send or load: the exact Supabase error plus what it
 * usually means. `rpcIssue` is the thread function's own error, if it had one.
 */
export function describeDmError(error, { rpcIssue = null } = {}) {
  const code = error?.code || '';
  const message = error?.message || String(error || 'Unknown error');
  let help = '';
  if (code === '42501' && /row-level security/i.test(message)) {
    help = 'The database refused this message. Either their privacy settings or a block stop it, or the direct-message policy in Supabase is out of date.';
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
    help: setupProblem ? `${help} Run ${DM_FIX_MIGRATION} in the Supabase SQL Editor.` : help,
    rpcIssue: rpcIssue ? formatSupabaseError(rpcIssue) : ''
  };
}

/** An Error that carries a code, for refusals decided before reaching the database. */
export function dmError(code, message) {
  return Object.assign(new Error(message), { code });
}

/**
 * Opens the 1-on-1 thread with targetId.
 * Returns { canMessage (true | false | null = unknown, let the database decide), reason,
 * isRequest, other (the other person's profile or null), source ('rpc' | 'direct'),
 * rpcIssue, profileError }.
 */
export async function resolveDmThread(supabase, { userId, targetId }) {
  const rpc = await supabase.rpc('get_or_create_dm_thread', { target_user_id: targetId });
  const reply = rpc.error ? null : readThreadReply(rpc.data);
  if (reply) return { ...reply, source: 'rpc', rpcIssue: null, profileError: null };

  const rpcIssue = rpc.error || {
    code: 'UNEXPECTED_RESULT',
    message: 'get_or_create_dm_thread returned a result in an unexpected format (an older or different version).'
  };
  console.warn('Direct messages: using direct checks instead of get_or_create_dm_thread.', formatSupabaseError(rpcIssue));

  const [profileResult, ownFollow, theirFollow, theirMessage] = await Promise.all([
    supabase.from('profiles').select(DM_PROFILE_COLUMNS).eq('id', targetId).maybeSingle(),
    supabase.from('follows').select('following_id').eq('follower_id', userId).eq('following_id', targetId).eq('status', 'accepted').maybeSingle(),
    supabase.from('follows').select('follower_id').eq('follower_id', targetId).eq('following_id', userId).eq('status', 'accepted').maybeSingle(),
    supabase.from('direct_messages').select('id').eq('sender_id', targetId).eq('recipient_id', userId).limit(1)
  ]);
  const profile = profileResult.data || null;
  const blocksMe = Boolean(profile && (profile.blocked_users || []).includes(userId));
  const related = Boolean(ownFollow.data || theirFollow.data || (theirMessage.data || []).length);
  return {
    canMessage: blocksMe ? false : null,
    reason: blocksMe ? 'blocked' : null,
    isRequest: !related,
    other: profile && !blocksMe ? profile : null,
    source: 'direct',
    rpcIssue,
    profileError: profileResult.error || (profile ? null : dmError('P0002', 'This account no longer exists.'))
  };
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
  for (let tries = 0; tries < 8; tries += 1) {
    const { error } = await supabase.from('direct_messages').insert(attempt);
    if (!error) return { error: null, dropped };
    const column = missingColumnOf(error);
    if (!column || REQUIRED_COLUMNS.has(column) || !(column in attempt)) return { error, dropped };
    console.warn(`Direct messages: column "${column}" is missing; sending without it.`);
    delete attempt[column];
    dropped.push(column);
  }
  return { error: dmError('DM_RETRY_LIMIT', 'Too many missing columns in direct_messages.'), dropped };
}
