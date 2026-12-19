// src/socialHelpers.js
// Shared real-Supabase helpers used by PublicProfileSection, ConnectSection and the Share sheet.
// If your client lives somewhere else, change this one import.
import { supabase } from './supabase';

/* ---------- Schema names (edit here if yours differ) ---------- */
export const T = {
  profiles: 'profiles',
  follows: 'follows',
  notifications: 'notifications',
  conversations: 'conversations',
  members: 'conversation_members', // columns: conversation_id, user_id
  posts: 'posts',                  // columns: id, user_id, media_url, media_type, caption, created_at
  reels: 'reels',                  // columns: id, user_id, video_url, caption, created_at
  stories: 'stories',              // columns: user_id, media_url, media_type
};

/* ---------- Direct messages ---------- */
// Finds the existing 1:1 conversation between two users, or creates it. Returns conversation id.
export async function getOrCreateDM(myId, otherId) {
  const { data: mine, error: e1 } = await supabase
    .from(T.members)
    .select(`conversation_id, ${T.conversations}!inner(id, is_group)`)
    .eq('user_id', myId)
    .eq(`${T.conversations}.is_group`, false);
  if (e1) throw e1;

  const ids = (mine || []).map((r) => r.conversation_id);
  if (ids.length) {
    const { data: shared, error: e2 } = await supabase
      .from(T.members)
      .select('conversation_id')
      .eq('user_id', otherId)
      .in('conversation_id', ids);
    if (e2) throw e2;
    if (shared?.length) return shared[0].conversation_id;
  }

  const { data: convo, error: e3 } = await supabase
    .from(T.conversations)
    .insert({ is_group: false, created_by: myId })
    .select('id')
    .single();
  if (e3) throw e3;

  const { error: e4 } = await supabase.from(T.members).insert([
    { conversation_id: convo.id, user_id: myId },
    { conversation_id: convo.id, user_id: otherId },
  ]);
  if (e4) throw e4;
  return convo.id;
}

/* ---------- Follow / Connect ---------- */
export async function isFollowing(myId, targetId) {
  const { data } = await supabase
    .from(T.follows)
    .select('follower_id')
    .eq('follower_id', myId)
    .eq('following_id', targetId)
    .maybeSingle();
  return !!data;
}

// Returns the NEW following state (true = now following).
export async function toggleFollow(myId, targetId, currentlyFollowing) {
  if (currentlyFollowing) {
    const { error } = await supabase
      .from(T.follows)
      .delete()
      .eq('follower_id', myId)
      .eq('following_id', targetId);
    if (error) throw error;
    return false;
  }

  const { error } = await supabase
    .from(T.follows)
    .insert({ follower_id: myId, following_id: targetId });
  if (error) throw error;

  // Notify the target once (so re-following does not spam them).
  const { data: existing } = await supabase
    .from(T.notifications)
    .select('id')
    .eq('user_id', targetId)
    .eq('actor_id', myId)
    .eq('type', 'follow')
    .limit(1);
  if (!existing?.length) {
    await supabase
      .from(T.notifications)
      .insert({ user_id: targetId, actor_id: myId, type: 'follow', is_read: false });
  }
  return true;
}

/* ---------- Share helpers ---------- */
export async function addToMyStory(myId, mediaUrl, mediaType = 'image') {
  const { error } = await supabase
    .from(T.stories)
    .insert({ user_id: myId, media_url: mediaUrl, media_type: mediaType });
  if (error) throw error;
}

export async function downloadMedia(url, filename = 'caspianpal-media') {
  const res = await fetch(url);
  const blob = await res.blob();
  const ext = (blob.type.split('/')[1] || 'bin').split(';')[0];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${filename}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
