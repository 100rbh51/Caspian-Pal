import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, Archive, ArrowLeft, Bookmark, Check, ChevronDown, ChevronLeft,
  ChevronRight, CirclePlus, Copy, Eye, EyeOff, ExternalLink, Film, Grid3X3,
  Heart, ImagePlus, Lock, LogOut, Menu, MessageCircle, Music2, Pin, Plus,
  QrCode, Repeat2, Search, Settings, Share2, Shield, Tag, Users, X
} from 'lucide-react';
import QRCode from 'qrcode';
import { supabase as defaultSupabase } from './supabase';

const MEDIA_BUCKET = 'social-media';
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
const MAX_HIGHLIGHT_COVER_BYTES = 10 * 1024 * 1024;
const DEFAULT_PRIVACY_SETTINGS = {
  account_suggestions: true,
  show_activity_status: true,
  read_receipts: true,
  hide_like_counts: false,
  allow_remix: true,
  allow_story_sharing: true,
  tagging: 'everyone',
  manual_tag_approval: false,
  who_can_comment: 'everyone',
  hide_story_from: []
};

const getMediaUrl = (db, path) => {
  if (!path) return '';
  return db?.storage?.from(MEDIA_BUCKET)?.getPublicUrl(path)?.data?.publicUrl || '';
};

const relativeTime = (value) => {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return '';
  const elapsed = Math.max(0, Date.now() - timestamp);
  if (elapsed < 60_000) return 'Just now';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  if (elapsed < 604_800_000) return `${Math.floor(elapsed / 86_400_000)}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

const Avatar = ({ profile, size = 'h-10 w-10', ring = false, className = '' }) => {
  const username = profile?.username || profile?.full_name || '';
  return (
    <span className={`${size} ${ring ? 'bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 p-[2px]' : 'bg-zinc-800'} inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}>
      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-sm font-semibold text-white">
        {profile?.avatar_url
          ? <img src={profile.avatar_url} alt="" className="h-full w-full object-cover" />
          : username.slice(0, 1).toUpperCase()}
      </span>
    </span>
  );
};

const formatError = (error, fallback) => error?.message || fallback;

