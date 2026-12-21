import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, Archive, ArrowLeft, BadgeCheck, Bookmark, Bug, Camera, Check, ChevronDown, ChevronLeft,
  ChevronRight, CirclePlus, Clock3, Copy, Download, Eye, EyeOff, ExternalLink, FileText, Film, Flag, Grid3X3,
  Heart, ImagePlus, LifeBuoy, Lock, LogOut, Luggage, Mail, MapPin, Menu, MessageCircle, Music2, Phone, Pin, Plus,
  QrCode, RefreshCw, Repeat2, Route, Scale, Search, Settings, Share2, Shield, ShieldAlert, ShieldCheck, Tag, Trash2, Users, X
} from 'lucide-react';
import QRCode from 'qrcode';
import { supabase as defaultSupabase } from './supabase';
import { prepareMediaForUpload } from './mediaUploadUtils';
import {
  TRAVEL_INTERESTS, TRIP_COLUMNS, TRIP_STAGES, formatDateRange, isMissingSchemaError, stageIndex, tripTiming
} from './tripUtils';
import { ChipToggleGroup, EmptyState, GridSkeleton, ListRowSkeleton, PlacesInput, ProfileSkeleton, Skeleton, SkeletonGroup, StatusPill, TagList, TripCodeBadge, VerifiedBadge } from './travelUi';
import { FEATURES } from './featureFlags';
import { PHONE_PATTERN, cleanPhone, fetchSafetySettings, saveSafetySettings } from './safetyApi';
import { errorReason, isNetworkError, userError } from './userMessages';
import useNow from './useNow';

const MEDIA_BUCKET = 'social-media';
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const PROFILE_TAB_TARGETS = ['reels', 'trips', 'journeys', 'posts'];
const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
const MAX_HIGHLIGHT_COVER_BYTES = 10 * 1024 * 1024;
const DEFAULT_PRIVACY_SETTINGS = {
  account_suggestions: true,
  show_activity_status: true,
  read_receipts: true,
  hide_like_counts: false,
  allow_remix: true,
  allow_story_sharing: true,
  allow_downloads: true,
  who_can_message: 'everyone',
  who_can_call: 'everyone',
  limit_interactions: false,
  limit_interactions_until: null,
  activity_feed: true,
  feed_topics: [],
  daily_usage_reminder: 'off',
  notifications: {
    paused: false,
    likes: true,
    comments: true,
    new_followers: true,
    direct_messages: true,
    trip_requests: true,
    journey_updates: true
  },
  trips_private: false,
  trip_requests_from: 'everyone',
  tagging: 'everyone',
  manual_tag_approval: false,
  who_can_comment: 'everyone',
  hide_story_from: []
};

const PRIVACY_POLICY_URL = 'https://caspianpal.me/privacy.html';
// No separate terms page is hosted yet; the sign-in screen's "Terms & Privacy Policy" link
// points at the same document. Swap this URL once a dedicated terms page is live.
const TERMS_OF_SERVICE_URL = PRIVACY_POLICY_URL;

// Settings & Privacy, organised into sections. Rows are either a page to open,
// an inline toggle/select, or an action. Less-used options live under "More settings".
const SETTINGS_GROUPS = [
  {
    title: 'Account',
    rows: [
      { page: 'personal-details', title: 'Name, username & bio', description: 'How travellers see you on Caspian', icon: Users },
      { action: 'photo', title: 'Profile photo', description: 'Change the photo on your profile', icon: Camera },
      { kind: 'google', title: 'Google account', icon: Mail }
    ]
  },
  {
    title: 'Privacy',
    rows: [
      { kind: 'toggle', key: 'is_private', title: 'Private profile', description: 'Only approved followers can see your posts, Reels and stories.', icon: Lock },
      { kind: 'toggle', key: 'trips_private', title: 'Private trips', description: 'Hide your trip count and companion rating from other travellers.', icon: Route },
      { kind: 'toggle', key: 'location_sharing', store: 'safety', title: 'Location sharing', description: 'Off by default. Caspian never tracks your live location. If a trip feature uses location later, it will only reach your trip companions while this is on.', icon: MapPin },
      { kind: 'toggle', key: 'show_activity_status', title: 'Last seen', description: 'Let people you chat with see when you were last active.', icon: Eye },
      { kind: 'select', key: 'who_can_message', title: 'Who can message me', icon: MessageCircle, options: [['everyone', 'Everyone'], ['people_you_follow', 'People you follow'], ['no_one', 'No one']] },
      { kind: 'select', key: 'trip_requests_from', title: 'Who can send trip join requests', icon: Luggage, options: [['everyone', 'Everyone'], ['verified', 'Verified members only']] }
    ]
  },
  {
    title: 'Safety & Trust',
    rows: [
      { page: 'blocked', title: 'Blocked users', description: 'Review and unblock accounts', icon: Shield },
      { page: 'report-history', title: 'Report history', description: 'Reports you have sent and their status', icon: Flag },
      { page: 'verification', title: 'Free safety verification', description: 'Request the verified badge travellers trust', icon: BadgeCheck },
      { page: 'emergency-contact', title: 'Emergency contact', description: 'Private to you. Used by Safety check-in.', icon: Phone },
      { kind: 'toggle', key: 'safety_checkin', store: 'safety', title: 'Safety check-in', description: 'During an active trip, Home asks once a day if you are okay, with one tap to call your emergency contact.', icon: ShieldCheck }
    ]
  },
  {
    title: 'Notifications',
    rows: [
      { kind: 'toggle', key: 'trip_requests', store: 'notifications', title: 'Trip requests', description: 'Join requests for trips you host', icon: Luggage },
      { kind: 'toggle', key: 'new_followers', store: 'notifications', title: 'New followers', icon: Users },
      { kind: 'toggle', key: 'likes', store: 'notifications', title: 'Likes', icon: Heart },
      { kind: 'toggle', key: 'comments', store: 'notifications', title: 'Comments', icon: MessageCircle },
      { kind: 'toggle', key: 'direct_messages', store: 'notifications', title: 'Messages', icon: MessageCircle },
      { kind: 'toggle', key: 'journey_updates', store: 'notifications', title: 'Journey updates', description: 'When a host moves a trip you are on to the next stage', icon: Route }
    ]
  },
  {
    title: 'Content & Data',
    rows: [
      { page: 'saved', title: 'Saved Reels & Trips', description: 'Everything you bookmarked', icon: Bookmark },
      { page: 'export-data', title: 'Download data', description: 'Export a JSON copy of your account data', icon: Download },
      { page: 'delete-account', title: 'Delete account', description: 'Permanently remove your Caspian account', icon: Trash2, danger: true }
    ]
  },
  // `info` rows open the app's Help or Contact screen (with `topic` preselected);
  // `href` rows open a hosted page in the browser.
  {
    title: 'Support and feedback',
    rows: [
      { info: 'contact', topic: 'Bug or problem', title: 'Bugs and suggestions', description: 'Report a problem or share an idea', icon: Bug },
      { info: 'contact', topic: 'Safety concern', title: 'Safety and privacy', description: 'Tell our team about a safety or privacy concern', icon: ShieldAlert },
      { info: 'help', title: 'Help Centre', description: 'Answers to common questions', icon: LifeBuoy }
    ]
  },
  {
    title: 'More information',
    rows: [
      { href: PRIVACY_POLICY_URL, title: 'Privacy Policy', description: 'How Caspian collects and protects your data', icon: Lock },
      { href: TERMS_OF_SERVICE_URL, title: 'Terms of Service', description: 'The rules for using Caspian', icon: FileText },
      { page: 'privacy-center', title: 'Other legal', description: 'Child safety and community guidelines', icon: Scale },
      { info: 'help', title: 'Safety Centre', description: 'Travel safety tips and how to report', icon: ShieldCheck }
    ]
  }
];

const MORE_SETTINGS_ROWS = [
  { page: 'security', title: 'Devices & sessions', description: 'Sign out of other devices', icon: Shield },
  { page: 'messages-replies', title: 'Messages & read receipts', description: 'Read receipts and message controls', icon: MessageCircle },
  { page: 'archive', title: 'Archive', description: 'Archived posts and expired stories', icon: Archive },
  { page: 'activity', title: 'Your activity', description: 'Likes, comments and daily screen time', icon: Activity },
  { page: 'time-management', title: 'Time management', description: 'Set a daily usage reminder', icon: Clock3 },
  { page: 'close-friends', title: 'Close Friends', description: 'Who sees close-friends stories', icon: Users },
  { page: 'story-location', title: 'Story visibility', description: 'Hide your stories from selected followers', icon: EyeOff },
  { page: 'friends-activity', title: 'Activity sharing', description: 'Activity notifications and suggestions', icon: Activity },
  { page: 'tags-mentions', title: 'Tags and mentions', description: 'Who can tag or mention you', icon: Tag },
  { page: 'comments', title: 'Comments', description: 'Who can comment on your posts', icon: MessageCircle },
  { page: 'sharing-reuse', title: 'Sharing and reuse', description: 'Remix, story resharing and downloads', icon: Repeat2 },
  { page: 'restricted', title: 'Restricted accounts', description: 'People whose comments are limited', icon: Shield },
  { page: 'hidden-words', title: 'Hidden words', description: 'Filter comments and message requests', icon: EyeOff },
  { page: 'limit-interactions', title: 'Limit interactions', description: 'Temporarily limit comments and messages', icon: Shield },
  { page: 'favorites', title: 'Favorites', description: 'Prioritise accounts you care about', icon: Heart },
  { page: 'muted', title: 'Muted accounts', description: 'Hide posts without unfollowing', icon: EyeOff },
  { page: 'content-preferences', title: 'Content preferences', description: 'Topics used for Home recommendations', icon: Settings },
  { page: 'count-privacy', title: 'Like and view counts', description: 'Hide engagement totals', icon: Eye },
  { page: 'privacy-center', title: 'Privacy Center', description: 'Policies and account status', icon: BadgeCheck }
];

