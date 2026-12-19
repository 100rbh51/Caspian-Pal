import { MusicSegmentPlayer } from './MusicSegmentPlayer';
import ErrorBoundary from './ErrorBoundary';
import { MAX_VIDEO_UPLOAD_BYTES, prepareMediaForUpload } from './mediaUploadUtils';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft, ChevronDown, Eye, EyeOff, Home, MessageCircle, Video, Search,
  Plus, Send, Compass, X, Mail, Check,
  AtSign, RefreshCw, CheckCircle2, AlertCircle, Heart, Bookmark, Music2,
  Star, MoreHorizontal, Copy, Download, Camera, Repeat2, Route, Film, ImagePlus
} from 'lucide-react';
import { supabase } from './supabase';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { App as CapApp } from '@capacitor/app';
import { TRAVEL_PROFILE_COLUMNS, isMissingSchemaError } from './tripUtils';

const ReelsSection = lazy(() => import('./ReelsSection'));
const ProfileSection = lazy(() => import('./ProfileSection'));
const MessagesSection = lazy(() => import('./MessagesSection'));
const PublicProfileSection = lazy(() => import('./PublicProfileSection'));
const SearchSection = lazy(() => import('./SearchSection'));
const MediaEditorStudio = lazy(() => import('./MediaEditorStudio'));
const TripsSection = lazy(() => import('./TripsSection'));
const JourneyTracker = lazy(() => import('./JourneyTracker'));
const CreateTripSheet = lazy(() => import('./CreateTripSheet'));
const TravelOnboarding = lazy(() => import('./TravelOnboarding'));

const socialFeedCache = new Map();
const TAB_FALLBACK = (
  <div className="flex h-full items-center justify-center bg-black text-xs text-zinc-500">
    Loading…
  </div>
);

const NATIVE_OAUTH_CALLBACK_URL = 'me.caspianpal.app://login-callback';

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const CURRENT_YEAR = new Date().getFullYear();
const MIN_AGE = 13;
const YEARS = Array.from({ length: CURRENT_YEAR - MIN_AGE - 1920 + 1 }, (_, i) => CURRENT_YEAR - MIN_AGE - i);
const normalizePhone = (v) => {
  const d = v.replace(/[^\d+]/g, '');
  if (/^\d{10}$/.test(d)) return '+91' + d;
  if (/^91\d{10}$/.test(d)) return '+' + d;
  return d;
};
const PHONE_RE = /^\+\d{10,15}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const SOCIAL_MEDIA_BUCKET = 'social-media';
const REELS_BUCKET = 'reels';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_POST_IMAGES = 10;
// Keywords used to rank Home posts by the travel topics chosen in Content preferences.
const FEED_TOPIC_TERMS = {
  Mountains: ['mountain', 'hills', 'himalaya', 'manali', 'shimla', 'spiti', 'ladakh', 'snow'],
  Beach: ['beach', 'goa', 'sea', 'coast', 'island', 'gokarna', 'varkala'],
  Trekking: ['trek', 'hike', 'trail', 'summit', 'pass', 'kedarkantha', 'triund'],
  Solo: ['solo', 'alone', 'myself'],
  Budget: ['budget', 'cheap', 'hostel', 'under ₹', 'backpack'],
  'Bike Trip': ['bike', 'ride', 'riding', 'motorcycle', 'enfield'],
  Backpacking: ['backpack', 'hostel', 'zostel'],
  'Road Trip': ['road trip', 'roadtrip', 'drive', 'highway'],
  Camping: ['camp', 'tent', 'bonfire'],
  Spiritual: ['temple', 'rishikesh', 'varanasi', 'ganga', 'aarti', 'monastery'],
  Food: ['food', 'street food', 'cafe', 'maggi', 'thali'],
  Heritage: ['fort', 'palace', 'heritage', 'jaipur', 'udaipur', 'hampi'],
  Wildlife: ['wildlife', 'safari', 'tiger', 'corbett', 'birding'],
  Adventure: ['adventure', 'rafting', 'paragliding', 'bungee', 'scuba'],
  Travel: ['travel', 'trip', 'vacation', 'journey', 'destination']
};
const toFeedPost = (row) => ({
  ...row,
  media: (row.media_paths || []).map((path) =>
    supabase.storage.from(SOCIAL_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl
  )
});
const toStory = (row) => ({
  ...row,
  image: supabase.storage.from(SOCIAL_MEDIA_BUCKET).getPublicUrl(row.media_path).data.publicUrl
});
const formatRelativeTimestamp = (value) => {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return '';
  const elapsed = Math.max(0, Date.now() - timestamp);
  if (elapsed < 60_000) return 'Just now';
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(timestamp).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
const displayUsername = (preferred, fallback) =>
  String(preferred || '').trim() || String(fallback || '').trim() || 'Member';

/* ---------- small shared pieces ---------- */
const inputCls = 'w-full h-12 px-4 rounded-xl bg-[#171a24] border border-[#262b3a] text-[15px] text-slate-100 placeholder:text-slate-500 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20 transition';
const selectCls = 'h-12 px-3 rounded-xl bg-[#171a24] border border-[#262b3a] text-sm text-slate-100 outline-none focus:border-amber-400';
const primaryBtn = 'w-full h-12 rounded-xl bg-amber-400 text-[#1a1300] font-bold text-[15px] active:scale-[0.98] transition disabled:opacity-40';
const ghostBtn = 'w-full h-12 rounded-xl border border-[#262b3a] text-slate-200 font-semibold text-[15px] active:scale-[0.98] transition';

const Field = ({ label, error, children, hint }) => (
  <div className="space-y-1.5">
    {label && <label className="text-xs font-semibold text-slate-400">{label}</label>}
    {children}
    {error ? (
      <p className="text-xs text-rose-400 flex items-center gap-1"><AlertCircle size={13} />{error}</p>
    ) : hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
  </div>
);

const PasswordInput = ({ value, onChange, placeholder = 'Password', onEnter }) => {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        type={show ? 'text' : 'password'} value={value} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onEnter && onEnter()}
        className={inputCls + ' pr-12'}
      />
      <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="absolute right-3 top-3 text-slate-400">
        {show ? <EyeOff size={20} /> : <Eye size={20} />}
      </button>
    </div>
  );
};

const OtpInput = ({ value, onChange, error }) => (
  <div className="relative">
    <div className="flex gap-2 justify-between">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className={`flex-1 h-14 rounded-xl border flex items-center justify-center text-xl font-bold bg-[#171a24] ${
          error ? 'border-rose-500 text-rose-300' : value.length === i ? 'border-amber-400 ring-2 ring-amber-400/20 text-white' : 'border-[#262b3a] text-white'}`}>
          {value[i] || ''}
        </div>
      ))}
    </div>
    <input
      autoFocus inputMode="numeric" maxLength={6} value={value} aria-label="6 digit code"
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      className="absolute inset-0 w-full h-full opacity-0 cursor-text"
    />
  </div>
);

const AvatarImage = ({ src, initial = 'M', alt = '', className = 'h-full w-full object-cover' }) => {
  const [failedSrc, setFailedSrc] = useState('');
  if (!src || failedSrc === src) {
    return (
      <span aria-label={alt || undefined} aria-hidden={!alt} className="flex h-full w-full items-center justify-center rounded-full bg-zinc-700 text-xs font-bold text-white">
        {initial}
      </span>
    );
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" className={className} onError={() => setFailedSrc(src)} />;
};

const getStrength = (p) => {
  let s = 0;
  if (p.length >= 8) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p)) s++;
  return s;
};