const toHttpUrl = (value) => {
  const candidate = /^[a-z]+:\/\//i.test(value || '') ? value : `https://${value || ''}`;
  try {
    const url = new URL(candidate);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
};

const ProfileSection = ({
  currentUser = null,
  supabase = defaultSupabase,
  onNavigate = null,
  onSignOut = null,
  onCreatePost = null,
  onCreateReel = null,
  onCreateStory = null,
  onOpenOwnStory = null,
  onProfileUpdated = null,
  onPrivacyUpdated = null
}) => {
  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [reels, setReels] = useState([]);
  const [postsCount, setPostsCount] = useState(0);
  const [reelsCount, setReelsCount] = useState(0);
  const [activeStories, setActiveStories] = useState([]);
  const [expiredStories, setExpiredStories] = useState([]);
  const [highlights, setHighlights] = useState([]);
  const [reposts, setReposts] = useState([]);
  const [taggedPosts, setTaggedPosts] = useState([]);
  const [savedItems, setSavedItems] = useState([]);
  const [archivedPosts, setArchivedPosts] = useState([]);
  const [activityItems, setActivityItems] = useState([]);
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [discoverPeople, setDiscoverPeople] = useState([]);
  const [followerRows, setFollowerRows] = useState([]);
  const [followingRows, setFollowingRows] = useState([]);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [followingIds, setFollowingIds] = useState([]);
  const [loading, setLoading] = useState(Boolean(currentUser?.id));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeTab, setActiveTab] = useState('posts');
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [controlPanel, setControlPanel] = useState('');
  const [membersPanel, setMembersPanel] = useState('');
  const [membersBusyId, setMembersBusyId] = useState('');
  const [followBusyId, setFollowBusyId] = useState('');
  const [pendingFollowIds, setPendingFollowIds] = useState([]);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [peopleManagerMode, setPeopleManagerMode] = useState('');
  const [managerSearch, setManagerSearch] = useState('');
  const [managerResults, setManagerResults] = useState([]);
  const [managerList, setManagerList] = useState([]);
  const [managerSearching, setManagerSearching] = useState(false);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [hideStoryOpen, setHideStoryOpen] = useState(false);
  const [hiddenWordsDraft, setHiddenWordsDraft] = useState('');
  const [sessionInfo, setSessionInfo] = useState(null);
  const [securityLoading, setSecurityLoading] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [profileDetail, setProfileDetail] = useState(null);
  const [detailComments, setDetailComments] = useState([]);
  const [detailComment, setDetailComment] = useState('');
  const [detailMediaIndex, setDetailMediaIndex] = useState(0);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailLiked, setDetailLiked] = useState(false);
  const [detailSaved, setDetailSaved] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    username: '', full_name: '', bio: '', website: '', category: '',
    profile_song: '', is_private: false
  });
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteIsActive, setNoteIsActive] = useState(false);
  const [highlightOpen, setHighlightOpen] = useState(false);
  const [highlightTitle, setHighlightTitle] = useState('');
  const [highlightStoryIds, setHighlightStoryIds] = useState([]);
  const [highlightCover, setHighlightCover] = useState(null);
  const [highlightCoverPreview, setHighlightCoverPreview] = useState('');
  const [highlightSaving, setHighlightSaving] = useState(false);
  const [highlightDetail, setHighlightDetail] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrLoading, setQrLoading] = useState(false);

  const userId = currentUser?.id || null;
  const db = supabase || defaultSupabase;
  const mountedRef = useRef(false);
  const avatarPreviewRef = useRef('');
  const highlightPreviewRef = useRef('');
  const activeOwnStory = activeStories.length > 0;
  const ownStoryIds = [...activeStories, ...expiredStories].map((story) => story.id);

  const setMessage = useCallback((message, isError = false) => {
    setNotice(message);
    if (isError) setError(message);
    else setError('');
    window.setTimeout(() => {
      if (mountedRef.current) {
        setNotice('');
        if (isError) setError('');
      }
    }, 4500);
  }, []);

  const checkResult = useCallback((result, label) => {
    if (result?.error) throw new Error(`${label}: ${result.error.message}`);
    return result?.data || [];
  }, []);

  const postWithUrls = useCallback((row) => ({
    ...row,
    media_urls: (row?.media_paths || []).map((path) => getMediaUrl(db, path))
  }), [db]);

  const reelWithUrls = useCallback((row) => ({
    ...row,
    media_urls: (row?.media_paths || []).map((path) => getMediaUrl(db, path)),
    video_url: getMediaUrl(db, row?.video_path || row?.media_paths?.[0])
  }), [db]);

  const fetchProfileData = useCallback(async (showSpinner = false) => {
    if (!userId || !db) return;
    if (showSpinner && mountedRef.current) setLoading(true);
    try {
      const now = new Date().toISOString();
      const [
        profileResult, ownPostsResult, ownReelsResult, activeStoriesResult,
        expiredStoriesResult, highlightsResult, repostRowsResult, taggedRowsResult,
        savedRowsResult, archivedRowsResult, likedRowsResult, commentedRowsResult,
        followerResult, followingResult, outgoingRequestsResult, peopleResult,
        blockedRowsResult
      ] = await Promise.all([
        db.from('profiles').select('*').eq('id', userId).maybeSingle(),
        db.from('posts').select('*', { count: 'exact' }).eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
        db.from('reels').select('*', { count: 'exact' }).eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
        db.from('stories').select('*').eq('user_id', userId).gt('expires_at', now).order('created_at', { ascending: true }).limit(200),
        db.from('stories').select('*').eq('user_id', userId).lte('expires_at', now).order('created_at', { ascending: false }).limit(200),
        db.from('story_highlights').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
        db.from('reposts').select('post_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(300),
        db.from('post_tags').select('post_id,created_at').eq('tagged_user_id', userId).order('created_at', { ascending: false }).limit(300),
        db.from('saved_posts').select('post_id,reel_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
        db.from('archived_posts').select('post_id,created_at', { count: 'exact' }).eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
        db.from('post_likes').select('post_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(300),
        db.from('post_comments').select('post_id,body,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(300),
        db.from('follows').select('follower_id,following_id,created_at,status', { count: 'exact' }).eq('following_id', userId).eq('status', 'accepted').order('created_at', { ascending: false }).limit(500),
        db.from('follows').select('follower_id,following_id,created_at,status', { count: 'exact' }).eq('follower_id', userId).eq('status', 'accepted').order('created_at', { ascending: false }).limit(500),
        db.from('follows').select('following_id').eq('follower_id', userId).eq('status', 'pending').limit(500),
        db.from('profiles').select('id,username,full_name,avatar_url,is_private,privacy_settings,blocked_users').neq('id', userId).order('created_at', { ascending: false }).limit(40),
        db.from('blocked_users').select('blocked_user_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(500)
      ]);

      const currentProfile = profileResult?.data;
      if (profileResult?.error) throw new Error(`Could not load profile: ${profileResult.error.message}`);
      const ownPosts = checkResult(ownPostsResult, 'Could not load posts').map(postWithUrls);
      const ownReels = checkResult(ownReelsResult, 'Could not load Reels').map(reelWithUrls);
      const activeRows = checkResult(activeStoriesResult, 'Could not load active stories');
      const expiredRows = checkResult(expiredStoriesResult, 'Could not load archived stories');
      const highlightRows = checkResult(highlightsResult, 'Could not load story highlights');
      const repostRows = checkResult(repostRowsResult, 'Could not load reposts');
      const tagRows = checkResult(taggedRowsResult, 'Could not load tagged posts');
      const savedRows = checkResult(savedRowsResult, 'Could not load saved content');
      const archivedRows = checkResult(archivedRowsResult, 'Could not load archived posts');
      const likedRows = checkResult(likedRowsResult, 'Could not load liked posts');
      const commentedRows = checkResult(commentedRowsResult, 'Could not load commented posts');
      const followerRowsRaw = checkResult(followerResult, 'Could not load followers');
      const followingRowsRaw = checkResult(followingResult, 'Could not load following');
      const outgoingRequests = checkResult(outgoingRequestsResult, 'Could not load follow requests');
      const peopleRows = checkResult(peopleResult, 'Could not load people');
      const blockedRows = checkResult(blockedRowsResult, 'Could not load blocked users');

      const postIds = [...new Set([
        ...repostRows.map((row) => row.post_id),
        ...tagRows.map((row) => row.post_id),
        ...savedRows.map((row) => row.post_id).filter(Boolean),
        ...archivedRows.map((row) => row.post_id),
        ...likedRows.map((row) => row.post_id),
        ...commentedRows.map((row) => row.post_id)
      ].filter(Boolean))];
      const reelIds = [...new Set(savedRows.map((row) => row.reel_id).filter(Boolean))];
      const relatedIds = [...new Set([
        ...followerRowsRaw.map((row) => row.follower_id),
        ...followingRowsRaw.map((row) => row.following_id),
        ...blockedRows.map((row) => row.blocked_user_id),
        ...(currentProfile?.blocked_users || []),
        ...(currentProfile?.close_friends || []),
        ...(currentProfile?.privacy_settings?.hide_story_from || [])
      ].filter(Boolean))];
      const [relatedProfilesResult, relatedPostsResult, relatedReelsResult] = await Promise.all([
        relatedIds.length
          ? db.from('profiles').select('id,username,full_name,avatar_url,is_private,privacy_settings').in('id', relatedIds)
          : Promise.resolve({ data: [], error: null }),
        postIds.length ? db.from('posts').select('*').in('id', postIds) : Promise.resolve({ data: [], error: null }),
        reelIds.length ? db.from('reels').select('*').in('id', reelIds) : Promise.resolve({ data: [], error: null })
      ]);
      const relatedProfiles = checkResult(relatedProfilesResult, 'Could not load member profiles');
      const relatedPosts = checkResult(relatedPostsResult, 'Could not load related posts').map(postWithUrls);
      const relatedReels = checkResult(relatedReelsResult, 'Could not load saved Reels').map(reelWithUrls);
      const profileMap = new Map(relatedProfiles.map((row) => [row.id, row]));
      const postMap = new Map([...ownPosts, ...relatedPosts].map((row) => [row.id, row]));
      const reelMap = new Map([...ownReels, ...relatedReels].map((row) => [row.id, row]));
      const archivedIds = new Set(archivedRows.map((row) => row.post_id));
      const activity = [
        ...likedRows.map((row) => ({ ...row, type: 'like', post: postMap.get(row.post_id) })),
        ...commentedRows.map((row) => ({ ...row, type: 'comment', post: postMap.get(row.post_id) }))
      ].filter((row) => row.post).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

      if (!mountedRef.current) return;
      setProfile(currentProfile || null);
      setPostsCount(Math.max(0, (ownPostsResult?.count ?? ownPosts.length) - (archivedRowsResult?.count ?? archivedRows.length)));
      setReelsCount(ownReelsResult?.count ?? ownReels.length);
      setNoteIsActive(Boolean(currentProfile?.profile_note
        && currentProfile?.note_expires_at
        && new Date(currentProfile.note_expires_at).getTime() > Date.now()));
      setPosts(ownPosts.filter((post) => !archivedIds.has(post.id)));
      setReels(ownReels);
      setActiveStories(activeRows.map((row) => ({ ...row, image_url: getMediaUrl(db, row.media_path) })));
      setExpiredStories(expiredRows.map((row) => ({ ...row, image_url: getMediaUrl(db, row.media_path) })));
      setHighlights(highlightRows.map((row) => ({ ...row, cover_url: getMediaUrl(db, row.cover_path) })));
      setReposts(repostRows.map((row) => postMap.get(row.post_id)).filter(Boolean));
      setTaggedPosts(tagRows.map((row) => postMap.get(row.post_id)).filter(Boolean));
      setSavedItems(savedRows.map((row) => {
        const content = row.post_id ? postMap.get(row.post_id) : reelMap.get(row.reel_id);
        return content ? { ...content, saved_at: row.created_at, saved_kind: row.post_id ? 'post' : 'reel' } : null;
      }).filter(Boolean));
      setArchivedPosts(archivedRows.map((row) => ({
        ...row,
        post: postMap.get(row.post_id)
      })).filter((row) => row.post));
      setActivityItems(activity);
      setFollowerRows(followerRowsRaw.map((row) => profileMap.get(row.follower_id)).filter(Boolean));
      setFollowingRows(followingRowsRaw.map((row) => profileMap.get(row.following_id)).filter(Boolean));
      setFollowersCount(followerResult?.count ?? followerRowsRaw.length);
      setFollowingCount(followingResult?.count ?? followingRowsRaw.length);
      setFollowingIds(followingRowsRaw.map((row) => row.following_id));
      setPendingFollowIds(outgoingRequests.map((row) => row.following_id));
      const currentBlockedIds = new Set([
        ...blockedRows.map((row) => row.blocked_user_id),
        ...(currentProfile?.blocked_users || [])
      ]);
      const currentMutedIds = new Set(currentProfile?.muted_users || []);
      setDiscoverPeople(peopleRows.filter((row) => row.privacy_settings?.account_suggestions !== false
        && !currentBlockedIds.has(row.id)
        && !currentMutedIds.has(row.id)
        && !(row.blocked_users || []).includes(userId)));
      setBlockedUsers([...currentBlockedIds].map((id) => profileMap.get(id) || { id }));
      setHiddenWordsDraft((currentProfile?.hidden_words || []).join('\n'));
      setError('');
    } catch (loadError) {
      if (mountedRef.current) setError(formatError(loadError, 'Could not load this profile.'));
    } finally {
      if (mountedRef.current && showSpinner) setLoading(false);
    }
  }, [checkResult, db, postWithUrls, reelWithUrls, userId]);

  const navigate = useCallback((tab) => {
    if (typeof onNavigate === 'function') onNavigate(tab);
  }, [onNavigate]);

  const openCreate = useCallback((kind) => {
    setCreateMenuOpen(false);
    if (kind === 'post') {
      if (typeof onCreatePost === 'function') onCreatePost();
      else navigate('create');
    } else if (kind === 'reel') {
      if (typeof onCreateReel === 'function') onCreateReel();
      else navigate('reels');
    } else if (typeof onCreateStory === 'function') {
      onCreateStory();
    } else {
      navigate('story');
    }
  }, [navigate, onCreatePost, onCreateReel, onCreateStory]);

  const signOut = useCallback(async () => {
    try {
      if (typeof onSignOut === 'function') await onSignOut();
      else {
        const { error: signOutError } = await db.auth.signOut();
        if (signOutError) throw signOutError;
      }
    } catch (signOutError) {
      setMessage(formatError(signOutError, 'Could not sign out.'), true);
    }
  }, [db, onSignOut, setMessage]);

  const updateFollow = useCallback(async (targetId) => {
    if (!userId || !targetId || targetId === userId || followBusyId) return;
    const alreadyFollowing = followingIds.includes(targetId);
    const requestPending = pendingFollowIds.includes(targetId);
    setFollowBusyId(targetId);
    try {
      if (alreadyFollowing || requestPending) {
        const { error: deleteError } = await db.from('follows').delete()
          .eq('follower_id', userId).eq('following_id', targetId);
        if (deleteError) throw deleteError;
        if (alreadyFollowing) {
          setFollowingIds((ids) => ids.filter((id) => id !== targetId));
          setFollowingCount((count) => Math.max(0, count - 1));
          setFollowingRows((rows) => rows.filter((row) => row.id !== targetId));
        }
        if (requestPending) setPendingFollowIds((ids) => ids.filter((id) => id !== targetId));
        setMessage(requestPending ? 'Follow request cancelled.' : 'Unfollowed.');
        return;
      }
      const target = [...discoverPeople, ...followerRows, ...followingRows].find((row) => row.id === targetId);
      let isPrivate = target?.is_private;
      if (typeof isPrivate !== 'boolean') {
        const { data: targetProfile, error: profileError } = await db.from('profiles')
          .select('is_private').eq('id', targetId).maybeSingle();
        if (profileError) throw profileError;
        isPrivate = Boolean(targetProfile?.is_private);
      }
      const status = isPrivate ? 'pending' : 'accepted';
      const { error: insertError } = await db.from('follows').insert({
        follower_id: userId,
        following_id: targetId,
        status
      });
      if (insertError) throw insertError;
      if (status === 'accepted') {
        setFollowingIds((ids) => [...new Set([...ids, targetId])]);
        setFollowingCount((count) => count + 1);
        setFollowingRows((rows) => [...rows, target].filter(Boolean));
      } else {
        setPendingFollowIds((ids) => [...new Set([...ids, targetId])]);
      }
      setMessage(isPrivate ? 'Follow request sent.' : 'Following.');
    } catch (followError) {
      setMessage(formatError(followError, 'Could not update follow status.'), true);
    } finally {
      setFollowBusyId('');
    }
  }, [db, discoverPeople, followerRows, followBusyId, followingIds, followingRows, pendingFollowIds, setMessage, userId]);

  const removeFollower = useCallback(async (targetId) => {
    if (!userId || !targetId || membersBusyId) return;
    setMembersBusyId(targetId);
    try {
      const { error: removeError } = await db.from('follows').delete()
        .eq('follower_id', targetId).eq('following_id', userId);
      if (removeError) throw removeError;
      setFollowerRows((rows) => rows.filter((row) => row.id !== targetId));
      setFollowersCount((count) => Math.max(0, count - 1));
      setMessage('Follower removed.');
    } catch (removeError) {
      setMessage(formatError(removeError, 'Could not remove follower.'), true);
    } finally {
      setMembersBusyId('');
    }
  }, [db, membersBusyId, setMessage, userId]);

  const setAvatarSelection = useCallback((file) => {
    if (avatarPreviewRef.current) URL.revokeObjectURL(avatarPreviewRef.current);
    avatarPreviewRef.current = '';
    setAvatarFile(null);
    setAvatarPreview('');
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type) || file.size > MAX_AVATAR_BYTES) {
      setMessage('Choose a JPG, PNG, WebP, or GIF image under 10 MB.', true);
      return;
    }
    const preview = URL.createObjectURL(file);
    avatarPreviewRef.current = preview;
    setAvatarFile(file);
    setAvatarPreview(preview);
  }, [setMessage]);

  const setHighlightCoverSelection = useCallback((file) => {
    if (highlightPreviewRef.current) URL.revokeObjectURL(highlightPreviewRef.current);
    highlightPreviewRef.current = '';
    setHighlightCover(null);
    setHighlightCoverPreview('');
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type) || file.size > MAX_HIGHLIGHT_COVER_BYTES) {
      setMessage('Choose a JPG, PNG, WebP, or GIF cover under 10 MB.', true);
      return;
    }
    const preview = URL.createObjectURL(file);
    highlightPreviewRef.current = preview;
    setHighlightCover(file);
    setHighlightCoverPreview(preview);
  }, [setMessage]);

  const openEditor = useCallback(() => {
    setEditForm({
      username: profile?.username || currentUser?.username || '',
      full_name: profile?.full_name || currentUser?.name || currentUser?.full_name || '',
      bio: profile?.bio || '',
      website: profile?.website || '',
      category: profile?.category || '',
      profile_song: profile?.profile_song || '',
      is_private: Boolean(profile?.is_private)
    });
    setAvatarSelection(null);
    setEditOpen(true);
  }, [currentUser, profile, setAvatarSelection]);

  const saveProfile = useCallback(async (event) => {
    event?.preventDefault();
    if (!userId || editSaving) return;
    const nextUsername = editForm.username.trim().replace(/^@/, '').toLowerCase();
    const website = editForm.website.trim();
    if (!/^[a-z0-9._]{3,30}$/.test(nextUsername)) {
      setMessage('Username must be 3–30 characters using letters, numbers, periods, or underscores.', true);
      return;
    }
    if (editForm.bio.length > 150) {
      setMessage('Bio must be 150 characters or fewer.', true);
      return;
    }
    if (website && !toHttpUrl(website)) {
      setMessage('Enter a valid website address using HTTP or HTTPS.', true);
      return;
    }
    setEditSaving(true);
    let uploadedPath = '';
    try {
      const { data: duplicate, error: usernameError } = await db.from('profiles')
        .select('id').ilike('username', nextUsername).neq('id', userId).limit(1).maybeSingle();
      if (usernameError) throw usernameError;
      if (duplicate) {
        setMessage('That username is already taken.', true);
        return;
      }
      let avatarUrl = profile?.avatar_url || currentUser?.avatar_url || null;
      if (avatarFile) {
        const extension = avatarFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        uploadedPath = `${userId}/avatars/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await db.storage.from(MEDIA_BUCKET).upload(uploadedPath, avatarFile, {
          contentType: avatarFile.type,
          upsert: false
        });
        if (uploadError) throw uploadError;
        avatarUrl = getMediaUrl(db, uploadedPath);
      }
      const values = {
        id: userId,
        username: nextUsername,
        full_name: editForm.full_name.trim().slice(0, 100) || null,
        bio: editForm.bio.trim().slice(0, 150) || null,
        website: website || null,
        category: editForm.category.trim().slice(0, 40) || null,
        profile_song: editForm.profile_song.trim().slice(0, 180) || null,
        is_private: Boolean(editForm.is_private),
        avatar_url: avatarUrl
      };
      const { data: savedProfile, error: updateError } = await db.from('profiles')
        .upsert(values, { onConflict: 'id' }).select('*').single();
      if (updateError) throw updateError;
      setProfile(savedProfile);
      if (typeof onPrivacyUpdated === 'function') onPrivacyUpdated(savedProfile);
      setNoteIsActive(Boolean(savedProfile.profile_note
        && savedProfile.note_expires_at
        && new Date(savedProfile.note_expires_at).getTime() > Date.now()));
      setEditOpen(false);
      setAvatarFile(null);
      setAvatarPreview('');
      if (typeof onProfileUpdated === 'function') {
        onProfileUpdated({
          username: savedProfile.username,
          avatar_url: savedProfile.avatar_url,
          name: savedProfile.full_name,
          full_name: savedProfile.full_name
        });
      }
      setMessage('Profile updated.');
      void fetchProfileData(false);
    } catch (saveError) {
      if (uploadedPath) {
        const { error: cleanupError } = await db.storage.from(MEDIA_BUCKET).remove([uploadedPath]);
        if (cleanupError) console.error('Could not remove an unused profile image:', cleanupError);
      }
      setMessage(formatError(saveError, 'Could not update profile.'), true);
    } finally {
      setEditSaving(false);
    }
  }, [avatarFile, currentUser, db, editForm, editSaving, fetchProfileData, onPrivacyUpdated, onProfileUpdated, profile, setMessage, userId]);

  const saveNote = useCallback(async (event, overrideNote) => {
    event?.preventDefault();
    if (!userId || noteSaving) return;
    const note = (typeof overrideNote === 'string' ? overrideNote : noteDraft).trim().slice(0, 60);
    setNoteSaving(true);
    try {
      const values = {
        profile_note: note || null,
        note_expires_at: note ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null
      };
      const { data, error: updateError } = await db.from('profiles')
        .update(values).eq('id', userId).select('*').single();
      if (updateError) throw updateError;
      setProfile(data);
      setNoteIsActive(Boolean(data.profile_note && data.note_expires_at));
      setNoteOpen(false);
      setMessage(note ? 'Note shared for 24 hours.' : 'Note removed.');
    } catch (saveError) {
      setMessage(formatError(saveError, 'Could not update your note.'), true);
    } finally {
      setNoteSaving(false);
    }
  }, [db, noteDraft, noteSaving, setMessage, userId]);

  const createHighlight = useCallback(async (event) => {
    event?.preventDefault();
    if (!userId || highlightSaving) return;
    const title = highlightTitle.trim().slice(0, 32);
    const storyIds = [...new Set(highlightStoryIds)];
    if (!title || !storyIds.length || storyIds.length > 100) {
      setMessage('Add a name and choose between 1 and 100 stories.', true);
      return;
    }
    setHighlightSaving(true);
    let uploadedPath = '';
    try {
      if (highlightCover) {
        const extension = highlightCover.name.split('.').pop()?.toLowerCase() || 'jpg';
        uploadedPath = `${userId}/highlights/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await db.storage.from(MEDIA_BUCKET).upload(uploadedPath, highlightCover, {
          contentType: highlightCover.type,
          upsert: false
        });
        if (uploadError) throw uploadError;
      }
      const { error: insertError } = await db.from('story_highlights').insert({
        user_id: userId,
        title,
        story_ids: storyIds,
        cover_path: uploadedPath || null
      });
      if (insertError) throw insertError;
      setHighlightOpen(false);
      setHighlightTitle('');
      setHighlightStoryIds([]);
      setHighlightCover(null);
      setHighlightCoverPreview('');
      setMessage('Highlight created.');
      void fetchProfileData(false);
    } catch (saveError) {
      if (uploadedPath) {
        const { error: cleanupError } = await db.storage.from(MEDIA_BUCKET).remove([uploadedPath]);
        if (cleanupError) console.error('Could not remove an unused highlight cover:', cleanupError);
      }
      setMessage(formatError(saveError, 'Could not create highlight.'), true);
    } finally {
      setHighlightSaving(false);
    }
  }, [db, fetchProfileData, highlightCover, highlightSaving, highlightStoryIds, highlightTitle, setMessage, userId]);

  const openMembers = useCallback((kind) => {
    setMembersPanel(kind);
  }, []);

  const savePrivacyPatch = useCallback(async (patch) => {
    if (!userId) throw new Error('Sign in before changing privacy settings.');
    const { data, error: updateError } = await db.from('profiles')
      .update(patch).eq('id', userId).select('*').single();
    if (updateError) throw updateError;
    setProfile(data);
    if (typeof onPrivacyUpdated === 'function') onPrivacyUpdated(data);
    return data;
  }, [db, onPrivacyUpdated, userId]);

  const updatePrivacySetting = useCallback(async (key, value) => {
    if (privacyBusy) return;
    setPrivacyBusy(true);
    try {
      const currentSettings = { ...DEFAULT_PRIVACY_SETTINGS, ...(profile?.privacy_settings || {}) };
      await savePrivacyPatch({ privacy_settings: { ...currentSettings, [key]: value } });
      setMessage('Privacy setting updated.');
    } catch (settingError) {
      setMessage(formatError(settingError, 'Could not save privacy setting.'), true);
    } finally {
      setPrivacyBusy(false);
    }
  }, [privacyBusy, profile, savePrivacyPatch, setMessage]);

  const togglePrivacySetting = useCallback((key) => {
    const currentSettings = { ...DEFAULT_PRIVACY_SETTINGS, ...(profile?.privacy_settings || {}) };
    void updatePrivacySetting(key, !currentSettings[key]);
  }, [profile?.privacy_settings, updatePrivacySetting]);

  const toggleHiddenStoryFrom = useCallback((targetId) => {
    const hiddenIds = Array.isArray(profile?.privacy_settings?.hide_story_from)
      ? profile.privacy_settings.hide_story_from : [];
    void updatePrivacySetting('hide_story_from', hiddenIds.includes(targetId)
      ? hiddenIds.filter((id) => id !== targetId)
      : [...hiddenIds, targetId]);
  }, [profile, updatePrivacySetting]);

  const toggleProfileId = useCallback(async (field, targetId) => {
    if (!userId || !targetId || privacyBusy) return;
    const currentIds = Array.isArray(profile?.[field]) ? profile[field] : [];
    const hasId = currentIds.includes(targetId);
    const nextIds = hasId ? currentIds.filter((id) => id !== targetId) : [...currentIds, targetId];
    setPrivacyBusy(true);
    try {
      await savePrivacyPatch({ [field]: nextIds });
      if (field === (peopleManagerMode === 'muted' ? 'muted_users' : 'restricted_users')) {
        setManagerList((rows) => hasId
          ? rows.filter((row) => row.id !== targetId)
          : [...rows, discoverPeople.find((row) => row.id === targetId)].filter(Boolean));
      }
      setMessage(hasId ? 'Privacy list updated.' : 'User added to privacy list.');
    } catch (settingError) {
      setMessage(formatError(settingError, 'Could not update privacy list.'), true);
    } finally {
      setPrivacyBusy(false);
    }
  }, [discoverPeople, peopleManagerMode, privacyBusy, profile, savePrivacyPatch, setMessage, userId]);

  const togglePrivate = useCallback(async () => {
    if (!userId || !profile) return;
    try {
      const nextValue = !profile.is_private;
      const data = await savePrivacyPatch({ is_private: nextValue });
      setMessage(data.is_private ? 'Your account is private.' : 'Your account is public.');
    } catch (updateError) {
      setMessage(formatError(updateError, 'Could not update privacy.'), true);
    }
  }, [profile, savePrivacyPatch, setMessage, userId]);

  const toggleBlocked = useCallback(async (target) => {
    if (!userId || !target?.id) return;
    const blocked = blockedUsers.some((row) => row.id === target.id);
    const previousIds = [...new Set([
      ...(Array.isArray(profile?.blocked_users) ? profile.blocked_users : []),
      ...blockedUsers.map((row) => row.id)
    ])];
    const nextIds = blocked
      ? previousIds.filter((id) => id !== target.id)
      : [...new Set([...previousIds, target.id])];
    setMembersBusyId(target.id);
    try {
      await savePrivacyPatch({ blocked_users: nextIds });
      const result = blocked
        ? await db.from('blocked_users').delete().eq('user_id', userId).eq('blocked_user_id', target.id)
        : await db.from('blocked_users').insert({ user_id: userId, blocked_user_id: target.id });
      if (result.error) {
        await savePrivacyPatch({ blocked_users: previousIds });
        throw result.error;
      }
      setBlockedUsers((rows) => blocked ? rows.filter((row) => row.id !== target.id) : [...rows, target]);
      setMessage(blocked ? 'User unblocked.' : 'User blocked.');
    } catch (blockError) {
      setMessage(formatError(blockError, 'Could not update blocked users.'), true);
    } finally {
      setMembersBusyId('');
    }
  }, [blockedUsers, db, profile, savePrivacyPatch, setMessage, userId]);

  const searchManagedPeople = useCallback(async (event) => {
    event?.preventDefault();
    const term = managerSearch.trim().replace(/^@/, '');
    if (!term || !db) {
      setManagerResults([]);
      return;
    }
    setManagerSearching(true);
    try {
      const { data, error: searchError } = await db.from('profiles')
        .select('id,username,full_name,avatar_url,is_private')
        .neq('id', userId || '')
        .ilike('username', `%${term}%`)
        .limit(30);
      if (searchError) throw searchError;
      setManagerResults(data || []);
    } catch (searchError) {
      setMessage(formatError(searchError, 'Could not search profiles.'), true);
    } finally {
      setManagerSearching(false);
    }
  }, [db, managerSearch, setMessage, userId]);

  const toggleManagedPerson = useCallback(async (member) => {
    if (!member?.id || !peopleManagerMode) return;
    if (peopleManagerMode === 'blocked') {
      await toggleBlocked(member);
      return;
    }
    const field = peopleManagerMode === 'muted' ? 'muted_users' : 'restricted_users';
    await toggleProfileId(field, member.id);
  }, [peopleManagerMode, toggleBlocked, toggleProfileId]);

  const saveHiddenWords = useCallback(async (event) => {
    event?.preventDefault();
    if (privacyBusy) return;
    const words = [...new Set(hiddenWordsDraft.split(/[\n,]/).map((word) => word.trim().toLowerCase()).filter(Boolean))].slice(0, 100);
    setPrivacyBusy(true);
    try {
      await savePrivacyPatch({ hidden_words: words });
      setMessage('Hidden words updated.');
    } catch (saveError) {
      setMessage(formatError(saveError, 'Could not save hidden words.'), true);
    } finally {
      setPrivacyBusy(false);
    }
  }, [hiddenWordsDraft, privacyBusy, savePrivacyPatch, setMessage]);

  const loadSessionInfo = useCallback(async () => {
    if (!db?.auth?.getSession) return;
    setSecurityLoading(true);
    try {
      const { data, error: sessionError } = await db.auth.getSession();
      if (sessionError) throw sessionError;
      const session = data?.session;
      const userAgent = navigator.userAgent || 'Unknown browser';
      const browser = /Edg\//.test(userAgent) ? 'Microsoft Edge'
        : /Chrome\//.test(userAgent) ? 'Google Chrome'
          : /Firefox\//.test(userAgent) ? 'Mozilla Firefox'
            : /Safari\//.test(userAgent) && !/Chrome\//.test(userAgent) ? 'Safari'
              : 'Current browser';
      setSessionInfo({
        browser,
        device: /Mobile|Android|iPhone|iPad/i.test(userAgent) ? 'Mobile device' : 'Desktop device',
        expiresAt: session?.expires_at ? new Date(session.expires_at * 1000).toLocaleString() : 'Unavailable',
        email: session?.user?.email || currentUser?.email || ''
      });
    } catch (sessionError) {
      setMessage(formatError(sessionError, 'Could not load session information.'), true);
    } finally {
      setSecurityLoading(false);
    }
  }, [currentUser, db, setMessage]);

  const signOutOtherSessions = useCallback(async () => {
    if (!db?.auth?.signOut) return;
    setSecurityLoading(true);
    try {
      const { error: signOutError } = await db.auth.signOut({ scope: 'others' });
      if (signOutError) throw signOutError;
      setMessage('Other sessions have been signed out.');
      await loadSessionInfo();
    } catch (signOutError) {
      setMessage(formatError(signOutError, 'Could not sign out other sessions.'), true);
    } finally {
      setSecurityLoading(false);
    }
  }, [db, loadSessionInfo, setMessage]);

  const changePassword = useCallback(async (event) => {
    event?.preventDefault();
    if (!db?.auth?.updateUser || passwordSaving) return;
    if (passwordDraft.length < 8) {
      setMessage('Choose a password with at least 8 characters.', true);
      return;
    }
    if (passwordDraft !== passwordConfirm) {
      setMessage('The password confirmation does not match.', true);
      return;
    }
    setPasswordSaving(true);
    try {
      const { error: passwordError } = await db.auth.updateUser({ password: passwordDraft });
      if (passwordError) throw passwordError;
      setPasswordDraft('');
      setPasswordConfirm('');
      setMessage('Password updated.');
    } catch (passwordError) {
      setMessage(formatError(passwordError, 'Could not update password.'), true);
    } finally {
      setPasswordSaving(false);
    }
  }, [db, passwordConfirm, passwordDraft, passwordSaving, setMessage]);

  const updatePinnedPosts = useCallback(async (postId) => {
    if (!userId || !profile) return;
    const currentIds = Array.isArray(profile.pinned_post_ids) ? profile.pinned_post_ids : [];
    const alreadyPinned = currentIds.includes(postId);
    if (!alreadyPinned && currentIds.length >= 3) {
      setMessage('You can pin up to 3 posts.', true);
      return;
    }
    const nextIds = alreadyPinned ? currentIds.filter((id) => id !== postId) : [postId, ...currentIds];
    const { data, error: updateError } = await db.from('profiles')
      .update({ pinned_post_ids: nextIds }).eq('id', userId).select('*').single();
    if (updateError) {
      setMessage(formatError(updateError, 'Could not update pinned posts.'), true);
      return;
    }
    setProfile(data);
    setMessage(alreadyPinned ? 'Post unpinned.' : 'Post pinned to your profile.');
  }, [db, profile, setMessage, userId]);

  const toggleArchivePost = useCallback(async (post, archived) => {
    if (!userId || !post?.id) return;
    const result = archived
      ? await db.from('archived_posts').delete().eq('user_id', userId).eq('post_id', post.id)
      : await db.from('archived_posts').insert({ user_id: userId, post_id: post.id });
    if (result.error) {
      setMessage(formatError(result.error, 'Could not update archive.'), true);
      return;
    }
    setProfileDetail(null);
    setMessage(archived ? 'Post restored.' : 'Post archived.');
    void fetchProfileData(false);
  }, [db, fetchProfileData, setMessage, userId]);

  const openDetail = useCallback(async (item, kind = 'post') => {
    if (!item?.id || !userId) return;
    setProfileDetail({ ...item, detail_kind: kind });
    setDetailMediaIndex(0);
    setDetailComments([]);
    setDetailComment('');
    setDetailLoading(true);
    setDetailLiked(false);
    setDetailSaved(false);
    try {
      const likeTable = kind === 'reel' ? 'reel_likes' : 'post_likes';
      const saveTable = kind === 'reel' ? 'reel_saves' : 'post_saves';
      const idColumn = kind === 'reel' ? 'reel_id' : 'post_id';
      const commentTable = kind === 'reel' ? 'reel_comments' : 'post_comments';
      const [likeResult, saveResult, commentsResult] = await Promise.all([
        db.from(likeTable).select(idColumn).eq(idColumn, item.id).eq('user_id', userId).maybeSingle(),
        db.from(saveTable).select(idColumn).eq(idColumn, item.id).eq('user_id', userId).maybeSingle(),
        db.from(commentTable).select('*').eq(idColumn, item.id).order('created_at', { ascending: true }).limit(500)
      ]);
      if (likeResult.error) throw likeResult.error;
      if (saveResult.error) throw saveResult.error;
      if (commentsResult.error) throw commentsResult.error;
      if (!mountedRef.current) return;
      setDetailLiked(Boolean(likeResult.data));
      setDetailSaved(Boolean(saveResult.data));
      setDetailComments(commentsResult.data || []);
    } catch (detailError) {
      setMessage(formatError(detailError, 'Could not load post activity.'), true);
    } finally {
      if (mountedRef.current) setDetailLoading(false);
    }
  }, [db, setMessage, userId]);

  const toggleDetailLike = useCallback(async () => {
    if (!profileDetail || detailBusy || !userId) return;
    const kind = profileDetail.detail_kind;
    const table = kind === 'reel' ? 'reel_likes' : 'post_likes';
    const idColumn = kind === 'reel' ? 'reel_id' : 'post_id';
    const targetCount = kind === 'reel' ? 'likes_count' : 'likes_count';
    setDetailBusy(true);
    try {
      const result = detailLiked
        ? await db.from(table).delete().eq(idColumn, profileDetail.id).eq('user_id', userId)
        : await db.from(table).insert({ [idColumn]: profileDetail.id, user_id: userId });
      if (result.error) throw result.error;
      const change = detailLiked ? -1 : 1;
      setDetailLiked(!detailLiked);
      setProfileDetail((current) => current ? {
        ...current,
        [targetCount]: Math.max(0, (current[targetCount] || 0) + change)
      } : current);
      if (kind === 'reel') setReels((rows) => rows.map((row) => row.id === profileDetail.id
        ? { ...row, likes_count: Math.max(0, (row.likes_count || 0) + change) } : row));
      else setPosts((rows) => rows.map((row) => row.id === profileDetail.id
        ? { ...row, likes_count: Math.max(0, (row.likes_count || 0) + change) } : row));
    } catch (likeError) {
      setMessage(formatError(likeError, 'Could not update like.'), true);
    } finally {
      setDetailBusy(false);
    }
  }, [db, detailBusy, detailLiked, profileDetail, setMessage, userId]);

  const toggleDetailSave = useCallback(async () => {
    if (!profileDetail || detailBusy || !userId) return;
    const kind = profileDetail.detail_kind;
    const table = kind === 'reel' ? 'reel_saves' : 'post_saves';
    const idColumn = kind === 'reel' ? 'reel_id' : 'post_id';
    setDetailBusy(true);
    try {
      const result = detailSaved
        ? await db.from(table).delete().eq(idColumn, profileDetail.id).eq('user_id', userId)
        : await db.from(table).insert({ [idColumn]: profileDetail.id, user_id: userId });
      if (result.error) throw result.error;
      setDetailSaved(!detailSaved);
      setSavedItems((items) => detailSaved
        ? items.filter((item) => !(item.id === profileDetail.id && item.saved_kind === kind))
        : [{ ...profileDetail, saved_at: new Date().toISOString(), saved_kind: kind }, ...items]);
    } catch (saveError) {
      setMessage(formatError(saveError, 'Could not update saved content.'), true);
    } finally {
      setDetailBusy(false);
    }
  }, [db, detailBusy, detailSaved, profileDetail, setMessage, userId]);

  const submitDetailComment = useCallback(async (event) => {
    event?.preventDefault();
    const body = detailComment.trim();
    if (!profileDetail || !body || detailBusy || !userId) return;
    const kind = profileDetail.detail_kind;
    const table = kind === 'reel' ? 'reel_comments' : 'post_comments';
    const idColumn = kind === 'reel' ? 'reel_id' : 'post_id';
    setDetailBusy(true);
    try {
      const { data, error: insertError } = await db.from(table).insert({
        [idColumn]: profileDetail.id,
        user_id: userId,
        username: profile?.username || currentUser?.username,
        avatar_url: profile?.avatar_url || currentUser?.avatar_url || null,
        body
      }).select('*').single();
      if (insertError) throw insertError;
      setDetailComments((rows) => [...rows, data]);
      setDetailComment('');
      setProfileDetail((current) => current ? {
        ...current,
        comments_count: (current.comments_count || 0) + 1
      } : current);
      if (kind === 'reel') {
        setReels((rows) => rows.map((row) => row.id === profileDetail.id
          ? { ...row, comments_count: (row.comments_count || 0) + 1 } : row));
      } else {
        setPosts((rows) => rows.map((row) => row.id === profileDetail.id
          ? { ...row, comments_count: (row.comments_count || 0) + 1 } : row));
      }
    } catch (commentError) {
      setMessage(formatError(commentError, 'Could not post your comment.'), true);
    } finally {
      setDetailBusy(false);
    }
  }, [currentUser, db, detailBusy, detailComment, profile, profileDetail, setMessage, userId]);

  const shareProfile = useCallback(async () => {
    const shareUsername = profile?.username || currentUser?.username || '';
    const shareUrl = shareUsername ? `https://caspianpal.me/@${encodeURIComponent(shareUsername)}` : '';
    if (!shareUrl) {
      setMessage('Set a username before sharing your profile.', true);
      return;
    }
    try {
      if (navigator.share) await navigator.share({ title: `@${shareUsername} on Caspian Pal`, url: shareUrl });
      else {
        await navigator.clipboard.writeText(shareUrl);
        setMessage('Profile link copied.');
      }
    } catch (shareError) {
      if (shareError?.name !== 'AbortError') setMessage(formatError(shareError, 'Could not share profile.'), true);
    }
  }, [currentUser?.username, profile?.username, setMessage]);

  const copyProfileLink = useCallback(async () => {
    const copyUsername = profile?.username || currentUser?.username || '';
    const copyUrl = copyUsername ? `https://caspianpal.me/@${encodeURIComponent(copyUsername)}` : '';
    if (!copyUrl) {
      setMessage('Set a username before copying your profile link.', true);
      return;
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.');
      await navigator.clipboard.writeText(copyUrl);
      setMessage('Profile link copied.');
    } catch (copyError) {
      setMessage(formatError(copyError, 'Could not copy profile link.'), true);
    }
  }, [currentUser?.username, profile?.username, setMessage]);

  const renderBio = useCallback((bio) => {
    const parts = (bio || '').split(/(@[a-zA-Z0-9._]+|#[a-zA-Z0-9_]+)/g);
    return parts.map((part, index) => {
      if (/^[@#]/.test(part)) {
        return <button key={`${part}-${index}`} onClick={() => navigate('search')} className="text-sky-400">{part}</button>;
      }
      return <React.Fragment key={`bio-${index}`}>{part}</React.Fragment>;
    });
  }, [navigate]);

  const renderGrid = useCallback((items, kind = 'post', emptyText = 'Nothing here yet.') => {
    if (loading) return <p className="col-span-3 py-12 text-center text-sm text-zinc-500">Loading…</p>;
    if (!items.length) return <p className="col-span-3 px-5 py-14 text-center text-sm text-zinc-500">{emptyText}</p>;
    const pinnedIds = Array.isArray(profile?.pinned_post_ids) ? profile.pinned_post_ids : [];
    const sortedItems = kind === 'post'
      ? [...items].sort((a, b) => pinnedIds.indexOf(a.id) >= 0
        ? (pinnedIds.indexOf(b.id) >= 0 ? pinnedIds.indexOf(a.id) - pinnedIds.indexOf(b.id) : -1)
        : pinnedIds.indexOf(b.id) >= 0 ? 1 : new Date(b.created_at) - new Date(a.created_at))
      : items;
    return (
      <div className={`grid grid-cols-3 gap-[2px] ${kind === 'reel' ? 'items-start' : ''}`}>
        {sortedItems.map((item) => {
          const src = kind === 'reel' ? item.video_url || item.media_urls?.[0] : item.media_urls?.[0];
          const isVideo = kind === 'reel'
            ? item.media_type !== 'slideshow'
            : item.media_type === 'video';
          return (
            <button
              type="button"
              key={item.id}
              onClick={() => openDetail(item, kind)}
              className={`group relative block w-full overflow-hidden bg-zinc-900 text-left ${kind === 'reel' ? 'aspect-[9/16]' : 'aspect-square'}`}
            >
              {src && isVideo
                ? <video src={src} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                : src
                  ? <img src={src} alt={item.caption || ''} loading="lazy" className="h-full w-full object-cover" />
                  : <span className="flex h-full w-full items-center justify-center text-zinc-600"><ImagePlus size={24} /></span>}
              {kind === 'reel' && <span className="absolute bottom-2 left-2 flex items-center gap-1 text-xs font-medium text-white drop-shadow"><Eye size={14} />{item.views_count || 0}</span>}
              {kind === 'post' && pinnedIds.includes(item.id) && <Pin size={16} className="absolute right-2 top-2 fill-white text-white drop-shadow" />}
              {item.media_urls?.length > 1 && <span className="absolute right-2 top-2 rounded bg-black/55 px-1.5 py-1 text-[10px] text-white">▧</span>}
              <span className="absolute inset-0 flex items-center justify-center gap-5 bg-black/35 text-sm font-semibold text-white opacity-0 transition group-hover:opacity-100">
                <span className="flex items-center gap-1"><Heart size={16} fill="white" />{item.likes_count || 0}</span>
                <span className="flex items-center gap-1"><MessageCircle size={16} fill="white" />{item.comments_count || 0}</span>
              </span>
            </button>
          );
        })}
      </div>
    );
  }, [loading, openDetail, profile]);

  const renderMemberRow = useCallback((member, kind) => {
    const isFollowing = followingIds.includes(member.id);
    const requestPending = pendingFollowIds.includes(member.id);
    const isBlocked = blockedUsers.some((row) => row.id === member.id);
    return (
      <div key={member.id} className="flex items-center gap-3 border-b border-zinc-800 py-3 last:border-0">
        <Avatar profile={member} />
        <div className="min-w-0 flex-1 text-left">
          <p className="truncate text-sm font-semibold text-white">{member.username ? `@${member.username}` : member.full_name || 'Member'}</p>
          {member.full_name && <p className="truncate text-xs text-zinc-500">{member.full_name}</p>}
        </div>
        {kind === 'followers'
          ? <button disabled={membersBusyId === member.id} onClick={() => void removeFollower(member.id)} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-100 disabled:opacity-50">Remove</button>
          : kind === 'blocked'
            ? <button disabled={membersBusyId === member.id} onClick={() => void toggleBlocked(member)} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-100 disabled:opacity-50">Unblock</button>
            : <button disabled={followBusyId === member.id} onClick={() => void updateFollow(member.id)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${isFollowing || requestPending ? 'border border-zinc-700 text-zinc-100' : 'bg-sky-500 text-white'}`}>
              {isFollowing ? 'Following' : requestPending ? 'Requested' : 'Follow'}
            </button>}
        {kind !== 'blocked' && <button aria-label={isBlocked ? 'Unblock user' : 'Block user'} onClick={() => void toggleBlocked(member)} className="p-1 text-zinc-500 hover:text-white"><Shield size={15} /></button>}
      </div>
    );
  }, [blockedUsers, followBusyId, followingIds, membersBusyId, pendingFollowIds, removeFollower, toggleBlocked, updateFollow]);

  const openControl = useCallback((panel) => {
    setAccountMenuOpen(false);
    setControlPanel(panel);
  }, []);

  const displayProfile = useMemo(() => profile || {
    id: userId,
    username: currentUser?.username || '',
    full_name: currentUser?.name || currentUser?.full_name || '',
    avatar_url: currentUser?.avatar_url || ''
  }, [currentUser, profile, userId]);
  const username = displayProfile?.username || '';
  const profileLink = username ? `https://caspianpal.me/@${encodeURIComponent(username)}` : '';

  useEffect(() => {
    mountedRef.current = true;
    if (userId) {
      const timer = window.setTimeout(() => {
        if (mountedRef.current) void fetchProfileData(true);
      }, 0);
      return () => {
        mountedRef.current = false;
        window.clearTimeout(timer);
      };
    }
    return () => { mountedRef.current = false; };
  }, [fetchProfileData, userId]);

  useEffect(() => {
    if (controlPanel !== 'people' || !peopleManagerMode) return;
    const field = peopleManagerMode === 'blocked'
      ? 'blocked_users'
      : peopleManagerMode === 'muted' ? 'muted_users' : 'restricted_users';
    const ids = peopleManagerMode === 'blocked'
      ? blockedUsers.map((member) => member.id)
      : (Array.isArray(profile?.[field]) ? profile[field] : []);
    if (!ids.length) return;
    let active = true;
    db.from('profiles').select('id,username,full_name,avatar_url,is_private').in('id', ids)
      .then(({ data, error: listError }) => {
        if (!active) return;
        if (listError) {
          setMessage(formatError(listError, 'Could not load managed accounts.'), true);
          return;
        }
        setManagerList(data || []);
      });
    return () => { active = false; };
  }, [blockedUsers, controlPanel, db, peopleManagerMode, profile, setMessage]);

  useEffect(() => {
    if (!profileLink) return undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      setQrLoading(true);
      QRCode.toDataURL(profileLink, {
        errorCorrectionLevel: 'M',
        margin: 2,
        width: 240,
        color: { dark: '#111318', light: '#ffffff' }
      }).then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      }).catch((qrError) => {
        if (active) setMessage(formatError(qrError, 'Could not generate profile QR code.'), true);
      }).finally(() => {
        if (active) setQrLoading(false);
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [profileLink, setMessage]);

  useEffect(() => () => {
    if (avatarPreviewRef.current) URL.revokeObjectURL(avatarPreviewRef.current);
    if (highlightPreviewRef.current) URL.revokeObjectURL(highlightPreviewRef.current);
  }, []);

  useEffect(() => {
    if (!profile?.profile_note || !profile?.note_expires_at) return undefined;
    const remaining = new Date(profile.note_expires_at).getTime() - Date.now();
    const timer = window.setTimeout(() => setNoteIsActive(false), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [profile?.note_expires_at, profile?.profile_note]);

  useEffect(() => {
    if (!userId || !db?.channel) return undefined;
    const channel = db.channel(`profile-stories-${userId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'stories',
        filter: `user_id=eq.${userId}`
      }, () => {
        void fetchProfileData(false);
      })
      .subscribe();
    return () => { void db.removeChannel(channel); };
  }, [db, fetchProfileData, userId]);

  useEffect(() => {
    if (!userId || !db?.channel) return undefined;
    const channel = db.channel(`profile-follows-${userId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'follows',
        filter: `following_id=eq.${userId}`
      }, () => { void fetchProfileData(false); })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'follows',
        filter: `follower_id=eq.${userId}`
      }, () => { void fetchProfileData(false); })
      .subscribe();
    return () => { void db.removeChannel(channel); };
  }, [db, fetchProfileData, userId]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setControlPanel('');
      setMembersPanel('');
      setProfileDetail(null);
      setHighlightDetail(null);
      setEditOpen(false);
      setNoteOpen(false);
      setHighlightOpen(false);
      setCreateMenuOpen(false);
      setAccountMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pinnedIds = Array.isArray(profile?.pinned_post_ids) ? profile.pinned_post_ids : [];
  const orderedPosts = [...posts].sort((a, b) => {
    const aIndex = pinnedIds.indexOf(a.id);
    const bIndex = pinnedIds.indexOf(b.id);
    if (aIndex >= 0 || bIndex >= 0) {
      if (aIndex < 0) return 1;
      if (bIndex < 0) return -1;
      return aIndex - bIndex;
    }
    return new Date(b.created_at) - new Date(a.created_at);
  });
  const storyRing = activeStories.some((story) => story.is_close_friends)
    ? 'border-2 border-emerald-500 p-[3px]'
    : activeOwnStory
      ? 'bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 p-[3px]'
      : 'border border-zinc-700 p-[3px]';
  const followersForPanel = membersPanel === 'followers'
    ? followerRows
    : membersPanel === 'following' ? followingRows
      : membersPanel === 'blocked' ? blockedUsers : discoverPeople;
  const privacySettings = { ...DEFAULT_PRIVACY_SETTINGS, ...(profile?.privacy_settings || {}) };
  const managedField = peopleManagerMode === 'muted' ? 'muted_users' : 'restricted_users';
  const managedIds = peopleManagerMode === 'blocked'
    ? new Set(blockedUsers.map((member) => member.id))
    : new Set(Array.isArray(profile?.[managedField]) ? profile[managedField] : []);
  const privacyToggles = [
    ['account_suggestions', 'Account suggestions', 'Allow your profile to appear in Discover and suggestions.'],
    ['show_activity_status', 'Show activity status', 'Let people you follow see when you are active.'],
    ['read_receipts', 'Read receipts', 'Allow Seen indicators in direct messages.'],
    ['hide_like_counts', 'Hide like and view counts', 'Hide public engagement totals on your posts.'],
    ['allow_remix', 'Allow remix', 'Allow other people to remix your content.'],
    ['allow_story_sharing', 'Allow story sharing', 'Allow other people to share your posts to stories.'],
    ['manual_tag_approval', 'Manually approve tags', 'Review tags before they appear on your profile.']
  ];

  return (
    <div className="relative min-h-full bg-black text-white">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-900 bg-black/95 px-4 py-3 backdrop-blur">
        <div className="relative">
          <button onClick={() => setAccountMenuOpen((open) => !open)} className="flex items-center gap-1 text-left" aria-expanded={accountMenuOpen}>
            <span className="max-w-[200px] truncate text-lg font-bold">{username ? `@${username}` : 'Set username'}</span>
            {profile?.is_private && <Lock size={15} className="text-zinc-300" />}
            <ChevronDown size={17} className={`transition-transform ${accountMenuOpen ? 'rotate-180' : ''}`} />
          </button>
          {accountMenuOpen && (
            <div className="absolute left-0 top-full mt-2 w-64 rounded-xl border border-zinc-800 bg-[#17191f] p-3 shadow-2xl">
              <p className="text-sm font-semibold">{displayProfile?.full_name || 'Your account'}</p>
              <p className="mt-1 text-xs text-zinc-400">{currentUser?.email || currentUser?.phone || ''}</p>
              <button onClick={openEditor} className="mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5"><Settings size={16} />Edit profile</button>
              <button onClick={() => void signOut()} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-rose-300 hover:bg-white/5"><LogOut size={16} />Sign out</button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-5">
          <button aria-label="Create" onClick={() => setCreateMenuOpen(true)} className="text-white"><Plus size={24} /></button>
          <button aria-label="Profile control center" onClick={() => openControl('control')} className="text-white"><Menu size={25} /></button>
        </div>
      </header>

      {error && !loading && <div role="alert" className="mx-4 mt-4 rounded-lg border border-rose-900 bg-rose-950/60 p-3 text-sm text-rose-200">{error}</div>}
      {loading ? (
        <div className="flex min-h-[50vh] items-center justify-center text-sm text-zinc-500">Loading profile…</div>
      ) : (
        <>
          <section className="px-4 pb-4 pt-5">
            <div className="flex items-center gap-5">
              <div className="relative shrink-0">
                <button onClick={() => {
                  if (!activeOwnStory) return;
                  if (typeof onOpenOwnStory === 'function') onOpenOwnStory();
                  else setHighlightDetail({ title: 'Your story', stories: activeStories });
                }} aria-label="Open your active story" className={`block h-[90px] w-[90px] rounded-full ${storyRing}`}>
                  <Avatar profile={displayProfile} size="h-full w-full" className="h-full w-full" />
                </button>
                <button onClick={() => { setNoteDraft(noteIsActive ? displayProfile.profile_note : ''); setNoteOpen(true); }} className="absolute -top-5 left-1/2 max-w-[130px] -translate-x-1/2 truncate rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[10px] text-zinc-200 shadow-lg">
                  {noteIsActive ? displayProfile.profile_note : 'Note…'}
                </button>
                <button onClick={() => openCreate('story')} aria-label="Add story" className="absolute bottom-0 right-0 flex h-7 w-7 items-center justify-center rounded-full border-[3px] border-black bg-sky-500 text-white"><Plus size={16} strokeWidth={3} /></button>
              </div>
              <div className="grid flex-1 grid-cols-3 text-center">
                <div><p className="text-lg font-semibold">{postsCount + reelsCount}</p><p className="text-xs text-zinc-400">Posts</p></div>
                <button onClick={() => openMembers('followers')} className="text-center"><p className="text-lg font-semibold">{followersCount}</p><p className="text-xs text-zinc-400">Followers</p></button>
                <button onClick={() => openMembers('following')} className="text-center"><p className="text-lg font-semibold">{followingCount}</p><p className="text-xs text-zinc-400">Following</p></button>
              </div>
            </div>

            <div className="mt-4 text-left">
              {displayProfile?.full_name && <h1 className="text-sm font-bold">{displayProfile.full_name}</h1>}
              {displayProfile?.category && <span className="mt-1 inline-block text-xs font-semibold text-zinc-400">{displayProfile.category}</span>}
              {displayProfile?.bio && <p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-zinc-100">{renderBio(displayProfile.bio)}</p>}
              {displayProfile?.website && toHttpUrl(displayProfile.website) && (
                <a className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-sky-400" href={toHttpUrl(displayProfile.website)} target="_blank" rel="noreferrer">
                  {displayProfile.website.replace(/^https?:\/\//i, '')}<ExternalLink size={13} />
                </a>
              )}
              {displayProfile?.profile_song && (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-zinc-800 px-3 py-2 text-xs text-zinc-300">
                  <Music2 size={15} />
                  {toHttpUrl(displayProfile.profile_song)
                    ? <audio controls preload="none" src={toHttpUrl(displayProfile.profile_song)} className="h-7 min-w-0 flex-1" />
                    : <span className="truncate">{displayProfile.profile_song}</span>}
                </div>
              )}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button onClick={openEditor} className="h-9 rounded-lg bg-zinc-800 text-sm font-semibold">Edit profile</button>
              <button onClick={() => void shareProfile()} className="h-9 rounded-lg bg-zinc-800 text-sm font-semibold">Share profile</button>
            </div>
          </section>

          <section aria-label="Story highlights" className="border-b border-zinc-900 px-4 pb-4">
            <div className="flex gap-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button onClick={() => { setHighlightTitle(''); setHighlightStoryIds([]); setHighlightOpen(true); }} className="w-[66px] shrink-0 text-center">
                <span className="mx-auto flex h-[62px] w-[62px] items-center justify-center rounded-full border border-zinc-700 bg-zinc-950 text-white"><CirclePlus size={28} strokeWidth={1.5} /></span>
                <span className="mt-1 block truncate text-[11px]">New</span>
              </button>
              {highlights.map((highlight) => {
                const firstStory = [...activeStories, ...expiredStories].find((story) => highlight.story_ids?.includes(story.id));
                const cover = highlight.cover_url || firstStory?.image_url;
                return (
                  <button key={highlight.id} onClick={() => setHighlightDetail({ ...highlight, stories: [...activeStories, ...expiredStories].filter((story) => highlight.story_ids?.includes(story.id)) })} className="w-[66px] shrink-0 text-center">
                    <span className="mx-auto block h-[62px] w-[62px] rounded-full border border-zinc-700 p-1">
                      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-zinc-900 text-lg text-zinc-500">
                        {cover ? <img src={cover} alt="" className="h-full w-full object-cover" /> : <ImagePlus size={20} />}
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-[11px]">{highlight.title}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="flex items-center justify-around border-b border-zinc-900">
            {[
              ['posts', Grid3X3, 'Posts'],
              ['reels', Film, 'Reels'],
              ['reposts', Repeat2, 'Reposts'],
              ['tagged', Tag, 'Tagged']
            ].map(([tab, Icon, label]) => (
              <button key={tab} onClick={() => setActiveTab(tab)} aria-label={label} className={`flex h-12 flex-1 items-center justify-center border-b ${activeTab === tab ? 'border-white text-white' : 'border-transparent text-zinc-500'}`}>
                <Icon size={20} strokeWidth={activeTab === tab ? 2.2 : 1.7} />
              </button>
            ))}
          </section>
          {activeTab === 'posts' && renderGrid(orderedPosts, 'post', 'No posts yet. Share a moment to get started.')}
          {activeTab === 'reels' && renderGrid(reels, 'reel', 'No Reels yet. Create your first Reel.')}
          {activeTab === 'reposts' && renderGrid(reposts, 'post', 'No reposts yet.')}
          {activeTab === 'tagged' && renderGrid(taggedPosts, 'post', 'No tagged posts yet.')}

          <section className="border-t border-zinc-900 px-4 py-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Discover people</h2>
              <button onClick={() => setDiscoverOpen((open) => !open)} className="text-xs font-semibold text-sky-400">{discoverOpen ? 'Hide' : 'See all'}</button>
            </div>
            {discoverOpen && (
              discoverPeople.length
                ? <div className="mt-2 divide-y divide-zinc-800">{discoverPeople.map((person) => renderMemberRow(person, 'discover'))}</div>
                : <p className="py-5 text-center text-sm text-zinc-500">No other profiles to show.</p>
            )}
          </section>
        </>
      )}

      {notice && <div role={error ? 'alert' : 'status'} className={`fixed bottom-20 left-1/2 z-[100] -translate-x-1/2 rounded-lg px-4 py-2 text-sm shadow-xl ${error ? 'bg-rose-900 text-white' : 'bg-zinc-100 text-zinc-950'}`}>{notice}</div>}

      {createMenuOpen && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-3" onClick={() => setCreateMenuOpen(false)}>
          <section className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#17191f] p-4" onClick={(event) => event.stopPropagation()}>
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-zinc-600" />
            <div className="mb-3 flex items-center justify-between"><h2 className="font-bold">Create</h2><button onClick={() => setCreateMenuOpen(false)} aria-label="Close"><X size={20} /></button></div>
            <button onClick={() => openCreate('post')} className="flex w-full items-center gap-3 border-b border-zinc-800 py-4 text-left"><ImagePlus size={20} />Post</button>
            <button onClick={() => openCreate('reel')} className="flex w-full items-center gap-3 border-b border-zinc-800 py-4 text-left"><Film size={20} />Reel</button>
            <button onClick={() => openCreate('story')} className="flex w-full items-center gap-3 py-4 text-left"><CirclePlus size={20} />Story</button>
          </section>
        </div>
      )}

      {!!controlPanel && (
        <div className="fixed inset-0 z-[75] flex justify-end bg-black/70" onClick={() => setControlPanel('')}>
          <section className="h-full w-full max-w-md overflow-y-auto border-l border-zinc-800 bg-[#111318] p-4" onClick={(event) => event.stopPropagation()}>
            <header className="mb-5 flex items-center gap-3 border-b border-zinc-800 pb-4">
              <button onClick={() => setControlPanel('')} aria-label="Close control center"><ArrowLeft size={20} /></button>
              <h2 className="text-lg font-bold">{controlPanel === 'control' ? 'Control center' : controlPanel === 'settings' ? 'Settings & privacy' : controlPanel === 'saved' ? 'Saved' : controlPanel === 'archive' ? 'Archive' : controlPanel === 'activity' ? 'Your activity' : controlPanel === 'qr' ? 'Profile QR code' : controlPanel === 'people' ? `${peopleManagerMode[0]?.toUpperCase()}${peopleManagerMode.slice(1)} accounts` : 'Blocked users'}</h2>
            </header>
            {controlPanel === 'control' && (
              <div className="space-y-1">
                <button onClick={() => { setControlPanel('settings'); void loadSessionInfo(); }} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Settings size={19} />Settings & privacy</button>
                <button onClick={() => setControlPanel('saved')} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Bookmark size={19} />Saved</button>
                <button onClick={() => setControlPanel('archive')} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Archive size={19} />Archive</button>
                <button onClick={() => setControlPanel('activity')} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Activity size={19} />Your activity</button>
                <button onClick={() => setControlPanel('qr')} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><QrCode size={19} />QR code</button>
                <button onClick={() => void signOut()} className="mt-4 flex w-full items-center gap-3 rounded-lg p-3 text-left text-rose-300 hover:bg-white/5"><LogOut size={19} />Sign out</button>
              </div>
            )}
            {controlPanel === 'settings' && (
              <div className="divide-y divide-zinc-800">
                <button onClick={() => void togglePrivate()} className="flex w-full items-center justify-between border-b border-zinc-800 py-4 text-left">
                  <span><span className="block text-sm font-semibold">Private account</span><span className="mt-1 block text-xs text-zinc-500">Only approved followers can see your posts and stories.</span></span>
                  <span className={`h-6 w-11 rounded-full p-1 ${profile?.is_private ? 'bg-sky-500' : 'bg-zinc-700'}`}><span className={`block h-4 w-4 rounded-full bg-white transition-transform ${profile?.is_private ? 'translate-x-5' : ''}`} /></span>
                </button>
                <section className="space-y-1 py-4">
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-zinc-500">Account and activity</h3>
                  {privacyToggles.map(([key, title, description]) => (
                    <button key={key} type="button" disabled={privacyBusy} onClick={() => togglePrivacySetting(key)} aria-pressed={Boolean(privacySettings[key])} className="flex w-full items-center justify-between gap-4 rounded-lg py-3 text-left disabled:opacity-50">
                      <span><span className="block text-sm font-semibold">{title}</span><span className="mt-1 block text-xs text-zinc-500">{description}</span></span>
                      <span className={`h-6 w-11 shrink-0 rounded-full p-1 ${privacySettings[key] ? 'bg-sky-500' : 'bg-zinc-700'}`}><span className={`block h-4 w-4 rounded-full bg-white transition-transform ${privacySettings[key] ? 'translate-x-5' : ''}`} /></span>
                    </button>
                  ))}
                </section>
                <section className="space-y-3 py-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Content and stories</h3>
                  <label className="block text-sm font-semibold">Tags and mentions
                    <select value={privacySettings.tagging} onChange={(event) => void updatePrivacySetting('tagging', event.target.value)} disabled={privacyBusy} className="mt-2 h-10 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm text-white">
                      <option value="everyone">Everyone</option><option value="people_you_follow">People you follow</option><option value="no_one">No one</option>
                    </select>
                  </label>
                  <label className="block text-sm font-semibold">Who can comment
                    <select value={privacySettings.who_can_comment} onChange={(event) => void updatePrivacySetting('who_can_comment', event.target.value)} disabled={privacyBusy} className="mt-2 h-10 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm text-white">
                      <option value="everyone">Everyone</option><option value="people_you_follow">People you follow</option><option value="your_followers">Your followers</option>
                    </select>
                  </label>
                  <button type="button" onClick={() => setCloseFriendsOpen(true)} className="flex w-full items-center gap-3 py-2 text-left text-sm"><Users size={17} />Close Friends <span className="ml-auto text-xs text-zinc-500">{(profile?.close_friends || []).length} selected</span><ChevronRight size={16} /></button>
                  <button type="button" onClick={() => setHideStoryOpen(true)} className="flex w-full items-center gap-3 py-2 text-left text-sm"><EyeOff size={17} />Hide story from <span className="ml-auto text-xs text-zinc-500">{(privacySettings.hide_story_from || []).length} selected</span><ChevronRight size={16} /></button>
                  <form onSubmit={saveHiddenWords} className="space-y-2">
                    <label className="block text-sm font-semibold" htmlFor="hidden-words">Hidden words</label>
                    <textarea id="hidden-words" rows={3} value={hiddenWordsDraft} onChange={(event) => setHiddenWordsDraft(event.target.value)} placeholder="One word or phrase per line" className="w-full rounded-lg border border-zinc-700 bg-black p-3 text-sm outline-none focus:border-sky-500" />
                    <p className="text-xs text-zinc-500">Comments containing these words are hidden from other viewers.</p>
                    <button disabled={privacyBusy} className="rounded-lg bg-zinc-800 px-4 py-2 text-xs font-semibold disabled:opacity-50">Save hidden words</button>
                  </form>
                </section>
                <section className="space-y-2 py-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">People management</h3>
                  {[
                    ['blocked', 'Blocked accounts', blockedUsers.length],
                    ['muted', 'Muted accounts', (profile?.muted_users || []).length],
                    ['restricted', 'Restricted users', (profile?.restricted_users || []).length]
                  ].map(([mode, label, count]) => (
                    <button key={mode} onClick={() => { setPeopleManagerMode(mode); setManagerSearch(''); setManagerResults([]); setManagerList([]); setControlPanel('people'); }} className="flex w-full items-center gap-2 rounded-lg py-2 text-left text-sm">
                      <Shield size={17} />{label}<span className="ml-auto text-xs text-zinc-500">{count}</span><ChevronRight size={16} />
                    </button>
                  ))}
                </section>
                <section className="space-y-3 py-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Security and login</h3>
                  <div className="rounded-lg bg-white/[0.03] p-3 text-sm">
                    <p className="font-semibold">{securityLoading ? 'Checking current session…' : `${sessionInfo?.browser || 'Current browser'} · ${sessionInfo?.device || 'Current device'}`}</p>
                    {sessionInfo?.email && <p className="mt-1 text-xs text-zinc-500">{sessionInfo.email}</p>}
                    {sessionInfo?.expiresAt && <p className="mt-1 text-xs text-zinc-500">Session expires: {sessionInfo.expiresAt}</p>}
                  </div>
                  <button type="button" disabled={securityLoading} onClick={() => void signOutOtherSessions()} className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-semibold disabled:opacity-50">Log out of all other sessions</button>
                  <form onSubmit={changePassword} className="space-y-2">
                    <input type="password" autoComplete="new-password" minLength={8} value={passwordDraft} onChange={(event) => setPasswordDraft(event.target.value)} placeholder="New password" className="h-10 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm outline-none focus:border-sky-500" />
                    <input type="password" autoComplete="new-password" minLength={8} value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} placeholder="Confirm new password" className="h-10 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm outline-none focus:border-sky-500" />
                    <button disabled={passwordSaving} className="rounded-lg bg-zinc-800 px-4 py-2 text-xs font-semibold disabled:opacity-50">{passwordSaving ? 'Updating…' : 'Change password'}</button>
                  </form>
                </section>
                <button onClick={() => void signOut()} className="flex w-full items-center gap-3 py-4 text-left text-rose-300"><LogOut size={18} />Sign out</button>
              </div>
            )}
            {controlPanel === 'people' && (
              <div>
                <form onSubmit={searchManagedPeople} className="mb-3 flex gap-2">
                  <input value={managerSearch} onChange={(event) => setManagerSearch(event.target.value)} placeholder="Search username" className="h-10 min-w-0 flex-1 rounded-lg border border-zinc-700 bg-black px-3 text-sm outline-none focus:border-sky-500" />
                  <button disabled={managerSearching || !managerSearch.trim()} className="rounded-lg bg-zinc-800 px-3 text-sm disabled:opacity-50">{managerSearching ? '…' : <Search size={17} />}</button>
                </form>
                {managerResults.map((member) => {
                  const isManaged = managedIds.has(member.id);
                  return <div key={member.id} className="flex items-center gap-3 border-b border-zinc-800 py-3">
                    <Avatar profile={member} />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">@{member.username || member.full_name || 'Member'}</span>
                    <button disabled={privacyBusy || membersBusyId === member.id} onClick={() => void toggleManagedPerson(member)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${isManaged ? 'border border-zinc-700' : 'bg-sky-500'} disabled:opacity-50`}>{isManaged ? 'Remove' : peopleManagerMode === 'muted' ? 'Mute' : peopleManagerMode === 'restricted' ? 'Restrict' : 'Block'}</button>
                  </div>;
                })}
                <h3 className="mb-1 mt-5 text-xs font-bold uppercase tracking-wide text-zinc-500">Currently {peopleManagerMode}</h3>
                {managerList.length ? managerList.map((member) => (
                  <div key={member.id} className="flex items-center gap-3 border-b border-zinc-800 py-3">
                    <Avatar profile={member} />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">@{member.username || member.full_name || 'Member'}</span>
                    <button onClick={() => void toggleManagedPerson(member)} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold">Remove</button>
                  </div>
                )) : <p className="py-5 text-center text-sm text-zinc-500">No accounts in this list.</p>}
              </div>
            )}
            {controlPanel === 'blocked' && (
              blockedUsers.length ? <div>{blockedUsers.map((member) => renderMemberRow(member, 'blocked'))}</div>
                : <p className="py-10 text-center text-sm text-zinc-500">You haven’t blocked anyone.</p>
            )}
            {controlPanel === 'saved' && (
              savedItems.length
                ? <div className="grid grid-cols-3 gap-1">
                    {savedItems.map((item) => {
                      const kind = item.saved_kind === 'reel' ? 'reel' : 'post';
                      const src = kind === 'reel' ? item.video_url || item.media_urls?.[0] : item.media_urls?.[0];
                      return <button key={`${kind}-${item.id}`} onClick={() => openDetail(item, kind)} className="aspect-square overflow-hidden bg-zinc-900">{src ? kind === 'reel' && item.media_type !== 'slideshow' ? <video src={src} muted playsInline preload="metadata" className="h-full w-full object-cover" /> : <img src={src} alt="" className="h-full w-full object-cover" /> : <Bookmark className="mx-auto text-zinc-500" />}</button>;
                    })}
                  </div>
                : <p className="py-10 text-center text-sm text-zinc-500">Posts and Reels you save appear here.</p>
            )}
            {controlPanel === 'archive' && (
              <div>
                <h3 className="mb-2 text-sm font-semibold">Archived posts</h3>
                {archivedPosts.length ? archivedPosts.map((row) => (
                  <div key={row.post.id} className="flex items-center gap-3 border-b border-zinc-800 py-3">
                    <button onClick={() => openDetail(row.post, 'post')} className="h-14 w-14 overflow-hidden bg-zinc-900">{row.post.media_urls?.[0] && <img src={row.post.media_urls[0]} alt="" className="h-full w-full object-cover" />}</button>
                    <p className="min-w-0 flex-1 truncate text-sm">{row.post.caption || 'Post'}</p>
                    <button onClick={() => void toggleArchivePost(row.post, true)} className="text-xs text-sky-400">Restore</button>
                  </div>
                )) : <p className="py-4 text-sm text-zinc-500">No archived posts.</p>}
                <h3 className="mb-2 mt-6 text-sm font-semibold">Expired stories</h3>
                {expiredStories.length
                  ? <div className="grid grid-cols-3 gap-1">{expiredStories.map((story) => <button key={story.id} onClick={() => setHighlightDetail({ title: 'Expired story', stories: [story] })} className="aspect-square overflow-hidden bg-zinc-900"><img src={story.image_url} alt="" className="h-full w-full object-cover" /></button>)}</div>
                  : <p className="py-4 text-sm text-zinc-500">No expired stories to show.</p>}
              </div>
            )}
            {controlPanel === 'activity' && (
              activityItems.length
                ? <div className="divide-y divide-zinc-800">{activityItems.map((item, index) => (
                    <button key={`${item.type}-${item.post_id}-${item.created_at}-${index}`} onClick={() => openDetail(item.post, 'post')} className="flex w-full items-center gap-3 py-3 text-left">
                      {item.post.media_urls?.[0] && <img src={item.post.media_urls[0]} alt="" className="h-12 w-12 rounded object-cover" />}
                      <span className="min-w-0 flex-1"><span className="block text-sm">{item.type === 'like' ? 'You liked a post' : `You commented: ${item.body}`}</span><span className="mt-1 block text-xs text-zinc-500">{relativeTime(item.created_at)}</span></span>
                      {item.type === 'like' ? <Heart size={17} /> : <MessageCircle size={17} />}
                    </button>
                  ))}</div>
                : <p className="py-10 text-center text-sm text-zinc-500">Your likes and comments will appear here.</p>
            )}
            {controlPanel === 'qr' && (
              <div className="flex flex-col items-center py-4 text-center">
                <p className="text-sm text-zinc-400">{username ? `Share @${username}'s profile` : 'Add a username to create a profile link.'}</p>
                {qrLoading ? <p className="my-8 text-sm text-zinc-500">Generating QR code…</p> : qrDataUrl && <img src={qrDataUrl} alt={`QR code for ${profileLink}`} className="my-6 h-60 w-60 rounded-xl bg-white p-2" />}
                {profileLink && <p className="mb-4 break-all text-sm font-semibold">{profileLink}</p>}
                <div className="grid w-full grid-cols-2 gap-2">
                  <button disabled={!profileLink} onClick={() => void copyProfileLink()} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-zinc-800 text-sm font-semibold disabled:opacity-40"><Copy size={16} />Copy link</button>
                  <button disabled={!profileLink} onClick={() => void shareProfile()} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-sky-500 text-sm font-semibold disabled:opacity-40"><Share2 size={16} />Share</button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {!!membersPanel && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 sm:items-center" onClick={() => setMembersPanel('')}>
          <section className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-zinc-800 bg-[#17191f] p-4 sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="mb-2 flex items-center justify-between"><h2 className="font-bold">{membersPanel === 'followers' ? `Followers · ${followersCount}` : membersPanel === 'following' ? `Following · ${followingCount}` : membersPanel === 'blocked' ? 'Blocked users' : 'Discover people'}</h2><button onClick={() => setMembersPanel('')} aria-label="Close"><X size={20} /></button></header>
            {followersForPanel.length ? followersForPanel.map((member) => renderMemberRow(member, membersPanel)) : <p className="py-12 text-center text-sm text-zinc-500">{membersPanel === 'followers' ? 'No followers yet.' : membersPanel === 'following' ? 'Not following anyone yet.' : 'No profiles to show.'}</p>}
          </section>
        </div>
      )}

      {(closeFriendsOpen || hideStoryOpen) && (
        <div className="fixed inset-0 z-[82] flex items-end justify-center bg-black/75 sm:items-center" onClick={() => { setCloseFriendsOpen(false); setHideStoryOpen(false); }}>
          <section className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-zinc-800 bg-[#17191f] p-4 sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="mb-3 flex items-center justify-between">
              <div><h2 className="font-bold">{closeFriendsOpen ? 'Close Friends' : 'Hide story from'}</h2><p className="mt-1 text-xs text-zinc-500">Choose from people who follow you.</p></div>
              <button onClick={() => { setCloseFriendsOpen(false); setHideStoryOpen(false); }} aria-label="Close"><X size={20} /></button>
            </header>
            {followerRows.length ? followerRows.map((member) => {
              const selected = closeFriendsOpen
                ? (profile?.close_friends || []).includes(member.id)
                : (privacySettings.hide_story_from || []).includes(member.id);
              return <button key={member.id} type="button" disabled={privacyBusy} onClick={() => closeFriendsOpen
                ? void toggleProfileId('close_friends', member.id)
                : toggleHiddenStoryFrom(member.id)} className="flex w-full items-center gap-3 border-b border-zinc-800 py-3 text-left disabled:opacity-50">
                <Avatar profile={member} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">@{member.username || member.full_name || 'Member'}</span>
                <span className={`flex h-5 w-5 items-center justify-center rounded-full border ${selected ? 'border-sky-500 bg-sky-500 text-white' : 'border-zinc-600 text-transparent'}`}><Check size={13} /></span>
              </button>;
            }) : <p className="py-12 text-center text-sm text-zinc-500">You need followers to manage this list.</p>}
          </section>
        </div>
      )}

      {editOpen && (
        <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/75 sm:items-center" onClick={() => !editSaving && setEditOpen(false)}>
          <form onSubmit={saveProfile} className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-2xl border border-zinc-800 bg-[#17191f] p-5 sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between"><h2 className="text-lg font-bold">Edit profile</h2><button type="button" onClick={() => setEditOpen(false)} aria-label="Close"><X size={20} /></button></header>
            <div className="flex items-center gap-4">
              <Avatar profile={{ ...displayProfile, avatar_url: avatarPreview || displayProfile?.avatar_url }} size="h-16 w-16" />
              <label className="cursor-pointer text-sm font-semibold text-sky-400">Change profile photo<input type="file" accept={IMAGE_TYPES.join(',')} className="hidden" onChange={(event) => setAvatarSelection(event.target.files?.[0] || null)} /></label>
            </div>
            {avatarPreview && <div className="flex items-center gap-3"><img src={avatarPreview} alt="Selected avatar preview" className="h-16 w-16 rounded-full object-cover" /><button type="button" onClick={() => setAvatarSelection(null)} className="text-sm text-rose-300">Remove</button></div>}
            {[
              ['username', 'Username', 30],
              ['full_name', 'Display name', 100],
              ['website', 'Website', 180],
              ['category', 'Category', 40],
              ['profile_song', 'Profile music title or audio URL', 180]
            ].map(([key, label, maxLength]) => (
              <label key={key} className="block text-xs font-semibold text-zinc-400">{label}
                <input value={editForm[key]} maxLength={maxLength} onChange={(event) => setEditForm((form) => ({ ...form, [key]: event.target.value }))} className="mt-1 h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm text-white outline-none focus:border-sky-500" />
              </label>
            ))}
            <label className="block text-xs font-semibold text-zinc-400">Bio
              <textarea value={editForm.bio} maxLength={150} rows={3} onChange={(event) => setEditForm((form) => ({ ...form, bio: event.target.value }))} className="mt-1 w-full resize-y rounded-lg border border-zinc-700 bg-black p-3 text-sm text-white outline-none focus:border-sky-500" />
              <span className="mt-1 block text-right text-[11px] text-zinc-500">{editForm.bio.length}/150</span>
            </label>
            <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={editForm.is_private} onChange={(event) => setEditForm((form) => ({ ...form, is_private: event.target.checked }))} className="accent-sky-500" />Private account</label>
            <button disabled={editSaving} className="h-11 w-full rounded-lg bg-sky-500 font-semibold text-white disabled:opacity-50">{editSaving ? 'Saving…' : 'Save changes'}</button>
          </form>
        </div>
      )}

      {noteOpen && (
        <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/75 sm:items-center" onClick={() => !noteSaving && setNoteOpen(false)}>
          <form onSubmit={saveNote} className="w-full max-w-md space-y-4 rounded-t-2xl border border-zinc-800 bg-[#17191f] p-5 sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between"><h2 className="font-bold">Profile note</h2><button type="button" onClick={() => setNoteOpen(false)} aria-label="Close"><X size={20} /></button></header>
            <textarea autoFocus maxLength={60} value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} placeholder="Share a thought…" rows={3} className="w-full resize-none rounded-lg border border-zinc-700 bg-black p-3 text-sm outline-none focus:border-sky-500" />
            <p className="text-right text-xs text-zinc-500">{noteDraft.length}/60 · visible for 24 hours</p>
            <button disabled={noteSaving} className="h-11 w-full rounded-lg bg-sky-500 font-semibold disabled:opacity-50">{noteSaving ? 'Saving…' : 'Share note'}</button>
            {noteIsActive && <button type="button" disabled={noteSaving} onClick={() => void saveNote(undefined, '')} className="w-full py-2 text-sm text-rose-300">Remove note</button>}
          </form>
        </div>
      )}

      {highlightOpen && (
        <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/75 sm:items-center" onClick={() => !highlightSaving && setHighlightOpen(false)}>
          <form onSubmit={createHighlight} className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-zinc-800 bg-[#17191f] p-5 sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between"><h2 className="font-bold">New highlight</h2><button type="button" onClick={() => setHighlightOpen(false)} aria-label="Close"><X size={20} /></button></header>
            <input maxLength={32} value={highlightTitle} onChange={(event) => setHighlightTitle(event.target.value)} placeholder="Highlight name" className="h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm outline-none focus:border-sky-500" />
            <label className="block text-sm font-semibold text-sky-400">Choose cover image<input type="file" accept={IMAGE_TYPES.join(',')} className="hidden" onChange={(event) => setHighlightCoverSelection(event.target.files?.[0] || null)} /></label>
            {highlightCoverPreview && <div className="flex items-center gap-3"><img src={highlightCoverPreview} alt="Highlight cover preview" className="h-16 w-16 rounded-full object-cover" /><button type="button" onClick={() => setHighlightCoverSelection(null)} className="text-sm text-rose-300">Remove</button></div>}
            <p className="text-xs text-zinc-400">Select stories to include. Expired stories remain available to you for highlights.</p>
            {[...activeStories, ...expiredStories].length
              ? <div className="grid grid-cols-3 gap-2">{[...activeStories, ...expiredStories].map((story) => (
                  <button type="button" key={story.id} onClick={() => {
                    if (!highlightStoryIds.includes(story.id) && highlightStoryIds.length >= 100) {
                      setMessage('Highlights can include up to 100 stories.', true);
                      return;
                    }
                    setHighlightStoryIds((ids) => ids.includes(story.id) ? ids.filter((id) => id !== story.id) : [...ids, story.id]);
                  }} className={`relative aspect-square overflow-hidden rounded-lg border ${highlightStoryIds.includes(story.id) ? 'border-sky-500' : 'border-zinc-800'}`}>
                    <img src={story.image_url} alt="" className="h-full w-full object-cover" />
                    {highlightStoryIds.includes(story.id) && <span className="absolute right-1 top-1 rounded-full bg-sky-500 p-1"><Check size={12} /></span>}
                  </button>
                ))}</div>
              : <p className="py-5 text-sm text-zinc-500">Upload a story before creating a highlight.</p>}
            <button disabled={highlightSaving || !ownStoryIds.length} className="h-11 w-full rounded-lg bg-sky-500 font-semibold disabled:opacity-50">{highlightSaving ? 'Creating…' : 'Create highlight'}</button>
          </form>
        </div>
      )}

      {!!profileDetail && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/80 sm:items-center" onClick={() => setProfileDetail(null)}>
          <section className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-zinc-800 bg-[#111318] sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-3"><h2 className="font-bold">{profileDetail.detail_kind === 'reel' ? 'Reel' : 'Post'}</h2><button onClick={() => setProfileDetail(null)} aria-label="Close"><X size={20} /></button></header>
            {profileDetail.media_urls?.[detailMediaIndex] && (
              <div className="relative bg-black">
                {(profileDetail.detail_kind === 'reel'
              ? profileDetail.media_type !== 'slideshow'
              : profileDetail.media_type === 'video')
              ? <video src={profileDetail.video_url || profileDetail.media_urls[detailMediaIndex]} controls playsInline className="mx-auto max-h-[55vh] w-full object-contain" />
              : <img src={profileDetail.media_urls[detailMediaIndex]} alt={profileDetail.caption || ''} onDoubleClick={() => void toggleDetailLike()} className="mx-auto max-h-[55vh] w-full object-contain" />}
              </div>
            )}
            {profileDetail.media_urls?.length > 1 && <div className="flex gap-2 overflow-x-auto p-2">{profileDetail.media_urls.map((src, index) => <button key={`${src}-${index}`} onClick={() => setDetailMediaIndex(index)} className={`h-16 w-16 shrink-0 overflow-hidden rounded border ${detailMediaIndex === index ? 'border-white' : 'border-transparent'}`}><img src={src} alt="" className="h-full w-full object-cover" /></button>)}</div>}
            <div className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex gap-4">
                  <button disabled={detailBusy} onClick={() => void toggleDetailLike()} aria-label={detailLiked ? 'Unlike' : 'Like'} className={detailLiked ? 'text-rose-500' : 'text-white'}><Heart size={23} fill={detailLiked ? 'currentColor' : 'none'} /></button>
                  <span className="flex items-center gap-1 text-sm text-zinc-300"><MessageCircle size={21} />{profileDetail.comments_count || 0}</span>
                </div>
                <button disabled={detailBusy} onClick={() => void toggleDetailSave()} aria-label={detailSaved ? 'Remove from saved' : 'Save'}><Bookmark size={22} fill={detailSaved ? 'currentColor' : 'none'} /></button>
              </div>
              <p className="mt-3 text-left text-sm font-semibold">{profileDetail.likes_count || 0} {(profileDetail.likes_count || 0) === 1 ? 'like' : 'likes'}</p>
              {profileDetail.caption && <p className="mt-2 text-left text-sm"><span className="mr-2 font-semibold">{profileDetail.username || username}</span>{renderBio(profileDetail.caption)}</p>}
              <p className="mt-2 text-left text-[11px] uppercase text-zinc-500">{relativeTime(profileDetail.created_at)}</p>
              <div className="mt-4 space-y-3 border-t border-zinc-800 pt-3">
                {detailLoading ? <p className="text-sm text-zinc-500">Loading comments…</p> : detailComments.map((comment) => (
                  <p key={comment.id} className="text-left text-sm"><span className="mr-2 font-semibold">{comment.username || 'Member'}</span>{comment.body}<span className="ml-2 text-xs text-zinc-500">{relativeTime(comment.created_at)}</span></p>
                ))}
                {!detailLoading && !detailComments.length && <p className="text-sm text-zinc-500">No comments yet.</p>}
              </div>
              <form onSubmit={submitDetailComment} className="mt-4 flex gap-2 border-t border-zinc-800 pt-3">
                <Avatar profile={displayProfile} size="h-8 w-8" />
                <input value={detailComment} onChange={(event) => setDetailComment(event.target.value)} placeholder="Add a comment…" maxLength={2000} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-500" />
                <button disabled={!detailComment.trim() || detailBusy} className="text-sm font-semibold text-sky-400 disabled:opacity-40">Post</button>
              </form>
              {profileDetail.user_id === userId && profileDetail.detail_kind === 'post' && (
                <div className="mt-4 flex gap-3 border-t border-zinc-800 pt-3">
                  <button onClick={() => void updatePinnedPosts(profileDetail.id)} className="text-sm text-zinc-300">{pinnedIds.includes(profileDetail.id) ? 'Unpin from profile' : 'Pin to profile'}</button>
                  <button onClick={() => void toggleArchivePost(profileDetail, false)} className="ml-auto text-sm text-zinc-300">Archive post</button>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {!!highlightDetail && (
        <div className="fixed inset-0 z-[92] flex items-center justify-center bg-black" onClick={() => setHighlightDetail(null)}>
          <section className="relative flex h-full w-full max-w-lg flex-col justify-center" onClick={(event) => event.stopPropagation()}>
            <header className="absolute left-0 right-0 top-0 z-10 flex items-center gap-3 p-4">
              <button onClick={() => setHighlightDetail(null)} aria-label="Close"><ChevronLeft size={24} /></button>
              <Avatar profile={displayProfile} size="h-9 w-9" />
              <div><p className="text-sm font-semibold">{username ? `@${username}` : displayProfile?.full_name}</p><p className="text-xs text-zinc-400">{highlightDetail.title}</p></div>
            </header>
            {highlightDetail.stories?.length
              ? <div className="flex h-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{highlightDetail.stories.map((story) => <img key={story.id} src={story.image_url} alt="" className="h-full w-full shrink-0 snap-center object-contain" />)}</div>
              : <p className="px-8 text-center text-zinc-400">These stories are no longer available.</p>}
            <button onClick={() => setHighlightDetail(null)} className="absolute right-4 top-4 rounded-full bg-black/50 p-2" aria-label="Close highlight"><X size={21} /></button>
          </section>
        </div>
      )}
    </div>
  );
};

export default ProfileSection;