const SETTINGS_PAGE_TITLES = Object.fromEntries(
  [...SETTINGS_GROUPS.flatMap((group) => group.rows), ...MORE_SETTINGS_ROWS]
    .filter((row) => row.page)
    .map((row) => [row.page, row.title])
);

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
    <span className={`${size} ${ring ? 'cp-grad-blue p-[2px]' : 'bg-zinc-800'} inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}>
      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-sm font-semibold text-white">
        {profile?.avatar_url
          ? <img src={profile.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          : username.slice(0, 1).toUpperCase()}
      </span>
    </span>
  );
};

const SettingSwitch = ({ title, description = '', checked, disabled = false, onChange, icon: Icon = null }) => (
  <button type="button" role="switch" disabled={disabled} onClick={onChange} aria-checked={Boolean(checked)} className="flex w-full items-center justify-between gap-4 py-3 text-left disabled:opacity-50">
    <span className="flex min-w-0 items-start gap-3">
      {Icon && <Icon size={18} className="mt-0.5 shrink-0 text-[#9CA3AF]" />}
      <span className="min-w-0"><span className="block text-sm font-semibold">{title}</span>{description && <span className="mt-1 block text-xs text-[#8A8A8A]">{description}</span>}</span>
    </span>
    <span className={`h-6 w-11 shrink-0 rounded-full p-1 transition-colors ${checked ? 'bg-[#2563EB]' : 'bg-zinc-700'}`}><span className={`block h-4 w-4 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : ''}`} /></span>
  </button>
);

// The fallback says what failed; a reason is added only when it helps (offline, or the app's own message).
const formatError = (error, fallback) => {
  const reason = errorReason(error);
  return reason === 'Please try again.' ? fallback : `${fallback} ${reason}`;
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
  onCreateStory = null,
  onOpenOwnStory = null,
  onProfileUpdated = null,
  onPrivacyUpdated = null,
  onOpenJourney = null,
  onOpenTrip = null,
  onOpenTrips = null,
  onCreateTrip = null,
  onOpenProfile = null,
  onSafetySettingsChanged = null,
  onOpenInfoPage = null,
  openRequest = null,
  refreshToken = 0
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
  // Reposts and tagged posts are still cached for other screens; the profile grid shows travel tabs.
  const [, setReposts] = useState(initialCache?.reposts ?? []);
  const [, setTaggedPosts] = useState(initialCache?.taggedPosts ?? []);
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
  const now = useNow(60_000, controlPanel === 'setting-detail' || controlPanel === 'activity');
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
  const [settingsPage, setSettingsPage] = useState('');
  const [settingsReturnPanel, setSettingsReturnPanel] = useState(false);
  const [accountDisplayNameDraft, setAccountDisplayNameDraft] = useState('');
  const [accountBioDraft, setAccountBioDraft] = useState('');
  const [accountUsernameDraft, setAccountUsernameDraft] = useState('');
  const [accountDetailsBusy, setAccountDetailsBusy] = useState(false);
  const [exportingData, setExportingData] = useState(false);
  const [deleteAccountText, setDeleteAccountText] = useState('');
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [tripCount, setTripCount] = useState(null);
  const [safetySettings, setSafetySettings] = useState(null);
  const [safetyState, setSafetyState] = useState('idle');
  const [safetyBusy, setSafetyBusy] = useState(false);
  const [emergencyNameDraft, setEmergencyNameDraft] = useState('');
  const [emergencyPhoneDraft, setEmergencyPhoneDraft] = useState('');
  const [reportHistory, setReportHistory] = useState([]);
  const [reportHistoryState, setReportHistoryState] = useState('idle');
  const [verificationRequests, setVerificationRequests] = useState([]);
  const [verificationState, setVerificationState] = useState('idle');
  const [verificationNote, setVerificationNote] = useState('');
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [savedTrips, setSavedTrips] = useState([]);
  const [savedTripsState, setSavedTripsState] = useState('idle');
  const [activityTab, setActivityTab] = useState('likes');
  const [favoriteIds, setFavoriteIds] = useState([]);
  const [favoriteBusyId, setFavoriteBusyId] = useState('');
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
        db.from('post_tags').select('post_id,created_at').eq('tagged_user_id', userId).order('created_at', { ascending: false }).limit(300),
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
      const nextTaggedPosts = tagRows.map((row) => postMap.get(row.post_id)).filter(Boolean);
      const nextSavedItems = savedRows.map((row) => {
        const content = row.post_id ? postMap.get(row.post_id) : reelMap.get(row.reel_id);
        return content ? { ...content, saved_at: row.created_at, saved_kind: row.post_id ? 'post' : 'reel' } : null;
      }).filter(Boolean);
      const nextArchivedPosts = archivedRows.map((row) => ({
        ...row,
        post: postMap.get(row.post_id)
      })).filter((row) => row.post);
      const nextFollowerRows = followerRowsRaw.map((row) => profileMap.get(row.follower_id)).filter(Boolean);
      const nextFollowingRows = followingRowsRaw.map((row) => profileMap.get(row.following_id)).filter(Boolean);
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
      setHiddenWordsDraft((currentProfile?.hidden_words || []).join('\n'));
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
      if (field === 'close_friends') {
        const relationResult = hasId
          ? await db.from('close_friends').delete().eq('user_id', userId).eq('close_friend_id', targetId)
          : await db.from('close_friends').upsert({ user_id: userId, close_friend_id: targetId }, { onConflict: 'user_id,close_friend_id' });
        if (relationResult.error) {
          await savePrivacyPatch({ [field]: currentIds });
          throw relationResult.error;
        }
      }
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
  }, [db, discoverPeople, peopleManagerMode, privacyBusy, profile, savePrivacyPatch, setMessage, userId]);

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

  const toggleLimitInteractions = useCallback(async () => {
    if (privacyBusy) return;
    const currentSettings = { ...DEFAULT_PRIVACY_SETTINGS, ...(profile?.privacy_settings || {}) };
    const active = Boolean(currentSettings.limit_interactions)
      && (!currentSettings.limit_interactions_until
        || new Date(currentSettings.limit_interactions_until).getTime() > Date.now());
    const nextActive = !active;
    setPrivacyBusy(true);
    try {
      await savePrivacyPatch({
        privacy_settings: {
          ...currentSettings,
          limit_interactions: nextActive,
          limit_interactions_until: nextActive
            ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
            : null
        }
      });
      setMessage(nextActive ? 'Interactions are limited for the next 24 hours.' : 'Interaction limits are off.');
    } catch (limitError) {
      setMessage(formatError(limitError, 'Could not update interaction limits.'), true);
    } finally {
      setPrivacyBusy(false);
    }
  }, [privacyBusy, profile?.privacy_settings, savePrivacyPatch, setMessage]);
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
    if (peopleManagerMode === 'favorites') {
      setFavoriteBusyId(member.id);
      const isFavorite = favoriteIds.includes(member.id);
      try {
        const result = isFavorite
          ? await db.from('user_favorites').delete().eq('user_id', userId).eq('favorite_id', member.id)
          : await db.from('user_favorites').insert({ user_id: userId, favorite_id: member.id });
        if (result.error) throw result.error;
        setFavoriteIds((ids) => isFavorite ? ids.filter((id) => id !== member.id) : [...ids, member.id]);
        setManagerList((rows) => isFavorite ? rows.filter((row) => row.id !== member.id) : [...rows, member]);
        setMessage(isFavorite ? 'Account removed from Favorites.' : 'Account added to Favorites.');
      } catch (favoriteError) {
        setMessage(formatError(favoriteError, 'Could not update Favorites.'), true);
      } finally {
        setFavoriteBusyId('');
      }
      return;
    }
    const field = peopleManagerMode === 'muted' ? 'muted_users' : 'restricted_users';
    await toggleProfileId(field, member.id);
  }, [db, favoriteIds, peopleManagerMode, setMessage, toggleBlocked, toggleProfileId, userId]);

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

  const saveAccountDetails = useCallback(async (event) => {
    event?.preventDefault();
    if (!userId || accountDetailsBusy) return;
    const usernameValue = accountUsernameDraft.trim().replace(/^@/, '').toLowerCase();
    const fullName = accountDisplayNameDraft.trim().slice(0, 100);
    const bio = accountBioDraft.trim().slice(0, 150);
    if (!/^[a-z0-9._]{3,30}$/.test(usernameValue)) {
      setMessage('Username must be 3–30 characters using letters, numbers, periods, or underscores.', true);
      return;
    }
    setAccountDetailsBusy(true);
    try {
      const { data: duplicate, error: usernameError } = await db.from('profiles')
        .select('id').eq('username', usernameValue).neq('id', userId).limit(1).maybeSingle();
      if (usernameError) throw usernameError;
      if (duplicate) throw new Error('That username is already taken.');
      const { data, error: profileError } = await db.from('profiles')
        .update({ username: usernameValue, full_name: fullName || null, bio: bio || null })
        .eq('id', userId).select('*').single();
      if (profileError) throw profileError;
      setProfile(data);
      if (typeof onPrivacyUpdated === 'function') onPrivacyUpdated(data);
      if (typeof onProfileUpdated === 'function') {
        onProfileUpdated({ username: data.username, name: data.full_name, full_name: data.full_name });
      }
      setMessage('Account details updated.');
    } catch (saveError) {
      setMessage(formatError(saveError, 'Could not save personal details.'), true);
    } finally {
      setAccountDetailsBusy(false);
    }
  }, [accountBioDraft, accountDetailsBusy, accountDisplayNameDraft, accountUsernameDraft, db, onPrivacyUpdated, onProfileUpdated, setMessage, userId]);

  const exportAccountData = useCallback(async () => {
    if (!userId || exportingData) return;
    setExportingData(true);
    try {
      const fetchAll = async (table, ownerField = 'user_id') => {
        const rows = [];
        for (let offset = 0; ; offset += 1000) {
          const { data, error: queryError } = await db.from(table).select('*')
            .eq(ownerField, userId).range(offset, offset + 999);
          if (queryError) throw queryError;
          rows.push(...(data || []));
          if (!data || data.length < 1000) return rows;
        }
      };
      // Travel tables may not exist yet on older databases, so they are optional in the export.
      const fetchOptional = async (table, ownerField = 'user_id') => {
        try {
          return await fetchAll(table, ownerField);
        } catch (optionalError) {
          if (isMissingSchemaError(optionalError)) return [];
          throw optionalError;
        }
      };
      const [profileResult, postsData, reelsData, postComments, reelComments, hostedTrips, tripMemberships, tripRequests, savedTripRows, reportRows, safetyRows] = await Promise.all([
        db.from('profiles').select('*').eq('id', userId).single(),
        fetchAll('posts'),
        fetchAll('reels'),
        fetchAll('post_comments'),
        fetchAll('reel_comments'),
        fetchOptional('trips', 'creator_id'),
        fetchOptional('trip_members'),
        fetchOptional('trip_requests', 'requester_id'),
        fetchOptional('saved_trips'),
        fetchOptional('user_reports', 'reporter_id'),
        fetchOptional('user_safety_settings')
      ]);
      if (profileResult.error) throw profileResult.error;
      const backup = {
        exported_at: new Date().toISOString(),
        account: profileResult.data,
        posts: postsData,
        reels: reelsData,
        comments: { posts: postComments, reels: reelComments },
        trips: { hosted: hostedTrips, memberships: tripMemberships, join_requests: tripRequests, saved: savedTripRows },
        safety: { reports_sent: reportRows, settings: safetyRows }
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `caspian-pal-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Your data has been downloaded.');
    } catch (exportError) {
      setMessage(formatError(exportError, 'Could not export your information.'), true);
    } finally {
      setExportingData(false);
    }
  }, [db, exportingData, setMessage, userId]);

  const deleteAccount = useCallback(async () => {
    if (deleteAccountText.trim() !== 'DELETE' || deleteAccountBusy) return;
    setDeleteAccountBusy(true);
    try {
      const { error: deleteError } = await db.functions.invoke('delete-account', {
        body: { confirmation: 'DELETE' }
      });
      if (deleteError) throw deleteError;
      if (typeof onSignOut === 'function') await onSignOut();
      else {
        const { error: signOutError } = await db.auth.signOut({ scope: 'local' });
        if (signOutError) {
          console.error('Sign-out after account deletion failed:', signOutError.message);
          setMessage('Your account was deleted, but this device could not sign out. Close and reopen the app.', true);
        }
      }
    } catch (deleteError) {
      console.error('Account deletion error:', deleteError?.message || deleteError);
      setMessage(isNetworkError(deleteError)
        ? userError('Could not delete your account.', deleteError)
        : formatError(deleteError, 'Account deletion is unavailable. Please contact support.'), true);
    } finally {
      setDeleteAccountBusy(false);
    }
  }, [db, deleteAccountBusy, deleteAccountText, onSignOut, setMessage]);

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

  // ---- Safety & Trust (owner-only rows from the travel safety migration) ----
  const loadSafetySettings = useCallback(async () => {
    if (!userId || !db) return null;
    setSafetyState((state) => (state === 'ready' ? state : 'loading'));
    const { data, error: loadError } = await fetchSafetySettings(db, userId);
    if (!mountedRef.current) return null;
    if (loadError) {
      setSafetyState(isMissingSchemaError(loadError) ? 'missing' : 'error');
      return null;
    }
    setSafetySettings(data);
    setEmergencyNameDraft(data.emergency_contact_name || '');
    setEmergencyPhoneDraft(data.emergency_contact_phone || '');
    setSafetyState('ready');
    return data;
  }, [db, userId]);

  const saveSafetyPatch = useCallback(async (patch, successMessage = 'Safety setting updated.') => {
    if (!userId || safetyBusy) return false;
    if (safetyState === 'missing') {
      setMessage('Safety settings need the latest database update first.', true);
      return false;
    }
    setSafetyBusy(true);
    try {
      const { data, error: saveError } = await saveSafetySettings(db, userId, patch);
      if (saveError) throw saveError;
      setSafetySettings(data);
      setEmergencyNameDraft(data.emergency_contact_name || '');
      setEmergencyPhoneDraft(data.emergency_contact_phone || '');
      setSafetyState('ready');
      if (typeof onSafetySettingsChanged === 'function') onSafetySettingsChanged(data);
      setMessage(successMessage);
      return true;
    } catch (saveError) {
      setMessage(isMissingSchemaError(saveError)
        ? 'Safety settings need the latest database update first.'
        : formatError(saveError, 'Could not save this safety setting.'), true);
      return false;
    } finally {
      setSafetyBusy(false);
    }
  }, [db, onSafetySettingsChanged, safetyBusy, safetyState, setMessage, userId]);

  const saveEmergencyContact = useCallback(async (event) => {
    event?.preventDefault();
    const name = emergencyNameDraft.trim().slice(0, 60);
    const phone = cleanPhone(emergencyPhoneDraft);
    if (phone && !PHONE_PATTERN.test(phone)) {
      setMessage('Enter a valid phone number with country code, e.g. +919876543210.', true);
      return;
    }
    if (phone && !name) {
      setMessage('Add a name for your emergency contact.', true);
      return;
    }
    await saveSafetyPatch(
      { emergency_contact_name: phone ? name : '', emergency_contact_phone: phone },
      phone ? 'Emergency contact saved.' : 'Emergency contact removed.'
    );
  }, [emergencyNameDraft, emergencyPhoneDraft, saveSafetyPatch, setMessage]);

  const loadReportHistory = useCallback(async () => {
    if (!userId || !db) return;
    setReportHistoryState((state) => (state === 'ready' ? state : 'loading'));
    const { data, error: reportError } = await db.from('user_reports')
      .select('id,reported_user_id,trip_id,reason,details,status,created_at')
      .eq('reporter_id', userId).order('created_at', { ascending: false }).limit(50);
    if (!mountedRef.current) return;
    if (reportError) {
      setReportHistoryState(isMissingSchemaError(reportError) ? 'missing' : 'error');
      return;
    }
    const rows = data || [];
    const personIds = [...new Set(rows.map((row) => row.reported_user_id).filter(Boolean))];
    const tripIds = [...new Set(rows.map((row) => row.trip_id).filter(Boolean))];
    const [peopleResult, tripResult] = await Promise.all([
      personIds.length ? db.from('profiles').select('id,username').in('id', personIds) : Promise.resolve({ data: [] }),
      tripIds.length ? db.from('trips').select('id,trip_code,title').in('id', tripIds) : Promise.resolve({ data: [] })
    ]);
    if (!mountedRef.current) return;
    const people = new Map((peopleResult.data || []).map((person) => [person.id, person]));
    const trips = new Map((tripResult.data || []).map((trip) => [trip.id, trip]));
    setReportHistory(rows.map((row) => ({
      ...row,
      person: people.get(row.reported_user_id) || null,
      trip: trips.get(row.trip_id) || null
    })));
    setReportHistoryState('ready');
  }, [db, userId]);

  const loadVerification = useCallback(async () => {
    if (!userId || !db) return;
    setVerificationState((state) => (state === 'ready' ? state : 'loading'));
    const { data, error: loadError } = await db.from('verification_requests')
      .select('id,note,status,created_at,reviewed_at').eq('user_id', userId)
      .order('created_at', { ascending: false }).limit(5);
    if (!mountedRef.current) return;
    if (loadError) {
      setVerificationState(isMissingSchemaError(loadError) ? 'missing' : 'error');
      return;
    }
    setVerificationRequests(data || []);
    setVerificationState('ready');
  }, [db, userId]);

  const requestVerification = useCallback(async (event) => {
    event?.preventDefault();
    if (!userId || verificationBusy) return;
    setVerificationBusy(true);
    try {
      const { data, error: requestError } = await db.from('verification_requests')
        .insert({ user_id: userId, note: verificationNote.trim().slice(0, 300) })
        .select('id,note,status,created_at,reviewed_at').single();
      if (requestError) throw requestError;
      setVerificationRequests((rows) => [data, ...rows]);
      setVerificationNote('');
      setMessage('Verification request sent. Our team will review it soon.');
    } catch (requestError) {
      setMessage(isMissingSchemaError(requestError)
        ? 'Verification is not set up on the server yet.'
        : formatError(requestError, 'Could not send the verification request.'), true);
    } finally {
      setVerificationBusy(false);
    }
  }, [db, setMessage, userId, verificationBusy, verificationNote]);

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
    const { count, error: countError } = await db.from('trip_members')
      .select('trip_id', { count: 'exact', head: true }).eq('user_id', userId);
    if (!mountedRef.current) return;
    setTripCount(countError ? null : count || 0);
  }, [db, userId]);

  const openSettingsPage = useCallback((page) => {
    setSettingsPage(page);
    setSettingsReturnPanel(true);
    setAccountMenuOpen(false);
    setManagerSearch('');
    if (['saved', 'archive', 'activity'].includes(page)) {
      setControlPanel(page);
      return;
    }
    if (['blocked', 'restricted', 'muted', 'favorites'].includes(page)) {
      setPeopleManagerMode(page);
      setManagerResults([]);
      setManagerList([]);
      setControlPanel('people');
      return;
    }
    if (page === 'personal-details') {
      setAccountDisplayNameDraft(profile?.full_name || currentUser?.name || currentUser?.full_name || '');
      setAccountUsernameDraft(profile?.username || currentUser?.username || '');
      setAccountBioDraft(profile?.bio || '');
    }
    if (page === 'security') void loadSessionInfo();
    if (page === 'report-history') void loadReportHistory();
    if (page === 'verification') void loadVerification();
    if (page === 'emergency-contact') void loadSafetySettings();
    if (page === 'delete-account') {
      setDeleteAccountText('');
      setDeleteConfirmOpen(false);
    }
    setControlPanel('setting-detail');
  }, [currentUser, loadReportHistory, loadSafetySettings, loadSessionInfo, loadVerification, profile]);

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
      if (navigator.share) await navigator.share({ title: `@${shareUsername} on Caspian`, url: shareUrl });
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

  const renderGrid = useCallback((items, kind = 'post', empty = 'Nothing here yet.') => {
    if (loading) return <div className="col-span-3"><SkeletonGroup label="Loading"><GridSkeleton tiles={6} /></SkeletonGroup></div>;
    if (!items.length) {
      const copy = typeof empty === 'string' ? { title: empty } : empty;
      return <EmptyState icon={kind === 'reel' ? Film : Grid3X3} title={copy.title} description={copy.description} actionLabel={copy.actionLabel} onAction={copy.onAction} />;
    }
    const pinnedIds = Array.isArray(profile?.pinned_post_ids) ? profile.pinned_post_ids : [];
    const sortedItems = kind === 'post'
      ? [...items].sort((a, b) => pinnedIds.indexOf(a.id) >= 0
        ? (pinnedIds.indexOf(b.id) >= 0 ? pinnedIds.indexOf(a.id) - pinnedIds.indexOf(b.id) : -1)
        : pinnedIds.indexOf(b.id) >= 0 ? 1 : new Date(b.created_at) - new Date(a.created_at))
      : items;
    return (
      <div className={`grid grid-cols-3 gap-[2px] ${kind === 'reel' || kind === 'repost' ? 'items-start' : ''}`}>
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
              onClick={() => openDetail(item, itemKind)}
              className={`group relative block w-full overflow-hidden bg-zinc-900 text-left ${itemKind === 'reel' ? 'aspect-[9/16]' : 'aspect-square'}`}
            >
              {src && isVideo
                ? <video src={src} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                : src
                  ? <img src={src} alt={item.caption || ''} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  : <span className="flex h-full w-full items-center justify-center text-zinc-600"><ImagePlus size={24} /></span>}
              {itemKind === 'reel' && <span className="absolute bottom-2 left-2 flex items-center gap-1 text-xs font-medium text-white drop-shadow"><Eye size={14} />{item.views_count || 0}</span>}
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
  }, [loading, openDetail, profile]);

  // Followers/Following rows open the traveller's public profile (closing the list first).
  const openMemberProfile = useCallback((memberId) => {
    setMembersPanel('');
    onOpenProfile(memberId);
  }, [onOpenProfile]);

  const renderMemberRow = useCallback((member, kind) => {
    const isFollowing = followingIds.includes(member.id);
    const requestPending = pendingFollowIds.includes(member.id);
    const isBlocked = blockedUsers.some((row) => row.id === member.id);
    const isFollowList = kind === 'followers' || kind === 'following';
    const opensProfile = isFollowList && typeof onOpenProfile === 'function';
    const displayName = member.username ? `@${member.username}` : member.full_name || 'Member';
    const info = (
      <>
        <Avatar profile={member} />
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-semibold text-white">{displayName}</span>
          {member.full_name && <span className="block truncate text-xs text-[#8A8A8A]">{member.full_name}</span>}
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
          ? <button type="button" disabled={membersBusyId === member.id} onClick={(event) => { event.stopPropagation(); void removeFollower(member.id); }} className="shrink-0 rounded-full border border-zinc-700 px-3.5 py-1.5 text-xs font-semibold text-zinc-100 disabled:opacity-50">Remove</button>
          : kind === 'blocked'
            ? <button type="button" disabled={membersBusyId === member.id} onClick={(event) => { event.stopPropagation(); void toggleBlocked(member); }} className="shrink-0 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-100 disabled:opacity-50">Unblock</button>
            : <button type="button" disabled={followBusyId === member.id} onClick={(event) => { event.stopPropagation(); void updateFollow(member.id); }} className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${isFollowing || requestPending ? 'border border-zinc-700 text-zinc-100' : 'bg-sky-500 text-white'}`}>
              {isFollowing ? 'Following' : requestPending ? 'Requested' : 'Follow'}
            </button>}
        {/* Blocking lives on the public profile; only the Discover people list keeps this shortcut. */}
        {kind === 'discover' && <button type="button" aria-label={isBlocked ? 'Unblock user' : 'Block user'} onClick={(event) => { event.stopPropagation(); void toggleBlocked(member); }} className="p-1 text-[#8A8A8A] hover:text-white"><Shield size={15} /></button>}
      </div>
    );
  }, [blockedUsers, followBusyId, followingIds, membersBusyId, onOpenProfile, openMemberProfile, pendingFollowIds, removeFollower, toggleBlocked, updateFollow]);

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

  // Privacy and Safety toggles read the owner-only safety row.
  useEffect(() => {
    if (controlPanel !== 'settings' || safetyState !== 'idle') return undefined;
    const timer = window.setTimeout(() => { void loadSafetySettings(); }, 0);
    return () => window.clearTimeout(timer);
  }, [controlPanel, loadSafetySettings, safetyState]);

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
    } else if (target === 'settings' || target === 'saved') {
      setMembersPanel('');
      setSettingsReturnPanel(false);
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
    if (controlPanel !== 'people' || !peopleManagerMode) return;
    const field = peopleManagerMode === 'blocked'
      ? 'blocked_users'
      : peopleManagerMode === 'muted' ? 'muted_users' : 'restricted_users';
    const ids = peopleManagerMode === 'blocked'
      ? blockedUsers.map((member) => member.id)
      : peopleManagerMode === 'favorites'
        ? favoriteIds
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
  }, [blockedUsers, controlPanel, db, favoriteIds, peopleManagerMode, profile, setMessage]);

  useEffect(() => {
    if (controlPanel !== 'people' || peopleManagerMode !== 'favorites' || !userId) return undefined;
    let active = true;
    db.from('user_favorites').select('favorite_id').eq('user_id', userId)
      .then(({ data, error: favoriteError }) => {
        if (!active) return;
        if (favoriteError) {
          setMessage(formatError(favoriteError, 'Could not load Favorites.'), true);
          return;
        }
        setFavoriteIds((data || []).map((row) => row.favorite_id));
      });
    return () => { active = false; };
  }, [controlPanel, db, peopleManagerMode, setMessage, userId]);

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
        color: { dark: '#121212', light: '#ffffff' }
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
      ? 'cp-grad-blue p-[3px]'
      : 'border border-zinc-700 p-[3px]';
  const followersForPanel = membersPanel === 'followers'
    ? followerRows
    : membersPanel === 'following' ? followingRows
      : membersPanel === 'blocked' ? blockedUsers : discoverPeople;
  const privacySettings = { ...DEFAULT_PRIVACY_SETTINGS, ...(profile?.privacy_settings || {}) };
  const managedField = peopleManagerMode === 'muted' ? 'muted_users' : 'restricted_users';
  const managedIds = peopleManagerMode === 'blocked'
    ? new Set(blockedUsers.map((member) => member.id))
    : peopleManagerMode === 'favorites'
      ? new Set(favoriteIds)
      : new Set(Array.isArray(profile?.[managedField]) ? profile[managedField] : []);
  const todayKey = new Date(now).toISOString().slice(0, 10);
  const screenTimePrivacy = viewerProfile?.id === userId
    ? viewerProfile.privacy_settings || privacySettings
    : privacySettings;
  const todayScreenTime = Number(screenTimePrivacy.screen_time_by_day?.[todayKey]) || 0;
  const notificationSettings = {
    ...DEFAULT_PRIVACY_SETTINGS.notifications,
    ...privacySettings.notifications
  };
  const activeTrips = journeys.filter((trip) => trip.status !== 'Trip Completed');
  const verified = Boolean(profile?.is_verified);
  const pendingVerification = verificationRequests.find((row) => row.status === 'pending');
  const safetyUnavailable = safetyState === 'missing';

  const settingValue = (row) => {
    if (row.store === 'safety') return Boolean(safetySettings?.[row.key]);
    if (row.store === 'notifications') return notificationSettings[row.key] !== false;
    if (row.key === 'is_private') return Boolean(profile?.is_private);
    if (row.key === 'show_activity_status') return privacySettings.show_activity_status !== false;
    return privacySettings[row.key] === true;
  };

  const toggleSettingRow = (row) => {
    const next = !settingValue(row);
    if (row.store === 'safety') {
      void saveSafetyPatch({ [row.key]: next }, `${row.title} ${next ? 'turned on' : 'turned off'}.`);
    } else if (row.store === 'notifications') {
      void updatePrivacySetting('notifications', { ...notificationSettings, [row.key]: next });
    } else if (row.key === 'is_private') {
      void togglePrivate();
    } else {
      void updatePrivacySetting(row.key, next);
    }
  };

  const renderSettingsRow = (row) => {
    const Icon = row.icon;
    if (row.kind === 'toggle' && row.store === 'safety' && safetyState === 'error') {
      return (
        <button key={`safety-${row.key}`} type="button" onClick={() => void loadSafetySettings()} className="flex w-full items-center gap-3 py-3 text-left">
          <Icon size={18} className="shrink-0 text-[#9CA3AF]" />
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{row.title}</span><span className="mt-0.5 block text-xs text-rose-300">Could not load. Tap to try again.</span></span>
          <RefreshCw size={16} className="shrink-0 text-[#8A8A8A]" />
        </button>
      );
    }
    if (row.kind === 'toggle') {
      const busy = row.store === 'safety' ? safetyBusy || safetyState !== 'ready' : privacyBusy;
      const description = row.store === 'safety' && safetyUnavailable
        ? 'Needs the latest database update.'
        : row.store === 'notifications' && notificationSettings.paused
          ? 'All notifications are paused.'
          : row.description;
      return (
        <SettingSwitch
          key={`${row.store || 'privacy'}-${row.key}`}
          icon={Icon}
          title={row.title}
          description={description}
          checked={settingValue(row)}
          disabled={busy || (row.store === 'notifications' && notificationSettings.paused)}
          onChange={() => toggleSettingRow(row)}
        />
      );
    }
    if (row.kind === 'select') {
      return (
        <label key={row.key} className="flex items-center gap-3 py-3">
          <Icon size={18} className="shrink-0 text-[#9CA3AF]" />
          <span className="min-w-0 flex-1 text-sm font-semibold">{row.title}</span>
          <select
            value={privacySettings[row.key] || row.options[0][0]}
            disabled={privacyBusy}
            onChange={(event) => void updatePrivacySetting(row.key, event.target.value)}
            className="h-9 max-w-[46%] rounded-lg border border-white/[0.07] bg-[#171717] px-2 text-xs text-white outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/40 disabled:opacity-50"
          >
            {row.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      );
    }
    if (row.kind === 'google') {
      return (
        <div key="google" className="flex items-center gap-3 py-3">
          <Icon size={18} className="shrink-0 text-[#9CA3AF]" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Google email</span>
            <span className="mt-0.5 block truncate text-xs text-zinc-400">{currentUser?.email || 'Signed in with Google'}</span>
          </span>
          <span className="rounded-full border border-white/[0.07] px-2 py-0.5 text-[10px] font-semibold text-zinc-400">Google sign-in</span>
        </div>
      );
    }
    const onClick = row.action === 'photo' ? openEditor
      : row.info ? () => onOpenInfoPage?.(row.info, row.topic)
        : () => openSettingsPage(row.page);
    // Same row markup for every kind; hosted pages are links so they open in the browser.
    const RowElement = row.href ? 'a' : 'button';
    const rowProps = row.href ? { href: row.href, target: '_blank', rel: 'noreferrer' } : { type: 'button', onClick };
    return (
      <RowElement key={row.page || row.action || row.title} {...rowProps} className="flex w-full items-center gap-3 py-3 text-left">
        <Icon size={18} className={`shrink-0 ${row.danger ? 'text-rose-400' : 'text-[#9CA3AF]'}`} />
        <span className="min-w-0 flex-1">
          <span className={`block text-sm font-semibold ${row.danger ? 'text-rose-300' : ''}`}>{row.title}</span>
          {row.description && <span className="mt-0.5 block text-xs text-[#8A8A8A]">{row.description}</span>}
        </span>
        {row.page === 'verification' && verified && <VerifiedBadge verified size={15} />}
        <ChevronRight size={17} className="shrink-0 text-zinc-600" />
      </RowElement>
    );
  };
  const limitInteractionsActive = Boolean(privacySettings.limit_interactions)
    && (!privacySettings.limit_interactions_until
      || new Date(privacySettings.limit_interactions_until).getTime() > now);
  const settingsFollowerRows = followerRows.filter((member) => (
    `${member.username || ''} ${member.full_name || ''}`.toLowerCase().includes(managerSearch.toLowerCase())
  ));

  return (
    <div className="relative min-h-full bg-black pb-20 text-white">
      <header className="safe-top-header sticky top-0 z-30 flex items-center justify-between border-b border-zinc-900 bg-black px-4 pb-3 will-change-transform">
        <div ref={accountMenuRef} className="relative">
          <button onClick={() => setAccountMenuOpen((open) => !open)} className="flex items-center gap-1 text-left" aria-expanded={accountMenuOpen}>
            <span className="max-w-[200px] truncate text-lg font-bold">{username ? `@${username}` : 'Set username'}</span>
            {profile?.is_private && <Lock size={15} className="text-zinc-300" />}
            <ChevronDown size={17} className={`transition-transform ${accountMenuOpen ? 'rotate-180' : ''}`} />
          </button>
          {accountMenuOpen && (
            <div className="absolute left-0 top-full mt-2 w-64 rounded-xl border border-zinc-800 bg-[#171717] p-3 text-left shadow-2xl">
              <p className="text-left text-sm font-semibold">{displayProfile?.full_name || 'Your account'}</p>
              <p className="mt-1 text-left text-xs text-zinc-400">{currentUser?.email || currentUser?.phone || ''}</p>
              <button onClick={() => { setAccountMenuOpen(false); openEditor(); }} className="mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5"><Settings size={16} />Edit profile</button>
              <button onClick={() => { setAccountMenuOpen(false); void signOut(); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-rose-300 hover:bg-white/5"><LogOut size={16} />Sign out</button>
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
        <SkeletonGroup label="Loading profile"><ProfileSkeleton /></SkeletonGroup>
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
                <button onClick={() => setActiveTab('trips')} className="text-center"><p className="text-lg font-semibold">{tripCount ?? '–'}</p><p className="text-xs text-zinc-400">Trips</p></button>
                <button onClick={() => openMembers('followers')} className="text-center"><p className="text-lg font-semibold">{followersCount}</p><p className="text-xs text-zinc-400">Followers</p></button>
                <button onClick={() => openMembers('following')} className="text-center"><p className="text-lg font-semibold">{followingCount}</p><p className="text-xs text-zinc-400">Following</p></button>
              </div>
            </div>

            <div className="mt-4 text-left">
              {(displayProfile?.full_name || profile?.is_verified) && (
                <h1 className="flex items-center gap-1 text-sm font-bold">
                  {displayProfile?.full_name || (username ? `@${username}` : '')}
                  <VerifiedBadge verified={Boolean(profile?.is_verified)} size={15} />
                </h1>
              )}
              {profile && Object.prototype.hasOwnProperty.call(profile, 'is_verified') && !profile.is_verified && (
                <p className="mt-0.5 text-[11px] text-[#8A8A8A]">Not verified yet · verified members can join verified-only trips</p>
              )}
              {displayProfile?.category && <span className="mt-1 inline-block text-xs font-semibold text-zinc-400">{displayProfile.category}</span>}
              {displayProfile?.bio && <p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-zinc-100">{renderBio(displayProfile.bio)}</p>}
              {(profile?.travel_interests?.length > 0 || profile?.visited_places?.length > 0) && (
                <div className="mt-3 space-y-2">
                  <TagList items={profile.travel_interests || []} tone="accent" label="Travel interests" />
                  {profile.visited_places?.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#8A8A8A]">Been to</p>
                      <TagList items={profile.visited_places} icon={MapPin} label="Places visited" limit={12} />
                    </div>
                  )}
                </div>
              )}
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
                      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-zinc-900 text-lg text-[#8A8A8A]">
                        {cover ? <img src={cover} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <ImagePlus size={20} />}
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-[11px]">{highlight.title}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section ref={tabsRef} aria-label="Profile sections" className="scroll-mt-14 px-4 pb-1 pt-3">
            <div className="grid grid-cols-4 gap-1 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-1">
              {[
                ['reels', Film, 'My Reels', reelsCount],
                ['trips', Luggage, 'My Trips', 0],
                ['journeys', Route, 'My Journeys', 0],
                ['posts', Grid3X3, 'Posts', postsCount]
              ].map(([tab, Icon, label, count]) => {
                const selected = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    aria-pressed={selected}
                    aria-label={count ? `${label}, ${count}` : label}
                    className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-2 text-[11px] font-semibold transition duration-200 active:scale-95 ${selected ? 'bg-[#2563EB]/[0.14] text-[#60A5FA] ring-1 ring-[#2563EB]/30' : 'text-[#9CA3AF] hover:bg-white/[0.04] hover:text-[#F3F4F6]'}`}
                  >
                    <span className="flex items-center gap-1">
                      <Icon size={17} strokeWidth={selected ? 2.2 : 1.8} />
                      {count > 0 && <span className="text-[10px] font-bold tabular-nums">{count > 999 ? `${(count / 1000).toFixed(1)}k` : count}</span>}
                    </span>
                    <span className="max-w-full truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </section>
          {activeTab === 'trips' && (
            <section aria-label="My Trips" className="space-y-3 px-4 py-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold">Upcoming &amp; active trips</h2>
                <div className="flex items-center gap-3">
                  {typeof onOpenTrips === 'function' && (
                    <button type="button" onClick={onOpenTrips} className="text-xs font-semibold text-zinc-300">Manage</button>
                  )}
                  {typeof onCreateTrip === 'function' && (
                    <button type="button" onClick={onCreateTrip} className="flex items-center gap-1 text-xs font-semibold text-[#3B82F6]"><Plus size={14} />Create a trip</button>
                  )}
                </div>
              </div>
              {journeysState === 'loading' && <SkeletonGroup label="Loading your trips" className="space-y-3"><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-28 rounded-2xl" /></SkeletonGroup>}
              {journeysState === 'unavailable' && <p className="py-10 text-center text-sm text-[#8A8A8A]">Trips are not set up on the server yet.</p>}
              {journeysState === 'error' && (
                <div className="py-10 text-center text-sm text-[#8A8A8A]">
                  Could not load your trips.
                  <button type="button" onClick={() => void loadJourneys()} className="ml-1 font-semibold text-[#3B82F6]">Try again</button>
                </div>
              )}
              {journeysState === 'ready' && !activeTrips.length && (
                <EmptyState
                  icon={Luggage}
                  title="No upcoming trips yet"
                  description="Host a trip or find companions going your way in Explore."
                  actionLabel={typeof onCreateTrip === 'function' ? 'Create a trip' : ''}
                  onAction={onCreateTrip}
                  className="py-8"
                />
              )}
              {journeysState === 'ready' && activeTrips.map((trip) => {
                const timing = tripTiming(trip);
                return (
                  <button
                    key={trip.id}
                    type="button"
                    onClick={() => {
                      if (typeof onOpenTrip === 'function') onOpenTrip(trip.id);
                      else if (typeof onOpenJourney === 'function') onOpenJourney(trip.id);
                    }}
                    className="cp-surface cp-lift w-full rounded-2xl p-4 text-left active:scale-[0.99]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <TripCodeBadge code={trip.trip_code} />
                      <StatusPill tone={trip.myRole === 'creator' ? 'accent' : 'neutral'}>{trip.myRole === 'creator' ? 'Hosting' : 'Joined'}</StatusPill>
                    </div>
                    <p className="mt-2 truncate text-sm font-bold text-white">{trip.title}</p>
                    <p className="mt-0.5 truncate text-xs text-zinc-400">{trip.origin_city ? `${trip.origin_city} → ` : ''}{trip.destination} · {formatDateRange(trip)}</p>
                    <p className="mt-2 flex items-center justify-between gap-2 text-[11px] tabular-nums text-[#8A8A8A]"><span className="truncate">{timing.label}</span><span className="shrink-0">{trip.status}</span></p>
                  </button>
                );
              })}
            </section>
          )}
          {activeTab === 'posts' && renderGrid(orderedPosts, 'post', { title: 'No posts yet', description: 'Share a moment from your travels to get started.', actionLabel: 'Create a post', onAction: () => openCreate('post') })}
          {activeTab === 'journeys' && (
            <section aria-label="My Journeys" className="space-y-3 px-4 py-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">My Journeys</h2>
                {typeof onCreateTrip === 'function' && (
                  <button type="button" onClick={onCreateTrip} className="flex items-center gap-1 text-xs font-semibold text-[#3B82F6]"><Plus size={14} />Create a trip</button>
                )}
              </div>
              {journeysState === 'loading' && <SkeletonGroup label="Loading your journeys" className="space-y-3"><Skeleton className="h-32 rounded-2xl" /><Skeleton className="h-32 rounded-2xl" /></SkeletonGroup>}
              {journeysState === 'unavailable' && <p className="py-10 text-center text-sm text-[#8A8A8A]">Trips are not set up on the server yet.</p>}
              {journeysState === 'error' && (
                <div className="py-10 text-center text-sm text-[#8A8A8A]">
                  Could not load your journeys.
                  <button type="button" onClick={() => void loadJourneys()} className="ml-1 font-semibold text-[#3B82F6]">Try again</button>
                </div>
              )}
              {journeysState === 'ready' && !journeys.length && (
                <EmptyState
                  icon={Route}
                  title="No journeys yet"
                  description="Host a trip or join one, and track every stage here with its CP-TRIP ID."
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
                    className="cp-surface cp-lift w-full rounded-2xl p-4 text-left active:scale-[0.99]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <TripCodeBadge code={trip.trip_code} />
                      <StatusPill tone={trip.status === 'Trip Completed' ? 'good' : step >= 3 ? 'accent' : 'neutral'}>{trip.status}</StatusPill>
                    </div>
                    <p className="mt-2 truncate text-sm font-bold text-white">{trip.title}</p>
                    <p className="mt-0.5 truncate text-xs text-zinc-400">{trip.origin_city ? `${trip.origin_city} → ` : ''}{trip.destination} · {formatDateRange(trip)}</p>
                    <div className="mt-3 flex gap-1" aria-hidden>
                      {TRIP_STAGES.map((stage, index) => (
                        <span key={stage} className={`h-1 flex-1 rounded-full ${trip.status === 'Trip Completed' ? 'bg-emerald-400/70' : index < step ? 'bg-[#2563EB]' : 'bg-white/[0.08]'}`} />
                      ))}
                    </div>
                    <p className="mt-2 flex items-center justify-between gap-2 text-[11px] tabular-nums text-[#8A8A8A]">
                      <span className="truncate">{timing.label}</span>
                      <span className="shrink-0">{trip.myRole === 'creator' ? 'Hosting' : 'Joined'} · Stage {step}/{TRIP_STAGES.length}</span>
                    </p>
                  </button>
                );
              })}
            </section>
          )}
          {activeTab === 'reels' && renderGrid(reels, 'reel', { title: 'No travel Reels yet', description: 'Share your first trip moment as a short video.', actionLabel: 'Create a Reel', onAction: () => openCreate('reel') })}

          <section className="border-t border-zinc-900 px-4 py-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Discover people</h2>
              <button onClick={() => setDiscoverOpen((open) => !open)} className="text-xs font-semibold text-sky-400">{discoverOpen ? 'Hide' : 'See all'}</button>
            </div>
            {discoverOpen && (
              discoverPeople.length
                ? <div className="mt-2 divide-y divide-zinc-800">{discoverPeople.map((person) => renderMemberRow(person, 'discover'))}</div>
                : <p className="py-5 text-center text-sm text-[#8A8A8A]">No other profiles to show.</p>
            )}
          </section>
        </>
      )}

      {notice && <div role={error ? 'alert' : 'status'} className={`fixed bottom-20 left-1/2 z-[100] -translate-x-1/2 rounded-lg px-4 py-2 text-sm shadow-xl ${error ? 'bg-rose-900 text-white' : 'bg-zinc-100 text-zinc-950'}`}>{notice}</div>}

      {createMenuOpen && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-3" onClick={() => setCreateMenuOpen(false)}>
          <section className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#171717] p-4" onClick={(event) => event.stopPropagation()}>
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-zinc-600" />
            <div className="mb-3 flex items-center justify-between"><h2 className="font-bold">Create</h2><button onClick={() => setCreateMenuOpen(false)} aria-label="Close"><X size={20} /></button></div>
            {typeof onCreateTrip === 'function' && (
              <button onClick={() => { setCreateMenuOpen(false); onCreateTrip(); }} className="flex w-full items-center gap-3 border-b border-zinc-800 py-4 text-left"><Route size={20} className="text-[#3B82F6]" />Trip</button>
            )}
            <button onClick={() => openCreate('post')} className="flex w-full items-center gap-3 border-b border-zinc-800 py-4 text-left"><ImagePlus size={20} />Post</button>
            <button onClick={() => openCreate('reel')} className="flex w-full items-center gap-3 border-b border-zinc-800 py-4 text-left"><Film size={20} />Reel</button>
            <button onClick={() => openCreate('story')} className="flex w-full items-center gap-3 py-4 text-left"><CirclePlus size={20} />Story</button>
          </section>
        </div>
      )}

      {!!controlPanel && (
        <div className="fixed inset-0 z-[75] flex justify-end bg-black/70" onClick={() => setControlPanel('')}>
          <section className="h-full w-full max-w-md overflow-y-auto border-l border-zinc-800 bg-[#121212] p-4" onClick={(event) => event.stopPropagation()}>
            <header className="safe-top-header mb-5 flex items-center gap-3 border-b border-zinc-800 pb-4">
              <button onClick={() => {
                if (settingsReturnPanel) {
                  setControlPanel('settings');
                  setSettingsReturnPanel(false);
                } else setControlPanel('');
              }} aria-label={settingsReturnPanel ? 'Back to settings' : 'Close control center'}><ArrowLeft size={20} /></button>
              <h2 className="text-lg font-bold">{controlPanel === 'control' ? 'Control center' : controlPanel === 'settings' ? 'Settings & Privacy' : controlPanel === 'setting-detail' ? (SETTINGS_PAGE_TITLES[settingsPage] || 'Settings') : controlPanel === 'saved' ? 'Saved Trips & Reels' : controlPanel === 'archive' ? 'Archive' : controlPanel === 'activity' ? 'Your activity' : controlPanel === 'qr' ? 'Profile QR code' : controlPanel === 'people' ? `${peopleManagerMode[0]?.toUpperCase()}${peopleManagerMode.slice(1)} accounts` : 'Blocked users'}</h2>
            </header>
            {controlPanel === 'control' && (
              <div className="space-y-1">
                <button onClick={() => { setSettingsReturnPanel(false); setControlPanel('settings'); }} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Settings size={19} />Settings &amp; Privacy</button>
                <button onClick={() => { setSettingsReturnPanel(false); setControlPanel('saved'); }} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Bookmark size={19} />Saved Trips &amp; Reels</button>
                <button onClick={() => { setSettingsReturnPanel(false); setControlPanel('archive'); }} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Archive size={19} />Archive</button>
                <button onClick={() => { setSettingsReturnPanel(false); setControlPanel('activity'); }} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><Activity size={19} />Your activity</button>
                <button onClick={() => setControlPanel('qr')} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"><QrCode size={19} />QR code</button>
                <button onClick={() => void signOut()} className="mt-4 flex w-full items-center gap-3 rounded-lg p-3 text-left text-rose-300 hover:bg-white/5"><LogOut size={19} />Sign out</button>
              </div>
            )}
            {controlPanel === 'settings' && (
              <div className="space-y-6">
                {SETTINGS_GROUPS.map((group) => (
                  <section key={group.title}>
                    <h3 className="mb-2 px-1 text-xs font-bold uppercase tracking-wide text-[#3B82F6]">{group.title}</h3>
                    <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.07] bg-[#121212] px-3">
                      {group.title === 'Notifications' && notificationSettings.paused && (
                        <SettingSwitch title="Pause all notifications" description="Turn this off to receive notifications again." checked disabled={privacyBusy} onChange={() => void updatePrivacySetting('notifications', { ...notificationSettings, paused: false })} />
                      )}
                      {group.rows.map((row) => renderSettingsRow(row))}
                    </div>
                  </section>
                ))}
                <details className="group rounded-2xl border border-white/[0.07] bg-[#121212] px-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between py-3 text-sm font-semibold text-zinc-300">
                    More settings
                    <ChevronDown size={17} className="text-[#8A8A8A] transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="divide-y divide-white/[0.07] border-t border-white/[0.07]">
                    {MORE_SETTINGS_ROWS.map((row) => renderSettingsRow(row))}
                  </div>
                </details>
                <button onClick={() => void signOut()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 py-3 text-sm font-semibold text-rose-300"><LogOut size={18} />Log out</button>
              </div>
            )}
            {controlPanel === 'setting-detail' && (
              <div className="space-y-5">
                {settingsPage === 'personal-details' && (
                  <form onSubmit={saveAccountDetails} className="space-y-4">
                    <div className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-[#121212] p-3">
                      <Avatar profile={displayProfile} size="h-14 w-14" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">Profile photo</span>
                        <span className="block text-xs text-[#8A8A8A]">Shown on your profile, trips and messages</span>
                      </span>
                      <button type="button" onClick={openEditor} className="flex items-center gap-1 rounded-lg border border-white/[0.07] px-3 py-1.5 text-xs font-semibold"><Camera size={14} />Change</button>
                    </div>
                    <label className="block text-xs font-semibold text-zinc-400">Name<input maxLength={100} value={accountDisplayNameDraft} onChange={(event) => setAccountDisplayNameDraft(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-white/[0.07] bg-[#171717] px-3 text-sm text-white outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/40" /></label>
                    <label className="block text-xs font-semibold text-zinc-400">Username<input maxLength={30} autoCapitalize="none" spellCheck={false} value={accountUsernameDraft} onChange={(event) => setAccountUsernameDraft(event.target.value.toLowerCase().replace(/[^a-z0-9._@]/g, ''))} className="mt-1 h-11 w-full rounded-lg border border-white/[0.07] bg-[#171717] px-3 text-sm text-white outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/40" /></label>
                    <label className="block text-xs font-semibold text-zinc-400">Bio<textarea maxLength={150} rows={3} value={accountBioDraft} onChange={(event) => setAccountBioDraft(event.target.value)} placeholder="Weekend trekker from Pune. Always up for a mountain trip." className="mt-1 w-full resize-none rounded-lg border border-white/[0.07] bg-[#171717] p-3 text-sm text-white outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/40" /><span className="mt-1 block text-right text-[10px] text-[#8A8A8A]">{accountBioDraft.length}/150</span></label>
                    <div className="rounded-lg border border-white/[0.07] bg-[#0A0A0A] px-3 py-2.5">
                      <p className="text-xs font-semibold text-zinc-400">Google email</p>
                      <p className="mt-0.5 truncate text-sm text-zinc-200">{currentUser?.email || 'Signed in with Google'}</p>
                      <p className="mt-1 text-[11px] text-[#8A8A8A]">You sign in with Google, so there is no password to manage here.</p>
                    </div>
                    <button disabled={accountDetailsBusy} className="h-11 w-full rounded-lg bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-50">{accountDetailsBusy ? 'Saving…' : 'Save account details'}</button>
                  </form>
                )}

                {settingsPage === 'security' && (
                  <div className="space-y-5">
                    <section className="rounded-xl border border-zinc-800 p-4">
                      <h3 className="text-sm font-bold">Active session</h3>
                      <p className="mt-2 text-sm">{securityLoading ? 'Checking current session…' : `${sessionInfo?.browser || 'Current browser'} · ${sessionInfo?.device || 'Current device'}`}</p>
                      <p className="mt-1 break-all text-xs text-[#8A8A8A]">{sessionInfo?.email || currentUser?.email || ''}</p>
                      <p className="mt-1 text-xs text-[#8A8A8A]">Expires: {sessionInfo?.expiresAt || 'Unavailable'}</p>
                      <p className="mt-3 text-[11px] text-[#8A8A8A]">Supabase exposes the current session to this client; other sessions are revoked with the button below.</p>
                    </section>
                    <button type="button" disabled={securityLoading} onClick={() => void signOutOtherSessions()} className="w-full rounded-lg border border-zinc-700 px-3 py-3 text-sm font-semibold disabled:opacity-50">Log out of all other devices</button>
                  </div>
                )}

                {settingsPage === 'export-data' && (
                  <section className="space-y-4">
                    <p className="text-sm leading-6 text-zinc-300">Download a JSON copy of your profile, posts, Reels, comments, trips, saved trips and safety settings.</p>
                    <button type="button" disabled={exportingData} onClick={() => void exportAccountData()} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"><Download size={17} />{exportingData ? 'Preparing your download…' : 'Download my data (JSON)'}</button>
                  </section>
                )}

                {settingsPage === 'delete-account' && (
                  <section className="space-y-4">
                    <p className="text-sm leading-6 text-zinc-300">Deleting your account permanently removes your profile, posts, Reels, messages, trips you host and your trip memberships. This cannot be undone.</p>
                    <button type="button" onClick={() => openSettingsPage('export-data')} className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.07] px-4 py-3 text-sm font-semibold"><Download size={17} />Download my data first</button>
                    <button type="button" onClick={() => { setDeleteAccountText(''); setDeleteConfirmOpen(true); }} className="flex w-full items-center justify-center gap-2 rounded-lg bg-rose-700 px-4 py-3 text-sm font-semibold"><Trash2 size={17} />Delete my account</button>
                  </section>
                )}

                {settingsPage === 'report-history' && (
                  <section className="space-y-3">
                    <p className="text-xs leading-5 text-zinc-400">Reports are private. The person you report is never told who reported them. In an emergency, call 112.</p>
                    {reportHistoryState === 'loading' && <SkeletonGroup label="Loading your reports" className="space-y-2"><Skeleton className="h-20 rounded-xl" /><Skeleton className="h-20 rounded-xl" /></SkeletonGroup>}
                    {reportHistoryState === 'missing' && <p className="py-8 text-center text-sm text-[#8A8A8A]">Reporting needs the latest database update.</p>}
                    {reportHistoryState === 'error' && <p className="py-8 text-center text-sm text-[#8A8A8A]">Could not load your reports. <button type="button" onClick={() => void loadReportHistory()} className="font-semibold text-[#3B82F6]">Try again</button></p>}
                    {reportHistoryState === 'ready' && !reportHistory.length && <p className="py-8 text-center text-sm text-[#8A8A8A]">You haven’t reported anyone. Use the flag on a profile or trip if something feels wrong.</p>}
                    {reportHistoryState === 'ready' && reportHistory.map((report) => (
                      <article key={report.id} className="rounded-xl border border-white/[0.07] bg-[#121212] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold">{report.reason}</p>
                          <StatusPill tone={report.status === 'resolved' || report.status === 'actioned' ? 'good' : report.status === 'dismissed' ? 'neutral' : 'accent'}>{report.status.replace(/_/g, ' ')}</StatusPill>
                        </div>
                        <p className="mt-1 text-xs text-zinc-400">
                          {report.person ? `@${report.person.username}` : report.reported_user_id ? 'Account no longer available' : ''}
                          {report.trip ? `${report.person ? ' · ' : ''}${report.trip.trip_code} ${report.trip.title}` : ''}
                        </p>
                        {report.details && <p className="mt-1 line-clamp-2 text-xs text-[#8A8A8A]">{report.details}</p>}
                        <p className="mt-1 text-[10px] text-[#8A8A8A]">{new Date(report.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                      </article>
                    ))}
                  </section>
                )}

                {settingsPage === 'verification' && (
                  <section className="space-y-4">
                    <div className={`flex items-start gap-3 rounded-2xl border p-4 ${verified ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-white/[0.07] bg-[#121212]'}`}>
                      <BadgeCheck size={22} className={verified ? 'text-emerald-300' : 'text-[#3B82F6]'} />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">{verified ? 'Your profile is verified' : pendingVerification ? 'Verification under review' : 'Get the free verified badge'}</p>
                        <p className="mt-1 text-xs leading-5 text-zinc-400">
                          {verified
                            ? 'Travellers see the badge on your profile, trips and join requests.'
                            : pendingVerification
                              ? `Requested ${new Date(pendingVerification.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}. Our team will contact you if anything else is needed.`
                              : 'Verification is free. Our team checks that your profile is a real person, which helps hosts and companions trust you. Some hosts only accept verified members.'}
                        </p>
                      </div>
                    </div>
                    {verificationState === 'loading' && <p className="text-center text-sm text-[#8A8A8A]">Checking your verification status…</p>}
                    {verificationState === 'missing' && <p className="text-center text-sm text-[#8A8A8A]">Verification needs the latest database update.</p>}
                    {verificationState === 'error' && <p className="text-center text-sm text-[#8A8A8A]">Could not load your verification status. <button type="button" onClick={() => void loadVerification()} className="font-semibold text-[#3B82F6]">Try again</button></p>}
                    {verificationState === 'ready' && !verified && !pendingVerification && (
                      <form onSubmit={requestVerification} className="space-y-3">
                        {verificationRequests[0]?.status === 'rejected' && (
                          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">Your last request was not approved. Add a clear profile photo and your real name, then try again.</p>
                        )}
                        <label className="block text-xs font-semibold text-zinc-400">Anything we should know? (optional)<textarea maxLength={300} rows={3} value={verificationNote} onChange={(event) => setVerificationNote(event.target.value)} placeholder="e.g. I host weekend treks from Pune." className="mt-1 w-full resize-none rounded-lg border border-white/[0.07] bg-[#171717] p-3 text-sm text-white outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/40" /></label>
                        <p className="text-[11px] leading-5 text-[#8A8A8A]">Tip: a clear face photo, your real name and a short bio speed up approval. We never ask for passwords or OTPs.</p>
                        <button disabled={verificationBusy} className="h-11 w-full rounded-lg bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-50">{verificationBusy ? 'Sending…' : 'Request free verification'}</button>
                      </form>
                    )}
                  </section>
                )}

                {settingsPage === 'emergency-contact' && (
                  <form onSubmit={saveEmergencyContact} className="space-y-4">
                    <p className="text-xs leading-5 text-zinc-400">Only you can see this. Safety check-in uses it to give you a one-tap call during an active trip. In an emergency in India, dial 112.</p>
                    {safetyState === 'loading' && <SkeletonGroup label="Loading safety settings" className="space-y-3"><Skeleton className="h-11 rounded-lg" /><Skeleton className="h-11 rounded-lg" /></SkeletonGroup>}
                    {safetyState === 'missing' && <p className="text-center text-sm text-[#8A8A8A]">Emergency contacts need the latest database update.</p>}
                    {safetyState === 'error' && <p className="text-center text-sm text-[#8A8A8A]">Could not load your safety settings. <button type="button" onClick={() => void loadSafetySettings()} className="font-semibold text-[#3B82F6]">Try again</button></p>}
                    <label className="block text-xs font-semibold text-zinc-400">Contact name<input maxLength={60} value={emergencyNameDraft} onChange={(event) => setEmergencyNameDraft(event.target.value)} placeholder="e.g. Mom, Rahul (brother)" className="mt-1 h-11 w-full rounded-lg border border-white/[0.07] bg-[#171717] px-3 text-sm text-white outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/40" /></label>
                    <label className="block text-xs font-semibold text-zinc-400">Phone number<input type="tel" inputMode="tel" maxLength={20} value={emergencyPhoneDraft} onChange={(event) => setEmergencyPhoneDraft(event.target.value)} placeholder="+91 98765 43210" className="mt-1 h-11 w-full rounded-lg border border-white/[0.07] bg-[#171717] px-3 text-sm text-white outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/40" /></label>
                    <div className="flex gap-2">
                      <button disabled={safetyBusy || safetyState !== 'ready'} className="h-11 flex-1 rounded-lg bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-50">{safetyBusy ? 'Saving…' : 'Save contact'}</button>
                      {safetySettings?.emergency_contact_phone && (
                        <a href={`tel:${safetySettings.emergency_contact_phone}`} className="flex h-11 items-center gap-1.5 rounded-lg border border-white/[0.07] px-4 text-sm font-semibold"><Phone size={15} />Call</a>
                      )}
                    </div>
                    {safetySettings?.emergency_contact_phone && (
                      <button type="button" disabled={safetyBusy} onClick={() => void saveSafetyPatch({ emergency_contact_name: '', emergency_contact_phone: '' }, 'Emergency contact removed.')} className="text-xs font-semibold text-rose-300 disabled:opacity-50">Remove emergency contact</button>
                    )}
                  </form>
                )}

                {settingsPage === 'time-management' && (
                  <section className="space-y-3">
                    <p className="text-sm text-zinc-400">We’ll show a reminder after your daily time in Caspian reaches the selected limit.</p>
                    <label className="block text-sm font-semibold">Daily usage reminder<select value={privacySettings.daily_usage_reminder || 'off'} onChange={(event) => void updatePrivacySetting('daily_usage_reminder', event.target.value)} disabled={privacyBusy} className="mt-2 h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm">
                      <option value="off">Off</option><option value="15m">15 minutes</option><option value="30m">30 minutes</option><option value="1h">1 hour</option>
                    </select></label>
                    <p className="text-xs text-[#8A8A8A]">Today: {Math.floor(todayScreenTime / 60)} minutes of active app time.</p>
                  </section>
                )}

                {settingsPage === 'close-friends' && (
                  <section>
                    <p className="mb-3 text-xs text-zinc-400">Only people on this list can see stories shared to Close Friends.</p>
                    <label className="mb-3 flex items-center gap-2 rounded-lg border border-zinc-800 px-3"><Search size={16} className="text-[#8A8A8A]" /><input value={managerSearch} onChange={(event) => setManagerSearch(event.target.value)} placeholder="Search followers" className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
                    {settingsFollowerRows.length ? settingsFollowerRows.map((member) => {
                      const selected = (profile?.close_friends || []).includes(member.id);
                      return <button key={member.id} type="button" disabled={privacyBusy} onClick={() => void toggleProfileId('close_friends', member.id)} className="flex w-full items-center gap-3 border-b border-zinc-800 py-3 text-left disabled:opacity-50"><Avatar profile={member} /><span className="min-w-0 flex-1 truncate text-sm font-semibold">@{member.username || member.full_name || 'Member'}</span><span className={`flex h-5 w-5 items-center justify-center rounded-full border ${selected ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-zinc-600 text-transparent'}`}><Check size={13} /></span></button>;
                    }) : <p className="py-8 text-center text-sm text-[#8A8A8A]">{followerRows.length ? 'No matching followers.' : 'Only followers can be added to Close Friends.'}</p>}
                  </section>
                )}

                {settingsPage === 'story-location' && (
                  <section>
                    <p className="mb-3 text-xs text-zinc-400">Selected followers won’t see your active stories or live content.</p>
                    <label className="mb-3 flex items-center gap-2 rounded-lg border border-zinc-800 px-3"><Search size={16} className="text-[#8A8A8A]" /><input value={managerSearch} onChange={(event) => setManagerSearch(event.target.value)} placeholder="Search followers" className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
                    {settingsFollowerRows.length ? settingsFollowerRows.map((member) => {
                      const selected = (privacySettings.hide_story_from || []).includes(member.id);
                      return <button key={member.id} type="button" disabled={privacyBusy} onClick={() => toggleHiddenStoryFrom(member.id)} className="flex w-full items-center gap-3 border-b border-zinc-800 py-3 text-left disabled:opacity-50"><Avatar profile={member} /><span className="min-w-0 flex-1 truncate text-sm font-semibold">@{member.username || member.full_name || 'Member'}</span><span className={`flex h-5 w-5 items-center justify-center rounded-full border ${selected ? 'border-sky-500 bg-sky-500 text-white' : 'border-zinc-600 text-transparent'}`}><Check size={13} /></span></button>;
                    }) : <p className="py-8 text-center text-sm text-[#8A8A8A]">{followerRows.length ? 'No matching followers.' : 'No followers to manage yet.'}</p>}
                  </section>
                )}

                {settingsPage === 'friends-activity' && (
                  <section className="space-y-2">
                    <SettingSwitch title="Share likes and comments activity" description="Allow your post likes and comments to create activity notifications for other people." checked={privacySettings.activity_feed !== false} disabled={privacyBusy} onChange={() => void togglePrivacySetting('activity_feed')} />
                    <SettingSwitch title="Account suggestions" description="Allow your account to appear in search and recommendations." checked={privacySettings.account_suggestions !== false} disabled={privacyBusy} onChange={() => void togglePrivacySetting('account_suggestions')} />
                  </section>
                )}

                {settingsPage === 'messages-replies' && (
                  <section className="space-y-4">
                    <SettingSwitch title="Read receipts" description="Send Seen receipts in one-to-one messages." checked={privacySettings.read_receipts !== false} disabled={privacyBusy} onChange={() => void togglePrivacySetting('read_receipts')} />
                    <p className="text-xs text-[#8A8A8A]">Who can message you and Last seen are in Settings &amp; Privacy → Privacy.</p>
                    {FEATURES.calls && (
                      <label className="block text-sm font-semibold">Who can call you<select value={privacySettings.who_can_call || 'everyone'} onChange={(event) => void updatePrivacySetting('who_can_call', event.target.value)} disabled={privacyBusy} className="mt-2 h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm"><option value="everyone">Everyone</option><option value="people_you_follow">People you follow</option><option value="no_one">No one</option></select></label>
                    )}
                  </section>
                )}

                {settingsPage === 'tags-mentions' && (
                  <section className="space-y-4">
                    <label className="block text-sm font-semibold">Allow tags and mentions from<select value={privacySettings.tagging} onChange={(event) => void updatePrivacySetting('tagging', event.target.value)} disabled={privacyBusy} className="mt-2 h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm"><option value="everyone">Everyone</option><option value="people_you_follow">People you follow</option><option value="no_one">No one</option></select></label>
                    <SettingSwitch title="Manually approve tags" description="Review tags before they appear on your profile." checked={Boolean(privacySettings.manual_tag_approval)} disabled={privacyBusy} onChange={() => void togglePrivacySetting('manual_tag_approval')} />
                  </section>
                )}

                {settingsPage === 'comments' && (
                  <label className="block text-sm font-semibold">Who can comment on your posts and Reels<select value={privacySettings.who_can_comment} onChange={(event) => void updatePrivacySetting('who_can_comment', event.target.value)} disabled={privacyBusy} className="mt-2 h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm"><option value="everyone">Everyone</option><option value="people_you_follow">People you follow</option><option value="your_followers">Your followers</option></select></label>
                )}

                {settingsPage === 'sharing-reuse' && (
                  <section className="divide-y divide-zinc-800">
                    <SettingSwitch title="Allow Reels remix" checked={privacySettings.allow_remix !== false} disabled={privacyBusy} onChange={() => void togglePrivacySetting('allow_remix')} />
                    <SettingSwitch title="Allow story resharing" checked={privacySettings.allow_story_sharing !== false} disabled={privacyBusy} onChange={() => void togglePrivacySetting('allow_story_sharing')} />
                    <SettingSwitch title="Allow downloads" checked={privacySettings.allow_downloads !== false} disabled={privacyBusy} onChange={() => void togglePrivacySetting('allow_downloads')} />
                  </section>
                )}

                {settingsPage === 'hidden-words' && (
                  <form onSubmit={saveHiddenWords} className="space-y-3">
                    <p className="text-xs leading-5 text-zinc-400">Comments containing these words are hidden from other viewers. Matching message requests are filtered from your Requests inbox.</p>
                    <textarea rows={7} value={hiddenWordsDraft} onChange={(event) => setHiddenWordsDraft(event.target.value)} placeholder="Add words or phrases, one per line" className="w-full rounded-lg border border-zinc-700 bg-black p-3 text-sm outline-none focus:border-sky-500" />
                    <button disabled={privacyBusy} className="rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold disabled:opacity-50">Save hidden words</button>
                  </form>
                )}

                {settingsPage === 'limit-interactions' && (
                  <section className="space-y-3">
                    <SettingSwitch title="Limit interactions" description="Temporarily limit comments and messages from non-followers and recent followers. Automatically turns off after 24 hours." checked={limitInteractionsActive} disabled={privacyBusy} onChange={() => void toggleLimitInteractions()} />
                    <label className="block text-sm font-semibold">Recent follower limit<select value={privacySettings.limit_interactions_days || 7} onChange={(event) => void updatePrivacySetting('limit_interactions_days', Number(event.target.value))} disabled={privacyBusy || !limitInteractionsActive} className="mt-2 h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 text-sm"><option value={1}>Followed in the last day</option><option value={7}>Followed in the last 7 days</option><option value={30}>Followed in the last 30 days</option></select></label>
                  </section>
                )}

                {settingsPage === 'content-preferences' && (
                  <section>
                    <p className="mb-3 text-sm text-zinc-400">Choose topics to prioritize in Home recommendations.</p>
                    <div className="flex flex-wrap gap-2">{TRAVEL_INTERESTS.map((topic) => {
                      const selected = (privacySettings.feed_topics || []).includes(topic);
                      return <button key={topic} type="button" disabled={privacyBusy} onClick={() => {
                        const nextTopics = selected
                          ? privacySettings.feed_topics.filter((item) => item !== topic)
                          : [...(privacySettings.feed_topics || []), topic];
                        void updatePrivacySetting('feed_topics', nextTopics);
                      }} className={`rounded-full px-4 py-2 text-sm font-semibold ${selected ? 'bg-sky-500 text-white' : 'bg-zinc-800 text-zinc-300'}`}>{topic}</button>;
                    })}</div>
                    <button type="button" disabled={privacyBusy || !(privacySettings.feed_topics || []).length} onClick={() => void updatePrivacySetting('feed_topics', [])} className="mt-4 text-sm text-sky-400 disabled:opacity-40">Reset recommendations</button>
                  </section>
                )}

                {settingsPage === 'count-privacy' && (
                  <SettingSwitch title="Hide like and view counts" description="Hide engagement totals on your own posts and Reels." checked={Boolean(privacySettings.hide_like_counts)} disabled={privacyBusy} onChange={() => void togglePrivacySetting('hide_like_counts')} />
                )}

                {settingsPage === 'privacy-center' && (
                  <section className="space-y-5 text-sm leading-6 text-zinc-300">
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-700/50 bg-emerald-950/30 p-3 text-emerald-300">
                      <BadgeCheck size={18} />
                      {profile?.account_status === 'good_standing'
                        ? 'Account is in good standing'
                        : 'Account status information is not available'}
                    </div>
                    <article><h3 className="mb-1 font-bold text-white">Privacy</h3><p>Caspian uses account information and content you choose to share to provide profiles, feeds, messaging, and safety controls. You can make your account private, manage blocked and muted accounts, and export or request deletion of your account data from Settings.</p></article>
                    <article><h3 className="mb-1 font-bold text-white">Child safety</h3><p>Caspian does not allow sexual exploitation or abuse of minors. Report unsafe content or behavior through the app and do not share private information about a child.</p></article>
                    <article><h3 className="mb-1 font-bold text-white">Community guidelines</h3><p>Be respectful, do not threaten or harass others, do not impersonate people, and share only content you have permission to post. Content that violates safety rules may be removed.</p></article>
                    <a href="https://caspianpal.me" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sky-400">Visit caspianpal.me <ExternalLink size={14} /></a>
                  </section>
                )}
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
                    <button disabled={privacyBusy || membersBusyId === member.id || favoriteBusyId === member.id} onClick={() => void toggleManagedPerson(member)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${isManaged ? 'border border-zinc-700' : 'bg-sky-500'} disabled:opacity-50`}>{isManaged ? 'Remove' : peopleManagerMode === 'muted' ? 'Mute' : peopleManagerMode === 'restricted' ? 'Restrict' : 'Block'}</button>
                  </div>;
                })}
                <h3 className="mb-1 mt-5 text-xs font-bold uppercase tracking-wide text-[#8A8A8A]">Currently {peopleManagerMode}</h3>
                {managerList.length ? managerList.map((member) => (
                  <div key={member.id} className="flex items-center gap-3 border-b border-zinc-800 py-3">
                    <Avatar profile={member} />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">@{member.username || member.full_name || 'Member'}</span>
                    <button disabled={favoriteBusyId === member.id} onClick={() => void toggleManagedPerson(member)} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold disabled:opacity-50">Remove</button>
                  </div>
                )) : <p className="py-5 text-center text-sm text-[#8A8A8A]">No accounts in this list.</p>}
              </div>
            )}
            {controlPanel === 'blocked' && (
              blockedUsers.length ? <div>{blockedUsers.map((member) => renderMemberRow(member, 'blocked'))}</div>
                : <p className="py-10 text-center text-sm text-[#8A8A8A]">You haven’t blocked anyone.</p>
            )}
            {controlPanel === 'saved' && (
              <div className="space-y-5">
                <section>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#3B82F6]">Saved trips</h3>
                  {savedTripsState === 'loading' && <SkeletonGroup label="Loading saved trips" className="space-y-2"><Skeleton className="h-20 rounded-xl" /><Skeleton className="h-20 rounded-xl" /></SkeletonGroup>}
                  {savedTripsState === 'missing' && <p className="py-4 text-center text-sm text-[#8A8A8A]">Saved trips need the latest database update.</p>}
                  {savedTripsState === 'error' && <p className="py-4 text-center text-sm text-[#8A8A8A]">Could not load saved trips. <button type="button" onClick={() => void loadSavedTrips()} className="font-semibold text-[#3B82F6]">Try again</button></p>}
                  {savedTripsState === 'ready' && !savedTrips.length && <p className="rounded-xl border border-dashed border-white/[0.07] py-5 text-center text-sm text-[#8A8A8A]">Tap the bookmark on any trip to save it here.</p>}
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
                          className="w-full rounded-xl border border-white/[0.07] bg-[#121212] p-3 text-left"
                        >
                          <div className="flex items-center justify-between gap-2"><TripCodeBadge code={trip.trip_code} /><StatusPill tone={trip.status === 'Planning' ? 'accent' : 'neutral'}>{trip.status}</StatusPill></div>
                          <p className="mt-1.5 truncate text-sm font-semibold">{trip.title}</p>
                          <p className="truncate text-xs text-zinc-400">{trip.destination} · {formatDateRange(trip)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
                <section>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#3B82F6]">Saved Reels &amp; posts</h3>
                  {savedItems.length
                ? <div className="grid grid-cols-3 gap-1">
                    {savedItems.map((item) => {
                      const kind = item.saved_kind === 'reel' ? 'reel' : 'post';
                      const src = kind === 'reel' ? item.video_url || item.media_urls?.[0] : item.media_urls?.[0];
                      return <button key={`${kind}-${item.id}`} onClick={() => openDetail(item, kind)} className="aspect-square overflow-hidden bg-zinc-900">{src ? kind === 'reel' && item.media_type !== 'slideshow' ? <video src={src} muted playsInline preload="metadata" className="h-full w-full object-cover" /> : <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Bookmark className="mx-auto text-[#8A8A8A]" />}</button>;
                    })}
                  </div>
                : <p className="rounded-xl border border-dashed border-white/[0.07] py-5 text-center text-sm text-[#8A8A8A]">Reels and posts you save appear here.</p>}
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
                )) : <p className="py-4 text-sm text-[#8A8A8A]">No archived posts.</p>}
                <h3 className="mb-2 mt-6 text-sm font-semibold">Expired stories</h3>
                {expiredStories.length
                  ? <div className="space-y-2">{expiredStories.map((story) => <div key={story.id} className="flex items-center gap-3 rounded-lg border border-zinc-800 p-2"><button onClick={() => setHighlightDetail({ title: 'Expired story', stories: [story] })} className="h-14 w-14 shrink-0 overflow-hidden rounded bg-zinc-900"><img src={story.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /></button><span className="min-w-0 flex-1 text-xs text-zinc-400">{relativeTime(story.created_at)}</span><button onClick={() => void restoreExpiredStory(story)} className="rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold">Restore to Profile</button></div>)}</div>
                  : <p className="py-4 text-sm text-[#8A8A8A]">No expired stories to show.</p>}
              </div>
            )}
            {controlPanel === 'activity' && (
              <div>
                <section className="mb-5 rounded-xl border border-zinc-800 p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold"><Clock3 size={17} />Today’s screen time</div>
                  <p className="mt-2 text-2xl font-bold">{Math.floor(todayScreenTime / 3600)}h {Math.floor((todayScreenTime % 3600) / 60)}m</p>
                  <p className="mt-1 text-xs text-[#8A8A8A]">Tracked while Caspian is open and visible.</p>
                  <button onClick={() => openSettingsPage('time-management')} className="mt-3 text-xs font-semibold text-sky-400">Manage daily reminder</button>
                </section>
                <div className="mb-3 grid grid-cols-2 rounded-lg bg-zinc-900 p-1">
                  {['likes', 'comments'].map((type) => <button key={type} onClick={() => setActivityTab(type)} className={`rounded-md py-2 text-xs font-semibold capitalize ${activityTab === type ? 'bg-zinc-700 text-white' : 'text-zinc-400'}`}>{type}</button>)}
                </div>
                {activityItems.filter((item) => item.type === (activityTab === 'likes' ? 'like' : 'comment')).length
                ? <div className="divide-y divide-zinc-800">{activityItems.filter((item) => item.type === (activityTab === 'likes' ? 'like' : 'comment')).map((item, index) => (
                    <button key={`${item.type}-${item.post_id || item.reel_id}-${item.created_at}-${index}`} onClick={() => openDetail(item.post, item.content_kind || 'post')} className="flex w-full items-center gap-3 py-3 text-left">
                      {item.post.media_urls?.[0] && <img src={item.post.media_urls[0]} alt="" loading="lazy" decoding="async" className="h-12 w-12 rounded object-cover" />}
                      <span className="min-w-0 flex-1"><span className="block text-sm">{item.type === 'like' ? 'You liked a post' : `You commented: ${item.body}`}</span><span className="mt-1 block text-xs text-[#8A8A8A]">{relativeTime(item.created_at)}</span></span>
                      {item.type === 'like' ? <Heart size={17} /> : <MessageCircle size={17} />}
                    </button>
                  ))}</div>
                : <p className="py-10 text-center text-sm text-[#8A8A8A]">No {activityTab} yet.</p>}
              </div>
            )}
            {controlPanel === 'qr' && (
              <div className="flex flex-col items-center py-4 text-center">
                <p className="text-sm text-zinc-400">{username ? `Share @${username}'s profile` : 'Add a username to create a profile link.'}</p>
                {qrLoading ? <p className="my-8 text-sm text-[#8A8A8A]">Generating QR code…</p> : qrDataUrl && <img src={qrDataUrl} alt={`QR code for ${profileLink}`} className="my-6 h-60 w-60 rounded-xl bg-white p-2" />}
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
          <section className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-zinc-800 bg-[#171717] p-4 sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="mb-2 flex items-center justify-between"><h2 className="font-bold">{membersPanel === 'followers' ? `Followers · ${followersCount}` : membersPanel === 'following' ? `Following · ${followingCount}` : membersPanel === 'blocked' ? 'Blocked users' : 'Discover people'}</h2><button onClick={() => setMembersPanel('')} aria-label="Close"><X size={20} /></button></header>
            {followersForPanel.length ? followersForPanel.map((member) => renderMemberRow(member, membersPanel)) : <p className="py-12 text-center text-sm text-[#8A8A8A]">{membersPanel === 'followers' ? 'No followers yet.' : membersPanel === 'following' ? 'Not following anyone yet.' : 'No profiles to show.'}</p>}
          </section>
        </div>
      )}

      {(closeFriendsOpen || hideStoryOpen) && (
        <div className="fixed inset-0 z-[82] flex items-end justify-center bg-black/75 sm:items-center" onClick={() => { setCloseFriendsOpen(false); setHideStoryOpen(false); }}>
          <section className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-zinc-800 bg-[#171717] p-4 sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="mb-3 flex items-center justify-between">
              <div><h2 className="font-bold">{closeFriendsOpen ? 'Close Friends' : 'Hide story from'}</h2><p className="mt-1 text-xs text-[#8A8A8A]">Choose from people who follow you.</p></div>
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
            }) : <p className="py-12 text-center text-sm text-[#8A8A8A]">You need followers to manage this list.</p>}
          </section>
        </div>
      )}

      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-[86] flex items-end justify-center bg-black/80 p-3 sm:items-center" onClick={() => !deleteAccountBusy && setDeleteConfirmOpen(false)}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="delete-account-title" className="w-full max-w-sm rounded-2xl border border-rose-500/30 bg-[#121212] p-5" onClick={(event) => event.stopPropagation()}>
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-500/15 text-rose-300"><Trash2 size={20} /></span>
            <h2 id="delete-account-title" className="mt-3 text-lg font-bold">Delete your account?</h2>
            <p className="mt-2 text-sm leading-6 text-zinc-300">Your profile, Reels, posts, messages and trips will be permanently deleted. Companions on your trips will no longer see you. This cannot be undone.</p>
            <label className="mt-4 block text-xs font-semibold text-zinc-400">Type <strong className="text-white">DELETE</strong> to confirm
              <input value={deleteAccountText} onChange={(event) => setDeleteAccountText(event.target.value)} autoComplete="off" autoCapitalize="characters" placeholder="DELETE" className="mt-1 h-11 w-full rounded-lg border border-white/[0.07] bg-[#0A0A0A] px-3 text-sm text-white outline-none focus:border-rose-500" />
            </label>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" disabled={deleteAccountBusy} onClick={() => setDeleteConfirmOpen(false)} className="h-11 rounded-lg border border-white/[0.07] text-sm font-semibold disabled:opacity-50">Cancel</button>
              <button type="button" disabled={deleteAccountText.trim() !== 'DELETE' || deleteAccountBusy} onClick={() => void deleteAccount()} className="h-11 rounded-lg bg-rose-700 text-sm font-semibold disabled:opacity-40">{deleteAccountBusy ? 'Deleting…' : 'Delete forever'}</button>
            </div>
          </section>
        </div>
      )}

      {editOpen && (
        <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/75 sm:items-center" onClick={() => !editSaving && setEditOpen(false)}>
          <form onSubmit={saveProfile} className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-2xl border border-zinc-800 bg-[#171717] p-5 sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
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
              <span className="mt-1 block text-right text-[11px] text-[#8A8A8A]">{editForm.bio.length}/150</span>
            </label>
            {profile && Object.prototype.hasOwnProperty.call(profile, 'travel_interests') && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-zinc-400">Travel interests <span className="font-normal text-[#8A8A8A]">· up to 10</span></p>
                  <ChipToggleGroup
                    label="Travel interests"
                    options={TRAVEL_INTERESTS}
                    value={editForm.travel_interests}
                    max={10}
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
        <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/75 sm:items-center" onClick={() => !noteSaving && setNoteOpen(false)}>
          <form onSubmit={saveNote} className="w-full max-w-md space-y-4 rounded-t-2xl border border-zinc-800 bg-[#171717] p-5 sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between"><h2 className="font-bold">Profile note</h2><button type="button" onClick={() => setNoteOpen(false)} aria-label="Close"><X size={20} /></button></header>
            <textarea autoFocus maxLength={60} value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} placeholder="Share a thought…" rows={3} className="w-full resize-none rounded-lg border border-zinc-700 bg-black p-3 text-sm outline-none focus:border-sky-500" />
            <p className="text-right text-xs text-[#8A8A8A]">{noteDraft.length}/60 · visible for 24 hours</p>
            <button disabled={noteSaving} className="h-11 w-full rounded-lg bg-sky-500 font-semibold disabled:opacity-50">{noteSaving ? 'Saving…' : 'Share note'}</button>
            {noteIsActive && <button type="button" disabled={noteSaving} onClick={() => void saveNote(undefined, '')} className="w-full py-2 text-sm text-rose-300">Remove note</button>}
          </form>
        </div>
      )}

      {highlightOpen && (
        <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/75 sm:items-center" onClick={() => !highlightSaving && setHighlightOpen(false)}>
          <form onSubmit={createHighlight} className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-zinc-800 bg-[#171717] p-5 sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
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
                    <img src={story.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    {highlightStoryIds.includes(story.id) && <span className="absolute right-1 top-1 rounded-full bg-sky-500 p-1"><Check size={12} /></span>}
                  </button>
                ))}</div>
              : <p className="py-5 text-sm text-[#8A8A8A]">Upload a story before creating a highlight.</p>}
            <button disabled={highlightSaving || !ownStoryIds.length} className="h-11 w-full rounded-lg bg-sky-500 font-semibold disabled:opacity-50">{highlightSaving ? 'Creating…' : 'Create highlight'}</button>
          </form>
        </div>
      )}

      {!!profileDetail && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/80 sm:items-center" onClick={() => setProfileDetail(null)}>
          <section className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-zinc-800 bg-[#121212] sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-3"><h2 className="font-bold">{profileDetail.detail_kind === 'reel' ? 'Reel' : 'Post'}</h2><button onClick={() => setProfileDetail(null)} aria-label="Close"><X size={20} /></button></header>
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
                    <button disabled={detailBusy} onClick={() => void undoProfileRepost()} className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                      <Repeat2 size={18} />Undo repost
                    </button>
                  )}
                </div>
                <button disabled={detailBusy} onClick={() => void toggleDetailSave()} aria-label={detailSaved ? 'Remove from saved' : 'Save'}><Bookmark size={22} fill={detailSaved ? 'currentColor' : 'none'} /></button>
              </div>
              <p className="mt-3 text-left text-sm font-semibold">{profileDetail.likes_count || 0} {(profileDetail.likes_count || 0) === 1 ? 'like' : 'likes'}</p>
              {profileDetail.caption && <p className="mt-2 text-left text-sm"><span className="mr-2 font-semibold">{profileDetail.username || username}</span>{renderBio(profileDetail.caption)}</p>}
              <p className="mt-2 text-left text-[11px] uppercase text-[#8A8A8A]">{relativeTime(profileDetail.created_at)}</p>
              <div className="mt-4 space-y-3 border-t border-zinc-800 pt-3">
                {detailLoading ? <SkeletonGroup label="Loading comments"><ListRowSkeleton rows={2} /></SkeletonGroup> : detailComments.map((comment) => (
                  <p key={comment.id} className="text-left text-sm"><span className="mr-2 font-semibold">{comment.username || 'Member'}</span>{comment.body}<span className="ml-2 text-xs text-[#8A8A8A]">{relativeTime(comment.created_at)}</span></p>
                ))}
                {!detailLoading && !detailComments.length && <p className="text-sm text-[#8A8A8A]">No comments yet.</p>}
              </div>
              <form onSubmit={submitDetailComment} className="mt-4 flex gap-2 border-t border-zinc-800 pt-3">
                <Avatar profile={displayProfile} size="h-8 w-8" />
                <input value={detailComment} onChange={(event) => setDetailComment(event.target.value)} placeholder="Add a comment…" maxLength={2000} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#8A8A8A]" />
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
            <header className="safe-top-header absolute left-0 right-0 top-0 z-10 flex items-center gap-3 px-4 pb-4">
              <button onClick={() => setHighlightDetail(null)} aria-label="Close"><ChevronLeft size={24} /></button>
              <Avatar profile={displayProfile} size="h-9 w-9" />
              <div><p className="text-sm font-semibold">{username ? `@${username}` : displayProfile?.full_name}</p><p className="text-xs text-zinc-400">{highlightDetail.title}</p></div>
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
