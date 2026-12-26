import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, Archive, ArrowLeft, BarChart3, Bookmark, Check, ChevronDown, ChevronLeft, CirclePlus, Clock3, Coins, Copy, Eye, ExternalLink, Grid3X3, Heart, ImagePlus, Lock, LogOut, Luggage, MapPin, Menu, MessageCircle, Music2, Pin, Plus, QrCode, Route, Settings, Share2, Shield, SquareUser, X
} from 'lucide-react';
import RepostIcon from './RepostIcon';
import QRCode from 'qrcode';
import ReelsIcon from './ReelsIcon';
import { compactCount } from './reels/reelsApi';
import { loadVerificationStatus } from './drawer/useDrawerStats';
import { CompletedTripsChip, IdStatusChip } from './profile/TravelBadges';
import { tripCoverFor } from './trips/tripCovers';
import { supabase as defaultSupabase } from './supabase';
import { prepareMediaForUpload } from './mediaUploadUtils';
import { DEFAULT_PRIVACY_SETTINGS } from './privacyDefaults';
import {
  TRIP_COLUMNS, TRIP_STAGES, formatDateRange, isMissingSchemaError, perPersonLabel, stageIndex, tripTiming, tripTitleOf
} from './tripUtils';
import { EmptyState, GridSkeleton, ListRowSkeleton, PlacesInput, ProfileSkeleton, Skeleton, SkeletonGroup, StatusPill, TagList, TripTypePicker, VerifiedBadge } from './travelUi';
import { errorReason, userError } from './userMessages';
import { USERNAME_HINT, USERNAME_MAX, USERNAME_RE, USERNAME_RULE, USERNAME_TAKEN, cleanUsername, usernameSaveError, usernameTaken } from './usernames';
import useNow from './useNow';
import { identityLimitError, nameChangeCounts, nameStatus, saveIdentity, usernameStatus } from './identityLimits';
import { noteBlocked } from './hiddenAuthors';
import { TextPostTile } from './home/PostExtras';
import HiddenAccountRow from './HiddenAccountRow';
import { useAccountStates } from './accountLifecycle';
import { useBackLayer } from './backStack';

