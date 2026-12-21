import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Bookmark, CalendarDays, ChevronRight, Clapperboard, Compass, Eye, Film, Heart, Layers3, MapPin, Music2,
  RefreshCw, Search, UserRound, Wallet, X
} from 'lucide-react';
import {
  TRIP_COLUMNS, cleanSearchTerm, formatDateRange, formatINR, isMissingSchemaError, isTripCode, normalizeTripCode, spotsLeft, todayIST
} from './tripUtils';
import { EmptyState, GridSkeleton, ListRowSkeleton, SkeletonGroup, TripCodeBadge } from './travelUi';
import { loadRecentActivity, loadViewerContext, searchTravelers } from './discoverApi';
import { TravelerRow } from './TravelerCards';
import { followStateFor, useFollowAction } from './followActions';
import { matchesTopic, tasteScore, topicText } from './travelTopics';
import { userError } from './userMessages';

const POSTS_BUCKET = 'social-media';
const REELS_BUCKET = 'reels';
const SEARCH_TABS = ['For You', 'Trips', 'Travelers', 'Audio', 'Tags', 'Places'];
// Category chips on the default Explore grid.
const EXPLORE_CHIPS = ['For You', 'Travel', 'Mountains', 'Beach', 'Trekking', 'Road Trips', 'Solo'];
const OWNER_COLUMNS = 'id,username,full_name,avatar_url,is_private,privacy_settings,blocked_users,muted_users';
const EMPTY_RESULT = { data: [], error: null };
const NO_TASTE = { interests: [], places: new Set() };

// Reads this account's recent searches from the device.
function readRecentSearches(userId) {
  if (!userId) return { items: [], error: '' };
  try {
    const stored = window.localStorage.getItem(`caspian-pal:recent-searches:${userId}`);
    const parsed = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) {
      throw new Error('Stored recent searches have an invalid format.');
    }
    return { items: parsed.slice(0, 12), error: '' };
  } catch (storageError) {
    console.error('Recent search load error:', storageError);
    return { items: [], error: 'Recent searches could not be loaded from this device.' };
  }
}

const compactCount = (value) => {
  const number = Math.max(0, Number(value) || 0);
  if (number < 1000) return String(number);
  const [divisor, suffix] = number < 1_000_000 ? [1000, 'K'] : [1_000_000, 'M'];
  const scaled = number / divisor;
  return `${scaled < 10 ? scaled.toFixed(1).replace(/\.0$/, '') : Math.floor(scaled)}${suffix}`;
};

const getPublicUrl = (supabase, bucket, path) => (
  path ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl : ''
);

