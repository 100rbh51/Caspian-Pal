import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Ban, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, ExternalLink, Flag, Grid3X3, Heart,
  Layers3, Lock, Luggage, MapPin, MessageCircle, MoreHorizontal, Play, SquareUser, UserPlus, Users, Wallet, X
} from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import ReelsIcon from './ReelsIcon';
import { supabase as defaultSupabase } from './supabase';
import { TRIP_COLUMNS, formatDateRange, isMissingSchemaError, perPersonLabel, seatsLabel, spotsLeft, todayIST, tripTiming, tripTitleOf } from './tripUtils';
import {
  BlockConfirm, EmptyState, GridSkeleton, ListRowSkeleton, ProfileSkeleton, RatingSummary, Sheet, Skeleton, SkeletonGroup, StatusPill,
  TagList, TravellerAvatar, VerifiedBadge
} from './travelUi';
import { setAccountBlocked } from './blockActions';
import { mergeClasses, ui } from './travelTheme';
import { messageAllowed } from './discoverApi';
import ReportSheet from './ReportSheet';
import { userError, errorReason } from './userMessages';
import HiddenAccountRow from './HiddenAccountRow';
import { useAccountStates } from './accountLifecycle';
import { TextPostTile } from './home/PostExtras';
import { useBackLayer } from './backStack';
import { IdStatusChip } from './profile/TravelBadges';

const MEDIA_BUCKET = 'social-media';
const REELS_BUCKET = 'reels';
const BASE_COLUMNS = 'id,username,full_name,avatar_url,bio,website,category,is_private,blocked_users,privacy_settings';
const TRAVEL_COLUMNS = `${BASE_COLUMNS},is_verified,travel_interests,visited_places`;
const PEOPLE_BASE_COLUMNS = 'id,username,full_name,avatar_url,blocked_users';
const NO_ROW = { data: null, error: null };
const NO_ROWS = { data: [], error: null };
const CONTENT_TABS = [['reels', 'Reels', ReelsIcon], ['trips', 'Trips', Luggage], ['posts', 'Posts', Grid3X3], ['tagged', 'Tagged', SquareUser]];