const MEDIA_BUCKET = 'social-media';
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const PROFILE_TAB_TARGETS = ['reels', 'trips', 'journeys', 'posts', 'tagged'];
const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
const MAX_HIGHLIGHT_COVER_BYTES = 10 * 1024 * 1024;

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
    <span className={`${size} ${ring ? 'bg-[#2563EB] p-[2px]' : 'bg-zinc-800'} inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}>
      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-sm font-semibold text-white">
        {profile?.avatar_url
          ? <img src={profile.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          : username.slice(0, 1).toUpperCase()}
      </span>
    </span>
  );
};

// The fallback says what failed; a reason is added only when it helps (offline, or the app's own message).
const formatError = (error, fallback) => {
  const reason = errorReason(error);
  return reason === 'Try again.' ? fallback : `${fallback} ${reason}`;
};

const toHttpUrl = (value) => {
  const candidate = /^[a-z]+:\/\//i.test(value || '') ? value : `https://${value || ''}`;
  try {
    const url = new URL(candidate);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
};

const profileDataCache = new Map();

const ProfileSection = ({
  currentUser = null,
  viewerProfile = null,
  supabase = defaultSupabase,
  onNavigate = null,
  onSignOut = null,
  onCreatePost = null,
  onCreateReel = null,
  onOpenCreatorStudio = null,
  onOpenEarnings = null,
  onCreateStory = null,
  onOpenOwnStory = null,
  onOpenPost = null,
  onProfileUpdated = null,
  onPrivacyUpdated = null,
  onOpenJourney = null,
  onOpenTrip = null,
  onOpenTrips = null,
  onCreateTrip = null,
  onOpenProfile = null,
  onOpenSettings = null,
  onVerify = null,
  openRequest = null,
  refreshToken = 0,
  // False while another tab is on screen: Android back then leaves this tab's panels alone.
  isActive = true
}) => {
  const initialCache = currentUser?.id ? profileDataCache.get(currentUser.id) : null;
  const [profile, setProfile] = useState(initialCache?.profile ?? null);
  const [posts, setPosts] = useState(initialCache?.posts ?? []);
  const [reels, setReels] = useState(initialCache?.reels ?? []);
  const [postsCount, setPostsCount] = useState(initialCache?.postsCount ?? 0);
  const [reelsCount, setReelsCount] = useState(initialCache?.reelsCount ?? 0);
  const [activeStories, setActiveStories] = useState(initialCache?.activeStories ?? []);
  const [expiredStories, setExpiredStories] = useState(initialCache?.expiredStories ?? []);
  const [highlights, setHighlights] = useState(initialCache?.highlights ?? []);
  // Reposts are still cached for other screens. Tagged: posts you are tagged in, with the tag's status
  // (a "pending" one waits for you to approve it when "Approve tags first" is on).
  const [, setReposts] = useState(initialCache?.reposts ?? []);
  const [taggedPosts, setTaggedPosts] = useState(initialCache?.taggedPosts ?? []);
  const [tagBusyIds, setTagBusyIds] = useState([]);
  const [savedItems, setSavedItems] = useState(initialCache?.savedItems ?? []);
  const [archivedPosts, setArchivedPosts] = useState(initialCache?.archivedPosts ?? []);
  const [activityItems, setActivityItems] = useState(initialCache?.activityItems ?? []);
  const [blockedUsers, setBlockedUsers] = useState(initialCache?.blockedUsers ?? []);
  const [discoverPeople, setDiscoverPeople] = useState(initialCache?.discoverPeople ?? []);
  const [followerRows, setFollowerRows] = useState(initialCache?.followerRows ?? []);
  const [followingRows, setFollowingRows] = useState(initialCache?.followingRows ?? []);
  const [followersCount, setFollowersCount] = useState(initialCache?.followersCount ?? 0);
  const [followingCount, setFollowingCount] = useState(initialCache?.followingCount ?? 0);
  const [followingIds, setFollowingIds] = useState(initialCache?.followingIds ?? []);
  const [loading, setLoading] = useState(Boolean(currentUser?.id && !initialCache));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeTab, setActiveTab] = useState('reels');
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [controlPanel, setControlPanel] = useState('');
  // Screen time ("today") and the interaction limit depend on the clock, kept current while their panels are open.
  const now = useNow(60_000, controlPanel === 'activity');
  const [membersPanel, setMembersPanel] = useState('');
  const [membersBusyId, setMembersBusyId] = useState('');
  const [followBusyId, setFollowBusyId] = useState('');
  const [pendingFollowIds, setPendingFollowIds] = useState([]);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [hideStoryOpen, setHideStoryOpen] = useState(false);
  const [tripCount, setTripCount] = useState(null);
  const [completedCount, setCompletedCount] = useState(null);
  // Where your ID check stands: 'verified', 'pending', 'none', or '' until it loads.
  const [idStatus, setIdStatus] = useState('');
  const [savedTrips, setSavedTrips] = useState([]);
  const [savedTripsState, setSavedTripsState] = useState('idle');
  const [activityTab, setActivityTab] = useState('likes');
  const [profileDetail, setProfileDetail] = useState(null);
  const [detailComments, setDetailComments] = useState([]);
  const [detailComment, setDetailComment] = useState('');
  const [detailMediaIndex, setDetailMediaIndex] = useState(0);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailLiked, setDetailLiked] = useState(false);
  const [detailSaved, setDetailSaved] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const editNow = useNow(60_000, editOpen);
  const [editSaving, setEditSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    username: '', full_name: '', bio: '', website: '', category: '',
    profile_song: '', is_private: false, travel_interests: [], visited_places: []
  });
  const [journeys, setJourneys] = useState([]);
  const [journeysState, setJourneysState] = useState('idle');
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
  const hiddenStates = useAccountStates(db, [...followerRows, ...followingRows].filter((row) => row.hidden_account).map((row) => row.id));
  const mountedRef = useRef(false);
  const avatarPreviewRef = useRef('');
  const highlightPreviewRef = useRef('');
  const accountMenuRef = useRef(null);
  const refreshTokenRef = useRef(refreshToken);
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

  // A tag waiting for you: approve shows the post under Tagged, remove takes the tag off.
  const answerTag = useCallback(async (post, approve) => {
    if (!userId || tagBusyIds.includes(post.id)) return;
    setTagBusyIds((ids) => [...ids, post.id]);
    const request = approve
      ? db.from('post_tags').update({ status: 'accepted' }).eq('post_id', post.id).eq('tagged_user_id', userId)
      : db.from('post_tags').delete().eq('post_id', post.id).eq('tagged_user_id', userId);
    const { error: tagError } = await request;
    if (!mountedRef.current) return;
    setTagBusyIds((ids) => ids.filter((id) => id !== post.id));
    if (tagError) {
      setMessage(userError(approve ? 'The tag could not be approved.' : 'The tag could not be removed.', tagError), true);
      return;
    }
    setTaggedPosts((items) => (approve
      ? items.map((item) => (item.id === post.id ? { ...item, tag_status: 'accepted' } : item))
      : items.filter((item) => item.id !== post.id)));
    setMessage(approve ? 'Tag approved. The post shows under Tagged.' : 'Tag removed.');
  }, [db, setMessage, tagBusyIds, userId]);

  const checkResult = useCallback((result, label) => {
    if (result?.error) {
      console.error(`${label}:`, result.error.message);
      throw result.error;
    }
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
        likedReelRowsResult, commentedReelRowsResult,
        followerResult, followingResult, outgoingRequestsResult, peopleResult,
        blockedRowsResult
      ] = await Promise.all([
        db.from('profiles').select('*').eq('id', userId).maybeSingle(),
        db.from('posts').select('*', { count: 'exact' }).eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
        db.from('reels').select('*', { count: 'exact' }).eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
        db.from('stories').select('*').eq('user_id', userId).gt('expires_at', now).order('created_at', { ascending: true }).limit(200),
        db.from('stories').select('*').eq('user_id', userId).lte('expires_at', now).order('created_at', { ascending: false }).limit(200),
        db.from('story_highlights').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
        db.from('reposts').select('post_id,reel_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(300),
        db.from('post_tags').select('post_id,status,created_at').eq('tagged_user_id', userId).order('created_at', { ascending: false }).limit(300),
        db.from('saved_posts').select('post_id,reel_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
        db.from('archived_posts').select('post_id,created_at', { count: 'exact' }).eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
        db.from('post_likes').select('post_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(300),
        db.from('post_comments').select('post_id,body,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(300),
        db.from('reel_likes').select('reel_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(300),
        db.from('reel_comments').select('reel_id,body,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(300),
        db.from('follows').select('follower_id,following_id,created_at,status', { count: 'exact' }).eq('following_id', userId).eq('status', 'accepted').order('created_at', { ascending: false }).limit(500),
        db.from('follows').select('follower_id,following_id,created_at,status', { count: 'exact' }).eq('follower_id', userId).eq('status', 'accepted').order('created_at', { ascending: false }).limit(500),
        db.from('follows').select('following_id').eq('follower_id', userId).eq('status', 'pending').limit(500),
        db.from('profiles').select('id,username,full_name,avatar_url,is_private,privacy_settings,blocked_users').neq('id', userId).order('created_at', { ascending: false }).limit(40),
        db.from('blocked_users').select('blocked_user_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(500)
      ]);

      const currentProfile = profileResult?.data;
      if (profileResult?.error) {
        console.error('Could not load profile:', profileResult.error.message);
        throw profileResult.error;
      }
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
      const likedReelRows = checkResult(likedReelRowsResult, 'Could not load liked Reels');
      const commentedReelRows = checkResult(commentedReelRowsResult, 'Could not load Reel comments');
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
      const reelIds = [...new Set([
        ...repostRows.map((row) => row.reel_id),
        ...savedRows.map((row) => row.reel_id),
        ...likedReelRows.map((row) => row.reel_id),
        ...commentedReelRows.map((row) => row.reel_id)
      ].filter(Boolean))];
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
        ...commentedRows.map((row) => ({ ...row, type: 'comment', post: postMap.get(row.post_id) })),
        ...likedReelRows.map((row) => ({ ...row, type: 'like', content_kind: 'reel', post: reelMap.get(row.reel_id) })),
        ...commentedReelRows.map((row) => ({ ...row, type: 'comment', content_kind: 'reel', post: reelMap.get(row.reel_id) }))
      ].filter((row) => row.post).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

      if (!mountedRef.current) return;
      const nextPostsCount = Math.max(0, (ownPostsResult?.count ?? ownPosts.length) - (archivedRowsResult?.count ?? archivedRows.length));
      const nextReelsCount = ownReelsResult?.count ?? ownReels.length;
      const nextPosts = ownPosts.filter((post) => !archivedIds.has(post.id));
      const nextActiveStories = activeRows.map((row) => ({ ...row, image_url: getMediaUrl(db, row.media_path) }));
      const nextExpiredStories = expiredRows.map((row) => ({ ...row, image_url: getMediaUrl(db, row.media_path) }));
      const nextHighlights = highlightRows.map((row) => ({ ...row, cover_url: getMediaUrl(db, row.cover_path) }));
      const nextReposts = repostRows.map((row) => {
        const content = row.post_id ? postMap.get(row.post_id) : reelMap.get(row.reel_id);
        return content ? {
          ...content,
          repost_kind: row.reel_id ? 'reel' : 'post',
          reposted_at: row.created_at
        } : null;
      }).filter(Boolean);
      const nextTaggedPosts = tagRows.map((row) => {
        const post = postMap.get(row.post_id);
        return post ? { ...post, tag_status: row.status || 'accepted' } : null;
      }).filter(Boolean);
      const nextSavedItems = savedRows.map((row) => {
        const content = row.post_id ? postMap.get(row.post_id) : reelMap.get(row.reel_id);
        return content ? { ...content, saved_at: row.created_at, saved_kind: row.post_id ? 'post' : 'reel' } : null;
      }).filter(Boolean);
      const nextArchivedPosts = archivedRows.map((row) => ({
        ...row,
        post: postMap.get(row.post_id)
      })).filter((row) => row.post);
      // A follow whose profile can't be read is a deactivated or deleting account: it stays, unnamed.
      const nextFollowerRows = followerRowsRaw.filter((row) => row.follower_id).map((row) => profileMap.get(row.follower_id) || { id: row.follower_id, hidden_account: true });
      const nextFollowingRows = followingRowsRaw.filter((row) => row.following_id).map((row) => profileMap.get(row.following_id) || { id: row.following_id, hidden_account: true });
      const nextFollowersCount = followerResult?.count ?? followerRowsRaw.length;
      const nextFollowingCount = followingResult?.count ?? followingRowsRaw.length;
      const nextFollowingIds = followingRowsRaw.map((row) => row.following_id);
      const nextPendingFollowIds = outgoingRequests.map((row) => row.following_id);
      const currentBlockedIds = new Set([
        ...blockedRows.map((row) => row.blocked_user_id),
        ...(currentProfile?.blocked_users || [])
      ]);
      const currentMutedIds = new Set(currentProfile?.muted_users || []);
      const nextDiscoverPeople = peopleRows.filter((row) => row.privacy_settings?.account_suggestions !== false
        && !currentBlockedIds.has(row.id)
        && !currentMutedIds.has(row.id)
        && !(row.blocked_users || []).includes(userId));
      const nextBlockedUsers = [...currentBlockedIds].map((id) => profileMap.get(id) || { id });

      setProfile(currentProfile || null);
      setPostsCount(nextPostsCount);
      setReelsCount(nextReelsCount);
      setNoteIsActive(Boolean(currentProfile?.profile_note
        && currentProfile?.note_expires_at
        && new Date(currentProfile.note_expires_at).getTime() > Date.now()));
      setPosts(nextPosts);
      setReels(ownReels);
      setActiveStories(nextActiveStories);
      setExpiredStories(nextExpiredStories);
      setHighlights(nextHighlights);
      setReposts(nextReposts);
      setTaggedPosts(nextTaggedPosts);
      setSavedItems(nextSavedItems);
      setArchivedPosts(nextArchivedPosts);
      setActivityItems(activity);
      setFollowerRows(nextFollowerRows);
      setFollowingRows(nextFollowingRows);
      setFollowersCount(nextFollowersCount);
      setFollowingCount(nextFollowingCount);
      setFollowingIds(nextFollowingIds);
      setPendingFollowIds(nextPendingFollowIds);
      setDiscoverPeople(nextDiscoverPeople);
      setBlockedUsers(nextBlockedUsers);
      setError('');

      profileDataCache.set(userId, {
        profile: currentProfile || null,
        posts: nextPosts,
        reels: ownReels,
        postsCount: nextPostsCount,
        reelsCount: nextReelsCount,
        activeStories: nextActiveStories,
        expiredStories: nextExpiredStories,
        highlights: nextHighlights,
        reposts: nextReposts,
        taggedPosts: nextTaggedPosts,
        savedItems: nextSavedItems,
        archivedPosts: nextArchivedPosts,
        activityItems: activity,
        followerRows: nextFollowerRows,
        followingRows: nextFollowingRows,
        followersCount: nextFollowersCount,
        followingCount: nextFollowingCount,
        followingIds: nextFollowingIds,
        discoverPeople: nextDiscoverPeople,
        blockedUsers: nextBlockedUsers
      });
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
      city: profile?.city || '',
      profile_song: profile?.profile_song || '',
      is_private: Boolean(profile?.is_private),
      travel_interests: Array.isArray(profile?.travel_interests) ? profile.travel_interests : [],
      visited_places: Array.isArray(profile?.visited_places) ? profile.visited_places : []
    });
    setAvatarSelection(null);
    setEditOpen(true);
  }, [currentUser, profile, setAvatarSelection]);

  const saveProfile = useCallback(async (event) => {
    event?.preventDefault();
    if (!userId || editSaving) return;
    const nextUsername = editForm.username.trim().replace(/^@/, '').toLowerCase();
    const nextName = editForm.full_name.trim().slice(0, 100);
    const website = editForm.website.trim();
    if (!USERNAME_RE.test(nextUsername)) {
      setMessage(USERNAME_RULE, true);
      return;
    }
    // The username and name limits (20261231190000): say so before anything is uploaded.
    const usernameChanged = Boolean(profile) && nextUsername !== (profile.username || '');
    const nameChanged = Boolean(profile) && nextName !== String(profile.full_name || '').trim();
    const usernameLimit = usernameStatus(profile);
    const nameLimit = nameStatus(profile);
    if (usernameChanged && usernameLimit.locked) {
      setMessage(usernameLimit.hint, true);
      return;
    }
    if (nameChanged && nameLimit.locked && nameChangeCounts(profile?.full_name, nextName)) {
      setMessage(nameLimit.hint, true);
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
      if ((usernameChanged || !profile) && await usernameTaken(db, nextUsername, userId)) {
        setMessage(USERNAME_TAKEN, true);
        return;
      }
      let avatarUrl = profile?.avatar_url || currentUser?.avatar_url || null;
      if (avatarFile) {
        const uploadFile = await prepareMediaForUpload(avatarFile);
        const extension = uploadFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        uploadedPath = `${userId}/avatars/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await db.storage.from(MEDIA_BUCKET).upload(uploadedPath, uploadFile, {
          contentType: uploadFile.type,
          upsert: false
        });
        if (uploadError) throw uploadError;
        avatarUrl = getMediaUrl(db, uploadedPath);
      }
      // A new username or name goes through update_profile_identity first, so a limit stops the
      // save before the other fields change.
      let identity = null;
      if (usernameChanged || nameChanged) {
        const { data: savedIdentity, error: identityError } = await saveIdentity(db, userId, {
          username: usernameChanged ? nextUsername : null,
          fullName: nameChanged ? nextName : null
        });
        if (identityError) throw identityError;
        identity = savedIdentity;
      }
      const values = {
        id: userId,
        username: identity?.username ?? nextUsername,
        full_name: identity ? identity.full_name ?? null : nextName || null,
        bio: editForm.bio.trim().slice(0, 150) || null,
        website: website || null,
        category: editForm.category.trim().slice(0, 40) || null,
        profile_song: editForm.profile_song.trim().slice(0, 180) || null,
        is_private: Boolean(editForm.is_private),
        avatar_url: avatarUrl
      };
      // A home city, for people near you in Connect (20261231140000); older databases skip it.
      if (profile && Object.prototype.hasOwnProperty.call(profile, 'city')) {
        values.city = String(editForm.city || '').trim().replace(/\s+/g, ' ').slice(0, 60) || null;
      }
      // Travel fields exist once the trips migration has run; older databases skip them.
      if (profile && Object.prototype.hasOwnProperty.call(profile, 'travel_interests')) {
        values.travel_interests = editForm.travel_interests.slice(0, 20);
        values.visited_places = editForm.visited_places.slice(0, 60);
      }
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
      setMessage(identityLimitError(saveError) || usernameSaveError(saveError) || formatError(saveError, 'Could not update profile.'), true);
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
        const uploadFile = await prepareMediaForUpload(highlightCover);
        const extension = uploadFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        uploadedPath = `${userId}/highlights/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await db.storage.from(MEDIA_BUCKET).upload(uploadedPath, uploadFile, {
          contentType: uploadFile.type,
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
      if (field === 'close_friends') {
        const relationResult = hasId
          ? await db.from('close_friends').delete().eq('user_id', userId).eq('close_friend_id', targetId)
          : await db.from('close_friends').upsert({ user_id: userId, close_friend_id: targetId }, { onConflict: 'user_id,close_friend_id' });
        if (relationResult.error) {
          await savePrivacyPatch({ [field]: currentIds });
          throw relationResult.error;
        }
      }
      setMessage(hasId ? 'Privacy list updated.' : 'User added to privacy list.');
    } catch (settingError) {
      setMessage(formatError(settingError, 'Could not update privacy list.'), true);
    } finally {
      setPrivacyBusy(false);
    }
  }, [db, privacyBusy, profile, savePrivacyPatch, setMessage, userId]);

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
      noteBlocked(target.id, !blocked);
      setMessage(blocked ? 'User unblocked.' : 'User blocked.');
    } catch (blockError) {
      setMessage(formatError(blockError, 'Could not update blocked users.'), true);
    } finally {
      setMembersBusyId('');
    }
  }, [blockedUsers, db, profile, savePrivacyPatch, setMessage, userId]);

  const restoreExpiredStory = useCallback(async (story) => {
    if (!userId || !story?.id) return;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const { data, error: restoreError } = await db.from('stories')
      .update({ expires_at: expiresAt }).eq('id', story.id).eq('user_id', userId)
      .select('*').single();
    if (restoreError) {
      setMessage(formatError(restoreError, 'Could not restore this story.'), true);
      return;
    }
    setExpiredStories((rows) => rows.filter((row) => row.id !== story.id));
    setActiveStories((rows) => [...rows, { ...data, image_url: getMediaUrl(db, data.media_path) }]);
    setMessage('Story restored to your profile for 24 hours.');
  }, [db, setMessage, userId]);

  const loadSavedTrips = useCallback(async () => {
    if (!userId || !db) return;
    setSavedTripsState((state) => (state === 'ready' ? state : 'loading'));
    const { data: savedRows, error: savedError } = await db.from('saved_trips')
      .select('trip_id,created_at').eq('user_id', userId)
      .order('created_at', { ascending: false }).limit(100);
    if (!mountedRef.current) return;
    if (savedError) {
      setSavedTripsState(isMissingSchemaError(savedError) ? 'missing' : 'error');
      return;
    }
    const ids = (savedRows || []).map((row) => row.trip_id);
    if (!ids.length) {
      setSavedTrips([]);
      setSavedTripsState('ready');
      return;
    }
    const { data: tripRows, error: tripError } = await db.from('trips').select(TRIP_COLUMNS).in('id', ids);
    if (!mountedRef.current) return;
    if (tripError) {
      setSavedTripsState('error');
      return;
    }
    const byId = new Map((tripRows || []).map((trip) => [trip.id, trip]));
    setSavedTrips(ids.map((id) => byId.get(id)).filter(Boolean));
    setSavedTripsState('ready');
  }, [db, userId]);

  const loadTripCount = useCallback(async () => {
    if (!userId || !db) return;
    const [{ count, error: countError }, stats] = await Promise.all([
      db.from('trip_members').select('trip_id', { count: 'exact', head: true }).eq('user_id', userId),
      db.rpc('caspian_traveller_stats', { p_user_ids: [userId] })
    ]);
    if (!mountedRef.current) return;
    setTripCount(countError ? null : count || 0);
    setCompletedCount(stats.error ? null : Number(stats.data?.[0]?.completed_trips) || 0);
  }, [db, userId]);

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

  const undoProfileRepost = useCallback(async () => {
    if (!profileDetail?.repost_kind || detailBusy || !userId) return;
    const kind = profileDetail.repost_kind;
    const idColumn = kind === 'reel' ? 'reel_id' : 'post_id';
    setDetailBusy(true);
    try {
      const { error: deleteError } = await db.from('reposts').delete()
        .eq('user_id', userId)
        .eq(idColumn, profileDetail.id);
      if (deleteError) throw deleteError;
      setReposts((items) => items.filter((item) => !(item.id === profileDetail.id && item.repost_kind === kind)));
      setProfileDetail(null);
      setMessage('Repost removed.');
    } catch (repostError) {
      setMessage(formatError(repostError, 'Could not undo repost.'), true);
    } finally {
      setDetailBusy(false);
    }
  }, [db, detailBusy, profileDetail, setMessage, userId]);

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
      if (navigator.share) await navigator.share({ title: `${shareUsername} on Caspian`, url: shareUrl });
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

  // open: how a tile opens (default: this profile's own post view).
  const renderGrid = useCallback((items, kind = 'post', empty = 'Nothing here yet.', open = null) => {
    if (loading) return <div className="col-span-3"><SkeletonGroup label="Loading"><GridSkeleton tiles={6} /></SkeletonGroup></div>;
    if (!items.length) {
      const copy = typeof empty === 'string' ? { title: empty } : empty;
      return <EmptyState icon={kind === 'reel' ? ReelsIcon : Grid3X3} title={copy.title} description={copy.description} actionLabel={copy.actionLabel} onAction={copy.onAction} />;
    }
    const pinnedIds = Array.isArray(profile?.pinned_post_ids) ? profile.pinned_post_ids : [];
    const sortedItems = kind === 'post'
      ? [...items].sort((a, b) => pinnedIds.indexOf(a.id) >= 0
        ? (pinnedIds.indexOf(b.id) >= 0 ? pinnedIds.indexOf(a.id) - pinnedIds.indexOf(b.id) : -1)
        : pinnedIds.indexOf(b.id) >= 0 ? 1 : new Date(b.created_at) - new Date(a.created_at))
      : items;
    return (
      <div className={`grid grid-cols-3 gap-px ${kind === 'reel' || kind === 'repost' ? 'items-start' : ''}`}>
        {sortedItems.map((item) => {
          const itemKind = kind === 'repost' ? item.repost_kind : kind;
          const src = itemKind === 'reel' ? item.video_url || item.media_urls?.[0] : item.media_urls?.[0];
          const isVideo = itemKind === 'reel'
            ? item.media_type !== 'slideshow'
            : item.media_type === 'video';
          return (
            <button
              type="button"
              key={`${itemKind}-${item.id}`}
              // A post without photos (a poll or a quote) opens in the post viewer, which shows it in full.
              onClick={() => (open ? open(item) : itemKind === 'post' && !src && onOpenPost ? onOpenPost(item.id) : openDetail(item, itemKind))}
              className={`group relative block w-full overflow-hidden bg-zinc-900 text-left ${itemKind === 'reel' ? 'aspect-[9/16]' : 'aspect-square'}`}
            >
              {src && isVideo
                ? <video src={src} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                : src
                  ? <img src={src} alt={item.caption || ''} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  : itemKind === 'post' && item.caption
                    ? <TextPostTile post={item} />
                    : <span className="flex h-full w-full items-center justify-center text-zinc-600"><ImagePlus size={24} /></span>}
              {itemKind === 'reel' && <>
                <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-[linear-gradient(to_top,rgba(0,0,0,0.7),transparent)]" />
                <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[11px] font-semibold tabular-nums text-white drop-shadow"><Eye size={13} aria-hidden />{item.views_count || 0}</span>
              </>}
              {itemKind === 'post' && pinnedIds.includes(item.id) && <Pin size={16} className="absolute right-2 top-2 fill-white text-white drop-shadow" />}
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
  }, [loading, onOpenPost, openDetail, profile]);

  // Followers/Following rows open the traveller's public profile (closing the list first).
  const openMemberProfile = useCallback((memberId) => {
    setMembersPanel('');
    onOpenProfile(memberId);
  }, [onOpenProfile]);

  const renderMemberRow = useCallback((member, kind) => {
    if (member.hidden_account) {
      return (
        <div key={member.id} className="border-b border-zinc-800 py-3 last:border-0">
          <HiddenAccountRow
            state={hiddenStates[member.id]}
            size="h-10 w-10"
            trailing={kind === 'followers'
              ? <button type="button" disabled={membersBusyId === member.id} onClick={() => void removeFollower(member.id)} className="shrink-0 rounded-full border border-zinc-700 px-3.5 py-1.5 text-xs font-semibold text-zinc-100 disabled:opacity-50 cp-hit">Remove</button>
              : null}
          />
        </div>
      );
    }
    const isFollowing = followingIds.includes(member.id);
    const requestPending = pendingFollowIds.includes(member.id);
    const isBlocked = blockedUsers.some((row) => row.id === member.id);
    const isFollowList = kind === 'followers' || kind === 'following';
    const opensProfile = isFollowList && typeof onOpenProfile === 'function';
    const displayName = member.username ? member.username : member.full_name || 'Member';
    const info = (
      <>
        <Avatar profile={member} />
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-semibold text-white">{displayName}</span>
          {member.full_name && <span className="block truncate text-xs text-cp-faint">{member.full_name}</span>}
        </span>
      </>
    );
    return (
      <div
        key={member.id}
        onClick={opensProfile ? () => openMemberProfile(member.id) : undefined}
        className={`flex items-center gap-3 border-b border-zinc-800 py-3 last:border-0 ${opensProfile ? '-mx-2 cursor-pointer rounded-xl px-2 transition-colors hover:bg-white/[0.03] active:bg-white/[0.06]' : ''}`}
      >
        {opensProfile
          // The row handles the tap; this button gives keyboard and screen-reader users the same action.
          ? <button type="button" aria-label={`View ${displayName}'s profile`} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left">{info}</button>
          : info}
        {/* Action buttons stop propagation so they never also open the profile. */}
        {kind === 'followers'
          ? <button type="button" disabled={membersBusyId === member.id} onClick={(event) => { event.stopPropagation(); void removeFollower(member.id); }} className="shrink-0 rounded-full border border-zinc-700 px-3.5 py-1.5 text-xs font-semibold text-zinc-100 disabled:opacity-50 cp-hit">Remove</button>
          : kind === 'blocked'
            ? <button type="button" disabled={membersBusyId === member.id} onClick={(event) => { event.stopPropagation(); void toggleBlocked(member); }} className="shrink-0 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-100 disabled:opacity-50 cp-hit">Unblock</button>
            : <button type="button" disabled={followBusyId === member.id} onClick={(event) => { event.stopPropagation(); void updateFollow(member.id); }} className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${isFollowing || requestPending ? 'border border-zinc-700 text-zinc-100' : 'bg-sky-500 text-white'} cp-hit`}>
              {isFollowing ? 'Following' : requestPending ? 'Requested' : 'Follow'}
            </button>}
        {/* Blocking lives on the public profile; only the Discover people list keeps this shortcut. */}
        {kind === 'discover' && <button type="button" aria-label={isBlocked ? 'Unblock user' : 'Block user'} onClick={(event) => { event.stopPropagation(); void toggleBlocked(member); }} className="p-1 text-cp-faint hover:text-white"><Shield size={15} /></button>}
      </div>
    );
  }, [blockedUsers, followBusyId, followingIds, hiddenStates, membersBusyId, onOpenProfile, openMemberProfile, pendingFollowIds, removeFollower, toggleBlocked, updateFollow]);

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
      const hasCached = profileDataCache.has(userId);
      const timer = window.setTimeout(() => {
        if (mountedRef.current) void fetchProfileData(!hasCached);
      }, 0);
      return () => {
        mountedRef.current = false;
        window.clearTimeout(timer);
      };
    }
    return () => { mountedRef.current = false; };
  }, [fetchProfileData, userId]);

  useEffect(() => {
    if (refreshTokenRef.current === refreshToken) return;
    refreshTokenRef.current = refreshToken;
    void fetchProfileData(false);
  }, [fetchProfileData, refreshToken]);

  // "My Journeys": every trip this member hosts or joined, newest activity first.
  const loadJourneys = useCallback(async () => {
    if (!userId || !db) return;
    setJourneysState((state) => (state === 'ready' ? state : 'loading'));
    const { data: memberRows, error: memberError } = await db.from('trip_members')
      .select('trip_id,role').eq('user_id', userId).limit(200);
    if (!mountedRef.current) return;
    if (memberError) {
      setJourneysState(isMissingSchemaError(memberError) ? 'unavailable' : 'error');
      return;
    }
    const roles = new Map((memberRows || []).map((row) => [row.trip_id, row.role]));
    if (!roles.size) {
      setJourneys([]);
      setJourneysState('ready');
      return;
    }
    const { data: tripRows, error: tripError } = await db.from('trips')
      .select(TRIP_COLUMNS).in('id', [...roles.keys()]);
    if (!mountedRef.current) return;
    if (tripError) {
      setJourneysState('error');
      return;
    }
    const completed = (trip) => trip.status === 'Trip Completed';
    setJourneys((tripRows || [])
      .map((trip) => ({ ...trip, myRole: roles.get(trip.id) }))
      .sort((first, second) => {
        if (completed(first) !== completed(second)) return completed(first) ? 1 : -1;
        return completed(first)
          ? second.end_date.localeCompare(first.end_date)
          : first.start_date.localeCompare(second.start_date);
      }));
    setJourneysState('ready');
  }, [db, userId]);

  useEffect(() => {
    if (activeTab !== 'journeys' && activeTab !== 'trips') return undefined;
    const timer = window.setTimeout(() => { void loadJourneys(); }, 0);
    return () => window.clearTimeout(timer);
  }, [activeTab, loadJourneys, refreshToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadTripCount(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadTripCount, refreshToken]);

  // The ID check can change in the sheet or from a notification, so it is read again each time
  // the profile comes back on screen.
  const verifiedNow = Boolean(profile?.is_verified);
  useEffect(() => {
    if (!userId || !db || !isActive) return undefined;
    let cancelled = false;
    loadVerificationStatus(db, userId)
      .then((status) => { if (!cancelled) setIdStatus(status); })
      .catch((statusError) => { console.error('ID status load error:', statusError); });
    return () => { cancelled = true; };
  }, [db, isActive, refreshToken, userId, verifiedNow]);

  useEffect(() => {
    if (controlPanel !== 'saved') return undefined;
    const timer = window.setTimeout(() => { void loadSavedTrips(); }, 0);
    return () => window.clearTimeout(timer);
  }, [controlPanel, loadSavedTrips]);

  // The side drawer opens a specific part of the profile: { target, key }.
  const tabsRef = useRef(null);
  const [handledOpenRequestKey, setHandledOpenRequestKey] = useState(0);
  if (openRequest?.key && openRequest.key !== handledOpenRequestKey) {
    setHandledOpenRequestKey(openRequest.key);
    const { target } = openRequest;
    setAccountMenuOpen(false);
    if (PROFILE_TAB_TARGETS.includes(target)) {
      setControlPanel('');
      setMembersPanel('');
      setActiveTab(target);
    } else if (target === 'saved' || target === 'archive' || target === 'activity') {
      setMembersPanel('');
      setControlPanel(target);
    } else if (target === 'followers' || target === 'following') {
      setControlPanel('');
      setMembersPanel(target);
    }
  }
  // A request for a content tab also scrolls the tabs into view once that tab is showing.
  useEffect(() => {
    if (!openRequest?.key || !PROFILE_TAB_TARGETS.includes(openRequest.target)) return undefined;
    const timer = window.setTimeout(() => tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    return () => window.clearTimeout(timer);
  }, [openRequest]);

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
        color: { dark: '#09090B', light: '#ffffff' }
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
    if (!accountMenuOpen) return undefined;
    const closeOutside = (event) => {
      if (!accountMenuRef.current?.contains(event.target)) setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('touchstart', closeOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('touchstart', closeOutside);
    };
  }, [accountMenuOpen]);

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
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'reposts'
      }, () => { void fetchProfileData(false); })
      .subscribe();
    return () => { void db.removeChannel(channel); };
  }, [db, fetchProfileData, userId]);

  // Android back and Escape close the panel on top, one press at a time (a post opened from Saved
  // closes before Saved does). Sheets opened from a panel have their own layer and close first.
  const panelOpen = Boolean(controlPanel || membersPanel || profileDetail || highlightDetail || editOpen || noteOpen || highlightOpen || createMenuOpen || accountMenuOpen);
  useBackLayer(isActive && panelOpen, () => {
    if (highlightDetail) setHighlightDetail(null);
    else if (profileDetail) setProfileDetail(null);
    else if (highlightOpen) setHighlightOpen(false);
    else if (noteOpen) setNoteOpen(false);
    else if (editOpen) setEditOpen(false);
    else if (membersPanel) setMembersPanel('');
    else if (controlPanel) setControlPanel('');
    else if (createMenuOpen) setCreateMenuOpen(false);
    else setAccountMenuOpen(false);
  });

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
      ? 'bg-[#2563EB] p-[3px]'
      : 'border border-zinc-700 p-[3px]';
  const followersForPanel = membersPanel === 'followers'
    ? followerRows
    : membersPanel === 'following' ? followingRows
      : membersPanel === 'blocked' ? blockedUsers : discoverPeople;
  const privacySettings = { ...DEFAULT_PRIVACY_SETTINGS, ...(profile?.privacy_settings || {}) };
  const todayKey = new Date(now).toISOString().slice(0, 10);
  const screenTimePrivacy = viewerProfile?.id === userId
    ? viewerProfile.privacy_settings || privacySettings
    : privacySettings;
  const todayScreenTime = Number(screenTimePrivacy.screen_time_by_day?.[todayKey]) || 0;
  const activeTrips = journeys.filter((trip) => trip.status !== 'Trip Completed');
  const completedTrips = journeys.filter((trip) => trip.status === 'Trip Completed');
  const renderTripRow = (trip) => {
    const timing = tripTiming(trip);
    const done = trip.status === 'Trip Completed';
    return (
      <button
        key={trip.id}
        type="button"
        onClick={() => {
          if (typeof onOpenTrip === 'function') onOpenTrip(trip.id);
          else if (typeof onOpenJourney === 'function') onOpenJourney(trip.id);
        }}
        className="flex w-full items-center gap-3 border-b border-cp-line px-4 py-3 text-left transition active:bg-white/[0.04]"
      >
        <img src={tripCoverFor(trip.destination, trip.origin_city)} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-white">{tripTitleOf(trip)}</span>
          <span className="block truncate text-xs tabular-nums text-cp-sub">{trip.origin_city ? `${trip.origin_city} → ` : ''}{trip.destination} · {formatDateRange(trip)}</span>
          <span className="block truncate text-xs tabular-nums text-cp-faint">{done ? timing.label : `${timing.label} · ${perPersonLabel(trip.budget_per_person)}`}</span>
        </span>
        <StatusPill tone={done ? 'good' : trip.myRole === 'creator' ? 'accent' : 'neutral'}>{done ? 'Completed' : trip.myRole === 'creator' ? 'Hosting' : 'Joined'}</StatusPill>
      </button>
    );
  };

  return (
    <div className="relative min-h-full bg-black pb-20 text-white">
      <header className="safe-top-header cp-glass-bar sticky top-0 z-30 flex items-center justify-between px-4 pb-2.5 shadow-[0_var(--cp-hair)_0_var(--cp-line)] will-change-transform">
        <div ref={accountMenuRef} className="relative">
          <button type="button" onClick={() => setAccountMenuOpen((open) => !open)} className="cp-hit flex items-center gap-1 text-left" aria-expanded={accountMenuOpen}>
            <span className="max-w-[200px] truncate text-xl font-bold tracking-[-0.02em]">{username ? username : 'Set username'}</span>
            {profile?.is_private && <Lock size={15} className="text-zinc-300" />}
            <ChevronDown size={17} className={`transition-transform ${accountMenuOpen ? 'rotate-180' : ''}`} />
          </button>
          {accountMenuOpen && (
            <div className="absolute left-0 top-full mt-2 w-64 rounded-xl border border-zinc-800 bg-cp-input p-3 text-left shadow-2xl">
              <p className="text-left text-sm font-semibold">{displayProfile?.full_name || 'Your account'}</p>
              <p className="mt-1 text-left text-xs text-zinc-400">{currentUser?.email || currentUser?.phone || ''}</p>
              <button onClick={() => { setAccountMenuOpen(false); openEditor(); }} className="mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5"><Settings size={16} />Edit profile</button>
              <button onClick={() => { setAccountMenuOpen(false); void signOut(); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-rose-300 hover:bg-white/5"><LogOut size={16} />Sign out</button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button aria-label="Create" onClick={() => setCreateMenuOpen(true)} className="flex h-10 w-10 items-center justify-center text-white cp-hit"><Plus size={25} strokeWidth={1.75} /></button>
          <button aria-label="Profile control center" onClick={() => openControl('control')} className="-mr-2 flex h-10 w-10 items-center justify-center text-white cp-hit"><Menu size={25} strokeWidth={1.75} /></button>
        </div>
      </header>

      {error && !loading && <div role="alert" className="mx-4 mt-4 rounded-lg border border-rose-900 bg-rose-950/60 p-3 text-sm text-rose-200">{error}</div>}
      {loading ? (
        <SkeletonGroup label="Loading profile"><ProfileSkeleton /></SkeletonGroup>
      ) : (
        <>
          <section className="px-4 pb-4 pt-9">
            <div className="flex items-center gap-4">
              <div className="relative shrink-0">
                <button onClick={() => {
                  if (!activeOwnStory) return;
                  if (typeof onOpenOwnStory === 'function') onOpenOwnStory();
                  else setHighlightDetail({ title: 'Your story', stories: activeStories });
                }} aria-label="Open your active story" className={`block h-[86px] w-[86px] rounded-full ${storyRing}`}>
                  <Avatar profile={displayProfile} size="h-full w-full" className="h-full w-full" />
                </button>
                <button onClick={() => { setNoteDraft(noteIsActive ? displayProfile.profile_note : ''); setNoteOpen(true); }} aria-label={noteIsActive ? `Your note: ${displayProfile.profile_note}. Edit note` : 'Add a note'} className="absolute -top-[30px] left-1/2 flex h-11 max-w-[130px] -translate-x-1/2 items-center">
                  <span className="block min-w-0 truncate rounded-xl bg-cp-raised px-2.5 py-1 text-[11px] text-cp-ink-3 shadow-lg">{noteIsActive ? displayProfile.profile_note : 'Note…'}</span>
                </button>
                <button onClick={() => openCreate('story')} aria-label="Add story" className="group absolute -bottom-2 -right-2 flex h-11 w-11 items-center justify-center"><span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full border-[3px] border-cp-bg bg-[#2563EB] text-white transition-transform group-active:scale-90"><Plus size={15} strokeWidth={3} /></span></button>
              </div>
              {/* Posts · Trips · Followers · Following, as tabular numbers over quiet labels. */}
              <div className="grid min-w-0 flex-1 grid-cols-4 text-center" data-profile-stats="">
                {[
                  ['Posts', postsCount, () => setActiveTab('posts')],
                  ['Trips', tripCount ?? '–', () => setActiveTab('trips')],
                  ['Followers', followersCount, () => openMembers('followers')],
                  ['Following', followingCount, () => openMembers('following')]
                ].map(([label, value, onTap]) => (
                  <button key={label} type="button" onClick={onTap} className="min-w-0 py-1 text-center">
                    <span className="block text-[17px] font-semibold leading-tight tabular-nums tracking-[-0.01em]">{typeof value === 'number' ? compactCount(value) : value}</span>
                    <span className="block truncate text-xs text-cp-sub">{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 text-left">
              {(displayProfile?.full_name || profile?.is_verified) && (
                <h1 className="m-0 flex items-center gap-1 text-[15px] font-semibold tracking-[-0.01em]">
                  {displayProfile?.full_name || (username ? username : '')}
                  <VerifiedBadge verified={Boolean(profile?.is_verified)} size={15} />
                </h1>
              )}
              <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5" data-profile-travel-badges="">
                <IdStatusChip status={idStatus || (profile?.is_verified ? 'verified' : '')} own onVerify={onVerify} />
                <CompletedTripsChip count={completedCount} onClick={() => setActiveTab('trips')} />
              </div>
              {displayProfile?.category && <span className="mt-0.5 inline-block text-[13px] text-cp-sub">{displayProfile.category}</span>}
              {displayProfile?.bio && <p className="m-0 mt-1 whitespace-pre-wrap text-[15px] leading-snug text-cp-ink">{renderBio(displayProfile.bio)}</p>}
              {(profile?.travel_interests?.length > 0 || profile?.visited_places?.length > 0) && (
                <div className="mt-3 space-y-2">
                  {profile.travel_interests?.length > 0 && (
                    <div data-profile-interests="">
                      <p className="m-0 mb-1.5 text-xs font-medium text-cp-faint">Travel interests</p>
                      <TagList items={profile.travel_interests} tone="accent" label="Travel interests" />
                    </div>
                  )}
                  {profile.visited_places?.length > 0 && (
                    <div>
                      <p className="m-0 mb-1.5 text-xs font-medium text-cp-faint">Been to</p>
                      <TagList items={profile.visited_places} icon={MapPin} label="Places visited" limit={12} />
                    </div>
                  )}
                </div>
              )}
              {displayProfile?.website && toHttpUrl(displayProfile.website) && (
                <a className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-cp-link" href={toHttpUrl(displayProfile.website)} target="_blank" rel="noreferrer">
                  {displayProfile.website.replace(/^https?:\/\//i, '')}<ExternalLink size={13} />
                </a>
              )}
              {displayProfile?.profile_song && (
                <div className="mt-2 flex items-center gap-2 rounded-xl bg-white/[0.05] px-3 py-2 text-xs text-cp-ink-3">
                  <Music2 size={15} />
                  {toHttpUrl(displayProfile.profile_song)
                    ? <audio controls preload="none" src={toHttpUrl(displayProfile.profile_song)} className="h-7 min-w-0 flex-1" />
                    : <span className="truncate">{displayProfile.profile_song}</span>}
                </div>
              )}
            </div>
            {/* Edit profile, Share and Post a trip. Earnings and the creator studio button show only when
                the app passes them (they now open from the Reels menu instead). */}
            <div className="mt-4 flex gap-2" data-profile-actions="">
              <button onClick={openEditor} className="h-9 min-w-0 flex-1 rounded-full bg-cp-raised px-3 text-[13px] font-semibold active:scale-[0.97] transition-[scale] cp-hit">Edit profile</button>
              <button onClick={() => void shareProfile()} aria-label="Share profile" className="h-9 min-w-0 flex-1 rounded-full bg-cp-raised px-3 text-[13px] font-semibold active:scale-[0.97] transition-[scale] cp-hit">Share</button>
              {typeof onCreateTrip === 'function' && (
                <button type="button" onClick={onCreateTrip} data-profile-post-trip="" className="flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#2563EB] px-3 text-[13px] font-semibold text-white transition-[scale] active:scale-[0.97] cp-hit">
                  <Plus size={15} strokeWidth={2.4} aria-hidden className="shrink-0" /> Post a trip
                </button>
              )}
              {typeof onOpenEarnings === 'function' && (
                <button onClick={onOpenEarnings} data-profile-earnings="" className="flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-cp-raised px-3 text-[13px] font-semibold active:scale-[0.97] transition-[scale] cp-hit">
                  <Coins size={14} aria-hidden className="shrink-0" /> Earnings
                </button>
              )}
              {typeof onOpenCreatorStudio === 'function' && (
                <button onClick={onOpenCreatorStudio} aria-label="Creator studio" title="Creator studio" data-profile-studio="" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cp-raised active:scale-[0.94] transition-[scale] cp-hit">
                  <BarChart3 size={16} aria-hidden />
                </button>
              )}
            </div>
          </section>

          <section aria-label="Story highlights" className="px-4 pb-4">
            <div className="flex gap-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button onClick={() => { setHighlightTitle(''); setHighlightStoryIds([]); setHighlightOpen(true); }} className="w-[66px] shrink-0 text-center">
                <span className="mx-auto flex h-[62px] w-[62px] items-center justify-center rounded-full bg-white/[0.06] text-cp-ink"><Plus size={24} strokeWidth={1.5} /></span>
                <span className="mt-1 block truncate text-xs text-cp-ink-3">New</span>
              </button>
              {highlights.map((highlight) => {
                const firstStory = [...activeStories, ...expiredStories].find((story) => highlight.story_ids?.includes(story.id));
                const cover = highlight.cover_url || firstStory?.image_url;
                return (
                  <button key={highlight.id} onClick={() => setHighlightDetail({ ...highlight, stories: [...activeStories, ...expiredStories].filter((story) => highlight.story_ids?.includes(story.id)) })} className="w-[66px] shrink-0 text-center">
                    <span className="mx-auto block h-[62px] w-[62px] rounded-full border border-cp-line p-1">
                      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-zinc-900 text-lg text-cp-faint">
                        {cover ? <img src={cover} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <ImagePlus size={20} />}
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-xs text-cp-ink-3">{highlight.title}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section ref={tabsRef} aria-label="Profile sections" className="scroll-mt-14 border-y border-cp-line">
            <div className="grid grid-cols-5">
              {[
                ['reels', ReelsIcon, 'Reels', reelsCount],
                ['trips', Luggage, 'Trips', 0],
                ['journeys', Route, 'Journeys', 0],
                ['posts', Grid3X3, 'Posts', postsCount],
                ['tagged', SquareUser, 'Tagged', taggedPosts.filter((post) => post.tag_status !== 'pending').length]
              ].map(([tab, Icon, label, count]) => {
                const selected = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    aria-pressed={selected}
                    aria-label={count ? `${label}, ${count}` : label}
                    className={`relative flex h-12 min-w-0 items-center justify-center transition-colors duration-150 ${selected ? 'text-cp-ink' : 'text-cp-faint hover:text-cp-ink'}`}
                  >
                    <Icon size={23} strokeWidth={selected ? 2 : 1.75} {...(Icon === ReelsIcon ? { filled: selected } : null)} />
                    <span aria-hidden className={`absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-cp-ink transition-opacity ${selected ? 'opacity-100' : 'opacity-0'}`} />
                  </button>
                );
              })}
            </div>
          </section>
          {activeTab === 'trips' && (
            <section aria-label="Trips" className="pb-2 pt-3">
              <div className="flex items-center justify-between gap-2 px-4 pb-1">
                <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em]">Upcoming trips</h2>
                <div className="flex items-center gap-3">
                  {typeof onOpenTrips === 'function' && (
                    <button type="button" onClick={onOpenTrips} className="text-[13px] font-semibold text-cp-sub">Manage</button>
                  )}
                  {typeof onCreateTrip === 'function' && (
                    <button type="button" onClick={onCreateTrip} className="flex items-center gap-1 text-xs font-semibold text-cp-link"><Plus size={14} />Create a trip</button>
                  )}
                </div>
              </div>
              {journeysState === 'loading' && <SkeletonGroup label="Loading your trips"><ListRowSkeleton rows={2} size="h-12 w-12" /></SkeletonGroup>}
              {journeysState === 'unavailable' && <p className="py-10 text-center text-sm text-cp-faint">Trips are not set up on the server yet.</p>}
              {journeysState === 'error' && (
                <div className="py-10 text-center text-sm text-cp-faint">
                  Could not load your trips.
                  <button type="button" onClick={() => void loadJourneys()} className="ml-1 font-semibold text-cp-link">Try again</button>
                </div>
              )}
              {journeysState === 'ready' && !activeTrips.length && (
                <EmptyState
                  icon={Luggage}
                  title="No upcoming trips yet"
                  description="Host one, or join one in Explore."
                  actionLabel={typeof onCreateTrip === 'function' ? 'Create a trip' : ''}
                  onAction={onCreateTrip}
                  className="py-8"
                />
              )}
              {journeysState === 'ready' && activeTrips.map(renderTripRow)}
              {journeysState === 'ready' && completedTrips.length > 0 && (
                <>
                  <h2 className="m-0 px-4 pb-1 pt-5 text-[15px] font-semibold tracking-[-0.01em]" data-profile-completed="">Completed trips · {completedTrips.length}</h2>
                  {completedTrips.map(renderTripRow)}
                </>
              )}
            </section>
          )}
          {activeTab === 'posts' && renderGrid(orderedPosts, 'post', { title: 'No posts yet', description: 'Share a photo from your last trip.', actionLabel: 'Create a post', onAction: () => openCreate('post') })}
          {activeTab === 'tagged' && (
            <>
              {taggedPosts.some((post) => post.tag_status === 'pending') && (
                <section aria-label="Tags waiting for you" className="mx-4 mb-3 mt-2 rounded-2xl border border-[#2563EB]/30 bg-[#2563EB]/[0.08] p-3">
                  <h2 className="m-0 text-sm font-bold">Waiting for your approval</h2>
                  <p className="m-0 mt-0.5 text-xs text-cp-sub">Approved tags show these posts under Tagged.</p>
                  <ul className="m-0 mt-2 list-none space-y-2 p-0">
                    {taggedPosts.filter((post) => post.tag_status === 'pending').map((post) => {
                      const busy = tagBusyIds.includes(post.id);
                      return (
                        <li key={post.id} className="flex items-center gap-2.5">
                          <button type="button" onClick={() => (onOpenPost ? onOpenPost(post.id) : void openDetail(post, 'post'))} aria-label="Open the post" className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                            {post.media_urls?.[0] && <img src={post.media_urls[0]} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}
                          </button>
                          <p className="m-0 min-w-0 flex-1 truncate text-xs text-cp-ink"><span className="font-semibold">{post.username || 'member'}</span> tagged you</p>
                          <button type="button" disabled={busy} onClick={() => void answerTag(post, true)} className="h-8 shrink-0 rounded-full bg-[#2563EB] px-3 text-xs font-bold text-white disabled:opacity-50 cp-hit">Approve</button>
                          <button type="button" disabled={busy} onClick={() => void answerTag(post, false)} className="h-8 shrink-0 rounded-full border border-white/[0.14] px-3 text-xs font-semibold text-cp-ink-3 disabled:opacity-50 cp-hit">Remove</button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
              {renderGrid(
                taggedPosts.filter((post) => post.tag_status !== 'pending'),
                'post',
                { title: 'No tagged posts yet', description: 'Posts you are tagged in show up here.' },
                onOpenPost ? (post) => onOpenPost(post.id) : null
              )}
            </>
          )}
          {activeTab === 'journeys' && (
            <section aria-label="Journeys" className="pb-2 pt-3">
              <div className="flex items-center justify-between px-4 pb-1">
                <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em]">Journeys</h2>
                {typeof onCreateTrip === 'function' && (
                  <button type="button" onClick={onCreateTrip} className="flex items-center gap-1 text-xs font-semibold text-cp-link"><Plus size={14} />Create a trip</button>
                )}
              </div>
              {journeysState === 'loading' && <SkeletonGroup label="Loading your journeys"><ListRowSkeleton rows={2} size="h-12 w-12" /></SkeletonGroup>}
              {journeysState === 'unavailable' && <p className="py-10 text-center text-sm text-cp-faint">Trips are not set up on the server yet.</p>}
              {journeysState === 'error' && (
                <div className="py-10 text-center text-sm text-cp-faint">
                  Could not load your journeys.
                  <button type="button" onClick={() => void loadJourneys()} className="ml-1 font-semibold text-cp-link">Try again</button>
                </div>
              )}
              {journeysState === 'ready' && !journeys.length && (
                <EmptyState
                  icon={Route}
                  title="No journeys yet"
                  description="Trips you host or join show up here."
                  actionLabel={typeof onOpenTrips === 'function' ? 'Explore trips' : ''}
                  onAction={onOpenTrips}
                  className="py-8"
                />
              )}
              {journeysState === 'ready' && journeys.map((trip) => {
                const timing = tripTiming(trip);
                const step = stageIndex(trip.status) + 1;
                return (
                  <button
                    key={trip.id}
                    type="button"
                    onClick={() => typeof onOpenJourney === 'function' && onOpenJourney(trip.id)}
                    className="block w-full border-b border-cp-line px-4 py-3.5 text-left transition active:bg-white/[0.04]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-[15px] font-semibold text-white">{tripTitleOf(trip)}</span>
                      <StatusPill tone={trip.status === 'Trip Completed' ? 'good' : step >= 3 ? 'accent' : 'neutral'}>{trip.status}</StatusPill>
                    </div>
                    <p className="m-0 mt-0.5 truncate text-xs tabular-nums text-cp-sub">{trip.origin_city ? `${trip.origin_city} → ` : ''}{trip.destination} · {formatDateRange(trip)}</p>
                    <div className="mt-2.5 flex gap-1" aria-hidden>
                      {TRIP_STAGES.map((stage, index) => (
                        <span key={stage} className={`h-[3px] flex-1 rounded-full ${trip.status === 'Trip Completed' ? 'bg-emerald-400/70' : index < step ? 'bg-[#2563EB]' : 'bg-white/[0.08]'}`} />
                      ))}
                    </div>
                    <p className="mt-2 flex items-center justify-between gap-2 text-[11px] tabular-nums text-cp-faint">
                      <span className="truncate">{timing.label}</span>
                      <span className="shrink-0">{trip.myRole === 'creator' ? 'Hosting' : 'Joined'} · Stage {step}/{TRIP_STAGES.length}</span>
                    </p>
                  </button>
                );
              })}
            </section>
          )}
          {activeTab === 'reels' && renderGrid(reels, 'reel', { title: 'No Reels yet', description: 'Post a short clip from your last trip.', actionLabel: 'Create a Reel', onAction: () => openCreate('reel') })}

          <section className="border-t border-cp-line px-4 py-5">
            <div className="flex items-center justify-between">
              <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em]">Suggested travellers</h2>
              <button onClick={() => setDiscoverOpen((open) => !open)} className="text-[13px] font-semibold text-cp-link">{discoverOpen ? 'Hide' : 'See all'}</button>
            </div>
            {discoverOpen && (
              discoverPeople.length
                ? <div className="mt-2 divide-y divide-zinc-800">{discoverPeople.map((person) => renderMemberRow(person, 'discover'))}</div>
                : <p className="py-5 text-center text-sm text-cp-faint">No other profiles to show.</p>
            )}
          </section>
        </>
      )}

      {notice && <div role={error ? 'alert' : 'status'} className={`fixed bottom-20 left-1/2 z-[100] -translate-x-1/2 rounded-lg px-4 py-2 text-sm shadow-xl ${error ? 'bg-rose-900 text-white' : 'bg-zinc-100 text-zinc-950'}`}>{notice}</div>}

      {createMenuOpen && (
        <div className="cp-fade-in fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-3" style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }} onClick={() => setCreateMenuOpen(false)}>
          <section role="dialog" aria-modal="true" aria-label="Create" className="cp-sheet-up w-full max-w-lg rounded-[20px] border border-white/[0.08] bg-cp-card p-4" onClick={(event) => event.stopPropagation()}>
            <div aria-hidden className="mx-auto -mt-1.5 mb-3 h-1.5 w-10 rounded-full bg-white/20" />
            <div className="mb-3 flex items-center justify-between"><h2 className="font-bold">Create</h2><button type="button" onClick={() => setCreateMenuOpen(false)} aria-label="Close" className="cp-hit flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition hover:bg-white/[0.1] hover:text-cp-ink active:scale-90"><X size={18} /></button></div>
            {typeof onCreateTrip === 'function' && (
              <button onClick={() => { setCreateMenuOpen(false); onCreateTrip(); }} className="flex w-full items-center gap-3 border-b border-zinc-800 py-4 text-left"><Route size={20} className="text-cp-link" />Trip</button>
            )}
            <button onClick={() => openCreate('post')} className="flex w-full items-center gap-3 border-b border-zinc-800 py-4 text-left"><ImagePlus size={20} />Post</button>
            <button onClick={() => openCreate('reel')} className="flex w-full items-center gap-3 border-b border-zinc-800 py-4 text-left"><ReelsIcon size={20} />Reel</button>
            <button onClick={() => openCreate('story')} className="flex w-full items-center gap-3 py-4 text-left"><CirclePlus size={20} />Story</button>
          </section>
        </div>
      )}

      {!!controlPanel && (
        <div className="fixed inset-0 z-[75] flex justify-end bg-black/70" onClick={() => setControlPanel('')}>
          <section className="h-full w-full max-w-md overflow-y-auto border-l border-zinc-800 bg-cp-card p-4" onClick={(event) => event.stopPropagation()}>
            <header className="safe-top-header mb-5 flex items-center gap-3 border-b border-zinc-800 pb-4">
              <button type="button" onClick={() => setControlPanel('')} aria-label="Close control centre" className="cp-hit rounded-full"><ArrowLeft size={20} /></button>
              <h2 className="text-lg font-bold">{controlPanel === 'control' ? 'Control centre' : controlPanel === 'saved' ? 'Saved Trips & Reels' : controlPanel === 'archive' ? 'Archive' : controlPanel === 'activity' ? 'Your activity' : 'Profile QR code'}</h2>
            </header>
            {controlPanel === 'control' && (
              <div className="space-y-1">
                <button onClick={() => { setControlPanel(''); onOpenSettings?.('root'); }} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Settings size={19} />Settings &amp; Privacy</button>
                <button onClick={() => setControlPanel('saved')} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Bookmark size={19} />Saved Trips &amp; Reels</button>
                <button onClick={() => setControlPanel('archive')} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Archive size={19} />Archive</button>
                <button onClick={() => setControlPanel('activity')} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Activity size={19} />Your activity</button>
                <button onClick={() => setControlPanel('qr')} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><QrCode size={19} />QR code</button>
                <button onClick={() => void signOut()} className="mt-4 flex w-full items-center gap-3 rounded-lg p-3 text-left text-rose-300 hover:bg-white/5"><LogOut size={19} />Sign out</button>
              </div>
            )}
            {controlPanel === 'saved' && (
              <div className="space-y-5">
                <section>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-cp-link">Saved trips</h3>
                  {savedTripsState === 'loading' && <SkeletonGroup label="Loading saved trips" className="space-y-2"><Skeleton className="h-20 rounded-xl" /><Skeleton className="h-20 rounded-xl" /></SkeletonGroup>}
                  {savedTripsState === 'missing' && <p className="py-4 text-center text-sm text-cp-faint">Saved trips need the latest database update.</p>}
                  {savedTripsState === 'error' && <p className="py-4 text-center text-sm text-cp-faint">Could not load saved trips. <button type="button" onClick={() => void loadSavedTrips()} className="font-semibold text-cp-link">Try again</button></p>}
                  {savedTripsState === 'ready' && !savedTrips.length && <p className="rounded-xl border border-dashed border-white/[0.08] py-5 text-center text-sm text-cp-faint">Tap the bookmark on any trip to save it here.</p>}
                  {savedTripsState === 'ready' && savedTrips.length > 0 && (
                    <div className="space-y-2">
                      {savedTrips.map((trip) => (
                        <button
                          key={trip.id}
                          type="button"
                          onClick={() => {
                            if (typeof onOpenTrip === 'function') {
                              setControlPanel('');
                              onOpenTrip(trip.id);
                            }
                          }}
                          className="w-full rounded-xl border border-white/[0.08] bg-cp-card p-3 text-left"
                        >
                          <div className="flex items-center justify-between gap-2"><p className="m-0 min-w-0 truncate text-sm font-semibold">{tripTitleOf(trip)}</p><StatusPill tone={trip.status === 'Planning' ? 'accent' : 'neutral'}>{trip.status}</StatusPill></div>
                          <p className="truncate text-xs text-zinc-400">{trip.destination} · {formatDateRange(trip)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
                <section>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-cp-link">Saved Reels &amp; posts</h3>
                  {savedItems.length
                ? <div className="grid grid-cols-3 gap-1">
                    {savedItems.map((item) => {
                      const kind = item.saved_kind === 'reel' ? 'reel' : 'post';
                      const src = kind === 'reel' ? item.video_url || item.media_urls?.[0] : item.media_urls?.[0];
                      return <button key={`${kind}-${item.id}`} onClick={() => openDetail(item, kind)} className="aspect-square overflow-hidden bg-zinc-900">{src ? kind === 'reel' && item.media_type !== 'slideshow' ? <video src={src} muted playsInline preload="metadata" className="h-full w-full object-cover" /> : <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Bookmark className="mx-auto text-cp-faint" />}</button>;
                    })}
                  </div>
                : <p className="rounded-xl border border-dashed border-white/[0.08] py-5 text-center text-sm text-cp-faint">Reels and posts you save appear here.</p>}
                </section>
              </div>
            )}
            {controlPanel === 'archive' && (
              <div>
                <h3 className="mb-2 text-sm font-semibold">Archived posts</h3>
                {archivedPosts.length ? archivedPosts.map((row) => (
                  <div key={row.post.id} className="flex items-center gap-3 border-b border-zinc-800 py-3">
                    <button onClick={() => openDetail(row.post, 'post')} className="h-14 w-14 overflow-hidden bg-zinc-900">{row.post.media_urls?.[0] && <img src={row.post.media_urls[0]} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}</button>
                    <p className="min-w-0 flex-1 truncate text-sm">{row.post.caption || 'Post'}</p>
                    <button onClick={() => void toggleArchivePost(row.post, true)} className="text-xs text-sky-400">Restore</button>
                  </div>
                )) : <p className="py-4 text-sm text-cp-faint">No archived posts.</p>}
                <h3 className="mb-2 mt-6 text-sm font-semibold">Expired stories</h3>
                {expiredStories.length
                  ? <div className="space-y-2">{expiredStories.map((story) => <div key={story.id} className="flex items-center gap-3 rounded-lg border border-zinc-800 p-2"><button onClick={() => setHighlightDetail({ title: 'Expired story', stories: [story] })} className="h-14 w-14 shrink-0 overflow-hidden rounded bg-zinc-900"><img src={story.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /></button><span className="min-w-0 flex-1 text-xs text-zinc-400">{relativeTime(story.created_at)}</span><button onClick={() => void restoreExpiredStory(story)} className="rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold cp-hit">Restore to profile</button></div>)}</div>
                  : <p className="py-4 text-sm text-cp-faint">No expired stories to show.</p>}
              </div>
            )}
            {controlPanel === 'activity' && (
              <div>
                <section className="mb-5 rounded-xl border border-zinc-800 p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold"><Clock3 size={17} />Today’s screen time</div>
                  <p className="mt-2 text-2xl font-bold">{Math.floor(todayScreenTime / 3600)}h {Math.floor((todayScreenTime % 3600) / 60)}m</p>
                  <p className="mt-1 text-xs text-cp-faint">Tracked while Caspian is open and visible.</p>
                  <button onClick={() => { setControlPanel(''); onOpenSettings?.('notifications'); }} className="mt-3 text-xs font-semibold text-sky-400">Manage daily reminder</button>
                </section>
                <div className="mb-3 grid grid-cols-2 rounded-lg bg-zinc-900 p-1">
                  {['likes', 'comments'].map((type) => <button key={type} onClick={() => setActivityTab(type)} className={`rounded-md py-2 text-xs font-semibold capitalize ${activityTab === type ? 'bg-zinc-700 text-white' : 'text-zinc-400'}`}>{type}</button>)}
                </div>
                {activityItems.filter((item) => item.type === (activityTab === 'likes' ? 'like' : 'comment')).length
                ? <div className="divide-y divide-zinc-800">{activityItems.filter((item) => item.type === (activityTab === 'likes' ? 'like' : 'comment')).map((item, index) => (
                    <button key={`${item.type}-${item.post_id || item.reel_id}-${item.created_at}-${index}`} onClick={() => openDetail(item.post, item.content_kind || 'post')} className="flex w-full items-center gap-3 py-3 text-left">
                      {item.post.media_urls?.[0] && <img src={item.post.media_urls[0]} alt="" loading="lazy" decoding="async" className="h-12 w-12 rounded object-cover" />}
                      <span className="min-w-0 flex-1"><span className="block text-sm">{item.type === 'like' ? 'You liked a post' : `You commented: ${item.body}`}</span><span className="mt-1 block text-xs text-cp-faint">{relativeTime(item.created_at)}</span></span>
                      {item.type === 'like' ? <Heart size={17} /> : <MessageCircle size={17} />}
                    </button>
                  ))}</div>
                : <p className="py-10 text-center text-sm text-cp-faint">No {activityTab} yet.</p>}
              </div>
            )}
            {controlPanel === 'qr' && (
              <div className="flex flex-col items-center py-4 text-center">
                <p className="text-sm text-zinc-400">{username ? `Share ${username}'s profile` : 'Add a username to create a profile link.'}</p>
                {qrLoading ? <p className="my-8 text-sm text-cp-faint">Generating QR code…</p> : qrDataUrl && <img decoding="async" src={qrDataUrl} alt={`QR code for ${profileLink}`} className="my-6 h-60 w-60 rounded-xl bg-white p-2" />}
                {profileLink && <p className="mb-4 break-all text-sm font-semibold">{profileLink}</p>}
                <div className="grid w-full grid-cols-2 gap-2">
                  <button disabled={!profileLink} onClick={() => void copyProfileLink()} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-zinc-800 text-sm font-semibold disabled:opacity-40 cp-hit"><Copy size={16} />Copy link</button>
                  <button disabled={!profileLink} onClick={() => void shareProfile()} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-sky-500 text-sm font-semibold disabled:opacity-40 cp-hit"><Share2 size={16} />Share</button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {!!membersPanel && (
        <div className="cp-fade-in fixed inset-0 z-[80] flex items-end justify-center bg-black/60" onClick={() => setMembersPanel('')}>
          <section role="dialog" aria-modal="true" className="cp-sheet-up box-border max-h-[min(80dvh,80%)] w-full max-w-md overflow-y-auto overflow-x-hidden overscroll-contain rounded-t-[20px] border border-b-0 border-white/[0.08] bg-cp-card p-4" style={{ paddingBottom: 'max(1rem, var(--cp-safe-bottom))' }} onClick={(event) => event.stopPropagation()}>
              <div aria-hidden className="mx-auto -mt-1.5 mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/20" />
            <header className="mb-2 flex items-center justify-between"><h2 className="font-bold">{membersPanel === 'followers' ? `Followers · ${followersCount}` : membersPanel === 'following' ? `Following · ${followingCount}` : membersPanel === 'blocked' ? 'Blocked users' : 'Discover people'}</h2><button type="button" onClick={() => setMembersPanel('')} aria-label="Close" className="cp-hit flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition hover:bg-white/[0.1] hover:text-cp-ink active:scale-90"><X size={18} /></button></header>
            {followersForPanel.length ? followersForPanel.map((member) => renderMemberRow(member, membersPanel)) : <p className="py-12 text-center text-sm text-cp-faint">{membersPanel === 'followers' ? 'No followers yet.' : membersPanel === 'following' ? 'Not following anyone yet.' : 'No profiles to show.'}</p>}
          </section>
        </div>
      )}

      {(closeFriendsOpen || hideStoryOpen) && (
        <div className="cp-fade-in fixed inset-0 z-[82] flex items-end justify-center bg-black/60" onClick={() => { setCloseFriendsOpen(false); setHideStoryOpen(false); }}>
          <section role="dialog" aria-modal="true" className="cp-sheet-up box-border max-h-[min(80dvh,80%)] w-full max-w-md overflow-y-auto overflow-x-hidden overscroll-contain rounded-t-[20px] border border-b-0 border-white/[0.08] bg-cp-card p-4" style={{ paddingBottom: 'max(1rem, var(--cp-safe-bottom))' }} onClick={(event) => event.stopPropagation()}>
              <div aria-hidden className="mx-auto -mt-1.5 mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/20" />
            <header className="mb-3 flex items-center justify-between">
              <div><h2 className="font-bold">{closeFriendsOpen ? 'Close Friends' : 'Hide story from'}</h2><p className="mt-1 text-xs text-cp-faint">Choose from people who follow you.</p></div>
              <button type="button" onClick={() => { setCloseFriendsOpen(false); setHideStoryOpen(false); }} aria-label="Close" className="cp-hit flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition hover:bg-white/[0.1] hover:text-cp-ink active:scale-90"><X size={18} /></button>
            </header>
            {followerRows.length ? followerRows.map((member) => {
              const selected = closeFriendsOpen
                ? (profile?.close_friends || []).includes(member.id)
                : (privacySettings.hide_story_from || []).includes(member.id);
              return <button key={member.id} type="button" disabled={privacyBusy} onClick={() => closeFriendsOpen
                ? void toggleProfileId('close_friends', member.id)
                : toggleHiddenStoryFrom(member.id)} className="flex w-full items-center gap-3 border-b border-zinc-800 py-3 text-left disabled:opacity-50">
                <Avatar profile={member} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{member.username || member.full_name || 'Member'}</span>
                <span className={`flex h-5 w-5 items-center justify-center rounded-full border ${selected ? 'border-sky-500 bg-sky-500 text-white' : 'border-zinc-600 text-transparent'}`}><Check size={13} /></span>
              </button>;
            }) : <p className="py-12 text-center text-sm text-cp-faint">You need followers to manage this list.</p>}
          </section>
        </div>
      )}

      {editOpen && (
        <div className="cp-fade-in fixed inset-0 z-[85] flex items-end justify-center bg-black/60" onClick={() => !editSaving && setEditOpen(false)}>
          <form onSubmit={saveProfile} role="dialog" aria-modal="true" className="cp-sheet-up box-border max-h-[min(82dvh,82%)] w-full max-w-lg space-y-4 overflow-y-auto overflow-x-hidden overscroll-contain rounded-t-[20px] border border-b-0 border-white/[0.08] bg-cp-card p-5" style={{ paddingBottom: 'max(1.25rem, var(--cp-safe-bottom))' }} onClick={(event) => event.stopPropagation()}>
              <div aria-hidden className="mx-auto -mt-2.5 mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/20" />
            <header className="flex items-center justify-between"><h2 className="text-lg font-bold">Edit profile</h2><button type="button" onClick={() => setEditOpen(false)} aria-label="Close" className="cp-hit flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition hover:bg-white/[0.1] hover:text-cp-ink active:scale-90"><X size={18} /></button></header>
            <div className="flex items-center gap-4">
              <Avatar profile={{ ...displayProfile, avatar_url: avatarPreview || displayProfile?.avatar_url }} size="h-16 w-16" />
              <label className="cursor-pointer text-sm font-semibold text-sky-400">Change profile photo<input type="file" accept={IMAGE_TYPES.join(',')} className="hidden" onChange={(event) => setAvatarSelection(event.target.files?.[0] || null)} /></label>
            </div>
            {avatarPreview && <div className="flex items-center gap-3"><img decoding="async" src={avatarPreview} alt="Selected avatar preview" className="h-16 w-16 rounded-full object-cover" /><button type="button" onClick={() => setAvatarSelection(null)} className="text-sm text-rose-300">Remove</button></div>}
            {[
              ['username', 'Username', USERNAME_MAX],
              ['full_name', 'Display name', 100],
              ['website', 'Website', 180],
              ['category', 'Category', 40],
              ...(profile && Object.prototype.hasOwnProperty.call(profile, 'city') ? [['city', 'Home city', 60]] : []),
              ['profile_song', 'Profile music title or audio URL', 180]
            ].map(([key, label, maxLength]) => {
              const limit = key === 'username' ? usernameStatus(profile, editNow) : key === 'full_name' ? nameStatus(profile, editNow) : null;
              const locked = Boolean(profile && limit?.locked);
              return (
                <label key={key} className="block text-xs font-semibold text-zinc-400" {...(limit ? { 'data-identity-field': key, 'data-identity-locked': locked ? 'true' : 'false' } : {})}>{label}
                  <input value={editForm[key]} maxLength={maxLength} disabled={locked} aria-describedby={limit ? `identity-hint-${key}` : undefined} {...(key === 'username' ? { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false } : {})} onChange={(event) => setEditForm((form) => ({ ...form, [key]: key === 'username' ? cleanUsername(event.target.value) : event.target.value }))} className="mt-1 h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm text-white outline-none focus:border-sky-500 disabled:cursor-not-allowed disabled:border-zinc-800 disabled:text-zinc-500" />
                  {key === 'username' && !locked && <span className="mt-1 block text-[11px] font-normal text-zinc-500">{USERNAME_HINT}</span>}
                  {limit && profile && (
                    <span id={`identity-hint-${key}`} data-identity-hint={key} className={`mt-1 flex items-start gap-1 text-[11px] font-normal ${locked ? 'text-amber-300' : 'text-zinc-500'}`}>
                      {locked && <Lock size={12} aria-hidden className="mt-px shrink-0" />}
                      <span>{limit.hint}</span>
                    </span>
                  )}
                </label>
              );
            })}
            <label className="block text-xs font-semibold text-zinc-400">Bio
              <textarea value={editForm.bio} maxLength={150} rows={3} onChange={(event) => setEditForm((form) => ({ ...form, bio: event.target.value }))} className="mt-1 w-full resize-y rounded-lg border border-zinc-700 bg-black p-3 text-sm text-white outline-none focus:border-sky-500" />
              <span className="mt-1 block text-right text-[11px] text-cp-faint">{editForm.bio.length}/150</span>
            </label>
            {profile && Object.prototype.hasOwnProperty.call(profile, 'travel_interests') && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-zinc-400">Trip types</p>
                  <TripTypePicker
                    label="Trip types"
                    value={editForm.travel_interests}
                    onChange={(next) => setEditForm((form) => ({ ...form, travel_interests: next }))}
                  />
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-zinc-400">Places you have visited</p>
                  <PlacesInput
                    value={editForm.visited_places}
                    max={60}
                    onChange={(next) => setEditForm((form) => ({ ...form, visited_places: next }))}
                  />
                </div>
              </>
            )}
            <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={editForm.is_private} onChange={(event) => setEditForm((form) => ({ ...form, is_private: event.target.checked }))} className="accent-sky-500" />Private account</label>
            <button disabled={editSaving} className="h-11 w-full rounded-lg bg-sky-500 font-semibold text-white disabled:opacity-50">{editSaving ? 'Saving…' : 'Save changes'}</button>
          </form>
        </div>
      )}

      {noteOpen && (
        <div className="cp-fade-in fixed inset-0 z-[85] flex items-end justify-center bg-black/60" onClick={() => !noteSaving && setNoteOpen(false)}>
          <form onSubmit={saveNote} role="dialog" aria-modal="true" className="cp-sheet-up box-border max-h-[min(82dvh,82%)] w-full max-w-md space-y-4 overflow-y-auto overscroll-contain rounded-t-[20px] border border-b-0 border-white/[0.08] bg-cp-card p-5" style={{ paddingBottom: 'max(1.25rem, var(--cp-safe-bottom))' }} onClick={(event) => event.stopPropagation()}>
              <div aria-hidden className="mx-auto -mt-2.5 mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/20" />
            <header className="flex items-center justify-between"><h2 className="font-bold">Profile note</h2><button type="button" onClick={() => setNoteOpen(false)} aria-label="Close" className="cp-hit flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition hover:bg-white/[0.1] hover:text-cp-ink active:scale-90"><X size={18} /></button></header>
            <textarea autoFocus maxLength={60} value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} placeholder="Share a thought…" rows={3} className="w-full resize-none rounded-lg border border-zinc-700 bg-black p-3 text-sm outline-none focus:border-sky-500" />
            <p className="text-right text-xs text-cp-faint">{noteDraft.length}/60 · visible for 24 hours</p>
            <button disabled={noteSaving} className="h-11 w-full rounded-lg bg-sky-500 font-semibold disabled:opacity-50">{noteSaving ? 'Saving…' : 'Share note'}</button>
            {noteIsActive && <button type="button" disabled={noteSaving} onClick={() => void saveNote(undefined, '')} className="w-full py-2 text-sm text-rose-300">Remove note</button>}
          </form>
        </div>
      )}

      {highlightOpen && (
        <div className="cp-fade-in fixed inset-0 z-[85] flex items-end justify-center bg-black/60" onClick={() => !highlightSaving && setHighlightOpen(false)}>
          <form onSubmit={createHighlight} role="dialog" aria-modal="true" className="cp-sheet-up box-border max-h-[min(82dvh,82%)] w-full max-w-md space-y-4 overflow-y-auto overflow-x-hidden overscroll-contain rounded-t-[20px] border border-b-0 border-white/[0.08] bg-cp-card p-5" style={{ paddingBottom: 'max(1.25rem, var(--cp-safe-bottom))' }} onClick={(event) => event.stopPropagation()}>
              <div aria-hidden className="mx-auto -mt-2.5 mb-3 h-1.5 w-10 shrink-0 rounded-full bg-white/20" />
            <header className="flex items-center justify-between"><h2 className="font-bold">New highlight</h2><button type="button" onClick={() => setHighlightOpen(false)} aria-label="Close" className="cp-hit flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition hover:bg-white/[0.1] hover:text-cp-ink active:scale-90"><X size={18} /></button></header>
            <input maxLength={32} value={highlightTitle} onChange={(event) => setHighlightTitle(event.target.value)} placeholder="Highlight name" className="h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm outline-none focus:border-sky-500" />
            <label className="block text-sm font-semibold text-sky-400">Choose cover image<input type="file" accept={IMAGE_TYPES.join(',')} className="hidden" onChange={(event) => setHighlightCoverSelection(event.target.files?.[0] || null)} /></label>
            {highlightCoverPreview && <div className="flex items-center gap-3"><img decoding="async" src={highlightCoverPreview} alt="Highlight cover preview" className="h-16 w-16 rounded-full object-cover" /><button type="button" onClick={() => setHighlightCoverSelection(null)} className="text-sm text-rose-300">Remove</button></div>}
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
                    <img src={story.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    {highlightStoryIds.includes(story.id) && <span className="absolute right-1 top-1 rounded-full bg-sky-500 p-1"><Check size={12} /></span>}
                  </button>
                ))}</div>
              : <p className="py-5 text-sm text-cp-faint">Upload a story before creating a highlight.</p>}
            <button disabled={highlightSaving || !ownStoryIds.length} className="h-11 w-full rounded-lg bg-sky-500 font-semibold disabled:opacity-50">{highlightSaving ? 'Creating…' : 'Create highlight'}</button>
          </form>
        </div>
      )}

      {!!profileDetail && (
        <div className="cp-fade-in fixed inset-0 z-[90] flex items-end justify-center bg-black/60" onClick={() => setProfileDetail(null)}>
          <section role="dialog" aria-modal="true" className="cp-sheet-up box-border max-h-[min(82dvh,82%)] w-full max-w-2xl overflow-y-auto overflow-x-hidden overscroll-contain rounded-t-[20px] border border-b-0 border-white/[0.08] bg-cp-card" style={{ paddingBottom: 'var(--cp-safe-bottom)' }} onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-3"><h2 className="font-bold">{profileDetail.detail_kind === 'reel' ? 'Reel' : 'Post'}</h2><button type="button" onClick={() => setProfileDetail(null)} aria-label="Close" className="cp-hit flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition hover:bg-white/[0.1] hover:text-cp-ink active:scale-90"><X size={18} /></button></header>
            {profileDetail.media_urls?.[detailMediaIndex] && (
              <div className="relative bg-black">
                {(profileDetail.detail_kind === 'reel'
              ? profileDetail.media_type !== 'slideshow'
              : profileDetail.media_type === 'video')
              ? <video src={profileDetail.video_url || profileDetail.media_urls[detailMediaIndex]} controls playsInline className="mx-auto max-h-[55vh] w-full object-contain" />
              : <img src={profileDetail.media_urls[detailMediaIndex]} alt={profileDetail.caption || ''} loading="lazy" decoding="async" onDoubleClick={() => void toggleDetailLike()} className="mx-auto max-h-[55vh] w-full object-contain" />}
              </div>
            )}
            {profileDetail.media_urls?.length > 1 && <div className="flex gap-2 overflow-x-auto p-2">{profileDetail.media_urls.map((src, index) => <button key={`${src}-${index}`} onClick={() => setDetailMediaIndex(index)} className={`h-16 w-16 shrink-0 overflow-hidden rounded border ${detailMediaIndex === index ? 'border-white' : 'border-transparent'}`}><img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /></button>)}</div>}
            <div className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex gap-4">
                  <button disabled={detailBusy} onClick={() => void toggleDetailLike()} aria-label={detailLiked ? 'Unlike' : 'Like'} className={detailLiked ? 'text-rose-500' : 'text-white'}><Heart size={23} fill={detailLiked ? 'currentColor' : 'none'} /></button>
                  <span className="flex items-center gap-1 text-sm text-zinc-300"><MessageCircle size={21} />{profileDetail.comments_count || 0}</span>
                  {profileDetail.repost_kind && (
                    <button disabled={detailBusy} onClick={() => void undoProfileRepost()} className="flex items-center gap-1.5 text-xs font-medium text-cp-link">
                      <RepostIcon size={18} active />Undo repost
                    </button>
                  )}
                </div>
                <button disabled={detailBusy} onClick={() => void toggleDetailSave()} aria-label={detailSaved ? 'Remove from saved' : 'Save'}><Bookmark size={22} fill={detailSaved ? 'currentColor' : 'none'} /></button>
              </div>
              <p className="mt-3 text-left text-sm font-semibold">{profileDetail.likes_count || 0} {(profileDetail.likes_count || 0) === 1 ? 'like' : 'likes'}</p>
              {profileDetail.caption && <p className="mt-2 text-left text-sm"><span className="mr-2 font-semibold">{profileDetail.username || username}</span>{renderBio(profileDetail.caption)}</p>}
              <p className="mt-2 text-left text-[11px] uppercase text-cp-faint">{relativeTime(profileDetail.created_at)}</p>
              <div className="mt-4 space-y-3 border-t border-zinc-800 pt-3">
                {detailLoading ? <SkeletonGroup label="Loading comments"><ListRowSkeleton rows={2} /></SkeletonGroup> : detailComments.map((comment) => (
                  <p key={comment.id} className="text-left text-sm"><span className="mr-2 font-semibold">{comment.username || 'Member'}</span>{comment.body}<span className="ml-2 text-xs text-cp-faint">{relativeTime(comment.created_at)}</span></p>
                ))}
                {!detailLoading && !detailComments.length && <p className="text-sm text-cp-faint">No comments yet.</p>}
              </div>
              <form onSubmit={submitDetailComment} className="mt-4 flex gap-2 border-t border-zinc-800 pt-3">
                <Avatar profile={displayProfile} size="h-8 w-8" />
                <input value={detailComment} onChange={(event) => setDetailComment(event.target.value)} placeholder="Add a comment…" maxLength={2000} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-cp-faint" />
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
        <div className="cp-keep-dark fixed inset-0 z-[92] flex items-center justify-center bg-black" onClick={() => setHighlightDetail(null)}>
          <section className="relative flex h-full w-full max-w-lg flex-col justify-center" onClick={(event) => event.stopPropagation()}>
            <header className="safe-top-header absolute left-0 right-0 top-0 z-10 flex items-center gap-3 px-4 pb-4">
              <button type="button" onClick={() => setHighlightDetail(null)} aria-label="Close" className="cp-hit rounded-full"><ChevronLeft size={24} /></button>
              <Avatar profile={displayProfile} size="h-9 w-9" />
              <div><p className="text-sm font-semibold">{username ? username : displayProfile?.full_name}</p><p className="text-xs text-zinc-400">{highlightDetail.title}</p></div>
            </header>
            {highlightDetail.stories?.length
              ? <div className="flex h-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{highlightDetail.stories.map((story) => <img key={story.id} src={story.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full shrink-0 snap-center object-contain" />)}</div>
              : <p className="px-8 text-center text-zinc-400">These stories are no longer available.</p>}
            <button onClick={() => setHighlightDetail(null)} className="absolute right-4 top-4 rounded-full bg-black/50 p-2" aria-label="Close highlight"><X size={21} /></button>
          </section>
        </div>
      )}
    </div>
  );
};

export default ProfileSection;
