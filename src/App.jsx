import { MusicSegmentPlayer } from './MusicSegmentPlayer';
import ErrorBoundary from './ErrorBoundary';
import { MAX_VIDEO_UPLOAD_BYTES, prepareMediaForUpload } from './mediaUploadUtils';
import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ChevronLeft, MessageCircle, Search, Plus, Send, X, Check,
  CheckCircle2, AlertCircle, Heart, Bookmark, Music2, Star, MoreHorizontal,
  Download, Share2, Route, ImagePlus, Users, ShieldCheck, Phone, AtSign, Eye, Link2, UserPlus,
  CircleFadingPlus, ListChecks, MapPin, Play, ShieldAlert, CalendarDays
} from 'lucide-react';
import { supabase } from './supabase';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { App as CapApp } from '@capacitor/app';
import { placeNameOf, TRAVEL_PROFILE_COLUMNS, formatDateRange, isMissingSchemaError, tripTitleOf } from './tripUtils';
import SideRail from './desktop/SideRail';
import HomeRail from './desktop/HomeRail';
import SignInShowcase from './desktop/SignInShowcase';
import { useWideLayout } from './desktop/wide';
import { EmptyState, ListRowSkeleton, PostSkeleton, SkeletonGroup, TripCardSkeleton, VerifiedBadge } from './travelUi';
import { ExpandableCaption, FeedMedia } from './FeedMedia';
import { tasteScore } from './travelTopics';
import { useFollowAction } from './followActions';
import { buildDirectMessageRow, dmError, dmUnavailableText, formatSupabaseError, insertDirectMessage, insertMessageRow, newMessageId, openDmThread } from './dmApi';
import { STORY_REACTIONS, storyReactionBody, storyReplyBody } from './storyReplies';
import { selectGroupChats } from './groupApi';
import { listCommunities, sendCommunityMessage } from './communitiesApi';
import { backLayerCount, subscribeBackLayers, useBackLayer } from './backStack';
import { LOCATION_SHEET_EVENT, openLocationSheet } from './components/locationSheet';
import PlaceInput from './components/PlaceInput';
import { installAudioPlaybackManager, pauseAllMedia } from './audio/AudioPlaybackManager';
import MentionInput from './reels/MentionInput';
import TopicPicker from './components/TopicPicker';
import NotificationQuickActions from './NotificationQuickActions';
import { compactCount, profileIdByUsername, recordQualifiedReelView, reelLink, sendReelFeedback, setReelRepost, timeAgo } from './reels/reelsApi';
import {
  HOME_FEED_PAGE, addPostTags, fetchHomeFeed, fetchPostTags, homeFeedMode, isPostId, postLink, setFeedItemHidden, setMuted
} from './home/homeApi';
import { CaughtUpCard, CommunityFeed, FeedModeBar, FeedNotice, ModeEmpty, NewPostsPill, PullIndicator, RepostChoiceSheet, TripFeedCard } from './home/HomeFeedParts';
import SuggestedCommunities from './SuggestedCommunities';
import { PollEditor, PostPoll, QuoteEmbed } from './home/PostExtras';
import { useSeenOnce } from './home/usePostExtras';
import {
  POLL_MAX, POLL_MIN, cleanPollOptions, dbReason, fetchCommunityDiscussions, fetchPostPolls, fetchQuotedItems, pollWithVote,
  recordPostView, requestTripJoin, setPostNotInterested, setPostPoll, votePostPoll
} from './home/socialApi';
import { usePullToRefresh } from './home/usePullToRefresh';
import { resetHiddenAuthors, setHiddenAuthors, useHiddenAuthors } from './hiddenAuthors';
import SideDrawer from './SideDrawer';
import MenuHub from './drawer/MenuHub';
import { FEATURES } from './featureFlags';
import AccountLifecycleGate from './AccountLifecycleGate';
import { readTravelStyle } from './travelStyle';
import { digilockerReady, finishDigilocker, isDigilockerReturn } from './digilocker';
import WelcomeFlow from './WelcomeFlow';
import ProfileLinkCard from './ProfileLinkCard';
import TripLinkCard from './TripLinkCard';
import { appLinkFrom, forgetTripLink, leaveTripLinkAddress, pendingTripLink, rememberTripLink, tripCodeFrom, tripIdForCode } from './tripLink';
import { forgetProfileLink, leaveProfileLinkAddress, pendingProfileLink, profileHandleFrom, profileIdForHandle, rememberProfileLink } from './profileLink';
import { APP_PATH, moveOffHomePath, openWebsite } from './website/siteRoute.js';
import { fetchSafetySettings, istDayKey, saveSafetySettings } from './safetyApi';
import { isNetworkError, userError } from './userMessages';
import { NETWORK_SETTLE_MS, createRetryPacer, notReadyError, readyToLoad } from './backgroundRetry';
import LiveBanner from './LiveBanner';
import { useChatAlerts } from './useChatAlerts';
import { useRequestChats } from './messages/messageRequests';
import { useChatInboxPrefs } from './chatInboxPrefs';
import { playMessageChime, readDevicePrefs, useDevicePrefs } from './devicePrefs';
import { APP_FRAME, DEVICE_FRAME } from './appFrame';
import MessagesIcon from './MessagesIcon';
import RepostIcon from './RepostIcon';
import ReelsIcon from './ReelsIcon';
import { ExploreIcon, HomeIcon, SearchIcon } from './NavIcons';
import { shareWithDevice } from './deviceShare';
import {
  CHANNELS, clearSystemNotification, onSystemNotificationTap, prepareSystemNotifications, showSystemNotification
} from './systemNotifications';
import {
  clearPushNotification, forgetPushRegistration, pushReachesThisPhone, removePushRegistration, usePushNotifications
} from './pushNotifications';

const ReelsSection = lazy(() => import('./ReelsSection'));
const ProfileSection = lazy(() => import('./ProfileSection'));
const MessagesSection = lazy(() => import('./MessagesSection'));
const CommunitiesSection = lazy(() => import('./CommunitiesSection'));
const PublicProfileSection = lazy(() => import('./PublicProfileSection'));
const SearchSection = lazy(() => import('./SearchSection'));
const MediaEditorStudio = lazy(() => import('./MediaEditorStudio'));
const TripsSection = lazy(() => import('./TripsSection'));
const JourneyTracker = lazy(() => import('./JourneyTracker'));
const CreateTripSheet = lazy(() => import('./CreateTripSheet'));
const VerificationSheet = lazy(() => import('./VerificationSheet'));
const AdminReviewScreen = lazy(() => import('./AdminReviewScreen'));
const TravelOnboarding = lazy(() => import('./TravelOnboarding'));
const CompanionsScreen = lazy(() => import('./CompanionsScreen'));
const ConnectScreen = lazy(() => import('./ConnectScreen'));
const InfoScreen = lazy(() => import('./InfoScreens'));
const TravelPreferencesScreen = lazy(() => import('./TravelPreferencesScreen'));
const SupportFeedbackScreen = lazy(() => import('./drawer/SupportFeedbackScreen'));
const SavedHub = lazy(() => import('./drawer/SavedHub'));
const CreatorStudioSheet = lazy(() => import('./CreatorStudioSheet'));
const LegalReaderScreen = lazy(() => import('./legal/LegalReaderScreen'));
// What the legal reader can open (kept here so the documents' text stays out of the main bundle).
const LEGAL_READER_DOCS = new Set(['terms', 'privacy', 'other', 'guidelines', 'retention', 'open-source', 'creator-terms']);
const SettingsScreen = lazy(() => import('./SettingsScreen'));
const PostViewer = lazy(() => import('./PostViewer'));
const InAppLocationSheet = lazy(() => import('./components/InAppLocationSheet'));
const PostCommentsSheet = lazy(() => import('./home/PostCommentsSheet'));
const PostInsightsSheet = lazy(() => import('./home/PostInsightsSheet'));
const ReelCommentsSheet = lazy(() => import('./reels/ReelCommentsSheet'));
const StoryViewersSheet = lazy(() => import('./home/StoryViewersSheet'));
const StoryEmojiDrawer = lazy(() => import('./StoryEmojiDrawer'));
const ReportSheet = lazy(() => import('./ReportSheet'));
const EditPostSheet = lazy(() => import('./home/PostEditSheets').then((module) => ({ default: module.EditPostSheet })));
const TagPeopleSheet = lazy(() => import('./home/PostEditSheets').then((module) => ({ default: module.TagPeopleSheet })));
const TripLinkSheet = lazy(() => import('./home/PostEditSheets').then((module) => ({ default: module.TripLinkSheet })));

const socialFeedCache = new Map();
const TAB_FALLBACK = (
  <SkeletonGroup label="Loading" className="h-full bg-cp-bg pt-3">
    <ListRowSkeleton rows={6} />
  </SkeletonGroup>
);

const NATIVE_OAUTH_CALLBACK_URL = 'me.caspianpal.app://login-callback';
const EMPTY_IDS = [];
// Stories disappear 24 hours after they are shared.
const storyExpiresAt = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

// Supabase keeps a signed-in session in localStorage (sb-<project>-auth-token). Reading it before the
// first render lets the app pick the right first screen instead of flashing a spinner.
const readStoredSession = () => {
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (!key?.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
      const stored = JSON.parse(window.localStorage.getItem(key) || 'null');
      if (stored?.user?.id && stored.refresh_token) return stored;
    }
  } catch {
    // Storage can be blocked (private mode, strict settings) or hold bad JSON: start signed out.
  }
  return null;
};

// The member's profile basics from their last visit, so a returning member opens straight into
// the feed while the saved sign-in is confirmed in the background. Removed on sign-out.
const BOOT_PROFILE_KEY = 'caspian.boot-profile';
const readBootProfile = () => {
  try {
    return JSON.parse(window.localStorage.getItem(BOOT_PROFILE_KEY) || 'null');
  } catch {
    return null;
  }
};
const writeBootProfile = (user) => {
  try {
    window.localStorage.setItem(BOOT_PROFILE_KEY, JSON.stringify({
      id: user.id, username: user.username || '', name: user.name || '', avatar_url: user.avatar_url || ''
    }));
  } catch {
    // Storage full or blocked: the next launch shows the splash for a moment instead.
  }
};
const clearBootProfile = () => {
  try {
    window.localStorage.removeItem(BOOT_PROFILE_KEY);
  } catch {
    // Nothing to clear when storage is blocked.
  }
};

// How long a sign-in may wait for the profile before the app opens anyway (it fills in later).
const SIGN_IN_WAIT_MS = 6000;

const toUser = (u) => ({
  id: u.id,
  name: u.user_metadata?.name || u.user_metadata?.full_name || u.email || u.phone || 'Member',
  email: u.email || '',
  phone: u.phone ? '+' + u.phone.replace('+', '') : '',
  username: u.user_metadata?.username || '',
  avatar_url: u.user_metadata?.avatar_url || u.user_metadata?.picture || '',
  dob: u.user_metadata?.dob || 'Not set'
});
// The `profiles` row wins over what Google sent at sign-up.
const withProfile = (user, profile) => ({
  ...user,
  username: profile?.username || user.username,
  name: profile?.full_name || user.name,
  avatar_url: profile?.avatar_url || user.avatar_url
});
// Turns an OAuth redirect error into a sentence people can read ('' when the URL has no error).
// The provider's description is used when there is one; "access_denied" alone means sign-in was cancelled.
const oauthErrorMessage = (url) => {
  const hashParams = new URLSearchParams(url.hash.slice(1));
  const code = url.searchParams.get('error') || hashParams.get('error') || '';
  const description = url.searchParams.get('error_description') || hashParams.get('error_description') || '';
  if (description) return `Google sign-in failed. ${description}`;
  if (!code) return '';
  return code === 'access_denied'
    ? 'Google sign-in was cancelled. Try again.'
    : 'Google sign-in failed. Try again.';
};

const hasOAuthCallbackUrl = () => {
  const url = new URL(window.location.href);
  const hashParams = new URLSearchParams(url.hash.slice(1));
  return Boolean(url.searchParams.get('code') || hashParams.get('access_token') || oauthErrorMessage(url));
};

// What the first frame shows:
// - back from Google (OAuth callback in the URL): "Signing you in..."
// - a saved sign-in and a remembered profile: the feed, straight away
// - a saved sign-in but no remembered profile (first launch after this update): the launch splash
// - nothing saved: the welcome screen
const readBootState = () => {
  if (hasOAuthCallbackUrl()) return { user: null, oauth: true, splash: false };
  const stored = readStoredSession();
  if (!stored) return { user: null, oauth: false, splash: false };
  const remembered = readBootProfile();
  if (remembered?.id !== stored.user.id) return { user: null, oauth: false, splash: true };
  const user = withProfile(toUser(stored.user), {
    username: remembered.username, full_name: remembered.name, avatar_url: remembered.avatar_url
  });
  return { user, oauth: false, splash: false };
};

const LOGO_SRC = `${import.meta.env.BASE_URL}app-logo.png`;

// Same markup and classes as the splash in index.html, so the hand-over from page load to the app
// is invisible. With a label (Google sign-in) a small spinner and the label sit under the logo.
const LaunchSplash = ({ label = '' }) => (
  <div className="cp-launch" role="status" aria-live="polite" aria-label={label || 'Opening Caspian Pal'}>
    <img className="cp-launch-logo" src={LOGO_SRC} alt="" width="160" height="160" />
    {label && (
      <div className="absolute inset-x-0 flex flex-col items-center gap-3" style={{ top: 'calc(50% + 108px)' }}>
        <span aria-hidden className="h-6 w-6 animate-spin rounded-full border-[3px] border-white/15 border-t-[#2563EB]" />
        <p className="text-sm font-medium text-cp-sub">{label}</p>
      </div>
    )}
  </div>
);

const SOCIAL_MEDIA_BUCKET = 'social-media';
const REELS_BUCKET = 'reels';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_POST_IMAGES = 10;
// Home "For You": recent posts and Reels from people you follow come first (boosted for 72
// hours), then travel content matching your interests and places, weighted by engagement and
// recency. Ranking inputs are frozen when a page loads (rank_*), so liking or following
// something never reshuffles cards you are looking at.
const FOLLOWED_BOOST_HOURS = 72;
const forYouScore = (item, viewerId, taste) => {
  const created = new Date(item.created_at).getTime() || 0;
  const reference = item.rank_loaded_at || created;
  const ageHours = Math.max(0, (reference - created) / 3_600_000);
  const followed = item.user_id === viewerId || item.rank_followed;
  let score = 0;
  if (followed) {
    score += ageHours <= FOLLOWED_BOOST_HOURS ? 60 + 40 * (1 - ageHours / FOLLOWED_BOOST_HOURS) : 8;
  }
  score += Math.min(tasteScore(item, taste), 4) * 12;
  const likes = Number(item.rank_likes ?? item.likes_count) || 0;
  const comments = Number(item.rank_comments ?? item.comments_count) || 0;
  const views = Number(item.rank_views ?? item.views_count) || 0;
  score += Math.log1p(likes + comments * 2 + views * 0.1) * 4;
  score += 20 * Math.exp(-ageHours / 48);
  return score;
};
const FEED_PAGE_SIZE = 10;
// Live changes that only update a card in place, and the quiet wait before a first-page refresh
// for new posts, stories and follows (several changes close together share one refresh).
const LIVE_POST_FIELDS = ['likes_count', 'comments_count', 'caption', 'location', 'trip_id', 'edited_at', 'views_count'];
const LIVE_REFRESH_MS = 4000;
const FEED_POST_COLUMNS_LEGACY = 'id, user_id, username, avatar_url, media_paths, caption, location, likes_count, comments_count, music_title, music_artist, music_cover, music_preview_url, music_start_sec, music_duration, media_edits, created_at';
const FEED_POST_COLUMNS = `${FEED_POST_COLUMNS_LEGACY}, trip_id, edited_at`;
// Polls, quotes and views (20261231130000).
const FEED_POST_COLUMNS_SOCIAL = `${FEED_POST_COLUMNS}, has_poll, quote_kind, quoted_post_id, quoted_trip_id, views_count`;
const FEED_PROFILE_COLUMNS = 'id, username, full_name, avatar_url, is_private, privacy_settings, blocked_users, muted_users, close_friends';
const FEED_REEL_COLUMNS = 'id, user_id, username, avatar_url, media_type, media_paths, video_path, cover_path, caption, topic, location, audio_track, trial_reel, likes_count, comments_count, views_count, created_at';

const toFeedPost = (row) => ({
  ...row,
  kind: 'post',
  media: (row.media_paths || []).map((path) =>
    supabase.storage.from(SOCIAL_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl
  )
});
const toFeedReel = (row) => {
  const paths = row.media_paths?.length ? row.media_paths : row.video_path ? [row.video_path] : [];
  return {
    ...row,
    kind: 'reel',
    media_urls: paths.map((path) => supabase.storage.from(REELS_BUCKET).getPublicUrl(path).data.publicUrl),
    cover_url: row.cover_path ? supabase.storage.from(REELS_BUCKET).getPublicUrl(row.cover_path).data.publicUrl : ''
  };
};
const toStory = (row) => ({
  ...row,
  image: supabase.storage.from(SOCIAL_MEDIA_BUCKET).getPublicUrl(row.media_path).data.publicUrl
});
// A background refresh reloads only the first page. It must not undo "load more" or move cards:
// cards still there keep their ranking inputs (rank_*) and take the new counts and text, cards from
// later pages stay, cards from the refreshed range that are gone (deleted, hidden, blocked) drop
// out, and new arrivals join the top, like your own new post. boundary: the oldest refreshed
// created_at (anything older belongs to a later page).
const RANK_KEYS = ['rank_page', 'rank_position', 'rank_loaded_at', 'rank_followed', 'rank_likes', 'rank_comments', 'rank_views'];
const mergeFirstPage = (previous, loaded, boundary) => {
  if (!previous.length) return loaded;
  const before = new Map(previous.map((item) => [item.id, item]));
  const loadedIds = new Set(loaded.map((item) => item.id));
  const fresh = loaded.map((item) => {
    const old = before.get(item.id);
    if (!old) return { ...item, rank_page: -1 };
    const kept = { ...item };
    RANK_KEYS.forEach((key) => { kept[key] = old[key]; });
    return kept;
  });
  const later = previous.filter((item) => !loadedIds.has(item.id) && new Date(item.created_at).getTime() < boundary);
  return [...fresh, ...later];
};
// One card per item. A page, a live refresh and your own new post can each carry a row the feed
// already has; the first copy stays.
const uniqueById = (items) => {
  const seen = new Set();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
};
const pageBoundary = (rows) => (rows.length < FEED_PAGE_SIZE
  ? -Infinity
  : Math.min(...rows.map((row) => new Date(row.created_at).getTime() || 0)));
// A background refresh of the ranked feed (get_home_feed) never moves or adds cards above where
// you are reading: cards on screen take their new counts and text in place, your own new posts
// join the top, and everyone else's new posts wait behind the "New posts" pill.
const mergeLiveRefresh = (previous, loaded, viewerId) => {
  const loadedById = new Map(loaded.map((item) => [item.id, item]));
  const before = new Set(previous.map((item) => item.id));
  const patched = previous.map((item) => {
    const next = loadedById.get(item.id);
    if (!next) return item;
    const kept = { ...next };
    RANK_KEYS.forEach((key) => { kept[key] = item[key]; });
    return kept;
  });
  const own = loaded.filter((item) => !before.has(item.id) && item.user_id === viewerId).map((item) => ({ ...item, rank_page: -1 }));
  return own.length ? [...own, ...patched] : patched;
};
// The newest repost the viewer may see names who reposted a card. The database already leaves out
// reposts of posts the viewer can't see; a block either way hides the name as well.
const repostFields = (postId, repostRows, profilesById, viewerId) => {
  const blocked = new Set(profilesById.get(viewerId)?.blocked_users || []);
  const postReposts = repostRows.filter((repost) => repost.post_id === postId);
  const shown = postReposts.find((repost) => repost.user_id === viewerId || (!blocked.has(repost.user_id)
    && !(profilesById.get(repost.user_id)?.blocked_users || []).includes(viewerId)));
  return {
    repost_count: postReposts.length,
    reposted_by_username: shown ? displayUsername(profilesById.get(shown.user_id)?.username, '') : ''
  };
};
// A story plays for 5 s, or for its music clip (5–90 s).
const storyDurationMs = (story) => (story?.music_preview_url
  ? Math.max(5, Math.min(90, Number(story.music_duration) || 5)) * 1000
  : 5000);
// A story like is a ❤️ row in story_reactions (the table that held the old emoji reactions).
const STORY_LIKE_EMOJI = '\u2764\uFE0F';
const TRIP_NOTIFICATION_TYPES = new Set(['trip_request', 'trip_request_accepted', 'trip_request_declined']);
// Government ID check results (20261231160000). Like trip notices they read on their own, and a tap
// opens the ID verification sheet.
// verification_submitted goes to admins only (20261231250000): a tap opens ID review.
const VERIFICATION_NOTIFICATION_TYPES = new Set(['verification_approved', 'verification_rejected', 'verification_revoked', 'verification_submitted']);
const NOTIFICATION_PREF_KEYS = {
  like: 'likes', story_like: 'likes', comment_like: 'likes', comment: 'comments', post_reply: 'comments',
  post_mention: 'mentions', post_tag: 'mentions', follow: 'new_followers',
  trip_request: 'trip_requests', trip_request_accepted: 'trip_requests', trip_request_declined: 'trip_requests',
  reel_like: 'likes', reel_comment: 'comments', reel_reply: 'comments', reel_mention: 'mentions', reel_new: 'new_reels'
};
// Activity on posts (20261231110000_home_pro_upgrade.sql). A tap opens the post, with its comments
// on the comment it is about; phones get every kind as a server push too.
const POST_COMMENT_NOTIFICATION_TYPES = new Set(['comment', 'post_reply', 'comment_like']);
// Reel activity, written by the database (20261231090000_reels_phase3.sql). A tap opens the Reel,
// with its comments when the notice is about one; phones also get these as server pushes.
const REEL_NOTIFICATION_TYPES = new Set(['reel_like', 'reel_comment', 'reel_reply', 'reel_mention', 'reel_new']);
const ACTIVITY_BADGE_ICONS = {
  like: Heart, story_like: Heart, comment_like: Heart, comment: MessageCircle, post_reply: MessageCircle,
  post_mention: AtSign, post_tag: UserPlus,
  reel_like: Heart, reel_comment: MessageCircle, reel_reply: MessageCircle, reel_mention: AtSign, reel_new: ReelsIcon,
  verification_approved: ShieldCheck, verification_rejected: ShieldAlert, verification_revoked: ShieldAlert,
  verification_submitted: ShieldCheck
};
// Titles for activity on the phone's notification shade and the in-app banner.
const ACTIVITY_TITLES = {
  trip_request: 'Trip join request',
  trip_request_accepted: 'Trip request accepted',
  trip_request_declined: 'Trip request declined',
  follow: 'New follower',
  like: 'New like',
  story_like: 'New like',
  comment: 'New comment',
  comment_like: 'New like',
  post_reply: 'New reply',
  post_mention: 'New mention',
  post_tag: 'New tag',
  reel_like: 'New like',
  reel_comment: 'New comment',
  reel_reply: 'New reply',
  reel_mention: 'New mention',
  reel_new: 'New Reel',
  verification_approved: 'ID verification',
  verification_rejected: 'ID verification',
  verification_revoked: 'ID verification',
  verification_submitted: 'ID verification'
};
// Repeats from one person read as one row in the panel: their likes within a day become
// "liked 4 of your posts" (or Reels), new Reels from one person "posted 3 new Reels", a follow
// shows once, and exact repeats of anything else (the same comment
// twice, the same request again) show the newest only. Rows come in newest first; each group keeps
// every id, so marking read and removing cover all of them.
const GROUP_WINDOW_MS = 24 * 60 * 60 * 1000;
const notificationGroupKey = (notification) => {
  const actor = notification.actor_id || notification.actor_username || '';
  if (['like', 'follow', 'reel_like', 'reel_new'].includes(notification.type)) return `${notification.type}|${actor}`;
  return [
    notification.type, actor, notification.post_id || '', notification.trip_id || '', notification.reel_comment_id || '',
    notification.post_comment_id || '', notification.text || ''
  ].join('|');
};
const groupNotifications = (rows) => {
  const groups = [];
  const latestByKey = new Map();
  for (const row of rows) {
    const key = notificationGroupKey(row);
    const group = latestByKey.get(key);
    if (group && Date.parse(group.latest.created_at) - Date.parse(row.created_at) <= GROUP_WINDOW_MS) {
      group.items.push(row);
      continue;
    }
    const fresh = { latest: row, items: [row] };
    latestByKey.set(key, fresh);
    groups.push(fresh);
  }
  return groups.map(({ latest, items }) => ({
    id: latest.id,
    latest,
    ids: items.map((item) => item.id),
    unread: items.some((item) => !item.is_read),
    postCount: new Set(items.map((item) => item.post_id).filter(Boolean)).size,
    reelCount: new Set(items.map((item) => item.reel_id).filter(Boolean)).size
  }));
};
const groupText = (group) => {
  const { type, text } = group.latest;
  if (type === 'like' && group.postCount > 1) return `liked ${group.postCount} of your posts`;
  if (type === 'reel_like' && group.reelCount > 1) return `liked ${group.reelCount} of your Reels`;
  if (type === 'reel_new' && group.reelCount > 1) return `posted ${group.reelCount} new Reels`;
  return text;
};
// Trip notifications already name who they are about; the others read "@name liked your post".
const activityText = (notification) => (
  TRIP_NOTIFICATION_TYPES.has(notification?.type) || VERIFICATION_NOTIFICATION_TYPES.has(notification?.type) || !notification?.actor_username
    ? notification?.text || ''
    : `${notification.actor_username} ${notification.text || ''}`.trim()
);
// Settings → Notifications → Filters: likes, comments, mentions, follows and story likes from people
// you don't follow, or who aren't verified, can be hidden. Trip requests always come through, and new
// Reels only come from people you follow.
const FILTERABLE_NOTIFICATION_TYPES = new Set([
  'like', 'comment', 'comment_like', 'post_reply', 'post_mention', 'post_tag', 'follow', 'story_like',
  'reel_like', 'reel_comment', 'reel_reply', 'reel_mention'
]);
// audience: { following: Set, verified: Set } of user ids.
const notificationAllowed = (notification, prefs, audience = null) => {
  if (prefs.paused) return false;
  const key = NOTIFICATION_PREF_KEYS[notification.type];
  const allowed = key ? prefs[key] !== false
    : TRIP_NOTIFICATION_TYPES.has(notification.type) || VERIFICATION_NOTIFICATION_TYPES.has(notification.type);
  if (!allowed || !audience || !notification.actor_id || !FILTERABLE_NOTIFICATION_TYPES.has(notification.type)) return allowed;
  if (prefs.only_following && !audience.following.has(notification.actor_id)) return false;
  if (prefs.only_verified && !audience.verified.has(notification.actor_id)) return false;
  return true;
};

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

/* ---------- app ---------- */
// One Home feed card. Memoized so typing a comment, opening the drawer or any other App state change
// does not re-render every card; a card re-renders only when its own item or flags change.
// `actions` is a stable object whose functions always call App's latest handlers.
const FeedCard = React.memo(function FeedCard({
  item,
  isOwn,
  isLiked,
  isSaved,
  isReposted,
  isFavorite,
  isFollowing,
  isPending,
  isSuggested,
  showFollowPill,
  isOnline,
  isMutedAuthor,
  followBusy,
  menuOpen,
  feedMuted,
  feedVideoPaused,
  feedAudioPaused = false,
  poll,
  pollBusy = false,
  quoted,
  actions
}) {
  const isReel = item.kind === 'reel';
  // A poll or a quote can be words only: then the words lead the card and stand in for photos.
  const hasMedia = isReel || (item.media?.length || 0) > 0;
  const textOnly = !hasMedia;
  const seenRef = useRef(null);
  useSeenOnce(seenRef, () => actions.recordFeedPostView(item.id), { enabled: textOnly });
  // The post menu opens below its button, or above it when a post low on the screen would push it
  // under the bottom bar. Measured before paint, so it never jumps.
  const menuRef = useRef(null);
  const [menuUp, setMenuUp] = useState(false);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menuOpen || !menu) { setMenuUp(false); return; }
    const frame = menu.closest('[data-app-frame]')?.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    const anchor = menu.parentElement.getBoundingClientRect();
    const roomBelow = (frame ? frame.bottom : window.innerHeight) - 96 - anchor.bottom;
    const roomAbove = anchor.top - (frame ? frame.top : 0) - 64;
    setMenuUp(box.height > roomBelow && box.height <= roomAbove);
  }, [menuOpen]);
  const itemKey = `${item.kind}-${item.id}`;
  const isVideo = isReel && item.media_type !== 'slideshow';
  const likesCount = Number(item.likes_count) || 0;
  const commentsCount = Number(item.comments_count) || 0;
  const likeItem = () => (isReel ? actions.toggleReelLike(item.id) : actions.toggleLike(item.id));
  const saveItem = () => (isReel ? actions.toggleReelSave(item.id) : actions.toggleSaved(item.id));
  const openAuthor = () => actions.setSelectedProfileId(item.user_id);
  // The place is a quiet line under the name that opens it in Search; a post linked to a trip gets
  // one compact pill with the trip's name and dates.
  const headerPlace = item.location || '';
  const subtitle = !isReel && item.trip ? 'Trip story' : headerPlace ? '' : isSuggested ? 'From the travel community' : '';
  const tripDates = item.trip?.start_date && item.trip?.end_date ? formatDateRange(item.trip) : '';
  const viewsCount = Number(item.views_count) || 0;
  const showViews = isReel || item.views_count != null;
  const likesHidden = Boolean(item.hide_like_counts) && !isOwn;
  const repostsCount = (isReel ? Number(item.reposts_count) : Number(item.repost_count)) || 0;
  const posted = timeAgo(item.created_at);
  // One row of icons with their counts beside them, like a native app: a count of 0 stays out.
  const actionClass = 'cp-hit flex h-10 items-center gap-1.5 px-1.5 text-[13px] font-semibold tabular-nums transition-[scale] duration-150 active:scale-90';
  return (
    <article aria-label={`${isReel ? 'Reel' : 'Post'} by ${item.username}`} className="relative border-b border-cp-line pb-3.5">
      <div className="flex items-center gap-2.5 py-2.5 pl-3 pr-1">
        <button type="button" onClick={openAuthor} aria-label={`Open ${item.username}'s profile`} className="relative h-9 w-9 shrink-0 rounded-full transition-transform active:scale-95 cp-hit">
          <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-cp-raised text-xs font-bold text-white">
            <AvatarImage src={item.avatar_url} initial={(item.username || 'M').slice(0, 1).toUpperCase()} className="h-full w-full rounded-full object-cover" />
          </span>
          {isOnline && <span aria-label="Active now" className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-cp-bg bg-emerald-400" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1">
            <button type="button" onClick={openAuthor} className="-my-3 flex min-w-0 py-3 text-sm font-semibold tracking-[-0.01em] text-white cp-hit"><span className="truncate">{item.username}</span></button>
            <VerifiedBadge verified={item.is_verified} size={14} />
            {isFavorite && <Star size={13} fill="currentColor" aria-label="Favorite" className="shrink-0 text-cp-ink-3" />}
            {posted && (
              <span data-post-time="" className="shrink-0 whitespace-nowrap text-[13px] text-cp-faint">
                <span aria-hidden>· </span>{posted}{item.edited_at ? ' · Edited' : ''}
              </span>
            )}
            {showFollowPill && (
              <button
                type="button"
                disabled={followBusy}
                aria-label={isFollowing ? `Unfollow ${item.username}` : isPending ? `Cancel follow request to ${item.username}` : `Follow ${item.username}`}
                onClick={() => void actions.toggleFeedFollow(item.user_id)}
                className={`ml-1 flex h-7 shrink-0 items-center text-[13px] font-semibold transition active:scale-95 disabled:opacity-60 ${isFollowing || isPending ? 'text-cp-sub' : 'text-cp-link'} cp-hit`}
              >
                {isFollowing ? 'Following' : isPending ? 'Requested' : 'Follow'}
              </button>
            )}
          </div>
          {headerPlace && (
            <button type="button" onClick={() => actions.openPlace(headerPlace)} aria-label={`Place: ${headerPlace}. Open the place`} data-post-place="" className="-my-1 flex max-w-full items-center gap-1 py-1 text-left text-[13px] font-medium leading-tight text-cp-ink-3 cp-hit">
              <MapPin size={13} strokeWidth={2.25} aria-hidden className="shrink-0 text-cp-link" />{!isReel && !item.trip && <span className="shrink-0 text-cp-sub">Route check-in ·</span>}<span className="truncate">{headerPlace}</span>
            </button>
          )}
          {subtitle && <p className="m-0 truncate text-xs leading-tight text-cp-sub">{subtitle}</p>}
          {!isReel && item.music_title && (
            <div className="flex min-w-0 max-w-full items-center gap-1 text-xs text-cp-sub">
              <Music2 size={11} aria-hidden className="shrink-0" />
              <span className="min-w-0 overflow-hidden"><span className="reel-marquee inline-block whitespace-nowrap">{item.music_title}{item.music_artist ? ` · ${item.music_artist}` : ''}</span></span>
            </div>
          )}
          {/* Reel cards: the label keeps its size and the audio name shortens, so they never overlap. */}
          {isReel && (
            <div data-reel-subheader className="flex min-w-0 items-center gap-1 text-xs leading-tight text-cp-sub">
              <span data-reel-badge className="flex shrink-0 items-center gap-1 font-semibold text-cp-ink-3">
                <Play size={9} fill="currentColor" aria-hidden />Reel
              </span>
              <span aria-hidden className="shrink-0">·</span>
              <span className="flex min-w-0 items-center gap-1">
                <Music2 size={11} aria-hidden className="shrink-0" />
                <span data-reel-audio className="min-w-0 truncate">{item.audio_track || 'Original audio'}</span>
              </span>
            </div>
          )}
        </div>
        <div className="relative" data-post-menu-open={menuOpen ? 'true' : undefined}>
          <button type="button" aria-label={`More options for ${item.username}'s ${isReel ? 'Reel' : 'post'}`} onClick={() => actions.setOpenPostMenuId((id) => id === itemKey ? null : itemKey)} className="flex h-10 w-10 items-center justify-center text-white cp-hit">
            <MoreHorizontal size={21} />
          </button>
          {menuOpen && (
            <div ref={menuRef} className={`absolute right-1 z-20 w-56 overflow-hidden rounded-2xl bg-cp-raised py-1 shadow-[0_16px_40px_rgba(0,0,0,0.45)] ${menuUp ? 'bottom-full' : 'top-full'}`}>
              {!isOwn && <button onClick={() => { void actions.toggleFeedFollow(item.user_id); actions.setOpenPostMenuId(null); }} className="w-full truncate px-4 py-3 text-left text-sm leading-5 font-semibold text-zinc-100 hover:bg-white/5">{isFollowing ? `Unfollow ${item.username}` : isPending ? 'Cancel follow request' : `Follow ${item.username}`}</button>}
              <button onClick={() => { saveItem(); actions.setOpenPostMenuId(null); }} className="w-full px-4 py-3 text-left text-sm leading-5 text-zinc-100 hover:bg-white/5">{isSaved ? 'Remove from Saved' : 'Save'}</button>
              <button onClick={() => { actions.toggleFavorite(item.user_id); actions.setOpenPostMenuId(null); }} className="w-full px-4 py-3 text-left text-sm leading-5 text-zinc-100 hover:bg-white/5">{isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}</button>
              {!isOwn && <button onClick={() => { actions.toggleMute(item.user_id); actions.setOpenPostMenuId(null); }} className="w-full px-4 py-3 text-left text-sm leading-5 text-zinc-100 hover:bg-white/5">{isMutedAuthor ? 'Unmute' : 'Mute'}</button>}
              {isOwn && !isReel && <button onClick={() => { actions.openInsights(item.id); actions.setOpenPostMenuId(null); }} data-menu-insights="" className="w-full px-4 py-3 text-left text-sm leading-5 text-zinc-100 hover:bg-white/5">View insights</button>}
              {isOwn && !isReel && <button onClick={() => actions.editPost(item)} className="w-full px-4 py-3 text-left text-sm leading-5 text-zinc-100 hover:bg-white/5">Edit post</button>}
              <button onClick={() => void actions.copyItemLink(item)} className="w-full px-4 py-3 text-left text-sm leading-5 text-zinc-100 hover:bg-white/5">Copy link</button>
              {isOwn && !isReel && <button onClick={() => { void actions.deletePost(item); actions.setOpenPostMenuId(null); }} className="w-full px-4 py-3 text-left text-sm leading-5 font-semibold text-rose-400 hover:bg-white/5">Delete</button>}
              {!isOwn && <button onClick={() => { void actions.markNotInterested(item); actions.setOpenPostMenuId(null); }} className="w-full px-4 py-3 text-left text-sm leading-5 text-zinc-100 hover:bg-white/5">Not interested in this {isReel ? 'Reel' : 'post'}</button>}
              {!isOwn && <button onClick={() => actions.reportItem(item)} className="w-full px-4 py-3 text-left text-sm leading-5 text-rose-300 hover:bg-white/5">Report {isReel ? 'Reel' : 'post'}</button>}
              {!isOwn && <button onClick={() => { void actions.hidePost(item); actions.setOpenPostMenuId(null); }} className="w-full px-4 py-3 text-left text-sm leading-5 text-rose-300 hover:bg-white/5">Hide</button>}
            </div>
          )}
        </div>
      </div>
      {!isReel && item.repost_count > 0 && item.reposted_by_username && (
        <p className="m-0 flex items-center gap-1.5 px-3 pb-2 text-xs text-cp-sub">
          <RepostIcon size={13} />
          Reposted by {item.reposted_by_username.replace(/^@/, '')}
        </p>
      )}

      {textOnly && (
        <div ref={seenRef} data-text-post className="px-3 pb-1">
          <ExpandableCaption lead username={item.username} text={item.caption} onOpenTag={actions.openTag} onOpenMention={(name) => void actions.openMention(name)} />
          {item.has_poll && <PostPoll poll={poll} busy={pollBusy} isOwn={isOwn} onVote={(optionId) => void actions.votePoll(item.id, optionId)} />}
          {item.quote_kind && <QuoteEmbed kind={item.quote_kind} original={quoted} onOpen={quoted ? () => actions.openQuoted(item.quote_kind, quoted) : null} />}
        </div>
      )}
      {hasMedia && (
        <FeedMedia
          kind={item.kind}
          bleed
          urls={isReel ? item.media_urls : item.media}
          isVideo={isVideo}
          poster={isReel ? item.cover_url : ''}
          label={`${isReel ? 'Reel' : 'Post'} by ${item.username}`}
          muted={feedMuted}
          onToggleMute={() => actions.setFeedMuted((value) => !value)}
          onMuteRequired={() => actions.setFeedMuted(true)}
          paused={feedVideoPaused}
          audioPaused={feedAudioPaused}
          onDoubleTap={() => { if (!isLiked) void likeItem(); }}
          onView={isReel ? () => void actions.recordFeedReelView(item.id) : () => actions.recordFeedPostView(item.id)}
          onWatched={isVideo ? (seconds) => void actions.recordFeedReelWatch(item.id, seconds) : null}
          onOpen={isReel ? () => actions.openFeedReel(item.id) : null}
        >
          {!isReel && item.music_preview_url && <MusicSegmentPlayer
            src={item.music_preview_url}
            title={item.music_title}
            artist={item.music_artist}
            startSec={item.music_start_sec}
            duration={item.music_duration}
            volume={item.media_edits?.musicVolume ?? 100}
            className="absolute bottom-3 right-3 z-10"
          />}
        </FeedMedia>
      )}

      <div data-post-actions="" className="flex items-center gap-1 px-1.5 pt-1.5 text-white">
        <button type="button" aria-label={isLiked ? 'Unlike' : 'Like'} aria-pressed={isLiked} onClick={() => void likeItem()} className={`${actionClass} ${isLiked ? 'text-rose-500' : ''}`}>
          <Heart size={24} strokeWidth={1.75} fill={isLiked ? 'currentColor' : 'none'} />
          {!likesHidden && likesCount > 0 && <span aria-hidden data-like-count="" className="text-white">{compactCount(likesCount)}</span>}
        </button>
        <button type="button" aria-label="Comments" onClick={() => void actions.openComments(item.id, item.kind)} className={actionClass}>
          <MessageCircle size={23} strokeWidth={1.75} />
          {commentsCount > 0 && <span aria-hidden data-comment-count="">{compactCount(commentsCount)}</span>}
        </button>
        <button type="button" aria-label={`Share ${isReel ? 'Reel' : 'post'}`} onClick={() => (isReel ? actions.openReelShare(item) : actions.openShare(item.id))} className={actionClass}>
          <Share2 size={22} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          aria-label={isReposted ? 'Undo repost' : 'Repost'}
          aria-pressed={isReposted}
          onClick={() => (isReel ? actions.toggleReelRepost(item.id) : actions.openRepostChoice(item))}
          className={`${actionClass} ${isReposted ? 'text-cp-link' : ''}`}
        >
          <RepostIcon size={22} strokeWidth={1.75} active={isReposted} />
          {repostsCount > 0 && <span aria-hidden data-repost-count="">{compactCount(repostsCount)}</span>}
        </button>
        <button type="button" data-save-button aria-label={isSaved ? 'Remove from Saved' : 'Save'} aria-pressed={isSaved} onClick={() => void saveItem()} className={`${actionClass} ml-auto`}>
          <Bookmark size={23} strokeWidth={1.75} fill={isSaved ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="px-3">
        <p className="sr-only">
          {likesHidden ? 'Likes hidden' : `${likesCount.toLocaleString()} ${likesCount === 1 ? 'like' : 'likes'}`}, {commentsCount.toLocaleString()} {commentsCount === 1 ? 'comment' : 'comments'}
        </p>
        {(showViews || (isOwn && !isReel)) && (
          <p className="m-0 flex items-center gap-1.5 text-xs tabular-nums text-cp-sub">
            {showViews && <span data-views="">{viewsCount.toLocaleString()} {viewsCount === 1 ? 'view' : 'views'}</span>}
            {likesHidden && <span>{showViews ? '· ' : ''}Likes hidden</span>}
            {isOwn && !isReel && <button type="button" data-insights-link="" onClick={() => actions.openInsights(item.id)} className="font-semibold text-cp-link cp-hit">{showViews ? '· ' : ''}Insights</button>}
          </p>
        )}
        {hasMedia && <ExpandableCaption username={item.username} text={item.caption} onOpenProfile={openAuthor} onOpenTag={actions.openTag} onOpenMention={(name) => void actions.openMention(name)} />}
        {hasMedia && !isReel && item.has_poll && <PostPoll poll={poll} busy={pollBusy} isOwn={isOwn} onVote={(optionId) => void actions.votePoll(item.id, optionId)} />}
        {hasMedia && !isReel && item.quote_kind && <QuoteEmbed kind={item.quote_kind} original={quoted} onOpen={quoted ? () => actions.openQuoted(item.quote_kind, quoted) : null} />}
        {!isReel && item.tagged?.length > 0 && (
          <p className="mt-1 text-left text-xs text-cp-sub">
            With{' '}
            {item.tagged.map((person, index) => (
              <React.Fragment key={person.id}>
                {index > 0 && ', '}
                <button type="button" onClick={() => actions.setSelectedProfileId(person.id)} className="font-semibold text-cp-ink">{person.username}</button>
              </React.Fragment>
            ))}
          </p>
        )}
        {!isReel && item.trip && (
          <div className="cp-dock-glass mt-2.5 rounded-2xl p-3" data-post-journey="">
            <p className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 text-[12px] font-semibold">
              {item.trip.destination && (
                <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-[#2563EB]/[0.12] px-2.5 py-1 text-cp-link" data-post-route="">
                  <Route size={12} aria-hidden className="shrink-0" /><span className="truncate">{[item.trip.origin_city ? placeNameOf(item.trip.origin_city) : '', placeNameOf(item.trip.destination)].filter(Boolean).join(' → ')}</span>
                </span>
              )}
              {tripDates && (
                <span data-post-trip-dates="" className="inline-flex items-center gap-1 tabular-nums text-cp-sub"><CalendarDays size={12} aria-hidden />{tripDates}</span>
              )}
            </p>
            <p className="m-0 mt-1.5 truncate text-[14px] font-semibold text-cp-ink">{tripTitleOf(item.trip)}</p>
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => actions.openTrip(item.trip.id)} aria-label={`Open trip: ${tripTitleOf(item.trip)}`} data-post-trip="" className="cp-hit flex h-9 flex-1 items-center justify-center rounded-full bg-[#2563EB] text-[13px] font-semibold text-white">View trip</button>
              {item.trip.destination && (
                <button type="button" onClick={() => actions.similarTrips(item.trip.destination)} data-similar-trips="" className="cp-hit flex h-9 flex-1 items-center justify-center rounded-full bg-cp-raised text-[13px] font-semibold text-cp-ink">Similar trips</button>
              )}
            </div>
          </div>
        )}
        {!item.trip && headerPlace && (
          <button type="button" onClick={() => actions.similarTrips(headerPlace)} data-similar-trips="" className="cp-hit mt-2 inline-flex h-8 max-w-full items-center gap-1.5 rounded-full bg-cp-raised px-3 text-[12.5px] font-semibold text-cp-ink">
            <Route size={13} aria-hidden className="shrink-0 text-cp-link" /><span className="truncate">Similar trips to {placeNameOf(headerPlace)}</span>
          </button>
        )}
      </div>
    </article>
  );
});