const extractHashtags = (caption = '') => (
  [...String(caption).matchAll(/#([a-zA-Z0-9_]+)/g)].map((match) => match[1])
);

const rankExploreItem = (item) => {
  const ageInDays = Math.max(0, (Date.now() - new Date(item.created_at).getTime()) / 86_400_000);
  const engagement = (Number(item.likes_count) || 0)
    + (Number(item.comments_count) || 0)
    + (Number(item.views_count) || 0);
  return Math.log1p(engagement) * 2 + 8 * Math.exp(-ageInDays / 14);
};

function MediaGrid({ items, onOpen }) {
  return (
    <div className="grid grid-cols-3 gap-0.5">
      {items.map((item) => {
        const isReel = item.type === 'reel';
        const isVideo = isReel && item.media_type !== 'slideshow';
        const isAlbum = !isReel && item.media_urls.length > 1;
        const count = isReel ? item.views_count : item.likes_count;
        return (
          <button
            key={`${item.type}-${item.id}`}
            type="button"
            aria-label={`Open ${isReel ? 'Reel' : 'post'} by @${item.username || 'member'}`}
            onClick={() => onOpen(item)}
            className="relative aspect-[3/4] min-w-0 overflow-hidden bg-zinc-900 text-left active:opacity-80"
          >
            {item.tileUrl ? (
              isVideo && !item.cover_url ? (
                // No cover: the first frame of the video is the thumbnail.
                <video src={`${item.tileUrl}#t=0.1`} muted playsInline preload="metadata" aria-hidden className="h-full w-full object-cover" />
              ) : (
                <img src={item.tileUrl} alt={item.caption || ''} loading="lazy" decoding="async" className="h-full w-full object-cover" />
              )
            ) : <span className="flex h-full items-center justify-center text-zinc-600"><Compass size={22} aria-hidden /></span>}
            <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-[linear-gradient(to_top,rgba(0,0,0,0.6),rgba(0,0,0,0))]" />
            {(isReel || isAlbum) && (
              <span aria-hidden className="absolute right-1.5 top-1.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]">
                {isReel ? <Clapperboard size={15} /> : <Layers3 size={15} />}
              </span>
            )}
            <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[11px] font-semibold tabular-nums text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]">
              {isReel ? <Eye size={13} aria-hidden /> : <Heart size={12} fill="currentColor" aria-hidden />}
              {compactCount(count)}
              <span className="sr-only">{isReel ? ' views' : ' likes'}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function TripResult({ trip, onOpen }) {
  const left = spotsLeft(trip);
  return (
    <button type="button" onClick={() => onOpen(trip.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2563EB]/10 text-[#3B82F6]"><MapPin size={19} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5"><TripCodeBadge code={trip.trip_code} /><span className="truncate text-sm font-semibold text-white">{trip.title}</span></span>
        <span className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-zinc-400">
          <span>{trip.origin_city ? `${trip.origin_city} → ` : ''}{trip.destination}</span>
          <span className="flex items-center gap-1"><CalendarDays size={11} />{formatDateRange(trip)}</span>
          <span className="flex items-center gap-1"><Wallet size={11} />{formatINR(trip.budget_per_person)}</span>
          {trip.status === 'Planning' && <span className="text-[#3B82F6]">{left ? `${left} spot${left === 1 ? '' : 's'} left` : 'Full'}</span>}
        </span>
      </span>
      <ChevronRight size={16} className="shrink-0 text-zinc-600" />
    </button>
  );
}

export default function SearchSection({
  currentUser,
  viewerProfile,
  supabase,
  refreshToken = 0,
  autoRefreshToken = 0,
  followingUserIds = [],
  pendingFollowUserIds = [],
  onToggleFollow = () => {},
  onOpenProfile = () => {},
  onOpenTrip = () => {},
  onMessage = () => {},
  onOpenSaved = () => {}
}) {
  const [explorePosts, setExplorePosts] = useState([]);
  const [exploreReels, setExploreReels] = useState([]);
  const [recentSearches, setRecentSearches] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('For You');
  const [selectedTag, setSelectedTag] = useState('');
  const [selectedAudio, setSelectedAudio] = useState('');
  const [selectedPlace, setSelectedPlace] = useState('');
  const [selectedItem, setSelectedItem] = useState(null);
  const [viewerSlide, setViewerSlide] = useState(0);
  const [searchFocused, setSearchFocused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [recentError, setRecentError] = useState('');
  // Trip matches are stored with the query they answer, so stale results never show.
  const [tripSearch, setTripSearch] = useState({ query: '', rows: [] });
  const [exploreChip, setExploreChip] = useState('For You');
  // The viewer's travel interests and visited places, for "For You" ranking.
  const [taste, setTaste] = useState(NO_TASTE);
  const [followBusyIds, toggleFollowFromCard] = useFollowAction(onToggleFollow);
  const discoverContextRef = useRef({ key: '', promise: null });
  const scrollRef = useRef(null);

  const userId = currentUser?.id || '';
  const isSearching = searchQuery.trim().length > 0;
  const searchTerm = searchQuery.trim().replace(/^[@#]/, '').toLowerCase();
  const contextKey = `${userId}:${refreshToken}:${autoRefreshToken}`;

  // Viewer context (blocks, followers, interests) + recent activity, shared by Discover and typed search.
  const getDiscoverContext = useCallback(() => {
    if (discoverContextRef.current.key !== contextKey || !discoverContextRef.current.promise) {
      const promise = Promise.all([loadViewerContext(supabase, userId), loadRecentActivity(supabase)])
        .then(([ctx, activity]) => ({ ctx, activity }));
      // A failed load is retried on next use instead of staying cached.
      promise.catch(() => {
        if (discoverContextRef.current.promise === promise) discoverContextRef.current = { key: '', promise: null };
      });
      discoverContextRef.current = { key: contextKey, promise };
    }
    return discoverContextRef.current.promise;
  }, [contextKey, supabase, userId]);

  const loadExplore = useCallback(async () => {
    if (!userId) {
      setExplorePosts([]);
      setExploreReels([]);
      setLoading(false);
      setError('');
      return;
    }

    setLoading(true);
    setError('');
    // Taste is best-effort: without it "For You" still ranks by engagement and recency.
    getDiscoverContext()
      .then(({ ctx }) => setTaste({ interests: ctx.interests, places: ctx.places }))
      .catch(() => setTaste(NO_TASTE));
    try {
      const [postsResult, reelsResult, followsResult] = await Promise.all([
        supabase.from('posts')
          .select('id,user_id,username,avatar_url,media_paths,caption,location,likes_count,comments_count,created_at')
          .order('created_at', { ascending: false }).limit(200),
        supabase.from('reels')
          .select('id,user_id,username,avatar_url,media_type,media_paths,video_path,cover_path,caption,location,audio_track,likes_count,comments_count,views_count,created_at')
          .order('created_at', { ascending: false }).limit(200),
        supabase.from('follows').select('following_id,status').eq('follower_id', userId)
      ]);
      const queryError = postsResult.error || reelsResult.error || followsResult.error;
      if (queryError) throw queryError;

      const posts = postsResult.data || [];
      const reels = reelsResult.data || [];
      const profileIds = [...new Set([userId, ...posts.map((post) => post.user_id), ...reels.map((reel) => reel.user_id)])];
      const loadOwners = (columns) => supabase.from('profiles').select(columns).in('id', profileIds);
      let profilesResult = profileIds.length ? await loadOwners(`${OWNER_COLUMNS},travel_interests`) : EMPTY_RESULT;
      // Before the trips migration profiles have no travel_interests.
      if (profilesResult.error && isMissingSchemaError(profilesResult.error)) profilesResult = await loadOwners(OWNER_COLUMNS);
      if (profilesResult.error) throw profilesResult.error;

      const profiles = profilesResult.data || [];
      const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
      const ownProfile = profilesById.get(userId) || viewerProfile;
      const followingIds = new Set((followsResult.data || [])
        .filter((follow) => follow.status === 'accepted')
        .map((follow) => follow.following_id));
      const blockedIds = new Set(ownProfile?.blocked_users || []);
      const isVisible = (ownerId) => {
        if (ownerId === userId) return true;
        const owner = profilesById.get(ownerId);
        if (!owner || blockedIds.has(ownerId) || (owner.blocked_users || []).includes(userId)) return false;
        return !owner.is_private || followingIds.has(ownerId);
      };

      setExplorePosts(posts.filter((post) => isVisible(post.user_id)).map((post) => {
        const owner = profilesById.get(post.user_id);
        const mediaUrls = (post.media_paths || []).map((path) => getPublicUrl(supabase, POSTS_BUCKET, path));
        return {
          ...post,
          username: owner?.username || post.username,
          avatar_url: owner?.avatar_url || post.avatar_url,
          creator_interests: owner?.travel_interests || [],
          media_urls: mediaUrls,
          tileUrl: mediaUrls[0] || ''
        };
      }));
      setExploreReels(reels.filter((reel) => isVisible(reel.user_id)).map((reel) => {
        const owner = profilesById.get(reel.user_id);
        const mediaPaths = reel.media_paths?.length ? reel.media_paths : reel.video_path ? [reel.video_path] : [];
        const mediaUrls = mediaPaths.map((path) => getPublicUrl(supabase, REELS_BUCKET, path));
        const coverUrl = getPublicUrl(supabase, REELS_BUCKET, reel.cover_path);
        return {
          ...reel,
          username: owner?.username || reel.username,
          avatar_url: owner?.avatar_url || reel.avatar_url,
          creator_interests: owner?.travel_interests || [],
          media_urls: mediaUrls,
          cover_url: coverUrl,
          tileUrl: coverUrl || mediaUrls[0] || ''
        };
      }));
    } catch (loadError) {
      console.error('Explore load error:', loadError.message);
      setError(userError(`Could not load Explore.`, loadError));
    } finally {
      setLoading(false);
    }
  }, [getDiscoverContext, supabase, userId, viewerProfile]);

  const recordRecentSearch = useCallback((value) => {
    const term = String(value || '').trim();
    if (!term || !userId) return;
    const next = [term, ...recentSearches.filter((item) => item.toLowerCase() !== term.toLowerCase())].slice(0, 12);
    setRecentSearches(next);
    setRecentError('');
    try {
      window.localStorage.setItem(`caspian-pal:recent-searches:${userId}`, JSON.stringify(next));
    } catch (storageError) {
      console.error('Recent search save error:', storageError);
      setRecentError('Recent searches could not be saved on this device.');
    }
  }, [recentSearches, userId]);

  const removeRecentSearch = useCallback((value) => {
    const next = recentSearches.filter((item) => item !== value);
    setRecentSearches(next);
    try {
      window.localStorage.setItem(`caspian-pal:recent-searches:${userId}`, JSON.stringify(next));
      setRecentError('');
    } catch (storageError) {
      console.error('Recent search update error:', storageError);
      setRecentError('Recent searches could not be updated on this device.');
    }
  }, [recentSearches, userId]);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
    try {
      window.localStorage.removeItem(`caspian-pal:recent-searches:${userId}`);
      setRecentError('');
    } catch (storageError) {
      console.error('Recent search clear error:', storageError);
      setRecentError('Recent searches could not be cleared on this device.');
    }
  }, [userId]);

  const chooseRecentSearch = useCallback((value) => {
    setSearchQuery(value);
    setSearchFocused(true);
    setActiveTab('For You');
    setSelectedTag('');
    setSelectedAudio('');
    setSelectedPlace('');
  }, []);

  const openItem = useCallback((item) => {
    setViewerSlide(0);
    setSelectedItem(item);
  }, []);

  const closeItem = useCallback(() => {
    setSelectedItem(null);
    setViewerSlide(0);
  }, []);

  const handleRefresh = useCallback(() => {
    void loadExplore();
  }, [loadExplore]);

  const selectTag = useCallback((tag) => {
    setSelectedTag(tag);
    setSelectedAudio('');
    setSelectedPlace('');
    setActiveTab('Tags');
    setSearchFocused(false);
    recordRecentSearch(`#${tag}`);
  }, [recordRecentSearch]);

  const selectAudio = useCallback((title) => {
    setSelectedAudio(title);
    setSelectedTag('');
    setSelectedPlace('');
    setActiveTab('Audio');
    setSearchFocused(false);
    recordRecentSearch(title);
  }, [recordRecentSearch]);

  const selectPlace = useCallback((place) => {
    setSelectedPlace(place);
    setSelectedTag('');
    setSelectedAudio('');
    setActiveTab('Places');
    recordRecentSearch(place);
  }, [recordRecentSearch]);

  const updateQuery = useCallback((value) => {
    setSearchQuery(value);
    setSelectedTag('');
    setSelectedAudio('');
    setSelectedPlace('');
    setActiveTab('For You');
  }, []);

  const submitSearch = useCallback(() => {
    if (searchQuery.trim()) recordRecentSearch(searchQuery.trim());
    setSearchFocused(false);
  }, [recordRecentSearch, searchQuery]);

  const selectedMediaUrl = selectedItem?.type === 'reel'
    ? selectedItem.media_urls?.[viewerSlide] || selectedItem.tileUrl
    : selectedItem?.media_urls?.[viewerSlide] || selectedItem?.tileUrl;
  const selectedItemIsVideo = selectedItem?.type === 'reel' && selectedItem.media_type !== 'slideshow';

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- intentional: starts the load and shows its loading state.
    void loadExplore();
  }, [autoRefreshToken, loadExplore, refreshToken]);

  // Tapping the Search tab again resets the screen.
  const [handledRefreshToken, setHandledRefreshToken] = useState(refreshToken);
  if (refreshToken !== handledRefreshToken) {
    setHandledRefreshToken(refreshToken);
    if (refreshToken) {
      setSearchQuery('');
      setSearchFocused(false);
      setActiveTab('For You');
      setSelectedTag('');
      setSelectedAudio('');
      setSelectedPlace('');
    }
  }

  // Recent searches are kept on this device, per account.
  const [recentSearchesUserId, setRecentSearchesUserId] = useState(null);
  if (recentSearchesUserId !== userId) {
    setRecentSearchesUserId(userId);
    const stored = readRecentSearches(userId);
    setRecentSearches(stored.items);
    setRecentError(stored.error);
  }

  // People search: results are stored with the term they belong to, so a new term
  // shows the loading state until its own results arrive.
  const profileTerm = userId ? searchQuery.trim().replace(/^[@#]/, '') : '';
  const [profileSearch, setProfileSearch] = useState({ term: '', profiles: [], error: '' });
  const profileSearchDone = Boolean(profileTerm) && profileSearch.term === profileTerm;
  const matchingProfiles = profileSearchDone ? profileSearch.profiles : EMPTY_RESULT.data;
  const searchLoading = Boolean(profileTerm) && !profileSearchDone;
  const searchError = profileSearchDone ? profileSearch.error : '';

  useEffect(() => {
    if (!profileTerm) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const context = await getDiscoverContext();
        const travelers = await searchTravelers(supabase, { userId, ...context, term: profileTerm });
        if (!active) return;
        setProfileSearch({ term: profileTerm, profiles: travelers, error: '' });
      } catch (queryError) {
        if (!active) return;
        console.error('Explore profile search error:', queryError.message);
        setProfileSearch({ term: profileTerm, profiles: [], error: userError(`Could not search travelers.`, queryError) });
      }
    }, 140);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [getDiscoverContext, profileTerm, supabase, userId]);

  // Trips by CP-TRIP code, destination, title or starting city ("@name" searches people only).
  const tripQuery = searchQuery.trim();
  const tripQueryIsCode = isTripCode(tripQuery);
  const tripTerm = tripQueryIsCode ? '' : cleanSearchTerm(tripQuery);
  const tripSearchEnabled = Boolean(userId) && !tripQuery.startsWith('@') && !tripQuery.startsWith('#')
    && (tripQueryIsCode || tripTerm.length >= 2);
  const tripResults = tripSearchEnabled && tripSearch.query === tripQuery ? tripSearch.rows : EMPTY_RESULT.data;

  useEffect(() => {
    if (!tripSearchEnabled) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      let request;
      if (tripQueryIsCode) {
        request = supabase.from('trips').select(TRIP_COLUMNS).eq('trip_code', normalizeTripCode(tripQuery)).limit(1);
      } else {
        const term = tripTerm;
        request = supabase.from('trips').select(TRIP_COLUMNS)
          .eq('status', 'Planning')
          .gte('start_date', todayIST())
          .or(`destination.ilike.*${term}*,title.ilike.*${term}*,origin_city.ilike.*${term}*`)
          .order('start_date', { ascending: true })
          .limit(20);
      }
      const { data, error: tripError } = await request;
      if (!active) return;
      const blockedIds = new Set(viewerProfile?.blocked_users || []);
      setTripSearch({
        query: tripQuery,
        rows: tripError ? [] : (data || []).filter((trip) => !blockedIds.has(trip.creator_id))
      });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [supabase, tripQuery, tripQueryIsCode, tripSearchEnabled, tripTerm, viewerProfile?.blocked_users]);

  const rankedItems = useMemo(() => (
    [
      ...explorePosts.map((post) => ({ ...post, type: 'post' })),
      ...exploreReels.map((reel) => ({ ...reel, type: 'reel' }))
    ].sort((first, second) => (
      rankExploreItem(second) - rankExploreItem(first)
      || new Date(second.created_at).getTime() - new Date(first.created_at).getTime()
    ))
  ), [explorePosts, exploreReels]);

  // Default grid: "For You" puts posts and Reels that match your interests or places first;
  // a category chip shows only items about that topic.
  const exploreGridItems = useMemo(() => {
    if (exploreChip !== 'For You') {
      return rankedItems.filter((item) => matchesTopic(item, exploreChip));
    }
    const ownInterests = new Set(taste.interests.map((interest) => interest.toLowerCase()));
    return rankedItems.map((item, index) => {
      const words = topicText(item);
      const contentMatch = tasteScore(item, taste, words);
      const creatorShared = (item.creator_interests || []).filter((interest) => ownInterests.has(String(interest).toLowerCase())).length;
      const fit = contentMatch * 2 + Math.min(creatorShared, 3) * 0.5;
      return { item, index, score: (contentMatch > 0 ? 1000 : 0) + fit * 4 + rankExploreItem(item) };
    }).sort((first, second) => second.score - first.score || first.index - second.index).map(({ item }) => item);
  }, [exploreChip, rankedItems, taste]);

  const accountResults = useMemo(() => {
    const normalized = searchTerm.replace(/^@/, '');
    const byId = new Map(matchingProfiles.map((traveler) => [traveler.id, traveler]));
    return [...byId.values()].sort((first, second) => {
      const score = (profile) => {
        const username = (profile.username || '').toLowerCase();
        const fullName = (profile.full_name || '').toLowerCase();
        const tagMatch = [...profile.interests, ...profile.places].some((value) => value.toLowerCase().includes(normalized));
        return (username === normalized ? 4 : username.startsWith(normalized) ? 2 : 0)
          + (fullName === normalized ? 3 : fullName.startsWith(normalized) ? 1 : 0)
          + (tagMatch ? 1 : 0)
          + (followingUserIds.includes(profile.id) ? 0.25 : 0);
      };
      return score(second) - score(first);
    });
  }, [followingUserIds, matchingProfiles, searchTerm]);

  const hashtagResults = useMemo(() => {
    const counts = new Map();
    [...explorePosts, ...exploreReels].forEach((item) => {
      new Set(extractHashtags(item.caption)).forEach((tag) => {
        const key = tag.toLowerCase();
        const value = counts.get(key) || { name: tag, count: 0 };
        value.count += 1;
        counts.set(key, value);
      });
    });
    return [...counts.values()]
      .filter((tag) => !searchTerm || tag.name.toLowerCase().includes(searchTerm))
      .sort((first, second) => second.count - first.count || first.name.localeCompare(second.name));
  }, [explorePosts, exploreReels, searchTerm]);

  const audioResults = useMemo(() => {
    const tracks = new Map();
    exploreReels.forEach((reel) => {
      const title = String(reel.audio_track || '').trim();
      if (!title) return;
      const key = title.toLowerCase();
      const value = tracks.get(key) || { title, count: 0 };
      value.count += 1;
      tracks.set(key, value);
    });
    return [...tracks.values()]
      .filter((track) => track.title.toLowerCase().includes(searchTerm))
      .sort((first, second) => second.count - first.count || first.title.localeCompare(second.title));
  }, [exploreReels, searchTerm]);

  const placeResults = useMemo(() => {
    const places = new Map();
    [...explorePosts, ...exploreReels].forEach((item) => {
      const location = String(item.location || '').trim();
      if (!location) return;
      const key = location.toLowerCase();
      const value = places.get(key) || { name: location, count: 0 };
      value.count += 1;
      places.set(key, value);
    });
    return [...places.values()]
      .filter((place) => place.name.toLowerCase().includes(searchTerm))
      .sort((first, second) => second.count - first.count || first.name.localeCompare(second.name));
  }, [explorePosts, exploreReels, searchTerm]);

  const matchingItems = useMemo(() => rankedItems.filter((item) => {
    if (!searchTerm) return true;
    const searchable = [
      item.username, item.caption, item.location, item.audio_track, item.topic,
      ...extractHashtags(item.caption)
    ].filter(Boolean).join(' ').toLowerCase();
    return searchable.includes(searchTerm);
  }), [rankedItems, searchTerm]);

  const selectedItems = useMemo(() => {
    if (activeTab === 'Audio' && selectedAudio) {
      return rankedItems.filter((item) => item.type === 'reel'
        && (item.audio_track || '').toLowerCase() === selectedAudio.toLowerCase());
    }
    if (activeTab === 'Tags' && selectedTag) {
      return rankedItems.filter((item) => extractHashtags(item.caption)
        .some((tag) => tag.toLowerCase() === selectedTag.toLowerCase()));
    }
    if (activeTab === 'Places' && selectedPlace) {
      return rankedItems.filter((item) => (item.location || '').toLowerCase() === selectedPlace.toLowerCase());
    }
    return matchingItems;
  }, [activeTab, matchingItems, rankedItems, selectedAudio, selectedPlace, selectedTag]);

  const suggestions = useMemo(() => ({
    profiles: accountResults.slice(0, 3),
    tags: hashtagResults.slice(0, 3),
    audio: audioResults.slice(0, 3)
  }), [accountResults, audioResults, hashtagResults]);

  const hasSearchMatches = useMemo(() => activeTab === 'Trips'
    ? tripResults.length > 0
    : activeTab === 'Travelers'
    ? accountResults.length > 0
    : activeTab === 'Audio'
      ? selectedAudio ? selectedItems.length > 0 : audioResults.length > 0
      : activeTab === 'Tags'
        ? selectedTag ? selectedItems.length > 0 : hashtagResults.length > 0
        : activeTab === 'Places'
          ? selectedPlace ? selectedItems.length > 0 : placeResults.length > 0
          : accountResults.length > 0 || matchingItems.length > 0 || tripResults.length > 0,
  [accountResults.length, tripResults.length, activeTab, audioResults.length, hashtagResults.length, matchingItems.length, placeResults.length, selectedAudio, selectedItems.length, selectedPlace, selectedTag]);

  const renderTraveler = (traveler) => (
    <TravelerRow
      key={traveler.id}
      traveler={traveler}
      followState={followStateFor(traveler.id, followingUserIds, pendingFollowUserIds)}
      busy={followBusyIds.has(traveler.id)}
      onToggleFollow={toggleFollowFromCard}
      onMessage={onMessage}
      onOpenProfile={onOpenProfile}
    />
  );

  return (
    <section ref={scrollRef} className="relative flex h-full min-h-0 flex-col overflow-y-auto bg-black pb-20 text-white">
      <header className="sticky top-0 z-30 border-b border-zinc-900 bg-zinc-950/95 px-3 py-3 will-change-transform">
        <div className="flex items-center gap-2">
          <label className="relative min-w-0 flex-1">
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-[#8A8A8A]"><Search size={18} /></span>
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => updateQuery(event.target.value)}
              onFocus={() => setSearchFocused(true)}
              onKeyDown={(event) => { if (event.key === 'Enter') submitSearch(); }}
              placeholder="Search @username, destinations, interests, or CP-TRIP-001..."
              aria-label="Search @username, destinations, interests or trip IDs"
              className="cp-input h-11 w-full rounded-full pl-10 pr-4 text-sm"
            />
          </label>
          {searchFocused ? (
            <button type="button" onClick={() => setSearchFocused(false)} className="shrink-0 px-1 text-sm font-medium text-zinc-300">Cancel</button>
          ) : (
            <button
              type="button"
              aria-label="Saved posts and Reels"
              onClick={onOpenSaved}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.07] bg-white/[0.03] text-[#E5E7EB] transition hover:bg-white/[0.06] active:scale-95"
            >
              <Bookmark size={19} />
            </button>
          )}
        </div>
        {!isSearching && !searchFocused && (
          <div role="group" aria-label="Explore categories" className="native-scrollbar-hidden -mx-3 mt-2.5 flex gap-2 overflow-x-auto px-3">
            {EXPLORE_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                aria-pressed={exploreChip === chip}
                onClick={() => { setExploreChip(chip); scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }); }}
                className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-semibold transition duration-150 active:scale-95 ${exploreChip === chip ? 'bg-[#2563EB] text-white' : 'border border-white/[0.08] bg-white/[0.03] text-[#D1D5DB] hover:text-white'}`}
              >
                {chip}
              </button>
            ))}
          </div>
        )}
      </header>

      {error && (
        <div role="alert" className="mx-4 mt-4 rounded-xl border border-rose-900/70 bg-rose-950/30 p-3 text-sm text-rose-200">
          {error}
          <button onClick={handleRefresh} className="ml-2 font-semibold underline">Retry</button>
        </div>
      )}
      {recentError && <p role="alert" className="px-4 pt-3 text-xs text-rose-300">{recentError}</p>}
      {searchError && <p role="alert" className="px-4 pt-3 text-xs text-rose-300">{searchError}</p>}

      {searchFocused && !isSearching ? (
        <div className="px-4 py-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="m-0 text-base font-semibold">Recent searches</h2>
            {recentSearches.length > 0 && <button onClick={clearRecentSearches} className="text-xs font-semibold text-sky-400">Clear all</button>}
          </div>
          {recentSearches.length ? (
            <ul className="m-0 list-none p-0">
              {recentSearches.map((item) => (
                <li key={item} className="flex items-center gap-3">
                  <button onClick={() => chooseRecentSearch(item)} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-zinc-400"><RefreshCw size={15} /></span>
                    <span className="truncate text-sm text-zinc-200">{item}</span>
                  </button>
                  <button aria-label={`Remove ${item} from recent searches`} onClick={() => removeRecentSearch(item)} className="p-2 text-[#8A8A8A]"><X size={17} /></button>
                </li>
              ))}
            </ul>
          ) : <p className="py-4 text-sm text-[#8A8A8A]">No recent searches.</p>}
        </div>
      ) : isSearching ? (
        <>
          {searchFocused && (
            <div className="border-b border-zinc-900 px-4 py-3">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8A8A8A]">Suggestions</h2>
              {searchLoading && <SkeletonGroup label="Searching"><ListRowSkeleton rows={3} /></SkeletonGroup>}
              {!searchLoading && suggestions.profiles.length === 0 && suggestions.tags.length === 0 && suggestions.audio.length === 0 && (
                <p className="py-2 text-sm text-[#8A8A8A]">No suggestions yet.</p>
              )}
              {suggestions.profiles.map((profile) => (
                <button key={profile.id} onClick={() => { recordRecentSearch(`@${profile.username}`); setSearchFocused(false); onOpenProfile(profile.id); }} className="flex w-full items-center gap-3 py-2 text-left">
                  <UserRound size={17} className="shrink-0 text-zinc-400" />
                  <span className="min-w-0 flex-1 truncate text-sm">@{profile.username}</span>
                  <span className="truncate text-xs text-[#8A8A8A]">{profile.full_name}</span>
                </button>
              ))}
              {suggestions.tags.map((tag) => (
                <button key={tag.name} onClick={() => selectTag(tag.name)} className="flex w-full items-center gap-3 py-2 text-left">
                  <span className="w-[17px] text-center text-base font-semibold text-zinc-400">#</span>
                  <span className="text-sm">{tag.name}</span>
                </button>
              ))}
              {suggestions.audio.map((track) => (
                <button key={track.title} onClick={() => selectAudio(track.title)} className="flex w-full items-center gap-3 py-2 text-left">
                  <Music2 size={17} className="shrink-0 text-zinc-400" />
                  <span className="min-w-0 flex-1 truncate text-sm">{track.title}</span>
                  <span className="text-xs text-[#8A8A8A]">{track.count} Reels</span>
                </button>
              ))}
            </div>
          )}

          <nav aria-label="Search result filters" className="sticky top-[68px] z-20 flex overflow-x-auto border-b border-zinc-900 bg-black">
            {SEARCH_TABS.map((tab) => (
              <button key={tab} onClick={() => { setActiveTab(tab); setSearchFocused(false); }} className={`shrink-0 border-b-2 px-4 py-3 text-sm font-semibold ${activeTab === tab ? 'border-white text-white' : 'border-transparent text-[#8A8A8A]'}`}>
                {tab}
              </button>
            ))}
          </nav>

          {activeTab === 'For You' && (
            <>
              {accountResults.length > 0 && (
                <section aria-labelledby="search-travelers" className="border-b border-zinc-900 px-4 py-3">
                  <h2 id="search-travelers" className="py-1 text-sm font-semibold">Travelers</h2>
                  <div className="mt-2 space-y-3">{accountResults.slice(0, 3).map(renderTraveler)}</div>
                  {accountResults.length > 3 && (
                    <button type="button" onClick={() => setActiveTab('Travelers')} className="mt-2 py-1 text-xs font-semibold text-[#3B82F6]">See all {accountResults.length} travelers</button>
                  )}
                </section>
              )}
              {tripResults.length > 0 && (
                <section aria-labelledby="search-trips" className="border-b border-zinc-900 py-2">
                  <h2 id="search-trips" className="px-4 py-2 text-sm font-semibold">Trips</h2>
                  {tripResults.slice(0, 3).map((trip) => <TripResult key={trip.id} trip={trip} onOpen={(id) => { recordRecentSearch(searchQuery.trim()); onOpenTrip(id); }} />)}
                  {tripResults.length > 3 && <button type="button" onClick={() => setActiveTab('Trips')} className="px-4 py-2 text-xs font-semibold text-[#3B82F6]">See all {tripResults.length} trips</button>}
                </section>
              )}
              {matchingItems.length > 0 && (
                <section aria-labelledby="search-media" className="pt-2">
                  <h2 id="search-media" className="px-4 pb-2 pt-1 text-sm font-semibold">Reels &amp; Posts</h2>
                  <MediaGrid items={matchingItems} onOpen={openItem} />
                </section>
              )}
            </>
          )}

          {activeTab === 'Trips' && (
            <div className="divide-y divide-zinc-900">
              {tripResults.map((trip) => <TripResult key={trip.id} trip={trip} onOpen={(id) => { recordRecentSearch(searchQuery.trim()); onOpenTrip(id); }} />)}
            </div>
          )}

          {activeTab === 'Travelers' && accountResults.length > 0 && (
            <div className="space-y-3 px-4 py-3">{accountResults.map(renderTraveler)}</div>
          )}

          {activeTab === 'Audio' && (
            <>
              {!selectedAudio ? (
                <div className="divide-y divide-zinc-900">
                  {audioResults.map((track) => (
                    <button key={track.title} onClick={() => selectAudio(track.title)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                      <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-zinc-900 text-zinc-300"><Music2 size={20} /></span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{track.title}</span><span className="mt-1 block text-xs text-[#8A8A8A]">{track.count} Reels</span></span>
                    </button>
                  ))}
                </div>
              ) : (
                <div>
                  <button onClick={() => setSelectedAudio('')} className="flex items-center gap-2 px-4 py-3 text-sm font-semibold text-zinc-300"><ArrowLeft size={17} />{selectedAudio}</button>
                  {selectedItems.length > 0 && <MediaGrid items={selectedItems} onOpen={openItem} />}
                </div>
              )}
            </>
          )}

          {activeTab === 'Tags' && (
            <>
              {!selectedTag ? (
                <div className="divide-y divide-zinc-900">
                  {hashtagResults.map((tag) => (
                    <button key={tag.name} onClick={() => selectTag(tag.name)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-900 text-lg font-semibold">#</span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">#{tag.name}</span><span className="mt-1 block text-xs text-[#8A8A8A]">{tag.count} posts &amp; Reels</span></span>
                    </button>
                  ))}
                </div>
              ) : (
                <div>
                  <button onClick={() => setSelectedTag('')} className="flex items-center gap-2 px-4 py-3 text-sm font-semibold text-zinc-300"><ArrowLeft size={17} />#{selectedTag}</button>
                  {selectedItems.length > 0 && <MediaGrid items={selectedItems} onOpen={openItem} />}
                </div>
              )}
            </>
          )}

          {activeTab === 'Places' && (
            <>
              {!selectedPlace ? (
                <div className="divide-y divide-zinc-900">
                  {placeResults.map((place) => (
                    <button key={place.name} onClick={() => selectPlace(place.name)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-900 text-zinc-300"><MapPin size={19} /></span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{place.name}</span><span className="mt-1 block text-xs text-[#8A8A8A]">{place.count} posts &amp; Reels</span></span>
                    </button>
                  ))}
                </div>
              ) : (
                <div>
                  <button onClick={() => setSelectedPlace('')} className="flex items-center gap-2 px-4 py-3 text-sm font-semibold text-zinc-300"><ArrowLeft size={17} />{selectedPlace}</button>
                  {selectedItems.length > 0 && <MediaGrid items={selectedItems} onOpen={openItem} />}
                </div>
              )}
            </>
          )}

          {!searchLoading && !hasSearchMatches && (
            <div className="flex flex-col items-center px-6 py-16 text-center">
              <Search size={28} className="text-[#8A8A8A]" />
              <p className="mt-3 text-base font-semibold">No results found</p>
              <p className="mt-1 text-sm text-[#8A8A8A]">Try a name, an @username, an interest like Trekking, a destination like Manali or a trip ID like CP-TRIP-001.</p>
            </div>
          )}
        </>
      ) : (
        loading ? (
          <SkeletonGroup label="Loading Explore" className="mt-0.5"><GridSkeleton tiles={12} /></SkeletonGroup>
        ) : error ? (
          <div className="flex flex-1 items-center justify-center px-8 py-12 text-center text-sm text-[#8A8A8A]">
            Explore could not be loaded. Use Retry to try again.
          </div>
        ) : rankedItems.length === 0 ? (
          <EmptyState
            icon={Compass}
            title="Explore is waiting for the first public posts"
            description="When travellers share public posts and Reels, you’ll find them here."
            className="flex-1 py-16"
          />
        ) : exploreGridItems.length === 0 ? (
          <EmptyState
            icon={Compass}
            title={`No ${exploreChip} posts or Reels yet`}
            description="Try another category, or share your own trip moment."
            actionLabel="Show For You"
            onAction={() => setExploreChip('For You')}
            className="flex-1 py-16"
          />
        ) : (
          <div className="mt-0.5"><MediaGrid items={exploreGridItems} onOpen={openItem} /></div>
        )
      )}

      {selectedItem && (
        <div className="fixed inset-0 z-[100] flex flex-col bg-black">
          <header className="safe-top-header flex shrink-0 items-center gap-3 border-b border-zinc-900 bg-black px-4 pb-3">
            <button aria-label="Back to Explore" onClick={closeItem} className="text-white"><ArrowLeft size={21} /></button>
            <button onClick={() => { closeItem(); onOpenProfile(selectedItem.user_id); }} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-semibold">@{selectedItem.username || 'member'}</span>
              {selectedItem.location && <span className="block truncate text-xs text-[#8A8A8A]">{selectedItem.location}</span>}
            </button>
            {selectedItem.type === 'reel' && <Film size={19} className="text-zinc-300" />}
          </header>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-zinc-950">
            {selectedItemIsVideo && selectedMediaUrl ? (
              <video key={selectedMediaUrl} src={selectedMediaUrl} poster={selectedItem.cover_url || undefined} controls autoPlay playsInline className="max-h-full max-w-full" />
            ) : selectedMediaUrl ? (
              <img src={selectedMediaUrl} alt={selectedItem.caption || ''} loading="lazy" decoding="async" className="max-h-full max-w-full object-contain" />
            ) : <p className="text-sm text-[#8A8A8A]">Media unavailable.</p>}
            {selectedItem.type === 'post' && selectedItem.media_urls.length > 1 && (
              <>
                {viewerSlide > 0 && <button aria-label="Previous photo" onClick={() => setViewerSlide((slide) => slide - 1)} className="absolute left-3 rounded-full bg-black/60 p-2"><ArrowLeft size={19} /></button>}
                {viewerSlide < selectedItem.media_urls.length - 1 && <button aria-label="Next photo" onClick={() => setViewerSlide((slide) => slide + 1)} className="absolute right-3 rounded-full bg-black/60 p-2"><ArrowLeft size={19} className="rotate-180" /></button>}
              </>
            )}
          </div>
          <div className="shrink-0 space-y-2 border-t border-zinc-900 px-4 py-4">
            {selectedItem.type === 'reel' && selectedItem.audio_track && <p className="flex items-center gap-2 text-xs text-zinc-400"><Music2 size={14} />{selectedItem.audio_track}</p>}
            <p className="text-xs text-zinc-400"><span className="font-semibold text-white">@{selectedItem.username || 'member'}</span>{selectedItem.caption ? ` ${selectedItem.caption}` : ''}</p>
            <p className="text-xs text-[#8A8A8A]">
              {(Number(selectedItem.likes_count) || 0).toLocaleString()} likes
              {' · '}{(Number(selectedItem.comments_count) || 0).toLocaleString()} comments
              {selectedItem.type === 'reel' && ` · ${(Number(selectedItem.views_count) || 0).toLocaleString()} views`}
            </p>
            {selectedItem.type === 'post' && selectedItem.media_urls.length > 1 && <p className="text-center text-[11px] text-[#8A8A8A]">{viewerSlide + 1} / {selectedItem.media_urls.length}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