/* ---------- app ---------- */
export default function App() {
  const [screen, setScreen] = useState('welcome');
  const [toast, setToast] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [busy, setBusy] = useState(false);
  const [authResolving, setAuthResolving] = useState(false);
  const signingUp = useRef(false);
  const profileSetupPromises = useRef(new Map());

  // signup
  const [step, setStep] = useState(1);
  const [f, setF] = useState({ name: '', email: '', password: '', day: '1', month: 'January', year: String(CURRENT_YEAR - 18), username: '' });
  const [otp, setOtp] = useState('');
  const [errors, setErrors] = useState({});
  const [resend, setResend] = useState(0);
  const set = (k, v) => { setF((p) => ({ ...p, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };

  // login
  const [loginId, setLoginId] = useState('');
  const [loginPw, setLoginPw] = useState('');
  const [loginErr, setLoginErr] = useState('');
  const [loginMode, setLoginMode] = useState('email');
  const [phone, setPhone] = useState('');
  const [phoneStage, setPhoneStage] = useState('enter');
  const [phoneOtp, setPhoneOtp] = useState('');

  // dashboard
  const [tab, setTab] = useState('home');
  const [mountedTabs, setMountedTabs] = useState({ home: true });
  const [isOffline, setIsOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const [networkRefreshKey, setNetworkRefreshKey] = useState(0);
  const [feedMode, setFeedMode] = useState('Home');
  const [feedMenuOpen, setFeedMenuOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [notificationError, setNotificationError] = useState('');
  const [stories, setStories] = useState([]);
  const [viewedStoryIds, setViewedStoryIds] = useState([]);
  const [followingUserIds, setFollowingUserIds] = useState([]);
  const [pendingFollowUserIds, setPendingFollowUserIds] = useState([]);
  const [incomingFollowRequests, setIncomingFollowRequests] = useState([]);
  const [followRequestBusyId, setFollowRequestBusyId] = useState(null);
  const [privacyProfile, setPrivacyProfile] = useState(null);
  const [onlineUserIds, setOnlineUserIds] = useState([]);
  const [favoriteUserIds, setFavoriteUserIds] = useState([]);
  const [storyViewerIndex, setStoryViewerIndex] = useState(null);
  const [storyReply, setStoryReply] = useState('');
  const [storyReplyBusy, setStoryReplyBusy] = useState(false);
  const [carouselIndexes, setCarouselIndexes] = useState({});
  const [feedPosts, setFeedPosts] = useState([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [feedHasMore, setFeedHasMore] = useState(true);
  const [feedLoadingMore, setFeedLoadingMore] = useState(false);
  const [likedPostIds, setLikedPostIds] = useState([]);
  const [savedPostIds, setSavedPostIds] = useState([]);
  const [repostedPostIds, setRepostedPostIds] = useState([]);
  const [mutedAuthors, setMutedAuthors] = useState([]);
  const [hiddenPostIds, setHiddenPostIds] = useState([]);
  const [openPostMenuId, setOpenPostMenuId] = useState(null);
  const [heartPopPostId, setHeartPopPostId] = useState(null);
  const [commentPostId, setCommentPostId] = useState(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [comments, setComments] = useState([]);
  const [commentLoading, setCommentLoading] = useState(false);
  const [commentError, setCommentError] = useState('');
  const [sharePostId, setSharePostId] = useState(null);
  const [shareReel, setShareReel] = useState(null);
  const [shareProfiles, setShareProfiles] = useState([]);
  const [shareRecentIds, setShareRecentIds] = useState([]);
  const [shareSearch, setShareSearch] = useState('');
  const [shareSentIds, setShareSentIds] = useState([]);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareSending, setShareSending] = useState(false);
  const [shareActionBusy, setShareActionBusy] = useState('');
  const [shareCopied, setShareCopied] = useState(false);
  const [directMessageTargetId, setDirectMessageTargetId] = useState('');
  const [postComposerOpen, setPostComposerOpen] = useState(false);
  const [postFiles, setPostFiles] = useState([]);
  const [postPreviewUrls, setPostPreviewUrls] = useState([]);
  const [postCaption, setPostCaption] = useState('');
  const [postLocation, setPostLocation] = useState('');
  const [postError, setPostError] = useState('');
  const [postBusy, setPostBusy] = useState(false);
  const [postMusic, setPostMusic] = useState(null);
  const [postMediaEdits, setPostMediaEdits] = useState({});
  const [storyMusic, setStoryMusic] = useState(null);
  const [storyMediaEdits, setStoryMediaEdits] = useState({});
  const [mediaEditorMode, setMediaEditorMode] = useState('');
  const [storyBusy, setStoryBusy] = useState(false);
  const [storyComposerOpen, setStoryComposerOpen] = useState(false);
  const [storyFiles, setStoryFiles] = useState([]);
  const [storyPreviewUrls, setStoryPreviewUrls] = useState([]);
  const [storyError, setStoryError] = useState('');
  const [storyCloseFriends, setStoryCloseFriends] = useState(false);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [searchRefreshToken, setSearchRefreshToken] = useState(0);
  const [createChooserOpen, setCreateChooserOpen] = useState(false);
  const [createTripOpen, setCreateTripOpen] = useState(false);
  const [journeyTripId, setJourneyTripId] = useState('');
  const [tripsReloadKey, setTripsReloadKey] = useState(0);
  const [tripPendingCount, setTripPendingCount] = useState(0);
  const [travellerProfile, setTravellerProfile] = useState(null);
  const [onboardingProfile, setOnboardingProfile] = useState(null);
  const [messageGroupTarget, setMessageGroupTarget] = useState({ id: '', key: 0 });
  const [reelStudioToken, setReelStudioToken] = useState(0);
  const onboardingCheckedFor = useRef('');
  const [messages, setMessages] = useState([]);
  const [messageMode, setMessageMode] = useState('community');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');
  const [inputMessage, setInputMessage] = useState('');
  const chatEnd = useRef(null);
  const feedScrollRef = useRef(null);
  const feedPageRef = useRef(0);
  const feedMorePendingRef = useRef(false);
  const feedMenuRef = useRef(null);
  const storyFileRef = useRef(null);
  const postFileRef = useRef(null);
  const lastPostTapAt = useRef({});
  const heartPopTimer = useRef(null);
  const pendingLikeIds = useRef(new Set());
  const pendingSaveIds = useRef(new Set());
  const pendingRepostIds = useRef(new Set());
  const pendingStoryViewIds = useRef(new Set());
  const postPreviewUrlsRef = useRef([]);
  const storyPreviewUrlsRef = useRef([]);
  const pendingNotificationReadIds = useRef(new Set());
  const pendingDeletePostIds = useRef(new Set());
  const privacyProfileRef = useRef(privacyProfile);
  const screenTimeBusyRef = useRef(false);
  const screenTimeReminderDateRef = useRef('');
  const screenTimeErrorShownRef = useRef(false);
  privacyProfileRef.current = privacyProfile;

  const showToast = useCallback((text, type = 'ok') => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 2600);
  }, []);

  const replacePostFiles = (files) => {
    postPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    const urls = files.map((file) => URL.createObjectURL(file));
    postPreviewUrlsRef.current = urls;
    setPostFiles(files);
    setPostPreviewUrls(urls);
  };

  const replaceStoryFiles = (files) => {
    storyPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    const urls = files.map((file) => URL.createObjectURL(file));
    storyPreviewUrlsRef.current = urls;
    setStoryFiles(files);
    setStoryPreviewUrls(urls);
  };

  const fetchSocialData = useCallback(async (userId, silent = false, append = false) => {
    if (!userId) return;
    const cached = !append ? socialFeedCache.get(userId) : null;
    if (cached && !silent) {
      setFeedPosts(cached.feedPosts);
      setStories(cached.stories);
      setPrivacyProfile(cached.privacyProfile);
      setLikedPostIds(cached.likedPostIds);
      setSavedPostIds(cached.savedPostIds);
      setRepostedPostIds(cached.repostedPostIds);
      setFavoriteUserIds(cached.favoriteUserIds);
      setFollowingUserIds(cached.followingUserIds);
      setPendingFollowUserIds(cached.pendingFollowUserIds);
      setViewedStoryIds(cached.viewedStoryIds);
      setFeedLoading(false);
    } else if (!silent) {
      setFeedLoading(true);
    }
    setFeedError('');
    const page = append ? feedPageRef.current + 1 : 0;
    if (page === 0) feedPageRef.current = 0;

    const { data: posts, error: postsError } = await supabase
      .from('posts')
      .select('id, user_id, username, avatar_url, media_paths, caption, location, likes_count, comments_count, music_title, music_artist, music_cover, music_preview_url, music_start_sec, music_duration, media_edits, created_at')
      .order('created_at', { ascending: false })
      .range(page * 10, page * 10 + 9);

    if (postsError) {
      console.error('Social feed load error:', postsError.message);
      setFeedError(`Could not load posts. Run the social feed migration in Supabase. ${postsError.message}`);
      setFeedLoading(false);
      return;
    }
    feedPageRef.current = page;
    setFeedHasMore((posts || []).length === 10);

    const postIds = (posts || []).map((post) => post.id);
    const emptyResult = Promise.resolve({ data: [], error: null });
    const [likesResult, savesResult, repostsResult, favoritesResult, followsResult, pendingFollowsResult, incomingFollowsResult, storiesResult] = await Promise.all([
      postIds.length
        ? supabase.from('post_likes').select('post_id').eq('user_id', userId).in('post_id', postIds)
        : emptyResult,
      postIds.length
        ? supabase.from('post_saves').select('post_id').eq('user_id', userId).in('post_id', postIds)
        : emptyResult,
      postIds.length
        ? supabase.from('reposts').select('user_id,post_id,created_at').in('post_id', postIds).order('created_at', { ascending: false }).limit(2000)
        : emptyResult,
      supabase.from('user_favorites').select('favorite_id').eq('user_id', userId),
      supabase.from('follows').select('following_id').eq('follower_id', userId).eq('status', 'accepted'),
      supabase.from('follows').select('following_id').eq('follower_id', userId).eq('status', 'pending'),
      supabase.from('follows').select('follower_id,created_at').eq('following_id', userId).eq('status', 'pending').order('created_at', { ascending: false }),
      supabase.from('stories')
        .select('id, user_id, username, avatar_url, media_path, is_close_friends, music_title, music_artist, music_cover, music_preview_url, music_start_sec, music_duration, media_edits, created_at, expires_at')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(100)
    ]);

    const activeStories = storiesResult.data || [];
    const latestRepostersByPost = new Map();
    (repostsResult.data || []).forEach((repost) => {
      if (repost.post_id && !latestRepostersByPost.has(repost.post_id)) {
        latestRepostersByPost.set(repost.post_id, repost.user_id);
      }
    });
    const profileUserIds = [...new Set([
      userId,
      ...(posts || []).map((post) => post.user_id),
      ...latestRepostersByPost.values(),
      ...activeStories.map((story) => story.user_id),
      ...(incomingFollowsResult.data || []).map((request) => request.follower_id)
    ])];
    const profilesResult = profileUserIds.length
      ? await supabase.from('profiles').select('id, username, full_name, avatar_url, is_private, privacy_settings, blocked_users, muted_users, close_friends').in('id', profileUserIds)
      : { data: [], error: null };
    const profilesById = new Map((profilesResult.data || []).map((profile) => [profile.id, profile]));
    const ownProfile = profilesById.get(userId);
    const activityResult = ownProfile?.privacy_settings?.show_activity_status === false || !profileUserIds.length
      ? { data: [], error: null }
      : await supabase.from('user_activity_status').select('user_id,updated_at')
        .in('user_id', profileUserIds)
        .eq('is_online', true)
        .gte('updated_at', new Date(Date.now() - 3 * 60 * 1000).toISOString());
    const relatedError = likesResult.error || savesResult.error || repostsResult.error || favoritesResult.error || followsResult.error || pendingFollowsResult.error || incomingFollowsResult.error || storiesResult.error || profilesResult.error || activityResult.error;
    const storyIds = activeStories.map((story) => story.id);
    const viewsResult = storyIds.length
      ? await supabase.from('story_views').select('story_id').eq('user_id', userId).in('story_id', storyIds)
      : { data: [], error: null };

    const blockedIds = new Set(ownProfile?.blocked_users || []);
    const mutedIds = new Set(ownProfile?.muted_users || []);
    const acceptedFollowing = new Set((followsResult.data || []).map((follow) => follow.following_id));
    const visiblePosts = (posts || []).filter((post) => {
      const owner = profilesById.get(post.user_id);
      if (post.user_id !== userId && (blockedIds.has(post.user_id)
        || (owner?.blocked_users || []).includes(userId))) return false;
      if (post.user_id !== userId && mutedIds.has(post.user_id)) return false;
      if (post.user_id !== userId && owner?.is_private && !acceptedFollowing.has(post.user_id)) return false;
      if (post.user_id !== userId && !acceptedFollowing.has(post.user_id)
        && owner?.privacy_settings?.account_suggestions === false) return false;
      return true;
    });
    const repostRows = repostsResult.data || [];
    const loadedPosts = visiblePosts.map((post) => {
      const postReposts = repostRows.filter((repost) => repost.post_id === post.id);
      const visibleReposter = postReposts.find((repost) => {
        if (repost.user_id === userId) return true;
        const reposter = profilesById.get(repost.user_id);
        return !blockedIds.has(repost.user_id)
          && !(reposter?.blocked_users || []).includes(userId);
      });
      return toFeedPost({
        ...post,
        username: displayUsername(profilesById.get(post.user_id)?.username, post.username),
        avatar_url: profilesById.get(post.user_id)?.avatar_url || post.avatar_url,
        hide_like_counts: profilesById.get(post.user_id)?.privacy_settings?.hide_like_counts === true,
        repost_count: postReposts.length,
        reposted_by_username: visibleReposter
          ? displayUsername(profilesById.get(visibleReposter.user_id)?.username, '')
          : ''
      });
    });
    const nextLikedIds = (likesResult.data || []).map((like) => like.post_id);
    const nextSavedIds = (savesResult.data || []).map((save) => save.post_id);
    const nextRepostedIds = repostRows.filter((repost) => repost.user_id === userId).map((repost) => repost.post_id);
    const nextFavoriteIds = (favoritesResult.data || []).map((favorite) => favorite.favorite_id);
    const nextFollowingIds = (followsResult.data || []).map((follow) => follow.following_id);
    const nextPendingIds = (pendingFollowsResult.data || []).map((follow) => follow.following_id);
    const nextViewedStoryIds = (viewsResult.data || []).map((view) => view.story_id);
    const nextStories = activeStories.filter((story) => {
      if (story.user_id === userId) return true;
      const owner = profilesById.get(story.user_id);
      if (!owner || blockedIds.has(story.user_id) || (owner.blocked_users || []).includes(userId)) return false;
      if (mutedIds.has(story.user_id)) return false;
      if (owner.is_private && !acceptedFollowing.has(story.user_id)) return false;
      if ((owner.privacy_settings?.hide_story_from || []).includes(userId)) return false;
      if (story.is_close_friends && !(owner.close_friends || []).includes(userId)) return false;
      return true;
    }).map((story) => toStory({
      ...story,
      username: displayUsername(profilesById.get(story.user_id)?.username, story.username),
      avatar_url: profilesById.get(story.user_id)?.avatar_url || story.avatar_url
    }));

    setFeedPosts((previous) => {
      if (!page) return loadedPosts;
      const seen = new Set(previous.map((post) => post.id));
      return [...previous, ...loadedPosts.filter((post) => !seen.has(post.id))];
    });
    const mergeIds = (previous, next) => page ? [...new Set([...previous, ...next])] : next;
    setLikedPostIds((previous) => mergeIds(previous, nextLikedIds));
    setSavedPostIds((previous) => mergeIds(previous, nextSavedIds));
    setRepostedPostIds((previous) => mergeIds(previous, nextRepostedIds));
    setFavoriteUserIds(nextFavoriteIds);
    setFollowingUserIds(nextFollowingIds);
    setPendingFollowUserIds(nextPendingIds);
    setIncomingFollowRequests((incomingFollowsResult.data || []).map((request) => ({
      ...request,
      profile: profilesById.get(request.follower_id)
    })).filter((request) => request.profile));
    setPrivacyProfile(ownProfile || null);
    setOnlineUserIds((activityResult.data || []).map((status) => status.user_id).filter((id) => {
      const owner = profilesById.get(id);
      return owner?.privacy_settings?.show_activity_status !== false
        && !blockedIds.has(id)
        && !(owner?.blocked_users || []).includes(userId);
    }));
    setStories(nextStories);
    const currentProfile = profilesById.get(userId);
    if (currentProfile) {
      setCurrentUser((previous) => {
        if (!previous || previous.id !== userId) return previous;
        const username = displayUsername(currentProfile.username, previous.username);
        const avatarUrl = currentProfile.avatar_url || previous.avatar_url || '';
        return username === previous.username && avatarUrl === previous.avatar_url
          ? previous
          : { ...previous, username, avatar_url: avatarUrl };
      });
    }
    setViewedStoryIds(nextViewedStoryIds);
    if (!page && !relatedError && !viewsResult.error) {
      socialFeedCache.set(userId, {
        feedPosts: loadedPosts,
        stories: nextStories,
        privacyProfile: ownProfile || null,
        likedPostIds: nextLikedIds,
        savedPostIds: nextSavedIds,
        repostedPostIds: nextRepostedIds,
        favoriteUserIds: nextFavoriteIds,
        followingUserIds: nextFollowingIds,
        pendingFollowUserIds: nextPendingIds,
        viewedStoryIds: nextViewedStoryIds
      });
    }
    if (relatedError || viewsResult.error) {
      const error = relatedError || viewsResult.error;
      console.error('Social feed related data load error:', error.message);
      setFeedError(`Could not load all social data. Run the social feed migration in Supabase. ${error.message}`);
    }
    setFeedLoading(false);
  }, []);

  const loadMoreFeed = useCallback(async () => {
    if (!currentUser?.id || !feedHasMore || feedLoading || feedError || feedMorePendingRef.current) return;
    feedMorePendingRef.current = true;
    setFeedLoadingMore(true);
    try {
      await fetchSocialData(currentUser.id, true, true);
    } finally {
      feedMorePendingRef.current = false;
      setFeedLoadingMore(false);
    }
  }, [currentUser?.id, feedError, feedHasMore, feedLoading, fetchSocialData]);

  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => {
      setIsOffline(false);
      setNetworkRefreshKey((key) => key + 1);
      if (currentUser?.id) void fetchSocialData(currentUser.id, true);
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [currentUser?.id, fetchSocialData]);

  useEffect(() => {
    setMountedTabs((previous) => (previous[tab] ? previous : { ...previous, [tab]: true }));
  }, [tab]);

  useEffect(() => {
    if (screen !== 'dashboard' || tab !== 'home') return undefined;
    const node = feedScrollRef.current;
    if (!node) return undefined;
    const checkNearBottom = () => {
      if (node.scrollHeight - node.scrollTop - node.clientHeight < 500) void loadMoreFeed();
    };
    node.addEventListener('scroll', checkNearBottom, { passive: true });
    checkNearBottom();
    return () => node.removeEventListener('scroll', checkNearBottom);
  }, [feedLoadingMore, feedPosts.length, loadMoreFeed, screen, tab]);

  const fetchNotifications = useCallback(async (userId) => {
    if (!userId) return [];
    setNotificationLoading(true);
    setNotificationError('');
    const { data, error } = await supabase
      .from('notifications')
      .select('id, recipient_id, actor_id, actor_username, actor_avatar, type, post_id, text, is_read, created_at')
      .eq('recipient_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);
    setNotificationLoading(false);
    if (error) {
      console.error('Notification load error:', error.message);
      setNotificationError(`Could not load notifications. Run the notifications migration in Supabase. ${error.message}`);
      setNotifications([]);
      return [];
    }
    setNotifications(data || []);
    return data || [];
  }, []);

  const markNotificationsRead = useCallback(async (notificationIds) => {
    if (!currentUser?.id || notificationIds.length === 0) return;
    const ids = [...new Set(notificationIds)].filter((id) => !pendingNotificationReadIds.current.has(id));
    if (ids.length === 0) return;
    ids.forEach((id) => pendingNotificationReadIds.current.add(id));

    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('recipient_id', currentUser.id)
      .in('id', ids);
    ids.forEach((id) => pendingNotificationReadIds.current.delete(id));
    if (error) {
      console.error('Notification read update error:', error.message);
      setNotificationError(`Could not mark notifications as read. ${error.message}`);
      return;
    }
    setNotifications((previous) => previous.map((notification) => (
      ids.includes(notification.id) ? { ...notification, is_read: true } : notification
    )));
  }, [currentUser?.id]);

  useEffect(() => {
    if (screen !== 'dashboard' || !currentUser?.id) return undefined;
    const timer = window.setInterval(async () => {
      if (document.visibilityState === 'hidden' || screenTimeBusyRef.current) return;
      const ownerProfile = privacyProfileRef.current;
      if (!ownerProfile) return;
      screenTimeBusyRef.current = true;
      const day = new Date().toISOString().slice(0, 10);
      const settings = ownerProfile.privacy_settings || {};
      const priorSeconds = Number(settings.screen_time_by_day?.[day]) || 0;
      try {
        const { data: nextDays, error: updateError } = await supabase.rpc('caspian_record_screen_time', {
          p_day: day,
          p_increment: 60
        });
        if (updateError) throw updateError;
        const nextSeconds = Number(nextDays?.[day]) || priorSeconds + 60;
        const updatedProfile = {
          ...ownerProfile,
          privacy_settings: { ...settings, screen_time_by_day: nextDays }
        };
        privacyProfileRef.current = updatedProfile;
        setPrivacyProfile(updatedProfile);
        const reminderMinutes = { '15m': 15, '30m': 30, '1h': 60 }[settings.daily_usage_reminder];
        const reminderKey = `${day}-${settings.daily_usage_reminder}`;
        if (reminderMinutes && priorSeconds < reminderMinutes * 60 && nextSeconds >= reminderMinutes * 60
          && screenTimeReminderDateRef.current !== reminderKey) {
          screenTimeReminderDateRef.current = reminderKey;
          showToast(`You’ve used Caspian Pal for ${settings.daily_usage_reminder} today.`);
        }
      } catch (timeError) {
        console.error('Could not persist daily screen time:', timeError);
        if (!screenTimeErrorShownRef.current) {
          screenTimeErrorShownRef.current = true;
          showToast(`Daily usage tracking is unavailable. ${timeError.message}`, 'err');
        }
      } finally {
        screenTimeBusyRef.current = false;
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [currentUser?.id, screen, showToast]);

  const respondToFollowRequest = async (request, approve) => {
    if (!currentUser?.id || !request?.follower_id || followRequestBusyId) return;
    setFollowRequestBusyId(request.follower_id);
    try {
      const result = approve
        ? await supabase.from('follows').update({ status: 'accepted' })
          .eq('follower_id', request.follower_id)
          .eq('following_id', currentUser.id)
          .eq('status', 'pending')
        : await supabase.from('follows').delete()
          .eq('follower_id', request.follower_id)
          .eq('following_id', currentUser.id)
          .eq('status', 'pending');
      if (result.error) throw result.error;
      setIncomingFollowRequests((previous) => previous.filter((item) => item.follower_id !== request.follower_id));
      showToast(approve ? 'Follow request approved.' : 'Follow request declined.');
      void fetchSocialData(currentUser.id, true);
    } catch (requestError) {
      showToast(`Could not ${approve ? 'approve' : 'decline'} follow request. ${requestError.message}`, 'err');
    } finally {
      setFollowRequestBusyId(null);
    }
  };

  useEffect(() => {
    if (resend <= 0) return;
    const t = setTimeout(() => setResend((r) => r - 1), 1000);
    return () => clearTimeout(t);
  }, [resend]);

  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, tab]);

  useEffect(() => {
    if (screen !== 'dashboard' || tab !== 'message' || messageMode !== 'community' || !currentUser?.id) return;

    let active = true;
    setChatLoading(true);
    setChatError('');

    const loadMessages = async () => {
      const { data, error } = await supabase
        .from('community_messages')
        .select('id, user_id, sender_name, body, created_at')
        .order('created_at', { ascending: false })
        .limit(100);

      if (!active) return;
      setChatLoading(false);
      if (error) {
        console.error('Community chat load error:', error.message);
        setChatError('Messages load nahi hue. Supabase table setup check karein.');
        return;
      }
      setMessages((data || []).reverse());
    };

    loadMessages();

    const channel = supabase
      .channel('community-messages-live')
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'community_messages',
      }, (payload) => {
        if (!active) return;
        setMessages((previous) => {
          if (previous.some((message) => message.id === payload.new.id)) return previous;
          return [...previous, payload.new];
        });
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error('Community chat realtime status:', status);
          if (active) setChatError('Live updates connect nahi hue. Supabase Realtime setup check karein.');
        }
      });

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [screen, tab, messageMode, currentUser?.id]);

  useEffect(() => {
    if (screen !== 'dashboard' || !currentUser?.id) return undefined;
    const userId = currentUser.id;
    fetchSocialData(userId);

    const channel = supabase
      .channel(`social-feed-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, () => {
        fetchSocialData(userId, true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reposts' }, () => {
        fetchSocialData(userId, true);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'stories' }, () => {
        fetchSocialData(userId, true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follows', filter: `following_id=eq.${userId}` }, () => {
        fetchSocialData(userId, true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follows', filter: `follower_id=eq.${userId}` }, () => {
        fetchSocialData(userId, true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_activity_status' }, (payload) => {
        const statusUserId = payload.new?.user_id || payload.old?.user_id;
        if (statusUserId !== userId) fetchSocialData(userId, true);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [screen, currentUser?.id, fetchSocialData]);

  useEffect(() => {
    if (screen !== 'dashboard' || !currentUser?.id || !privacyProfile) return undefined;
    const userId = currentUser.id;
    const setOnline = async (isOnline) => {
      if (privacyProfile.privacy_settings?.show_activity_status === false) return;
      const { error } = await supabase.from('user_activity_status').upsert({
        user_id: userId,
        is_online: isOnline,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id' });
      if (error) console.error('Activity status update error:', error.message);
    };
    if (privacyProfile.privacy_settings?.show_activity_status === false) {
      supabase.from('user_activity_status').delete().eq('user_id', userId)
        .then(({ error }) => { if (error) console.error('Activity status removal error:', error.message); });
      setOnlineUserIds([]);
      return undefined;
    }
    const updateVisibility = () => { void setOnline(document.visibilityState === 'visible'); };
    const markOffline = () => { void setOnline(false); };
    updateVisibility();
    const heartbeat = window.setInterval(updateVisibility, 60_000);
    document.addEventListener('visibilitychange', updateVisibility);
    window.addEventListener('pagehide', markOffline);
    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', updateVisibility);
      window.removeEventListener('pagehide', markOffline);
      void setOnline(false);
    };
  }, [currentUser?.id, privacyProfile, screen]);

  useEffect(() => {
    if (screen !== 'dashboard' || !currentUser?.id) return undefined;
    const userId = currentUser.id;
    let active = true;
    fetchNotifications(userId);

    const channel = supabase
      .channel(`notifications-${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_id=eq.${userId}`
      }, (payload) => {
        if (!active) return;
        setNotifications((previous) => [
          payload.new,
          ...previous.filter((notification) => notification.id !== payload.new.id)
        ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 50));
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_id=eq.${userId}`
      }, (payload) => {
        if (!active) return;
        setNotifications((previous) => previous.map((notification) => (
          notification.id === payload.new.id ? payload.new : notification
        )));
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error('Notification realtime status:', status);
          if (active) setNotificationError('Live notifications are unavailable. Check Supabase Realtime setup.');
        }
      });

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [screen, currentUser?.id, fetchNotifications]);

  useEffect(() => {
    if (!notificationOpen || !currentUser?.id) return;
    fetchNotifications(currentUser.id);
  }, [notificationOpen, currentUser?.id, fetchNotifications]);

  useEffect(() => {
    if (!notificationOpen) return;
    const prefs = privacyProfile?.privacy_settings?.notifications || {};
    if (prefs.paused) return;
    const unreadIds = notifications.filter((notification) => (
      !notification.is_read && prefs[notification.type === 'like' ? 'likes' : 'comments'] !== false
    )).map((notification) => notification.id);
    if (unreadIds.length > 0) markNotificationsRead(unreadIds);
  }, [notificationOpen, notifications, markNotificationsRead, privacyProfile]);

  useEffect(() => {
    if (!feedMenuOpen && openPostMenuId === null) return undefined;
    const closeOutside = (event) => {
      if (feedMenuOpen && !feedMenuRef.current?.contains(event.target)) setFeedMenuOpen(false);
      if (openPostMenuId !== null) {
        const menuRoot = document.querySelector('[data-post-menu-open="true"]');
        if (!menuRoot || !menuRoot.contains(event.target)) setOpenPostMenuId(null);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      setFeedMenuOpen(false);
      setOpenPostMenuId(null);
    };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('touchstart', closeOutside, { passive: true });
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('touchstart', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [feedMenuOpen, openPostMenuId]);

  useEffect(() => {
    if (!currentUser?.id || stories.length === 0) return undefined;
    const expiresAt = Math.min(...stories.map((story) => new Date(story.expires_at).getTime()));
    const timer = setTimeout(() => fetchSocialData(currentUser.id, true), Math.max(0, expiresAt - Date.now() + 1000));
    return () => clearTimeout(timer);
  }, [currentUser?.id, fetchSocialData, stories]);

  const toUser = (u) => ({
    id: u.id,
    name: u.user_metadata?.name || u.user_metadata?.full_name || u.email || u.phone || 'Member',
    email: u.email || '',
    phone: u.phone ? '+' + u.phone.replace('+', '') : '',
    username: u.user_metadata?.username || '',
    avatar_url: u.user_metadata?.avatar_url || u.user_metadata?.picture || '',
    dob: u.user_metadata?.dob || 'Not set'
  });

  const ensureAuthProfile = useCallback(async (user) => {
    if (!user?.id) throw new Error('The signed-in account is missing its user ID.');
    const pending = profileSetupPromises.current.get(user.id);
    if (pending) return pending;

    const setup = (async () => {
      const { data: existing, error: profileError } = await supabase.from('profiles')
        .select('username,full_name,avatar_url').eq('id', user.id).maybeSingle();
      if (profileError) throw profileError;

      const metadata = user.user_metadata || {};
      const metadataUsername = String(metadata.username || '')
        .toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 20);
      const username = String(existing?.username || '').trim()
        || (/^[a-z0-9_]{3,20}$/.test(metadataUsername)
          ? metadataUsername
          : `member_${user.id.replace(/-/g, '').slice(0, 12)}`);
      const profile = {
        id: user.id,
        username,
        full_name: existing?.full_name || metadata.name || metadata.full_name || user.email?.split('@')[0] || 'Member',
        avatar_url: existing?.avatar_url || metadata.avatar_url || metadata.picture || null
      };
      const { data: savedProfile, error: upsertError } = await supabase.from('profiles')
        .upsert(profile, { onConflict: 'id' })
        .select('username,full_name,avatar_url')
        .single();
      if (upsertError) throw upsertError;
      return savedProfile;
    })();

    profileSetupPromises.current.set(user.id, setup);
    try {
      return await setup;
    } finally {
      if (profileSetupPromises.current.get(user.id) === setup) {
        profileSetupPromises.current.delete(user.id);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    const initialUrl = new URL(window.location.href);
    const initialCode = initialUrl.searchParams.get('code');
    const initialHashParams = new URLSearchParams(initialUrl.hash.slice(1));
    const initialAccessToken = initialHashParams.get('access_token');
    const initialOAuthError = initialUrl.searchParams.get('error')
      || initialHashParams.get('error')
      || initialHashParams.get('error_description');
    const hasInitialOAuthCallback = Boolean(initialCode || initialAccessToken || initialOAuthError);
    if (hasInitialOAuthCallback) setAuthResolving(true);

    const cleanOAuthCallbackUrl = () => {
      if (Capacitor.isNativePlatform()) return;
      const currentUrl = new URL(window.location.href);
      let changed = false;
      ['code', 'state', 'error', 'error_description', 'error_code'].forEach((key) => {
        if (currentUrl.searchParams.has(key)) {
          currentUrl.searchParams.delete(key);
          changed = true;
        }
      });
      const hashParams = new URLSearchParams(currentUrl.hash.slice(1));
      ['access_token', 'refresh_token', 'expires_at', 'expires_in', 'token_type', 'type',
        'provider_token', 'provider_refresh_token', 'state', 'error', 'error_description', 'error_code']
        .forEach((key) => {
          if (hashParams.has(key)) {
            hashParams.delete(key);
            changed = true;
          }
        });
      if (changed) {
        const remainingHash = hashParams.toString();
        currentUrl.hash = remainingHash ? `#${remainingHash}` : '';
        window.history.replaceState({}, document.title, currentUrl.toString());
      }
    };

    const finishSignIn = async (session) => {
      if (!active || !session?.user) return;
      setAuthResolving(true);
      if (hasInitialOAuthCallback) cleanOAuthCallbackUrl();
      try {
        const profile = await ensureAuthProfile(session.user);
        if (!active) return;
        const user = toUser(session.user);
        setCurrentUser({
          ...user,
          username: profile.username || user.username,
          name: profile.full_name || user.name,
          avatar_url: profile.avatar_url || user.avatar_url
        });
        setTab('home');
        setScreen('dashboard');
      } catch (profileError) {
        if (!active) return;
        console.error('Signed-in profile setup error:', profileError.message);
        showToast(`Signed in, but profile setup failed. ${profileError.message}`, 'err');
        setCurrentUser(toUser(session.user));
        setTab('home');
        setScreen('dashboard');
      } finally {
        if (active) setAuthResolving(false);
      }
    };

    let handledOAuthUrl = '';
    let handlingOAuthCallback = false;

    const closeOAuthBrowser = async () => {
      try {
        await Browser.close();
      } catch (closeError) {
        console.warn('OAuth browser close error:', closeError.message);
      }
    };

    const handleCallbackUrl = async (url, closeBrowser = false) => {
      if (!url || !url.startsWith(NATIVE_OAUTH_CALLBACK_URL) || url === handledOAuthUrl) return;
      handledOAuthUrl = url;
      handlingOAuthCallback = true;
      setAuthResolving(true);
      if (closeBrowser) await closeOAuthBrowser();

      try {
        const callbackUrl = new URL(url);
        const callbackHash = new URLSearchParams(callbackUrl.hash.slice(1));
        const accessToken = callbackHash.get('access_token') || callbackUrl.searchParams.get('access_token');
        const refreshToken = callbackHash.get('refresh_token') || callbackUrl.searchParams.get('refresh_token') || '';
        const authCode = callbackUrl.searchParams.get('code');
        const callbackError = callbackUrl.searchParams.get('error')
          || callbackUrl.searchParams.get('error_description')
          || callbackHash.get('error_description')
          || callbackHash.get('error');

        if (callbackError) {
          if (active) {
            showToast(`Google sign-in failed. ${callbackError}`, 'err');
            setAuthResolving(false);
          }
          return;
        }

        if (accessToken) {
          const { data, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken
          });
          if (error) throw error;
          if (data?.session && active) void finishSignIn(data.session);
          return;
        }

        if (authCode) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(authCode);
          if (error) throw error;
          if (data?.session && active) void finishSignIn(data.session);
          return;
        }

        if (active) {
          showToast('Google sign-in did not return a session. Please try again.', 'err');
          setAuthResolving(false);
        }
      } catch (callbackError) {
        if (active) {
          console.error('OAuth callback error:', callbackError.message);
          showToast(`Google sign-in failed. ${callbackError.message}`, 'err');
          setAuthResolving(false);
        }
      } finally {
        handlingOAuthCallback = false;
      }
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (signingUp.current) return;
      if (session && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {
        cleanOAuthCallbackUrl();
        setAuthResolving(true);
        window.setTimeout(() => { void finishSignIn(session); }, 0);
      } else if (session) {
        setCurrentUser(toUser(session.user));
      } else if (event === 'INITIAL_SESSION') {
        if (hasInitialOAuthCallback) {
          cleanOAuthCallbackUrl();
          if (initialOAuthError) showToast(`Google sign-in failed. ${initialOAuthError}`, 'err');
        }
        setAuthResolving(false);
      } else if (event === 'SIGNED_OUT') {
        setCurrentUser(null);
        setAuthResolving(false);
      }
    });

    const initializeSession = async () => {
      try {
        // This startup session read also warms the Supabase auth endpoint on the welcome screen.
        const { data, error } = await supabase.auth.getSession();
        if (error && !hasInitialOAuthCallback) throw error;
        if (data?.session) {
          await finishSignIn(data.session);
        } else if (!hasInitialOAuthCallback && active) {
          setAuthResolving(false);
        }
      } catch (sessionError) {
        if (!active) return;
        console.error('Supabase session initialization error:', sessionError.message);
        showToast(sessionError.message, 'err');
        setAuthResolving(false);
      }
    };
    void initializeSession();

    const isNative = Capacitor.isNativePlatform();
    const urlHandle = isNative
      ? CapApp.addListener('appUrlOpen', async ({ url }) => {
          if (url?.startsWith(NATIVE_OAUTH_CALLBACK_URL)) {
            await handleCallbackUrl(url, true);
          }
        })
      : null;
    const browserFinishedHandle = isNative
      ? Browser.addListener('browserFinished', () => {
          if (active && !handlingOAuthCallback) setAuthResolving(false);
        })
      : null;
    if (isNative) {
      void CapApp.getLaunchUrl()
        .then((launch) => {
          if (active && launch?.url?.startsWith(NATIVE_OAUTH_CALLBACK_URL)) {
            void handleCallbackUrl(launch.url, true);
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      subscription.unsubscribe();
      if (urlHandle) void urlHandle.then((handle) => handle.remove());
      if (browserFinishedHandle) void browserFinishedHandle.then((handle) => handle.remove());
    };
  }, [ensureAuthProfile, showToast]);

  const suggestUsername = (name) => {
    const base = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'caspian_user';
    set('username', `${base}_${Math.floor(1000 + Math.random() * 9000)}`);
  };

  /* signup flow */
  const validateStep = () => {
    const e = {};
    if (step === 1) {
      if (f.name.trim().length < 2) e.name = 'Enter your full name.';
    }
    if (step === 2) {
      if (!EMAIL_RE.test(f.email.trim())) e.email = 'Enter a valid email, like name@example.com.';
      if (getStrength(f.password) < 3 || f.password.length < 8) e.password = 'Use 8+ characters with upper and lower case letters and a number.';
    }
    if (step === 3) {
      const d = +f.day, m = MONTHS.indexOf(f.month), y = +f.year;
      const dt = new Date(y, m, d);
      if (dt.getMonth() !== m) e.dob = `${f.month} ${y} does not have ${d} days.`;
      else {
        const now = new Date();
        let age = now.getFullYear() - y;
        if (now < new Date(now.getFullYear(), m, d)) age--;
        if (age < MIN_AGE) e.dob = `You must be at least ${MIN_AGE} years old to join.`;
      }
    }
    if (step === 4) {
      if (!/^[a-z0-9_]{3,20}$/.test(f.username)) e.username = 'Use 3–20 lowercase letters, numbers or underscores.';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const sendCode = async () => {
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: f.email.trim().toLowerCase(),
      options: { shouldCreateUser: true, data: { name: f.name.trim(), username: f.username, dob: `${f.day} ${f.month} ${f.year}` } }
    });
    setBusy(false);
    if (error) { showToast(error.message, 'err'); return false; }
    setResend(30); setOtp('');
    return true;
  };

  const next = async () => {
    if (step === 5) {
      setBusy(true);
      signingUp.current = true;
      const email = f.email.trim().toLowerCase();
      const { error } = await supabase.auth.verifyOtp({ email, token: otp, type: 'email' });
      if (error) {
        signingUp.current = false; setBusy(false);
        setErrors({ otp: 'That code is wrong or expired. Request a new one.' });
        return;
      }
      const { error: e2 } = await supabase.auth.updateUser({
        password: f.password,
        data: { name: f.name.trim(), username: f.username, dob: `${f.day} ${f.month} ${f.year}` }
      });
      signingUp.current = false; setBusy(false);
      if (e2) { showToast(e2.message, 'err'); return; }
      const { data } = await supabase.auth.getSession();
      setCurrentUser(toUser(data.session.user));
      setScreen('dashboard');
      showToast('Email verified. Welcome to Caspian Pal!');
      return;
    }
    if (!validateStep()) return;
    if (step === 3 && !f.username) suggestUsername(f.name);
    if (step === 4 && !(await sendCode())) return;
    setStep(step + 1);
  };

  const back = () => { setErrors({}); step > 1 ? setStep(step - 1) : setScreen('auth'); };

  const startSignup = () => { setStep(1); setErrors({}); setOtp(''); setScreen('signup'); };

  const handleLogin = async () => {
    const email = loginId.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) { setLoginErr('Enter the email you signed up with.'); return; }
    if (!loginPw) { setLoginErr('Enter your password.'); return; }
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password: loginPw });
    setBusy(false);
    if (error) {
      setLoginErr(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message);
      return;
    }
    setLoginErr(''); setTab('home');
    showToast('Welcome back!');
  };

  const sendPhoneOtp = async () => {
    const num = normalizePhone(phone);
    if (!PHONE_RE.test(num)) { setLoginErr('Enter a valid mobile number, like 9876543210.'); return; }
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ phone: num });
    setBusy(false);
    if (error) { setLoginErr(error.message); return; }
    setLoginErr(''); setPhoneOtp(''); setPhoneStage('code'); setResend(30);
    showToast('OTP sent by SMS.');
  };

  const verifyPhoneOtp = async () => {
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ phone: normalizePhone(phone), token: phoneOtp, type: 'sms' });
    setBusy(false);
    if (error) { setLoginErr('That OTP is wrong or expired. Request a new one.'); return; }
    setLoginErr(''); setPhone(''); setPhoneStage('enter'); setPhoneOtp(''); setTab('home');
    showToast('Logged in with your phone number.');
  };

  const googleLogin = async () => {
    const native = Capacitor.isNativePlatform();
    setAuthResolving(true);
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: native ? NATIVE_OAUTH_CALLBACK_URL : window.location.origin,
          skipBrowserRedirect: native,
          queryParams: { prompt: 'select_account' }
        }
      });
      if (error) throw error;
      if (native) {
        if (!data?.url) throw new Error('No OAuth URL returned.');
        await Browser.open({ url: data.url });
      }
    } catch (oauthError) {
      console.error('Google sign-in start error:', oauthError.message);
      showToast(`Could not start Google sign-in. ${oauthError.message}`, 'err');
      setAuthResolving(false);
    }
  };

  const logout = async () => {
    await supabase.auth.signOut();
    socialFeedCache.clear();
    setMountedTabs({ home: true });
    onboardingCheckedFor.current = '';
    setTravellerProfile(null);
    setOnboardingProfile(null);
    setJourneyTripId('');
    setCreateTripOpen(false);
    setCreateChooserOpen(false);
    setTripPendingCount(0);
    setMessageGroupTarget({ id: '', key: 0 });
    setReelStudioToken(0);
    setCurrentUser(null); setLoginId(''); setLoginPw(''); setTab('home'); setScreen('welcome');
  };

  // First-time traveller onboarding: shown until the member has chosen a gender, which
  // Boys Only / Girls Only trips depend on. Skipped quietly if the trips migration is missing.
  useEffect(() => {
    const userId = currentUser?.id;
    if (screen !== 'dashboard' || !userId || onboardingCheckedFor.current === userId) return;
    onboardingCheckedFor.current = userId;
    void (async () => {
      const { data, error } = await supabase.from('profiles')
        .select(TRAVEL_PROFILE_COLUMNS).eq('id', userId).maybeSingle();
      if (onboardingCheckedFor.current !== userId) return;
      if (error) {
        if (!isMissingSchemaError(error)) console.error('Traveller profile load error:', error.message);
        return;
      }
      if (!data) return;
      setTravellerProfile(data);
      if (!data.gender) setOnboardingProfile(data);
    })();
  }, [currentUser?.id, screen]);

  const finishOnboarding = (profile) => {
    setTravellerProfile(profile);
    setOnboardingProfile(null);
    setCurrentUser((user) => user ? { ...user, username: profile.username || user.username } : user);
    showToast('You are all set. Happy travels!');
  };

  const refreshTripPendingCount = useCallback(async () => {
    const userId = currentUser?.id;
    if (!userId) return;
    // RLS returns the member's own requests plus requests on trips they host,
    // so pending rows sent by someone else are requests waiting for this host.
    const { count, error } = await supabase.from('trip_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .neq('requester_id', userId);
    if (!error) setTripPendingCount(count || 0);
  }, [currentUser?.id]);

  useEffect(() => {
    if (screen !== 'dashboard' || !currentUser?.id) return undefined;
    void refreshTripPendingCount();
    const channel = supabase.channel(`trip-request-badge-${currentUser.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_requests' }, () => { void refreshTripPendingCount(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [currentUser?.id, networkRefreshKey, refreshTripPendingCount, screen]);

  const openTripChat = useCallback((groupId) => {
    if (!groupId) return;
    setJourneyTripId('');
    setSelectedProfileId('');
    setDirectMessageTargetId('');
    setMessageGroupTarget({ id: groupId, key: Date.now() });
    setMessageMode('direct');
    setTab('message');
  }, []);

  const openCreateTrip = () => {
    setCreateChooserOpen(false);
    setCreateTripOpen(true);
  };

  const openReelStudio = () => {
    setCreateChooserOpen(false);
    setTab('reels');
    setReelStudioToken(Date.now());
  };

  // Members of the trip feed are filtered by the freshest block list from privacy settings.
  const tripViewer = useMemo(() => (travellerProfile ? {
    ...travellerProfile,
    blocked_users: privacyProfile?.blocked_users || travellerProfile.blocked_users || []
  } : null), [privacyProfile?.blocked_users, travellerProfile]);

  const send = async () => {
    const body = inputMessage.trim();
    if (!body || chatBusy || !currentUser?.id) return;
    if (body.length > 2000) {
      showToast('Message 2000 characters se chhota rakhein.', 'err');
      return;
    }

    setChatBusy(true);
    setChatError('');
    const { data, error } = await supabase
      .from('community_messages')
      .insert({ user_id: currentUser.id, sender_name: currentUser.name || 'Member', body })
      .select('id, user_id, sender_name, body, created_at')
      .single();
    setChatBusy(false);

    if (error) {
      console.error('Community chat send error:', error.message);
      setChatError('Message send nahi hua. Table/policy setup check karein.');
      return;
    }

    setMessages((previous) => previous.some((message) => message.id === data.id)
      ? previous
      : [...previous, data]);
    setInputMessage('');
  };

  const initial = (currentUser?.name || 'C').charAt(0).toUpperCase();
  const resolvedAvatarUrl = privacyProfile?.avatar_url
    || currentUser?.user_metadata?.avatar_url
    || currentUser?.user_metadata?.picture
    || currentUser?.avatar_url
    || '';
  const storyItems = useMemo(() => [
    (() => {
      const activeOwnStory = stories.find((story) => story.user_id === currentUser?.id);
      return {
        id: 'your-story',
        storyId: activeOwnStory?.id,
        user_id: currentUser?.id,
        username: activeOwnStory?.username || currentUser?.username || '',
        avatar_url: resolvedAvatarUrl,
        image: activeOwnStory?.image || '',
        isOwn: true,
        viewed: true
      };
    })(),
    ...stories
      .filter((story) => story.user_id !== currentUser?.id)
      .map((story) => ({ ...story, storyId: story.id, viewed: viewedStoryIds.includes(story.id) }))
  ], [currentUser?.id, currentUser?.username, resolvedAvatarUrl, stories, viewedStoryIds]);
  const activeStory = storyViewerIndex === null ? null : storyItems[storyViewerIndex];
  const commentPost = feedPosts.find((post) => post.id === commentPostId);
  const sharePost = feedPosts.find((post) => post.id === sharePostId);
  const notificationPrefs = privacyProfile?.privacy_settings?.notifications || {};
  const visibleNotifications = notifications.filter((notification) => (
    !notificationPrefs.paused
    && notificationPrefs[notification.type === 'like' ? 'likes' : 'comments'] !== false
  ));
  const visibleFollowRequests = notificationPrefs.paused || notificationPrefs.new_followers === false
    ? [] : incomingFollowRequests;
  const unreadNotificationCount = visibleNotifications.filter((notification) => !notification.is_read).length + visibleFollowRequests.length;
  const feed = useMemo(() => {
    const visiblePosts = feedPosts.filter((post) => {
      const hiddenByPrivacy = [
        ...(privacyProfile?.blocked_users || []),
        ...(privacyProfile?.muted_users || [])
      ].includes(post.user_id);
      if (hiddenPostIds.includes(post.id) || mutedAuthors.includes(post.user_id) || hiddenByPrivacy) return false;
      if (feedMode === 'Following') return followingUserIds.includes(post.user_id);
      if (feedMode === 'Favorites') return favoriteUserIds.includes(post.user_id);
      return true;
    });
    const selectedTopics = privacyProfile?.privacy_settings?.feed_topics || [];
    if (feedMode !== 'Home' || !selectedTopics.length) return visiblePosts;
    const score = (post) => {
      const content = `${post.caption || ''} ${post.location || ''}`.toLowerCase();
      return selectedTopics.reduce((total, topic) => total + (
        (FEED_TOPIC_TERMS[topic] || [topic.toLowerCase()]).some((term) => content.includes(term)) ? 1 : 0
      ), 0);
    };
    return visiblePosts.sort((first, second) => (
      score(second) - score(first)
      || new Date(second.created_at).getTime() - new Date(first.created_at).getTime()
    ));
  }, [feedMode, feedPosts, favoriteUserIds, followingUserIds, hiddenPostIds, mutedAuthors, privacyProfile]);

  const getCurrentProfile = async () => {
    if (!currentUser?.id) return { profile: null, error: new Error('Sign in before creating a post or story.') };
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, full_name, avatar_url')
      .eq('id', currentUser.id)
      .maybeSingle();
    if (error) return { profile: null, error };

    const username = String(data?.username || '').trim();
    if (username) {
      return {
        profile: {
          username,
          avatar_url: data.avatar_url || currentUser.avatar_url || null
        },
        error: null
      };
    }

    const fallbackUsername = displayUsername(
      currentUser.username,
      `member_${currentUser.id.replace(/-/g, '').slice(0, 12)}`
    );
    const { data: savedProfile, error: saveError } = await supabase
      .from('profiles')
      .upsert({
        id: currentUser.id,
        username: fallbackUsername,
        full_name: data?.full_name || currentUser.name || null,
        avatar_url: data?.avatar_url || currentUser.avatar_url || null
      })
      .select('username, avatar_url')
      .single();
    if (saveError) return { profile: null, error: saveError };
    setCurrentUser((previous) => previous?.id === currentUser.id
      ? { ...previous, username: savedProfile.username, avatar_url: savedProfile.avatar_url || '' }
      : previous);

    return {
      profile: {
        username: savedProfile.username,
        avatar_url: savedProfile.avatar_url
      },
      error: null
    };
  };

  const toggleLike = async (postId) => {
    if (!currentUser?.id || pendingLikeIds.current.has(postId)) return;
    const wasLiked = likedPostIds.includes(postId);
    pendingLikeIds.current.add(postId);
    setLikedPostIds((previous) => wasLiked ? previous.filter((id) => id !== postId) : [...previous, postId]);
    setFeedPosts((previous) => previous.map((post) => post.id === postId
      ? { ...post, likes_count: Math.max(0, post.likes_count + (wasLiked ? -1 : 1)) }
      : post));

    const result = wasLiked
      ? await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', currentUser.id)
      : await supabase.from('post_likes').insert({ post_id: postId, user_id: currentUser.id });

    pendingLikeIds.current.delete(postId);
    if (error) {
      console.error('Post like update error:', result.error.message);
      setLikedPostIds((previous) => wasLiked ? [...previous, postId] : previous.filter((id) => id !== postId));
      setFeedPosts((previous) => previous.map((post) => post.id === postId
        ? { ...post, likes_count: Math.max(0, post.likes_count + (wasLiked ? 1 : -1)) }
        : post));
      showToast(`Like could not be saved. ${result.error.message}`, 'err');
      return;
    }

    const { data, error } = await supabase.from('posts').select('likes_count').eq('id', postId).single();
    if (error) {
      console.error('Post like count refresh error:', error.message);
      return;
    }
    setFeedPosts((previous) => previous.map((post) => post.id === postId ? { ...post, likes_count: data.likes_count } : post));
  };

  const toggleSaved = async (postId) => {
    if (!currentUser?.id || pendingSaveIds.current.has(postId)) return;
    const wasSaved = savedPostIds.includes(postId);
    pendingSaveIds.current.add(postId);
    setSavedPostIds((previous) => wasSaved ? previous.filter((id) => id !== postId) : [...previous, postId]);
    const result = wasSaved
      ? await supabase.from('post_saves').delete().eq('post_id', postId).eq('user_id', currentUser.id)
      : await supabase.from('post_saves').insert({ post_id: postId, user_id: currentUser.id });
    pendingSaveIds.current.delete(postId);
    if (result.error) {
      console.error('Post save update error:', result.error.message);
      setSavedPostIds((previous) => wasSaved ? [...previous, postId] : previous.filter((id) => id !== postId));
      showToast(`Save could not be updated. ${result.error.message}`, 'err');
    }
  };

  const togglePostRepost = async (postId) => {
    if (!currentUser?.id || pendingRepostIds.current.has(postId)) return;
    const wasReposted = repostedPostIds.includes(postId);
    pendingRepostIds.current.add(postId);
    setRepostedPostIds((previous) => wasReposted
      ? previous.filter((id) => id !== postId)
      : [...previous, postId]);
    setFeedPosts((previous) => previous.map((post) => post.id === postId
      ? {
        ...post,
        repost_count: Math.max(0, (post.repost_count || 0) + (wasReposted ? -1 : 1)),
        reposted_by_username: wasReposted ? '' : displayUsername(currentUser.username, '')
      }
      : post));

    const result = wasReposted
      ? await supabase.from('reposts').delete().eq('user_id', currentUser.id).eq('post_id', postId)
      : await supabase.from('reposts').insert({ user_id: currentUser.id, post_id: postId });
    pendingRepostIds.current.delete(postId);
    if (result.error) {
      console.error('Post repost update error:', result.error.message);
      setRepostedPostIds((previous) => wasReposted
        ? [...previous, postId]
        : previous.filter((id) => id !== postId));
      setFeedPosts((previous) => previous.map((post) => post.id === postId
        ? { ...post, repost_count: Math.max(0, (post.repost_count || 0) + (wasReposted ? 1 : -1)) }
        : post));
      showToast(`Repost could not be updated. ${result.error.message}`, 'err');
      return;
    }

    fetchSocialData(currentUser.id, true);
  };

  const toggleFavorite = async (userId) => {
    if (!currentUser?.id || userId === currentUser.id) return;
    const wasFavorite = favoriteUserIds.includes(userId);
    setFavoriteUserIds((previous) => wasFavorite ? previous.filter((id) => id !== userId) : [...previous, userId]);
    const result = wasFavorite
      ? await supabase.from('user_favorites').delete().eq('user_id', currentUser.id).eq('favorite_id', userId)
      : await supabase.from('user_favorites').insert({ user_id: currentUser.id, favorite_id: userId });
    if (result.error) {
      console.error('Favorite update error:', result.error.message);
      setFavoriteUserIds((previous) => wasFavorite ? [...previous, userId] : previous.filter((id) => id !== userId));
      showToast(`Favorite could not be updated. ${result.error.message}`, 'err');
    }
  };

  const toggleFollow = async (userId) => {
    if (!currentUser?.id || userId === currentUser.id) return;
    const wasFollowing = followingUserIds.includes(userId);
    const requestPending = pendingFollowUserIds.includes(userId);
    if (wasFollowing || requestPending) {
      const { error } = await supabase.from('follows').delete()
        .eq('follower_id', currentUser.id).eq('following_id', userId);
      if (error) {
        console.error('Follow removal error:', error.message);
        showToast(`Follow could not be updated. ${error.message}`, 'err');
        return;
      }
      if (wasFollowing) setFollowingUserIds((previous) => previous.filter((id) => id !== userId));
      if (requestPending) setPendingFollowUserIds((previous) => previous.filter((id) => id !== userId));
      showToast(requestPending ? 'Follow request cancelled.' : 'Unfollowed.');
      return;
    }
    const { data: target, error: profileError } = await supabase.from('profiles')
      .select('is_private').eq('id', userId).maybeSingle();
    if (profileError) {
      showToast(`Could not check account privacy. ${profileError.message}`, 'err');
      return;
    }
    const status = target?.is_private ? 'pending' : 'accepted';
    const { error } = await supabase.from('follows').insert({
      follower_id: currentUser.id,
      following_id: userId,
      status
    });
    if (error) {
      console.error('Follow update error:', error.message);
      showToast(`Follow could not be updated. ${error.message}`, 'err');
      return;
    }
    if (status === 'accepted') setFollowingUserIds((previous) => [...new Set([...previous, userId])]);
    else setPendingFollowUserIds((previous) => [...new Set([...previous, userId])]);
    showToast(status === 'pending' ? 'Follow request sent.' : 'Following.');
  };

  const hidePost = (postId) => {
    setHiddenPostIds((previous) => [...previous, postId]);
    setOpenPostMenuId(null);
  };

  const deletePost = async (post) => {
    if (!currentUser?.id || post.user_id !== currentUser.id || pendingDeletePostIds.current.has(post.id)) return;
    pendingDeletePostIds.current.add(post.id);
    setOpenPostMenuId(null);

    const { error } = await supabase
      .from('posts')
      .delete()
      .eq('id', post.id)
      .eq('user_id', currentUser.id);
    if (error) {
      pendingDeletePostIds.current.delete(post.id);
      console.error('Post delete error:', error.message);
      showToast(`Post could not be deleted. ${error.message}`, 'err');
      return;
    }

    setFeedPosts((previous) => previous.filter((item) => item.id !== post.id));
    setLikedPostIds((previous) => previous.filter((id) => id !== post.id));
    setSavedPostIds((previous) => previous.filter((id) => id !== post.id));
    setNotifications((previous) => previous.filter((notification) => notification.post_id !== post.id));
    if (commentPostId === post.id) setCommentPostId(null);

    const mediaPaths = [
      ...(Array.isArray(post.media_paths) ? post.media_paths : []),
      post.media_edits?.music_storage_path
    ].filter(Boolean);
    const { error: storageError } = mediaPaths.length
      ? await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove(mediaPaths)
      : { error: null };
    pendingDeletePostIds.current.delete(post.id);
    if (storageError) {
      console.error('Deleted post media cleanup error:', storageError.message);
      showToast(`Post deleted, but its media could not be fully removed. ${storageError.message}`, 'err');
      return;
    }
    showToast('Post deleted.');
  };

  const toggleMute = (userId) => {
    setMutedAuthors((previous) => previous.includes(userId)
      ? previous.filter((id) => id !== userId)
      : [...previous, userId]);
    setOpenPostMenuId(null);
  };

  const markStoryViewed = useCallback(async (story) => {
    if (!story.storyId || !currentUser?.id || viewedStoryIds.includes(story.storyId) || pendingStoryViewIds.current.has(story.storyId)) return;
    pendingStoryViewIds.current.add(story.storyId);
    setViewedStoryIds((previous) => [...previous, story.storyId]);
    const { error } = await supabase.from('story_views').insert({ story_id: story.storyId, user_id: currentUser.id });
    pendingStoryViewIds.current.delete(story.storyId);
    if (error && error.code !== '23505') {
      console.error('Story view update error:', error.message);
      setViewedStoryIds((previous) => previous.filter((id) => id !== story.storyId));
      showToast(`Story view could not be saved. ${error.message}`, 'err');
    }
  }, [currentUser, showToast, viewedStoryIds]);

  const openStory = (index) => {
    const story = storyItems[index];
    if (story.isOwn && !story.image) {
      storyFileRef.current?.click();
      return;
    }
    markStoryViewed(story);
    setStoryReply('');
    setStoryViewerIndex(index);
  };

  const advanceStory = () => {
    const nextIndex = storyViewerIndex + 1;
    if (nextIndex >= storyItems.length) {
      setStoryViewerIndex(null);
      return;
    }
    const nextStory = storyItems[nextIndex];
    markStoryViewed(nextStory);
    setStoryViewerIndex(nextIndex);
  };

  const addOwnStory = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      showToast('Choose a JPG, PNG, WebP or GIF story image.', 'err');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      showToast('Story images must be 10 MB or smaller.', 'err');
      return;
    }
    if (!currentUser?.id) {
      showToast('Sign in before creating a story.', 'err');
      return;
    }
    replaceStoryFiles([file]);
    setStoryCloseFriends(false);
    setStoryError('');
    setStoryComposerOpen(true);
  };

  const createStory = async () => {
    const file = storyFiles[0];
    if (!file || !currentUser?.id || storyBusy) {
      if (!file) setStoryError('Choose a photo for your story.');
      return;
    }

    setStoryBusy(true);
    setStoryError('');
    const { profile, error: profileError } = await getCurrentProfile();
    if (profileError) {
      setStoryBusy(false);
      setStoryError(`Could not load your profile. ${profileError.message}`);
      return;
    }

    let uploadFile = file;
    try {
      uploadFile = await prepareMediaForUpload(file);
    } catch (compressionError) {
      setStoryBusy(false);
      setStoryError(compressionError.message);
      return;
    }
    const extension = uploadFile.type.split('/')[1] === 'jpeg' ? 'jpg' : uploadFile.type.split('/')[1];
    const path = `${currentUser.id}/stories/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).upload(path, uploadFile, {
      contentType: uploadFile.type,
      upsert: false
    });
    if (uploadError) {
      setStoryBusy(false);
      const detail = uploadError.message.toLowerCase().includes('bucket not found')
        ? 'Run the social feed migration to create the storage bucket.'
        : uploadError.message;
      setStoryError(`Story upload failed. ${detail}`);
      return;
    }

    let musicPreviewUrl = storyMusic?.previewUrl || null;
    let uploadedMusicPath = '';
    if (storyMusic?.file) {
      const audioExtension = storyMusic.file.name.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase() || 'mp3';
      uploadedMusicPath = `${currentUser.id}/stories/${crypto.randomUUID()}.${audioExtension}`;
      const { error: musicUploadError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET)
        .upload(uploadedMusicPath, storyMusic.file, { contentType: storyMusic.file.type, upsert: false });
      if (musicUploadError) {
        const { error: cleanupError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove([path]);
        if (cleanupError) console.error('Failed to remove incomplete story upload:', cleanupError.message);
        setStoryBusy(false);
        setStoryError(`Story audio upload failed. ${musicUploadError.message}`);
        return;
      }
      musicPreviewUrl = supabase.storage.from(SOCIAL_MEDIA_BUCKET).getPublicUrl(uploadedMusicPath).data.publicUrl;
    }

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const { data, error: insertError } = await supabase.from('stories').insert({
      user_id: currentUser.id,
      username: profile.username,
      avatar_url: profile.avatar_url,
      media_path: path,
      is_close_friends: storyCloseFriends,
      music_title: storyMusic?.title || null,
      music_artist: storyMusic?.artist || null,
      music_cover: storyMusic?.cover || null,
      music_preview_url: musicPreviewUrl,
      music_start_sec: storyMusic?.startSec || 0,
      music_duration: storyMusic?.duration || 30,
      media_edits: {
        ...storyMediaEdits,
        ...(uploadedMusicPath ? { music_storage_path: uploadedMusicPath } : {})
      },
      expires_at: expiresAt
    }).select('id, user_id, username, avatar_url, media_path, is_close_friends, music_title, music_artist, music_cover, music_preview_url, music_start_sec, music_duration, media_edits, created_at, expires_at').single();

    if (insertError) {
      const { error: cleanupError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove([path, uploadedMusicPath].filter(Boolean));
      if (cleanupError) console.error('Failed to remove orphaned story image:', cleanupError.message);
      setStoryBusy(false);
      setStoryError(`Story could not be saved. ${insertError.message}`);
      return;
    }

    setStories((previous) => [toStory(data), ...previous.filter((story) => story.id !== data.id)]);
    replaceStoryFiles([]);
    setStoryMusic(null);
    setStoryMediaEdits({});
    setStoryCloseFriends(false);
    setStoryComposerOpen(false);
    setStoryError('');
    setStoryViewerIndex(0);
    setStoryBusy(false);
    showToast('Your story is live for 24 hours.');
  };

  const handlePostMediaTap = (postId) => {
    const now = Date.now();
    if (now - (lastPostTapAt.current[postId] || 0) < 320) {
      if (!likedPostIds.includes(postId)) toggleLike(postId);
      setHeartPopPostId(postId);
      if (heartPopTimer.current) clearTimeout(heartPopTimer.current);
      heartPopTimer.current = setTimeout(() => setHeartPopPostId(null), 900);
      lastPostTapAt.current[postId] = 0;
      return;
    }
    lastPostTapAt.current[postId] = now;
  };

  const openComments = async (postId) => {
    setCommentPostId(postId);
    setCommentDraft('');
    setCommentError('');
    setCommentLoading(true);
    const { data, error } = await supabase
      .from('post_comments')
      .select('id, post_id, user_id, username, avatar_url, body, created_at')
      .eq('post_id', postId)
      .order('created_at', { ascending: true });
    if (error) {
      setCommentLoading(false);
      console.error('Post comments load error:', error.message);
      setComments([]);
      setCommentError(error.message);
      return;
    }
    const commentRows = data || [];
    const authorIds = [...new Set(commentRows.map((comment) => comment.user_id))];
    const profilesResult = authorIds.length
      ? await supabase.from('profiles').select('id, username, avatar_url').in('id', authorIds)
      : { data: [], error: null };
    if (profilesResult.error) console.error('Comment profile load error:', profilesResult.error.message);
    const profilesById = new Map((profilesResult.data || []).map((profile) => [profile.id, profile]));
    setComments(commentRows.map((comment) => ({
      ...comment,
      username: displayUsername(profilesById.get(comment.user_id)?.username, comment.username),
      avatar_url: profilesById.get(comment.user_id)?.avatar_url || comment.avatar_url
    })));
    setCommentLoading(false);
  };

  const submitComment = async () => {
    const text = commentDraft.trim();
    if (!text || text.length > 2000 || !commentPostId || !currentUser?.id) return;
    const { profile, error: profileError } = await getCurrentProfile();
    if (profileError) {
      setCommentError(profileError.message);
      return;
    }
    const { data, error } = await supabase.from('post_comments').insert({
      post_id: commentPostId,
      user_id: currentUser.id,
      username: profile.username,
      avatar_url: profile.avatar_url,
      body: text
    }).select('id, post_id, user_id, username, avatar_url, body, created_at').single();
    if (error) {
      console.error('Post comment insert error:', error.message);
      setCommentError(error.message);
      return;
    }
    setComments((previous) => [...previous, data]);
    setFeedPosts((previous) => previous.map((post) => post.id === commentPostId
      ? { ...post, comments_count: post.comments_count + 1 }
      : post));
    setCommentDraft('');
  };

  const sendStoryReaction = async (emoji) => {
    if (!activeStory?.storyId || activeStory.isOwn || !currentUser?.id) return;
    const { error } = await supabase.from('story_reactions').upsert({
      story_id: activeStory.storyId,
      user_id: currentUser.id,
      emoji
    }, { onConflict: 'story_id,user_id' });
    if (error) {
      console.error('Story reaction save error:', error.message);
      showToast(`Reaction could not be saved. ${error.message}`, 'err');
      return;
    }
    showToast(`${emoji} reaction sent.`);
  };

  const sendStoryReply = async () => {
    const body = storyReply.trim();
    if (!body || body.length > 500 || !activeStory?.storyId || activeStory.isOwn || !currentUser?.id || storyReplyBusy) return;
    setStoryReplyBusy(true);
    const { profile, error: profileError } = await getCurrentProfile();
    if (profileError) {
      setStoryReplyBusy(false);
      showToast(`Could not load your profile. ${profileError.message}`, 'err');
      return;
    }
    const { error } = await supabase.from('story_replies').insert({
      story_id: activeStory.storyId,
      user_id: currentUser.id,
      username: profile.username,
      avatar_url: profile.avatar_url,
      body
    });
    setStoryReplyBusy(false);
    if (error) {
      console.error('Story reply save error:', error.message);
      showToast(`Reply could not be saved. ${error.message}`, 'err');
      return;
    }
    setStoryReply('');
    setStoryViewerIndex(null);
    showToast(`Reply sent to ${activeStory.username}.`);
  };

  const loadShareContacts = async () => {
    if (!currentUser?.id) return;
    setShareLoading(true);
    setShareSearch('');
    setShareSentIds([]);
    setShareCopied(false);
    try {
      const [messagesResult, followingResult, followersResult] = await Promise.all([
        supabase.from('direct_messages').select('sender_id,recipient_id,created_at')
          .or(`sender_id.eq.${currentUser.id},recipient_id.eq.${currentUser.id}`)
          .order('created_at', { ascending: false }).limit(200),
        supabase.from('follows').select('following_id,created_at')
          .eq('follower_id', currentUser.id).eq('status', 'accepted')
          .order('created_at', { ascending: false }).limit(200),
        supabase.from('follows').select('follower_id,created_at')
          .eq('following_id', currentUser.id).eq('status', 'accepted')
          .order('created_at', { ascending: false }).limit(200)
      ]);
      const queryError = messagesResult.error || followingResult.error || followersResult.error;
      if (queryError) throw queryError;

      const recentIds = [...new Set((messagesResult.data || []).map((message) => (
        message.sender_id === currentUser.id ? message.recipient_id : message.sender_id
      )).filter((id) => id && id !== currentUser.id))];
      const followedIds = (followingResult.data || []).map((row) => row.following_id);
      const followerIds = (followersResult.data || []).map((row) => row.follower_id);
      const candidateIds = [...new Set([...recentIds, ...followedIds, ...followerIds])]
        .filter((id) => id && id !== currentUser.id);
      if (!candidateIds.length) {
        setShareProfiles([]);
        setShareRecentIds([]);
        return;
      }

      const { data, error } = await supabase.from('profiles')
        .select('id,username,full_name,avatar_url,blocked_users')
        .in('id', candidateIds);
      if (error) throw error;
      const hiddenIds = new Set(privacyProfile?.blocked_users || []);
      const availableProfiles = (data || []).filter((person) => (
        !hiddenIds.has(person.id) && !(person.blocked_users || []).includes(currentUser.id)
      ));
      const profileById = new Map(availableProfiles.map((person) => [person.id, person]));
      const orderedIds = [...new Set([...recentIds, ...followedIds, ...followerIds])];
      setShareRecentIds(recentIds.filter((id) => profileById.has(id)));
      setShareProfiles(orderedIds.map((id) => profileById.get(id)).filter(Boolean));
    } catch (error) {
      console.error('Share contacts load error:', error.message);
      setShareProfiles([]);
      setShareRecentIds([]);
      showToast(`Could not load people to share with. ${error.message}`, 'err');
    } finally {
      setShareLoading(false);
    }
  };

  const openShare = (postId) => {
    setShareReel(null);
    setSharePostId(postId);
    void loadShareContacts();
  };

  const openReelShare = (reel) => {
    setSharePostId(null);
    setShareReel(reel);
    void loadShareContacts();
  };

  const sendPostInDM = async (recipientId) => {
    if (!currentUser?.id || !sharePost || !recipientId || shareSending || shareSentIds.includes(recipientId)) return;
    setShareSending(true);
    try {
      const [recipientFollowsSender, senderFollowsRecipient] = await Promise.all([
        supabase.from('follows').select('follower_id')
          .eq('follower_id', recipientId).eq('following_id', currentUser.id).eq('status', 'accepted').maybeSingle(),
        supabase.from('follows').select('following_id')
          .eq('follower_id', currentUser.id).eq('following_id', recipientId).eq('status', 'accepted').maybeSingle()
      ]);
      if (recipientFollowsSender.error || senderFollowsRecipient.error) {
        throw recipientFollowsSender.error || senderFollowsRecipient.error;
      }
      const { error } = await supabase.from('direct_messages').insert({
        sender_id: currentUser.id,
        recipient_id: recipientId,
        body: 'Shared a post',
        shared_post_id: sharePost.id,
        is_request: !recipientFollowsSender.data && !senderFollowsRecipient.data
      });
      if (error) throw error;
      setShareSentIds((ids) => [...new Set([...ids, recipientId])]);
      showToast('Post sent in a direct message.');
    } catch (error) {
      showToast(`Post could not be sent. ${error.message}`, 'err');
    } finally {
      setShareSending(false);
    }
  };

  const sendReelInDM = async (recipientId) => {
    if (!currentUser?.id || !shareReel || !recipientId || shareSending || shareSentIds.includes(recipientId)) return;
    setShareSending(true);
    try {
      const [recipientFollowsSender, senderFollowsRecipient] = await Promise.all([
        supabase.from('follows').select('follower_id')
          .eq('follower_id', recipientId).eq('following_id', currentUser.id).eq('status', 'accepted').maybeSingle(),
        supabase.from('follows').select('following_id')
          .eq('follower_id', currentUser.id).eq('following_id', recipientId).eq('status', 'accepted').maybeSingle()
      ]);
      if (recipientFollowsSender.error || senderFollowsRecipient.error) {
        throw recipientFollowsSender.error || senderFollowsRecipient.error;
      }
      const mediaUrl = shareReel.media_urls?.[0] || '';
      const { error } = await supabase.from('direct_messages').insert({
        sender_id: currentUser.id,
        recipient_id: recipientId,
        body: `Shared a Reel${shareReel.caption ? `: ${shareReel.caption}` : ''}`.slice(0, 2000),
        media_url: mediaUrl || null,
        media_type: shareReel.media_type === 'video' ? 'video' : 'image',
        is_request: !recipientFollowsSender.data && !senderFollowsRecipient.data
      });
      if (error) throw error;
      setShareSentIds((ids) => [...new Set([...ids, recipientId])]);
      showToast('Reel sent in a direct message.');
    } catch (error) {
      showToast(`Reel could not be sent. ${error.message}`, 'err');
    } finally {
      setShareSending(false);
    }
  };

  const shareUrl = 'https://caspianpal.me';
  const shareCaption = shareReel?.caption || sharePost?.caption || '';
  const shareTitle = `Caspian Pal ${shareReel ? 'Reel' : 'post'}`;
  const matchingShareProfiles = shareProfiles.filter((person) => (
    `${person.username || ''} ${person.full_name || ''}`.toLowerCase().includes(shareSearch.trim().toLowerCase().replace(/^@/, ''))
  ));
  const shareRecentProfiles = matchingShareProfiles.filter((person) => shareRecentIds.includes(person.id));
  const shareOtherProfiles = matchingShareProfiles.filter((person) => !shareRecentIds.includes(person.id));
  const renderShareContact = (pal) => {
    const sent = shareSentIds.includes(pal.id);
    return (
      <button key={pal.id} type="button" disabled={shareSending || sent}
        onClick={() => void (shareReel ? sendReelInDM(pal.id) : sendPostInDM(pal.id))}
        className="min-w-0 text-center disabled:opacity-70">
        <span className="relative mx-auto flex h-14 w-14 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-sm font-bold text-white">
          <AvatarImage src={pal.avatar_url} initial={(pal.username || pal.full_name || 'M').slice(0, 1).toUpperCase()} />
          {sent && <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-[10px] font-bold text-emerald-300">Sent ✓</span>}
        </span>
        <span className="mt-1 block truncate text-[11px] font-medium text-zinc-200">{pal.username ? `@${pal.username}` : pal.full_name || 'Member'}</span>
      </button>
    );
  };

  const copyShareLink = async () => {
    if (!navigator.clipboard?.writeText) {
      showToast('Clipboard access is unavailable in this browser.', 'err');
      return;
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      showToast('Copied ✓');
    } catch (error) {
      console.error('Share link copy error:', error);
      showToast('Could not copy the link. Check clipboard permissions.', 'err');
    }
  };

  const shareExternally = async () => {
    if (!navigator.share) {
      showToast('System sharing is not available on this device.', 'err');
      return false;
    }
    try {
      await navigator.share({
        title: shareTitle,
        text: `${shareCaption}${shareCaption ? '\n\n' : ''}${shareUrl}`,
        url: shareUrl
      });
      return true;
    } catch (error) {
      if (error.name !== 'AbortError') showToast(`Sharing failed. ${error.message}`, 'err');
      return false;
    }
  };

  const shareToWhatsApp = () => {
    const text = `${shareCaption}${shareCaption ? '\n\n' : ''}${shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const shareToSnapchat = async () => {
    if (navigator.share) {
      await shareExternally();
      return;
    }
    window.open('https://www.snapchat.com/', '_blank', 'noopener,noreferrer');
    showToast('Snapchat opened. Share the Caspian Pal link from the system share sheet on mobile.');
  };

  const shareToStory = async () => {
    if (!currentUser?.id || shareActionBusy) return;
    const sourcePath = shareReel
      ? (shareReel.media_type === 'video'
        ? shareReel.media_paths?.[0] || shareReel.video_path || shareReel.cover_path
        : shareReel.media_paths?.[0] || shareReel.cover_path)
      : sharePost?.media_paths?.[0];
    if (!sourcePath) {
      showToast('This post does not have media available to share to your story.', 'err');
      return;
    }
    setShareActionBusy('story');
    try {
      const content = shareReel || sharePost;
      if (content.user_id !== currentUser.id) {
        const { data: creator, error: creatorError } = await supabase.from('profiles')
          .select('privacy_settings').eq('id', content.user_id).maybeSingle();
        if (creatorError) throw creatorError;
        if (creator?.privacy_settings?.allow_story_sharing === false) {
          throw new Error('The creator does not allow story resharing.');
        }
      }
      const { data: sourceBlob, error: downloadError } = await supabase.storage
        .from(shareReel ? REELS_BUCKET : SOCIAL_MEDIA_BUCKET).download(sourcePath);
      if (downloadError) throw downloadError;
      const { profile, error: profileError } = await getCurrentProfile();
      if (profileError) throw profileError;
      const sourceType = shareReel ? 'reel' : 'post';
      const mediaType = sourceBlob.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(sourcePath)
        ? 'video' : 'image';
      if (mediaType === 'video' && sourceBlob.size > MAX_VIDEO_UPLOAD_BYTES) {
        throw new Error('Please choose a video under 25 MB');
      }
      const preparedBlob = await prepareMediaForUpload(sourceBlob);
      const extension = preparedBlob.type.startsWith('image/')
        ? (preparedBlob.type === 'image/webp' ? 'webp' : preparedBlob.type.split('/')[1] === 'jpeg' ? 'jpg' : preparedBlob.type.split('/')[1])
        : sourcePath.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
      const storyPath = `${currentUser.id}/stories/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).upload(storyPath, preparedBlob, {
        contentType: preparedBlob.type || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
        upsert: false
      });
      if (uploadError) throw uploadError;
      const { data, error: insertError } = await supabase.from('stories').insert({
        user_id: currentUser.id,
        username: profile.username,
        avatar_url: profile.avatar_url,
        media_path: storyPath,
        is_close_friends: false,
        music_title: content.music_title || null,
        music_artist: content.music_artist || null,
        music_cover: content.music_cover || null,
        music_preview_url: content.music_preview_url || null,
        music_start_sec: content.music_start_sec || 0,
        music_duration: content.music_duration || 30,
        media_edits: {
          shared_source_type: sourceType,
          shared_source_id: content.id,
          shared_media_type: mediaType
        },
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      }).select('id,user_id,username,avatar_url,media_path,is_close_friends,music_title,music_artist,music_cover,music_preview_url,music_start_sec,music_duration,media_edits,created_at,expires_at').single();
      if (insertError) {
        const { error: cleanupError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove([storyPath]);
        if (cleanupError) console.error('Shared story cleanup error:', cleanupError.message);
        throw insertError;
      }
      setStories((previous) => [toStory(data), ...previous.filter((story) => story.id !== data.id)]);
      setSharePostId(null);
      setShareReel(null);
      showToast('Added to your story.');
    } catch (error) {
      console.error('Share to story error:', error.message);
      showToast(`Could not add this to your story. ${error.message}`, 'err');
    } finally {
      setShareActionBusy('');
    }
  };

  const downloadShareItem = async () => {
    const content = shareReel || sharePost;
    if (!content?.user_id || shareActionBusy) return;
    const sourcePath = shareReel
      ? (shareReel.media_paths?.[0] || shareReel.video_path)
      : sharePost?.media_paths?.[0];
    if (!sourcePath) {
      showToast('Media file is unavailable for download.', 'err');
      return;
    }
    setShareActionBusy('download');
    try {
      const { data: owner, error: ownerError } = await supabase.from('profiles')
        .select('privacy_settings').eq('id', content.user_id).maybeSingle();
      if (ownerError) throw ownerError;
      if (owner?.privacy_settings?.allow_downloads === false) {
        showToast('The creator does not allow downloads.', 'err');
        return;
      }
      const { data: blob, error: downloadError } = await supabase.storage
        .from(shareReel ? REELS_BUCKET : SOCIAL_MEDIA_BUCKET).download(sourcePath);
      if (downloadError) throw downloadError;
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = `caspianpal-${shareReel ? 'reel' : 'post'}-${content.id}.${sourcePath.split('.').pop()?.toLowerCase() || 'media'}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      showToast('Download started.');
    } catch (error) {
      console.error('Media download error:', error.message);
      showToast(`Could not download media. ${error.message}`, 'err');
    } finally {
      setShareActionBusy('');
    }
  };

  const createPost = async () => {
    if (!currentUser?.id) {
      setPostError('Sign in before creating a post.');
      return;
    }
    if (!postFiles.length) {
      setPostError('Choose at least one photo.');
      return;
    }
    if (postFiles.length > MAX_POST_IMAGES) {
      setPostError(`Choose no more than ${MAX_POST_IMAGES} photos.`);
      return;
    }
    if (!postCaption.trim()) {
      setPostError('Add a caption before sharing.');
      return;
    }
    if (postCaption.length > 2200 || postLocation.length > 120) {
      setPostError('Caption must be under 2,200 characters and location under 120.');
      return;
    }
    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (postFiles.some((file) => !validTypes.includes(file.type) || file.size > MAX_IMAGE_BYTES)) {
      setPostError('Use JPG, PNG, WebP or GIF photos no larger than 10 MB each.');
      return;
    }

    setPostBusy(true);
    setPostError('');
    const { profile, error: profileError } = await getCurrentProfile();
    if (profileError) {
      setPostBusy(false);
      setPostError(`Could not load your profile. ${profileError.message}`);
      return;
    }

    const mediaPaths = [];
    const uploadedPaths = [];
    for (const file of postFiles) {
      let uploadFile;
      try {
        uploadFile = await prepareMediaForUpload(file);
      } catch (compressionError) {
        const { error: cleanupError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove(uploadedPaths);
        if (cleanupError) console.error('Failed to remove incomplete post upload:', cleanupError.message);
        setPostBusy(false);
        setPostError(compressionError.message);
        return;
      }
      const extension = uploadFile.type.split('/')[1] === 'jpeg' ? 'jpg' : uploadFile.type.split('/')[1];
      const path = `${currentUser.id}/posts/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).upload(path, uploadFile, {
        contentType: uploadFile.type,
        upsert: false
      });
      if (error) {
        const { error: cleanupError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove(uploadedPaths);
        if (cleanupError) console.error('Failed to remove incomplete post upload:', cleanupError.message);
        setPostBusy(false);
        setPostError(error.message.toLowerCase().includes('bucket not found')
          ? 'Social media storage is not set up. Run the social feed migration in Supabase.'
          : `Photo upload failed. ${error.message}`);
        return;
      }
      mediaPaths.push(path);
      uploadedPaths.push(path);
    }

    let musicPreviewUrl = postMusic?.previewUrl || null;
    let uploadedMusicPath = '';
    if (postMusic?.file) {
      const audioExtension = postMusic.file.name.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase() || 'mp3';
      uploadedMusicPath = `${currentUser.id}/posts/${crypto.randomUUID()}.${audioExtension}`;
      const { error: musicUploadError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET)
        .upload(uploadedMusicPath, postMusic.file, { contentType: postMusic.file.type, upsert: false });
      if (musicUploadError) {
        const { error: cleanupError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove(uploadedPaths);
        if (cleanupError) console.error('Failed to remove incomplete post upload:', cleanupError.message);
        setPostBusy(false);
        setPostError(`Post audio upload failed. ${musicUploadError.message}`);
        return;
      }
      uploadedPaths.push(uploadedMusicPath);
      musicPreviewUrl = supabase.storage.from(SOCIAL_MEDIA_BUCKET).getPublicUrl(uploadedMusicPath).data.publicUrl;
    }

    const { data, error } = await supabase.from('posts').insert({
      user_id: currentUser.id,
      username: profile.username,
      avatar_url: profile.avatar_url,
      media_paths: mediaPaths,
      caption: postCaption.trim(),
      location: postLocation.trim() || null,
      likes_count: 0,
      comments_count: 0,
      music_title: postMusic?.title || null,
      music_artist: postMusic?.artist || null,
      music_cover: postMusic?.cover || null,
      music_preview_url: musicPreviewUrl,
      music_start_sec: postMusic?.startSec || 0,
      music_duration: postMusic?.duration || 30,
      media_edits: {
        ...postMediaEdits,
        ...(uploadedMusicPath ? { music_storage_path: uploadedMusicPath } : {})
      }
    }).select('id, user_id, username, avatar_url, media_paths, caption, location, likes_count, comments_count, music_title, music_artist, music_cover, music_preview_url, music_start_sec, music_duration, media_edits, created_at').single();

    if (error) {
      const { error: cleanupError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove(uploadedPaths);
      if (cleanupError) console.error('Failed to remove orphaned post images:', cleanupError.message);
      setPostBusy(false);
      setPostError(`Post could not be saved. ${error.message}`);
      return;
    }

    setFeedPosts((previous) => [toFeedPost(data), ...previous.filter((post) => post.id !== data.id)]);
    replacePostFiles([]);
    setPostCaption('');
    setPostLocation('');
    setPostMusic(null);
    setPostMediaEdits({});
    setPostComposerOpen(false);
    setFeedMode('Home');
    setTab('home');
    setPostBusy(false);
    showToast('Post shared.');
    requestAnimationFrame(() => feedScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }));
  };

  const openFeedHome = () => {
    if (tab === 'home') {
      feedScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setTab('home');
  };

  const openPostComposer = () => {
    setPostError('');
    setPostComposerOpen(true);
  };

  const applyPostMediaEdits = ({ files, music, edits }) => {
    replacePostFiles(files);
    setPostMusic(music);
    setPostMediaEdits(edits);
    setMediaEditorMode('');
  };

  const applyStoryMediaEdits = ({ files, music, edits }) => {
    replaceStoryFiles(files);
    setStoryMusic(music);
    setStoryMediaEdits(edits);
    setMediaEditorMode('');
  };

  useEffect(() => {
    if (storyViewerIndex === null) return undefined;
    const activeStory = storyItems[storyViewerIndex];
    const storyDuration = activeStory?.music_preview_url
      ? Math.max(5, Math.min(90, Number(activeStory.music_duration) || 5)) * 1000
      : 5000;
    const timer = setTimeout(() => {
      const nextIndex = storyViewerIndex + 1;
      if (nextIndex < storyItems.length) {
        markStoryViewed(storyItems[nextIndex]);
        setStoryViewerIndex(nextIndex);
      } else {
        setStoryViewerIndex(null);
      }
    }, storyDuration);
    return () => clearTimeout(timer);
  }, [markStoryViewed, storyItems, storyViewerIndex]);

  useEffect(() => () => {
    if (heartPopTimer.current) clearTimeout(heartPopTimer.current);
    postPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    storyPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const stepTitles = ['What is your name?', 'Email and password', 'Your birthday', 'Pick a username', 'Verify your email'];
  const strength = getStrength(f.password);

  return (
    <div className="min-h-[100dvh] bg-[#07090d] flex items-center justify-center sm:p-4 text-slate-100" style={{ fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' }}>
      <div className="w-full sm:max-w-[430px] h-[100dvh] sm:h-[860px] bg-[#0B0E14] sm:rounded-[32px] relative flex flex-col overflow-hidden sm:border border-[#242B38] shadow-2xl">

        {toast && (
          <div className={`absolute top-4 left-4 right-4 z-[60] px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2 shadow-lg ${toast.type === 'ok' ? 'border border-[#F59E0B]/40 bg-[#141821] text-[#F3F4F6] [&>svg]:text-[#F59E0B]' : 'bg-rose-500 text-white'}`}>
            {toast.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}{toast.text}
          </div>
        )}

        {authResolving && (
          <div role="status" aria-live="polite" className="absolute inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-[#0B0E14] text-[#F3F4F6]">
            <span aria-hidden className="h-9 w-9 animate-spin rounded-full border-4 border-slate-600 border-t-amber-400" />
            <p className="text-sm font-semibold">Signing you in...</p>
          </div>
        )}

        {isOffline && (
          <div
            role="status"
            className="absolute left-1/2 z-[120] -translate-x-1/2 whitespace-nowrap rounded-full border border-amber-400/30 bg-[#17191f]/95 px-3 py-1.5 text-[11px] font-medium text-amber-100 shadow-lg"
            style={{ top: 'calc(var(--cp-safe-top) + 0.75rem)' }}
          >
            You're offline — reconnecting...
          </div>
        )}

        {/* WELCOME */}
        {screen === 'welcome' && (
          <div className="cp-welcome safe-top-surface relative flex flex-col h-full p-6 justify-between overflow-hidden bg-[#0B0E14] text-[#F3F4F6]">
            <style>{`
              @keyframes cpRise{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:none}}
              @keyframes cpPop{0%{opacity:0;transform:scale(.6) rotate(-6deg)}70%{transform:scale(1.06) rotate(1deg)}100%{opacity:1;transform:none}}
              @keyframes cpFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
              @keyframes cpDrift{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(18px,-22px) scale(1.12)}}
              @keyframes cpShine{0%{transform:translateX(-120%) skewX(-20deg)}60%,100%{transform:translateX(260%) skewX(-20deg)}}
              @keyframes cpNudge{0%,100%{transform:translateX(0)}50%{transform:translateX(5px)}}
              .cp-in{opacity:0;animation:cpRise .7s cubic-bezier(.2,.8,.2,1) forwards}
              @media (prefers-reduced-motion:reduce){.cp-welcome *{animation:none!important;opacity:1!important}}
            `}</style>

            <div aria-hidden className="absolute -top-20 -left-16 w-60 h-60 rounded-full bg-[#F59E0B]/15 blur-3xl" style={{ animation: 'cpDrift 9s ease-in-out infinite' }} />
            <div aria-hidden className="absolute top-1/2 -right-24 w-60 h-60 rounded-full bg-[#F59E0B]/10 blur-3xl" style={{ animation: 'cpDrift 11s ease-in-out infinite reverse' }} />

            <div className="relative">
              <div className="cp-in flex items-center gap-2" style={{ animationDelay: '.05s' }}>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F59E0B] text-sm font-black text-[#0B0E14]">CP</span>
                <span className="text-base font-extrabold tracking-tight">Caspian Pal</span>
              </div>

              <div className="relative mx-auto mt-8 h-44 w-44">
                <div className="cp-in absolute inset-0 overflow-hidden rounded-[2rem] border border-[#242B38] bg-[#141821] shadow-[0_20px_60px_-20px_rgba(245,158,11,.35)]" style={{ animation: 'cpPop .8s cubic-bezier(.2,.8,.2,1) .1s forwards, cpFloat 5s ease-in-out 1s infinite' }}>
                  <svg viewBox="0 0 176 176" role="img" aria-label="Mountain road illustration" className="h-full w-full">
                    <defs>
                      <linearGradient id="cpSky" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#1F2533" />
                        <stop offset="1" stopColor="#141821" />
                      </linearGradient>
                    </defs>
                    <rect width="176" height="176" fill="url(#cpSky)" />
                    <circle cx="124" cy="52" r="18" fill="#F59E0B" />
                    <path d="M0 122 L44 70 L72 100 L104 58 L176 128 L176 176 L0 176 Z" fill="#2C3445" />
                    <path d="M92 72 L104 58 L116 70 L108 68 L100 74 Z" fill="#F3F4F6" opacity=".85" />
                    <path d="M0 140 L36 112 L70 132 L118 98 L176 140 L176 176 L0 176 Z" fill="#242B38" />
                    <path d="M78 176 C86 150 98 140 112 128 C118 123 122 118 124 112" fill="none" stroke="#F59E0B" strokeWidth="4" strokeLinecap="round" strokeDasharray="2 9" />
                  </svg>
                </div>
                <span className="cp-in absolute -bottom-3 -right-4 flex items-center gap-1.5 rounded-full border border-[#242B38] bg-[#141821] px-3 py-1.5 text-[11px] font-semibold text-[#F3F4F6]" style={{ animationDelay: '.6s' }}>
                  <Compass size={13} className="text-[#F59E0B]" /> CP-TRIP-001
                </span>
              </div>

              <h1 className="cp-in mt-10 text-center text-[28px] font-extrabold leading-tight" style={{ animationDelay: '.35s' }}>
                Find Your Travel People.<br /><span className="text-[#F59E0B]">Explore Together.</span>
              </h1>

              <div className="cp-in mt-5 space-y-3 rounded-3xl border border-[#242B38] bg-[#141821] p-5 text-center text-sm text-[#9CA3AF]" style={{ animationDelay: '.55s' }}>
                <p className="text-base font-bold text-[#F3F4F6]">Travel akele shuru karo, dost banke wapas aao.</p>
                <p>Plan a trip or join one heading to Himachal, Uttarakhand, Goa, Rajasthan and beyond. Chat with your group and track the journey stage by stage.</p>
              </div>
            </div>

            <div className="relative cp-in space-y-3" style={{ animationDelay: '.9s' }}>
              <button onClick={() => setScreen('auth')} className="relative overflow-hidden w-full h-14 bg-[#F59E0B] text-[#0B0E14] font-extrabold rounded-2xl text-lg flex items-center justify-center gap-2 active:scale-[0.97] transition-transform">
                <span aria-hidden className="absolute inset-y-0 left-0 w-1/3 bg-white/25" style={{ animation: 'cpShine 3.2s ease-in-out 2s infinite' }} />
                <span className="relative">Get Started</span>
                <ChevronLeft size={20} className="relative rotate-180" style={{ animation: 'cpNudge 1.4s ease-in-out infinite' }} />
              </button>
            </div>
          </div>
        )}

        {/* AUTH */}
        {screen === 'auth' && (
          <div className="safe-top-surface flex flex-col h-full p-6">
            <button aria-label="Back" onClick={() => setScreen('welcome')} className="self-start p-2 -ml-2 text-slate-300"><ChevronLeft /></button>
            <div className="my-auto text-center">
              <div className="w-20 h-20 mx-auto rounded-3xl bg-amber-400 text-[#1a1300] flex items-center justify-center text-3xl font-black mb-6">CP</div>
              <h2 className="text-2xl font-extrabold">Join Caspian Pal</h2>
              <p className="text-sm text-slate-400 mt-2">Create an account or log in to continue.</p>
            </div>
            <div className="space-y-3">
              <button className={primaryBtn} onClick={startSignup}>Create account</button>
              <button className={ghostBtn} onClick={() => { setLoginMode('email'); setLoginErr(''); setScreen('login'); }}>Log in</button>
              <div className="flex items-center gap-3 py-1"><div className="flex-1 h-px bg-[#222736]" /><span className="text-xs text-slate-500">or</span><div className="flex-1 h-px bg-[#222736]" /></div>
              <button className={ghostBtn} onClick={googleLogin}>Continue with Google</button>
              <button className={ghostBtn} onClick={() => { setLoginMode('phone'); setPhoneStage('enter'); setLoginErr(''); setScreen('login'); }}>Continue with phone number</button>
            </div>
          </div>
        )}

        {/* SIGNUP */}
        {screen === 'signup' && (
          <div className="safe-top-surface flex flex-col h-full p-6">
            <div className="flex items-center gap-3 mb-8">
              <button aria-label="Back" onClick={back} className="p-2 -ml-2 text-slate-300"><ChevronLeft /></button>
              <div className="flex-1 h-1.5 rounded-full bg-[#1c2030] overflow-hidden">
                <div className="h-full bg-amber-400 transition-all duration-300" style={{ width: `${(step / 5) * 100}%` }} />
              </div>
              <span className="text-xs text-slate-500 tabular-nums">{step}/5</span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-5">
              <h2 className="text-2xl font-extrabold">{stepTitles[step - 1]}</h2>

              {step === 1 && (
                <Field error={errors.name} hint="This is how other members will see you.">
                  <input autoFocus className={inputCls} placeholder="Full name" value={f.name}
                    onChange={(e) => { set('name', e.target.value); }} onKeyDown={(e) => e.key === 'Enter' && next()} />
                </Field>
              )}

              {step === 2 && (
                <>
                  <Field label="Email" error={errors.email}>
                    <div className="relative">
                      <Mail size={18} className="absolute left-4 top-3.5 text-slate-500" />
                      <input autoFocus type="email" className={inputCls + ' pl-11'} placeholder="name@example.com" value={f.email} onChange={(e) => set('email', e.target.value)} />
                    </div>
                  </Field>
                  <Field label="Password" error={errors.password}>
                    <PasswordInput value={f.password} onChange={(v) => set('password', v)} placeholder="Create a password" onEnter={next} />
                  </Field>
                  <div className="space-y-1.5">
                    <div className="flex gap-1.5">
                      {[1, 2, 3, 4].map((i) => (
                        <div key={i} className={`h-1.5 flex-1 rounded-full ${strength >= i ? (strength <= 2 ? 'bg-rose-400' : strength === 3 ? 'bg-amber-400' : 'bg-teal-400') : 'bg-[#1c2030]'}`} />
                      ))}
                    </div>
                    <p className="text-xs text-slate-500">{f.password ? ['Too weak', 'Weak', 'Okay', 'Good', 'Strong'][strength] : 'Use 8+ characters, upper and lower case, and a number.'}</p>
                  </div>
                </>
              )}

              {step === 3 && (
                <Field error={errors.dob} hint={`You must be at least ${MIN_AGE} years old.`}>
                  <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
                    <select aria-label="Day" className={selectCls} value={f.day} onChange={(e) => set('day', e.target.value)}>
                      {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d}>{d}</option>)}
                    </select>
                    <select aria-label="Month" className={selectCls} value={f.month} onChange={(e) => set('month', e.target.value)}>
                      {MONTHS.map((m) => <option key={m}>{m}</option>)}
                    </select>
                    <select aria-label="Year" className={selectCls} value={f.year} onChange={(e) => set('year', e.target.value)}>
                      {YEARS.map((y) => <option key={y}>{y}</option>)}
                    </select>
                  </div>
                </Field>
              )}

              {step === 4 && (
                <>
                  <Field error={errors.username}>
                    <div className="relative">
                      <AtSign size={18} className="absolute left-4 top-3.5 text-slate-500" />
                      <input autoFocus className={inputCls + ' pl-11 font-semibold'} value={f.username}
                        onChange={(e) => set('username', e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} placeholder="username" />
                    </div>
                  </Field>
                  <button onClick={() => suggestUsername(f.name)} className="text-sm font-semibold text-amber-300 flex items-center gap-2">
                    <RefreshCw size={15} /> Suggest another
                  </button>
                </>
              )}

              {step === 5 && (
                <>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    We sent a 6-digit code to <span className="text-slate-100 font-semibold">{f.email}</span>. Enter it below.
                  </p>
                  <OtpInput value={otp} onChange={(v) => { setOtp(v); setErrors({}); }} error={errors.otp} />
                  {errors.otp && <p className="text-xs text-rose-400 flex items-center gap-1"><AlertCircle size={13} />{errors.otp}</p>}
                  <button disabled={resend > 0} onClick={async () => { if (await sendCode()) showToast('A new code was sent.'); }}
                    className="text-sm font-semibold text-amber-300 disabled:text-slate-500">
                    {resend > 0 ? `Resend code in ${resend}s` : 'Resend code'}
                  </button>
                </>
              )}
            </div>

            <button className={primaryBtn + ' mt-4'} onClick={next} disabled={busy || (step === 5 && otp.length < 6)}>
              {busy ? 'Please wait...' : step === 5 ? 'Verify and finish' : 'Continue'}
            </button>
          </div>
        )}

        {/* LOGIN */}
        {screen === 'login' && (
          <div className="safe-top-surface flex flex-col h-full p-6 overflow-y-auto">
            <button aria-label="Back" onClick={() => setScreen('auth')} className="self-start p-2 -ml-2 mb-6 text-slate-300"><ChevronLeft /></button>
            <h2 className="text-3xl font-extrabold">Welcome back</h2>
            <p className="text-sm text-slate-400 mt-2 mb-6">Log in with your email or your phone number.</p>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#171a24] mb-6">
              {[['email', 'Email'], ['phone', 'Phone']].map(([v, l]) => (
                <button key={v} onClick={() => { setLoginMode(v); setLoginErr(''); }}
                  className={`h-10 rounded-lg text-sm font-bold ${loginMode === v ? 'bg-[#2a3043] text-white' : 'text-slate-400'}`}>{l}</button>
              ))}
            </div>

            {loginMode === 'email' && (
              <div className="space-y-4">
                <Field>
                  <div className="relative">
                    <Mail size={18} className="absolute left-4 top-3.5 text-slate-500" />
                    <input type="email" className={inputCls + ' pl-11'} placeholder="Email" value={loginId}
                      onChange={(e) => { setLoginId(e.target.value); setLoginErr(''); }} />
                  </div>
                </Field>
                <Field>
                  <PasswordInput value={loginPw} onChange={(v) => { setLoginPw(v); setLoginErr(''); }} onEnter={handleLogin} />
                </Field>
                {loginErr && <p className="text-sm text-rose-400 flex items-start gap-1.5"><AlertCircle size={16} className="mt-0.5 shrink-0" />{loginErr}</p>}
                <button className="text-sm font-semibold text-amber-300 w-full text-right" onClick={async () => { const em = loginId.trim().toLowerCase(); if (!EMAIL_RE.test(em)) { setLoginErr('Enter your email above first.'); return; } const { error } = await supabase.auth.resetPasswordForEmail(em); showToast(error ? error.message : 'Check your email for the reset link.', error ? 'err' : 'ok'); }}>Forgot password?</button>
                <button className={primaryBtn} onClick={handleLogin} disabled={busy}>{busy ? 'Please wait...' : 'Log in'}</button>
                <div className="flex items-center gap-3 py-1"><div className="flex-1 h-px bg-[#222736]" /><span className="text-xs text-slate-500">or</span><div className="flex-1 h-px bg-[#222736]" /></div>
                <button className={ghostBtn} onClick={googleLogin}>Continue with Google</button>
              </div>
            )}

            {loginMode === 'phone' && (
              <div className="space-y-4">
                {phoneStage === 'enter' && (
                  <>
                    <Field hint="We will send a 6-digit OTP by SMS.">
                      <div className="flex gap-2">
                        <div className="h-12 px-3 rounded-xl bg-[#171a24] border border-[#262b3a] flex items-center text-sm text-slate-300">+91</div>
                        <input autoFocus inputMode="tel" className={inputCls} placeholder="Mobile number" value={phone}
                          onChange={(e) => { setPhone(e.target.value.replace(/[^\d+ ]/g, '')); setLoginErr(''); }}
                          onKeyDown={(e) => e.key === 'Enter' && sendPhoneOtp()} />
                      </div>
                    </Field>
                    {loginErr && <p className="text-sm text-rose-400 flex items-start gap-1.5"><AlertCircle size={16} className="mt-0.5 shrink-0" />{loginErr}</p>}
                    <button className={primaryBtn} onClick={sendPhoneOtp} disabled={busy}>{busy ? 'Sending...' : 'Send OTP'}</button>
                  </>
                )}
                {phoneStage === 'code' && (
                  <>
                    <p className="text-sm text-slate-400">Enter the 6-digit OTP sent to <span className="text-slate-100 font-semibold">{normalizePhone(phone)}</span>.</p>
                    <OtpInput value={phoneOtp} onChange={(v) => { setPhoneOtp(v); setLoginErr(''); }} error={loginErr} />
                    {loginErr && <p className="text-sm text-rose-400 flex items-start gap-1.5"><AlertCircle size={16} className="mt-0.5 shrink-0" />{loginErr}</p>}
                    <button className={primaryBtn} onClick={verifyPhoneOtp} disabled={busy || phoneOtp.length < 6}>{busy ? 'Please wait...' : 'Verify and log in'}</button>
                    <div className="flex justify-between">
                      <button disabled={resend > 0} onClick={sendPhoneOtp} className="text-sm font-semibold text-amber-300 disabled:text-slate-500">
                        {resend > 0 ? `Resend OTP in ${resend}s` : 'Resend OTP'}
                      </button>
                      <button onClick={() => { setPhoneStage('enter'); setLoginErr(''); }} className="text-sm font-semibold text-slate-400">Change number</button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* DASHBOARD */}
        {screen === 'dashboard' && (
          <div className="flex flex-col h-full bg-[#0B0E14]">
            {tab !== 'profile' && <header className="safe-top-header sticky top-0 z-30 shrink-0 px-4 pb-2.5 border-b border-[#242B38] bg-[#0B0E14] will-change-transform flex items-center justify-between">
              <div ref={feedMenuRef} className="relative">
                <button aria-label="Choose feed" aria-expanded={feedMenuOpen} onClick={() => setFeedMenuOpen((open) => !open)} className="flex items-center gap-1.5 text-white">
                  <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F59E0B] text-[11px] font-black text-[#0B0E14]">CP</span>
                  <span className="text-[20px] font-extrabold tracking-tight">Caspian Pal</span>
                  <ChevronDown size={17} className={`mt-1 text-zinc-300 transition-transform ${feedMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {feedMenuOpen && (
                  <div className="absolute left-0 top-full mt-3 w-56 overflow-hidden rounded-xl border border-zinc-800 bg-[#17191f] py-1 shadow-2xl">
                    {['Home', 'Following', 'Favorites'].map((mode) => (
                      <button key={mode} onClick={() => { setFeedMode(mode); setFeedMenuOpen(false); feedScrollRef.current?.scrollTo({ top: 0 }); }}
                        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm text-zinc-100 transition hover:bg-white/5">
                        <span className="flex items-center gap-2">{mode === 'Favorites' && <Star size={15} className="text-amber-300" />}{mode}</span>
                        {feedMode === mode && <Check size={16} className="text-white" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-4">
                <button
                  aria-label="Search"
                  onClick={() => {
                    if (tab === 'search') setSearchRefreshToken((token) => token + 1);
                    else setTab('search');
                  }}
                  className={`transition active:scale-90 ${tab === 'search' ? 'text-[#F59E0B]' : 'text-white'}`}
                >
                  <Search size={23} strokeWidth={1.9} />
                </button>
                <button
                  aria-label={unreadNotificationCount > 0 ? `Notifications, ${unreadNotificationCount} unread` : 'Notifications'}
                  onClick={() => setNotificationOpen(true)}
                  className="relative text-white transition active:scale-90"
                >
                  <Heart size={25} strokeWidth={1.9} />
                  {unreadNotificationCount > 0 && <span aria-hidden="true" className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0B0E14] bg-rose-500" />}
                </button>
                <button aria-label="Messages" onClick={() => { setDirectMessageTargetId(''); setMessageMode('direct'); setTab('message'); }} className="text-white transition active:scale-90">
                  <Send size={24} strokeWidth={1.9} />
                </button>
              </div>
            </header>}

            <input ref={storyFileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={addOwnStory} />
            <main className="relative flex-1 min-h-0 overflow-hidden">
              <div ref={feedScrollRef} className={tab === 'home' ? 'native-scrollbar-hidden h-full overflow-y-auto overscroll-contain' : 'hidden'}>
                <ErrorBoundary>
                <div className="pb-20">
                  <section aria-label="Stories" className="native-scrollbar-hidden flex gap-4 overflow-x-auto border-b border-zinc-900 px-4 py-3.5">
                    {storyItems.map((story, index) => {
                      const ring = story.isOwn
                        ? story.image
                          ? 'bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 p-[2px]'
                          : 'border-2 border-zinc-700'
                        : story.viewed
                          ? 'border-2 border-zinc-700 p-[2px]'
                          : story.is_close_friends
                            ? 'border-2 border-emerald-500 p-[2px]'
                          : 'bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 p-[2px]';
                      return (
                        <div key={story.id} className="w-[66px] shrink-0">
                          <div className="relative mx-auto w-fit">
                            <button onClick={() => openStory(index)} aria-label={story.isOwn ? 'Open your story' : `View ${story.username}'s story`} className="block">
                              <span className={`block h-[62px] w-[62px] rounded-full ${ring}`}>
                                <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-sm font-semibold text-white">
                                  <AvatarImage
                                    src={story.avatar_url}
                                    initial={(story.username || currentUser?.name || 'C').slice(0, 1).toUpperCase()}
                                  />
                                </span>
                              </span>
                            </button>
                            {!story.isOwn && onlineUserIds.includes(story.user_id) && <span aria-label="Active now" className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-black bg-emerald-400" />}
                            {story.isOwn && (
                              <button aria-label="Add to your story" onClick={() => storyFileRef.current?.click()} className="absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#0B0E14] bg-sky-500 text-white">
                                <Plus size={13} strokeWidth={3} />
                              </button>
                            )}
                          </div>
                          <p className="mt-1.5 truncate text-center text-[10px] text-zinc-300">{story.isOwn ? 'Your story' : story.username}</p>
                        </div>
                      );
                    })}
                  </section>

                  {feed.map((post) => {
                    const isLiked = likedPostIds.includes(post.id);
                    const isSaved = savedPostIds.includes(post.id);
                    const isReposted = repostedPostIds.includes(post.id);
                    const isFavorite = favoriteUserIds.includes(post.user_id);
                    const isFollowing = followingUserIds.includes(post.user_id);
                    const isSuggested = post.user_id !== currentUser?.id && !isFollowing;
                    const slideIndex = carouselIndexes[post.id] || 0;
                    return (
                      <article key={post.id} className="relative border-b border-zinc-900 pb-1">
                        {isSuggested && feedMode === 'Home' && (
                          <div className="flex items-center justify-between px-4 pt-3 pb-2 text-xs">
                            <span className="font-semibold text-zinc-400">Suggested for you</span>
                            <button aria-label="Hide suggested post" onClick={() => hidePost(post.id)} className="text-zinc-500 hover:text-white"><X size={17} /></button>
                          </div>
                        )}
                        <div className="flex items-center justify-between px-3 py-2.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-zinc-500 to-zinc-800 text-xs font-bold text-white">
                              <AvatarImage src={post.avatar_url} initial={(post.username || 'M').slice(0, 1).toUpperCase()} className="h-full w-full rounded-full object-cover" />
                              {onlineUserIds.includes(post.user_id) && <span aria-label="Active now" className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-black bg-emerald-400" />}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[13px] font-bold text-white">{post.username}</span>
                                {isFavorite && <Star size={13} fill="currentColor" className="text-amber-300" />}
                              </div>
                              {post.music_title && <div className="flex max-w-48 items-center gap-1 overflow-hidden text-[10px] text-zinc-300"><Music2 size={11} className="shrink-0" /><span className="reel-marquee whitespace-nowrap">{post.music_title}{post.music_artist ? ` · ${post.music_artist}` : ''}</span></div>}
                              {post.location && <p className="truncate text-[11px] leading-tight text-zinc-400">{post.location}</p>}
                            </div>
                          </div>
                          <div className="relative" data-post-menu-open={openPostMenuId === post.id ? 'true' : undefined}>
                            <button aria-label={`More options for ${post.username}'s post`} onClick={() => setOpenPostMenuId((id) => id === post.id ? null : post.id)} className="p-2 text-white">
                              <MoreHorizontal size={22} />
                            </button>
                            {openPostMenuId === post.id && (
                              <div className="absolute right-0 top-full z-20 w-44 overflow-hidden rounded-xl border border-zinc-800 bg-[#191b21] py-1 shadow-2xl">
                                <button onClick={() => { toggleSaved(post.id); setOpenPostMenuId(null); }} className="w-full px-3 py-2.5 text-left text-xs text-zinc-100 hover:bg-white/5">{isSaved ? 'Remove from Saved' : 'Save'}</button>
                                <button onClick={() => { toggleFavorite(post.user_id); setOpenPostMenuId(null); }} className="w-full px-3 py-2.5 text-left text-xs text-zinc-100 hover:bg-white/5">{isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}</button>
                                {post.user_id !== currentUser?.id && <button onClick={() => { void toggleFollow(post.user_id); setOpenPostMenuId(null); }} className="w-full px-3 py-2.5 text-left text-xs text-zinc-100 hover:bg-white/5">{isFollowing ? 'Unfollow' : pendingFollowUserIds.includes(post.user_id) ? 'Cancel follow request' : 'Follow'}</button>}
                                {post.user_id !== currentUser?.id && <button onClick={() => { toggleMute(post.user_id); setOpenPostMenuId(null); }} className="w-full px-3 py-2.5 text-left text-xs text-zinc-100 hover:bg-white/5">{mutedAuthors.includes(post.user_id) ? 'Unmute' : 'Mute'}</button>}
                                {post.user_id === currentUser?.id && <button onClick={() => { void deletePost(post); setOpenPostMenuId(null); }} className="w-full px-3 py-2.5 text-left text-xs font-semibold text-rose-400 hover:bg-white/5">Delete</button>}
                                <button onClick={() => { hidePost(post.id); setOpenPostMenuId(null); }} className="w-full px-3 py-2.5 text-left text-xs text-rose-300 hover:bg-white/5">Hide</button>
                              </div>
                            )}
                          </div>
                        </div>
                        {post.repost_count > 0 && post.reposted_by_username && (
                          <p className="flex items-center gap-1.5 px-4 pb-2 text-[11px] text-zinc-400">
                            <Repeat2 size={13} className="text-emerald-400" />
                            Reposted by @{post.reposted_by_username.replace(/^@/, '')}
                          </p>
                        )}

                        <div
                          role="button"
                          aria-label={`Post by ${post.username}${post.media.length > 1 ? `, image ${slideIndex + 1} of ${post.media.length}` : ''}`}
                          tabIndex={0}
                          onClick={() => handlePostMediaTap(post.id)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              toggleLike(post.id);
                              setHeartPopPostId(post.id);
                              if (heartPopTimer.current) clearTimeout(heartPopTimer.current);
                              heartPopTimer.current = setTimeout(() => setHeartPopPostId(null), 900);
                            }
                          }}
                          className="relative aspect-square w-full select-none overflow-hidden bg-zinc-900"
                        >
                          <img src={post.media[slideIndex]} alt="" loading="lazy" decoding="async" draggable="false" className="h-full w-full object-cover" />
                          {post.music_preview_url && <MusicSegmentPlayer
                            src={post.music_preview_url}
                            title={post.music_title}
                            artist={post.music_artist}
                            startSec={post.music_start_sec}
                            duration={post.music_duration}
                            volume={post.media_edits?.musicVolume ?? 100}
                            className="absolute bottom-3 right-3 z-10"
                          />}
                          {post.media.length > 1 && (
                            <>
                              <span className="absolute right-3 top-3 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white">{slideIndex + 1}/{post.media.length}</span>
                              {slideIndex > 0 && <button aria-label="Previous photo" onClick={(event) => { event.stopPropagation(); setCarouselIndexes((indexes) => ({ ...indexes, [post.id]: slideIndex - 1 })); }} className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white">‹</button>}
                              {slideIndex < post.media.length - 1 && <button aria-label="Next photo" onClick={(event) => { event.stopPropagation(); setCarouselIndexes((indexes) => ({ ...indexes, [post.id]: slideIndex + 1 })); }} className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white">›</button>}
                              <div className="absolute bottom-2.5 left-1/2 flex -translate-x-1/2 gap-1.5">
                                {post.media.map((_, dotIndex) => <span key={dotIndex} className={`h-1.5 w-1.5 rounded-full ${dotIndex === slideIndex ? 'bg-sky-400' : 'bg-white/55'}`} />)}
                              </div>
                            </>
                          )}
                          {heartPopPostId === post.id && <Heart fill="white" className="post-heart-pop absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 text-white drop-shadow-lg" />}
                        </div>

                        <div className="flex items-center gap-4 px-3 pt-2.5">
                          <button aria-label={isLiked ? 'Unlike post' : 'Like post'} onClick={() => toggleLike(post.id)} className={isLiked ? 'text-rose-500' : 'text-white'}>
                            <Heart size={25} fill={isLiked ? 'currentColor' : 'none'} />
                          </button>
                          <button aria-label="Open comments" onClick={() => openComments(post.id)} className="text-white"><MessageCircle size={24} /></button>
                          <button aria-label="Share post" onClick={() => openShare(post.id)} className="text-white"><Send size={23} /></button>
                          <button
                            aria-label={isReposted ? 'Undo repost' : 'Repost'}
                            aria-pressed={isReposted}
                            onClick={() => togglePostRepost(post.id)}
                            className={`flex items-center gap-1 text-[10px] ${isReposted ? 'text-emerald-400' : 'text-white'}`}
                          >
                            <Repeat2 size={22} />
                            <span>{post.repost_count || 0}</span>
                            {isReposted && <span>Reposted ✓</span>}
                          </button>
                          <button aria-label={isSaved ? 'Remove saved post' : 'Save post'} onClick={() => toggleSaved(post.id)} className={`ml-auto ${isSaved ? 'text-white' : 'text-white'}`}>
                            <Bookmark size={24} fill={isSaved ? 'currentColor' : 'none'} />
                          </button>
                        </div>
                        <div className="px-3 pb-3 pt-2">
                          <p className="text-left text-[13px] font-bold text-white">{post.hide_like_counts && post.user_id !== currentUser?.id ? 'Likes hidden' : `${post.likes_count} ${post.likes_count === 1 ? 'like' : 'likes'}`}</p>
                          <p className="mt-1 text-left text-[13px] leading-[1.4] text-zinc-100"><span className="mr-1 font-bold text-white">{post.username}</span>{post.caption}</p>
                          {post.comments_count > 0 && <button onClick={() => openComments(post.id)} className="mt-1.5 block text-left text-[13px] text-zinc-500">{post.comments_count === 1 ? 'View 1 comment' : `View all ${post.comments_count} comments`}</button>}
                          <p className="mt-1.5 text-left text-[9px] uppercase tracking-wide text-zinc-500">{formatRelativeTimestamp(post.created_at)}</p>
                        </div>
                      </article>
                    );
                  })}
                  {!feedLoading && !feedError && feedPosts.length === 0 && (
                    <div className="flex flex-col items-center px-6 py-16 text-center">
                      <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-zinc-700 text-white"><Plus size={30} /></span>
                      <p className="text-left text-sm text-zinc-300">No posts yet — Tap + to share your first moment</p>
                      <button onClick={openPostComposer} className="mt-4 rounded-lg bg-sky-500 px-5 py-2 text-sm font-bold text-white">Create a post</button>
                    </div>
                  )}
                  {!feedLoading && !feedError && feedPosts.length > 0 && feed.length === 0 && (
                    <p className="px-6 py-12 text-center text-sm text-zinc-500">No posts in {feedMode} yet.</p>
                  )}
                  {feedLoading && <p className="px-6 py-12 text-center text-sm text-zinc-500">Loading posts…</p>}
                  {feedLoadingMore && <p role="status" className="px-6 py-5 text-center text-xs text-zinc-500">Loading more posts…</p>}
                  {!feedLoadingMore && feedHasMore && !feedError && feedPosts.length > 0 && (
                    <button onClick={() => void loadMoreFeed()} className="mx-auto my-4 block rounded-full border border-zinc-700 px-5 py-2 text-xs font-semibold text-zinc-300">
                      Load more
                    </button>
                  )}
                  {feedError && (
                    <div role="alert" className="px-5 py-8 text-center">
                      <p className="text-sm text-rose-300">{feedError}</p>
                      <button onClick={() => fetchSocialData(currentUser?.id)} className="mt-3 text-sm font-semibold text-sky-400">Retry</button>
                    </div>
                  )}
                </div>
                </ErrorBoundary>
              </div>

              {mountedTabs.reels && (
                <div className={tab === 'reels' ? 'h-full pb-[calc(3.25rem+env(safe-area-inset-bottom))]' : 'hidden'}>
                  <ErrorBoundary>
                    <Suspense fallback={TAB_FALLBACK}>
                      <ReelsSection currentUser={currentUser} onShareToMessages={openReelShare} refreshToken={networkRefreshKey} isActive={tab === 'reels'} openStudioToken={reelStudioToken} />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}

              {mountedTabs.message && (
                <div className={tab === 'message' ? 'flex h-full flex-col pb-[calc(3.25rem+env(safe-area-inset-bottom))]' : 'hidden'}>
                <ErrorBoundary>
                <div className="flex flex-col h-full">
                  <div className="grid grid-cols-2 border-b border-zinc-900 p-2">
                    <button onClick={() => setMessageMode('community')} className={`rounded-lg py-2 text-sm font-semibold ${messageMode === 'community' ? 'bg-zinc-800 text-white' : 'text-zinc-500'}`}>Community</button>
                    <button onClick={() => { setDirectMessageTargetId(''); setMessageMode('direct'); }} className={`rounded-lg py-2 text-sm font-semibold ${messageMode === 'direct' ? 'bg-zinc-800 text-white' : 'text-zinc-500'}`}>Direct</button>
                  </div>
                  {messageMode === 'direct' ? (
                        <div className="min-h-0 flex-1">
                          <Suspense fallback={TAB_FALLBACK}>
                            <MessagesSection
                              currentUser={currentUser}
                              supabase={supabase}
                              initialRecipientId={directMessageTargetId}
                              initialGroupId={messageGroupTarget.id}
                              initialGroupKey={messageGroupTarget.key}
                              refreshToken={networkRefreshKey}
                            />
                          </Suspense>
                        </div>
                  ) : (
                    <>
                  <div className="px-4 py-3 border-b border-[#242B38]">
                    <h4 className="font-bold text-sm">Community chat</h4>
                    <p className="text-xs text-[#9CA3AF]">Shared chat · Live updates</p>
                  </div>
                  <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
                    {chatLoading && <p className="text-center text-sm text-slate-400 py-4">Loading messages...</p>}
                    {!chatLoading && messages.length === 0 && !chatError && (
                      <p className="text-center text-sm text-slate-400 py-8">Abhi koi message nahi. Pehla message aap bhejein!</p>
                    )}
                    {messages.map((m) => {
                      const mine = m.user_id === currentUser?.id;
                      const time = m.created_at
                        ? new Date(m.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                        : '';
                      return (
                        <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                          <div className="max-w-[78%]">
                            <div className={`px-3.5 py-2.5 rounded-2xl text-[13px] leading-relaxed ${mine ? 'bg-amber-400 text-[#1a1300] rounded-br-md' : 'bg-[#1a1e2b] text-slate-100 rounded-bl-md'}`}>{m.body}</div>
                            <p className={`text-[10px] text-slate-500 mt-1 ${mine ? 'text-right' : ''}`}>{mine ? 'You' : m.sender_name} · {time}</p>
                          </div>
                        </div>
                      );
                    })}
                    {chatError && <p role="alert" className="text-center text-xs text-rose-300 py-2">{chatError}</p>}
                    <div ref={chatEnd} />
                  </div>
                  <div className="p-3 border-t border-[#1c2030] flex gap-2">
                    <input value={inputMessage} maxLength={2000} onChange={(e) => setInputMessage(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), send())}
                      placeholder="Write a message" className={inputCls + ' h-11 text-sm'} />
                    <button aria-label="Send" onClick={send} disabled={chatBusy || !inputMessage.trim()} className="w-11 h-11 shrink-0 rounded-xl bg-amber-400 text-[#1a1300] flex items-center justify-center disabled:opacity-50"><Send size={17} /></button>
                  </div>
                    </>
                  )}
                </div>
                </ErrorBoundary>
                </div>
              )}

              {mountedTabs.trips && (
                <div className={tab === 'trips' ? 'h-full pb-[calc(3.25rem+env(safe-area-inset-bottom))]' : 'hidden'}>
                  <ErrorBoundary>
                    <Suspense fallback={TAB_FALLBACK}>
                      <TripsSection
                        currentUser={currentUser}
                        supabase={supabase}
                        travellerProfile={tripViewer}
                        isActive={tab === 'trips'}
                        refreshToken={networkRefreshKey}
                        reloadKey={tripsReloadKey}
                        pendingCount={tripPendingCount}
                        onCreateTrip={openCreateTrip}
                        onOpenJourney={setJourneyTripId}
                        onOpenTripChat={openTripChat}
                        onOpenProfile={setSelectedProfileId}
                        onPendingCountChange={setTripPendingCount}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}

              {mountedTabs.search && (
                <div className={tab === 'search' ? 'h-full pb-[calc(3.25rem+env(safe-area-inset-bottom))]' : 'hidden'}>
                  <ErrorBoundary>
                    <Suspense fallback={TAB_FALLBACK}>
                      <SearchSection
                        currentUser={currentUser}
                        viewerProfile={privacyProfile}
                        supabase={supabase}
                        refreshToken={searchRefreshToken}
                        autoRefreshToken={networkRefreshKey}
                        followingUserIds={followingUserIds}
                        pendingFollowUserIds={pendingFollowUserIds}
                        onToggleFollow={toggleFollow}
                        onOpenProfile={setSelectedProfileId}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}

              {mountedTabs.profile && (
                <div className={tab === 'profile' ? 'native-scrollbar-hidden h-full overflow-y-auto overscroll-contain' : 'hidden'}>
                  <ErrorBoundary>
                    <Suspense fallback={TAB_FALLBACK}>
                      <ProfileSection
                        currentUser={currentUser}
                        viewerProfile={privacyProfile}
                        supabase={supabase}
                        onNavigate={setTab}
                        onSignOut={logout}
                        onCreatePost={openPostComposer}
                        onCreateReel={openReelStudio}
                        onCreateStory={() => storyFileRef.current?.click()}
                        onOpenOwnStory={() => { setTab('home'); openStory(0); }}
                        onOpenJourney={setJourneyTripId}
                        onCreateTrip={openCreateTrip}
                        onProfileUpdated={(updates) => setCurrentUser((user) => user ? {
                          ...user,
                          ...updates,
                          name: updates.full_name ?? updates.name ?? user.name
                        } : user)}
                        onPrivacyUpdated={(profile) => {
                          setPrivacyProfile(profile);
                          if (profile) {
                            setTravellerProfile((current) => ({
                              ...(current || {}),
                              ...Object.fromEntries(
                                ['username', 'full_name', 'avatar_url', 'bio', 'gender', 'is_verified', 'travel_interests', 'visited_places', 'blocked_users']
                                  .filter((key) => profile[key] !== undefined)
                                  .map((key) => [key, profile[key]])
                              )
                            }));
                          }
                          void fetchSocialData(currentUser?.id, true);
                        }}
                        refreshToken={networkRefreshKey}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}
            </main>

            <nav aria-label="Main navigation" className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-5 border-t border-[#242B38] bg-[#0B0E14] px-3 pt-2 pb-[var(--cp-safe-bottom)] will-change-transform sm:absolute">
              <button aria-label="Home" aria-current={tab === 'home' ? 'page' : undefined} onClick={openFeedHome} className={`flex items-center justify-center pt-1 pb-2.5 ${tab === 'home' ? 'text-[#F3F4F6]' : 'text-[#6B7280]'}`}><Home size={24} fill={tab === 'home' ? 'currentColor' : 'none'} /></button>
              <button
                aria-label={tripPendingCount ? `Trips, ${tripPendingCount} pending join request${tripPendingCount === 1 ? '' : 's'}` : 'Trips'}
                aria-current={tab === 'trips' ? 'page' : undefined}
                onClick={() => setTab('trips')}
                className={`relative flex items-center justify-center pt-1 pb-2.5 ${tab === 'trips' ? 'text-[#F59E0B]' : 'text-[#6B7280]'}`}
              >
                <Compass size={25} strokeWidth={tab === 'trips' ? 2.3 : 2} />
                {tripPendingCount > 0 && (
                  <span className="absolute left-1/2 top-0 ml-2 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#F59E0B] px-1 text-[10px] font-bold text-[#0B0E14]">
                    {tripPendingCount > 9 ? '9+' : tripPendingCount}
                  </span>
                )}
              </button>
              <button aria-label="Create" aria-haspopup="dialog" onClick={() => setCreateChooserOpen(true)} className="flex items-center justify-center pt-1 pb-2.5">
                <span className="flex h-[30px] w-[30px] items-center justify-center rounded-xl bg-[#F59E0B] text-[#0B0E14]"><Plus size={20} strokeWidth={2.6} /></span>
              </button>
              <button aria-label="Reels" aria-current={tab === 'reels' ? 'page' : undefined} onClick={() => setTab('reels')} className={`flex items-center justify-center pt-1 pb-2.5 ${tab === 'reels' ? 'text-[#F3F4F6]' : 'text-[#6B7280]'}`}><Video size={24} /></button>
              <button aria-label="Profile" aria-current={tab === 'profile' ? 'page' : undefined} onClick={() => setTab('profile')} className="flex items-center justify-center pt-1 pb-2.5">
                <span className={`flex h-[25px] w-[25px] items-center justify-center overflow-hidden rounded-full bg-[#242B38] text-[10px] font-bold text-white ${tab === 'profile' ? 'ring-2 ring-[#F59E0B] ring-offset-2 ring-offset-[#0B0E14]' : ''}`}>
                  <AvatarImage src={resolvedAvatarUrl} initial={initial} />
                </span>
              </button>
            </nav>
          </div>
        )}

        {mediaEditorMode && (
          <Suspense fallback={<div className="fixed inset-0 z-[80] flex items-center justify-center bg-black text-sm text-zinc-400">Loading editor…</div>}>
            <MediaEditorStudio
              mode={mediaEditorMode}
              files={mediaEditorMode === 'story' ? storyFiles : postFiles}
              initialMusic={mediaEditorMode === 'story' ? storyMusic : postMusic}
              initialEdits={mediaEditorMode === 'story' ? storyMediaEdits : postMediaEdits}
              onClose={() => setMediaEditorMode('')}
              onApply={mediaEditorMode === 'story' ? applyStoryMediaEdits : applyPostMediaEdits}
            />
          </Suspense>
        )}

        {postComposerOpen && (
          <div className="absolute inset-0 z-[60] flex items-end bg-black/70" onClick={() => !postBusy && setPostComposerOpen(false)}>
            <section aria-label="Create a post" className="max-h-[92%] w-full space-y-4 overflow-y-auto rounded-t-3xl border-t border-zinc-800 bg-[#111318] p-5" style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }} onClick={(event) => event.stopPropagation()}>
              <header className="flex items-center justify-between">
                <h2 className="m-0 text-lg font-bold text-white">New post</h2>
                <button aria-label="Close post composer" disabled={postBusy} onClick={() => setPostComposerOpen(false)} className="text-zinc-400"><X size={20} /></button>
              </header>
              <input
                ref={postFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                className="hidden"
                onChange={(event) => {
                  const files = Array.from(event.target.files || []);
                  event.target.value = '';
                  if (files.length > MAX_POST_IMAGES) {
                    setPostError(`Choose no more than ${MAX_POST_IMAGES} photos.`);
                    return;
                  }
                  const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
                  if (files.some((file) => !validTypes.includes(file.type) || file.size > MAX_IMAGE_BYTES)) {
                    setPostError('Use JPG, PNG, WebP or GIF photos no larger than 10 MB each.');
                    return;
                  }
                  replacePostFiles(files);
                  setPostError('');
                }}
              />
              <button onClick={() => postFileRef.current?.click()} className="flex min-h-28 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/50 px-4 py-5 text-zinc-300">
                <Plus size={24} />
                <span className="text-sm font-semibold">{postFiles.length ? `${postFiles.length} photo${postFiles.length === 1 ? '' : 's'} selected` : 'Choose photos'}</span>
                <span className="text-xs text-zinc-500">JPG, PNG, WebP or GIF · Up to 10 photos</span>
              </button>
              {postFiles.length > 0 && (
                <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto">
                  {postFiles.map((file, index) => (
                    <div key={`${file.name}-${index}`} className="relative aspect-square overflow-hidden rounded-lg bg-zinc-900">
                      {postPreviewUrls.length === postFiles.length && <img src={postPreviewUrls[index]} alt={`Preview of ${file.name}`} loading="lazy" decoding="async" className="h-full w-full object-cover" />}
                      <button
                        type="button"
                        aria-label={`Remove ${file.name}`}
                        disabled={postBusy}
                        onClick={() => replacePostFiles(postFiles.filter((_, fileIndex) => fileIndex !== index))}
                        className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white disabled:opacity-50"
                      >
                        <X size={15} />
                      </button>
                      <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-2 pb-1.5 pt-4 text-[10px] text-white">{file.name}</span>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" disabled={!postFiles.length || postBusy} onClick={() => setMediaEditorMode('post')} className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 py-3 text-xs font-semibold text-zinc-100 disabled:opacity-40">
                <Music2 size={16} />{postMusic?.title ? `Edit · ${postMusic.title}` : 'Edit photos & add music'}
              </button>
              <textarea value={postCaption} maxLength={2200} onChange={(event) => setPostCaption(event.target.value)} placeholder="Write a caption..." className="min-h-24 w-full resize-none rounded-xl border border-zinc-800 bg-[#0b0d12] p-3 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-zinc-600" />
              <input value={postLocation} maxLength={120} onChange={(event) => setPostLocation(event.target.value)} placeholder="Add location (optional)" className="h-11 w-full rounded-xl border border-zinc-800 bg-[#0b0d12] px-3 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-zinc-600" />
              {postError && <p role="alert" className="text-sm text-rose-300">{postError}</p>}
              <button disabled={postBusy} onClick={createPost} className="h-11 w-full rounded-xl bg-sky-500 text-sm font-bold text-white disabled:opacity-50">{postBusy ? 'Sharing…' : 'Share post'}</button>
              <button disabled={postBusy} onClick={() => { setPostComposerOpen(false); setCreateTripOpen(true); }} className="w-full py-2 text-xs text-zinc-500">Planning a trip? Create a trip instead</button>
            </section>
          </div>
        )}

        {storyComposerOpen && (
          <div
            className="absolute inset-0 z-[65] flex items-end bg-black/70"
            onClick={() => {
              if (!storyBusy) {
                setStoryComposerOpen(false);
                replaceStoryFiles([]);
                setStoryError('');
              }
            }}
          >
            <section
              aria-label="Create a story"
              className="max-h-[92%] w-full space-y-4 overflow-y-auto rounded-t-3xl border-t border-zinc-800 bg-[#111318] p-5"
              style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
              onClick={(event) => event.stopPropagation()}
            >
              <header className="flex items-center justify-between">
                <h2 className="m-0 text-lg font-bold text-white">New story</h2>
                <button
                  type="button"
                  aria-label="Close story composer"
                  disabled={storyBusy}
                  onClick={() => {
                    setStoryComposerOpen(false);
                    replaceStoryFiles([]);
                    setStoryError('');
                  }}
                  className="text-zinc-400 disabled:opacity-50"
                >
                  <X size={20} />
                </button>
              </header>
              {storyFiles.length > 0 && storyPreviewUrls.length === 1 ? (
                <div className="relative mx-auto aspect-[9/16] max-h-[52vh] overflow-hidden rounded-xl bg-zinc-900">
                  <img src={storyPreviewUrls[0]} alt="Story photo preview" decoding="async" className="h-full w-full object-contain" />
                  <button
                    type="button"
                    aria-label="Remove story photo"
                    disabled={storyBusy}
                    onClick={() => { replaceStoryFiles([]); setStoryError(''); }}
                    className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white disabled:opacity-50"
                  >
                    <X size={17} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => storyFileRef.current?.click()}
                  className="flex min-h-40 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/50 px-4 py-5 text-zinc-300"
                >
                  <Plus size={24} />
                  <span className="text-sm font-semibold">Choose a photo</span>
                  <span className="text-xs text-zinc-500">JPG, PNG, WebP or GIF · Up to 10 MB</span>
                </button>
              )}
              <button type="button" disabled={!storyFiles.length || storyBusy} onClick={() => setMediaEditorMode('story')} className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 py-3 text-xs font-semibold text-zinc-100 disabled:opacity-40">
                <Music2 size={16} />{storyMusic?.title ? `Edit · ${storyMusic.title}` : 'Edit photo & add music'}
              </button>
              {(privacyProfile?.close_friends || []).length > 0 && (
                <label className="flex items-center gap-3 rounded-lg border border-zinc-800 p-3 text-sm text-zinc-200">
                  <input type="checkbox" checked={storyCloseFriends} onChange={(event) => setStoryCloseFriends(event.target.checked)} className="accent-emerald-500" />
                  Share with Close Friends only
                </label>
              )}
              {storyError && <p role="alert" className="text-sm text-rose-300">{storyError}</p>}
              <button
                type="button"
                disabled={storyBusy || storyFiles.length === 0}
                onClick={createStory}
                className="h-11 w-full rounded-xl bg-sky-500 text-sm font-bold text-white disabled:opacity-50"
              >
                {storyBusy ? 'Sharing…' : 'Share story'}
              </button>
            </section>
          </div>
        )}

        {notificationOpen && (
          <div className="absolute inset-0 z-[70] bg-black/60" onClick={() => setNotificationOpen(false)}>
            <section aria-label="Notifications" className="ml-auto flex h-full w-[88%] max-w-[360px] flex-col border-l border-zinc-800 bg-[#111318] shadow-2xl" onClick={(event) => event.stopPropagation()}>
              <header className="safe-top-header flex items-center justify-between border-b border-zinc-800 px-4 pb-4">
                <h2 className="m-0 text-lg font-bold text-white">Notifications</h2>
                <button aria-label="Close notifications" onClick={() => setNotificationOpen(false)} className="text-zinc-300"><X size={20} /></button>
              </header>
              <div className="flex-1 overflow-y-auto">
                {notificationLoading && <p className="px-5 py-8 text-center text-sm text-zinc-500">Loading notifications…</p>}
                {notificationError && <p role="alert" className="px-5 py-4 text-sm text-rose-300">{notificationError}</p>}
                {!notificationLoading && !notificationError && visibleNotifications.length === 0 && visibleFollowRequests.length === 0 && (
                  <div className="flex h-full flex-col items-center justify-center px-8 text-center">
                    <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-zinc-700 text-white"><Heart size={28} /></span>
                    <p className="text-sm font-semibold text-white">You’re all caught up</p>
                    <p className="mt-1 text-xs text-zinc-500">Likes and comments on your posts will show up here.</p>
                  </div>
                )}
                {visibleFollowRequests.map((request) => (
                  <div key={`follow-${request.follower_id}`} className="flex items-center gap-3 border-b border-zinc-900 px-4 py-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-sm font-bold text-white">
                      <AvatarImage src={request.profile?.avatar_url} initial={(request.profile?.username || 'M').slice(0, 1).toUpperCase()} />
                    </span>
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-[13px] text-zinc-200"><span className="font-bold text-white">@{request.profile?.username || request.profile?.full_name || 'Member'}</span> requested to follow you.</p>
                      <time className="text-[10px] text-zinc-500">{formatRelativeTimestamp(request.created_at)}</time>
                    </div>
                    <button disabled={followRequestBusyId === request.follower_id} onClick={() => void respondToFollowRequest(request, true)} className="rounded-lg bg-sky-500 px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50">Approve</button>
                    <button disabled={followRequestBusyId === request.follower_id} onClick={() => void respondToFollowRequest(request, false)} className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50">Decline</button>
                  </div>
                ))}
                {!notificationLoading && visibleNotifications.map((notification) => (
                  <div key={notification.id} className={`flex items-center gap-3 border-b border-zinc-900 px-4 py-3 ${notification.is_read ? '' : 'bg-white/[0.035]'}`}>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-sm font-bold text-white">
                      <AvatarImage src={notification.actor_avatar} initial={(notification.actor_username || 'M').slice(0, 1).toUpperCase()} />
                    </span>
                    <p className="min-w-0 flex-1 text-left text-[13px] leading-snug text-zinc-200">
                      <span className="font-bold text-white">@{notification.actor_username}</span>{' '}{notification.text}
                      <time className="ml-2 whitespace-nowrap text-[10px] text-zinc-500">{formatRelativeTimestamp(notification.created_at)}</time>
                    </p>
                    {!notification.is_read && <span aria-label="Unread" className="h-2 w-2 shrink-0 rounded-full bg-sky-400" />}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {selectedProfileId && (
          <div className="fixed inset-0 z-[90] bg-black">
            <Suspense fallback={TAB_FALLBACK}>
              <PublicProfileSection
                key={selectedProfileId}
                profileId={selectedProfileId}
                currentUser={currentUser}
                viewerProfile={privacyProfile}
                supabase={supabase}
                onClose={() => setSelectedProfileId('')}
                onMessage={(recipientId) => {
                  setJourneyTripId('');
                  setDirectMessageTargetId(recipientId);
                  setMessageMode('direct');
                  setSelectedProfileId('');
                  setTab('message');
                }}
              />
            </Suspense>
          </div>
        )}

        {activeStory && (
          <div className="absolute inset-0 z-[80] flex flex-col bg-black">
            <div className="absolute inset-0 overflow-hidden">
              {activeStory.image && (activeStory.media_edits?.shared_media_type === 'video'
                ? <video src={activeStory.image} autoPlay playsInline muted className="h-full w-full object-cover" />
                : <img src={activeStory.image} alt="" decoding="async" className="h-full w-full object-cover" />)}
              <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/65" />
            </div>
            <div className="relative z-10 flex h-full flex-col px-3 pb-5 pt-4" style={{ paddingTop: 'max(1rem, var(--cp-safe-top))', paddingBottom: 'max(1.25rem, var(--cp-safe-bottom))' }}>
              <div className="flex gap-1">
                {storyItems.map((story, index) => (
                  <span key={story.id} className="h-[2px] flex-1 overflow-hidden rounded-full bg-white/40">
                    <span className={`block h-full bg-white ${index < storyViewerIndex ? 'w-full' : index === storyViewerIndex ? 'story-progress-current' : 'w-0'}`} />
                  </span>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-sm font-bold text-white">
                    <AvatarImage src={activeStory.avatar_url} initial={(activeStory.username || 'M').slice(0, 1).toUpperCase()} />
                  </span>
                  <span className="text-sm font-bold text-white">{activeStory.isOwn ? 'Your story' : activeStory.username}</span>
                  {activeStory.created_at && <span className="text-xs text-white/70">{new Date(activeStory.created_at).toLocaleDateString()}</span>}
                </div>
                <button aria-label="Close story" onClick={() => setStoryViewerIndex(null)} className="p-1 text-white"><X size={24} /></button>
              </div>
              {activeStory.music_title && <div className="mt-2 flex items-center gap-1 overflow-hidden text-[11px] text-white/90"><Music2 size={13} className="shrink-0" /><span className="reel-marquee whitespace-nowrap">{activeStory.music_title}{activeStory.music_artist ? ` · ${activeStory.music_artist}` : ''}</span></div>}
              {activeStory.music_preview_url && <MusicSegmentPlayer
                src={activeStory.music_preview_url}
                title={activeStory.music_title}
                artist={activeStory.music_artist}
                startSec={activeStory.music_start_sec}
                duration={activeStory.music_duration}
                volume={activeStory.media_edits?.musicVolume ?? 100}
                autoPlay
                className="absolute bottom-28 right-4 z-20"
              />}
              <div className="flex-1" onClick={advanceStory} />
              <div className="flex items-center justify-between gap-2 pb-3">
                {['❤️', '🔥', '😂', '👏'].map((emoji) => (
                  <button key={emoji} disabled={activeStory.isOwn} onClick={() => sendStoryReaction(emoji)} className="rounded-full bg-black/25 px-2 py-1 text-2xl transition active:scale-125 disabled:opacity-40">{emoji}</button>
                ))}
              </div>
              <form onSubmit={(event) => { event.preventDefault(); sendStoryReply(); }} className="flex items-center gap-2">
                <input value={storyReply} maxLength={500} onChange={(event) => setStoryReply(event.target.value)} placeholder="Reply to story..." disabled={activeStory.isOwn} className="h-11 min-w-0 flex-1 rounded-full border border-white/60 bg-black/20 px-4 text-sm text-white placeholder:text-white/80 outline-none disabled:opacity-50" />
                <button aria-label="Send story reply" type="submit" disabled={storyReplyBusy || activeStory.isOwn || !storyReply.trim()} className="p-2 text-white disabled:opacity-40"><Send size={21} /></button>
              </form>
            </div>
          </div>
        )}

        {commentPost && (
          <div className="absolute inset-0 z-[75] flex items-end bg-black/60" onClick={() => setCommentPostId(null)}>
            <section aria-label="Comments" className="flex max-h-[78%] w-full flex-col rounded-t-2xl bg-[#17191f] pb-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }} onClick={(event) => event.stopPropagation()}>
              <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-zinc-600" />
              <header className="flex items-center justify-center border-b border-zinc-800 px-4 py-4">
                <h2 className="m-0 text-sm font-bold text-white">Comments</h2>
                <button aria-label="Close comments" onClick={() => setCommentPostId(null)} className="absolute right-4 text-zinc-400"><X size={18} /></button>
              </header>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
                {commentLoading && <p className="text-center text-sm text-zinc-500">Loading comments…</p>}
                {!commentLoading && commentError && <p role="alert" className="text-center text-sm text-rose-300">{commentError}</p>}
                {!commentLoading && !commentError && comments.length === 0 && <p className="text-center text-sm text-zinc-500">No comments yet.</p>}
                {!commentLoading && !commentError && comments.map((comment) => (
                  <div key={comment.id} className="flex gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-[11px] font-bold text-white">
                      <AvatarImage src={comment.avatar_url} initial={(comment.username || 'M').slice(0, 1).toUpperCase()} />
                    </span>
                    <p className="text-left text-[13px] leading-relaxed text-zinc-300">
                      <span className="font-bold text-white">{comment.username}</span>
                      <time className="ml-1.5 text-[10px] text-zinc-500">{formatRelativeTimestamp(comment.created_at)}</time>
                      <span className="ml-1.5">{comment.body}</span>
                    </p>
                  </div>
                ))}
              </div>
              <form onSubmit={(event) => { event.preventDefault(); submitComment(); }} className="flex items-center gap-2 border-t border-zinc-800 px-3 pt-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-[11px] font-bold text-white">
                  <AvatarImage src={resolvedAvatarUrl} initial={initial} alt="Your avatar" />
                </span>
                <input value={commentDraft} maxLength={2000} onChange={(event) => setCommentDraft(event.target.value)} placeholder="Add a comment..." className="h-10 min-w-0 flex-1 bg-transparent text-left text-sm text-white placeholder:text-zinc-500 outline-none" />
                <button type="submit" disabled={!commentDraft.trim() || commentLoading} className="text-sm font-bold text-sky-400 disabled:opacity-40">Post</button>
              </form>
            </section>
          </div>
        )}

        {(sharePost || shareReel) && (
          <div className="absolute inset-0 z-[75] flex items-end bg-black/60" onClick={() => { setSharePostId(null); setShareReel(null); }}>
            <section aria-label="Share post" className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-[#17191f] pb-4" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }} onClick={(event) => event.stopPropagation()}>
              <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-zinc-600" />
              <header className="flex items-center justify-between px-4 py-4">
                <h2 className="m-0 text-base font-bold text-white">Send {shareReel ? 'Reel' : 'post'} to Pal in DM</h2>
                <button aria-label="Close share sheet" onClick={() => { setSharePostId(null); setShareReel(null); }} className="text-zinc-400"><X size={19} /></button>
              </header>
              <p className="px-4 pb-3 text-xs text-zinc-500">Send privately or share this {shareReel ? 'Reel' : 'post'} outside Caspian Pal.</p>
              <label className="mx-4 mb-3 flex h-10 shrink-0 items-center gap-2 rounded-xl border border-zinc-700 bg-black/20 px-3 text-zinc-400">
                <Search size={16} />
                <input value={shareSearch} onChange={(event) => setShareSearch(event.target.value)} placeholder="Search friends" aria-label="Search share contacts" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500" />
                {shareSearch && <button type="button" aria-label="Clear search" onClick={() => setShareSearch('')} className="text-zinc-400"><X size={15} /></button>}
              </label>
              <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-4 pb-3">
                {shareLoading && <p className="py-8 text-center text-sm text-zinc-500">Loading recent chats and pals…</p>}
                {!shareLoading && matchingShareProfiles.length === 0 && (
                  <p className="py-8 text-center text-sm text-zinc-500">
                    {shareProfiles.length ? 'No pals match your search.' : 'No recent chats or followed pals yet.'}
                  </p>
                )}
                {!shareLoading && shareRecentProfiles.length > 0 && (
                  <>
                    <h3 className="mb-3 text-xs font-semibold text-zinc-400">Recent chats</h3>
                    <div className="grid grid-cols-3 gap-x-3 gap-y-4">{shareRecentProfiles.map(renderShareContact)}</div>
                  </>
                )}
                {!shareLoading && shareOtherProfiles.length > 0 && (
                  <>
                    <h3 className="mb-3 mt-5 text-xs font-semibold text-zinc-400">Pals</h3>
                    <div className="grid grid-cols-3 gap-x-3 gap-y-4">{shareOtherProfiles.map(renderShareContact)}</div>
                  </>
                )}
              </div>
              {shareSending && <p className="px-4 text-xs text-zinc-500">Sending post…</p>}
              <div className="native-scrollbar-hidden flex shrink-0 gap-4 overflow-x-auto border-t border-zinc-800 px-4 pt-3">
                <button type="button" disabled={Boolean(shareActionBusy)} onClick={() => void shareToStory()} className="w-[62px] shrink-0 text-center disabled:opacity-50">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-sky-600 text-white"><Plus size={22} /></span>
                  <span className="mt-1 block text-[10px] text-zinc-300">{shareActionBusy === 'story' ? 'Adding…' : 'Add to Story'}</span>
                </button>
                <button type="button" onClick={shareToWhatsApp} className="w-[62px] shrink-0 text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white"><MessageCircle size={21} /></span>
                  <span className="mt-1 block text-[10px] text-zinc-300">WhatsApp</span>
                </button>
                <button type="button" onClick={() => void shareExternally()} className="w-[62px] shrink-0 text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 via-pink-500 to-purple-600 text-white"><Camera size={21} /></span>
                  <span className="mt-1 block text-[10px] text-zinc-300">Instagram / Share</span>
                </button>
                <button type="button" onClick={() => void shareToSnapchat()} className="w-[62px] shrink-0 text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-yellow-300 text-xl text-black">👻</span>
                  <span className="mt-1 block text-[10px] text-zinc-300">Snapchat</span>
                </button>
                <button type="button" onClick={() => void copyShareLink()} className="w-[62px] shrink-0 text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-zinc-700 text-white">{shareCopied ? <Check size={21} /> : <Copy size={20} />}</span>
                  <span className="mt-1 block text-[10px] text-zinc-300">{shareCopied ? 'Copied ✓' : 'Copy Link'}</span>
                </button>
                <button type="button" disabled={Boolean(shareActionBusy)} onClick={() => void downloadShareItem()} className="w-[62px] shrink-0 text-center disabled:opacity-50">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-zinc-700 text-white"><Download size={20} /></span>
                  <span className="mt-1 block text-[10px] text-zinc-300">{shareActionBusy === 'download' ? 'Saving…' : 'Download'}</span>
                </button>
              </div>
            </section>
          </div>
        )}

        {/* CREATE (+) CHOOSER */}
        {createChooserOpen && (
          <div className="absolute inset-0 z-[60] flex items-end bg-black/70" onClick={() => setCreateChooserOpen(false)}>
            <section
              aria-label="Create"
              className="w-full space-y-2 rounded-t-3xl border-t border-[#242B38] bg-[#0B0E14] p-5"
              style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-[#242B38]" />
              <header className="mb-1 flex items-center justify-between">
                <h2 className="m-0 text-lg font-bold text-[#F3F4F6]">Create</h2>
                <button aria-label="Close" onClick={() => setCreateChooserOpen(false)} className="text-[#9CA3AF]"><X size={20} /></button>
              </header>
              {[
                [Route, 'Create a Trip', 'Post your plan and find travel companions', openCreateTrip, true],
                [Film, 'Upload Travel Reel', 'Show the place, the budget and the vibe', openReelStudio, false],
                [ImagePlus, 'Share a Post', 'Photos and moments from your travels', () => { setCreateChooserOpen(false); openPostComposer(); }, false]
              ].map(([Icon, title, description, action, primary]) => (
                <button
                  key={title}
                  onClick={action}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.99] ${primary ? 'border-[#F59E0B]/50 bg-[#F59E0B]/10' : 'border-[#242B38] bg-[#141821]'}`}
                >
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${primary ? 'bg-[#F59E0B] text-[#0B0E14]' : 'bg-[#242B38] text-[#F3F4F6]'}`}><Icon size={21} /></span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-[#F3F4F6]">{title}</span>
                    <span className="block text-xs text-[#9CA3AF]">{description}</span>
                  </span>
                </button>
              ))}
            </section>
          </div>
        )}

        {createTripOpen && currentUser && (
          <Suspense fallback={null}>
            <CreateTripSheet
              currentUser={currentUser}
              supabase={supabase}
              travellerProfile={travellerProfile}
              onClose={() => setCreateTripOpen(false)}
              onCreated={() => {
                setTripsReloadKey((key) => key + 1);
                setTab('trips');
              }}
              onOpenTracker={(tripId) => setJourneyTripId(tripId)}
            />
          </Suspense>
        )}

        {journeyTripId && currentUser && (
          <Suspense fallback={<div className="absolute inset-0 z-[88] flex items-center justify-center bg-[#0B0E14] text-xs text-[#9CA3AF]">Loading journey…</div>}>
            <JourneyTracker
              key={journeyTripId}
              tripId={journeyTripId}
              currentUser={currentUser}
              supabase={supabase}
              onClose={() => setJourneyTripId('')}
              onOpenTripChat={openTripChat}
              onOpenProfile={setSelectedProfileId}
              onTripChanged={() => setTripsReloadKey((key) => key + 1)}
            />
          </Suspense>
        )}

        {screen === 'dashboard' && onboardingProfile && currentUser && (
          <Suspense fallback={<div className="absolute inset-0 z-[95] bg-[#0B0E14]" />}>
            <TravelOnboarding
              currentUser={currentUser}
              supabase={supabase}
              initialProfile={onboardingProfile}
              onComplete={finishOnboarding}
              onSignOut={logout}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}