// Keeps --cp-nav-h equal to the tab bar's real height (it grows with the system font size),
// so the full screen Reels player ends right on top of it.
function measureTabBar(node) {
  if (!node || typeof ResizeObserver === 'undefined') return undefined;
  const root = document.documentElement;
  const observer = new ResizeObserver(() => root.style.setProperty('--cp-nav-h', `${node.offsetHeight}px`));
  observer.observe(node);
  return () => {
    observer.disconnect();
    root.style.removeProperty('--cp-nav-h');
  };
}

export default function App() {
  // Decided once, before the first frame (see readBootState).
  const [bootState] = useState(readBootState);
  const bootSplash = bootState.splash;
  const [screen, setScreen] = useState(bootState.user ? 'dashboard' : 'welcome');
  const [toast, setToast] = useState(null);
  const [currentUser, setCurrentUser] = useState(bootState.user);
  // "Signing you in..." is only for an active Google sign-in, never for a saved one.
  const [oauthSignIn, setOauthSignIn] = useState(bootState.oauth);
  // The launch splash stays up only while a saved sign-in without a remembered profile is confirmed.
  const [launchSplash, setLaunchSplash] = useState(bootState.splash);
  // The member whose sign-in is confirmed (or restored at launch), and whether their profile is fresh.
  const signedInUserIdRef = useRef(bootState.user?.id || '');
  // Set by a tap on the tab bar, so the starting tab is never changed under the member.
  const profileSyncedRef = useRef(false);
  const profileSetupPromises = useRef(new Map());

  // dashboard
  // Trips come first: the app opens on the open trips, not on a feed.
  const wide = useWideLayout();
  const [tab, setTab] = useState('trips');
  const [mountedTabs, setMountedTabs] = useState({ home: true });
  const [isOffline, setIsOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const [networkRefreshKey, setNetworkRefreshKey] = useState(0);
  const [feedMode, setFeedMode] = useState('Home');
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notificationFilter, setNotificationFilter] = useState('all');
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
  // The story on screen, by id, so new or expiring stories never move the viewer to another one.
  const [storyViewerId, setStoryViewerId] = useState(null);
  // While the viewer is open the order of people stays as it was when it opened.
  const [storyOrder, setStoryOrder] = useState(null);
  const [storyHeld, setStoryHeld] = useState(false);
  const [storyRestartKey, setStoryRestartKey] = useState(0);
  const [storyViewersOpen, setStoryViewersOpen] = useState(false);
  const [storyReply, setStoryReply] = useState('');
  const [storyReplyBusy, setStoryReplyBusy] = useState(false);
  const [storyReplyFocused, setStoryReplyFocused] = useState(false);
  const [likedStoryIds, setLikedStoryIds] = useState([]);
  // Which story's heart last filled, and a counter so every new like replays the pop.
  const [storyLikePop, setStoryLikePop] = useState({ id: '', n: 0 });
  const [storyReactionPop, setStoryReactionPop] = useState({ id: '', emoji: '', n: 0 });
  // The story whose emoji drawer is open. Moving to another story, or closing the viewer, closes it.
  const [storyEmojiFor, setStoryEmojiFor] = useState('');
  const [feedPosts, setFeedPosts] = useState([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [feedHasMore, setFeedHasMore] = useState(true);
  const [feedLoadingMore, setFeedLoadingMore] = useState(false);
  // Quiet retries for a background feed refresh that failed (see fetchSocialData).
  const [feedRetry] = useState(createRetryPacer);
  const fetchSocialDataRef = useRef(null);
  const [feedReels, setFeedReels] = useState([]);
  // Open trips in the feed (get_home_feed), and Reels you reposted.
  const [feedTrips, setFeedTrips] = useState([]);
  const [repostedReelIds, setRepostedReelIds] = useState([]);
  // Refresh button, pull-to-refresh and the "New posts" pill.
  const [feedRefreshing, setFeedRefreshing] = useState(false);
  // Bumped by a pull or Refresh on Home, so the upcoming trips strip reloads with the feed.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [newPostsCount, setNewPostsCount] = useState(0);
  // Polls on the posts loaded (post id to poll), the originals quoted (id to item, null when gone
  // or not yours to see), and the latest talk in your communities for the Communities stream.
  const [feedPolls, setFeedPolls] = useState({});
  const [pollBusyIds, setPollBusyIds] = useState([]);
  const [quotedItems, setQuotedItems] = useState({ posts: {}, trips: {} });
  const [communityHome, setCommunityHome] = useState({ status: 'idle', communities: [], discussions: [] });
  const [repostChoice, setRepostChoice] = useState(null);
  const [tripJoinBusyIds, setTripJoinBusyIds] = useState([]);
  const extrasRequestedRef = useRef({ polls: new Set(), posts: new Set(), trips: new Set() });
  const viewedFeedPostIds = useRef(new Set());
  // The stream on screen ('for_you', 'following' or 'favorites'); the moment its first page was read
  // (later pages are pinned to it) and how many rows it has loaded; whether the database has
  // get_home_feed (null: not asked yet, false: read the tables as before).
  const feedStreamRef = useRef(homeFeedMode('Home'));
  const feedStreamStateRef = useRef({ asOf: null, loaded: 0 });
  const homeFeedRpcRef = useRef(null);
  const feedRefreshCountRef = useRef(0);
  // New posts and Reels from others counted for the "New posts" pill; the next refresh puts them on top.
  const newPostIdsRef = useRef(new Set());
  const [likedReelIds, setLikedReelIds] = useState([]);
  const [savedReelIds, setSavedReelIds] = useState([]);
  // Feed videos start muted; one tap on the speaker applies to every video.
  const [feedMuted, setFeedMuted] = useState(true);
  // One sound at a time (AudioPlaybackManager), and a tab switch stops whatever was playing. A
  // layout effect runs before the new tab's own effects start its media, so only the old sound stops.
  useEffect(() => { installAudioPlaybackManager(); }, []);
  useLayoutEffect(() => { pauseAllMedia(); }, [tab]);
  const [commentKind, setCommentKind] = useState('post');
  const [likedPostIds, setLikedPostIds] = useState([]);
  const [savedPostIds, setSavedPostIds] = useState([]);
  const [repostedPostIds, setRepostedPostIds] = useState([]);
  const [hiddenPostIds, setHiddenPostIds] = useState([]);
  const [openPostMenuId, setOpenPostMenuId] = useState(null);
  const [commentPostId, setCommentPostId] = useState(null);
  const [commentFocusId, setCommentFocusId] = useState('');
  // A post opened full screen: from a notification, a link or a profile ({ id, commentId, key }).
  // Post insights for one of your own posts (its id), over Home or the post viewer.
  const [insightsPostId, setInsightsPostId] = useState('');
  const [postViewer, setPostViewer] = useState(() => {
    try {
      const id = new URL(window.location.href).searchParams.get('post') || '';
      return isPostId(id) ? { id, commentId: '', key: Date.now(), fromLink: true } : null;
    } catch {
      return null;
    }
  });
  const [editingPost, setEditingPost] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);
  // The place sheet a location tag opens (src/components/locationSheet.js sends the event).
  const [locationSheet, setLocationSheet] = useState(null);
  useEffect(() => {
    const onOpen = (event) => { if (event.detail?.name) setLocationSheet({ ...event.detail, key: Date.now() }); };
    window.addEventListener(LOCATION_SHEET_EVENT, onOpen);
    return () => window.removeEventListener(LOCATION_SHEET_EVENT, onOpen);
  }, []);
  const [searchTagRequest, setSearchTagRequest] = useState(null);
  const [shareGroups, setShareGroups] = useState([]);
  const [postTags, setPostTags] = useState([]);
  const [postTrip, setPostTrip] = useState(null);
  const [composerPicker, setComposerPicker] = useState('');
  const [fabLift, setFabLift] = useState(0);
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
  // Changes on every Message tap, so the same person's chat reopens even from the inbox.
  const [directMessageKey, setDirectMessageKey] = useState(0);
  const [postComposerOpen, setPostComposerOpen] = useState(false);
  const [postFiles, setPostFiles] = useState([]);
  const [postPreviewUrls, setPostPreviewUrls] = useState([]);
  const [postCaption, setPostCaption] = useState('');
  // A poll (2 to 4 options) and a quoted post or trip ({ kind, item }) for the post being written.
  const [postPollOn, setPostPollOn] = useState(false);
  const [postPollOptions, setPostPollOptions] = useState(['', '']);
  const [postQuote, setPostQuote] = useState(null);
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
  // A profile link (caspianpal.me/@username or ?u=username; profileLink.js). Signed out, its card
  // shows first; signed in, that profile opens, also right after a sign-in started from the card.
  const [linkFromAddress, setLinkFromAddress] = useState(() => (Capacitor.isNativePlatform() ? '' : profileHandleFrom(window.location)));
  // A trip link: the code whose preview card is up, and the one to open once signed in (tripLink.js).
  const [tripLinkCode, setTripLinkCode] = useState(() => (Capacitor.isNativePlatform() ? '' : tripCodeFrom(window.location)));
  const [tripAfterSignIn, setTripAfterSignIn] = useState(() => (Capacitor.isNativePlatform() ? '' : pendingTripLink()));
  const [tripLinkBusy, setTripLinkBusy] = useState(false);
  const [profileLinkHandle, setProfileLinkHandle] = useState(() => linkFromAddress || (Capacitor.isNativePlatform() ? '' : pendingProfileLink()));
  const [profileCardDone, setProfileCardDone] = useState(false);
  // The step the signed-out screen starts on: 2 (sign-in) after the card's "Sign in to follow & message".
  const [welcomeStart, setWelcomeStart] = useState(1);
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
  // A track to name on the new Reel when "Use this audio" is tapped outside the Reels tab.
  const [reelStudioAudio, setReelStudioAudio] = useState(null);
  const [creatorStudioToken, setCreatorStudioToken] = useState(0);
  // A shared Reel link (https://caspianpal.me/?reel=<id>) opens that Reel in the Reels tab.
  const [reelLinkTarget, setReelLinkTarget] = useState(() => {
    try {
      const id = new URL(window.location.href).searchParams.get('reel') || '';
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? { id, token: Date.now(), opened: false } : null;
    } catch {
      return null;
    }
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [companionsOpen, setCompanionsOpen] = useState(false);
  // Side drawer screens: everything you saved, and Support and feedback (with the tab it was
  // opened from, so a bug report starts on the right part of the app).
  const [savedOpen, setSavedOpen] = useState(false);
  const [earningsOpen, setEarningsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  // The "Help and safety" or "Legal" page from the side menu: '' | 'help' | 'legal'.
  const [menuHub, setMenuHub] = useState('');
  const [supportFrom, setSupportFrom] = useState('');
  // The drawer's Support rows open Support and feedback at one section.
  const [supportFocus, setSupportFocus] = useState('');
  // The legal reader: { doc, section, from } or null. doc is 'terms', 'privacy', 'other' (the Other
  // legal list) or one of its documents; from is 'other' when Back should return to that list.
  const [legalView, setLegalView] = useState(null);
  const openLegal = useCallback((doc, section = '') => {
    if (LEGAL_READER_DOCS.has(doc)) setLegalView({ doc, section, from: '' });
  }, []);
  const switchLegalDoc = useCallback((doc) => {
    if (!LEGAL_READER_DOCS.has(doc)) return;
    setLegalView((view) => ({ doc, section: '', from: view?.doc === 'other' ? 'other' : (view?.from || '') }));
  }, []);
  const closeLegal = useCallback(() => {
    setLegalView((view) => (view?.from ? { doc: view.from, section: '', from: '' } : null));
  }, []);
  const [connectOpen, setConnectOpen] = useState(false);
  const [infoPage, setInfoPage] = useState('');
  const [infoTopic, setInfoTopic] = useState('');
  // Settings and privacy: '' when closed, otherwise the page it opened on.
  const [settingsPage, setSettingsPage] = useState('');
  // Opened straight on one page from Help and safety: Back returns to Help, not up through Settings.
  const [settingsFlat, setSettingsFlat] = useState(false);
  const [settingsMount, setSettingsMount] = useState(0);
  const settingsReturnRef = useRef('');
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [profileRequest, setProfileRequest] = useState(null);
  const [profileRefreshBump, setProfileRefreshBump] = useState(0);
  const [tripsViewRequest, setTripsViewRequest] = useState(null);
  const [tripFocusRequest, setTripFocusRequest] = useState(null);
  const [safetySettings, setSafetySettings] = useState(null);
  // Government ID verification sheet: 'host' (Post a trip), 'join', 'settings' or 'notice'; '' when closed.
  const [verificationIntent, setVerificationIntent] = useState('');
  const [adminReviewOpen, setAdminReviewOpen] = useState(false);
  // The member's verified badge changed (approved, revoked, or found verified when the sheet opened).
  const markVerified = useCallback((verified = true) => {
    setTravellerProfile((profile) => (profile && profile.is_verified !== verified ? { ...profile, is_verified: verified } : profile));
    setPrivacyProfile((profile) => (profile && profile.is_verified !== verified ? { ...profile, is_verified: verified } : profile));
  }, []);
  const [activeSafetyTrip, setActiveSafetyTrip] = useState(null);
  const [checkinBusy, setCheckinBusy] = useState(false);
  const onboardingCheckedFor = useRef('');
  const [messageMode, setMessageMode] = useState('direct');
  // Community tab: the travel community whose room is open ('' for none).
  const [openCommunityId, setOpenCommunityId] = useState('');
  // True while a DM or group chat is open; the chat then takes the whole screen.
  const [dmThreadOpen, setDmThreadOpen] = useState(false);
  // A group opened from a community's info: back from its chat returns to that community's chat.
  const [communityRoomRequest, setCommunityRoomRequest] = useState(null);
  // Create a travel community from Home ({ key, starter }): the Community tab opens its Create sheet.
  const [communityCreateRequest, setCommunityCreateRequest] = useState(null);
  const communityReturnRef = useRef(null);
  // The chat open in Messages ('user:<id>' / 'group:<id>'), even while another tab is showing.
  const [activeChatKey, setActiveChatKey] = useState('');
  // The new message (or trip request) banner at the top of the screen.
  const [liveAlert, setLiveAlert] = useState(null);
  const feedScrollRef = useRef(null);
  const feedPageRef = useRef(0);
  // Profiles seen by feed loads (owner, reposter, tagged person), so live updates can be applied
  // without reloading them.
  const feedProfilesRef = useRef(new Map());
  const legacyPostColumnsRef = useRef(false);
  const feedMorePendingRef = useRef(false);
  const storyFileRef = useRef(null);
  const postFileRef = useRef(null);
  const pendingLikeIds = useRef(new Set());
  // Story likes being saved: storyId -> { want, saved, running }. Taps change `want` at once; one
  // save at a time per story brings the database to the last tap.
  const storyLikeSyncRef = useRef(new Map());
  const storyReplyInputRef = useRef(null);
  // Set when a tap on the story lands while the reply box is focused: it closes the keyboard only.
  const storyTapClosesKeyboardRef = useRef(false);
  // How much of the open story is left to play, so a pause resumes rather than restarts.
  const storyClockRef = useRef({ id: null, restart: 0, remaining: 0 });
  const pendingSaveIds = useRef(new Set());
  const pendingReelLikeIds = useRef(new Set());
  const pendingReelSaveIds = useRef(new Set());
  const viewedFeedReelIds = useRef(new Set());
  const pendingRepostIds = useRef(new Set());
  const pendingReelRepostIds = useRef(new Set());
  const pendingStoryViewIds = useRef(new Set());
  const postPreviewUrlsRef = useRef([]);
  const storyPreviewUrlsRef = useRef([]);
  const pendingNotificationReadIds = useRef(new Set());
  // Notifications removed here (× or Clear all). A load that started before the delete reached the
  // server must not bring them back.
  const removedNotificationIdsRef = useRef(new Set());
  const notificationsClearedUpToRef = useRef(0);
  const pendingDeletePostIds = useRef(new Set());
  const privacyProfileRef = useRef(privacyProfile);
  const screenTimeBusyRef = useRef(false);
  const screenTimeReminderDateRef = useRef('');
  const screenTimeErrorShownRef = useRef(false);
  useLayoutEffect(() => { privacyProfileRef.current = privacyProfile; }, [privacyProfile]);
  // Every tab hides the people on these lists straight away (see hiddenAuthors.js).
  const blockedKey = (privacyProfile?.blocked_users || []).join(',');
  const mutedKey = (privacyProfile?.muted_users || []).join(',');
  useEffect(() => {
    if (!privacyProfile) return;
    setHiddenAuthors({ blocked: blockedKey ? blockedKey.split(',') : [], muted: mutedKey ? mutedKey.split(',') : [] });
  }, [blockedKey, mutedKey, privacyProfile]);
  const hiddenAuthors = useHiddenAuthors();
  // Settings → Notifications → Filters: who you follow, and which senders are verified (looked up
  // as their notifications arrive, only while that filter is on).
  const [verifiedActorIds, setVerifiedActorIds] = useState(EMPTY_IDS);
  const checkedActorIdsRef = useRef(new Set());
  const notificationAudience = useMemo(() => ({
    following: new Set(followingUserIds),
    verified: new Set(verifiedActorIds)
  }), [followingUserIds, verifiedActorIds]);
  const notificationAudienceRef = useRef(notificationAudience);
  useLayoutEffect(() => { notificationAudienceRef.current = notificationAudience; }, [notificationAudience]);
  // Hiding your own activity status also hides everyone else's.
  const visibleOnlineUserIds = privacyProfile?.privacy_settings?.show_activity_status === false ? EMPTY_IDS : onlineUserIds;

  // One timer for whichever toast is showing, so an older toast's timer never cuts a newer one short.
  const toastTimerRef = useRef(null);
  // Set further down: what to do with a notification that just arrived live.
  const announceActivityRef = useRef(null);
  const showToast = useCallback((text, type = 'ok') => {
    setToast({ text, type });
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);

  // The cards on screen, for loads and live updates that must not wait for a render.
  const feedPostsRef = useRef(feedPosts);
  useEffect(() => { feedPostsRef.current = feedPosts; }, [feedPosts]);
  const feedReelsRef = useRef(feedReels);
  useEffect(() => { feedReelsRef.current = feedReels; }, [feedReels]);
  const feedTripsRef = useRef(feedTrips);
  useEffect(() => { feedTripsRef.current = feedTrips; }, [feedTrips]);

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

  // silent: no loading state. append: "Load more". A silent reload of the first page is a background
  // refresh (reconnecting, live updates, after an action): if it fails, the feed on screen stays as
  // it is, no error is shown, and it is retried quietly. The first load, Retry and Load more still
  // say when they fail. options.refresh (Refresh, pull-to-refresh, the "New posts" pill, another
  // feed mode) replaces the feed with the newest cards without a loading skeleton.
  const fetchSocialData = useCallback(async (userId, silent = false, append = false, options = {}) => {
    if (!userId) return;
    const refresh = Boolean(options.refresh);
    const background = silent && !append && !refresh;
    const stream = feedStreamRef.current;
    const retryQuietly = (failure) => {
      console.warn('Feed refresh failed, retrying quietly:', failure?.message || failure);
      feedRetry.failed(() => {
        if (signedInUserIdRef.current === userId) void fetchSocialDataRef.current?.(userId, true);
      });
    };
    // The saved copy is the For you feed as it was last loaded.
    const cached = !append && !refresh && stream === 'for_you' ? socialFeedCache.get(userId) : null;
    if (cached && !silent) {
      setFeedPosts(cached.feedPosts);
      setFeedReels(cached.feedReels || []);
      setFeedTrips(cached.feedTrips || []);
      setRepostedReelIds(cached.repostedReelIds || []);
      setLikedReelIds(cached.likedReelIds || []);
      setSavedReelIds(cached.savedReelIds || []);
      setStories(cached.stories);
      setPrivacyProfile(cached.privacyProfile);
      setLikedPostIds(cached.likedPostIds);
      setSavedPostIds(cached.savedPostIds);
      setRepostedPostIds(cached.repostedPostIds);
      setFavoriteUserIds(cached.favoriteUserIds);
      setFollowingUserIds(cached.followingUserIds);
      setPendingFollowUserIds(cached.pendingFollowUserIds);
      setViewedStoryIds(cached.viewedStoryIds);
      setLikedStoryIds(cached.likedStoryIds || []);
      setFeedLoading(false);
    } else if (!silent && !refresh) {
      setFeedLoading(true);
    }
    if (background) {
      // Offline, or the sign-in is still refreshing after waking up: a query now would fail, or come
      // back without the member's likes and follows.
      if (!(await readyToLoad(supabase))) {
        retryQuietly(notReadyError());
        return;
      }
    } else {
      setFeedError('');
    }
    const page = append ? feedPageRef.current + 1 : 0;
    if (page === 0 && !background) feedPageRef.current = 0;

    // The ranked feed comes from get_home_feed: posts, Reels and open trips in one page, already
    // without blocked, muted, private or hidden content. Before that migration each page holds
    // the next 10 posts and the next 10 Reels, read from the tables.
    const useRpc = homeFeedRpcRef.current !== false;
    let posts = [];
    let postsError = null;
    let reelsResponse = { data: [], error: null };
    let tripRows = [];
    let streamAsOf = null;
    let streamCount = 0;
    if (useRpc) {
      const streamState = feedStreamStateRef.current;
      const result = await fetchHomeFeed({
        mode: stream,
        limit: HOME_FEED_PAGE,
        offset: append ? streamState.loaded : 0,
        asOf: append ? streamState.asOf : null
      });
      if (result.missing) {
        homeFeedRpcRef.current = false;
        return fetchSocialDataRef.current?.(userId, silent, append, options);
      }
      if (!result.error) homeFeedRpcRef.current = true;
      postsError = result.error;
      posts = result.rows.filter((row) => row.kind === 'post');
      reelsResponse = { data: result.rows.filter((row) => row.kind === 'reel'), error: null };
      tripRows = result.rows.filter((row) => row.kind === 'trip');
      streamAsOf = result.asOf;
      streamCount = result.rows.length;
    } else {
      const from = page * FEED_PAGE_SIZE;
      const [postsResult, reelsResult] = await Promise.all([
        supabase
          .from('posts')
          .select(legacyPostColumnsRef.current ? FEED_POST_COLUMNS_LEGACY : FEED_POST_COLUMNS)
          .order('created_at', { ascending: false })
          .range(from, from + FEED_PAGE_SIZE - 1),
        supabase
          .from('reels')
          .select(FEED_REEL_COLUMNS)
          .order('created_at', { ascending: false })
          .range(from, from + FEED_PAGE_SIZE - 1)
      ]);
      posts = postsResult.data || [];
      postsError = postsResult.error;
      reelsResponse = reelsResult;
    }
    // Another feed mode was picked while this one loaded: its own load takes over.
    if (feedStreamRef.current !== stream) return;

    if (postsError && isMissingSchemaError(postsError) && !legacyPostColumnsRef.current) {
      // Before the Home upgrade migration posts have no trip link or edit time.
      legacyPostColumnsRef.current = true;
      return fetchSocialDataRef.current?.(userId, silent, append, options);
    }
    if (postsError) {
      if (background) {
        retryQuietly(postsError);
        return;
      }
      // A dropped connection is expected (the offline notice says so), not a fault in the app.
      (isNetworkError(postsError) ? console.warn : console.error)('Social feed load error:', postsError.message);
      setFeedError(userError(`Could not load posts.`, postsError));
      setFeedLoading(false);
      return;
    }
    // Without the Reels migration the feed simply shows posts.
    const reelsMissing = Boolean(reelsResponse.error) && isMissingSchemaError(reelsResponse.error);
    const reelRows = reelsResponse.error ? [] : reelsResponse.data || [];
    const hasMore = useRpc
      ? streamCount === HOME_FEED_PAGE
      : posts.length === FEED_PAGE_SIZE || reelRows.length === FEED_PAGE_SIZE;
    if (!background) {
      feedPageRef.current = page;
      setFeedHasMore(hasMore);
      // Later pages of this stream are read at the moment its first page was.
      if (useRpc) {
        const before = feedStreamStateRef.current;
        feedStreamStateRef.current = page
          ? { asOf: before.asOf, loaded: before.loaded + streamCount }
          : { asOf: streamAsOf, loaded: streamCount };
      }
    }

    const postIds = (posts || []).map((post) => post.id);
    const reelIds = reelRows.map((reel) => reel.id);
    const emptyResult = Promise.resolve({ data: [], error: null });
    const postTripIds = [...new Set((posts || []).map((post) => post.trip_id).filter(Boolean))];
    const [likesResult, savesResult, repostsResult, favoritesResult, followsResult, pendingFollowsResult, incomingFollowsResult, storiesResult, reelLikesResult, reelSavesResult, hiddenResult, tagsResult, postTripsResult, reelRepostsResult, followersResult] = await Promise.all([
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
        .limit(100),
      reelIds.length
        ? supabase.from('reel_likes').select('reel_id').eq('user_id', userId).in('reel_id', reelIds)
        : emptyResult,
      reelIds.length
        ? supabase.from('reel_saves').select('reel_id').eq('user_id', userId).in('reel_id', reelIds)
        : emptyResult,
      // Posts and Reels hidden with "Hide post" (kept per account), and who is tagged in these posts.
      page ? emptyResult : supabase.from('hidden_feed_items').select('post_id, reel_id').eq('user_id', userId).limit(2000),
      postIds.length
        ? supabase.from('post_tags').select('post_id, tagged_user_id, status').in('post_id', postIds).eq('status', 'accepted')
        : emptyResult,
      // The trips posts are linked to (only trips you can see come back).
      postTripIds.length ? supabase.from('trips').select('id, trip_code, title, destination, origin_city, start_date, end_date, status, max_companions, companions_count').in('id', postTripIds) : emptyResult,
      // The Reels here you reposted.
      reelIds.length ? supabase.from('reposts').select('reel_id').eq('user_id', userId).in('reel_id', reelIds) : emptyResult,
      // Who follows you: a private account's stories are open to the people it follows.
      supabase.from('follows').select('follower_id').eq('following_id', userId).eq('status', 'accepted').limit(5000)
    ]);
    const postTripsById = new Map((postTripsResult.error ? [] : postTripsResult.data || []).map((trip) => [trip.id, trip]));

    const activeStories = storiesResult.data || [];
    const latestRepostersByPost = new Map();
    (repostsResult.data || []).forEach((repost) => {
      if (repost.post_id && !latestRepostersByPost.has(repost.post_id)) {
        latestRepostersByPost.set(repost.post_id, repost.user_id);
      }
    });
    const tagRows = tagsResult.error ? [] : tagsResult.data || [];
    const profileUserIds = [...new Set([
      userId,
      ...tagRows.map((tag) => tag.tagged_user_id),
      ...(posts || []).map((post) => post.user_id),
      ...reelRows.map((reel) => reel.user_id),
      ...tripRows.map((trip) => trip.user_id),
      ...latestRepostersByPost.values(),
      ...activeStories.map((story) => story.user_id),
      ...(incomingFollowsResult.data || []).map((request) => request.follower_id)
    ])];
    const loadFeedProfiles = (columns) => supabase.from('profiles').select(columns).in('id', profileUserIds);
    const storyIds = activeStories.map((story) => story.id);
    // Profiles, online status and story views only need what is loaded above, so they load together
    // (one round trip instead of three before the feed appears).
    const [firstProfilesResult, onlineResult, viewsResult, storyLikesResult] = await Promise.all([
      profileUserIds.length
        ? loadFeedProfiles(`${FEED_PROFILE_COLUMNS}, is_verified, travel_interests, visited_places`)
        : emptyResult,
      profileUserIds.length
        ? supabase.from('user_activity_status').select('user_id,updated_at')
          .in('user_id', profileUserIds)
          .eq('is_online', true)
          .gte('updated_at', new Date(Date.now() - 3 * 60 * 1000).toISOString())
        : emptyResult,
      storyIds.length
        ? supabase.from('story_views').select('story_id').eq('user_id', userId).in('story_id', storyIds)
        : emptyResult,
      storyIds.length
        ? supabase.from('story_reactions').select('story_id').eq('user_id', userId).eq('emoji', STORY_LIKE_EMOJI).in('story_id', storyIds)
        : emptyResult
    ]);
    let profilesResult = firstProfilesResult;
    // Verified badges and travel taste come with the trips migration.
    if (profilesResult.error && isMissingSchemaError(profilesResult.error)) {
      profilesResult = await loadFeedProfiles(FEED_PROFILE_COLUMNS);
    }
    // Another feed mode was picked while this one loaded: its own load takes over.
    if (feedStreamRef.current !== stream) return;
    const profilesById = new Map((profilesResult.data || []).map((profile) => [profile.id, profile]));
    const ownProfile = profilesById.get(userId);
    // People who hide their own activity status don't see anyone else's.
    const activityResult = ownProfile?.privacy_settings?.show_activity_status === false
      ? { data: [], error: null }
      : onlineResult;
    const relatedError = likesResult.error || savesResult.error || repostsResult.error || favoritesResult.error || followsResult.error || pendingFollowsResult.error || incomingFollowsResult.error || storiesResult.error || profilesResult.error || activityResult.error
      || reelLikesResult.error || reelSavesResult.error || (reelsMissing ? null : reelsResponse.error);
    if (background) {
      // Half-loaded likes, follows or profiles would wipe what's on screen, so a background refresh
      // only applies a complete result.
      if (relatedError || viewsResult.error) {
        retryQuietly(relatedError || viewsResult.error);
        return;
      }
      // Pages loaded further down stay loaded, so "load more" carries on from where it was. The
      // ranked feed keeps its pages as they are (new posts wait behind the pill).
      if (feedPageRef.current === 0 && !useRpc) setFeedHasMore(hasMore);
    }
    profilesById.forEach((profile, id) => feedProfilesRef.current.set(id, profile));

    const blockedIds = new Set(ownProfile?.blocked_users || []);
    const mutedIds = new Set(ownProfile?.muted_users || []);
    const acceptedFollowing = new Set((followsResult.data || []).map((follow) => follow.following_id));
    const acceptedFollowers = new Set((followersResult.error ? [] : followersResult.data || []).map((follow) => follow.follower_id));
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
    const visibleReels = reelRows.filter((reel) => {
      if (reel.user_id === userId) return true;
      const owner = profilesById.get(reel.user_id);
      if (blockedIds.has(reel.user_id) || (owner?.blocked_users || []).includes(userId)) return false;
      if (mutedIds.has(reel.user_id)) return false;
      if (owner?.is_private && !acceptedFollowing.has(reel.user_id)) return false;
      if (!acceptedFollowing.has(reel.user_id) && owner?.privacy_settings?.account_suggestions === false) return false;
      // Trial Reels are only shown to people who don't follow the creator.
      if (reel.trial_reel && acceptedFollowing.has(reel.user_id)) return false;
      return true;
    });
    const loadedAt = Date.now();
    // What the "New posts" pill promised goes first, wherever the ranking placed it on this page.
    const pinnedIds = refresh && !page ? new Set(newPostIdsRef.current) : new Set();
    const rankFields = (item) => ({
      rank_stream: stream,
      rank_page: pinnedIds.has(item.id) ? -1 : page,
      rank_loaded_at: loadedAt,
      rank_position: Number(item.rank_position) || null,
      rank_followed: acceptedFollowing.has(item.user_id),
      rank_likes: Number(item.likes_count) || 0,
      rank_comments: Number(item.comments_count) || 0,
      rank_views: Number(item.views_count) || 0
    });
    const repostRows = repostsResult.data || [];
    const loadedPosts = visiblePosts.map((post) => toFeedPost({
      ...post,
      username: displayUsername(profilesById.get(post.user_id)?.username, post.username),
      avatar_url: profilesById.get(post.user_id)?.avatar_url || post.avatar_url,
      hide_like_counts: profilesById.get(post.user_id)?.privacy_settings?.hide_like_counts === true,
      is_verified: profilesById.get(post.user_id)?.is_verified === true,
      tagged: tagRows.filter((tag) => tag.post_id === post.id)
        .map((tag) => ({ id: tag.tagged_user_id, username: displayUsername(profilesById.get(tag.tagged_user_id)?.username, '') }))
        .filter((tag) => tag.username && !blockedIds.has(tag.id)),
      trip: post.trip_id ? postTripsById.get(post.trip_id) || null : null,
      ...rankFields(post),
      ...repostFields(post.id, repostRows, profilesById, userId)
    }));
    const loadedReels = visibleReels.map((reel) => {
      const owner = profilesById.get(reel.user_id);
      return toFeedReel({
        ...reel,
        username: displayUsername(owner?.username, reel.username),
        avatar_url: owner?.avatar_url || reel.avatar_url,
        hide_like_counts: owner?.privacy_settings?.hide_like_counts === true,
        is_verified: owner?.is_verified === true,
        ...rankFields(reel)
      });
    });
    // Open trips (only from the ranked feed), from people nobody here blocked or muted.
    const loadedTrips = tripRows.filter((trip) => {
      const owner = profilesById.get(trip.user_id);
      return trip.user_id !== userId && !blockedIds.has(trip.user_id) && !mutedIds.has(trip.user_id)
        && !(owner?.blocked_users || []).includes(userId);
    }).map((trip) => {
      const owner = profilesById.get(trip.user_id);
      return {
        ...trip,
        kind: 'trip',
        username: displayUsername(owner?.username, trip.username),
        avatar_url: owner?.avatar_url || trip.avatar_url,
        is_verified: owner?.is_verified === true,
        ...rankFields(trip)
      };
    });
    const nextRepostedReelIds = reelRepostsResult.error
      ? reelRows.filter((reel) => reel.is_reposted).map((reel) => reel.id)
      : (reelRepostsResult.data || []).map((row) => row.reel_id);
    const nextLikedReelIds = (reelLikesResult.data || []).map((like) => like.reel_id);
    const nextSavedReelIds = (reelSavesResult.data || []).map((save) => save.reel_id);
    const nextLikedIds = (likesResult.data || []).map((like) => like.post_id);
    const nextSavedIds = (savesResult.data || []).map((save) => save.post_id);
    const nextRepostedIds = repostRows.filter((repost) => repost.user_id === userId).map((repost) => repost.post_id);
    const nextFavoriteIds = (favoritesResult.data || []).map((favorite) => favorite.favorite_id);
    const nextFollowingIds = (followsResult.data || []).map((follow) => follow.following_id);
    const nextPendingIds = (pendingFollowsResult.data || []).map((follow) => follow.following_id);
    const nextViewedStoryIds = (viewsResult.data || []).map((view) => view.story_id);
    // Story hearts are an extra: if they fail to load, the feed still shows and the hearts keep
    // what they had. Likes still being saved win over what the server had a moment ago.
    if (storyLikesResult.error) console.warn('Story likes could not be loaded:', storyLikesResult.error.message);
    const nextLikedStoryIds = storyLikesResult.error ? null : (() => {
      const liked = new Set((storyLikesResult.data || []).map((row) => row.story_id));
      storyLikeSyncRef.current.forEach((entry, storyId) => {
        if (entry.want) liked.add(storyId);
        else liked.delete(storyId);
      });
      return [...liked];
    })();
    const nextStories = activeStories.filter((story) => {
      if (story.user_id === userId) return true;
      const owner = profilesById.get(story.user_id);
      if (!owner || blockedIds.has(story.user_id) || (owner.blocked_users || []).includes(userId)) return false;
      if (mutedIds.has(story.user_id)) return false;
      // A private account's stories: its approved followers and the people it follows.
      if (owner.is_private && !acceptedFollowing.has(story.user_id) && !acceptedFollowers.has(story.user_id)) return false;
      if ((owner.privacy_settings?.hide_story_from || []).includes(userId)) return false;
      if (story.is_close_friends && !(owner.close_friends || []).includes(userId)) return false;
      return true;
    }).map((story) => toStory({
      ...story,
      connected: acceptedFollowing.has(story.user_id) || acceptedFollowers.has(story.user_id),
      username: displayUsername(profilesById.get(story.user_id)?.username, story.username),
      avatar_url: profilesById.get(story.user_id)?.avatar_url || story.avatar_url
    }));

    const appendNew = (previous, loaded) => {
      const seen = new Set(previous.map((item) => item.id));
      return [...previous, ...loaded.filter((item) => !seen.has(item.id))];
    };
    // New posts and Reels from others that arrived after this feed was read: counted for the
    // "New posts" pill instead of being slipped in above where you are reading.
    // An empty feed has no reading place to keep, so it simply shows what arrived.
    const known = new Set([...feedPostsRef.current, ...feedReelsRef.current, ...feedTripsRef.current].map((item) => item.id));
    const liveMerge = background && useRpc && known.size > 0;
    // Nothing counts while a new mode's first page is still on its way (it has no moment yet).
    const arrivalIds = liveMerge && feedStreamStateRef.current.asOf ? (() => {
      const since = Date.parse(feedStreamStateRef.current.asOf) || 0;
      return [...loadedPosts, ...loadedReels, ...loadedTrips].filter((item) => !known.has(item.id)
        && item.user_id !== userId && (Date.parse(item.created_at) || 0) > since).map((item) => item.id);
    })() : [];
    const mergeLoaded = (previous, loaded, rows) => {
      const once = uniqueById(loaded);
      if (page) return appendNew(previous, once);
      if (!background) return once;
      if (useRpc) return uniqueById(liveMerge ? mergeLiveRefresh(previous, once, userId) : once);
      return uniqueById(mergeFirstPage(previous, once, pageBoundary(rows)));
    };
    setFeedPosts((previous) => mergeLoaded(previous, loadedPosts, posts));
    setFeedReels((previous) => mergeLoaded(previous, loadedReels, reelRows));
    setFeedTrips((previous) => mergeLoaded(previous, loadedTrips, tripRows));
    if (!background && !page) {
      newPostIdsRef.current = new Set();
      setNewPostsCount(0);
    } else if (arrivalIds.length) {
      arrivalIds.forEach((id) => newPostIdsRef.current.add(id));
      setNewPostsCount(newPostIdsRef.current.size);
    }
    // Liked and saved marks: a background refresh updates only the cards it reloaded.
    const refreshedPostIds = new Set(postIds);
    const refreshedReelIds = new Set(reelIds);
    const mergeIds = (previous, next, refreshed) => {
      if (page) return [...new Set([...previous, ...next])];
      if (!background) return next;
      return [...new Set([...previous.filter((id) => !refreshed.has(id)), ...next])];
    };
    setLikedReelIds((previous) => mergeIds(previous, nextLikedReelIds, refreshedReelIds));
    setSavedReelIds((previous) => mergeIds(previous, nextSavedReelIds, refreshedReelIds));
    setLikedPostIds((previous) => mergeIds(previous, nextLikedIds, refreshedPostIds));
    setSavedPostIds((previous) => mergeIds(previous, nextSavedIds, refreshedPostIds));
    setRepostedPostIds((previous) => mergeIds(previous, nextRepostedIds, refreshedPostIds));
    setRepostedReelIds((previous) => {
      const pending = pendingReelRepostIds.current;
      const merged = mergeIds(previous, nextRepostedReelIds.filter((id) => !pending.has(id)), refreshedReelIds);
      return [...new Set([...merged.filter((id) => !pending.has(id)), ...previous.filter((id) => pending.has(id))])];
    });
    if (!page && !hiddenResult.error) {
      const serverHidden = (hiddenResult.data || []).map((row) => row.post_id || row.reel_id).filter(Boolean);
      setHiddenPostIds((previous) => [...new Set([...previous, ...serverHidden])]);
    }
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
    if (nextLikedStoryIds) setLikedStoryIds(nextLikedStoryIds);
    if (!page && !relatedError && !viewsResult.error) {
      feedRetry.succeeded();
    }
    if (!page && stream === 'for_you' && !relatedError && !viewsResult.error) {
      socialFeedCache.set(userId, {
        feedPosts: loadedPosts,
        feedReels: loadedReels,
        feedTrips: loadedTrips,
        repostedReelIds: nextRepostedReelIds,
        likedReelIds: nextLikedReelIds,
        savedReelIds: nextSavedReelIds,
        stories: nextStories,
        privacyProfile: ownProfile || null,
        likedPostIds: nextLikedIds,
        savedPostIds: nextSavedIds,
        repostedPostIds: nextRepostedIds,
        favoriteUserIds: nextFavoriteIds,
        followingUserIds: nextFollowingIds,
        pendingFollowUserIds: nextPendingIds,
        viewedStoryIds: nextViewedStoryIds,
        likedStoryIds: nextLikedStoryIds || socialFeedCache.get(userId)?.likedStoryIds || []
      });
    }
    if (relatedError || viewsResult.error) {
      const error = relatedError || viewsResult.error;
      console.error('Social feed related data load error:', error.message);
      setFeedError(userError(`Could not load all social data.`, error));
    } else if (background) {
      // The feed is up to date again, so an earlier "could not load" note no longer applies.
      setFeedError('');
    }
    setFeedLoading(false);
  }, [feedRetry]);

  useEffect(() => {
    fetchSocialDataRef.current = fetchSocialData;
  }, [fetchSocialData]);

  // A repost changes only a card's "reposted by" line and count, so a live repost reloads just those
  // for the posts loaded (one query, plus the reposters' profiles when they are new).
  const refreshFeedReposts = useCallback(async (userId) => {
    const ids = feedPostsRef.current.map((post) => post.id);
    if (!userId || !ids.length) return;
    const { data, error } = await supabase.from('reposts').select('user_id,post_id,created_at')
      .in('post_id', ids).order('created_at', { ascending: false }).limit(2000);
    if (error) {
      console.warn('Reposts could not be refreshed:', error.message);
      return;
    }
    const rows = data || [];
    const profiles = feedProfilesRef.current;
    const unknown = [...new Set(rows.map((row) => row.user_id))].filter((id) => !profiles.has(id));
    if (unknown.length) {
      const { data: found } = await supabase.from('profiles').select(FEED_PROFILE_COLUMNS).in('id', unknown);
      (found || []).forEach((profile) => profiles.set(profile.id, profile));
    }
    if (signedInUserIdRef.current !== userId) return;
    const refreshed = new Set(ids);
    const pending = pendingRepostIds.current;
    setFeedPosts((previous) => previous.map((post) => {
      if (!refreshed.has(post.id) || pending.has(post.id)) return post;
      const fields = repostFields(post.id, rows, profiles, userId);
      return fields.repost_count === post.repost_count && fields.reposted_by_username === post.reposted_by_username
        ? post : { ...post, ...fields };
    }));
    const mine = rows.filter((row) => row.user_id === userId && !pending.has(row.post_id)).map((row) => row.post_id);
    setRepostedPostIds((previous) => [...new Set([
      ...previous.filter((id) => !refreshed.has(id) || pending.has(id)),
      ...mine
    ])]);
  }, []);

  const loadMoreFeed = useCallback(async () => {
    if (!currentUser?.id || !feedHasMore || feedLoading || feedError || feedMorePendingRef.current || feedRefreshCountRef.current) return;
    feedMorePendingRef.current = true;
    setFeedLoadingMore(true);
    try {
      await fetchSocialData(currentUser.id, true, true);
    } finally {
      feedMorePendingRef.current = false;
      setFeedLoadingMore(false);
    }
  }, [currentUser?.id, feedError, feedHasMore, feedLoading, fetchSocialData]);

  // Communities on Home: your travel communities and their latest talk (posts come from the feed).
  const loadCommunityHome = useCallback(async () => {
    const userId = currentUser?.id;
    if (!userId) return;
    setCommunityHome((previous) => ({ ...previous, status: 'loading' }));
    const result = await fetchCommunityDiscussions(userId);
    if (result.error) console.warn('Community talk could not be loaded:', result.error.message);
    setCommunityHome({
      status: result.error ? 'error' : 'ready',
      communities: result.communities,
      discussions: result.discussions
    });
  }, [currentUser?.id]);

  // Polls and quoted originals for posts that arrive, once each (a refresh reloads poll counts).
  useEffect(() => {
    const asked = extrasRequestedRef.current;
    const pollIds = feedPosts.filter((post) => post.has_poll && !asked.polls.has(post.id)).map((post) => post.id);
    const postIds = feedPosts.filter((post) => post.quote_kind === 'post' && post.quoted_post_id && !asked.posts.has(post.quoted_post_id)).map((post) => post.quoted_post_id);
    const tripIds = feedPosts.filter((post) => post.quote_kind === 'trip' && post.quoted_trip_id && !asked.trips.has(post.quoted_trip_id)).map((post) => post.quoted_trip_id);
    if (!pollIds.length && !postIds.length && !tripIds.length) return;
    pollIds.forEach((id) => asked.polls.add(id));
    postIds.forEach((id) => asked.posts.add(id));
    tripIds.forEach((id) => asked.trips.add(id));
    void (async () => {
      const [polls, quoted] = await Promise.all([
        pollIds.length ? fetchPostPolls(pollIds) : null,
        postIds.length || tripIds.length ? fetchQuotedItems({ postIds, tripIds }) : null
      ]);
      if (polls) {
        if (polls.error) pollIds.forEach((id) => asked.polls.delete(id));
        else setFeedPolls((previous) => ({ ...previous, ...Object.fromEntries(pollIds.map((id) => [id, polls.polls.get(id) || null])) }));
      }
      if (quoted) {
        if (quoted.error) {
          postIds.forEach((id) => asked.posts.delete(id));
          tripIds.forEach((id) => asked.trips.delete(id));
          return;
        }
        setQuotedItems((previous) => ({
          posts: { ...previous.posts, ...Object.fromEntries(postIds.map((id) => [id, quoted.posts.get(id) || null])) },
          trips: { ...previous.trips, ...Object.fromEntries(tripIds.map((id) => [id, quoted.trips.get(id) || null])) }
        }));
      }
    })();
  }, [feedPosts]);

  // Refresh, pull-to-refresh, the "New posts" pill and a new feed mode: the newest cards replace
  // the feed (no skeleton), and the button spins until they are in.
  const hardRefreshFeed = useCallback(async () => {
    const userId = currentUser?.id;
    if (!userId) return;
    // Offline, the notice at the top already says so and the feed reloads once the connection is back.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    feedRefreshCountRef.current += 1;
    setFeedRefreshing(true);
    extrasRequestedRef.current.polls = new Set();
    try {
      await Promise.all([
        fetchSocialData(userId, false, false, { refresh: true }),
        feedStreamRef.current === 'communities' ? loadCommunityHome() : null
      ]);
    } finally {
      feedRefreshCountRef.current = Math.max(0, feedRefreshCountRef.current - 1);
      if (!feedRefreshCountRef.current) setFeedRefreshing(false);
    }
  }, [currentUser?.id, fetchSocialData, loadCommunityHome]);

  // For you, Following or Favorites. Cards already loaded that fit the new mode stay up while its
  // own stream loads, so switching never flashes an empty feed.
  const changeFeedMode = useCallback((mode) => {
    const node = feedScrollRef.current;
    if (mode === feedMode) {
      node?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setFeedMode(mode);
    feedStreamRef.current = homeFeedMode(mode);
    feedStreamStateRef.current = { asOf: null, loaded: 0 };
    newPostIdsRef.current = new Set();
    setNewPostsCount(0);
    node?.scrollTo({ top: 0 });
    void hardRefreshFeed();
  }, [feedMode, hardRefreshFeed]);

  // Home's "Create a travel community" and its starter ideas: Create community in the Community
  // tab, filled in from the starter. Cancelling leaves you on your communities.
  const startCommunity = useCallback((starter = null) => {
    if (!FEATURES.communities) return;
    setJourneyTripId('');
    setSelectedProfileId('');
    setMessageMode('community');
    setCommunityCreateRequest({ key: Date.now(), starter: starter || null });
    setTab('message');
  }, []);
  const clearCommunityCreateRequest = useCallback(() => setCommunityCreateRequest(null), []);
  // Joined from Home's suggestions: the community and its posts come into the Communities feed.
  const afterSuggestedJoin = useCallback(() => { void hardRefreshFeed(); }, [hardRefreshFeed]);

  // The "New posts" pill: glide back to the top first, then load, so nothing moves under you.
  const showNewPosts = useCallback(async () => {
    setNewPostsCount(0);
    const node = feedScrollRef.current;
    if (node && node.scrollTop > 1) {
      node.scrollTo({ top: 0, behavior: 'smooth' });
      await new Promise((resolve) => {
        const started = performance.now();
        const wait = () => {
          if (node.scrollTop <= 1 || performance.now() - started > 900) resolve();
          else window.requestAnimationFrame(wait);
        };
        window.requestAnimationFrame(wait);
      });
    }
    await hardRefreshFeed();
  }, [hardRefreshFeed]);

  const pullDistance = usePullToRefresh(feedScrollRef, {
    enabled: screen === 'dashboard' && tab === 'home',
    onRefresh: () => {
      if (feedRefreshCountRef.current) return;
      setPullRefreshing(true);
      void hardRefreshFeed().finally(() => setPullRefreshing(false));
    }
  });

  useEffect(() => {
    let settleTimer = 0;
    const handleOffline = () => {
      window.clearTimeout(settleTimer);
      setIsOffline(true);
    };
    const handleOnline = () => {
      setIsOffline(false);
      // Screens refresh once the connection has settled, not the instant a network is picked,
      // so waking up or a Wi-Fi hand-off doesn't produce a round of failed loads.
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        setNetworkRefreshKey((key) => key + 1);
        if (currentUser?.id) void fetchSocialData(currentUser.id, true);
      }, NETWORK_SETTLE_MS);
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.clearTimeout(settleTimer);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [currentUser?.id, fetchSocialData]);

  // A tab stays mounted once it has been opened, so switching back to it is instant.
  if (!mountedTabs[tab]) setMountedTabs((previous) => ({ ...previous, [tab]: true }));

  // Signed in with a shared Reel link waiting: open Reels on it (once).
  if (screen === 'dashboard' && currentUser?.id && reelLinkTarget && !reelLinkTarget.opened) {
    setReelLinkTarget({ ...reelLinkTarget, opened: true });
    setTab('reels');
  }
  // caspianpal.me/ is the website, so the app moves its address to /app as soon as it opens there
  // (a sign-in return or a shared link): a reload or a bookmark then comes back to the app.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) moveOffHomePath();
  }, []);
  // A shared post link (https://caspianpal.me/?post=<id>) opens that post; the address is then cleaned.
  const postLinkPending = Boolean(postViewer?.fromLink);
  useEffect(() => {
    if (!postLinkPending) return;
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has('post')) return;
      url.searchParams.delete('post');
      window.history.replaceState(window.history.state, document.title, url.toString());
    } catch {
      // The address stays as it is; the post is open either way.
    }
  }, [postLinkPending]);
  // Android App Links (assetlinks.json): a caspianpal.me trip or profile link opened in the app.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    let launched = '';
    const open = (url) => {
      const link = appLinkFrom(url);
      if (!link) return;
      if (link.tripCode) { setTripLinkCode(link.tripCode); return; }
      setLinkFromAddress(link.handle);
      setProfileCardDone(false);
      setProfileLinkHandle(link.handle);
    };
    const listener = CapApp.addListener('appUrlOpen', ({ url }) => { launched = url; open(url); });
    void CapApp.getLaunchUrl().then((launch) => { if (launch?.url && launch.url !== launched) open(launch.url); }).catch(() => {});
    return () => { void listener.then((handle) => handle.remove()); };
  }, []);

  // A profile link opens that profile once you are signed in: someone else's over the current tab,
  // your own on the Profile tab. The address then says /app.
  useEffect(() => {
    if (!profileLinkHandle || screen !== 'dashboard' || !currentUser?.id) return undefined;
    let cancelled = false;
    const me = currentUser.id;
    void profileIdForHandle(supabase, profileLinkHandle).then(({ id, error }) => {
      if (cancelled) return;
      forgetProfileLink();
      leaveProfileLinkAddress();
      setProfileLinkHandle('');
      if (error) {
        console.warn('Profile link could not open:', error.message);
        showToast('Couldn’t open that profile. Check your connection and try the link again.', 'err');
        return;
      }
      if (!id) {
        showToast(`No one on Caspian Pal has the username ${profileLinkHandle}.`, 'err');
        return;
      }
      if (id === me) {
        setSelectedProfileId('');
        setTab('profile');
        return;
      }
      setSelectedProfileId(id);
    });
    return () => { cancelled = true; };
  }, [currentUser?.id, profileLinkHandle, screen, showToast]);
  const reelLinkOpened = Boolean(reelLinkTarget?.opened);
  useEffect(() => {
    if (!reelLinkOpened) return;
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has('reel')) return;
      url.searchParams.delete('reel');
      window.history.replaceState(window.history.state, document.title, url.toString());
    } catch {
      // The address bar keeps the link; the Reel is open either way.
    }
  }, [reelLinkOpened]);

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
  }, [feedLoadingMore, feedPosts.length, feedReels.length, loadMoreFeed, screen, tab]);

  // quiet: a background catch-up (reconnecting, back in the app). No loading rows, and a failure
  // keeps the list on screen; the next catch-up or opening the panel tries again.
  const fetchNotifications = useCallback(async (userId, { quiet = false } = {}) => {
    if (!userId) return [];
    if (quiet) {
      if (!(await readyToLoad(supabase))) return [];
    } else {
      setNotificationLoading(true);
      setNotificationError('');
    }
    const loadRows = (columns) => supabase
      .from('notifications')
      .select(columns)
      .eq('recipient_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);
    const baseColumns = 'id, recipient_id, actor_id, actor_username, actor_avatar, type, post_id, text, is_read, created_at';
    let { data, error } = await loadRows(`${baseColumns}, trip_id, trip_request_id, reel_id, reel_comment_id, post_comment_id, story_id`);
    // Before the Home upgrade migration there are no post comment or story columns.
    if (error && isMissingSchemaError(error)) ({ data, error } = await loadRows(`${baseColumns}, trip_id, trip_request_id, reel_id, reel_comment_id`));
    // Before the Reels phase 3 migration there are no reel columns, and before the
    // trip-notifications migration no trip columns.
    if (error && isMissingSchemaError(error)) ({ data, error } = await loadRows(`${baseColumns}, trip_id, trip_request_id`));
    if (error && isMissingSchemaError(error)) ({ data, error } = await loadRows(baseColumns));
    if (quiet && error) {
      console.warn('Notifications could not be refreshed in the background:', error.message);
      return [];
    }
    setNotificationLoading(false);
    if (quiet) setNotificationError('');
    if (error) {
      console.error('Notification load error:', error.message);
      setNotificationError(userError(`Could not load notifications.`, error));
      setNotifications([]);
      return [];
    }
    const clearedUpTo = notificationsClearedUpToRef.current;
    const rows = (data || []).filter((row) => (
      !removedNotificationIdsRef.current.has(row.id) && !(clearedUpTo && Date.parse(row.created_at) <= clearedUpTo)
    ));
    setNotifications(rows);
    return rows;
  }, []);

  const markNotificationsRead = useCallback(async (notificationIds) => {
    const userId = currentUser?.id;
    if (!userId || notificationIds.length === 0) return;
    const ids = [...new Set(notificationIds)].filter((id) => !pendingNotificationReadIds.current.has(id));
    if (ids.length === 0) return;
    ids.forEach((id) => pendingNotificationReadIds.current.add(id));

    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('recipient_id', userId)
      .in('id', ids);
    ids.forEach((id) => pendingNotificationReadIds.current.delete(id));
    if (error) {
      console.error('Notification read update error:', error.message);
      setNotificationError(userError(`Could not mark notifications as read.`, error));
      return;
    }
    setNotifications((previous) => previous.map((notification) => (
      ids.includes(notification.id) ? { ...notification, is_read: true } : notification
    )));
  }, [currentUser?.id]);

  // Removes notifications: the given ids (a row's ×), or with clearAll every notification up to the
  // newest one on screen (one that arrives meanwhile is kept). They leave the list at once; if the
  // server refuses, they come back with a note.
  const deleteNotifications = useCallback(async (ids, { clearAll = false } = {}) => {
    const userId = currentUser?.id;
    if (!userId) return;
    const wanted = new Set(ids);
    const targets = clearAll ? notifications : notifications.filter((notification) => wanted.has(notification.id));
    if (!targets.length) return;
    const targetIds = new Set(targets.map((notification) => notification.id));
    // Sent as the server wrote it (microseconds included), so the newest row is inside the range.
    const newest = targets.reduce((latest, notification) => (
      Date.parse(notification.created_at) > Date.parse(latest.created_at) ? notification : latest
    ));
    const clearedBefore = notificationsClearedUpToRef.current;
    targetIds.forEach((id) => removedNotificationIdsRef.current.add(id));
    if (clearAll) notificationsClearedUpToRef.current = Math.max(clearedBefore, Date.parse(newest.created_at) || 0);
    setNotifications((previous) => previous.filter((notification) => !targetIds.has(notification.id)));
    setNotificationError('');

    let request = supabase.from('notifications').delete({ count: 'exact' }).eq('recipient_id', userId);
    request = clearAll ? request.lte('created_at', newest.created_at) : request.in('id', [...targetIds]);
    const { error, count } = await request;
    const failed = clearAll ? 'Could not clear notifications.' : 'Could not remove this notification.';
    const undo = () => {
      targetIds.forEach((id) => removedNotificationIdsRef.current.delete(id));
      if (clearAll) notificationsClearedUpToRef.current = clearedBefore;
    };
    if (error) {
      console.error('Notification delete error:', error.message);
      undo();
      setNotifications((previous) => [
        ...previous.filter((notification) => !targetIds.has(notification.id)),
        ...targets
      ].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
      showToast(userError(failed, error), 'err');
      return;
    }
    if (count === 0) {
      // Nothing removed: already gone (another device), or removing is not allowed on this
      // database yet. A fresh load shows which.
      undo();
      const rows = await fetchNotifications(userId, { quiet: true });
      if (rows.some((row) => targetIds.has(row.id))) {
        console.error('Notification delete removed no rows: is the delete policy (20261227000000_notification_delete.sql) applied?');
        showToast(userError(failed), 'err');
      }
      return;
    }
    targetIds.forEach((id) => {
      clearSystemNotification(`notification:${id}`);
      clearPushNotification(`notification:${id}`);
    });
  }, [currentUser?.id, fetchNotifications, notifications, showToast]);

  // Opening the panel always refreshes the list.
  const openNotifications = () => {
    setNotificationOpen(true);
    if (currentUser?.id) void fetchNotifications(currentUser.id);
  };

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
          showToast(`You’ve used Caspian for ${settings.daily_usage_reminder} today.`);
        }
      } catch (timeError) {
        console.error('Could not persist daily screen time:', timeError);
        if (!screenTimeErrorShownRef.current) {
          screenTimeErrorShownRef.current = true;
          showToast(userError(`Daily usage tracking is unavailable.`, timeError), 'err');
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
      showToast(userError(`Could not ${approve ? 'approve' : 'decline'} follow request.`, requestError), 'err');
    } finally {
      setFollowRequestBusyId(null);
    }
  };


  useEffect(() => {
    if (screen !== 'dashboard' || !currentUser?.id) return undefined;
    const userId = currentUser.id;
    // Intentional: entering the dashboard shows the cached feed (or the loading state) straight away.
    // oxlint-disable-next-line react/set-state-in-effect -- starts the feed load for this session.
    fetchSocialData(userId);

    // Live changes update what's on screen in place: a like or comment anywhere updates that card's
    // counts, a deleted post leaves, a heartbeat moves one online dot. New posts, stories and
    // follows share one quiet first-page refresh, which keeps every loaded card where it is.
    let refreshTimer = 0;
    const refreshSoon = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => { void fetchSocialData(userId, true); }, LIVE_REFRESH_MS);
    };
    let repostTimer = 0;
    const repostsSoon = () => {
      window.clearTimeout(repostTimer);
      repostTimer = window.setTimeout(() => { void refreshFeedReposts(userId); }, 800);
    };
    const channel = supabase
      .channel(`social-feed-${userId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'posts' }, (payload) => {
        const row = payload.new;
        if (!row?.id) return;
        setFeedPosts((previous) => {
          const index = previous.findIndex((post) => post.id === row.id);
          if (index < 0) return previous;
          const post = previous[index];
          const changed = LIVE_POST_FIELDS.filter((key) => key in row && row[key] !== post[key]);
          if (!changed.length) return previous;
          const next = [...previous];
          next[index] = { ...post, ...Object.fromEntries(changed.map((key) => [key, row[key]])) };
          return next;
        });
      })
      // A vote anywhere moves the counts on polls you can see.
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'post_poll_options' }, (payload) => {
        const row = payload.new;
        if (!row?.post_id || !row.id) return;
        setFeedPolls((previous) => {
          const current = previous[row.post_id];
          if (!current?.options?.some((option) => option.id === row.id && option.votes !== Number(row.votes_count))) return previous;
          const options = current.options.map((option) => (option.id === row.id ? { ...option, votes: Number(row.votes_count) || 0 } : option));
          return { ...previous, [row.post_id]: { ...current, options, total: options.reduce((sum, option) => sum + option.votes, 0) } };
        });
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'posts' }, (payload) => {
        const postId = payload.old?.id;
        if (!postId) return;
        setFeedPosts((previous) => (previous.some((post) => post.id === postId)
          ? previous.filter((post) => post.id !== postId)
          : previous));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts' }, (payload) => {
        if (payload.new?.user_id !== userId) refreshSoon();
      })
      // A new Reel from someone else counts toward the "New posts" pill the same way.
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reels' }, (payload) => {
        if (payload.new?.user_id !== userId) refreshSoon();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reposts' }, repostsSoon)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'stories' }, refreshSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follows', filter: `following_id=eq.${userId}` }, refreshSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follows', filter: `follower_id=eq.${userId}` }, refreshSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_activity_status' }, (payload) => {
        const row = payload.new?.user_id ? payload.new : null;
        const statusUserId = row?.user_id || payload.old?.user_id;
        if (!statusUserId || statusUserId === userId) return;
        const own = privacyProfileRef.current;
        const person = feedProfilesRef.current.get(statusUserId);
        if (!person || own?.privacy_settings?.show_activity_status === false) return;
        const shows = row?.is_online === true
          && person.privacy_settings?.show_activity_status !== false
          && !(own?.blocked_users || []).includes(statusUserId)
          && !(person.blocked_users || []).includes(userId);
        setOnlineUserIds((previous) => {
          const listed = previous.includes(statusUserId);
          if (listed === shows) return previous;
          return shows ? [...previous, statusUserId] : previous.filter((id) => id !== statusUserId);
        });
      })
      .subscribe();

    // Quiet retries pause while the app is in the background, so a refresh that failed meanwhile
    // is retried when it's back on screen.
    const retryWhenVisible = () => {
      if (document.visibilityState === 'visible' && feedRetry.pending) void fetchSocialData(userId, true);
    };
    document.addEventListener('visibilitychange', retryWhenVisible);

    return () => {
      window.clearTimeout(refreshTimer);
      window.clearTimeout(repostTimer);
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', retryWhenVisible);
      feedRetry.cancel();
    };
  }, [screen, currentUser?.id, feedRetry, fetchSocialData, refreshFeedReposts]);

  // Online status. It follows the setting itself, not the profile object: every social refresh
  // stores a new copy of the profile, and someone else's status change triggers one, so following
  // the object made each status write answer the last one (two people online kept writing to each
  // other and refreshing their feeds many times a second).
  const showActivityStatus = privacyProfile ? privacyProfile.privacy_settings?.show_activity_status !== false : null;
  useEffect(() => {
    if (screen !== 'dashboard' || !currentUser?.id || showActivityStatus === null) return undefined;
    const userId = currentUser.id;
    const setOnline = async (isOnline) => {
      const { error } = await supabase.from('user_activity_status').upsert({
        user_id: userId,
        is_online: isOnline,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id' });
      if (error) console.error('Activity status update error:', error.message);
    };
    if (!showActivityStatus) {
      supabase.from('user_activity_status').delete().eq('user_id', userId)
        .then(({ error }) => { if (error) console.error('Activity status removal error:', error.message); });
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
  }, [currentUser?.id, screen, showActivityStatus]);

  useEffect(() => {
    if (screen !== 'dashboard' || !currentUser?.id) return undefined;
    const userId = currentUser.id;
    let active = true;
    let joinedBefore = false;
    // oxlint-disable-next-line react/set-state-in-effect -- starts the notification load for this session.
    fetchNotifications(userId);

    const channel = supabase
      .channel(`notifications-${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_id=eq.${userId}`
      }, (payload) => {
        if (!active || !payload.new?.id) return;
        setNotifications((previous) => [
          payload.new,
          ...previous.filter((notification) => notification.id !== payload.new.id)
        ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 50));
        announceActivityRef.current?.(payload.new);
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
        if (status === 'SUBSCRIBED') {
          // Rejoined after a dropped connection: anything sent meanwhile was never pushed.
          if (joinedBefore) void fetchNotifications(userId, { quiet: true });
          joinedBefore = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          // Supabase reconnects by itself; the rejoin above catches up.
          console.warn('Notification realtime status:', status);
        }
      });
    // Back in the app: a phone asleep in a pocket often drops live updates without saying so.
    const catchUp = () => {
      if (document.visibilityState === 'visible') void fetchNotifications(userId, { quiet: true });
    };
    document.addEventListener('visibilitychange', catchUp);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', catchUp);
      supabase.removeChannel(channel);
    };
  }, [screen, currentUser?.id, fetchNotifications]);

  // Reconnected (the app's own settled "online" signal): catch up quietly.
  useEffect(() => {
    if (!networkRefreshKey || screen !== 'dashboard' || !currentUser?.id) return;
    // oxlint-disable-next-line react/set-state-in-effect -- a quiet catch-up; state only changes after the fetch.
    void fetchNotifications(currentUser.id, { quiet: true });
  }, [currentUser?.id, fetchNotifications, networkRefreshKey, screen]);

  useEffect(() => {
    if (!notificationOpen) return;
    const prefs = privacyProfile?.privacy_settings?.notifications || {};
    if (prefs.paused) return;
    const unreadIds = notifications.filter((notification) => (
      !notification.is_read && notification.type !== 'trip_request' && notificationAllowed(notification, prefs, notificationAudience)
    )).map((notification) => notification.id);
    if (unreadIds.length > 0) markNotificationsRead(unreadIds);
  }, [notificationOpen, notifications, markNotificationsRead, notificationAudience, privacyProfile]);

  const onlyVerifiedNotifications = Boolean(privacyProfile?.privacy_settings?.notifications?.only_verified);
  useEffect(() => {
    if (!onlyVerifiedNotifications) return;
    const unchecked = [...new Set(notifications.map((row) => row.actor_id).filter(Boolean))]
      .filter((id) => !checkedActorIdsRef.current.has(id));
    if (!unchecked.length) return;
    unchecked.forEach((id) => checkedActorIdsRef.current.add(id));
    void supabase.from('profiles').select('id').in('id', unchecked).eq('is_verified', true).then(({ data, error }) => {
      if (error) {
        unchecked.forEach((id) => checkedActorIdsRef.current.delete(id));
        return;
      }
      if (data?.length) setVerifiedActorIds((current) => [...new Set([...current, ...data.map((row) => row.id)])]);
    });
  }, [notifications, onlyVerifiedNotifications]);

  useEffect(() => {
    if (openPostMenuId === null) return undefined;
    const closeOutside = (event) => {
      if (openPostMenuId !== null) {
        const menuRoot = document.querySelector('[data-post-menu-open="true"]');
        if (!menuRoot || !menuRoot.contains(event.target)) setOpenPostMenuId(null);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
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
  }, [openPostMenuId]);

  useEffect(() => {
    if (!currentUser?.id || stories.length === 0) return undefined;
    const expiresAt = Math.min(...stories.map((story) => new Date(story.expires_at).getTime()));
    const timer = setTimeout(() => fetchSocialData(currentUser.id, true), Math.max(0, expiresAt - Date.now() + 1000));
    return () => clearTimeout(timer);
  }, [currentUser?.id, fetchSocialData, stories]);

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
      // Returning members usually have nothing new to save, so opening the app costs one round trip, not two.
      if (existing && existing.username === profile.username && existing.full_name === profile.full_name
        && (existing.avatar_url || null) === profile.avatar_url) {
        return existing;
      }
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

  // Puts the app back to its signed-out state. Used by Log out, and when a saved sign-in ends by
  // itself (revoked or expired on the server), so one account's data never stays on screen.
  const clearSessionState = useCallback(() => {
    signedInUserIdRef.current = '';
    profileSyncedRef.current = false;
    clearBootProfile();
    socialFeedCache.clear();
    resetHiddenAuthors();
    setFeedMode('Home');
    feedStreamRef.current = homeFeedMode('Home');
    feedStreamStateRef.current = { asOf: null, loaded: 0 };
    newPostIdsRef.current = new Set();
    setFeedTrips([]);
    setNewPostsCount(0);
    setFeedPolls({});
    setQuotedItems({ posts: {}, trips: {} });
    extrasRequestedRef.current = { polls: new Set(), posts: new Set(), trips: new Set() };
    viewedFeedPostIds.current = new Set();
    setCommunityHome({ status: 'idle', communities: [], discussions: [] });
    setRepostChoice(null);
    setInsightsPostId('');
    setPostQuote(null);
    setPostPollOn(false);
    setPostPollOptions(['', '']);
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
    setReelStudioAudio(null);
    setDrawerOpen(false);
    setCompanionsOpen(false);
    setSavedOpen(false);
    setSupportOpen(false);
    setLegalView(null);
    setInfoPage('');
    setPreferencesOpen(false);
    setNotificationOpen(false);
    setProfileRequest(null);
    setTripsViewRequest(null);
    setTripFocusRequest(null);
    setSafetySettings(null);
    setActiveSafetyTrip(null);
    setSelectedProfileId('');
    setMessageMode('direct');
    setOauthSignIn(false);
    setLaunchSplash(false);
    setCurrentUser(null);
    setTab('trips');
    setScreen('welcome');
  }, []);

  // Remember the member's profile basics for an instant start next time (see readBootState).
  useEffect(() => {
    if (currentUser?.id) writeBootProfile(currentUser);
  }, [currentUser]);

  useEffect(() => {
    let active = true;
    const initialOAuthError = oauthErrorMessage(new URL(window.location.href));
    // oauthSignIn already starts true for this URL (see readBootState).
    const hasInitialOAuthCallback = hasOAuthCallbackUrl();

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
        // Google returns to the home page; the member is in the app now, so the address says so.
        if (currentUrl.pathname === '/' || currentUrl.pathname === '/index.html') currentUrl.pathname = '/app';
        window.history.replaceState({}, document.title, currentUrl.toString());
      }
    };

    // Opens the app for a confirmed member. Only a new sign-in jumps to Home; confirming the member
    // who is already in the app just refreshes their details where they are.
    const enterApp = (user) => {
      if (!active) return;
      const isNewSignIn = signedInUserIdRef.current !== user.id;
      if (isNewSignIn && signedInUserIdRef.current) clearSessionState(); // another account signed in here
      signedInUserIdRef.current = user.id;
      setCurrentUser((previous) => (previous?.id === user.id ? { ...previous, ...user } : user));
      if (isNewSignIn) {
        setTab('trips');
        setScreen('dashboard');
      }
      setOauthSignIn(false);
      setLaunchSplash(false);
    };

    // Confirms a sign-in that isn't in the app yet (Google, or a saved sign-in without a remembered
    // profile): makes sure the profile row exists, then opens the app. A slow network never holds
    // people on the splash: after SIGN_IN_WAIT_MS the app opens and the profile fills in later.
    let signInInProgress = '';
    const finishSignIn = async (session) => {
      const authUser = session?.user;
      if (!active || !authUser?.id || signInInProgress === authUser.id) return;
      signInInProgress = authUser.id;
      if (hasInitialOAuthCallback) cleanOAuthCallbackUrl();
      const openAnyway = window.setTimeout(() => enterApp(toUser(authUser)), SIGN_IN_WAIT_MS);
      try {
        const profile = await ensureAuthProfile(authUser);
        if (!active) return;
        profileSyncedRef.current = true;
        enterApp(withProfile(toUser(authUser), profile));
      } catch (profileError) {
        if (!active) return;
        console.error('Signed-in profile setup error:', profileError.message);
        showToast(userError(`Signed in, but profile setup failed.`, profileError), 'err');
        enterApp(toUser(authUser));
      } finally {
        window.clearTimeout(openAnyway);
        signInInProgress = '';
      }
    };

    // Refreshes the profile of a member who opened straight into the app from the remembered
    // profile. No spinner and no tab change; a failure stays quiet and the next check retries.
    let quietSyncRunning = false;
    const syncProfileQuietly = async (authUser) => {
      if (quietSyncRunning) return;
      quietSyncRunning = true;
      try {
        const profile = await ensureAuthProfile(authUser);
        if (!active || signedInUserIdRef.current !== authUser.id) return;
        profileSyncedRef.current = true;
        const fresh = withProfile(toUser(authUser), profile);
        setCurrentUser((previous) => (previous?.id === authUser.id ? { ...previous, ...fresh } : previous));
      } catch (syncError) {
        console.warn('Profile refresh skipped:', syncError?.message || syncError);
      } finally {
        quietSyncRunning = false;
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
      setOauthSignIn(true);
      if (closeBrowser) await closeOAuthBrowser();

      try {
        const callbackUrl = new URL(url);
        const callbackHash = new URLSearchParams(callbackUrl.hash.slice(1));
        const accessToken = callbackHash.get('access_token') || callbackUrl.searchParams.get('access_token');
        const refreshToken = callbackHash.get('refresh_token') || callbackUrl.searchParams.get('refresh_token') || '';
        const authCode = callbackUrl.searchParams.get('code');
        const callbackError = oauthErrorMessage(callbackUrl);

        if (callbackError) {
          if (active) {
            showToast(callbackError, 'err');
            setOauthSignIn(false);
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
          showToast('Google sign-in did not return a session. Try again.', 'err');
          setOauthSignIn(false);
        }
      } catch (callbackError) {
        if (active) {
          console.error('OAuth callback error:', callbackError.message);
          showToast(userError(`Google sign-in failed.`, callbackError), 'err');
          setOauthSignIn(false);
        }
      } finally {
        handlingOAuthCallback = false;
      }
    };

    // Supabase calls this while holding its auth lock, so work that queries Supabase runs on the next tick.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        if (hasInitialOAuthCallback) cleanOAuthCallbackUrl();
        if (signedInUserIdRef.current === session.user.id) {
          // Already in the app as this member. Supabase re-announces the session at launch, every
          // time the app comes back to the foreground, and on each token refresh: none of these
          // should show a spinner or move the member back to Home.
          if (!profileSyncedRef.current) window.setTimeout(() => { void syncProfileQuietly(session.user); }, 0);
          return;
        }
        window.setTimeout(() => { void finishSignIn(session); }, 0);
        return;
      }

      if (event === 'SIGNED_OUT') {
        forgetPushRegistration();
        if (signedInUserIdRef.current) clearSessionState();
        setOauthSignIn(false);
        setLaunchSplash(false);
        return;
      }

      if (event === 'INITIAL_SESSION') {
        if (hasInitialOAuthCallback) {
          cleanOAuthCallbackUrl();
          showToast(initialOAuthError || 'Google sign-in did not finish. Try again.', 'err');
          setOauthSignIn(false);
        }
        // No usable session at launch. If one is still saved, Supabase only couldn't reach the
        // server (offline): keep the member in the app; Supabase retries when the connection returns.
        const stored = readStoredSession();
        if (stored) {
          if (!signedInUserIdRef.current) enterApp(toUser(stored.user));
        } else {
          // Signed out while the app was closed (or the session expired): no pushes for it here.
          forgetPushRegistration();
          if (signedInUserIdRef.current) clearSessionState();
        }
        setLaunchSplash(false);
      }
    });

    // Safety net for the launch splash: if Supabase hasn't answered in time, open with what is saved.
    const splashTimer = bootSplash
      ? window.setTimeout(() => {
          if (!active || signedInUserIdRef.current) return;
          const stored = readStoredSession();
          if (stored) enterApp(toUser(stored.user));
          else setLaunchSplash(false);
        }, SIGN_IN_WAIT_MS)
      : 0;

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
          if (active && !handlingOAuthCallback && !signInInProgress) setOauthSignIn(false);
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
      window.clearTimeout(splashTimer);
      subscription.unsubscribe();
      if (urlHandle) void urlHandle.then((handle) => handle.remove());
      if (browserFinishedHandle) void browserFinishedHandle.then((handle) => handle.remove());
    };
  }, [bootSplash, clearSessionState, ensureAuthProfile, showToast]);

  // DigiLocker sends the member back here after they share their ID (digilocker.js). Wired up only
  // once the DigiLocker build settings are in place; each return is handled once.
  const handledDigilockerUrl = useRef('');
  useEffect(() => {
    const userId = currentUser?.id;
    if (!userId || !digilockerReady()) return undefined;
    let active = true;
    const finish = async (url) => {
      if (!url || !isDigilockerReturn(url) || handledDigilockerUrl.current === url) return;
      handledDigilockerUrl.current = url;
      const result = await finishDigilocker(supabase, url, userId);
      if (!active) return;
      showToast(result.message, result.ok ? 'ok' : 'err');
      if (result.ok) {
        setProfileRefreshBump((value) => value + 1);
        window.dispatchEvent(new Event('caspian:verification-changed'));
      }
    };
    if (!Capacitor.isNativePlatform()) {
      const href = window.location.href;
      if (isDigilockerReturn(href)) {
        window.history.replaceState(window.history.state, '', `${window.location.origin}${APP_PATH}`);
        void finish(href);
      }
      return () => { active = false; };
    }
    const handle = CapApp.addListener('appUrlOpen', ({ url }) => {
      if (!isDigilockerReturn(url)) return;
      void Browser.close().catch(() => {});
      void finish(url);
    });
    void CapApp.getLaunchUrl().then((launch) => finish(launch?.url)).catch(() => {});
    return () => {
      active = false;
      void handle.then((listener) => listener.remove());
    };
  }, [currentUser?.id, showToast]);

  const googleLogin = async () => {
    const native = Capacitor.isNativePlatform();
    setOauthSignIn(true);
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
      showToast(userError(`Could not start Google sign-in.`, oauthError), 'err');
      setOauthSignIn(false);
    }
  };

  const logout = async () => {
    // Live location stops on this phone, and its pins are cleared, while the session still works.
    await import('./tripLiveShare').then(({ stopAllLiveShares }) => stopAllLiveShares(supabase)).catch(() => undefined);
    // This phone stops getting pushes for the account (its token is deleted while the session works).
    await removePushRegistration(supabase).catch(() => undefined);
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        // The server could not be reached (e.g. offline). Supabase then keeps the saved session,
        // which would sign the user straight back in next time, so end it on this device.
        console.warn('Sign-out request failed; signing out on this device:', signOutError.message);
        const { error: localError } = await supabase.auth.signOut({ scope: 'local' });
        if (localError) console.error('Local sign-out error:', localError.message);
      }
    } catch (signOutError) {
      console.error('Sign-out error:', signOutError?.message || signOutError);
    }
    clearSessionState();
  };

  // First-time traveller onboarding: shown until the member has chosen a gender, which
  // Boys Only / Girls Only trips depend on. Skipped quietly if the trips migration is missing.
  useEffect(() => {
    const userId = currentUser?.id;
    if (screen !== 'dashboard' || !userId || onboardingCheckedFor.current === userId) return;
    onboardingCheckedFor.current = userId;
    void (async () => {
      const { data, error } = await supabase.from('profiles')
        .select(`${TRAVEL_PROFILE_COLUMNS},is_admin,city`).eq('id', userId).maybeSingle();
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
    showToast('You’re all set. Happy travels.');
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
    // oxlint-disable-next-line react/set-state-in-effect -- false positive: the count is only set after its await.
    void refreshTripPendingCount();
    const channel = supabase.channel(`trip-request-badge-${currentUser.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_requests' }, () => { void refreshTripPendingCount(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [currentUser?.id, networkRefreshKey, refreshTripPendingCount, screen]);

  const openTripChat = useCallback((groupId) => {
    if (!groupId) return;
    communityReturnRef.current = null;
    setJourneyTripId('');
    setSelectedProfileId('');
    setDirectMessageTargetId('');
    setMessageGroupTarget({ id: groupId, key: Date.now() });
    setMessageMode('direct');
    setTab('message');
  }, []);

  // A travel community's chat (a tapped push or banner): the Community tab opens it once its list loads.
  const openCommunityChat = useCallback((communityId) => {
    if (!communityId) return;
    // Communities are hidden (featureFlags.js): a tapped community notification opens Messages.
    if (!FEATURES.communities) { setTab('message'); return; }
    communityReturnRef.current = null;
    setJourneyTripId('');
    setSelectedProfileId('');
    setMessageMode('community');
    setCommunityRoomRequest({ id: communityId, key: Date.now() });
    setTab('message');
  }, []);

  // The open community room changed ('' for none). A room opened on request is done with once it
  // closes, so the Community tab opens on the list the next time instead of reopening it.
  const handleCommunityRoomChange = useCallback((communityId) => {
    setOpenCommunityId(communityId);
    if (!communityId) setCommunityRoomRequest(null);
  }, []);

  const openCommunityGroup = useCallback((groupId, communityId) => {
    openTripChat(groupId);
    communityReturnRef.current = groupId && communityId ? { communityId, opened: false } : null;
  }, [openTripChat]);

  const handleThreadOpenChange = useCallback((open) => {
    setDmThreadOpen(open);
    // A group chat opened from a trip or a community is done with once it closes, so coming back to
    // Trip chats & DMs later (which mounts Messages again) doesn't reopen it.
    if (!open) setMessageGroupTarget((current) => (current.id ? { id: '', key: 0 } : current));
    const pending = communityReturnRef.current;
    if (!pending) return;
    if (open) {
      pending.opened = true;
      return;
    }
    if (!pending.opened) return;
    communityReturnRef.current = null;
    setMessageMode('community');
    setCommunityRoomRequest({ id: pending.communityId, key: Date.now() });
  }, []);

  const openCreateTrip = () => {
    setCreateChooserOpen(false);
    // Anyone can write a trip; publishing it needs a verified government ID.
    setCreateTripOpen(true);
  };

  const openReelStudio = () => {
    setCreateChooserOpen(false);
    setTab('reels');
    setReelStudioAudio(null);
    setReelStudioToken(Date.now());
  };
  const openReelWithAudio = useCallback((audio) => {
    setSelectedProfileId('');
    setTab('reels');
    setReelStudioAudio(audio?.name ? { name: String(audio.name), artist: String(audio.artist || '') } : null);
    setReelStudioToken(Date.now());
  }, []);
  // Screens opened from the side drawer close when another part of the app takes over.
  const closeDrawerScreens = useCallback(() => {
    setCompanionsOpen(false);
    setSavedOpen(false);
    setSupportOpen(false);
    setEarningsOpen(false);
    setMenuHub('');
  }, []);

  const openCreatorStudio = () => {
    closeDrawerScreens();
    setSelectedProfileId('');
    setTab('reels');
    setCreatorStudioToken(Date.now());
  };

  // Cross-screen navigation. Requests carry a fresh key so repeating the same request works.
  const openTrip = useCallback((tripId, section = '') => {
    if (!tripId) return;
    closeDrawerScreens();
    setConnectOpen(false);
    setSelectedProfileId('');
    setJourneyTripId('');
    setTripFocusRequest({ id: tripId, key: Date.now(), section });
    setTab('trips');
  }, [closeDrawerScreens]);

  // Joining from a trip link before signing in: once in, the trip opens.
  useEffect(() => {
    if (!tripAfterSignIn || screen !== 'dashboard' || !currentUser?.id) return undefined;
    let cancelled = false;
    void tripIdForCode(supabase, tripAfterSignIn).then(({ id, error }) => {
      if (cancelled) return;
      forgetTripLink();
      leaveTripLinkAddress();
      setTripAfterSignIn('');
      if (id) openTrip(id);
      else showToast(error ? 'Couldn’t open that trip. Check your connection and try the link again.' : 'That trip is no longer available.', 'err');
    });
    return () => { cancelled = true; };
  }, [tripAfterSignIn, screen, currentUser?.id, openTrip, showToast]);

  const closeTripLink = useCallback(() => {
    setTripLinkCode('');
    leaveTripLinkAddress();
  }, []);
  // "Join on Caspian Pal": signed in, open the trip; signed out, sign in first and open it after.
  const joinFromTripLink = async () => {
    if (screen !== 'dashboard' || !currentUser?.id) {
      rememberTripLink(tripLinkCode);
      setTripAfterSignIn(tripLinkCode);
      setTripLinkCode('');
      setWelcomeStart(2);
      return;
    }
    setTripLinkBusy(true);
    const { id, error } = await tripIdForCode(supabase, tripLinkCode);
    setTripLinkBusy(false);
    if (!id) {
      showToast(error ? 'Couldn’t open that trip. Check your connection and try again.' : 'That trip is no longer available.', 'err');
      return;
    }
    closeTripLink();
    openTrip(id);
  };


  const openTripsView = useCallback((view, query) => {
    closeDrawerScreens();
    setConnectOpen(false);
    setSelectedProfileId('');
    setJourneyTripId('');
    setTripsViewRequest({ view, query, key: Date.now() });
    setTab('trips');
  }, [closeDrawerScreens]);

  const openProfileTarget = useCallback((target) => {
    setProfileRequest({ target, key: Date.now() });
    setTab('profile');
  }, []);

  const openDirectMessage = useCallback((recipientId) => {
    closeDrawerScreens();
    communityReturnRef.current = null;
    setConnectOpen(false);
    setJourneyTripId('');
    setSelectedProfileId('');
    setDirectMessageTargetId(recipientId || '');
    setDirectMessageKey(Date.now());
    setMessageMode('direct');
    setTab('message');
  }, [closeDrawerScreens]);

  // Sheets and panels that would cover a screen opened from a banner or a phone notification.
  // Composers (post, story, trip) stay open so nothing typed is lost.
  const closeOverlays = useCallback(() => {
    setNotificationOpen(false);
    setDrawerOpen(false);
    setCompanionsOpen(false);
    setSavedOpen(false);
    setSupportOpen(false);
    setLegalView(null);
    setConnectOpen(false);
    setPreferencesOpen(false);
    setInfoPage('');
    settingsReturnRef.current = '';
    setSettingsFlat(false);
    setSettingsPage('');
    setCreateChooserOpen(false);
    setStoryViewerId(null);
    setStoryViewersOpen(false);
    setCommentPostId(null);
    setCommentFocusId('');
    setSharePostId(null);
    setShareReel(null);
    setPostViewer(null);
    setEditingPost(null);
    setReportTarget(null);
  }, []);

  // A notification, wherever it is tapped (the panel, a banner, the phone's notification shade),
  // is marked read and opens what it is about:
  //   join request → Explore → Requests (accept/decline in one tap); an answer → that trip;
  //   follow → that person's profile; story like → your stories;
  //   post activity (likes, comments, replies, mentions, tags) → that post full screen, with its
  //   comments open on the comment it is about;
  //   Reel activity → that Reel in the Reels tab, with its comments open on the comment it is about.
  const openNotificationTarget = useCallback((notification) => {
    if (!notification?.type) return;
    if (notification.id && !notification.is_read) void markNotificationsRead([notification.id]);
    if (notification.id) {
      clearSystemNotification(`notification:${notification.id}`);
      clearPushNotification(`notification:${notification.id}`);
    }
    closeOverlays();
    const { type } = notification;
    if (REEL_NOTIFICATION_TYPES.has(type)) {
      if (!notification.reel_id) return;
      const commentId = notification.reel_comment_id || '';
      setSelectedProfileId('');
      setTab('reels');
      setReelLinkTarget({ id: notification.reel_id, token: Date.now(), opened: true, comments: Boolean(commentId), commentId });
    } else if (type === 'verification_submitted') setAdminReviewOpen(true);
    else if (VERIFICATION_NOTIFICATION_TYPES.has(type)) setVerificationIntent('notice');
    else if (type === 'trip_request') openTripsView('requests');
    else if (TRIP_NOTIFICATION_TYPES.has(type)) {
      if (notification.trip_id) openTrip(notification.trip_id);
      else openTripsView('mine');
    } else if (type === 'follow') {
      if (notification.actor_id) setSelectedProfileId(notification.actor_id);
    } else if (type === 'story_like') {
      // Your stories, from the one that was liked (or your first); they may have expired since.
      const own = stories.filter((story) => story.user_id === currentUser?.id)
        .sort((first, second) => new Date(first.created_at).getTime() - new Date(second.created_at).getTime());
      const target = own.find((story) => story.id === notification.story_id) || own[0];
      if (target) {
        setTab('home');
        setStoryReply('');
        setStoryViewerId(target.id);
      }
    } else if (notification.post_id) {
      const onComment = POST_COMMENT_NOTIFICATION_TYPES.has(type);
      setPostViewer({
        id: notification.post_id,
        commentId: onComment ? notification.post_comment_id || '' : '',
        comments: onComment,
        key: Date.now()
      });
    }
  }, [closeOverlays, currentUser?.id, markNotificationsRead, openTrip, openTripsView, stories]);

  // ---- New messages: unread counts, banners and phone notifications --------------------------
  const notificationPrefsLive = privacyProfile?.privacy_settings?.notifications || {};
  const openChatOnScreen = tab === 'message' && messageMode === 'direct' ? activeChatKey : '';
  const openChat = useCallback((chatKey) => {
    if (!chatKey) return;
    closeOverlays();
    setLiveAlert(null);
    if (chatKey.startsWith('group:')) openTripChat(chatKey.slice('group:'.length));
    else if (chatKey.startsWith('user:')) openDirectMessage(chatKey.slice('user:'.length));
    else if (chatKey.startsWith('community:')) openCommunityChat(chatKey.slice('community:'.length));
  }, [closeOverlays, openCommunityChat, openDirectMessage, openTripChat]);

  // In the app: a banner, plus a silent entry in the phone's notification shade.
  // App in the background: a heads-up phone notification.
  // Settings → Chat and messages: with Message sound off, phone notifications arrive silently;
  // with In-app banners off, nothing drops in from the top.
  const handleChatAlert = useCallback((alert) => {
    const inBackground = document.visibilityState === 'hidden';
    const { messageSound, messageBanners } = readDevicePrefs();
    // While the app is away, a server push brings this message to a phone push has reached before,
    // so the app does not post a second one.
    if (!(inBackground && pushReachesThisPhone())) {
      void showSystemNotification({
        key: alert.chatKey,
        title: alert.title,
        body: alert.isRequest ? `Message request: ${alert.body}` : alert.body,
        channel: inBackground && messageSound ? CHANNELS.messages : CHANNELS.quiet,
        extra: { kind: 'chat', chatKey: alert.chatKey }
      });
    }
    if (inBackground) return;
    if (messageBanners) setLiveAlert({ ...alert, tag: alert.isRequest ? 'Message request' : 'now' });
    playMessageChime();
  }, []);

  // Pinned, muted, marked-unread and deleted chats (this device, this account).
  const chatInbox = useChatInboxPrefs(currentUser?.id || '');
  const { unreadByChat: newMessagesByChat, markedChats: markedRequestChats, markRead: markChatRead } = useChatAlerts({
    supabase,
    userId: screen === 'dashboard' ? currentUser?.id || '' : '',
    openChatKey: openChatOnScreen,
    readReceipts: privacyProfile ? privacyProfile.privacy_settings?.read_receipts !== false : null,
    blockedIds: privacyProfile?.blocked_users || [],
    mutedIds: privacyProfile?.muted_users || [],
    mutedChats: chatInbox.muted,
    alertsOn: !notificationPrefsLive.paused && notificationPrefsLive.direct_messages !== false,
    refreshKey: networkRefreshKey,
    onAlert: handleChatAlert
  });
  // Chats marked unread by hand count like chats with new messages, on the rows and the tab badge.
  const unreadByChat = useMemo(() => {
    if (!chatInbox.unread.size) return newMessagesByChat;
    const merged = { ...newMessagesByChat };
    chatInbox.unread.forEach((chatKey) => { merged[chatKey] = Math.max(1, merged[chatKey] || 0); });
    return merged;
  }, [chatInbox.unread, newMessagesByChat]);
  // The dock's Messages badge counts Primary and group chats only. Message requests are left out:
  // the Requests tab inside Messages counts them. Messages reports its own list once its inbox has
  // loaded; until then each unread sender is checked with the same rule (messageRequests.js).
  const [inboxRequestIds, setInboxRequestIds] = useState(null);
  const reportInboxRequests = useCallback((ids) => setInboxRequestIds((previous) => (
    Array.isArray(ids) && Array.isArray(previous) && previous.length === ids.length && previous.every((id, index) => id === ids[index]) ? previous : ids
  )), []);
  const unreadChatKeys = useMemo(() => Object.keys(newMessagesByChat), [newMessagesByChat]);
  const requestChatKeys = useRequestChats({
    supabase,
    userId: screen === 'dashboard' ? currentUser?.id || '' : '',
    unreadKeys: unreadChatKeys,
    markedKeys: markedRequestChats,
    accepted: privacyProfile?.privacy_settings?.accepted_requests,
    reported: inboxRequestIds,
    refreshKey: networkRefreshKey
  });
  const unreadChatCount = Object.keys(unreadByChat).filter((chatKey) => !requestChatKeys.has(chatKey)).length;

  // A chat on screen needs no banner or phone notification of its own, and is no longer unread.
  const { setUnread: setChatUnread } = chatInbox;
  useEffect(() => {
    if (!openChatOnScreen) return;
    clearSystemNotification(openChatOnScreen);
    clearPushNotification(openChatOnScreen);
    setChatUnread(openChatOnScreen, false);
    // oxlint-disable-next-line react/set-state-in-effect -- the banner for the chat just opened goes away.
    setLiveAlert((current) => (current?.chatKey === openChatOnScreen ? null : current));
  }, [openChatOnScreen, setChatUnread]);
  // The same for a travel community's chat.
  const openCommunityKey = tab === 'message' && messageMode === 'community' && openCommunityId ? `community:${openCommunityId}` : '';
  useEffect(() => {
    if (!openCommunityKey) return;
    clearPushNotification(openCommunityKey);
    // oxlint-disable-next-line react/set-state-in-effect -- the banner for the community just opened goes away.
    setLiveAlert((current) => (current?.chatKey === openCommunityKey ? null : current));
  }, [openCommunityKey]);
  // Back in the app with a chat on screen: pushes for it that arrived meanwhile leave the status bar.
  const chatsOnScreenRef = useRef([]);
  useEffect(() => { chatsOnScreenRef.current = [openChatOnScreen, openCommunityKey].filter(Boolean); });
  useEffect(() => {
    const clearOnReturn = () => {
      if (document.visibilityState === 'visible') chatsOnScreenRef.current.forEach(clearPushNotification);
    };
    document.addEventListener('visibilitychange', clearOnReturn);
    return () => document.removeEventListener('visibilitychange', clearOnReturn);
  }, []);

  // New activity: trip requests and answers get a banner in the app; with the app in the
  // background, every kind the person has notifications on for goes to the phone.
  useEffect(() => {
    announceActivityRef.current = async (notification) => {
      if (notification.type === 'verification_approved') markVerified(true);
      else if (notification.type === 'verification_revoked') markVerified(false);
      const prefs = privacyProfileRef.current?.privacy_settings?.notifications || {};
      let audience = notificationAudienceRef.current;
      const actorId = notification.actor_id;
      // A sender seen for the first time while "Only from verified travellers" is on.
      if (prefs.only_verified && actorId && !prefs.paused && FILTERABLE_NOTIFICATION_TYPES.has(notification.type)
        && !checkedActorIdsRef.current.has(actorId)) {
        checkedActorIdsRef.current.add(actorId);
        const { data } = await supabase.from('profiles').select('is_verified').eq('id', actorId).maybeSingle();
        if (data?.is_verified) {
          audience = { ...audience, verified: new Set([...audience.verified, actorId]) };
          setVerifiedActorIds((current) => (current.includes(actorId) ? current : [...current, actorId]));
        }
      }
      if (!notificationAllowed(notification, prefs, audience) || actorId === currentUser?.id) return;
      const title = ACTIVITY_TITLES[notification.type] || 'Caspian';
      const body = activityText(notification);
      if (!body) return;
      if (document.visibilityState === 'hidden') {
        // Every kind of activity also arrives as a server push on a phone push has reached before.
        if (pushReachesThisPhone()) return;
        void showSystemNotification({
          key: `notification:${notification.id}`,
          title,
          body,
          channel: CHANNELS.activity,
          extra: {
            kind: 'notification',
            id: notification.id,
            type: notification.type,
            trip_id: notification.trip_id || '',
            post_id: notification.post_id || '',
            post_comment_id: notification.post_comment_id || '',
            story_id: notification.story_id || '',
            reel_id: notification.reel_id || '',
            reel_comment_id: notification.reel_comment_id || '',
            actor_id: notification.actor_id || ''
          }
        });
      } else if (TRIP_NOTIFICATION_TYPES.has(notification.type) || VERIFICATION_NOTIFICATION_TYPES.has(notification.type)) {
        setLiveAlert({
          id: notification.id,
          chatKey: '',
          kind: 'activity',
          title,
          body,
          avatarUrl: notification.actor_avatar || '',
          tag: 'now',
          notification
        });
      }
    };
  });

  // Tapping a phone notification (also one that started the app).
  const notificationTapRef = useRef(null);
  useEffect(() => {
    notificationTapRef.current = (extra) => {
      if (extra?.kind === 'chat') openChat(extra.chatKey);
      else if (extra?.kind === 'notification') {
        const known = notifications.find((notification) => notification.id === extra.id);
        openNotificationTarget(known || { ...extra, is_read: false });
      }
    };
  });
  useEffect(() => {
    if (screen !== 'dashboard' || !currentUser?.id) return undefined;
    const stopTaps = onSystemNotificationTap((extra) => notificationTapRef.current?.(extra));
    // Ask for the phone's notification permission once, after the first screen has settled.
    const permissionTimer = window.setTimeout(() => { void prepareSystemNotifications(); }, 1500);
    return () => {
      window.clearTimeout(permissionTimer);
      stopTaps();
    };
  }, [currentUser?.id, screen]);

  // Server push (Android, once Firebase is set up): messages reach this phone while the app is
  // closed. Its token carries the chats muted on this phone and whether Message sound is off.
  const { messageSound } = useDevicePrefs();
  const pushReceivedRef = useRef(null);
  useEffect(() => {
    // A push that arrived while the app is open. Direct and group messages already reach the open app
    // live (useChatAlerts); community ones do not, so a community that is not on screen gets the
    // same banner here.
    pushReceivedRef.current = (notification) => {
      const data = notification?.data || {};
      const chatKey = String(data.chatKey || '');
      if (data.kind !== 'chat' || !chatKey.startsWith('community:') || chatKey === openCommunityKey) return;
      if (document.visibilityState !== 'visible') return;
      handleChatAlert({
        id: String(data.messageId || chatKey),
        chatKey,
        // Shown like a group chat: the community's name, then who wrote.
        kind: 'group',
        title: notification.title || 'Community',
        body: notification.body || 'New message'
      });
    };
  });
  usePushNotifications({
    supabase,
    userId: screen === 'dashboard' ? currentUser?.id || '' : '',
    mutedChats: chatInbox.muted,
    silent: !messageSound,
    onOpen: (data) => notificationTapRef.current?.(data),
    onReceive: (notification) => pushReceivedRef.current?.(notification)
  });

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const handleDrawerSelect = (key) => {
    setDrawerOpen(false);
    switch (key) {
      case 'profile': setTab('profile'); break;
      case 'companions': setCompanionsOpen(true); break;
      case 'saved': setSavedOpen(true); break;
      case 'edit':
      case 'archive':
      case 'activity': openProfileTarget(key); break;
      case 'verify': setVerificationIntent('settings'); break;
      case 'notifications': openNotifications(); break;
      case 'preferences': setPreferencesOpen(true); break;
      case 'earnings': if (FEATURES.creatorMonetization) setEarningsOpen(true); break;
      case 'settings': setSettingsPage('root'); break;
      case 'help-safety': setMenuHub('help'); break;
      case 'legal': setMenuHub('legal'); break;
      case 'support': setSupportFrom(tab); setSupportFocus(''); setSupportOpen(true); break;
      case 'support-trips':
      case 'support-feedback':
      case 'support-safety': setSupportFrom(tab); setSupportFocus(key.slice('support-'.length)); setSupportOpen(true); break;
      case 'privacy':
      case 'terms': openLegal(key); break;
      case 'other-legal': openLegal('other'); break;
      case 'help':
      case 'safety':
      case 'about':
      case 'contact': setInfoTopic(''); setInfoPage(key); break;
      default: break;
    }
  };

  // Profile rows saved by Profile or Travel Preferences keep the feed, trips and drawer in sync.
  const syncTravellerProfile = useCallback((profile) => {
    if (!profile) return;
    setTravellerProfile((current) => ({
      ...current,
      ...Object.fromEntries(
        ['username', 'full_name', 'avatar_url', 'bio', 'gender', 'is_verified', 'travel_interests', 'visited_places', 'blocked_users', 'city']
          .filter((key) => profile[key] !== undefined)
          .map((key) => [key, profile[key]])
      )
    }));
  }, []);
  const applyProfileRow = useCallback((profile) => {
    setPrivacyProfile(profile);
    syncTravellerProfile(profile);
    void fetchSocialData(currentUser?.id, true);
  }, [currentUser?.id, fetchSocialData, syncTravellerProfile]);

  // Settings and privacy saves one setting at a time, so the feed reloads only when the block list
  // changed; the profile screen catches up when Settings closes.
  const settingsChangedRef = useRef(false);
  const applySettingsProfileRow = useCallback((profile) => {
    if (!profile) return;
    const blockedBefore = (privacyProfileRef.current?.blocked_users || []).join(',');
    settingsChangedRef.current = true;
    setPrivacyProfile(profile);
    syncTravellerProfile(profile);
    if ((profile.blocked_users || []).join(',') !== blockedBefore) void fetchSocialData(currentUser?.id, true);
  }, [currentUser?.id, fetchSocialData, syncTravellerProfile]);
  const closeSettings = useCallback(() => {
    setSettingsPage('');
    setSettingsFlat(false);
    if (settingsChangedRef.current) {
      settingsChangedRef.current = false;
      setProfileRefreshBump((value) => value + 1);
    }
    const returnTo = settingsReturnRef.current;
    settingsReturnRef.current = '';
    if (returnTo === 'support') setSupportOpen(true);
    else if (returnTo) setInfoPage(returnTo);
  }, []);
  // The Help Centre and Safety Centre link straight to a Settings page. From the drawer, Back on that
  // page comes back to the centre; when it was opened from Settings, Settings reopens on the page.
  const openSettingsFromHelp = useCallback((page) => {
    const fromSettings = Boolean(settingsPage);
    const returnPage = infoPage || 'help';
    setInfoPage('');
    setInfoTopic('');
    // Support and feedback sits above Settings, so it steps aside (Help can be open over it).
    setSupportOpen(false);
    settingsReturnRef.current = fromSettings ? '' : returnPage;
    setSettingsFlat(!fromSettings);
    setSettingsPage(page);
    setSettingsMount((value) => value + 1);
  }, [infoPage, settingsPage]);
  // The same from Support and feedback: Back on that page comes back to Support, unless it was
  // opened from Settings, where Settings reopens on the page.
  const openSettingsFromSupport = useCallback((page) => {
    const fromSettings = Boolean(settingsPage);
    setSupportOpen(false);
    settingsReturnRef.current = fromSettings ? '' : 'support';
    setSettingsFlat(!fromSettings);
    setSettingsPage(page);
    setSettingsMount((value) => value + 1);
  }, [settingsPage]);
  const openSettingsFromDrawer = useCallback((page) => {
    settingsReturnRef.current = '';
    setSettingsFlat(true);
    setSettingsPage(page);
    setSettingsMount((value) => value + 1);
  }, []);
  const openSupportFromSettings = useCallback(() => {
    setSupportFrom('settings');
    setSupportOpen(true);
  }, []);
  const updateIdentityFromSettings = useCallback((updates) => {
    setCurrentUser((user) => (user ? {
      ...user,
      username: updates.username ?? user.username,
      name: updates.full_name ?? user.name,
      full_name: updates.full_name ?? user.full_name
    } : user));
  }, []);
  const openInfoFromSettings = useCallback((page, topic = '') => {
    setInfoTopic(topic);
    setInfoPage(page);
  }, []);
  const openProfilePanelFromSettings = useCallback((target) => {
    closeSettings();
    openProfileTarget(target);
  }, [closeSettings, openProfileTarget]);
  const refreshSocialFromSettings = useCallback(() => { void fetchSocialData(currentUser?.id, true); }, [currentUser?.id, fetchSocialData]);
  const announceChatLocalReset = useCallback(() => { window.dispatchEvent(new Event('caspian:chat-local-reset')); }, []);

  // Safety check-in: once a day during a trip that has started, if the member turned it on.
  const refreshSafetyState = useCallback(async () => {
    const userId = currentUser?.id;
    if (!userId) return;
    const { data: settings, error } = await fetchSafetySettings(supabase, userId);
    if (error) {
      if (!isMissingSchemaError(error)) console.error('Safety settings load error:', error.message);
      setSafetySettings(null);
      setActiveSafetyTrip(null);
      return;
    }
    setSafetySettings(settings);
    if (!settings.safety_checkin) {
      setActiveSafetyTrip(null);
      return;
    }
    const { data: memberRows } = await supabase.from('trip_members').select('trip_id').eq('user_id', userId).limit(200);
    const tripIds = (memberRows || []).map((row) => row.trip_id);
    if (!tripIds.length) {
      setActiveSafetyTrip(null);
      return;
    }
    const { data: liveTrips } = await supabase.from('trips')
      .select('id,trip_code,title,destination,status')
      .in('id', tripIds)
      .in('status', ['Trip Started', 'Reached Destination'])
      .order('start_date', { ascending: false })
      .limit(1);
    setActiveSafetyTrip(liveTrips?.[0] || null);
  }, [currentUser?.id]);

  useEffect(() => {
    if (screen !== 'dashboard' || !currentUser?.id) return undefined;
    const timer = window.setTimeout(() => { void refreshSafetyState(); }, 400);
    return () => window.clearTimeout(timer);
  }, [currentUser?.id, networkRefreshKey, refreshSafetyState, screen]);

  // Live location: carry on sharing in the trips this phone was sharing in before the app closed.
  useEffect(() => {
    const userId = currentUser?.id;
    if (screen !== 'dashboard' || !userId) return undefined;
    const timer = window.setTimeout(() => {
      void import('./tripLiveShare').then(({ resumeLiveShares }) => resumeLiveShares(supabase, userId)).catch(() => undefined);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [currentUser?.id, screen]);

  const confirmSafeCheckin = async () => {
    if (!currentUser?.id || checkinBusy) return;
    setCheckinBusy(true);
    const { data, error } = await saveSafetySettings(supabase, currentUser.id, { last_checkin_at: new Date().toISOString() });
    setCheckinBusy(false);
    if (error) {
      showToast(userError(`Could not save your check-in.`, error), 'err');
      return;
    }
    setSafetySettings(data);
    showToast('Checked in. Have a safe trip.');
  };

  // Journey updates from trips the member is on (RLS limits realtime rows to their trips).
  useEffect(() => {
    const userId = currentUser?.id;
    if (screen !== 'dashboard' || !userId) return undefined;
    const channel = supabase.channel(`journey-updates-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'journey_updates' }, async (payload) => {
        const update = payload.new;
        if (!update?.trip_id || update.updated_by === userId) return;
        const prefs = privacyProfileRef.current?.privacy_settings?.notifications || {};
        if (prefs.paused || prefs.journey_updates === false) return;
        const { data: trip } = await supabase.from('trips').select('trip_code,title,destination').eq('id', update.trip_id).maybeSingle();
        showToast(`${trip ? tripTitleOf(trip) : 'Your trip'} is now “${update.stage}”`);
        setTripsReloadKey((key) => key + 1);
        void refreshSafetyState();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [currentUser?.id, networkRefreshKey, refreshSafetyState, screen, showToast]);

  // Members of the trip feed are filtered by the freshest block list from privacy settings.
  // Keyed by the blocked ids, not the array: every feed refresh (wake-up, reconnect, live
  // updates) brings a new array with the same ids, which must not look like a new viewer.
  const tripBlockedKey = (privacyProfile?.blocked_users || travellerProfile?.blocked_users || []).join(',');
  const tripViewer = useMemo(() => (travellerProfile ? {
    ...travellerProfile,
    blocked_users: tripBlockedKey ? tripBlockedKey.split(',') : []
  } : null), [travellerProfile, tripBlockedKey]);

  const initial = (currentUser?.name || 'C').charAt(0).toUpperCase();
  const resolvedAvatarUrl = privacyProfile?.avatar_url
    || currentUser?.user_metadata?.avatar_url
    || currentUser?.user_metadata?.picture
    || currentUser?.avatar_url
    || '';
  // Stories: one bubble per person. Yours come first, then people with stories you haven't seen,
  // then the rest; within each, people you follow or who follow you come first, then newest first.
  // A person's stories play oldest first. The viewer plays them as one list, person after person,
  // in the order it opened with until it closes.
  const naturalStoryGroups = useMemo(() => {
    const viewerId = currentUser?.id || '';
    const byUser = new Map();
    // Stories from people you just blocked or muted (anywhere in the app) go at once.
    [...stories]
      .filter((story) => story.user_id === viewerId || !hiddenAuthors.hidden.has(story.user_id))
      .sort((first, second) => (new Date(first.created_at).getTime() || 0) - (new Date(second.created_at).getTime() || 0))
      .forEach((story) => {
        const isOwn = story.user_id === viewerId;
        const item = {
          ...story,
          storyId: story.id,
          isOwn,
          viewed: isOwn || viewedStoryIds.includes(story.id),
          ...(isOwn ? { avatar_url: resolvedAvatarUrl || story.avatar_url } : {})
        };
        if (!byUser.has(story.user_id)) byUser.set(story.user_id, []);
        byUser.get(story.user_id).push(item);
      });
    const toGroup = (userId, items, isOwn) => {
      const latest = items[items.length - 1];
      return {
        user_id: userId,
        username: isOwn ? latest?.username || currentUser?.username || '' : latest.username,
        avatar_url: isOwn ? resolvedAvatarUrl || latest?.avatar_url || '' : latest.avatar_url,
        isOwn,
        items,
        viewed: isOwn || items.every((item) => item.viewed),
        closeFriends: items.some((item) => item.is_close_friends && !item.viewed),
        connected: !isOwn && items.some((item) => item.connected),
        latestAt: latest ? new Date(latest.created_at).getTime() || 0 : 0
      };
    };
    const own = toGroup(viewerId, byUser.get(viewerId) || [], true);
    byUser.delete(viewerId);
    const others = [...byUser.entries()]
      .map(([userId, items]) => toGroup(userId, items, false))
      .sort((first, second) => Number(first.viewed) - Number(second.viewed)
        || Number(second.connected) - Number(first.connected)
        || second.latestAt - first.latestAt);
    return [own, ...others];
  }, [currentUser?.id, currentUser?.username, hiddenAuthors, resolvedAvatarUrl, stories, viewedStoryIds]);
  if (storyViewerId !== null && !storyOrder) setStoryOrder(naturalStoryGroups.map((group) => group.user_id));
  if (storyViewerId === null && storyOrder) setStoryOrder(null);
  const storyGroups = useMemo(() => {
    if (!storyOrder) return naturalStoryGroups;
    const rank = new Map(storyOrder.map((userId, index) => [userId, index]));
    const place = (group) => rank.get(group.user_id) ?? storyOrder.length;
    return [...naturalStoryGroups].sort((first, second) => place(first) - place(second));
  }, [naturalStoryGroups, storyOrder]);
  const storyItems = useMemo(() => storyGroups.flatMap((group) => group.items.map((story, position) => ({
    ...story, groupUserId: group.user_id, position, groupSize: group.items.length
  }))), [storyGroups]);
  const foundStoryIndex = storyViewerId === null ? -1 : storyItems.findIndex((story) => story.storyId === storyViewerId);
  const storyViewerIndex = foundStoryIndex < 0 ? null : foundStoryIndex;
  // A story that expired or was deleted while on screen closes the viewer.
  if (storyViewerId !== null && storyViewerIndex === null) setStoryViewerId(null);
  const activeStory = storyViewerIndex === null ? null : storyItems[storyViewerIndex];
  const activeStoryGroup = activeStory ? storyItems.filter((story) => story.groupUserId === activeStory.groupUserId) : [];
  const commentPost = (commentKind === 'reel' ? feedReels : feedPosts).find((item) => item.id === commentPostId);
  const sharePost = feedPosts.find((post) => post.id === sharePostId);
  const viewerPost = postViewer ? feedPosts.find((post) => post.id === postViewer.id) || null : null;
  // Anything open over the screen (every sheet and viewer registers a back layer) pauses the feed.
  const backLayers = useSyncExternalStore(subscribeBackLayers, backLayerCount, () => 0);
  const feedVideoPaused = tab !== 'home' || connectOpen || drawerOpen || notificationOpen || createChooserOpen
    || Boolean(selectedProfileId) || storyViewerIndex !== null || Boolean(journeyTripId) || Boolean(postViewer) || backLayers > 0;
  const notificationPrefs = privacyProfile?.privacy_settings?.notifications || {};
  // The panel's rows: allowed by the settings, repeats collapsed (see groupNotifications). The badge
  // counts rows, so four likes from one person count once, as they show.
  const notificationGroups = useMemo(() => {
    const prefs = privacyProfile?.privacy_settings?.notifications || {};
    return groupNotifications(notifications.filter((notification) => notificationAllowed(notification, prefs, notificationAudience)));
  }, [notificationAudience, notifications, privacyProfile]);
  const visibleFollowRequests = notificationPrefs.paused || notificationPrefs.new_followers === false
    ? [] : incomingFollowRequests;
  // The drawer's filter pills.
  const inNotificationFilter = (type) => notificationFilter === 'all'
    || (notificationFilter === 'trips' ? TRIP_NOTIFICATION_TYPES : VERIFICATION_NOTIFICATION_TYPES).has(type);
  const shownNotificationGroups = notificationGroups.filter((group) => inNotificationFilter(group.latest.type));
  const shownFollowRequests = notificationFilter === 'safety' ? [] : visibleFollowRequests;
  // Unread join-request notifications and the live pending-request count describe the same
  // requests, so the badge takes whichever is larger instead of adding them.
  const unreadTripRequestCount = notificationGroups.filter((group) => (
    group.latest.type === 'trip_request' && group.unread
  )).length;
  const unreadNotificationCount = notificationGroups.filter((group) => (
    group.unread && group.latest.type !== 'trip_request'
  )).length + visibleFollowRequests.length;
  const visibleTripPendingCount = notificationPrefs.paused || notificationPrefs.trip_requests === false ? 0 : tripPendingCount;
  const shownTripPendingCount = notificationFilter === 'safety' ? 0 : visibleTripPendingCount;
  const menuBadgeCount = unreadNotificationCount + Math.max(visibleTripPendingCount, unreadTripRequestCount);
  const showSafetyCheckin = Boolean(
    safetySettings?.safety_checkin && activeSafetyTrip
    && (!safetySettings.last_checkin_at || istDayKey(safetySettings.last_checkin_at) !== istDayKey())
  );
  const drawerUsername = privacyProfile?.username || travellerProfile?.username || currentUser?.username || '';
  // currentUser.name can be the sign-in email, which never shows as a name.
  const drawerFullName = privacyProfile?.full_name || travellerProfile?.full_name || (String(currentUser?.name || '').includes('@') ? '' : currentUser?.name || '');
  // The feed's profile rows leave the city out; the member's own traveller profile has it.
  const drawerCity = String(privacyProfile?.city ?? travellerProfile?.city ?? '').trim();
  const drawerPrivate = Boolean(privacyProfile?.is_private);
  const drawerVerified = Boolean(privacyProfile?.is_verified ?? travellerProfile?.is_verified);
  const drawerProfile = useMemo(() => ({
    username: drawerUsername,
    full_name: drawerFullName,
    avatar_url: resolvedAvatarUrl,
    is_verified: drawerVerified,
    city: drawerCity,
    is_private: drawerPrivate
  }), [drawerCity, drawerFullName, drawerPrivate, drawerUsername, drawerVerified, resolvedAvatarUrl]);
  // Counts on the drawer reload when the network comes back, a follow changes or a profile saves.
  const drawerRefreshKey = `${networkRefreshKey}|${followingUserIds.length}|${profileRefreshBump}`;
  // Travel preferences (privacy_settings.travel_style): Explore puts matching trips first.
  const travelStyleKey = JSON.stringify(privacyProfile?.privacy_settings?.travel_style || null);
  const travelStyle = useMemo(() => readTravelStyle({ travel_style: JSON.parse(travelStyleKey) }), [travelStyleKey]);
  // Home feed: posts, Reels and open trips together.
  //   For you  - in the order get_home_feed ranked them (rank_position), or by forYouScore when the
  //              database doesn't have it yet; pages stay in load order so "load more" only appends.
  //   Trips    - ranked too: open trips and posts linked to a trip.
  //   Following / Favorites - newest first, only from those people (and your own in Following).
  //   Communities - newest first, from fellow members of your travel communities.
  // Anyone you block or mute leaves at once, wherever you did it.
  const feed = useMemo(() => {
    const viewerId = currentUser?.id || '';
    const hiddenPeople = new Set([
      ...(privacyProfile?.blocked_users || []),
      ...(privacyProfile?.muted_users || []),
      ...hiddenAuthors.hidden
    ]);
    const hiddenItems = new Set(hiddenPostIds);
    const following = new Set(followingUserIds);
    const favorites = new Set(favoriteUserIds);
    // Never the same card twice, whichever list it came in on.
    const shown = new Set();
    const items = [
      ...feedPosts.map((post) => (post.kind ? post : { ...post, kind: 'post' })),
      ...feedReels,
      ...feedTrips
    ].filter((item) => {
      const cardKey = `${item.kind}:${item.id}`;
      if (shown.has(cardKey)) return false;
      shown.add(cardKey);
      if (hiddenItems.has(item.id) || (item.user_id !== viewerId && hiddenPeople.has(item.user_id))) return false;
      // Polls and quotes are hidden (featureFlags.js): Home keeps to travel moments and trips.
      if (!FEATURES.postExtras && (item.has_poll || item.quote_kind)) return false;
      if (feedMode === 'Following') return item.user_id === viewerId || following.has(item.user_id);
      if (feedMode === 'Favorites') return favorites.has(item.user_id);
      // Until its own stream is in, Trips keeps only trips and trip posts already loaded.
      if (feedMode === 'Trips') return item.kind === 'trip' || (item.kind === 'post' && Boolean(item.trip_id));
      if (feedMode === 'Communities') return item.rank_stream === 'communities';
      // Travel moments are what people share; open trips are under Trip updates.
      return item.kind !== 'trip';
    });
    const newestFirst = (first, second) => new Date(second.created_at).getTime() - new Date(first.created_at).getTime();
    if (feedMode !== 'Home' && feedMode !== 'Trips') return items.sort(newestFirst);
    const taste = {
      interests: [...new Set([
        ...(privacyProfile?.travel_interests || []),
        ...(privacyProfile?.privacy_settings?.feed_topics || [])
      ])],
      places: new Set((privacyProfile?.visited_places || []).map((place) => String(place).toLowerCase()))
    };
    const byRank = (first, second) => (first.position && second.position
      ? first.position - second.position
      : second.score - first.score);
    return items
      .map((item) => ({
        item,
        page: item.rank_page ?? -1,
        position: Number(item.rank_position) || 0,
        score: item.rank_position ? 0 : forYouScore(item, viewerId, taste)
      }))
      .sort((first, second) => first.page - second.page || byRank(first, second) || newestFirst(first.item, second.item))
      .map(({ item }) => item);
  }, [currentUser?.id, feedMode, feedPosts, feedReels, feedTrips, favoriteUserIds, followingUserIds, hiddenAuthors, hiddenPostIds, privacyProfile]);

  const hasFeedItems = feedPosts.length > 0 || feedReels.length > 0 || feedTrips.length > 0;

  const quotedOriginal = (item) => {
    if (!item.quote_kind) return null;
    const id = item.quote_kind === 'trip' ? item.quoted_trip_id : item.quoted_post_id;
    if (!id) return null;
    const store = item.quote_kind === 'trip' ? quotedItems.trips : quotedItems.posts;
    const original = store[id];
    if (original && hiddenAuthors.hidden.has(original.user_id)) return null;
    return original;
  };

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
    if (result.error) {
      console.error('Post like update error:', result.error.message);
      setLikedPostIds((previous) => wasLiked ? [...previous, postId] : previous.filter((id) => id !== postId));
      setFeedPosts((previous) => previous.map((post) => post.id === postId
        ? { ...post, likes_count: Math.max(0, post.likes_count + (wasLiked ? 1 : -1)) }
        : post));
      showToast(userError(`Like could not be saved.`, result.error), 'err');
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
      showToast(userError(`Save could not be updated.`, result.error), 'err');
    }
  };

  const toggleReelLike = async (reelId) => {
    if (!currentUser?.id || pendingReelLikeIds.current.has(reelId)) return;
    const wasLiked = likedReelIds.includes(reelId);
    const adjust = (delta) => setFeedReels((previous) => previous.map((reel) => reel.id === reelId
      ? { ...reel, likes_count: Math.max(0, (Number(reel.likes_count) || 0) + delta) }
      : reel));
    pendingReelLikeIds.current.add(reelId);
    setLikedReelIds((previous) => wasLiked ? previous.filter((id) => id !== reelId) : [...previous, reelId]);
    adjust(wasLiked ? -1 : 1);
    const result = wasLiked
      ? await supabase.from('reel_likes').delete().eq('reel_id', reelId).eq('user_id', currentUser.id)
      : await supabase.from('reel_likes').insert({ reel_id: reelId, user_id: currentUser.id });
    pendingReelLikeIds.current.delete(reelId);
    if (result.error) {
      console.error('Reel like update error:', result.error.message);
      setLikedReelIds((previous) => wasLiked ? [...previous, reelId] : previous.filter((id) => id !== reelId));
      adjust(wasLiked ? 1 : -1);
      showToast(userError(`Like could not be saved.`, result.error), 'err');
    }
  };

  const toggleReelSave = async (reelId) => {
    if (!currentUser?.id || pendingReelSaveIds.current.has(reelId)) return;
    const wasSaved = savedReelIds.includes(reelId);
    pendingReelSaveIds.current.add(reelId);
    setSavedReelIds((previous) => wasSaved ? previous.filter((id) => id !== reelId) : [...previous, reelId]);
    const result = wasSaved
      ? await supabase.from('reel_saves').delete().eq('reel_id', reelId).eq('user_id', currentUser.id)
      : await supabase.from('reel_saves').insert({ reel_id: reelId, user_id: currentUser.id });
    pendingReelSaveIds.current.delete(reelId);
    if (result.error) {
      console.error('Reel save update error:', result.error.message);
      setSavedReelIds((previous) => wasSaved ? [...previous, reelId] : previous.filter((id) => id !== reelId));
      showToast(userError(`Save could not be updated.`, result.error), 'err');
      return;
    }
    showToast(wasSaved ? 'Removed from Saved.' : 'Saved.');
  };

  // Puts the Reel in watch history, once per session. A Reel already there is left as it is (on
  // conflict do nothing), so seeing it again on another day is not a failed request. The view
  // itself counts only after 10 seconds of playing (recordFeedReelWatch).
  const recordFeedReelView = async (reelId) => {
    if (!currentUser?.id || viewedFeedReelIds.current.has(reelId)) return;
    viewedFeedReelIds.current.add(reelId);
    const { error } = await supabase.from('reel_views')
      .upsert({ reel_id: reelId, user_id: currentUser.id }, { onConflict: 'reel_id,user_id', ignoreDuplicates: true });
    if (error && error.code !== '23505') {
      viewedFeedReelIds.current.delete(reelId);
      console.error('Reel watch history error:', error.message);
    }
  };

  // 10 seconds played on Home: a qualified view, once per account (the server keeps it to one).
  const qualifiedFeedReelIds = useRef(new Set());
  const recordFeedReelWatch = async (reelId, seconds) => {
    if (!currentUser?.id || qualifiedFeedReelIds.current.has(reelId)) return;
    qualifiedFeedReelIds.current.add(reelId);
    const { data, error } = await recordQualifiedReelView(reelId, seconds);
    if (error) {
      qualifiedFeedReelIds.current.delete(reelId);
      console.warn('Reel view could not be counted:', error.message);
      return;
    }
    if (data === true) {
      setFeedReels((previous) => previous.map((reel) => reel.id === reelId
        ? { ...reel, views_count: (Number(reel.views_count) || 0) + 1 }
        : reel));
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
      showToast(userError(`Repost could not be updated.`, result.error), 'err');
    }
    // On success the live reposts update refreshes the "reposted by" line and count.
  };

  // A post or Reel you are not interested in leaves at once; posts like it rank a little lower.
  const markNotInterested = async (item) => {
    if (!currentUser?.id || !item?.id) return;
    const isReel = item.kind === 'reel';
    setHiddenPostIds((previous) => [...new Set([...previous, item.id])]);
    const { error } = isReel
      ? await sendReelFeedback(item.id, 'not_interested')
      : await setPostNotInterested(currentUser.id, item.id, true);
    if (error && error.code !== '23505') {
      setHiddenPostIds((previous) => previous.filter((id) => id !== item.id));
      showToast(userError('That could not be saved.', error), 'err');
      return;
    }
    showToast(`Got it. You'll see fewer ${isReel ? 'Reels' : 'posts'} like this.`);
  };

  const openInsights = (postId) => { if (postId) setInsightsPostId(postId); };

  // A post seen on Home counts one view (yours don't count; the database knows).
  const recordFeedPostView = async (postId) => {
    if (!currentUser?.id || !postId || viewedFeedPostIds.current.has(postId)) return;
    viewedFeedPostIds.current.add(postId);
    const { error } = await recordPostView(postId);
    if (error) {
      viewedFeedPostIds.current.delete(postId);
      console.error('Post view count error:', error.message);
    }
  };

  // Vote, switch or take back a vote; the bars move at once and settle on the saved counts.
  const votePoll = async (postId, optionId) => {
    if (!currentUser?.id || pollBusyIds.includes(postId)) return;
    const before = feedPolls[postId];
    setPollBusyIds((previous) => [...previous, postId]);
    setFeedPolls((previous) => ({ ...previous, [postId]: pollWithVote(previous[postId], optionId) }));
    const { poll, error } = await votePostPoll(postId, optionId);
    setPollBusyIds((previous) => previous.filter((id) => id !== postId));
    if (error) {
      setFeedPolls((previous) => ({ ...previous, [postId]: before }));
      showToast(dbReason(error) || userError('Your vote could not be saved.', error), 'err');
      return;
    }
    setFeedPolls((previous) => ({ ...previous, [postId]: poll }));
  };

  // Repost on a post: repost it now, or quote it with your own words.
  const openRepostChoice = (item) => {
    if (!currentUser?.id || !item?.id) return;
    setOpenPostMenuId(null);
    // Without quoting there is nothing to choose: Repost reposts (or undoes it) at once.
    if (!FEATURES.postExtras) { void togglePostRepost(item.id); return; }
    setRepostChoice(item);
  };

  // Opens the composer with a post or a trip to quote.
  const quoteItem = (kind, item) => {
    if (!item?.id) return;
    setRepostChoice(null);
    setPostQuote({ kind, item });
    setPostError('');
    setPostComposerOpen(true);
  };

  const openQuoted = (kind, original) => {
    if (!original?.id) return;
    if (kind === 'trip') openTrip(original.id);
    else setPostViewer({ id: original.id, commentId: '', key: Date.now() });
  };

  // "Request to join" on a trip card: sent at once, no note; the trip's own rules can say no.
  const requestFeedTripJoin = async (trip) => {
    if (!currentUser?.id || !trip?.id || tripJoinBusyIds.includes(trip.id)) return;
    setTripJoinBusyIds((previous) => [...previous, trip.id]);
    const result = await requestTripJoin(currentUser.id, trip.id);
    setTripJoinBusyIds((previous) => previous.filter((id) => id !== trip.id));
    if (result.error) {
      showToast(result.reason || userError('Your request could not be sent.', result.error), 'err');
      return;
    }
    setFeedTrips((previous) => previous.map((item) => (item.id === trip.id ? { ...item, trip_request_status: result.status || 'pending' } : item)));
    showToast('Request sent. The host will get back to you.');
  };

  // Repost a Reel from its Home card (the same reposts the Reels tab uses).
  const toggleReelRepost = async (reelId) => {
    if (!currentUser?.id || pendingReelRepostIds.current.has(reelId)) return;
    const wasReposted = repostedReelIds.includes(reelId);
    const bump = (delta) => setFeedReels((previous) => previous.map((reel) => (reel.id === reelId
      ? { ...reel, reposts_count: Math.max(0, (Number(reel.reposts_count) || 0) + delta) }
      : reel)));
    pendingReelRepostIds.current.add(reelId);
    setRepostedReelIds((previous) => (wasReposted ? previous.filter((id) => id !== reelId) : [...previous, reelId]));
    bump(wasReposted ? -1 : 1);
    const { error } = await setReelRepost(currentUser.id, reelId, !wasReposted);
    pendingReelRepostIds.current.delete(reelId);
    if (error) {
      console.error('Reel repost update error:', error.message);
      setRepostedReelIds((previous) => (wasReposted ? [...previous, reelId] : previous.filter((id) => id !== reelId)));
      bump(wasReposted ? 1 : -1);
      showToast(userError('Repost could not be updated.', error), 'err');
      return;
    }
    showToast(wasReposted ? 'Repost removed.' : 'Reposted to your profile.');
  };

  // One tap on a Reel's Home preview opens it in the full screen Reels player.
  const openFeedReel = (reelId) => {
    if (!reelId) return;
    setOpenPostMenuId(null);
    setSelectedProfileId('');
    setTab('reels');
    setReelLinkTarget({ id: reelId, token: Date.now(), opened: true });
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
      showToast(userError(`Favorite could not be updated.`, result.error), 'err');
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
        showToast(userError(`Follow could not be updated.`, error), 'err');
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
      showToast(userError(`Could not check account privacy.`, profileError), 'err');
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
      showToast(userError(`Follow could not be updated.`, error), 'err');
      return;
    }
    if (status === 'accepted') setFollowingUserIds((previous) => [...new Set([...previous, userId])]);
    else setPendingFollowUserIds((previous) => [...new Set([...previous, userId])]);
    showToast(status === 'pending' ? 'Follow request sent.' : 'Following.');
  };

  const [feedFollowBusyIds, toggleFeedFollow] = useFollowAction(toggleFollow);

  // "Hide": kept per account, so the post or Reel stays out of the feed on every device.
  const hidePost = async (item) => {
    const itemId = item?.id;
    if (!itemId) return;
    const noun = item.kind === 'reel' ? 'Reel' : 'Post';
    setHiddenPostIds((previous) => [...new Set([...previous, itemId])]);
    setOpenPostMenuId(null);
    const { error } = await setFeedItemHidden(item.kind, itemId, true);
    if (error) {
      setHiddenPostIds((previous) => previous.filter((id) => id !== itemId));
      showToast(userError(`${noun} could not be hidden.`, error), 'err');
      return;
    }
    showToast(`${noun} hidden. It won't show in your feed again.`);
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
      showToast(userError(`Post could not be deleted.`, error), 'err');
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
      showToast(userError(`Post deleted, but its media could not be fully removed.`, storageError), 'err');
      return;
    }
    showToast('Post deleted.');
  };

  // "Mute": saved on your profile, so their posts, Reels and stories stay out of your feed and their
  // activity stops notifying you, on every device.
  const toggleMute = async (userId) => {
    if (!currentUser?.id || !userId || userId === currentUser.id) return;
    setOpenPostMenuId(null);
    const before = privacyProfileRef.current?.muted_users || [];
    const want = !before.includes(userId);
    const setList = (list) => setPrivacyProfile((profile) => (profile ? { ...profile, muted_users: list } : profile));
    setList(want ? [...before, userId] : before.filter((id) => id !== userId));
    const { muted, error } = await setMuted(userId, want);
    if (error) {
      setList(before);
      showToast(userError(want ? 'Could not mute this account.' : 'Could not unmute this account.', error), 'err');
      return;
    }
    if (muted) setList(muted);
    const name = feedProfilesRef.current.get(userId)?.username;
    showToast(want
      ? `Muted${name ? ` ${name}` : ''}. Unmute any time in Settings and privacy → Mute and block.`
      : 'Unmuted.');
  };

  // Caption links: a #hashtag opens Search on it, an @mention that person's profile.
  const openTag = useCallback((tag) => {
    closeDrawerScreens();
    setPostViewer(null);
    setSelectedProfileId('');
    setSearchTagRequest({ tag, key: Date.now() });
    setTab('search');
  }, [closeDrawerScreens]);
  // A place on a post opens the place sheet, over whatever is open. Its "See all in Search" opens
  // Search on the place, with its destination hub.
  const openPlace = useCallback((place) => openLocationSheet(String(place || '').trim()), []);
  const openPlaceInSearch = useCallback((place) => {
    const name = String(place || '').split(',')[0].trim();
    if (!name) return;
    closeDrawerScreens();
    setPostViewer(null);
    setSelectedProfileId('');
    setSearchTagRequest({ place: name, key: Date.now() });
    setTab('search');
  }, [closeDrawerScreens]);
  const openMention = useCallback(async (username) => {
    const { id, error } = await profileIdByUsername(username);
    if (error) showToast(userError('That profile could not be opened.', error), 'err');
    else if (!id) showToast(`No member is called ${username}.`, 'err');
    else setSelectedProfileId(id);
  }, [showToast]);

  const copyItemLink = async (item) => {
    setOpenPostMenuId(null);
    const url = item.kind === 'reel' ? reelLink(item.id) : postLink(item.id);
    try {
      await navigator.clipboard.writeText(url);
      showToast('Link copied.');
    } catch {
      showToast('The link could not be copied.', 'err');
    }
  };
  const reportItem = (item) => {
    setOpenPostMenuId(null);
    setReportTarget({ kind: item.kind === 'reel' ? 'reel' : 'post', id: item.id });
  };
  const editPost = (item) => {
    setOpenPostMenuId(null);
    setEditingPost(item);
  };
  // A post changed in the viewer or the edit sheet: the card on Home follows.
  const applyPostChange = useCallback((postId, change) => {
    const { liked, saved, ...fields } = change;
    if (Object.keys(fields).length) {
      setFeedPosts((previous) => previous.map((post) => (post.id === postId ? { ...post, ...fields } : post)));
    }
    const toggleId = (on) => (previous) => (on ? [...new Set([...previous, postId])] : previous.filter((id) => id !== postId));
    if (liked !== undefined) setLikedPostIds(toggleId(liked));
    if (saved !== undefined) setSavedPostIds(toggleId(saved));
  }, []);
  const postEdited = (fields, problem) => {
    if (editingPost) applyPostChange(editingPost.id, fields);
    setEditingPost(null);
    showToast(problem || 'Post updated.', problem ? 'err' : 'ok');
  };

  const markStoryViewed = useCallback(async (story) => {
    if (!story.storyId || !currentUser?.id || story.user_id === currentUser.id
      || viewedStoryIds.includes(story.storyId) || pendingStoryViewIds.current.has(story.storyId)) return;
    pendingStoryViewIds.current.add(story.storyId);
    setViewedStoryIds((previous) => [...previous, story.storyId]);
    const { error } = await supabase.from('story_views').insert({ story_id: story.storyId, user_id: currentUser.id });
    pendingStoryViewIds.current.delete(story.storyId);
    if (error && error.code !== '23505') {
      console.error('Story view update error:', error.message);
      setViewedStoryIds((previous) => previous.filter((id) => id !== story.storyId));
      showToast(userError(`Story view could not be saved.`, error), 'err');
    }
  }, [currentUser, showToast, viewedStoryIds]);

  // A draft belongs to the story it was typed on, so it never goes to the next one.
  const showStory = (story) => {
    setStoryReply('');
    setStoryHeld(false);
    if (!story) {
      setStoryViewerId(null);
      return;
    }
    markStoryViewed(story);
    setStoryViewerId(story.storyId);
  };
  // A person's bubble opens their first story you haven't seen. Yours, with none live, adds one.
  const openStoryGroup = (group) => {
    if (group.isOwn && !group.items.length) {
      storyFileRef.current?.click();
      return;
    }
    showStory(group.items.find((story) => !story.viewed) || group.items[0]);
  };
  // Tap right: next story (then the next person). Tap left: the one before, or this one again.
  const advanceStory = () => showStory(storyItems[storyViewerIndex + 1] || null);
  const previousStory = () => {
    if (storyViewerIndex > 0) showStory(storyItems[storyViewerIndex - 1]);
    else setStoryRestartKey((key) => key + 1);
  };
  // Holding the story pauses it; letting go plays on, and that release is not a tap.
  const storyHoldRef = useRef({ timer: 0, held: false });
  const startStoryHold = () => {
    window.clearTimeout(storyHoldRef.current.timer);
    storyHoldRef.current.held = false;
    storyHoldRef.current.timer = window.setTimeout(() => {
      storyHoldRef.current.held = true;
      setStoryHeld(true);
    }, 220);
  };
  const releaseStoryHold = () => {
    window.clearTimeout(storyHoldRef.current.timer);
    if (storyHoldRef.current.held) setStoryHeld(false);
  };
  const tapStory = (event) => {
    // While typing, a tap on the story closes the keyboard instead of moving on.
    if (storyTapClosesKeyboardRef.current) {
      storyTapClosesKeyboardRef.current = false;
      storyReplyInputRef.current?.blur();
      return;
    }
    if (storyHoldRef.current.held) {
      storyHoldRef.current.held = false;
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    if (event.clientX - box.left < box.width * 0.3) previousStory();
    else advanceStory();
  };

  // Your own story: removed for everyone, then the next of yours plays (or the viewer closes). Its
  // photo is removed too, unless a highlight or another story still uses it.
  const deleteStory = async (story) => {
    if (!currentUser?.id || story.user_id !== currentUser.id) return true;
    const { error } = await supabase.from('stories').delete().eq('id', story.storyId).eq('user_id', currentUser.id);
    if (error) {
      showToast(userError('Story could not be deleted.', error), 'err');
      return true;
    }
    const next = storyItems[storyViewerIndex + 1];
    setStoryViewersOpen(false);
    setStories((previous) => previous.filter((item) => item.id !== story.storyId));
    setStoryViewerId(next && next.groupUserId === story.groupUserId ? next.storyId : null);
    showToast('Story deleted.');
    if (story.media_path) {
      const [sameFile, highlights] = await Promise.all([
        supabase.from('stories').select('id').eq('user_id', currentUser.id).eq('media_path', story.media_path).limit(1),
        supabase.from('story_highlights').select('id, story_ids, cover_path').eq('user_id', currentUser.id).limit(200)
      ]);
      const inHighlight = (highlights.data || []).some((row) => row.cover_path === story.media_path || (row.story_ids || []).includes(story.storyId));
      if (!sameFile.error && !highlights.error && !sameFile.data?.length && !inHighlight) {
        const { error: storageError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove([story.media_path]);
        if (storageError) console.warn('Deleted story photo could not be removed:', storageError.message);
      }
    }
    return false;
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
      setStoryError(userError(`Your story could not be shared.`, profileError));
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
      console.error('Story upload error:', uploadError.message);
      setStoryError(userError('Story upload failed.', uploadError));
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
        setStoryError(userError(`Story audio upload failed.`, musicUploadError));
        return;
      }
      musicPreviewUrl = supabase.storage.from(SOCIAL_MEDIA_BUCKET).getPublicUrl(uploadedMusicPath).data.publicUrl;
    }

    const expiresAt = storyExpiresAt();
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
      setStoryError(userError(`Story could not be saved.`, insertError));
      return;
    }

    setStories((previous) => [toStory(data), ...previous.filter((story) => story.id !== data.id)]);
    replaceStoryFiles([]);
    setStoryMusic(null);
    setStoryMediaEdits({});
    setStoryCloseFriends(false);
    setStoryComposerOpen(false);
    setStoryError('');
    setStoryReply('');
    setStoryViewerId(data.id);
    setStoryBusy(false);
    showToast('Your story is live for 24 hours.');
  };

  // Comments on a Home card: threaded, with likes and @mention suggestions (the same sheet as Reels).
  const openComments = (itemId, kind = 'post', commentId = '') => {
    setCommentKind(kind === 'reel' ? 'reel' : 'post');
    setCommentFocusId(commentId);
    setCommentPostId(itemId);
  };
  const closeComments = useCallback(() => {
    setCommentPostId(null);
    setCommentFocusId('');
  }, []);
  const changeCommentCount = useCallback((itemId, delta) => {
    const bump = (previous) => previous.map((item) => (item.id === itemId
      ? { ...item, comments_count: Math.max(0, (Number(item.comments_count) || 0) + delta) }
      : item));
    if (commentKind === 'reel') setFeedReels(bump);
    else setFeedPosts(bump);
  }, [commentKind]);

  // Brings the database to the heart's last tap, one request at a time per story. If it is refused,
  // the heart goes back to what is saved and a toast says why.
  const saveStoryLike = async (storyId, entry) => {
    const userId = currentUser?.id;
    if (!userId) return;
    entry.running = true;
    while (entry.want !== entry.saved) {
      const want = entry.want;
      let error = null;
      try {
        ({ error } = want
          ? await supabase.from('story_reactions').upsert(
            { story_id: storyId, user_id: userId, emoji: STORY_LIKE_EMOJI },
            { onConflict: 'story_id,user_id' }
          )
          : await supabase.from('story_reactions').delete()
            .eq('story_id', storyId).eq('user_id', userId).eq('emoji', STORY_LIKE_EMOJI));
        if (!error && !want) {
          // A delete the database quietly refuses removes nothing and reports no error, so check.
          const check = await supabase.from('story_reactions').select('story_id')
            .eq('story_id', storyId).eq('user_id', userId).eq('emoji', STORY_LIKE_EMOJI).limit(1);
          if (check.error) error = check.error;
          else if (check.data?.length) error = new Error('Try again.');
        }
      } catch (thrown) {
        error = thrown;
      }
      if (error) {
        storyLikeSyncRef.current.delete(storyId);
        setLikedStoryIds((previous) => (entry.saved
          ? [...new Set([...previous, storyId])]
          : previous.filter((id) => id !== storyId)));
        console.error('Story like save error:', error.message || error);
        showToast(userError(want ? 'Like could not be saved.' : 'Like could not be removed.', error), 'err');
        return;
      }
      entry.saved = want;
    }
    storyLikeSyncRef.current.delete(storyId);
  };

  const toggleStoryLike = () => {
    const storyId = activeStory?.storyId;
    if (!storyId || activeStory.isOwn || !currentUser?.id) return;
    const liked = likedStoryIds.includes(storyId);
    setLikedStoryIds((previous) => (liked
      ? previous.filter((id) => id !== storyId)
      : [...new Set([...previous, storyId])]));
    if (!liked) setStoryLikePop((previous) => ({ id: storyId, n: previous.n + 1 }));
    const sync = storyLikeSyncRef.current;
    const entry = sync.get(storyId) || { want: liked, saved: liked, running: false };
    entry.want = !liked;
    sync.set(storyId, entry);
    if (!entry.running) void saveStoryLike(storyId, entry);
  };

  // A story reply or quick reaction is a direct message to the story's owner, so it lands in their
  // chat with you, pointing at the story. The usual message rules apply (blocks, who may message).
  const sendStoryReply = async (emoji = '') => {
    const story = activeStory;
    const text = emoji ? '' : storyReply.trim();
    if ((!emoji && (!text || text.length > 500)) || !story?.storyId || story.isOwn || !story.user_id || !currentUser?.id || storyReplyBusy) return;
    setStoryReplyBusy(true);
    if (emoji) setStoryReactionPop({ id: story.storyId, emoji, n: storyReactionPop.n + 1 });
    try {
      const thread = await openDmThread(supabase, { userId: currentUser.id, targetId: story.user_id });
      if (!thread.canMessage) {
        throw dmError(thread.reason === 'blocked' ? 'DM_BLOCKED' : 'DM_NO_ONE',
          dmUnavailableText(thread.reason, thread.other || { username: story.username }));
      }
      const { error } = await insertDirectMessage(supabase, buildDirectMessageRow({
        id: newMessageId(),
        senderId: currentUser.id,
        recipientId: story.user_id,
        body: emoji ? storyReactionBody(emoji) : storyReplyBody(text),
        isRequest: thread.isRequest,
        storyId: story.storyId,
        storyKind: emoji ? 'reaction' : 'reply'
      }));
      if (error) throw error;
      if (emoji) {
        showToast(`Sent ${emoji}`);
      } else {
        // Keep anything typed while it was sending.
        setStoryReply((current) => (current.trim() === text ? '' : current));
        storyReplyInputRef.current?.blur();
        showToast('Reply sent');
      }
    } catch (error) {
      console.error('Story reply DM error:', formatSupabaseError(error), error);
      showToast(userError(emoji ? 'Reaction could not be sent.' : 'Reply could not be sent.', error), 'err');
    } finally {
      setStoryReplyBusy(false);
    }
  };

  // Types an emoji into the story reply where the cursor was (or at the end), up to 500 characters.
  const insertStoryEmoji = (emoji) => {
    const input = storyReplyInputRef.current;
    const current = storyReply;
    const start = typeof input?.selectionStart === 'number' ? Math.min(input.selectionStart, current.length) : current.length;
    const end = typeof input?.selectionEnd === 'number' ? Math.min(Math.max(input.selectionEnd, start), current.length) : start;
    const next = `${current.slice(0, start)}${emoji}${current.slice(end)}`;
    if (next.length > 500) {
      showToast('A reply can be up to 500 characters.', 'err');
      return;
    }
    setStoryReply(next);
    const caret = start + emoji.length;
    window.requestAnimationFrame(() => {
      try {
        input?.setSelectionRange(caret, caret);
      } catch {
        // Some inputs do not take a selection; the next emoji then goes at the end.
      }
    });
  };

  const loadShareContacts = async () => {
    if (!currentUser?.id) return;
    setShareLoading(true);
    setShareSearch('');
    setShareSentIds([]);
    setShareCopied(false);
    setShareGroups([]);
    // Your groups and communities, to send it to everyone there at once. Best-effort.
    void (async () => {
      const [memberships, communityResult] = await Promise.all([
        supabase.from('group_members').select('group_id').eq('user_id', currentUser.id).limit(200),
        FEATURES.communities ? listCommunities(supabase, currentUser.id) : Promise.resolve({ communities: [] })
      ]);
      const groupIds = (memberships.data || []).map((row) => row.group_id).filter(Boolean);
      const groupsResult = groupIds.length ? await selectGroupChats(supabase, groupIds) : { data: [], error: null };
      if (memberships.error || groupsResult.error || communityResult.error) {
        console.warn('Share: groups or communities could not load:', (memberships.error || groupsResult.error || communityResult.error)?.message);
      }
      setShareGroups([
        ...(groupsResult.data || []).map((group) => ({ key: `group:${group.id}`, kind: 'group', id: group.id, name: group.name || 'Group', avatar_url: group.avatar_url || '' })),
        ...(communityResult.communities || []).map((community) => ({ key: `community:${community.id}`, kind: 'community', id: community.id, name: community.name || 'Community', avatar_url: community.avatar_url || '' }))
      ]);
    })();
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
      showToast(userError(`Could not load people to share with.`, error), 'err');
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

  // Whether a shared post/Reel lands in Requests. Only a block or "No one" stops it;
  // otherwise the database decides.
  const resolveDmSend = async (recipientId) => {
    const thread = await openDmThread(supabase, { userId: currentUser.id, targetId: recipientId });
    if (thread.canMessage === false) {
      const recipient = shareProfiles.find((person) => person.id === recipientId);
      throw dmError(thread.reason === 'blocked' ? 'DM_BLOCKED' : 'DM_NO_ONE', dmUnavailableText(thread.reason, recipient));
    }
    return thread.isRequest;
  };

  const sendPostInDM = async (recipientId) => {
    if (!currentUser?.id || !sharePost || !recipientId || shareSending || shareSentIds.includes(recipientId)) return;
    setShareSending(true);
    try {
      const isRequest = await resolveDmSend(recipientId);
      const { error } = await insertDirectMessage(supabase, {
        sender_id: currentUser.id,
        recipient_id: recipientId,
        body: 'Shared a post',
        shared_post_id: sharePost.id,
        is_request: isRequest
      });
      if (error) throw error;
      setShareSentIds((ids) => [...new Set([...ids, recipientId])]);
      showToast('Post sent in a direct message.');
    } catch (error) {
      console.error('Share post DM error:', formatSupabaseError(error), error);
      showToast(userError(`Post could not be sent.`, error), 'err');
    } finally {
      setShareSending(false);
    }
  };

  const sendReelInDM = async (recipientId) => {
    if (!currentUser?.id || !shareReel || !recipientId || shareSending || shareSentIds.includes(recipientId)) return;
    setShareSending(true);
    try {
      const isRequest = await resolveDmSend(recipientId);
      const mediaUrl = shareReel.media_urls?.[0] || '';
      const { error } = await insertDirectMessage(supabase, {
        sender_id: currentUser.id,
        recipient_id: recipientId,
        body: `Shared a Reel${shareReel.caption ? `: ${shareReel.caption}` : ''}`.slice(0, 2000),
        media_url: mediaUrl || null,
        media_type: shareReel.media_type === 'video' ? 'video' : 'image',
        is_request: isRequest
      });
      if (error) throw error;
      setShareSentIds((ids) => [...new Set([...ids, recipientId])]);
      showToast('Reel sent in a direct message.');
    } catch (error) {
      console.error('Share Reel DM error:', formatSupabaseError(error), error);
      showToast(userError(`Reel could not be sent.`, error), 'err');
    } finally {
      setShareSending(false);
    }
  };

  // A group or community gets a link to the post or Reel, with its photo when everyone there may see
  // it anyway (your own, or from a public account).
  const sendShareToGroup = async (target) => {
    const item = shareReel || sharePost;
    if (!currentUser?.id || !item || shareSending || shareSentIds.includes(target.key)) return;
    setShareSending(true);
    try {
      const isReel = Boolean(shareReel);
      const owner = feedProfilesRef.current.get(item.user_id);
      const showPhoto = item.user_id === currentUser.id || owner?.is_private === false;
      const photo = showPhoto
        ? (isReel ? item.cover_url || (item.media_type === 'slideshow' ? item.media_urls?.[0] : '') : item.media?.[0]) || ''
        : '';
      const body = `Shared a ${isReel ? 'Reel' : 'post'} by ${item.username || 'member'}: ${isReel ? reelLink(item.id) : postLink(item.id)}`;
      let error = null;
      if (target.kind === 'community') {
        ({ error } = await sendCommunityMessage(supabase, target.id, body, photo ? { type: 'media', mediaUrl: photo, mediaType: 'image' } : null));
      } else {
        const row = { id: newMessageId(), group_id: target.id, sender_id: currentUser.id, body, message_type: photo ? 'media' : 'text' };
        if (photo) {
          row.media_url = photo;
          row.media_type = 'image';
        }
        ({ error } = await insertMessageRow(supabase, 'group_messages', row));
      }
      if (error) throw error;
      setShareSentIds((ids) => [...new Set([...ids, target.key])]);
      showToast(`Sent to ${target.name}.`);
    } catch (error) {
      console.error('Share to group error:', formatSupabaseError(error), error);
      showToast(userError(`Could not send it to ${target.name}.`, error), 'err');
    } finally {
      setShareSending(false);
    }
  };

  const runShareAction = (key) => {
    if (key === 'story') return shareToStory();
    if (key === 'share') return shareExternally();
    if (key === 'copy') return copyShareLink();
    return downloadShareItem();
  };

  const shareUrl = shareReel ? reelLink(shareReel.id) : sharePost ? postLink(sharePost.id) : 'https://caspianpal.me';
  const shareCaption = shareReel?.caption || sharePost?.caption || '';
  const shareTitle = `Caspian ${shareReel ? 'Reel' : 'post'}`;
  const matchingShareGroups = shareGroups.filter((group) => group.name.toLowerCase().includes(shareSearch.trim().toLowerCase().replace(/^@/, '')));
  const renderShareGroup = (group) => {
    const sent = shareSentIds.includes(group.key);
    return (
      <button key={group.key} type="button" disabled={shareSending || sent} onClick={() => void sendShareToGroup(group)} className="min-w-0 text-center disabled:opacity-70">
        <span className="relative mx-auto flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl bg-[#2563EB]/15 text-cp-link">
          {group.avatar_url ? <img src={group.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Users size={22} aria-hidden />}
          {sent && <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-[10px] font-bold text-emerald-300">Sent</span>}
        </span>
        <span className="mt-1 block truncate text-[11px] font-medium text-zinc-200">{group.name}</span>
        <span className="block text-[9px] text-cp-faint">{group.kind === 'community' ? 'Community' : 'Group'}</span>
      </button>
    );
  };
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
          {sent && <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-[10px] font-bold text-emerald-300">Sent</span>}
        </span>
        <span className="mt-1 block truncate text-[11px] font-medium text-zinc-200">{pal.username ? pal.username : pal.full_name || 'Member'}</span>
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
      showToast('Link copied.');
    } catch (error) {
      console.error('Share link copy error:', error);
      showToast('Could not copy the link. Check clipboard permissions.', 'err');
    }
  };

  // The phone's share menu: the native sheet in the Android app, the browser's where it has one.
  const shareExternally = async () => {
    try {
      const result = await shareWithDevice({ title: shareTitle, text: shareCaption, url: shareUrl, dialogTitle: 'Share' });
      if (result === 'unavailable') showToast('System sharing is not available on this device. Copy the link instead.', 'err');
      return result === 'shared';
    } catch (error) {
      showToast(userError('Sharing failed.', error), 'err');
      return false;
    }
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
        throw new Error('Choose a video under 25 MB');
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
        expires_at: storyExpiresAt()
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
      showToast(userError(`Could not add this to your story.`, error), 'err');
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
      showToast(userError(`Could not download media.`, error), 'err');
    } finally {
      setShareActionBusy('');
    }
  };

  const createPost = async () => {
    if (!currentUser?.id) {
      setPostError('Sign in before creating a post.');
      return;
    }
    // Photos are optional for a poll or a quote: then the caption is the post.
    const pollLabels = postPollOn ? cleanPollOptions(postPollOptions) : [];
    if (!postFiles.length && !postPollOn && !postQuote) {
      setPostError('Choose at least one photo, or add a poll.');
      return;
    }
    if (postPollOn && (pollLabels.length < POLL_MIN || pollLabels.length > POLL_MAX)) {
      setPostError(`Add ${POLL_MIN} to ${POLL_MAX} different options to your poll.`);
      return;
    }
    if (postFiles.length > MAX_POST_IMAGES) {
      setPostError(`Choose no more than ${MAX_POST_IMAGES} photos.`);
      return;
    }
    if (!postCaption.trim()) {
      setPostError(postPollOn ? 'Write your question in the caption.' : 'Add a caption before sharing.');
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
      setPostError(userError(`Your post could not be shared.`, profileError));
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
        console.error('Post photo upload error:', error.message);
        setPostError(userError('Photo upload failed.', error));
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
        setPostError(userError(`Post audio upload failed.`, musicUploadError));
        return;
      }
      uploadedPaths.push(uploadedMusicPath);
      musicPreviewUrl = supabase.storage.from(SOCIAL_MEDIA_BUCKET).getPublicUrl(uploadedMusicPath).data.publicUrl;
    }

    const socialFields = {
      ...(postPollOn ? { has_poll: true } : {}),
      ...(postQuote?.kind === 'post' ? { quote_kind: 'post', quoted_post_id: postQuote.item.id } : {}),
      ...(postQuote?.kind === 'trip' ? { quote_kind: 'trip', quoted_trip_id: postQuote.item.id } : {})
    };
    const usesSocial = Object.keys(socialFields).length > 0;
    const { data, error } = await supabase.from('posts').insert({
      user_id: currentUser.id,
      username: profile.username,
      avatar_url: profile.avatar_url,
      media_paths: mediaPaths,
      caption: postCaption.trim(),
      location: postLocation.trim() || null,
      ...(postTrip?.id ? { trip_id: postTrip.id } : {}),
      ...socialFields,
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
    }).select(usesSocial ? FEED_POST_COLUMNS_SOCIAL : postTrip?.id ? FEED_POST_COLUMNS : FEED_POST_COLUMNS_LEGACY).single();

    if (error) {
      const { error: cleanupError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove(uploadedPaths);
      if (cleanupError) console.error('Failed to remove orphaned post images:', cleanupError.message);
      setPostBusy(false);
      setPostError(dbReason(error) || userError(`Post could not be saved.`, error));
      return;
    }

    // The options go on right after the post; a post that can't get them is taken back.
    let createdPoll = null;
    if (postPollOn) {
      const { poll, error: pollError } = await setPostPoll(data.id, pollLabels);
      if (pollError) {
        const { error: undoError } = await supabase.from('posts').delete().eq('id', data.id).eq('user_id', currentUser.id);
        if (undoError) console.error('Failed to remove a post without its poll:', undoError.message);
        const { error: cleanupError } = await supabase.storage.from(SOCIAL_MEDIA_BUCKET).remove(uploadedPaths);
        if (cleanupError) console.error('Failed to remove orphaned post images:', cleanupError.message);
        setPostBusy(false);
        setPostError(dbReason(pollError) || userError('Your poll could not be saved.', pollError));
        return;
      }
      createdPoll = poll;
    }
    extrasRequestedRef.current.polls.add(data.id);
    if (createdPoll) setFeedPolls((previous) => ({ ...previous, [data.id]: createdPoll }));
    if (postQuote) {
      const quotedId = postQuote.item.id;
      const bucket = postQuote.kind === 'trip' ? 'trips' : 'posts';
      extrasRequestedRef.current[bucket].add(quotedId);
      setQuotedItems((previous) => ({ ...previous, [bucket]: { ...previous[bucket], [quotedId]: postQuote.item } }));
    }

    // Tags go on once the post exists; someone who doesn't allow tags from you is left out.
    let tagged = [];
    let refusedTags = [];
    if (postTags.length) {
      const { refused } = await addPostTags(data.id, postTags);
      refusedTags = refused;
      const { tags } = await fetchPostTags([data.id]);
      tagged = tags.filter((tag) => tag.status === 'accepted');
    }
    setFeedPosts((previous) => [
      toFeedPost({ ...data, tagged, trip: postTrip?.id ? postTrip : null }),
      ...previous.filter((post) => post.id !== data.id)
    ]);
    replacePostFiles([]);
    setPostCaption('');
    setPostLocation('');
    setPostTags([]);
    setPostTrip(null);
    setPostMusic(null);
    setPostMediaEdits({});
    setPostPollOn(false);
    setPostPollOptions(['', '']);
    setPostQuote(null);
    setPostComposerOpen(false);
    setFeedMode('Home');
    setTab('home');
    setPostBusy(false);
    showToast(refusedTags.length
      ? `Post shared. ${refusedTags.map((person) => person.username).join(', ')} could not be tagged.`
      : 'Post shared.');
    requestAnimationFrame(() => feedScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }));
  };

  const openFeedHome = () => {
    if (tab === 'home') {
      feedScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setTab('home');
  };

  // "Add a story" on the Create sheet: the same photo picker as the + on your story ring.
  const openStoryFromCreate = () => {
    setCreateChooserOpen(false);
    storyFileRef.current?.click();
  };

  // From the Create sheet a post starts without a quote (Quote opens it with one).
  const openPostComposer = () => {
    setPostError('');
    setPostQuote(null);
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

  // Typing or sending a reply holds the story on screen; it then plays on from where it stopped.
  // Re-runs for other reasons (the story marked viewed, a feed refresh) keep the time already played.
  // Holding the story, its viewers list or the emoji drawer pauses it too.
  const storyEmojiOpen = Boolean(activeStory?.storyId) && storyEmojiFor === activeStory.storyId;
  const storyPaused = storyReplyFocused || storyReplyBusy || storyReply.trim() !== '' || storyHeld || storyViewersOpen || storyEmojiOpen;
  // The viewer can close with the reply box focused (back button, a notification), and no blur
  // arrives then, so the next story would stay paused: clear it when the box goes away.
  const attachStoryReplyInput = useCallback((node) => {
    storyReplyInputRef.current = node;
    if (!node) setStoryReplyFocused(false);
  }, []);
  useEffect(() => {
    const clock = storyClockRef.current;
    if (storyViewerIndex === null) {
      clock.id = null;
      return undefined;
    }
    const story = storyItems[storyViewerIndex];
    if (clock.id !== story.storyId || clock.restart !== storyRestartKey) {
      clock.id = story.storyId;
      clock.restart = storyRestartKey;
      clock.remaining = storyDurationMs(story);
    }
    if (storyPaused) return undefined;
    const startedAt = Date.now();
    const timer = setTimeout(() => {
      const next = storyItems[storyViewerIndex + 1];
      if (next) {
        markStoryViewed(next);
        setStoryViewerId(next.storyId);
      } else {
        setStoryViewerId(null);
      }
    }, clock.remaining);
    return () => {
      clearTimeout(timer);
      clock.remaining = Math.max(0, clock.remaining - (Date.now() - startedAt));
    };
  }, [markStoryViewed, storyItems, storyPaused, storyRestartKey, storyViewerIndex]);

  useEffect(() => () => {
    postPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    storyPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  // Feed cards get these stable wrappers, which always run the latest handler, so the memoized
  // cards keep working without re-rendering every time App renders.
  const feedActionsRef = useRef(null);
  useEffect(() => {
    feedActionsRef.current = {
      toggleLike, toggleReelLike, toggleSaved, toggleReelSave, toggleFeedFollow, toggleFavorite, toggleMute,
      deletePost, hidePost, recordFeedReelView, recordFeedReelWatch, openComments, openReelShare, openShare, togglePostRepost,
      handleDrawerSelect, logout, openTag, openPlace, openMention, copyItemLink, reportItem, editPost, openTrip,
      toggleReelRepost, openFeedReel, markNotInterested, recordFeedPostView, votePoll, openRepostChoice, openQuoted, openInsights, similarTrips: (destination) => openTripsView('explore', destination)
    };
  });
  // Android back (and Escape) closes Home's sheets and viewers, the one opened last first.
  useBackLayer(createChooserOpen, () => setCreateChooserOpen(false));
  useBackLayer(Boolean(sharePost || shareReel), () => { setSharePostId(null); setShareReel(null); });
  useBackLayer(Boolean(commentPost) && commentKind === 'reel', closeComments);
  useBackLayer(Boolean(activeStory) && !storyViewersOpen, () => showStory(null));
  useBackLayer(Boolean(reportTarget), () => setReportTarget(null));
  useBackLayer(Boolean(repostChoice), () => setRepostChoice(null));
  // A traveller's profile opened over any screen: Back closes it.
  useBackLayer(Boolean(selectedProfileId), () => setSelectedProfileId(''));
  // The post composer (what you typed stays for next time), the photo editor over it, Notifications,
  // a trip's journey and Connect. The composer steps aside while its tag or trip picker is open.
  useBackLayer(postComposerOpen && !composerPicker && !mediaEditorMode, () => { if (!postBusy) setPostComposerOpen(false); });
  useBackLayer(Boolean(mediaEditorMode), () => setMediaEditorMode(''));
  useBackLayer(notificationOpen, () => setNotificationOpen(false));
  useBackLayer(Boolean(journeyTripId), () => setJourneyTripId(''));
  useBackLayer(connectOpen, () => setConnectOpen(false));
  // A post's More options menu on Home.
  useBackLayer(openPostMenuId !== null, () => setOpenPostMenuId(null));

  // The + button floats over the feed's right edge, above the bottom bar. When a card's Save button
  // would sit under it, it slides up just past that button (at most about 80px), so it stays in
  // reach and a tap meant for Save never lands on it.
  const fabRef = useRef(null);
  const fabLiftRef = useRef(0);
  const feedLength = feed.length;
  useEffect(() => {
    const node = feedScrollRef.current;
    const fab = fabRef.current;
    if (tab !== 'home' || !node || !fab) return undefined;
    let frame = 0;
    const check = () => {
      frame = 0;
      const box = fab.getBoundingClientRect();
      // Where the button rests before any lift (layout offsets ignore the slide, even mid-way).
      const holder = fab.offsetParent?.getBoundingClientRect();
      const top = holder ? holder.top + fab.offsetTop : box.top + fabLiftRef.current;
      const bottom = top + fab.offsetHeight;
      const gap = 8;
      const saves = [...node.querySelectorAll('[data-save-button]')]
        .map((button) => button.getBoundingClientRect())
        .filter((rect) => rect.height > 0 && rect.right > box.left - gap && rect.left < box.right + gap)
        .sort((first, second) => second.top - first.top);
      let lift = 0;
      for (const rect of saves) {
        if (rect.bottom > top - lift - gap && rect.top < bottom - lift + gap) lift = Math.max(lift, bottom - rect.top + gap);
      }
      lift = Math.round(lift);
      if (lift !== fabLiftRef.current) {
        fabLiftRef.current = lift;
        setFabLift(lift);
      }
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(check); };
    node.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    // Cards change height as photos load, which moves the Save buttons without a scroll.
    const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    [...node.children].forEach((child) => resized?.observe(child));
    schedule();
    return () => {
      node.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      resized?.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [feedLength, tab]);

  // Same idea for the side drawer, which stays mounted (hidden) and is memoized.
  const onDrawerSelect = useCallback((key) => feedActionsRef.current?.handleDrawerSelect(key), []);
  const onDrawerProfileCounter = useCallback((key) => { setDrawerOpen(false); openProfileTarget(key); }, [openProfileTarget]);
  const onDrawerLogout = useCallback(() => { setDrawerOpen(false); void feedActionsRef.current?.logout(); }, []);
  const logoutFromSettings = useCallback(() => { setSettingsPage(''); onDrawerLogout(); }, [onDrawerLogout]);
  const openPreferences = useCallback(() => setPreferencesOpen(true), []);
  // Bottom navigation tabs.
  const navItems = [
    // Trip requests waiting for an answer show as a dot; the label carries the count.
    { key: 'trips', label: 'Trips', Icon: ExploreIcon, badge: visibleTripPendingCount, dot: true, badgeLabel: (count) => `${count} trip request${count === 1 ? '' : 's'} waiting` },
    { key: 'home', label: 'Home', Icon: HomeIcon },
    { key: 'search', label: 'Search', Icon: SearchIcon },
    { key: 'reels', label: 'Reels', Icon: ReelsIcon },
    // Chats with unread messages, not single messages: a chatty friend counts once.
    { key: 'message', label: 'Messages', Icon: MessagesIcon, badge: unreadChatCount, badgeLabel: (count) => `${count} unread chat${count === 1 ? '' : 's'}` }
  ];
  const selectNavTab = (key) => {
    if (key === 'home') openFeedHome();
    else if (key === 'search' && tab === 'search') setSearchRefreshToken((token) => token + 1);
    else setTab(key);
  };
  // An open chat (a DM, a group or a travel community) hides the app header, the Messages
  // mode switch and the tab bar, so the conversation has the whole screen.
  // On a laptop or desktop a chat sits beside the inbox, so nothing needs to make way for it.
  const chatFullScreen = !wide && tab === 'message' && (
    (messageMode === 'direct' && dmThreadOpen)
    || (messageMode === 'community' && Boolean(openCommunityId))
  );
  const feedActions = useMemo(() => {
    const call = (name) => (...args) => feedActionsRef.current?.[name]?.(...args);
    return {
      toggleLike: call('toggleLike'),
      toggleReelLike: call('toggleReelLike'),
      toggleSaved: call('toggleSaved'),
      toggleReelSave: call('toggleReelSave'),
      toggleFeedFollow: call('toggleFeedFollow'),
      toggleFavorite: call('toggleFavorite'),
      toggleMute: call('toggleMute'),
      deletePost: call('deletePost'),
      hidePost: call('hidePost'),
      recordFeedReelView: call('recordFeedReelView'),
      recordFeedReelWatch: call('recordFeedReelWatch'),
      openComments: call('openComments'),
      openReelShare: call('openReelShare'),
      openShare: call('openShare'),
      togglePostRepost: call('togglePostRepost'),
      openTag: call('openTag'),
      openPlace: call('openPlace'),
      openMention: call('openMention'),
      copyItemLink: call('copyItemLink'),
      reportItem: call('reportItem'),
      editPost: call('editPost'),
      openTrip: call('openTrip'),
      similarTrips: call('similarTrips'),
      toggleReelRepost: call('toggleReelRepost'),
      openFeedReel: call('openFeedReel'),
      markNotInterested: call('markNotInterested'),
      recordFeedPostView: call('recordFeedPostView'),
      votePoll: call('votePoll'),
      openRepostChoice: call('openRepostChoice'),
      openQuoted: call('openQuoted'),
      openInsights: call('openInsights'),
      setSelectedProfileId,
      setOpenPostMenuId,
      setFeedMuted
    };
  }, []);
  return (
    <div data-app-canvas="" data-device-frame={DEVICE_FRAME ? '' : undefined} className="min-h-[100dvh] bg-cp-bg flex items-center justify-center text-slate-100" style={{ fontFamily: 'var(--cp-font)' }}>
      {/* Layout containment makes the phone frame the containing block for `fixed` overlays, so every
          sheet, dialog and viewer stays inside the frame on a wide screen instead of spanning the window.
          On the web from 768 px it is a phone preview drawn at 90% (size, bezel, shadow, zoom and
          canvas in index.css, keyed on data-device-frame); below that, and always in the Android
          app, it fills the screen. */}
      <div data-app-frame="" className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-cp-bg [contain:layout]">

        {toast && (
          // Below the status bar on Android (edge-to-edge); 1rem from the top on the web, where the inset is 0.
          // Above every sheet and overlay (the highest is the call screen at z-130), so feedback is never hidden.
          <div
            role={toast.type === 'ok' ? 'status' : 'alert'}
            aria-live={toast.type === 'ok' ? 'polite' : 'assertive'}
            className={`pointer-events-none absolute left-4 right-4 z-[200] px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2 shadow-lg ${toast.type === 'ok' ? 'border border-[#2563EB]/40 bg-cp-card text-cp-ink [&>svg]:text-cp-link' : 'bg-rose-600 text-white'}`}
            // In a full-screen chat it sits above the composer, clear of the chat header.
            style={chatFullScreen
              ? { bottom: 'calc(max(var(--cp-safe-bottom), 8px) + 4rem)' }
              : { top: 'max(1rem, calc(env(safe-area-inset-top, 0px) + 0.5rem), calc(var(--safe-area-inset-top, 0px) + 0.5rem))' }}
          >
            {toast.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}{toast.text}
          </div>
        )}

        {screen === 'dashboard' && (
          <LiveBanner
            alert={liveAlert}
            onDismiss={() => setLiveAlert(null)}
            onOpen={(alert) => {
              setLiveAlert(null);
              if (alert.kind === 'activity') openNotificationTarget(alert.notification);
              else openChat(alert.chatKey);
            }}
          />
        )}

        {oauthSignIn ? <LaunchSplash label="Signing you in..." /> : launchSplash && <LaunchSplash />}

        {isOffline && (
          <div
            role="status"
            className="absolute left-1/2 z-[120] -translate-x-1/2 whitespace-nowrap rounded-full border border-[#2563EB]/40 bg-cp-input/95 px-3 py-1.5 text-[11px] font-medium text-[#DBEAFE] shadow-lg"
            style={{ top: 'calc(var(--cp-safe-top) + 0.75rem)' }}
          >
            You're offline. Reconnecting…
          </div>
        )}

        {/* WELCOME: logged-out onboarding, then Google sign-in. A profile link shows its card first. */}
        {screen === 'welcome' && (
          <div data-welcome-layout={wide ? '' : undefined} className="contents">
          {wide && <SignInShowcase onBackToWebsite={Capacitor.isNativePlatform() ? null : openWebsite} />}
          <div data-welcome-card={wide ? '' : undefined} className={wide ? 'relative' : 'contents'}>
          {tripLinkCode ? (
          <TripLinkCard
            supabase={supabase}
            code={tripLinkCode}
            onJoin={() => void joinFromTripLink()}
            onClose={() => { setWelcomeStart(1); closeTripLink(); }}
            onBackToWebsite={Capacitor.isNativePlatform() ? null : openWebsite}
          />
        ) : linkFromAddress && !profileCardDone ? (
          <ProfileLinkCard
            supabase={supabase}
            handle={linkFromAddress}
            onSignIn={() => { rememberProfileLink(linkFromAddress); setWelcomeStart(2); setProfileCardDone(true); }}
            onContinue={() => { setWelcomeStart(1); setProfileCardDone(true); }}
            onBackToWebsite={openWebsite}
          />
        ) : (
          <WelcomeFlow key={`${welcomeStart}-${wide}`} initialStep={wide ? 2 : welcomeStart} onGoogleLogin={googleLogin} busy={oauthSignIn} onOpenLegal={openLegal} onBackToWebsite={Capacitor.isNativePlatform() ? null : openWebsite} />
          )}
          </div>
          </div>
        )}

        {/* DASHBOARD */}
        {screen === 'dashboard' && (
          <div data-dashboard="" className="cp-ambient relative flex h-full flex-col">
            {wide && (
              <SideRail
                items={navItems}
                tab={tab}
                onSelect={selectNavTab}
                onHome={openFeedHome}
                notificationCount={menuBadgeCount}
                onNotifications={openNotifications}
                onCreate={() => setCreateChooserOpen(true)}
                onProfile={() => setTab('profile')}
                onMenu={() => setDrawerOpen(true)}
                menuOpen={drawerOpen}
                avatar={<AvatarImage src={resolvedAvatarUrl} initial={initial} />}
              />
            )}
            {!wide && tab !== 'profile' && tab !== 'reels' && !chatFullScreen && (
              // On Home the frosted header floats over the feed so posts scroll beneath the glass.
              <header className={`cp-glass-header z-30 shrink-0 px-4 pb-1 ${tab === 'home' ? 'absolute inset-x-0 top-0' : 'relative'}`}>
                {/* Equal side columns keep the title centred; the right one holds two 40px icon buttons. */}
                <div className="grid h-11 grid-cols-[84px_1fr_84px] items-center">
                  <button
                    type="button"
                    aria-label={menuBadgeCount > 0 ? `Open menu, ${menuBadgeCount} new` : 'Open menu'}
                    aria-haspopup="dialog"
                    aria-expanded={drawerOpen}
                    onClick={() => setDrawerOpen(true)}
                    className="relative h-9 w-9 justify-self-start transition-transform duration-150 active:scale-90 cp-hit"
                  >
                    <span className={`flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-cp-raised text-xs font-bold text-white ring-offset-2 ring-offset-cp-bg transition-shadow duration-300 ${menuBadgeCount > 0
                      ? 'ring-2 ring-[#2563EB]'
                      : 'ring-1 ring-white/15'}`}>
                      <AvatarImage src={resolvedAvatarUrl} initial={initial} />
                    </span>
                  </button>
                  <button type="button" onClick={openFeedHome} aria-label="Caspian home" className="cp-hit flex min-w-0 items-center justify-center justify-self-center text-cp-ink transition-transform duration-150 active:scale-95">
                    <span className="truncate text-[19px] font-extrabold tracking-[-0.02em]">Caspian</span>
                  </button>
                  <div className="flex items-center gap-1 justify-self-end">
                    <button
                      type="button"
                      aria-label={menuBadgeCount > 0 ? `Notifications, ${menuBadgeCount} new` : 'Notifications'}
                      aria-haspopup="dialog"
                      aria-expanded={notificationOpen}
                      onClick={openNotifications}
                      className="relative flex h-10 w-10 items-center justify-center rounded-full text-cp-ink transition-transform duration-150 hover:bg-white/[0.06] active:scale-90 cp-hit"
                    >
                      <Heart size={24} strokeWidth={1.75} />
                      {/* Unread notifications, follow requests and trip requests waiting for an answer. */}
                      {menuBadgeCount > 0 && (
                        <span aria-hidden="true" data-badge="notifications" className="absolute right-0 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2563EB] px-1 text-[10px] font-bold leading-none tabular-nums text-white ring-2 ring-cp-bg">
                          {menuBadgeCount > 9 ? '9+' : menuBadgeCount}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label="Connect: find friends to follow and message"
                      aria-haspopup="dialog"
                      aria-expanded={connectOpen}
                      onClick={() => setConnectOpen(true)}
                      className="relative flex h-10 w-10 items-center justify-center justify-self-end rounded-full text-cp-ink transition-transform duration-150 hover:bg-white/[0.06] active:scale-90 cp-hit"
                    >
                      <Users size={24} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              </header>
            )}

            <input ref={storyFileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={addOwnStory} />
            <main className="relative flex-1 min-h-0 overflow-hidden">
              <div ref={feedScrollRef} className={tab === 'home' ? 'native-scrollbar-hidden h-full overflow-y-auto overscroll-contain' : 'hidden'}>
                <ErrorBoundary>
                <div data-home-columns={wide ? '' : undefined}>
                <div className="min-w-0 pb-24" style={{ paddingTop: wide ? '1rem' : 'calc(max(calc(0.5rem + var(--cp-safe-top)), 12px) + 3rem)' }}>
                  <PullIndicator distance={pullDistance} refreshing={pullRefreshing && pullDistance === 0} />
                  {/* The same title block as Trips. */}
                  <div className="px-4 pb-3 pt-2" data-home-intro="">
                    <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em] text-cp-ink">Home</h1>
                    <p className="m-0 mt-1 text-[14px] leading-snug text-cp-sub">Moments and trip updates. A blue badge means ID verified.</p>
                  </div>
                  {/* Only when there is a story to show; adding one is also on the + button. */}
                  {storyGroups.some((group) => group.items.length) && (
                  <section aria-label="Stories" className="native-scrollbar-hidden flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-3 pt-0.5">
                    {storyGroups.map((story) => {
                      // Electric blue gradient for unseen stories, muted slate once seen.
                      const ring = story.isOwn
                        ? story.items.length
                          ? 'cp-story-ring p-[2.5px]'
                          : 'border-2 border-dashed border-white/20 p-[2px]'
                        : story.viewed
                          ? 'bg-slate-600/50 p-[2px]'
                          : story.closeFriends
                            ? 'bg-emerald-500 p-[2.5px]'
                          : 'cp-story-ring p-[2.5px]';
                      return (
                        <div key={story.isOwn ? 'your-story' : story.user_id} className="w-[56px] shrink-0 snap-start">
                          <div className="relative mx-auto w-fit">
                            <button onClick={() => openStoryGroup(story)} aria-label={story.isOwn ? 'Open your story' : `View ${story.username}'s story`} className="block transition-transform duration-150 active:scale-95">
                              <span className={`block h-[52px] w-[52px] rounded-full ${ring}`}>
                                <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-cp-raised text-sm font-semibold text-white ring-2 ring-cp-bg">
                                  <AvatarImage
                                    src={story.avatar_url}
                                    initial={(story.username || currentUser?.name || 'C').slice(0, 1).toUpperCase()}
                                  />
                                </span>
                              </span>
                            </button>
                            {!story.isOwn && visibleOnlineUserIds.includes(story.user_id) && <span aria-label="Active now" className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-black bg-emerald-400" />}
                            {story.isOwn && (
                              <button aria-label="Add to your story" onClick={() => storyFileRef.current?.click()} className="group absolute -bottom-[13px] -right-[13px] flex h-11 w-11 items-center justify-center">
                                <span aria-hidden className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-cp-bg bg-[#2563EB] text-white transition-transform group-active:scale-90"><Plus size={13} strokeWidth={3} /></span>
                              </button>
                            )}
                          </div>
                          <p className={`mt-1.5 truncate text-center text-[10px] ${story.viewed && !story.isOwn ? 'text-cp-faint' : 'text-zinc-200'}`}>{story.isOwn ? 'Your story' : story.username}</p>
                        </div>
                      );
                    })}
                  </section>
                  )}

                  {showSafetyCheckin && (
                    <section aria-label="Safety check-in" className="border-b border-cp-line px-4 pb-3.5 pt-1">
                      <div className="flex items-center gap-2.5">
                        <ShieldCheck size={20} strokeWidth={1.75} aria-hidden className="shrink-0 text-emerald-300" />
                        <div className="min-w-0 flex-1">
                          <p className="m-0 text-[15px] font-semibold text-cp-ink">Daily check-in</p>
                          <p className="m-0 truncate text-xs tabular-nums text-cp-sub">{tripTitleOf(activeSafetyTrip)} · {activeSafetyTrip.destination}</p>
                        </div>
                        <a href="tel:112" className="shrink-0 text-xs font-semibold text-rose-300 cp-hit">Call 112</a>
                      </div>
                      <div className="mt-3 flex gap-2">
                        <button type="button" disabled={checkinBusy} onClick={() => void confirmSafeCheckin()} className="h-10 flex-1 rounded-full bg-[#2563EB] text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-60">{checkinBusy ? 'Saving…' : 'I’m safe'}</button>
                        {safetySettings?.emergency_contact_phone ? (
                          <a href={`tel:${safetySettings.emergency_contact_phone}`} className="flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-cp-raised px-3 text-sm font-semibold text-cp-ink transition active:scale-[0.98]">
                            <Phone size={14} aria-hidden /><span className="truncate">Call {safetySettings.emergency_contact_name || 'contact'}</span>
                          </a>
                        ) : (
                          <button type="button" onClick={() => openProfileTarget('settings')} className="h-10 flex-1 rounded-full bg-cp-raised text-sm font-semibold text-cp-ink transition active:scale-[0.98]">Add emergency contact</button>
                        )}
                      </div>
                    </section>
                  )}

                  <FeedModeBar mode={feedMode} onChange={changeFeedMode} refreshing={feedRefreshing} onRefresh={() => void hardRefreshFeed()} />
                  {hasFeedItems && (
                    <FeedNotice offline={isOffline} error={isOffline ? '' : feedError} busy={feedRefreshing} onRetry={() => void hardRefreshFeed()} />
                  )}
                  {feedMode === 'Communities' && (
                    <CommunityFeed
                      state={communityHome}
                      hidden={hiddenAuthors.hidden}
                      onOpenCommunity={openCommunityChat}
                      onCreate={() => startCommunity(null)}
                      discover={(
                        <SuggestedCommunities
                          supabase={supabase}
                          onJoined={afterSuggestedJoin}
                          onStart={startCommunity}
                          onVerify={() => setVerificationIntent('settings')}
                          onToast={showToast}
                        />
                      )}
                    />
                  )}

                  {feed.map((item) => {
                    if (item.kind === 'trip') {
                      const tripFollowing = followingUserIds.includes(item.user_id);
                      return (
                        <TripFeedCard
                          key={`trip-${item.id}`}
                          trip={item}
                          isFollowing={tripFollowing}
                          isPending={pendingFollowUserIds.includes(item.user_id)}
                          showFollowPill={item.rank_followed === false}
                          followBusy={feedFollowBusyIds.has(item.user_id)}
                          isOnline={visibleOnlineUserIds.includes(item.user_id)}
                          timestamp={timeAgo(item.created_at)}
                          onOpenProfile={() => setSelectedProfileId(item.user_id)}
                          onOpenTrip={() => openTrip(item.id)}
                          onToggleFollow={() => void toggleFeedFollow(item.user_id)}
                          joinBusy={tripJoinBusyIds.includes(item.id)}
                          onJoin={() => void requestFeedTripJoin(item)}
                          onQuote={!FEATURES.postExtras ? null : () => quoteItem('trip', {
                            id: item.id,
                            creator_id: item.user_id,
                            username: item.username,
                            title: item.trip_title,
                            destination: item.trip_destination,
                            origin_city: item.trip_origin,
                            start_date: item.trip_start,
                            end_date: item.trip_end,
                            status: item.trip_status,
                            budget_per_person: item.trip_budget,
                            max_companions: item.trip_max_companions,
                            companions_count: item.trip_companions
                          })}
                        />
                      );
                    }
                    const isReel = item.kind === 'reel';
                    const itemKey = `${item.kind}-${item.id}`;
                    const isOwn = item.user_id === currentUser?.id;
                    const isFollowing = followingUserIds.includes(item.user_id);
                    // Shown on cards from people you didn't follow when the page loaded, so it can
                    // turn into "Following"/"Requested" in place instead of vanishing mid-tap.
                    const showFollowPill = !isOwn && item.rank_followed === false;
                    return (
                      <FeedCard
                        key={itemKey}
                        item={item}
                        isOwn={isOwn}
                        isLiked={isReel ? likedReelIds.includes(item.id) : likedPostIds.includes(item.id)}
                        isSaved={isReel ? savedReelIds.includes(item.id) : savedPostIds.includes(item.id)}
                        isReposted={isReel ? repostedReelIds.includes(item.id) : repostedPostIds.includes(item.id)}
                        isFavorite={favoriteUserIds.includes(item.user_id)}
                        isFollowing={isFollowing}
                        isPending={pendingFollowUserIds.includes(item.user_id)}
                        isSuggested={feedMode === 'Home' && showFollowPill && !isFollowing}
                        showFollowPill={showFollowPill}
                        isOnline={visibleOnlineUserIds.includes(item.user_id)}
                        isMutedAuthor={(privacyProfile?.muted_users || []).includes(item.user_id)}
                        followBusy={feedFollowBusyIds.has(item.user_id)}
                        menuOpen={openPostMenuId === itemKey}
                        feedMuted={feedMuted}
                        feedVideoPaused={isReel ? feedVideoPaused : false}
                        feedAudioPaused={feedVideoPaused}
                        poll={isReel ? null : feedPolls[item.id]}
                        pollBusy={pollBusyIds.includes(item.id)}
                        quoted={isReel ? null : quotedOriginal(item)}
                        actions={feedActions}
                      />
                    );
                  })}
                  {!feedLoading && !feedError && !feedRefreshing && !hasFeedItems && feedMode === 'Home' && (
                    <div className="flex flex-col items-center pb-10">
                      <EmptyState
                        icon={Route}
                        title="Your feed is empty"
                        description="Follow travellers or post a trip."
                        actionLabel="Host a trip"
                        onAction={openCreateTrip}
                        className="pb-3"
                      />
                      <button type="button" onClick={openReelStudio} className="flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold text-cp-sub transition hover:text-cp-ink active:scale-95 cp-hit"><ReelsIcon size={16} />Post a Reel</button>
                    </div>
                  )}
                  {!feedLoading && !feedError && !feedRefreshing && feed.length === 0 && (feedMode === 'Trips' || (feedMode === 'Communities' && communityHome.communities.length > 0)) && (
                    <ModeEmpty mode={feedMode} onCreateTrip={openCreateTrip} />
                  )}
                  {!feedLoading && !feedError && !feedRefreshing && feed.length === 0 && (hasFeedItems || feedMode !== 'Home') && feedMode !== 'Trips' && feedMode !== 'Communities' && (
                    <p className="m-0 px-6 py-14 text-center text-[15px] text-cp-sub">No travel moments yet. Trip updates has the open trips.</p>
                  )}
                  {(feedLoading || (feedRefreshing && feed.length === 0)) && <SkeletonGroup label="Loading posts"><PostSkeleton /><PostSkeleton /></SkeletonGroup>}
                  {feedLoadingMore && <SkeletonGroup label="Loading more posts"><PostSkeleton /></SkeletonGroup>}
                  {!feedLoadingMore && feedHasMore && !feedError && feed.length > 0 && (
                    <button onClick={() => void loadMoreFeed()} className="mx-auto my-4 block h-9 rounded-full bg-cp-raised px-5 text-[13px] font-semibold text-cp-ink cp-hit">
                      Load more
                    </button>
                  )}
                  {!feedLoading && !feedLoadingMore && !feedHasMore && !feedError && feed.length > 0 && (
                    <CaughtUpCard onBackToTop={() => feedScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })} />
                  )}
                  {feedError && !hasFeedItems && (
                    <div role="alert" className="px-5 py-8 text-center">
                      <p className="text-sm text-rose-300">{feedError}</p>
                      <button onClick={() => fetchSocialData(currentUser?.id)} className="mt-3 text-sm font-semibold text-cp-link cp-hit">Try again</button>
                    </div>
                  )}
                </div>
                  {wide && tab === 'home' && currentUser && (
                    <HomeRail
                      supabase={supabase}
                      userId={currentUser.id}
                      profile={drawerProfile}
                      isAdmin={Boolean(privacyProfile?.is_admin)}
                      blockedKey={(privacyProfile?.blocked_users || []).join(',')}
                      followStateFor={(authorId) => (followingUserIds.includes(authorId) ? 'following' : pendingFollowUserIds.includes(authorId) ? 'requested' : 'follow')}
                      onToggleFollow={(authorId) => void toggleFeedFollow(authorId)}
                      onHost={openCreateTrip}
                      refreshKey={networkRefreshKey}
                      onOpenProfileTab={() => setTab('profile')}
                      onVerify={() => setVerificationIntent('settings')}
                      onOpenTrip={openTrip}
                      onOpenTrips={() => openTripsView('mine')}
                      onOpenProfile={setSelectedProfileId}
                      onFindPeople={() => setConnectOpen(true)}
                    />
                  )}
                </div>
                </ErrorBoundary>
              </div>

              {/* New posts from others wait here; tapping glides to the top and loads them. */}
              {tab === 'home' && newPostsCount > 0 && (
                <div
                  className="pointer-events-none absolute inset-x-0 z-20 flex justify-center"
                  style={{ top: 'calc(max(calc(0.5rem + var(--cp-safe-top)), 12px) + 3.5rem)' }}
                >
                  <span className="pointer-events-auto"><NewPostsPill count={newPostsCount} onShow={() => void showNewPosts()} /></span>
                </div>
              )}

              {!wide && tab === 'home' && (
                <button
                  type="button"
                  ref={fabRef}
                  aria-label="New trip, Reel, post or story"
                  aria-haspopup="dialog"
                  data-fab-lift={fabLift || undefined}
                  onClick={() => setCreateChooserOpen(true)}
                  className="cp-fab absolute right-4 z-20 flex h-10 w-10 items-center justify-center rounded-xl transition-[translate,scale] duration-150 active:scale-90"
                  // 1rem above the 56px nav, matching the 1rem right inset.
                  style={{ bottom: 'calc(3.5rem + 1rem + var(--cp-safe-bottom))', translate: fabLift ? `0 -${fabLift}px` : undefined }}
                >
                  <Plus size={20} strokeWidth={2.5} color="#FFFFFF" aria-hidden />
                </button>
              )}

              {mountedTabs.reels && (
                <div data-stage="reels" className={tab === 'reels' ? 'h-full pb-[var(--cp-nav-h,calc(3.5rem+var(--cp-safe-bottom)))]' : 'hidden'}>
                  <ErrorBoundary>
                    <Suspense fallback={TAB_FALLBACK}>
                      <ReelsSection currentUser={currentUser} isActive={tab === 'reels' && !selectedProfileId && !locationSheet && !tripLinkCode} openStudioToken={reelStudioToken} openStudioAudio={reelStudioAudio} openCreatorStudioToken={creatorStudioToken} onOpenProfile={setSelectedProfileId} focusReelId={reelLinkTarget?.opened ? reelLinkTarget.id : ''} focusToken={reelLinkTarget?.opened ? reelLinkTarget.token : 0} focusComments={Boolean(reelLinkTarget?.opened && reelLinkTarget.comments)} focusCommentId={reelLinkTarget?.opened ? reelLinkTarget.commentId || '' : ''} onOpenTrip={openTrip} onExploreTrips={(destination) => openTripsView('explore', destination)} />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}

              {mountedTabs.message && (
                <div className={tab === 'message' ? `flex h-full flex-col ${chatFullScreen ? '' : 'pb-[var(--cp-nav-h,calc(3.5rem+var(--cp-safe-bottom)))]'}` : 'hidden'}>
                <ErrorBoundary>
                <div className="flex flex-col h-full">
                  {FEATURES.communities && (
                    <div className={chatFullScreen || (messageMode === 'community' && openCommunityId) ? 'hidden' : 'mx-4 mb-1 mt-1.5 grid grid-cols-2 rounded-full bg-white/[0.06] p-[3px]'}>
                      <button type="button" aria-pressed={messageMode === 'direct'} onClick={() => { setDirectMessageTargetId(''); setMessageMode('direct'); }} className={`h-8 rounded-full text-[13px] font-semibold transition-colors duration-150 ${messageMode === 'direct' ? 'bg-cp-ink text-cp-bg' : 'text-cp-sub'} cp-hit`}>Trip chats &amp; DMs</button>
                      <button type="button" aria-pressed={messageMode === 'community'} onClick={() => setMessageMode('community')} className={`h-8 rounded-full text-[13px] font-semibold transition-colors duration-150 ${messageMode === 'community' ? 'bg-cp-ink text-cp-bg' : 'text-cp-sub'} cp-hit`}>Community</button>
                    </div>
                  )}
                  {messageMode === 'direct' ? (
                        <div className="min-h-0 flex-1">
                          <Suspense fallback={TAB_FALLBACK}>
                            <MessagesSection
                              currentUser={currentUser}
                              supabase={supabase}
                              initialRecipientId={directMessageTargetId}
                              initialRecipientKey={directMessageKey}
                              initialGroupId={messageGroupTarget.id}
                              initialGroupKey={messageGroupTarget.key}
                              refreshToken={networkRefreshKey}
                              onToast={showToast}
                              onThreadOpenChange={handleThreadOpenChange}
                              onOpenTrip={openTrip}
                              onOpenProfile={setSelectedProfileId}
                              onActiveChatChange={setActiveChatKey}
                              unreadByChat={unreadByChat}
                              initialReadReceipts={privacyProfile ? privacyProfile.privacy_settings?.read_receipts !== false : null}
                              typingIndicator={privacyProfile?.privacy_settings?.typing_indicator !== false}
                              chatInbox={chatInbox}
                              onMarkChatRead={markChatRead}
                              onPrivacyUpdated={applyProfileRow}
                              onRequestsChange={reportInboxRequests}
                              isActive={tab === 'message'}
                            />
                          </Suspense>
                        </div>
                  ) : (
                    <Suspense fallback={TAB_FALLBACK}>
                      <CommunitiesSection
                        supabase={supabase}
                        currentUser={currentUser}
                        isVerified={privacyProfile?.is_verified === true}
                        typingIndicator={privacyProfile?.privacy_settings?.typing_indicator !== false}
                        chatInbox={chatInbox}
                        roomRequest={communityRoomRequest}
                        createRequest={communityCreateRequest}
                        onCreateRequestDone={clearCommunityCreateRequest}
                        onVerify={() => setVerificationIntent('settings')}
                        onRoomChange={handleCommunityRoomChange}
                        onToast={showToast}
                        onOpenTrip={openTrip}
                        onOpenGroup={openCommunityGroup}
                        onOpenProfile={setSelectedProfileId}
                        onMessageMember={openDirectMessage}
                        isActive={tab === 'message'}
                      />
                    </Suspense>
                  )}
                </div>
                </ErrorBoundary>
                </div>
              )}

              {mountedTabs.trips && (
                <div className={tab === 'trips' ? 'h-full pb-[var(--cp-nav-h,calc(3.5rem+var(--cp-safe-bottom)))]' : 'hidden'}>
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
                        viewRequest={tripsViewRequest}
                        focusTripRequest={tripFocusRequest}
                        onOpenVerification={(intent) => setVerificationIntent(intent || 'join')}
                        onOpenAdminReview={() => setAdminReviewOpen(true)}
                        safetySettings={safetySettings}
                        onOpenSafetySettings={() => setSettingsPage('safety')}
                        travelStyle={travelStyle}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}

              {mountedTabs.search && (
                <div data-stage="search" className={tab === 'search' ? 'h-full pb-[var(--cp-nav-h,calc(3.5rem+var(--cp-safe-bottom)))]' : 'hidden'}>
                  <ErrorBoundary>
                    <Suspense fallback={TAB_FALLBACK}>
                      <SearchSection
                        currentUser={currentUser}
                        supabase={supabase}
                        isActive={tab === 'search' && !selectedProfileId}
                        refreshToken={searchRefreshToken}
                        autoRefreshToken={networkRefreshKey}
                        followingUserIds={followingUserIds}
                        pendingFollowUserIds={pendingFollowUserIds}
                        onToggleFollow={toggleFollow}
                        onOpenProfile={setSelectedProfileId}
                        onOpenTrip={openTrip}
                        onOpenSaved={() => openProfileTarget('saved')}
                        onUseAudio={openReelWithAudio}
                        onCreateTrip={openCreateTrip}
                        tagRequest={searchTagRequest}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}

              {mountedTabs.profile && (
                <div data-stage="profile" className={tab === 'profile' ? 'native-scrollbar-hidden h-full overflow-y-auto overscroll-contain' : 'hidden'}>
                  <ErrorBoundary>
                    <Suspense fallback={TAB_FALLBACK}>
                      <ProfileSection
                        currentUser={currentUser}
                        viewerProfile={privacyProfile}
                        supabase={supabase}
                        onNavigate={setTab}
                        onCreate={() => setCreateChooserOpen(true)}
                        onMenu={() => setDrawerOpen(true)}
                        onCreatePost={openPostComposer}
                        onCreateReel={openReelStudio}
                        onOpenCreatorStudio={FEATURES.creatorMonetization ? openCreatorStudio : null}
                        onOpenEarnings={FEATURES.creatorMonetization ? () => setEarningsOpen(true) : null}
                        onCreateStory={() => storyFileRef.current?.click()}
                        onOpenOwnStory={() => { setTab('home'); openStoryGroup(naturalStoryGroups[0]); }}
                        onOpenPost={(postId) => setPostViewer({ id: postId, commentId: '', key: Date.now() })}
                        onOpenJourney={setJourneyTripId}
                        onOpenTrip={openTrip}
                        onOpenTrips={() => openTripsView('mine')}
                        onOpenProfile={setSelectedProfileId}
                        onCreateTrip={openCreateTrip}
                        onOpenSettings={setSettingsPage}
                        onVerify={() => setVerificationIntent('settings')}
                        openRequest={profileRequest}
                        onProfileUpdated={(updates) => setCurrentUser((user) => user ? {
                          ...user,
                          ...updates,
                          name: updates.full_name ?? updates.name ?? user.name
                        } : user)}
                        onPrivacyUpdated={applyProfileRow}
                        refreshToken={networkRefreshKey + profileRefreshBump}
                        isActive={tab === 'profile'}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}
            </main>

            {!wide && !chatFullScreen && (
            <nav ref={measureTabBar} aria-label="Main navigation" className="cp-glass-dock fixed bottom-0 left-0 right-0 z-50 grid grid-cols-5 overflow-hidden will-change-transform sm:absolute">
              {/* Icons only, 56px tall: the open tab is filled in the accent colour, the others are
                  outlines. Each button keeps its name for screen readers. */}
              {navItems.map(({ key, label, Icon, badge = 0, dot = false, badgeLabel }) => {
                const active = tab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    data-nav={key}
                    aria-label={badge && badgeLabel ? `${label}, ${badgeLabel(badge)}` : label}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => selectNavTab(key)}
                    className={`relative flex h-14 min-w-0 items-center justify-center transition-[color,scale] duration-150 active:scale-[0.88] ${active ? 'text-cp-link' : 'text-cp-ink-3 hover:text-cp-ink'}`}
                  >
                    <span className="relative">
                      <Icon size={25} strokeWidth={1.75} filled={active} />
                      {badge > 0 && (dot
                        ? <span aria-hidden="true" data-badge={key} className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#2563EB] ring-2 ring-cp-bg" />
                        : (
                          <span aria-hidden="true" data-badge={key} className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2563EB] px-1 text-[10px] font-bold leading-none tabular-nums text-white ring-2 ring-cp-bg">
                            {badge > 9 ? '9+' : badge}
                          </span>
                        ))}
                    </span>
                  </button>
                );
              })}
            </nav>
            )}
          </div>
        )}

        {mediaEditorMode && (
          <Suspense fallback={<div role="status" aria-label="Opening the editor" className={`cp-keep-dark ${APP_FRAME} z-[80] flex flex-col items-center justify-center gap-4 bg-black px-6`}><span className="cp-skeleton block aspect-[4/5] w-full max-w-[340px] rounded-2xl" /><span className="cp-skeleton block h-3 w-40 rounded-full" /></div>}>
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
          <div className="cp-fade-in absolute inset-0 z-[60] flex items-end bg-black/60" onClick={() => !postBusy && setPostComposerOpen(false)}>
            <section role="dialog" aria-modal="true" aria-label="Create a post" className="cp-sheet-up box-border max-h-[min(82dvh,82%)] w-full space-y-4 overflow-y-auto overflow-x-hidden overscroll-contain rounded-t-[20px] border-t border-white/[0.08] bg-cp-card p-5" style={{ paddingBottom: 'max(1.25rem, var(--cp-safe-bottom))' }} onClick={(event) => event.stopPropagation()}>
              {/* Sticks at the section's top edge (above its 1.25rem padding), so it never covers the photo picker. */}
              <header className="sticky top-[-1.25rem] z-10 -mx-5 -mt-5 flex items-center justify-between bg-cp-card px-5 pb-2 pt-5">
                <div aria-hidden className="pointer-events-none absolute left-1/2 top-2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-white/20" />
                <h2 className="m-0 text-lg font-bold text-white">{postQuote ? 'Quote' : 'New post'}</h2>
                <button aria-label="Close post composer" disabled={postBusy} onClick={() => setPostComposerOpen(false)} className="text-zinc-400"><X size={20} /></button>
              </header>
              {postQuote && (
                <div data-composer-quote className="relative">
                  <QuoteEmbed kind={postQuote.kind} original={postQuote.item} />
                  <button
                    type="button"
                    aria-label={`Remove the quoted ${postQuote.kind}`}
                    disabled={postBusy}
                    onClick={() => setPostQuote(null)}
                    className="absolute right-1.5 top-3.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white disabled:opacity-50 cp-hit"
                  >
                    <X size={14} aria-hidden />
                  </button>
                </div>
              )}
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
                <span className="text-xs text-cp-faint">{postPollOn || postQuote ? 'Optional · ' : ''}JPG, PNG, WebP or GIF · Up to 10 photos</span>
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
                        className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white disabled:opacity-50 cp-hit"
                      >
                        <X size={15} />
                      </button>
                      <span className="absolute inset-x-0 bottom-0 truncate bg-[linear-gradient(to_top,rgba(0,0,0,0.8),transparent)] px-2 pb-1.5 pt-4 text-[10px] text-white">{file.name}</span>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" disabled={!postFiles.length || postBusy} onClick={() => setMediaEditorMode('post')} className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 py-3 text-xs font-semibold text-zinc-100 disabled:opacity-40">
                <Music2 size={16} />{postMusic?.title ? `Edit · ${postMusic.title}` : 'Edit photos & add music'}
              </button>
              <MentionInput
                multiline
                userId={currentUser?.id || ''}
                value={postCaption}
                onChange={setPostCaption}
                maxLength={2200}
                aria-label={postPollOn ? 'Poll question' : 'Caption'}
                placeholder={postPollOn ? 'Ask your question. Use @ to mention someone.' : postQuote ? 'Add your thoughts. Use @ to mention someone.' : 'Write a caption. Use @ to mention someone.'}
                className="min-h-24 w-full resize-none rounded-xl border border-zinc-800 bg-cp-bg p-3 text-sm text-white placeholder:text-cp-faint outline-none focus:border-zinc-600"
              />
              {!postPollOn && <TopicPicker caption={postCaption} onCaption={setPostCaption} />}
              <PlaceInput value={postLocation} maxLength={120} onChange={setPostLocation} label="Place" placeholder="Where was this? e.g. Triund, Himachal" className="h-11 w-full rounded-xl border border-zinc-800 bg-cp-bg px-3 text-sm text-white placeholder:text-cp-faint outline-none focus:border-zinc-600" />
              <div className="grid grid-cols-2 gap-2">
                <button type="button" disabled={postBusy} onClick={() => setComposerPicker('tags')} className="flex h-11 min-w-0 items-center gap-2 rounded-xl border border-zinc-800 bg-cp-bg px-3 text-left text-xs font-semibold text-zinc-100 disabled:opacity-50">
                  <UserPlus size={16} aria-hidden className="shrink-0 text-cp-link" />
                  <span className="truncate">{postTags.length ? `${postTags.length} tagged` : 'Tag people'}</span>
                </button>
                <button type="button" disabled={postBusy} onClick={() => setComposerPicker('trip')} className="flex h-11 min-w-0 items-center gap-2 rounded-xl border border-zinc-800 bg-cp-bg px-3 text-left text-xs font-semibold text-zinc-100 disabled:opacity-50">
                  <Route size={16} aria-hidden className="shrink-0 text-cp-link" />
                  <span className="truncate">{postTrip ? postTrip.title || 'Trip linked' : 'Link a trip'}</span>
                </button>
              </div>
              {FEATURES.postExtras && (
                <>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={postPollOn}
                    disabled={postBusy}
                    onClick={() => { setPostPollOn((on) => !on); setPostError(''); }}
                    className="flex h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-zinc-800 bg-cp-bg px-3 text-left text-xs font-semibold text-zinc-100 disabled:opacity-50"
                  >
                    <ListChecks size={16} aria-hidden className="shrink-0 text-cp-link" />
                    <span className="min-w-0 flex-1 truncate">Add a poll</span>
                    <span aria-hidden className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${postPollOn ? 'bg-[#2563EB]' : 'bg-white/[0.14]'}`}>
                      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-[#FFFFFF] shadow transition-[left] ${postPollOn ? 'left-[18px]' : 'left-0.5'}`} />
                    </span>
                  </button>
                  {postPollOn && <PollEditor options={postPollOptions} onChange={setPostPollOptions} disabled={postBusy} />}
                </>
              )}
              {postError && <p role="alert" className="text-sm text-rose-300">{postError}</p>}
              <button disabled={postBusy} onClick={createPost} className="h-11 w-full rounded-xl bg-[#2563EB] text-sm font-bold text-white disabled:opacity-50">{postBusy ? 'Sharing…' : 'Share post'}</button>
              <button disabled={postBusy} onClick={() => { setPostComposerOpen(false); openCreateTrip(); }} className="w-full py-2 text-xs text-cp-faint">Planning a trip? Post it as a trip instead</button>
            </section>
          </div>
        )}

        {storyComposerOpen && (
          <div
            className="cp-fade-in absolute inset-0 z-[65] flex items-end bg-black/60"
            onClick={() => {
              if (!storyBusy) {
                setStoryComposerOpen(false);
                replaceStoryFiles([]);
                setStoryError('');
              }
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-label="Create a story"
              className="cp-sheet-up box-border max-h-[min(82dvh,82%)] w-full space-y-4 overflow-y-auto overflow-x-hidden overscroll-contain rounded-t-[20px] border-t border-white/[0.08] bg-cp-card p-5"
              style={{ paddingBottom: 'max(1.25rem, var(--cp-safe-bottom))' }}
              onClick={(event) => event.stopPropagation()}
            >
              <header className="sticky top-[-1.25rem] z-10 -mx-5 -mt-5 flex items-center justify-between bg-cp-card px-5 pb-2 pt-5">
                <div aria-hidden className="pointer-events-none absolute left-1/2 top-2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-white/20" />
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
                    className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white disabled:opacity-50 cp-hit"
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
                  <span className="text-xs text-cp-faint">JPG, PNG, WebP or GIF · Up to 10 MB</span>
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
            <section aria-label="Notifications" data-notifications-drawer="" className="ml-auto flex h-full w-[270px] max-w-[74%] flex-col overflow-hidden rounded-l-[24px] border-l border-zinc-800 bg-cp-card shadow-2xl" onClick={(event) => event.stopPropagation()}>
              <header className="safe-top-header flex items-center justify-between gap-2 border-b border-zinc-800 pb-3 pl-4 pr-1.5">
                <h2 className="m-0 min-w-0 truncate text-[17px] font-bold text-white">Notifications</h2>
                <div className="flex shrink-0 items-center gap-1">
                  {notificationGroups.length > 0 && notificationFilter === 'all' && (
                    <button
                      type="button"
                      onClick={() => void deleteNotifications([], { clearAll: true })}
                      className="rounded-full px-2.5 py-1.5 text-[13px] font-semibold text-cp-link-soft transition-colors hover:bg-white/[0.06] active:bg-white/[0.1] cp-hit"
                    >
                      Clear all
                    </button>
                  )}
                  <button type="button" aria-label="Close notifications" onClick={() => setNotificationOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-white/[0.06] active:bg-white/[0.1] cp-hit"><X size={20} /></button>
                </div>
              </header>
              <div role="group" aria-label="Filter notifications" data-notification-filters="" className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto px-3 py-2.5">
                {[['all', 'All'], ['trips', 'Trips & Requests'], ['safety', 'Safety & ID']].map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={notificationFilter === id} onClick={() => setNotificationFilter(id)} className={`cp-hit h-8 shrink-0 whitespace-nowrap rounded-full px-3 text-[12px] font-semibold ${notificationFilter === id ? 'bg-[#2563EB] text-white' : 'bg-cp-raised text-cp-ink-2'}`}>{label}</button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto">
                {notificationLoading && <SkeletonGroup label="Loading notifications"><ListRowSkeleton rows={5} /></SkeletonGroup>}
                {notificationError && <p role="alert" className="px-5 py-4 text-sm text-rose-300">{notificationError}</p>}
                {shownTripPendingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => { setNotificationOpen(false); openTripsView('requests'); }}
                    className="flex w-full items-center gap-3 border-b border-zinc-900 bg-[#2563EB]/[0.06] px-4 py-3 text-left"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/15 text-cp-link"><Users size={20} /></span>
                    <span className="min-w-0 flex-1 text-[13px] text-zinc-200">
                      <span className="font-bold text-white">{visibleTripPendingCount} trip join request{visibleTripPendingCount === 1 ? '' : 's'}</span> waiting for your answer.
                    </span>
                    <ChevronLeft size={16} className="rotate-180 text-cp-faint" />
                  </button>
                )}
                {!notificationLoading && !notificationError && shownNotificationGroups.length === 0 && shownFollowRequests.length === 0 && shownTripPendingCount === 0 && (
                  <NotificationQuickActions
                    filter={notificationFilter}
                    verified={privacyProfile?.is_verified === true}
                    onExplore={() => { setNotificationOpen(false); openTripsView('explore'); }}
                    onVerify={() => { setNotificationOpen(false); setVerificationIntent('settings'); }}
                    onAlerts={() => { setNotificationOpen(false); openSettingsFromDrawer('notifications'); }}
                  />
                )}
                {shownFollowRequests.map((request) => (
                  <div key={`follow-${request.follower_id}`} data-follow-request="" className="flex items-start gap-3 border-b border-zinc-900 px-4 py-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-sm font-bold text-white">
                      <AvatarImage src={request.profile?.avatar_url} initial={(request.profile?.username || 'M').slice(0, 1).toUpperCase()} />
                    </span>
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-[13px] text-zinc-200"><span className="font-bold text-white">{request.profile?.username || request.profile?.full_name || 'Member'}</span> requested to follow you.</p>
                      <time className="text-[10px] text-cp-faint">{formatRelativeTimestamp(request.created_at)}</time>
                      <div className="mt-2 flex gap-2">
                        <button disabled={followRequestBusyId === request.follower_id} onClick={() => void respondToFollowRequest(request, true)} className="flex-1 rounded-lg bg-sky-500 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Approve</button>
                        <button disabled={followRequestBusyId === request.follower_id} onClick={() => void respondToFollowRequest(request, false)} className="flex-1 rounded-lg border border-zinc-700 py-1.5 text-xs font-semibold disabled:opacity-50">Decline</button>
                      </div>
                    </div>
                  </div>
                ))}
                {!notificationLoading && shownNotificationGroups.map((group) => {
                  const notification = group.latest;
                  const isTrip = TRIP_NOTIFICATION_TYPES.has(notification.type);
                  const isVerification = VERIFICATION_NOTIFICATION_TYPES.has(notification.type);
                  const ReelBadge = ACTIVITY_BADGE_ICONS[notification.type];
                  const text = groupText(group);
                  const avatar = (
                    <span className="relative h-11 w-11 shrink-0">
                      {isVerification ? (
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#2563EB] text-white"><ShieldCheck size={20} /></span>
                      ) : (
                        <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-sm font-bold text-white">
                          <AvatarImage src={notification.actor_avatar} initial={(notification.actor_username || 'M').slice(0, 1).toUpperCase()} />
                        </span>
                      )}
                      {isTrip && (
                        <span aria-hidden className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-cp-card bg-[#2563EB] text-cp-card">
                          {notification.type === 'trip_request_declined' ? <X size={10} strokeWidth={3} /> : notification.type === 'trip_request_accepted' ? <Check size={10} strokeWidth={3} /> : <Users size={10} strokeWidth={2.5} />}
                        </span>
                      )}
                      {ReelBadge && (
                        <span aria-hidden className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-cp-card bg-[#2563EB] text-white">
                          <ReelBadge size={10} strokeWidth={2.5} />
                        </span>
                      )}
                    </span>
                  );
                  const who = isTrip || isVerification ? '' : `${notification.actor_username} `;
                  return (
                    <div key={group.id} data-notification-row className={`flex items-center border-b border-zinc-900 ${group.unread ? 'bg-white/[0.035]' : ''}`}>
                      <button
                        type="button"
                        data-notification-type={notification.type}
                        onClick={() => {
                          if (group.unread) void markNotificationsRead(group.ids);
                          openNotificationTarget(notification);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 text-left transition-colors hover:bg-white/[0.04]"
                      >
                        {avatar}
                        <p className="min-w-0 flex-1 text-[13px] leading-snug text-zinc-200">
                          {/* Trip notifications already name who they are about. */}
                          {!isTrip && !isVerification && <><span className="font-bold text-white">{notification.actor_username}</span>{' '}</>}
                          {text}
                          <time className="ml-2 whitespace-nowrap text-[10px] text-cp-faint">{formatRelativeTimestamp(notification.created_at)}</time>
                          {notification.type === 'trip_request' && <span className="mt-1 block text-xs font-semibold text-cp-link-soft">Review request</span>}
                        </p>
                        {group.unread && <span aria-label="Unread" className={`h-2 w-2 shrink-0 rounded-full ${isTrip ? 'bg-[#2563EB]' : 'bg-sky-400'}`} />}
                      </button>
                      {/* A sibling of the row's button, so removing never opens the notification. */}
                      <button
                        type="button"
                        aria-label={`Remove notification: ${who}${text}`}
                        data-notification-remove
                        onClick={() => void deleteNotifications(group.ids)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#6B7280] transition-colors hover:bg-white/[0.06] hover:text-zinc-200 active:bg-white/[0.1]"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {selectedProfileId && (
          <div className="cp-page fixed inset-0 z-[90] bg-black">
            <Suspense fallback={TAB_FALLBACK}>
              <PublicProfileSection
                key={selectedProfileId}
                profileId={selectedProfileId}
                currentUser={currentUser}
                viewerProfile={privacyProfile}
                supabase={supabase}
                onClose={() => setSelectedProfileId('')}
                onMessage={openDirectMessage}
                onOpenTrip={openTrip}
                onOpenProfile={setSelectedProfileId}
                onPrivacyUpdated={applyProfileRow}
                onOpenPost={(postId) => setPostViewer({ id: postId, commentId: '', key: Date.now() })}
              />
            </Suspense>
          </div>
        )}

        {activeStory && (
          <div className="cp-page-narrow cp-keep-dark absolute inset-0 z-[80] flex flex-col bg-black">
            <div className="absolute inset-0 overflow-hidden">
              {/* The whole photo or video is shown, over a soft blurred copy of a photo. */}
              {activeStory.image && (activeStory.media_edits?.shared_media_type === 'video'
                ? <video src={activeStory.image} autoPlay playsInline muted data-story-media="video" className="h-full w-full object-contain" />
                : (
                  <>
                    <img src={activeStory.image} alt="" aria-hidden="true" decoding="async" data-story-ambient className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-2xl" />
                    <img src={activeStory.image} alt="" decoding="async" data-story-media="image" className="relative h-full w-full object-contain" />
                  </>
                ))}
              <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,0.6),transparent,rgba(0,0,0,0.65))]" />
            </div>
            <div className="relative z-10 flex h-full flex-col px-3 pb-5 pt-4" style={{ paddingTop: 'max(1rem, var(--cp-safe-top))', paddingBottom: 'max(1.25rem, var(--cp-safe-bottom))' }}>
              {/* One bar per story of this person. */}
              <div className="flex gap-1">
                {activeStoryGroup.map((story) => (
                  <span key={story.id} className="h-[2px] flex-1 overflow-hidden rounded-full bg-white/40">
                    <span
                      key={story.storyId === activeStory.storyId ? `run-${storyRestartKey}` : 'still'}
                      className={`block h-full bg-white ${story.position < activeStory.position ? 'w-full' : story.position === activeStory.position ? 'story-progress-current' : 'w-0'}`}
                      data-story-progress={story.position === activeStory.position ? (storyPaused ? 'paused' : 'running') : undefined}
                      style={story.position === activeStory.position
                        ? { animationDuration: `${storyDurationMs(story)}ms`, animationPlayState: storyPaused ? 'paused' : 'running' }
                        : undefined}
                    />
                  </span>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-sm font-bold text-white">
                    <AvatarImage src={activeStory.avatar_url} initial={(activeStory.username || 'M').slice(0, 1).toUpperCase()} />
                  </span>
                  <span className="text-sm font-bold text-white">{activeStory.isOwn ? 'Your story' : activeStory.username}</span>
                  {activeStory.created_at && <time dateTime={activeStory.created_at} className="text-xs text-white/70">{timeAgo(activeStory.created_at)}</time>}
                </div>
                <button aria-label="Close story" onClick={() => showStory(null)} className="cp-hit p-1 text-white"><X size={24} /></button>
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
              {/* Tap the left third for the story before, the rest for the next; hold to pause.
                  With the emoji drawer open, a tap on the story only closes the drawer. */}
              <div
                className="flex-1 select-none [-webkit-touch-callout:none]"
                data-story-tap
                onPointerDown={storyEmojiOpen ? undefined : () => {
                  storyTapClosesKeyboardRef.current = document.activeElement === storyReplyInputRef.current;
                  startStoryHold();
                }}
                onPointerUp={storyEmojiOpen ? undefined : releaseStoryHold}
                onPointerCancel={storyEmojiOpen ? undefined : releaseStoryHold}
                onPointerLeave={storyEmojiOpen ? undefined : releaseStoryHold}
                onContextMenu={(event) => event.preventDefault()}
                onClick={storyEmojiOpen ? () => setStoryEmojiFor('') : tapStory}
              />
              {activeStory.isOwn ? (
                <div className="flex items-center">
                  <button type="button" onClick={() => setStoryViewersOpen(true)} className="flex h-11 items-center gap-2 rounded-full border border-white/60 bg-black/20 px-4 text-sm font-semibold text-white">
                    <Eye size={18} aria-hidden />Viewers
                  </button>
                </div>
              ) : (
              <>
              {storyEmojiOpen && (
                <Suspense fallback={<div aria-hidden="true" className="mb-2 h-[min(318px,46dvh)] rounded-2xl border border-white/[0.12] bg-zinc-950/95" />}>
                  <StoryEmojiDrawer
                    key={activeStory.storyId}
                    initialMode={storyReply.trim() ? 'insert' : 'react'}
                    busy={storyReplyBusy}
                    onReact={(emoji) => { setStoryEmojiFor(''); void sendStoryReply(emoji); }}
                    onInsert={insertStoryEmoji}
                    onClose={() => setStoryEmojiFor('')}
                  />
                </Suspense>
              )}
              <div role="group" aria-label="Quick reactions" className="mb-2 flex justify-center gap-2">
                {STORY_REACTIONS.map((emoji) => {
                  const pops = storyReactionPop.id === activeStory.storyId && storyReactionPop.emoji === emoji;
                  return (
                    <button
                      key={emoji}
                      type="button"
                      data-story-reaction={emoji}
                      aria-label={`React ${emoji}`}
                      disabled={storyReplyBusy}
                      onClick={() => void sendStoryReply(emoji)}
                      className="flex h-10 w-12 items-center justify-center rounded-full border border-white/25 bg-black/30 text-xl transition-transform duration-150 active:scale-90 disabled:opacity-60 cp-hit"
                    >
                      <span key={pops ? storyReactionPop.n : 'still'} className={pops ? 'cp-heart-tap' : undefined}>{emoji}</span>
                    </button>
                  );
                })}
              </div>
              <form onSubmit={(event) => { event.preventDefault(); void sendStoryReply(); }} className="flex items-center gap-1.5">
                <input
                  ref={attachStoryReplyInput}
                  value={storyReply}
                  maxLength={500}
                  onChange={(event) => setStoryReply(event.target.value)}
                  onFocus={() => setStoryReplyFocused(true)}
                  onBlur={() => setStoryReplyFocused(false)}
                  placeholder={`Reply to ${activeStory.username}…`}
                  aria-label={activeStory.isOwn ? 'Reply to story' : `Reply to ${activeStory.username}'s story`}
                  enterKeyHint="send"
                  disabled={activeStory.isOwn}
                  className="h-11 min-w-0 flex-1 rounded-full border border-white/60 bg-black/20 px-4 text-sm text-white placeholder:text-white/80 outline-none disabled:opacity-50"
                />
                <button
                  type="button"
                  data-story-emoji-button=""
                  aria-label={storyEmojiOpen ? 'Hide emoji' : 'Choose an emoji'}
                  aria-expanded={storyEmojiOpen}
                  onClick={() => {
                    storyReplyInputRef.current?.blur();
                    setStoryEmojiFor(storyEmojiOpen ? '' : activeStory.storyId);
                  }}
                  className={`flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-[23px] leading-none transition-transform duration-150 active:scale-90 ${storyEmojiOpen ? 'bg-white/15' : ''}`}
                >
                  <span aria-hidden="true">😊</span>
                </button>
                {!activeStory.isOwn && (() => {
                  const liked = likedStoryIds.includes(activeStory.storyId);
                  const pops = liked && storyLikePop.id === activeStory.storyId;
                  return (
                    <button
                      type="button"
                      data-story-like
                      aria-label={liked ? 'Unlike story' : 'Like story'}
                      aria-pressed={liked}
                      onClick={toggleStoryLike}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform duration-150 active:scale-90 ${liked ? 'text-rose-500' : 'text-white'}`}
                    >
                      <Heart key={pops ? storyLikePop.n : 'still'} size={26} strokeWidth={1.9} fill={liked ? 'currentColor' : 'none'} className={pops ? 'cp-heart-tap' : undefined} />
                    </button>
                  );
                })()}
                <button aria-label="Send story reply" type="submit" disabled={storyReplyBusy || activeStory.isOwn || !storyReply.trim()} className="flex h-11 w-9 shrink-0 items-center justify-center text-white disabled:opacity-40"><Send size={21} /></button>
              </form>
              </>
              )}
            </div>
            {storyViewersOpen && activeStory.isOwn && (
              <Suspense fallback={null}>
                <StoryViewersSheet
                  supabase={supabase}
                  story={activeStory}
                  onOpenProfile={(personId) => { setStoryViewersOpen(false); showStory(null); setSelectedProfileId(personId); }}
                  onDelete={deleteStory}
                  onClose={() => setStoryViewersOpen(false)}
                />
              </Suspense>
            )}
          </div>
        )}

        {commentPost && commentKind === 'post' && (
          <Suspense fallback={null}>
            <PostCommentsSheet
              key={commentPost.id}
              post={commentPost}
              supabase={supabase}
              currentUser={currentUser}
              focusCommentId={commentFocusId}
              onCountChange={changeCommentCount}
              onOpenProfile={(personId) => { closeComments(); setSelectedProfileId(personId); }}
              onClose={closeComments}
            />
          </Suspense>
        )}
        {commentPost && commentKind === 'reel' && (
          <Suspense fallback={null}>
            <ReelCommentsSheet
              key={commentPost.id}
              reel={commentPost}
              userId={currentUser?.id || ''}
              fallbackUsername={currentUser?.username || ''}
              focusCommentId={commentFocusId}
              onCountChange={changeCommentCount}
              onOpenProfile={(personId) => { closeComments(); setSelectedProfileId(personId); }}
              onClose={closeComments}
            />
          </Suspense>
        )}

        {(sharePost || shareReel) && (
          <div className="cp-fade-in absolute inset-0 z-[75] flex items-end bg-black/60" onClick={() => { setSharePostId(null); setShareReel(null); }}>
            <section role="dialog" aria-modal="true" aria-label={shareReel ? 'Share Reel' : 'Share post'} className="cp-sheet-up box-border flex max-h-[min(82dvh,82%)] w-full flex-col overflow-hidden rounded-t-[20px] border-t border-white/[0.08] bg-cp-card pb-4" style={{ paddingBottom: 'max(1rem, var(--cp-safe-bottom))' }} onClick={(event) => event.stopPropagation()}>
              <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-white/20" />
              <header className="flex items-center justify-between px-4 pb-1 pt-3">
                <h2 className="m-0 text-lg font-bold text-cp-ink">{shareReel ? 'Share Reel' : 'Share post'}</h2>
                <button aria-label="Close share sheet" onClick={() => { setSharePostId(null); setShareReel(null); }} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition active:scale-90 cp-hit"><X size={18} /></button>
              </header>
              <p className="px-4 pb-3 text-xs text-cp-sub">Send it to a pal, a group or a community, or share it outside Caspian.</p>
              <label className="cp-input mx-4 mb-3 flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-cp-faint">
                <Search size={16} aria-hidden />
                <input value={shareSearch} onChange={(event) => setShareSearch(event.target.value)} placeholder="Search pals and groups" aria-label="Search share contacts" className="min-w-0 flex-1 bg-transparent text-sm text-cp-ink outline-none placeholder:text-cp-faint" />
                {shareSearch && <button type="button" aria-label="Clear search" onClick={() => setShareSearch('')} className="text-cp-faint"><X size={15} /></button>}
              </label>
              <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-4 pb-3">
                {shareLoading && <SkeletonGroup label="Loading recent chats"><ListRowSkeleton rows={4} /></SkeletonGroup>}
                {!shareLoading && matchingShareProfiles.length === 0 && (
                  <p className="py-8 text-center text-sm text-cp-faint">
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
                {!shareLoading && matchingShareGroups.length > 0 && (
                  <>
                    <h3 className="mb-3 mt-5 text-xs font-semibold text-zinc-400">Groups &amp; Communities</h3>
                    <div className="grid grid-cols-3 gap-x-3 gap-y-4">{matchingShareGroups.map(renderShareGroup)}</div>
                  </>
                )}
              </div>
              {shareSending && <p className="px-4 text-xs text-cp-faint">Sending…</p>}
              <div className="native-scrollbar-hidden flex shrink-0 justify-between gap-3 overflow-x-auto border-t border-white/[0.08] px-4 pt-3">
                {[
                  ['story', Plus, shareActionBusy === 'story' ? 'Adding…' : 'Add to story', Boolean(shareActionBusy)],
                  ['share', Share2, 'Share', false],
                  ['copy', shareCopied ? Check : Link2, shareCopied ? 'Copied' : 'Copy link', false],
                  ['download', Download, shareActionBusy === 'download' ? 'Saving…' : 'Download', Boolean(shareActionBusy)]
                ].map(([key, Icon, label, disabled]) => (
                  <button key={key} type="button" disabled={disabled} onClick={() => void runShareAction(key)} className="w-[64px] shrink-0 text-center disabled:opacity-50">
                    <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#2563EB]/15 text-cp-link ring-1 ring-[#2563EB]/30"><Icon size={20} aria-hidden /></span>
                    <span className="mt-1 block text-[10px] text-cp-sub">{label}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* A post full screen (notifications, links, tagged posts), above profiles. */}
        {postViewer && screen === 'dashboard' && currentUser && (
          <Suspense fallback={null}>
            <PostViewer
              key={postViewer.key}
              post={viewerPost}
              postId={postViewer.id}
              focusCommentId={postViewer.commentId || ''}
              openComments={Boolean(postViewer.comments)}
              supabase={supabase}
              currentUser={currentUser}
              isActive={!editingPost && !reportTarget && !locationSheet}
              layer="z-[93]"
              followStateFor={(authorId) => (followingUserIds.includes(authorId) ? 'following' : pendingFollowUserIds.includes(authorId) ? 'requested' : 'follow')}
              followBusyFor={(authorId) => feedFollowBusyIds.has(authorId)}
              onToggleFollow={toggleFeedFollow}
              onOpenProfile={(personId) => { setPostViewer(null); setSelectedProfileId(personId); }}
              onOpenTag={openTag}
              onOpenTrip={(tripId) => { setPostViewer(null); openTrip(tripId); }}
              onOpenPost={(postId) => setPostViewer({ id: postId, commentId: '', key: Date.now() })}
              onPostChanged={applyPostChange}
              onClose={() => setPostViewer(null)}
            />
          </Suspense>
        )}

        {/* The place sheet (z-95): over the post viewer, under in-app directions (z-96). */}
        {tripLinkCode && screen === 'dashboard' && currentUser && (
          <div className="cp-page absolute inset-0 z-[90]">
            <TripLinkCard
              key={tripLinkCode}
              supabase={supabase}
              code={tripLinkCode}
              signedIn
              busy={tripLinkBusy}
              onJoin={() => void joinFromTripLink()}
              onClose={closeTripLink}
            />
          </div>
        )}

        {locationSheet && screen === 'dashboard' && currentUser && (
          <Suspense fallback={null}>
            <InAppLocationSheet
              key={locationSheet.key}
              place={locationSheet}
              supabase={supabase}
              onClose={() => setLocationSheet(null)}
              onOpenTrip={(tripId) => { setLocationSheet(null); setPostViewer(null); openTrip(tripId); }}
              onOpenPost={(postId) => { setLocationSheet(null); setPostViewer({ id: postId, commentId: '', key: Date.now() }); }}
              onSeeAll={(name) => { setLocationSheet(null); openPlaceInSearch(name); }}
            />
          </Suspense>
        )}

        {insightsPostId && currentUser && (
          // Above the post viewer (z-93), which opens it too.
          <div className="relative z-[94]">
            <Suspense fallback={null}>
              <PostInsightsSheet
                supabase={supabase}
                postId={insightsPostId}
                onOpenProfile={(personId) => { setInsightsPostId(''); setPostViewer(null); setSelectedProfileId(personId); }}
                onClose={() => setInsightsPostId('')}
              />
            </Suspense>
          </div>
        )}

        {editingPost && (
          <Suspense fallback={null}>
            <EditPostSheet post={editingPost} userId={currentUser?.id || ''} onSaved={postEdited} onClose={() => setEditingPost(null)} />
          </Suspense>
        )}

        {repostChoice && (
          <RepostChoiceSheet
            item={repostChoice}
            reposted={repostedPostIds.includes(repostChoice.id)}
            onRepost={() => {
              const postId = repostChoice.id;
              setRepostChoice(null);
              void togglePostRepost(postId);
            }}
            onQuote={() => quoteItem('post', repostChoice)}
            onClose={() => setRepostChoice(null)}
          />
        )}

        {reportTarget && (
          <Suspense fallback={null}>
            <ReportSheet
              supabase={supabase}
              currentUser={currentUser}
              postId={reportTarget.kind === 'post' ? reportTarget.id : ''}
              reelId={reportTarget.kind === 'reel' ? reportTarget.id : ''}
              subject={reportTarget.kind === 'reel' ? 'Reel' : 'post'}
              onClose={() => setReportTarget(null)}
            />
          </Suspense>
        )}

        {postComposerOpen && composerPicker === 'tags' && (
          <Suspense fallback={null}>
            <TagPeopleSheet userId={currentUser?.id || ''} selected={postTags} onChange={setPostTags} onClose={() => setComposerPicker('')} />
          </Suspense>
        )}
        {postComposerOpen && composerPicker === 'trip' && (
          <Suspense fallback={null}>
            <TripLinkSheet userId={currentUser?.id || ''} value={postTrip?.id || ''} onPick={setPostTrip} onClose={() => setComposerPicker('')} />
          </Suspense>
        )}

        {/* CREATE (+) CHOOSER */}
        {createChooserOpen && (
          <div className="cp-fade-in absolute inset-0 z-[60] flex items-end bg-black/60" onClick={() => setCreateChooserOpen(false)}>
            <section
              role="dialog"
              aria-modal="true"
              aria-label="Create"
              className="cp-sheet-up box-border max-h-[min(82dvh,82%)] w-full space-y-2 overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-white/[0.08] bg-cp-card p-5 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
              style={{ paddingBottom: 'max(1.25rem, var(--cp-safe-bottom))' }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-white/20" />
              <header className="mb-1 flex items-center justify-between">
                <h2 className="m-0 text-lg font-bold text-cp-ink">Create</h2>
                <button type="button" aria-label="Close" onClick={() => setCreateChooserOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition hover:text-cp-ink active:scale-90 cp-hit"><X size={17} /></button>
              </header>
              {[
                [Route, 'Host a trip', 'Add your dates and budget, and see who wants to come along', openCreateTrip, true],
                [ReelsIcon, 'Post a Reel', 'A short clip of the place, the stay or the food', openReelStudio, false],
                [ImagePlus, 'Share a post', 'Photos from your trip, with a caption', () => { setCreateChooserOpen(false); openPostComposer(); }, false],
                [CircleFadingPlus, 'Add a story', 'Share a 24-hour moment from your day', 'story', false]
              ].map(([Icon, title, description, action, primary]) => (
                <button
                  key={title}
                  type="button"
                  onClick={() => (action === 'story' ? openStoryFromCreate() : action())}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.99] ${primary ? 'border-[#2563EB]/50 bg-[#2563EB]/10' : 'border-white/[0.08] bg-cp-card'}`}
                >
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${primary ? 'bg-[#2563EB] text-white' : 'bg-cp-raised text-cp-ink'}`}><Icon size={21} aria-hidden /></span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-cp-ink">{title}</span>
                    <span className="block text-xs text-cp-sub">{description}</span>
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
              tripDefaults={privacyProfile?.privacy_settings?.trip_defaults || null}
              onClose={() => setCreateTripOpen(false)}
              onCreated={() => {
                setTripsReloadKey((key) => key + 1);
                setTab('trips');
              }}
              onOpenTracker={(tripId) => setJourneyTripId(tripId)}
              onNeedVerification={() => setVerificationIntent('host')}
            />
          </Suspense>
        )}

        {verificationIntent && currentUser && (
          // Above the drawer screens (Help and safety opens it too).
          <div className="relative z-[91]">
          <Suspense fallback={null}>
            <VerificationSheet
              supabase={supabase}
              userId={currentUser.id}
              intent={verificationIntent}
              onClose={() => setVerificationIntent('')}
              onVerified={() => markVerified(true)}
              onOpenLegal={openLegal}
              onContinue={() => {
                const intent = verificationIntent;
                setVerificationIntent('');
                if (intent === 'host') setCreateTripOpen(true);
              }}
            />
          </Suspense>
          </div>
        )}

        {adminReviewOpen && currentUser && (
          <Suspense fallback={null}>
            <AdminReviewScreen
              supabase={supabase}
              onClose={() => setAdminReviewOpen(false)}
              onOpenProfile={(id) => { setAdminReviewOpen(false); setSettingsPage(''); setSelectedProfileId(id); }}
            />
          </Suspense>
        )}

        {journeyTripId && currentUser && (
          <Suspense fallback={<SkeletonGroup label="Loading journey" className="cp-page absolute inset-0 z-[88] bg-cp-bg px-4 pt-24"><TripCardSkeleton /></SkeletonGroup>}>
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

        {screen === 'dashboard' && currentUser && (
          <SideDrawer
            open={drawerOpen}
            supabase={supabase}
            currentUser={currentUser}
            profile={drawerProfile}
            refreshKey={drawerRefreshKey}
            onClose={closeDrawer}
            onOpenProfileCounter={onDrawerProfileCounter}
            onSelect={onDrawerSelect}
            onLogout={onDrawerLogout}
            onToast={showToast}
          />
        )}

        {connectOpen && currentUser && (
          <div className="cp-page absolute inset-0 z-[87] bg-cp-bg">
            <Suspense fallback={TAB_FALLBACK}>
              <ConnectScreen
                supabase={supabase}
                currentUser={currentUser}
                viewerProfile={privacyProfile}
                username={privacyProfile?.username || travellerProfile?.username || ''}
                avatarUrl={resolvedAvatarUrl}
                followingUserIds={followingUserIds}
                pendingFollowUserIds={pendingFollowUserIds}
                onlineUserIds={visibleOnlineUserIds}
                onToggleFollow={toggleFollow}
                followRequests={incomingFollowRequests}
                requestBusyId={followRequestBusyId}
                onRespondRequest={respondToFollowRequest}
                onOpenProfile={setSelectedProfileId}
                onMessage={openDirectMessage}
                onCompose={() => openDirectMessage('')}
                onClose={() => setConnectOpen(false)}
                refreshToken={networkRefreshKey}
              />
            </Suspense>
          </div>
        )}

        {menuHub && currentUser && (
          // Before the screens it opens (Support, the Help and Safety centres), so they sit on top.
          <MenuHub hub={menuHub} onClose={() => setMenuHub('')} onSelect={handleDrawerSelect} />
        )}

        {companionsOpen && currentUser && (
          <Suspense fallback={<div className="cp-page absolute inset-0 z-[87] bg-cp-bg" />}>
            <CompanionsScreen
              supabase={supabase}
              currentUser={currentUser}
              blockedIds={privacyProfile?.blocked_users || EMPTY_IDS}
              onClose={() => setCompanionsOpen(false)}
              onOpenProfile={setSelectedProfileId}
              onMessage={openDirectMessage}
              onExplore={() => openTripsView('explore')}
              onOpenTrip={openTrip}
            />
          </Suspense>
        )}

        {savedOpen && currentUser && (
          <Suspense fallback={<div className="cp-page absolute inset-0 z-[87] bg-cp-bg" />}>
            <SavedHub
              supabase={supabase}
              currentUser={currentUser}
              onClose={() => setSavedOpen(false)}
              onOpenPost={(postId) => setPostViewer({ id: postId, commentId: '', key: Date.now() })}
              onOpenTrip={openTrip}
              onOpenProfile={setSelectedProfileId}
              onBrowseTag={openTag}
              onExplore={() => openTripsView('explore')}
            />
          </Suspense>
        )}

        {earningsOpen && currentUser && (
          <Suspense fallback={<div className="cp-page absolute inset-0 z-[87] bg-cp-bg" />}>
            <CreatorStudioSheet
              supabase={supabase}
              isVerified={drawerVerified}
              onClose={() => setEarningsOpen(false)}
              onOpenReelStats={openCreatorStudio}
              onCreateReel={() => { setEarningsOpen(false); openReelStudio(); }}
              onVerify={() => setVerificationIntent('settings')}
              onOpenLegal={openLegal}
              onToast={showToast}
            />
          </Suspense>
        )}

        {settingsPage && currentUser && (
          <Suspense fallback={<div className="cp-page absolute inset-0 z-[87] bg-cp-bg" />}>
            <SettingsScreen
              key={`${currentUser.id}:${settingsMount}`}
              supabase={supabase}
              currentUser={currentUser}
              profile={privacyProfile}
              initialPage={settingsPage}
              flat={settingsFlat}
              chatInbox={chatInbox}
              covered={Boolean(infoPage) || preferencesOpen || Boolean(legalView) || supportOpen || adminReviewOpen}
              onClose={closeSettings}
              onToast={showToast}
              onProfileUpdated={applySettingsProfileRow}
              onIdentityUpdated={updateIdentityFromSettings}
              onSafetyChanged={refreshSafetyState}
              onSocialChanged={refreshSocialFromSettings}
              onChatDataCleared={announceChatLocalReset}
              onOpenInfoPage={openInfoFromSettings}
              onOpenLegal={openLegal}
              onOpenSupport={openSupportFromSettings}
              onOpenPreferences={openPreferences}
              onOpenProfilePanel={openProfilePanelFromSettings}
              onLogout={logoutFromSettings}
              isAdmin={Boolean(travellerProfile?.is_admin)}
              onOpenAdminReview={() => setAdminReviewOpen(true)}
              onVerified={() => markVerified(true)}
            />
          </Suspense>
        )}

        {supportOpen && currentUser && (
          // After Settings (which opens it too) and before Help and Contact, which open from it.
          <Suspense fallback={<div className="cp-page absolute inset-0 z-[87] bg-cp-bg" />}>
            <SupportFeedbackScreen
              supabase={supabase}
              currentUser={currentUser}
              isAdmin={Boolean(travellerProfile?.is_admin)}
              screenContext={supportFrom}
              focusSection={supportFocus}
              onClose={() => setSupportOpen(false)}
              onVerify={() => setVerificationIntent('settings')}
              onOpenInfoPage={(page) => { setInfoTopic(''); setInfoPage(page); }}
              onOpenSettingsPage={openSettingsFromSupport}
              onOpenLegal={openLegal}
            />
          </Suspense>
        )}

        {infoPage && currentUser && (
          <Suspense fallback={<div className="cp-page absolute inset-0 z-[87] bg-cp-bg" />}>
            <InfoScreen
              key={infoPage}
              page={infoPage}
              supabase={supabase}
              currentUser={currentUser}
              initialTopic={infoTopic}
              onClose={() => { setInfoPage(''); setInfoTopic(''); }}
              onOpenPage={(page) => { setInfoTopic(''); setInfoPage(page); }}
              onOpenSettingsPage={openSettingsFromHelp}
              onVerify={() => setVerificationIntent('settings')}
              onOpenLegal={openLegal}
            />
          </Suspense>
        )}

        {preferencesOpen && currentUser && (
          // Above Settings and privacy, which opens it too. A full-screen box: the screen inside fills it.
          <div className="cp-page absolute inset-0 z-[90]">
          <Suspense fallback={null}>
            <TravelPreferencesScreen
              supabase={supabase}
              currentUser={currentUser}
              onClose={() => setPreferencesOpen(false)}
              onSaved={(profile, { quiet = false } = {}) => {
                applyProfileRow(profile);
                setProfileRefreshBump((value) => value + 1);
                if (!quiet) showToast('Travel preferences saved.');
              }}
            />
          </Suspense>
          </div>
        )}

        {legalView && (
          // Terms, Privacy and Other legal open here from sign-in, the drawer, Settings, Help, About and
          // the ID check, above all of them, so nobody leaves the app to read them.
          <div className="cp-page absolute inset-0 z-[92]">
          <Suspense fallback={<div className="absolute inset-0 bg-cp-bg" />}>
            <LegalReaderScreen
              key={legalView.doc}
              doc={legalView.doc}
              section={legalView.section}
              onClose={closeLegal}
              onSwitchDoc={switchLegalDoc}
            />
          </Suspense>
          </div>
        )}

        {screen === 'dashboard' && currentUser && (
          // Once per sign-in: a deactivated account comes back; one waiting for deletion asks first.
          <AccountLifecycleGate key={currentUser.id} supabase={supabase} userId={currentUser.id} onLogout={logout} onToast={showToast} />
        )}

        {screen === 'dashboard' && onboardingProfile && currentUser && (
          <Suspense fallback={<div className="cp-page absolute inset-0 z-[95] bg-cp-bg" />}>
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