const publicUrl = (supabase, bucket, path) => (path ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl : '');
const compactCount = (value) => {
  if (value === null || value === undefined) return '–';
  if (value >= 10_000) return `${Math.round(value / 1000)}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return value;
};
// Only http(s) links are rendered, so a stored "javascript:" value can never become a link.
const safeWebsite = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return ['http:', 'https:'].includes(url.protocol) ? { href: url.href, label: raw.replace(/^https?:\/\//i, '').replace(/\/$/, '') } : null;
  } catch {
    return null;
  }
};

function ProfileTripCard({ trip, cta, onOpen }) {
  const timing = tripTiming(trip);
  const left = spotsLeft(trip);
  const capacity = Math.max(1, Number(trip.max_companions) || 1);
  const filled = Math.min(capacity, Number(trip.companions_count) || 0);
  const isRequest = cta === 'Request to join';
  return (
    <article className="cp-surface rounded-2xl p-4">
      <div className="flex items-start justify-between gap-2">
        <h3 className="m-0 min-w-0 line-clamp-2 break-words text-[17px] font-extrabold leading-tight tracking-[-0.02em] text-cp-ink">{tripTitleOf(trip)}</h3>
        <StatusPill tone={trip.status === 'Trip Completed' ? 'good' : trip.status === 'Planning' ? 'accent' : 'neutral'}>{trip.status === 'Trip Completed' ? 'Completed' : trip.status}</StatusPill>
      </div>
      <p className="mt-1 flex min-w-0 items-center gap-1 text-xs text-cp-sub">
        <MapPin size={12} aria-hidden className="shrink-0" />
        <span className="truncate">{trip.origin_city ? `${trip.origin_city} → ${trip.destination}` : trip.destination}</span>
      </p>
      <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums text-cp-sub">
        <span className="flex items-center gap-1"><CalendarDays size={12} aria-hidden />{formatDateRange(trip)}</span>
        <span className="flex items-center gap-1"><Wallet size={12} aria-hidden />{perPersonLabel(trip.budget_per_person)}</span>
        {trip.status === 'Planning' && (
          <span className="flex items-center gap-1 font-semibold text-cp-link-soft"><Users size={12} aria-hidden />{seatsLabel(trip)}</span>
        )}
      </div>
      {trip.status === 'Planning' && (
        <span className="mt-2 block h-1 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden>
          <span className={`cp-bar cp-bar-grow block h-full rounded-full ${left === 0 ? 'bg-slate-400' : 'bg-[#2563EB]'}`} style={{ width: `${Math.round((filled / capacity) * 100)}%` }} />
        </span>
      )}
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-[11px] text-cp-faint">{timing.label}</span>
        {cta && (
          <button type="button" onClick={() => onOpen(trip.id)} className={`${isRequest ? ui.primary : ui.secondary} h-9 shrink-0 px-3.5 text-xs cp-hit`}>
            {cta === 'Requested' && <Clock3 size={13} aria-hidden />}
            {cta}
            {!isRequest && cta !== 'Requested' && <ChevronRight size={14} aria-hidden />}
          </button>
        )}
      </div>
    </article>
  );
}

const PublicProfileSection = ({
  profileId,
  currentUser = null,
  viewerProfile = null,
  supabase = defaultSupabase,
  onClose = null,
  onMessage = null,
  onOpenTrip = null,
  onOpenProfile = null,
  onPrivacyUpdated = null,
  onOpenPost = null
}) => {
  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [tagged, setTagged] = useState([]);
  const [reels, setReels] = useState([]);
  const [trips, setTrips] = useState([]);
  const [myTrips, setMyTrips] = useState({ memberIds: new Set(), requestIds: new Set() });
  const [contentLoading, setContentLoading] = useState(true);
  const [contentErrors, setContentErrors] = useState({});
  const [travelStats, setTravelStats] = useState(null);
  const [counts, setCounts] = useState({ followers: null, following: null });
  const [followStatus, setFollowStatus] = useState('');
  const [followsYou, setFollowsYou] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('reels');
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  // The viewer's own block on this profile after blocking/unblocking here (App state catches up via onPrivacyUpdated).
  const [blockedOverride, setBlockedOverride] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [people, setPeople] = useState(null);
  const hiddenStates = useAccountStates(supabase, (people?.rows || []).filter((row) => row.hidden_account).map((row) => row.id));
  const [viewer, setViewer] = useState(null);
  const tabsRef = useRef(null);
  const contentRequest = useRef(0);

  const userId = currentUser?.id || '';
  const isOwnProfile = Boolean(userId && profileId === userId);
  const isFollowing = followStatus === 'accepted';
  const isPending = followStatus === 'pending';
  const viewerBlockedThem = blockedOverride ?? (viewerProfile?.blocked_users || currentUser?.blocked_users || []).includes(profileId);
  const theyBlockedViewer = Boolean(userId && (profile?.blocked_users || []).includes(userId));
  const isBlocked = Boolean(userId && (theyBlockedViewer || viewerBlockedThem));
  const isPrivateLocked = Boolean(profile?.is_private && !isFollowing && !isOwnProfile);
  const tripsPrivate = !isOwnProfile && profile?.privacy_settings?.trips_private === true;
  const canSeeContent = Boolean(profile && userId) && !isBlocked && !isPrivateLocked;
  const username = profile?.username || '';
  const handle = username ? username : 'this traveller';

  const loadProfile = useCallback(async () => {
    if (!profileId) return;
    const fetchProfile = (columns) => supabase.from('profiles').select(columns).eq('id', profileId).maybeSingle();
    const head = { count: 'exact', head: true };
    const [firstProfileResult, followResult, statsResult, followersResult, followingResult, followsYouResult] = await Promise.all([
      fetchProfile(TRAVEL_COLUMNS),
      userId && !isOwnProfile
        ? supabase.from('follows').select('status')
          .eq('follower_id', userId).eq('following_id', profileId).maybeSingle()
        : Promise.resolve(NO_ROW),
      supabase.rpc('caspian_traveller_stats', { p_user_ids: [profileId] }),
      supabase.from('follows').select('follower_id', head).eq('following_id', profileId).eq('status', 'accepted'),
      supabase.from('follows').select('following_id', head).eq('follower_id', profileId).eq('status', 'accepted'),
      userId && !isOwnProfile
        ? supabase.from('follows').select('status')
          .eq('follower_id', profileId).eq('following_id', userId).eq('status', 'accepted').maybeSingle()
        : Promise.resolve(NO_ROW)
    ]);
    // Databases without the trips migration don't have the travel columns yet.
    const profileResult = isMissingSchemaError(firstProfileResult.error)
      ? await fetchProfile(BASE_COLUMNS)
      : firstProfileResult;
    if (profileResult.error || followResult.error) {
      setError(userError('Could not load profile.', profileResult.error || followResult.error));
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
    // Stats come back empty when the traveller keeps their trips private.
    setTravelStats(statsResult.error ? null : (statsResult.data || [])[0] || null);
    setCounts({
      followers: followersResult.error ? null : followersResult.count ?? 0,
      following: followingResult.error ? null : followingResult.count ?? 0
    });
    setFollowsYou(Boolean(followsYouResult.data));
    setLoading(false);
  }, [isOwnProfile, profileId, supabase, userId]);

  // Reels, hosted trips and posts. Row-level security also enforces privacy and blocks server-side.
  const loadContent = useCallback(async () => {
    if (!profileId || !userId || !profile || isPrivateLocked || isBlocked) return;
    const requestId = ++contentRequest.current;
    setContentLoading(true);
    const [postsResult, reelsResult, tripsResult, tagsResult] = await Promise.all([
      supabase.from('posts')
        .select('id,media_paths,caption,likes_count,comments_count,created_at')
        .eq('user_id', profileId)
        .order('created_at', { ascending: false })
        .limit(60),
      supabase.from('reels')
        .select('id,media_type,media_paths,video_path,cover_path,caption,likes_count,comments_count,views_count,created_at')
        .eq('user_id', profileId)
        .order('created_at', { ascending: false })
        .limit(60),
      tripsPrivate
        ? Promise.resolve(NO_ROWS)
        : supabase.from('trips').select(TRIP_COLUMNS).eq('creator_id', profileId).order('start_date', { ascending: false }).limit(40),
      // Posts they are tagged in and approved (only posts you may see come back).
      supabase.from('post_tags').select('post_id, created_at').eq('tagged_user_id', profileId).eq('status', 'accepted')
        .order('created_at', { ascending: false }).limit(60)
    ]);
    const taggedIds = (tagsResult.data || []).map((row) => row.post_id);
    const taggedResult = taggedIds.length
      ? await supabase.from('posts').select('id,user_id,media_paths,caption,likes_count,comments_count,created_at').in('id', taggedIds)
      : NO_ROWS;
    if (requestId !== contentRequest.current) return;
    const errors = {};
    if (postsResult.error) errors.posts = userError('Could not load posts.', postsResult.error);
    if (reelsResult.error && !isMissingSchemaError(reelsResult.error)) errors.reels = userError('Could not load Reels.', reelsResult.error);
    if (tripsResult.error && !isMissingSchemaError(tripsResult.error)) errors.trips = userError('Could not load trips.', tripsResult.error);
    const taggedError = tagsResult.error || taggedResult.error;
    if (taggedError && !isMissingSchemaError(taggedError)) errors.tagged = userError('Could not load tagged posts.', taggedError);
    if (Object.keys(errors).length) console.error('Profile content load error:', postsResult.error || reelsResult.error || tripsResult.error);

    const withMedia = (post) => {
      const media = (post.media_paths || []).map((path) => publicUrl(supabase, MEDIA_BUCKET, path));
      return { ...post, media, tileUrl: media[0] || '' };
    };
    setPosts((postsResult.data || []).map(withMedia));
    const taggedById = new Map((taggedResult.data || []).map((post) => [post.id, withMedia(post)]));
    setTagged(taggedIds.map((id) => taggedById.get(id)).filter(Boolean));
    setReels((reelsResult.data || []).map((reel) => {
      const paths = reel.media_paths?.length ? reel.media_paths : reel.video_path ? [reel.video_path] : [];
      const media = paths.map((path) => publicUrl(supabase, REELS_BUCKET, path));
      const coverUrl = publicUrl(supabase, REELS_BUCKET, reel.cover_path);
      return { ...reel, media, coverUrl, tileUrl: coverUrl || media[0] || '', isVideo: reel.media_type !== 'slideshow' };
    }));
    const tripRows = tripsResult.data || [];
    setTrips(tripRows);

    // Your own membership and pending requests decide each trip's button. Best-effort.
    if (tripRows.length && !isOwnProfile) {
      const tripIds = tripRows.map((trip) => trip.id);
      const [membersResult, requestsResult] = await Promise.all([
        supabase.from('trip_members').select('trip_id').eq('user_id', userId).in('trip_id', tripIds),
        supabase.from('trip_requests').select('trip_id,status').eq('requester_id', userId).in('trip_id', tripIds)
      ]);
      if (requestId !== contentRequest.current) return;
      setMyTrips({
        memberIds: new Set((membersResult.data || []).map((row) => row.trip_id)),
        requestIds: new Set((requestsResult.data || []).filter((row) => row.status === 'pending').map((row) => row.trip_id))
      });
    }
    setContentErrors(errors);
    setContentLoading(false);
  }, [isBlocked, isOwnProfile, isPrivateLocked, profile, profileId, supabase, tripsPrivate, userId]);

  const toggleFollow = useCallback(async () => {
    if (!userId || !profileId || isOwnProfile || busy) return;
    setBusy(true);
    setError('');
    try {
      if (isFollowing || isPending) {
        const { error: deleteError } = await supabase.from('follows').delete()
          .eq('follower_id', userId).eq('following_id', profileId);
        if (deleteError) throw deleteError;
        if (isFollowing) setCounts((previous) => ({ ...previous, followers: Math.max(0, (previous.followers || 1) - 1) }));
        setFollowStatus('');
      } else {
        const status = profile?.is_private ? 'pending' : 'accepted';
        const { error: insertError } = await supabase.from('follows').insert({
          follower_id: userId,
          following_id: profileId,
          status
        });
        if (insertError) throw insertError;
        if (status === 'accepted') setCounts((previous) => ({ ...previous, followers: (previous.followers || 0) + 1 }));
        setFollowStatus(status);
      }
    } catch (followError) {
      setError(userError(`Could not update follow.`, followError));
    } finally {
      setBusy(false);
    }
  }, [busy, isFollowing, isOwnProfile, isPending, profile, profileId, supabase, userId]);

  // Same two-step write as Settings and privacy → Mute and block: the profile list (client filtering) + blocked_users (RLS).
  const toggleBlock = useCallback(async () => {
    if (!userId || !profileId || isOwnProfile || blockBusy) return;
    const blocking = !viewerBlockedThem;
    setBlockBusy(true);
    setError('');
    try {
      const { updated, restored, error: blockError } = await setAccountBlocked(supabase, { userId, targetId: profileId, blocking });
      if (blockError) {
        if (restored && typeof onPrivacyUpdated === 'function') onPrivacyUpdated(restored);
        throw blockError;
      }
      setBlockedOverride(blocking);
      if (typeof onPrivacyUpdated === 'function') onPrivacyUpdated(updated);
      setConfirmBlock(false);
      setMenuOpen(false);
    } catch (blockError) {
      setError(userError(`Could not ${blocking ? 'block' : 'unblock'} ${handle}.`, blockError));
      setMenuOpen(false);
    } finally {
      setBlockBusy(false);
    }
  }, [blockBusy, handle, isOwnProfile, onPrivacyUpdated, profileId, supabase, userId, viewerBlockedThem]);

  const openPeople = useCallback(async (kind) => {
    if (!canSeeContent) return;
    setPeople({ kind, status: 'loading', rows: [] });
    const idColumn = kind === 'followers' ? 'follower_id' : 'following_id';
    const matchColumn = kind === 'followers' ? 'following_id' : 'follower_id';
    const { data: follows, error: followsError } = await supabase.from('follows').select(idColumn)
      .eq(matchColumn, profileId).eq('status', 'accepted').order('created_at', { ascending: false }).limit(200);
    if (followsError) {
      setPeople({ kind, status: 'error', rows: [], message: followsError.message });
      return;
    }
    const ids = (follows || []).map((row) => row[idColumn]).filter(Boolean);
    if (!ids.length) {
      setPeople({ kind, status: 'ready', rows: [] });
      return;
    }
    const fetchPeople = (columns) => supabase.from('profiles').select(columns).in('id', ids);
    const first = await fetchPeople(`${PEOPLE_BASE_COLUMNS},is_verified`);
    const result = isMissingSchemaError(first.error) ? await fetchPeople(PEOPLE_BASE_COLUMNS) : first;
    if (result.error) {
      setPeople({ kind, status: 'error', rows: [], message: errorReason(result.error) });
      return;
    }
    const viewerBlocked = new Set(viewerProfile?.blocked_users || []);
    const byId = new Map((result.data || []).map((row) => [row.id, row]));
    // A follow whose profile can't be read is a deactivated or deleting account: it stays, unnamed.
    const rows = ids.filter((id) => !viewerBlocked.has(id)).map((id) => byId.get(id) || { id, hidden_account: true })
      .filter((row) => row.hidden_account || (row.username && !(row.blocked_users || []).includes(userId)));
    setPeople({ kind, status: 'ready', rows });
  }, [canSeeContent, profileId, supabase, userId, viewerProfile?.blocked_users]);

  // Trips jumps to the Trips tab; Followers / Following open the list sheet.
  const openCounter = useCallback((key) => {
    if (key !== 'trips') {
      void openPeople(key);
      return;
    }
    setActiveTab('trips');
    tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [openPeople]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- false positive: state is only set after the first await.
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- intentional: starts the load and shows its loading state.
    void loadContent();
  }, [loadContent]);


  // Its own back layer over the profile's: Android back and Escape close the post first, not the profile.
  useBackLayer(Boolean(viewer), () => setViewer(null));

  const interests = canSeeContent ? profile?.travel_interests || [] : [];
  const places = canSeeContent ? profile?.visited_places || [] : [];
  const website = canSeeContent ? safeWebsite(profile?.website) : null;
  const canMessage = !isOwnProfile && !isBlocked && typeof onMessage === 'function' && messageAllowed(profile, followsYou);
  const today = todayIST();
  const upcomingTrips = trips.filter((trip) => trip.status !== 'Trip Completed' && (trip.end_date || trip.start_date) >= today)
    .sort((first, second) => String(first.start_date).localeCompare(String(second.start_date)));
  const pastTrips = trips.filter((trip) => !upcomingTrips.includes(trip));
  const tabCounts = { reels: reels.length, trips: trips.length, posts: posts.length, tagged: tagged.length };

  const tripCta = (trip) => {
    if (typeof onOpenTrip !== 'function') return '';
    if (isOwnProfile) return 'Manage';
    if (myTrips.memberIds.has(trip.id)) return 'Open trip';
    if (myTrips.requestIds.has(trip.id)) return 'Requested';
    if (trip.status === 'Planning' && spotsLeft(trip) > 0) return 'Request to join';
    return 'View trip';
  };

  const renderTrips = (rows) => rows.map((trip) => <ProfileTripCard key={trip.id} trip={trip} cta={tripCta(trip)} onOpen={onOpenTrip} />);

  const renderTabContent = () => {
    if (contentLoading) {
      return activeTab === 'trips'
        ? <SkeletonGroup label="Loading trips" className="space-y-3 px-4 py-4"><Skeleton className="h-40 rounded-2xl" /><Skeleton className="h-40 rounded-2xl" /></SkeletonGroup>
        : <SkeletonGroup label={`Loading ${activeTab}`} className="pt-3"><GridSkeleton tiles={9} /></SkeletonGroup>;
    }
    if (contentErrors[activeTab]) {
      return (
        <div role="alert" className="mx-4 my-6 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          {contentErrors[activeTab]}
          <button type="button" onClick={() => void loadContent()} className="mt-2 block text-xs font-semibold text-rose-100">Try again</button>
        </div>
      );
    }
    if (activeTab === 'reels') {
      if (!reels.length) return <EmptyState icon={ReelsIcon} title="No Reels yet" description={`When ${handle} shares travel Reels, they will show up here.`} />;
      return (
        <div className="grid grid-cols-3 gap-px">
          {reels.map((reel) => (
            <button key={reel.id} type="button" onClick={() => setViewer({ type: 'reel', item: reel, slide: 0 })} aria-label={`Open Reel${reel.caption ? `: ${reel.caption.slice(0, 60)}` : ''}`} className="group relative aspect-[9/16] overflow-hidden bg-cp-card">
              {reel.coverUrl
                ? <img src={reel.coverUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                : reel.tileUrl && reel.isVideo
                  ? <video src={reel.tileUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                  : reel.tileUrl
                    ? <img src={reel.tileUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    : <span className="flex h-full items-center justify-center text-[#4B5563]"><ReelsIcon size={22} /></span>}
              <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-[linear-gradient(to_top,rgba(0,0,0,0.7),transparent)]" />
              <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[11px] font-semibold tabular-nums text-white drop-shadow">
                <Play size={12} fill="currentColor" aria-hidden />{compactCount(Number(reel.views_count) || 0)}
              </span>
            </button>
          ))}
        </div>
      );
    }
    if (activeTab === 'posts' || activeTab === 'tagged') {
      const tiles = activeTab === 'tagged' ? tagged : posts;
      if (!tiles.length) {
        return activeTab === 'tagged'
          ? <EmptyState icon={SquareUser} title="No tagged posts yet" description={`Posts ${handle} is tagged in will appear here.`} />
          : <EmptyState icon={Grid3X3} title="No posts yet" description={`Photos and moments ${handle} shares will appear here.`} />;
      }
      return (
        <div className="grid grid-cols-3 gap-px">
          {tiles.map((post) => (
            <button key={post.id} type="button" onClick={() => ((activeTab === 'tagged' || !post.tileUrl) && onOpenPost ? onOpenPost(post.id) : setViewer({ type: 'post', item: post, slide: 0 }))} aria-label={`Open post${post.caption ? `: ${post.caption.slice(0, 60)}` : ''}`} className="group relative aspect-square overflow-hidden bg-cp-card">
              {post.tileUrl
                ? <img src={post.tileUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                : post.caption
                  ? <TextPostTile post={post} />
                  : <span className="flex h-full items-center justify-center text-[#4B5563]"><Grid3X3 size={22} /></span>}
              {post.media.length > 1 && <span className="absolute right-1.5 top-1.5 text-white drop-shadow"><Layers3 size={15} aria-label="Multiple photos" /></span>}
            </button>
          ))}
        </div>
      );
    }
    if (tripsPrivate) {
      return <EmptyState icon={Lock} title="Trips are private" description={`${handle} keeps their trips and traveller stats private.`} />;
    }
    if (!trips.length) {
      return <EmptyState icon={Luggage} title="No trips hosted yet" description={`Trips ${handle} hosts will appear here, ready to request to join.`} />;
    }
    return (
      <div className="space-y-6 px-4 py-4">
        {upcomingTrips.length > 0 && (
          <section aria-label="Upcoming trips">
            <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-cp-sub">Upcoming · {upcomingTrips.length}</h3>
            <div className="space-y-3">{renderTrips(upcomingTrips)}</div>
          </section>
        )}
        {pastTrips.length > 0 && (
          <section aria-label="Previous trips">
            <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-cp-sub">Previous trips · {pastTrips.length}</h3>
            <div className="space-y-3">{renderTrips(pastTrips)}</div>
          </section>
        )}
        <p className="text-center text-[11px] text-cp-faint">Shows trips {handle} hosts. Live trips are visible to companions only.</p>
      </div>
    );
  };

  const viewerMedia = viewer ? viewer.item.media || [] : [];
  const viewerUrl = viewer ? viewerMedia[viewer.slide] || viewer.item.tileUrl : '';
  const viewerIsVideo = viewer?.type === 'reel' && viewer.item.isVideo;

  return (
    <section className="cp-ambient flex h-full min-h-0 flex-col overflow-y-auto text-cp-ink">
      <header className="cp-glass-header sticky top-0 z-20 shrink-0 px-3 pb-2.5">
        <div className="mx-auto flex w-full max-w-lg items-center gap-2">
          <button type="button" onClick={() => onClose?.()} aria-label="Close profile" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] transition-transform duration-150 hover:bg-white/[0.1] active:scale-90 cp-hit">
            <ArrowLeft size={19} />
          </button>
          <span className="flex min-w-0 flex-1 items-center gap-1 text-base font-bold tracking-[-0.02em]">
            <span className="truncate">{username ? username : 'Profile'}</span>
            <VerifiedBadge verified={Boolean(profile?.is_verified) && !isBlocked} size={15} />
          </span>
          {!isOwnProfile && profile && (
            <button type="button" onClick={() => { setConfirmBlock(false); setMenuOpen(true); }} aria-label={`More options for ${handle}`} aria-haspopup="dialog" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-cp-sub transition hover:bg-white/[0.06] hover:text-cp-ink active:scale-90 cp-hit">
              <MoreHorizontal size={20} />
            </button>
          )}
        </div>
      </header>

      <div className="mx-auto w-full max-w-lg flex-1 pb-[max(2rem,var(--cp-safe-bottom))]">
        {loading ? <SkeletonGroup label="Loading profile"><ProfileSkeleton /></SkeletonGroup> : error && !profile ? (
          <EmptyState icon={Lock} title="Profile unavailable" description={error} />
        ) : (
          <>
            <section aria-label="Profile" className="px-4 pb-4 pt-4">
              <div className="flex items-center gap-4">
                <TravellerAvatar profile={profile} size="h-[86px] w-[86px]" className="text-2xl" />
                {!isBlocked && (
                  <div className="grid min-w-0 flex-1 grid-cols-3 text-center">
                    {[
                      ['trips', 'Trips', tripsPrivate ? null : travelStats?.trips_count ?? null],
                      ['followers', 'Followers', counts.followers],
                      ['following', 'Following', counts.following]
                    ].map(([key, label, value]) => (
                      <button
                        key={key}
                        type="button"
                        disabled={!canSeeContent}
                        onClick={() => openCounter(key)}
                        aria-label={`${label}: ${key === 'trips' && tripsPrivate ? 'private' : value ?? 'unavailable'}`}
                        className="rounded-xl py-1 transition active:scale-95 disabled:cursor-default disabled:active:scale-100 cp-hit"
                      >
                        <span className="flex items-center justify-center gap-0.5 text-[17px] font-semibold leading-tight tabular-nums tracking-[-0.01em]">
                          {key === 'trips' && tripsPrivate ? <Lock size={14} className="text-cp-sub" aria-hidden /> : compactCount(value)}
                        </span>
                        <span className="block text-xs text-cp-sub">{label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-3.5">
                <h1 className="m-0 flex items-center gap-1 text-[15px] font-semibold tracking-[-0.01em]">
                  <span className="truncate">{profile?.full_name || username || 'Caspian traveller'}</span>
                  <VerifiedBadge verified={Boolean(profile?.is_verified) && !isBlocked} size={16} />
                </h1>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-cp-sub">
                  <span className="truncate">{username || 'member'}</span>
                  {followsYou && !isBlocked && <span className="rounded-full bg-white/[0.06] px-2 py-px text-[10px] font-semibold text-cp-ink-3">Follows you</span>}
                </p>
                {!isBlocked && (
                  <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5" data-profile-travel-badges="">
                    <IdStatusChip status={profile?.is_verified === true ? 'verified' : profile?.is_verified === false ? 'none' : ''} own={isOwnProfile} />
                    {travelStats ? (
                      <button type="button" onClick={() => setActiveTab('trips')} className="inline-flex h-7 items-center rounded-full bg-white/[0.05] px-2.5 transition active:scale-95 cp-hit"><RatingSummary stats={travelStats} /></button>
                    ) : tripsPrivate && (
                      <span className="inline-flex h-7 items-center gap-1 rounded-full bg-white/[0.05] px-2.5 text-[11px] text-cp-sub"><Lock size={11} aria-hidden />Trips are private</span>
                    )}
                  </div>
                )}
                {!isBlocked && profile?.category && <p className="mt-1.5 text-xs font-semibold text-cp-sub">{profile.category}</p>}
              </div>

              {!isOwnProfile && !isBlocked && (
                <div className={`mt-4 grid gap-2 ${canMessage ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <button type="button" disabled={busy} onClick={() => void toggleFollow()} className={mergeClasses(isFollowing || isPending ? ui.secondary : ui.primary, 'h-9 rounded-full text-[13px] cp-hit')}>
                    {isFollowing ? <Check size={16} aria-hidden /> : isPending ? <Clock3 size={16} aria-hidden /> : <UserPlus size={16} aria-hidden />}
                    {busy ? 'Updating…' : isFollowing ? 'Following' : isPending ? 'Requested' : profile?.is_private ? 'Request to follow' : 'Follow'}
                  </button>
                  {canMessage && (
                    <button type="button" onClick={() => onMessage(profileId)} className={mergeClasses(ui.secondary, 'h-9 rounded-full text-[13px] cp-hit')}>
                      <MessagesIcon size={16} aria-hidden />Message
                    </button>
                  )}
                </div>
              )}

              {!isBlocked && profile?.bio && <p className="m-0 mt-3 whitespace-pre-wrap text-[15px] leading-snug text-cp-ink">{profile.bio}</p>}
              {website && (
                <a href={website.href} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex max-w-full items-center gap-1 text-sm font-semibold text-cp-link-soft">
                  <span className="truncate">{website.label}</span><ExternalLink size={13} aria-hidden className="shrink-0" />
                </a>
              )}
              {(interests.length > 0 || places.length > 0) && (
                <div className="mt-4 space-y-3">
                  {interests.length > 0 && (
                    <div>
                      <p className="m-0 mb-1.5 text-xs font-medium text-cp-faint">Travel interests</p>
                      <TagList items={interests} tone="accent" label="Travel interests" />
                    </div>
                  )}
                  {places.length > 0 && (
                    <div>
                      <p className="m-0 mb-1.5 text-xs font-medium text-cp-faint">Been to</p>
                      <TagList items={places} icon={MapPin} label="Places visited" limit={12} />
                    </div>
                  )}
                </div>
              )}
              {error && <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p>}
            </section>

            {isBlocked ? (
              viewerBlockedThem ? (
                <EmptyState
                  icon={Ban}
                  title={`You blocked ${handle}`}
                  description="You won't see their posts, Reels or trips, and they can't find your content."
                  actionLabel={blockBusy ? 'Unblocking…' : 'Unblock'}
                  onAction={() => void toggleBlock()}
                />
              ) : (
                <EmptyState icon={Lock} title="This profile is unavailable" description="You can't view this traveller's content." />
              )
            ) : isPrivateLocked ? (
              <EmptyState
                icon={Lock}
                title="This account is private"
                description={isPending ? 'Your follow request is waiting for approval.' : `Follow ${handle} to see their Reels, trips and posts.`}
              />
            ) : canSeeContent && (
              <>
                <div ref={tabsRef} role="tablist" aria-label="Profile content" className="grid scroll-mt-20 grid-cols-4 border-y border-cp-line">
                  {CONTENT_TABS.map(([key, label, Icon]) => {
                    const selected = activeTab === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        aria-label={!contentLoading && tabCounts[key] > 0 && !(key === 'trips' && tripsPrivate) ? `${label}, ${tabCounts[key]}` : label}
                        title={label}
                        onClick={() => setActiveTab(key)}
                        className={`relative flex h-12 min-w-0 items-center justify-center transition-colors duration-150 ${selected ? 'text-cp-ink' : 'text-cp-faint hover:text-cp-ink'}`}
                      >
                        <Icon size={23} strokeWidth={selected ? 2 : 1.75} aria-hidden {...(Icon === ReelsIcon ? { filled: selected } : null)} />
                        <span aria-hidden className={`absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-cp-ink transition-opacity ${selected ? 'opacity-100' : 'opacity-0'}`} />
                      </button>
                    );
                  })}
                </div>
                <div role="tabpanel" aria-label={`${activeTab} by ${handle}`} className="min-h-[260px]">{renderTabContent()}</div>
              </>
            )}
          </>
        )}
      </div>

      {menuOpen && profile && (
        <Sheet title={confirmBlock ? `Block ${handle}?` : handle} onClose={() => { setMenuOpen(false); setConfirmBlock(false); }} busy={blockBusy}>
          {confirmBlock ? (
            <BlockConfirm busy={blockBusy} onCancel={() => setConfirmBlock(false)} onConfirm={() => void toggleBlock()} />
          ) : (
            <div className="space-y-2 pb-2 pt-1">
              <button type="button" onClick={() => { setMenuOpen(false); setReportOpen(true); }} className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-3.5 py-3 text-left transition hover:bg-white/[0.05] active:scale-[0.99]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-300"><Flag size={17} aria-hidden /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-cp-ink">Report {handle}</span>
                  <span className="block text-xs text-cp-sub">Our team reviews every report. They aren't told who reported them.</span>
                </span>
              </button>
              <button
                type="button"
                disabled={blockBusy}
                onClick={() => (viewerBlockedThem ? void toggleBlock() : setConfirmBlock(true))}
                className="flex w-full items-center gap-3 rounded-2xl border border-rose-500/20 bg-rose-500/[0.06] px-3.5 py-3 text-left transition hover:bg-rose-500/10 active:scale-[0.99] disabled:opacity-60"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-300"><Ban size={17} aria-hidden /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-rose-300">{viewerBlockedThem ? (blockBusy ? 'Unblocking…' : `Unblock ${handle}`) : `Block ${handle}`}</span>
                  <span className="block text-xs text-cp-sub">{viewerBlockedThem ? 'Let them see your content again.' : 'Stop seeing each other’s content.'}</span>
                </span>
              </button>
            </div>
          )}
        </Sheet>
      )}

      {people && (
        <Sheet title={people.kind === 'followers' ? `Followers · ${compactCount(counts.followers)}` : `Following · ${compactCount(counts.following)}`} onClose={() => setPeople(null)}>
          {people.status === 'loading' && <SkeletonGroup label={`Loading ${people.kind}`}><ListRowSkeleton rows={5} /></SkeletonGroup>}
          {people.status === 'error' && <p role="alert" className="py-6 text-center text-sm text-rose-300">Could not load {people.kind}. {people.message}</p>}
          {people.status === 'ready' && !people.rows.length && (
            <EmptyState icon={Users} title={people.kind === 'followers' ? 'No followers yet' : 'Not following anyone yet'} description={people.kind === 'followers' ? `People who follow ${handle} will appear here.` : `Travellers ${handle} follows will appear here.`} className="py-8" />
          )}
          {people.status === 'ready' && people.rows.length > 0 && (
            <ul className="-mx-2 pb-2">
              {people.rows.map((person) => (person.hidden_account ? (
                <li key={person.id}><HiddenAccountRow state={hiddenStates[person.id]} className="px-2 py-2.5" /></li>
              ) : (
                <li key={person.id}>
                  <button
                    type="button"
                    disabled={typeof onOpenProfile !== 'function' || person.id === profileId}
                    onClick={() => { setPeople(null); onOpenProfile(person.id); }}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-white/[0.04] active:bg-white/[0.06] disabled:hover:bg-transparent"
                  >
                    <TravellerAvatar profile={person} size="h-11 w-11" className="text-sm" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-sm font-semibold text-cp-ink"><span className="truncate">{person.full_name || person.username}</span><VerifiedBadge verified={person.is_verified} size={13} /></span>
                      <span className="block truncate text-xs text-cp-sub">{person.username}{person.id === userId ? ' · You' : ''}</span>
                    </span>
                    {typeof onOpenProfile === 'function' && person.id !== profileId && <ChevronRight size={16} className="shrink-0 text-[#4B5563]" aria-hidden />}
                  </button>
                </li>
              )))}
            </ul>
          )}
        </Sheet>
      )}

      {viewer && (
        <div role="dialog" aria-modal="true" aria-label={viewer.type === 'reel' ? `Reel by ${handle}` : `Post by ${handle}`} className="cp-page fixed inset-0 z-[60] flex flex-col bg-black">
          <header className="cp-glass-header flex shrink-0 items-center gap-3 px-4 pb-3">
            <button type="button" aria-label="Close" onClick={() => setViewer(null)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] transition active:scale-90 cp-hit"><X size={18} /></button>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{handle}</span>
            {viewer.type === 'reel' && <ReelsIcon size={18} className="text-cp-sub" aria-hidden />}
          </header>
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
            {viewerIsVideo && viewerUrl ? (
              <video key={viewerUrl} src={viewerUrl} poster={viewer.item.coverUrl || undefined} controls autoPlay playsInline className="max-h-full max-w-full" />
            ) : viewerUrl ? (
              <img src={viewerUrl} alt={viewer.item.caption || ''} decoding="async" className="max-h-full max-w-full object-contain" />
            ) : <p className="text-sm text-cp-sub">Media unavailable.</p>}
            {!viewerIsVideo && viewerMedia.length > 1 && (
              <>
                {viewer.slide > 0 && (
                  <button type="button" aria-label="Previous" onClick={() => setViewer((current) => ({ ...current, slide: current.slide - 1 }))} className="absolute left-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 backdrop-blur cp-hit"><ChevronLeft size={20} /></button>
                )}
                {viewer.slide < viewerMedia.length - 1 && (
                  <button type="button" aria-label="Next" onClick={() => setViewer((current) => ({ ...current, slide: current.slide + 1 }))} className="absolute right-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 backdrop-blur cp-hit"><ChevronRight size={20} /></button>
                )}
              </>
            )}
          </div>
          <div className="mx-auto w-full max-w-lg shrink-0 space-y-1.5 px-4 pt-3" style={{ paddingBottom: 'max(1rem, var(--cp-safe-bottom))' }}>
            {viewer.item.caption && <p className="line-clamp-4 whitespace-pre-wrap text-sm text-cp-ink-2">{viewer.item.caption}</p>}
            <p className="flex flex-wrap items-center gap-x-3 text-xs tabular-nums text-cp-sub">
              <span className="flex items-center gap-1"><Heart size={12} aria-hidden />{(Number(viewer.item.likes_count) || 0).toLocaleString('en-IN')}</span>
              <span className="flex items-center gap-1"><MessageCircle size={12} aria-hidden />{(Number(viewer.item.comments_count) || 0).toLocaleString('en-IN')}</span>
              {viewer.type === 'reel' && <span className="flex items-center gap-1"><Play size={12} aria-hidden />{(Number(viewer.item.views_count) || 0).toLocaleString('en-IN')} views</span>}
              {!viewerIsVideo && viewerMedia.length > 1 && <span className="ml-auto">{viewer.slide + 1} / {viewerMedia.length}</span>}
            </p>
          </div>
        </div>
      )}

      {reportOpen && (
        <ReportSheet
          supabase={supabase}
          currentUser={currentUser}
          reportedUserId={profileId}
          subject={username ? username : 'traveller'}
          onClose={() => setReportOpen(false)}
        />
      )}
    </section>
  );
};

export default PublicProfileSection;
