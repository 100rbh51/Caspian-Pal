import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Lock, MessageCircle } from 'lucide-react';
import { supabase as defaultSupabase } from './supabase';

const MEDIA_BUCKET = 'social-media';

const PublicProfileSection = ({
  profileId,
  currentUser = null,
  viewerProfile = null,
  supabase = defaultSupabase,
  onClose = null,
  onMessage = null
}) => {
  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [followStatus, setFollowStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const userId = currentUser?.id || '';
  const isOwnProfile = Boolean(userId && profileId === userId);
  const isFollowing = followStatus === 'accepted';
  const isPending = followStatus === 'pending';
  const isBlocked = Boolean(userId && (
    (profile?.blocked_users || []).includes(userId)
    || (viewerProfile?.blocked_users || currentUser?.blocked_users || []).includes(profileId)
  ));
  const isPrivateLocked = Boolean(profile?.is_private && !isFollowing && !isOwnProfile);

  const loadProfile = useCallback(async () => {
    if (!profileId) return;
    const [profileResult, followResult] = await Promise.all([
      supabase.from('profiles')
        .select('id,username,full_name,avatar_url,bio,website,category,is_private,blocked_users')
        .eq('id', profileId).maybeSingle(),
      userId && !isOwnProfile
        ? supabase.from('follows').select('status')
          .eq('follower_id', userId).eq('following_id', profileId).maybeSingle()
        : Promise.resolve({ data: null, error: null })
    ]);
    if (profileResult.error || followResult.error) {
      setError(`Could not load profile. ${(profileResult.error || followResult.error).message}`);
      setLoading(false);
      return;
    }
    if (!profileResult.data) {
      setError('This profile is unavailable.');
      setLoading(false);
      return;
    }
    setProfile(profileResult.data);
    setFollowStatus(followResult.data?.status || '');
    setLoading(false);
  }, [isOwnProfile, profileId, supabase, userId]);

  const loadPosts = useCallback(async () => {
    if (!profileId || !userId || !profile || isPrivateLocked || isBlocked) return;
    const { data, error: postsError } = await supabase.from('posts')
      .select('id,media_paths,caption,likes_count,comments_count,created_at')
      .eq('user_id', profileId)
      .order('created_at', { ascending: false })
      .limit(60);
    if (postsError) {
      setError(`Could not load posts. ${postsError.message}`);
      return;
    }
    setPosts((data || []).map((post) => ({
      ...post,
      media: (post.media_paths || []).map((path) => (
        supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl
      ))
    })));
  }, [isBlocked, isPrivateLocked, profile, profileId, supabase, userId]);

  const toggleFollow = useCallback(async () => {
    if (!userId || !profileId || isOwnProfile || busy) return;
    setBusy(true);
    setError('');
    try {
      if (isFollowing || isPending) {
        const { error: deleteError } = await supabase.from('follows').delete()
          .eq('follower_id', userId).eq('following_id', profileId);
        if (deleteError) throw deleteError;
        setFollowStatus('');
      } else {
        const status = profile?.is_private ? 'pending' : 'accepted';
        const { error: insertError } = await supabase.from('follows').insert({
          follower_id: userId,
          following_id: profileId,
          status
        });
        if (insertError) throw insertError;
        setFollowStatus(status);
      }
    } catch (followError) {
      setError(`Could not update follow. ${followError.message}`);
    } finally {
      setBusy(false);
    }
  }, [busy, isFollowing, isOwnProfile, isPending, profile, profileId, supabase, userId]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  return (
    <section className="flex h-full min-h-0 flex-col overflow-y-auto bg-black text-white">
      <header className="safe-top-header flex items-center gap-4 border-b border-zinc-900 bg-black px-4 pb-3">
        <button onClick={() => onClose?.()} aria-label="Close profile"><ArrowLeft size={21} /></button>
        <span className="truncate text-base font-bold">@{profile?.username || 'profile'}</span>
      </header>
      {loading ? <p className="py-16 text-center text-sm text-zinc-500">Loading profile…</p> : error && !profile ? (
        <p role="alert" className="px-5 py-12 text-center text-sm text-rose-300">{error}</p>
      ) : (
        <>
          <div className="flex items-center gap-5 px-5 py-6">
            <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-2xl font-bold">
              {profile?.avatar_url ? <img src={profile.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : (profile?.username || 'M').slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg font-bold">{profile?.full_name || `@${profile?.username || 'Member'}`}</h1>
              <p className="mt-1 text-sm text-zinc-400">@{profile?.username || 'member'}</p>
              <div className="mt-3 flex gap-2">
                {!isOwnProfile && <button disabled={busy || isBlocked} onClick={() => void toggleFollow()} className={`rounded-lg px-4 py-2 text-xs font-semibold ${isFollowing || isPending ? 'border border-zinc-700' : 'bg-sky-500'} disabled:opacity-50`}>{isFollowing ? 'Following' : isPending ? 'Requested' : 'Follow'}</button>}
                {!isOwnProfile && !isBlocked && <button onClick={() => onMessage?.(profileId)} className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-2 text-xs font-semibold"><MessageCircle size={14} />Message</button>}
              </div>
            </div>
          </div>
          {profile?.bio && <p className="px-5 pb-4 text-left text-sm text-zinc-200">{profile.bio}</p>}
          {error && <p role="alert" className="px-5 pb-3 text-sm text-rose-300">{error}</p>}
          {isBlocked ? (
            <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
              <Lock size={30} className="text-zinc-400" />
              <h2 className="mt-3 font-semibold">This profile is unavailable</h2>
            </div>
          ) : isPrivateLocked ? (
            <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full border border-zinc-700"><Lock size={28} /></span>
              <h2 className="mt-4 text-base font-bold">This Account is Private</h2>
              <p className="mt-1 max-w-xs text-sm text-zinc-500">Follow this account to see their photos and videos.</p>
              {isPending && <p className="mt-3 text-xs text-zinc-400">Your follow request is waiting for approval.</p>}
            </div>
          ) : (
            <>
              {posts.length ? <div className="grid grid-cols-3 gap-[2px]">{posts.map((post) => (
                <div key={post.id} className="aspect-square bg-zinc-900">
                  {post.media?.[0] && <img src={post.media[0]} alt={post.caption || ''} loading="lazy" decoding="async" className="h-full w-full object-cover" />}
                </div>
              ))}</div> : <p className="py-14 text-center text-sm text-zinc-500">No posts yet.</p>}
            </>
          )}
        </>
      )}
    </section>
  );
};

export default PublicProfileSection;
