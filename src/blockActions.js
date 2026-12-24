import { noteBlocked } from './hiddenAuthors';

// Blocking and unblocking someone: the same two writes from a profile, the chat inbox and a chat.
//   1. your profile's blocked_users list (what the app filters on);
//   2. a public.blocked_users row (what the database's policies check).
// If the second fails, the first is put back so the two never disagree.
// Returns { updated (your saved profile row), restored (your profile after a rollback), error }.
export async function setAccountBlocked(supabase, { userId, targetId, blocking }) {
  if (!userId || !targetId || userId === targetId) return { updated: null, restored: null, error: new Error('Please try again.') };
  const { data: own, error: ownError } = await supabase.from('profiles').select('blocked_users').eq('id', userId).single();
  if (ownError) return { updated: null, restored: null, error: ownError };
  const previousIds = Array.isArray(own?.blocked_users) ? own.blocked_users : [];
  const nextIds = blocking ? [...new Set([...previousIds, targetId])] : previousIds.filter((id) => id !== targetId);
  const { data: updated, error: updateError } = await supabase.from('profiles')
    .update({ blocked_users: nextIds }).eq('id', userId).select('*').single();
  if (updateError) return { updated: null, restored: null, error: updateError };
  const result = blocking
    ? await supabase.from('blocked_users').insert({ user_id: userId, blocked_user_id: targetId })
    : await supabase.from('blocked_users').delete().eq('user_id', userId).eq('blocked_user_id', targetId);
  // An existing block row (23505) is fine; anything else rolls the profile list back.
  if (result.error && result.error.code !== '23505') {
    const { data: restored } = await supabase.from('profiles')
      .update({ blocked_users: previousIds }).eq('id', userId).select('*').single();
    return { updated: null, restored: restored || null, error: result.error };
  }
  // Every open tab drops (or brings back) their posts, Reels, stories and comments at once.
  noteBlocked(targetId, blocking);
  return { updated, restored: null, error: null };
}
