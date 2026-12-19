import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Flag, Lock, MapPin, MessageCircle } from 'lucide-react';
import { supabase as defaultSupabase } from './supabase';
import { isMissingSchemaError } from './tripUtils';
import { ProfileSkeleton, RatingSummary, SkeletonGroup, TagList, VerifiedBadge } from './travelUi';
import ReportSheet from './ReportSheet';

const MEDIA_BUCKET = 'social-media';
const BASE_COLUMNS = 'id,username,full_name,avatar_url,bio,website,category,is_private,blocked_users,privacy_settings';
const TRAVEL_COLUMNS = `${BASE_COLUMNS},is_verified,travel_interests,visited_places`;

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
  const [travelStats, setTravelStats] = useState(null);
  const [followStatus, setFollowStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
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
    const fetchProfile = (columns) => supabase.from('profiles').select(columns).eq('id', profileId).maybeSingle();
    const [firstProfileResult, followResult, statsResult] = await Promise.all([
      fetchProfile(TRAVEL_COLUMNS),
      userId && !isOwnProfile
        ? supabase.from('follows').select('status')
          .eq('follower_id', userId).eq('following_id', profileId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      supabase.rpc('caspian_traveller_stats', { p_user_ids: [profileId] })
    ]);
    // Databases without the trips migration don't have the travel columns yet.
    const profileResult = isMissingSchemaError(firstProfileResult.error)
      ? await fetchProfile(BASE_COLUMNS)
      : firstProfileResult;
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
    setTravelStats(statsResult.error ? null : (statsResult.data || [])[0] || null);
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

  const interests = isBlocked ? [] : profile?.travel_interests || [];
  const places = isBlocked ? [] : profile?.visited_places || [];

  return (
    <section className="flex h-full min-h-0 flex-col overflow-y-auto bg-[#07090E] text-[#F3F4F6]">
      <header className="safe-top-header flex items-center gap-4 border-b border-white/[0.07] bg-[#07090E] px-4 pb-3">
        <button onClick={() => onClose?.()} aria-label="Close profile"><ArrowLeft size={21} /></button>
        <span className="flex min-w-0 items-center gap-1 text-base font-bold">
          <span className="truncate">@{profile?.username || 'profile'}</span>
          <VerifiedBadge verified={Boolean(profile?.is_verified) && !isBlocked} size={15} />
        </span>
        {!isOwnProfile && profile && (
          <button type="button" onClick={() => setReportOpen(true)} aria-label={`Report @${profile.username || 'this traveller'}`} className="ml-auto rounded-full p-1.5 text-[#9CA3AF] hover:text-rose-300">
            <Flag size={18} />
          </button>
        )}
      </header>
      {loading ? <SkeletonGroup label="Loading profile"><ProfileSkeleton /></SkeletonGroup> : error && !profile ? (
        <p role="alert" className="px-5 py-12 text-center text-sm text-rose-300">{error}</p>
      ) : (
        <>
          <div className="flex items-center gap-5 px-5 py-6">
            <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1C2230] text-2xl font-bold">
              {profile?.avatar_url ? <img src={profile.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : (profile?.username || 'M').slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="flex items-center gap-1 text-lg font-bold">
                <span className="truncate">{profile?.full_name || `@${profile?.username || 'Member'}`}</span>
                <VerifiedBadge verified={Boolean(profile?.is_verified) && !isBlocked} size={17} />
              </h1>
              <p className="mt-0.5 text-sm text-[#9CA3AF]">@{profile?.username || 'member'}</p>
              {!isBlocked && travelStats && <RatingSummary stats={travelStats} className="mt-1" />}
              {!isBlocked && !isOwnProfile && !travelStats && profile?.privacy_settings?.trips_private === true && (
                <p className="mt-1 flex items-center gap-1 text-[11px] text-[#9CA3AF]"><Lock size={11} />Trips are private</p>
              )}
              <div className="mt-3 flex gap-2">
                {!isOwnProfile && <button disabled={busy || isBlocked} onClick={() => void toggleFollow()} className={`rounded-lg px-4 py-2 text-xs font-semibold ${isFollowing || isPending ? 'border border-white/[0.07] text-[#F3F4F6]' : 'bg-[#F59E0B] text-[#07090E]'} disabled:opacity-50`}>{isFollowing ? 'Following' : isPending ? 'Requested' : 'Follow'}</button>}
                {!isOwnProfile && !isBlocked && <button onClick={() => onMessage?.(profileId)} className="flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#10141D] px-3 py-2 text-xs font-semibold"><MessageCircle size={14} />Message</button>}
              </div>
            </div>
          </div>
          {profile?.bio && !isBlocked && <p className="px-5 pb-4 text-left text-sm text-[#F3F4F6]/90">{profile.bio}</p>}
          {(interests.length > 0 || places.length > 0) && (
            <div className="space-y-3 px-5 pb-5">
              <TagList items={interests} tone="accent" />
              {places.length > 0 && (
                <p className="flex items-start gap-1.5 text-xs leading-5 text-[#9CA3AF]">
                  <MapPin size={13} className="mt-0.5 shrink-0 text-[#F59E0B]" />
                  <span><span className="font-semibold text-[#F3F4F6]">Been to: </span>{places.join(' · ')}</span>
                </p>
              )}
            </div>
          )}
          {error && <p role="alert" className="px-5 pb-3 text-sm text-rose-300">{error}</p>}
          {isBlocked ? (
            <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
              <Lock size={30} className="text-[#9CA3AF]" />
              <h2 className="mt-3 font-semibold">This profile is unavailable</h2>
            </div>
          ) : isPrivateLocked ? (
            <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full border border-white/[0.07]"><Lock size={28} /></span>
              <h2 className="mt-4 text-base font-bold">This Account is Private</h2>
              <p className="mt-1 max-w-xs text-sm text-[#9CA3AF]">Follow this account to see their photos and videos.</p>
              {isPending && <p className="mt-3 text-xs text-[#9CA3AF]">Your follow request is waiting for approval.</p>}
            </div>
          ) : (
            <div className="border-t border-white/[0.07]">
              {posts.length ? <div className="grid grid-cols-3 gap-[2px]">{posts.map((post) => (
                <div key={post.id} className="aspect-square bg-[#10141D]">
                  {post.media?.[0] && <img src={post.media[0]} alt={post.caption || ''} loading="lazy" decoding="async" className="h-full w-full object-cover" />}
                </div>
              ))}</div> : <p className="py-14 text-center text-sm text-[#9CA3AF]">No posts yet.</p>}
            </div>
          )}
        </>
      )}
      {reportOpen && (
        <ReportSheet
          supabase={supabase}
          currentUser={currentUser}
          reportedUserId={profileId}
          subject={profile?.username ? `@${profile.username}` : 'traveller'}
          onClose={() => setReportOpen(false)}
        />
      )}
    </section>
  );
};

export default PublicProfileSection;
