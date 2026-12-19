import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, CalendarDays, ChevronRight, Compass, Film, Layers3, MapPin, Music2, Play, RefreshCw,
  Search, UserRound, Users, Wallet, X
} from 'lucide-react';
import {
  TRAVEL_INTERESTS, TRIP_COLUMNS, cleanSearchTerm, formatDateRange, formatINR, isTripCode, normalizeTripCode, spotsLeft, todayIST
} from './tripUtils';
import { EmptyState, GridSkeleton, ListRowSkeleton, Skeleton, SkeletonGroup, TripCodeBadge } from './travelUi';
import { ui } from './travelTheme';
import {
  fetchTravelersPage, hasTravelColumns, loadRecentActivity, loadViewerContext, searchTravelers, travelerMatches
} from './discoverApi';
import { TravelerRow } from './TravelerCards';
import { followStateFor, useFollowAction } from './followActions';

const POSTS_BUCKET = 'social-media';
const REELS_BUCKET = 'reels';
const SEARCH_TABS = ['For You', 'Trips', 'Travelers', 'Audio', 'Tags', 'Places'];
const EMPTY_RESULT = { data: [], error: null };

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
    <div className="grid grid-cols-3 gap-[2px]" style={{ gridAutoRows: 'min(33vw, 142px)' }}>
      {items.map((item, index) => {
        const isTall = index % 9 === 2 || index % 9 === 7;
        return (
          <button
            key={`${item.type}-${item.id}`}
            aria-label={`Open ${item.type === 'reel' ? 'Reel' : 'post'} by @${item.username || 'member'}`}
            onClick={() => onOpen(item)}
            className={`group relative min-w-0 overflow-hidden bg-zinc-900 text-left ${isTall ? 'row-span-2' : ''}`}
          >
            {item.tileUrl ? (
              item.type === 'reel' && item.media_type !== 'slideshow' ? (
                <video src={item.tileUrl} poster={item.cover_url || undefined} muted playsInline preload="metadata" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
              ) : (
                <img src={item.tileUrl} alt={item.caption || ''} loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
              )
            ) : <span className="flex h-full items-center justify-center text-zinc-600"><Compass size={24} /></span>}
            <span className="absolute inset-0 bg-black/0 transition group-hover:bg-black/10" />
            {item.type === 'reel' && (
              <span className="absolute right-2 top-2 text-white drop-shadow"><Play size={17} fill="currentColor" /></span>
            )}
            {item.type === 'post' && item.media_urls.length > 1 && (
              <span className="absolute right-2 top-2 text-white drop-shadow"><Layers3 size={17} /></span>
            )}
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
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F59E0B]/10 text-[#F59E0B]"><MapPin size={19} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5"><TripCodeBadge code={trip.trip_code} /><span className="truncate text-sm font-semibold text-white">{trip.title}</span></span>
        <span className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-zinc-400">
          <span>{trip.origin_city ? `${trip.origin_city} → ` : ''}{trip.destination}</span>
          <span className="flex items-center gap-1"><CalendarDays size={11} />{formatDateRange(trip)}</span>
          <span className="flex items-center gap-1"><Wallet size={11} />{formatINR(trip.budget_per_person)}</span>
          {trip.status === 'Planning' && <span className="text-[#F59E0B]">{left ? `${left} spot${left === 1 ? '' : 's'} left` : 'Full'}</span>}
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
  travelersRequest = null
}) {
  const [explorePosts, setExplorePosts] = useState([]);
  const [exploreReels, setExploreReels] = useState([]);
  const [matchingProfiles, setMatchingProfiles] = useState([]);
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
  const [searchLoading, setSearchLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchError, setSearchError] = useState('');
  const [recentError, setRecentError] = useState('');
  // Trip matches are stored with the query they answer, so stale results never show.
  const [tripSearch, setTripSearch] = useState({ query: '', rows: [] });
  // Discover Travelers: the default view when the search bar is empty.
  const [discoverView, setDiscoverView] = useState('travelers');
  const [discoverInterest, setDiscoverInterest] = useState('');
  const [discoverReload, setDiscoverReload] = useState(0);
  const [discover, setDiscover] = useState({ key: '', status: 'loading', travelers: [], page: 0, hasMore: false, error: '' });
  const [loadingMoreTravelers, setLoadingMoreTravelers] = useState(false);
  const [followBusyIds, toggleFollowFromCard] = useFollowAction(onToggleFollow);
  const discoverContextRef = useRef({ key: '', promise: null });
  const discoverRequestRef = useRef(0);
  const scrollRef = useRef(null);
  const [handledTravelersKey, setHandledTravelersKey] = useState(0);

  // "See all" from Connect: show the full Travelers directory, with no search text or interest filter.
  if (travelersRequest?.key && travelersRequest.key !== handledTravelersKey) {
    setHandledTravelersKey(travelersRequest.key);
    setSearchQuery('');
    setActiveTab('Travelers');
    setDiscoverView('travelers');
    setDiscoverInterest('');
    setSearchFocused(false);
    setSelectedItem(null);
  }
  useEffect(() => {
    if (handledTravelersKey) scrollRef.current?.scrollTo({ top: 0 });
  }, [handledTravelersKey]);

  const userId = currentUser?.id || '';
  const isSearching = searchQuery.trim().length > 0;
  const searchTerm = searchQuery.trim().replace(/^[@#]/, '').toLowerCase();
  const contextKey = `${userId}:${refreshToken}:${autoRefreshToken}:${discoverReload}`;
  const discoverKey = `${contextKey}:${discoverInterest}`;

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
      const profilesResult = profileIds.length
        ? await supabase.from('profiles')
          .select('id,username,full_name,avatar_url,is_private,privacy_settings,blocked_users,muted_users')
          .in('id', profileIds)
        : EMPTY_RESULT;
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
          media_urls: mediaUrls,
          cover_url: coverUrl,
          tileUrl: coverUrl || mediaUrls[0] || ''
        };
      }));
    } catch (loadError) {
      console.error('Explore load error:', loadError.message);
      setError(`Could not load Explore. ${loadError.message}`);
    } finally {
      setLoading(false);
    }
  }, [supabase, userId, viewerProfile]);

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
    setDiscoverReload((value) => value + 1);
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
    void loadExplore();
  }, [autoRefreshToken, loadExplore, refreshToken]);

  useEffect(() => {
    if (!refreshToken) return;
    setSearchQuery('');
    setSearchFocused(false);
    setActiveTab('For You');
    setSelectedTag('');
    setSelectedAudio('');
    setSelectedPlace('');
  }, [refreshToken]);

  useEffect(() => {
    if (!userId) {
      setRecentSearches([]);
      return;
    }
    try {
      const stored = window.localStorage.getItem(`caspian-pal:recent-searches:${userId}`);
      const parsed = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) {
        throw new Error('Stored recent searches have an invalid format.');
      }
      setRecentSearches(parsed.slice(0, 12));
      setRecentError('');
    } catch (storageError) {
      console.error('Recent search load error:', storageError);
      setRecentSearches([]);
      setRecentError('Recent searches could not be loaded from this device.');
    }
  }, [userId]);

  useEffect(() => {
    const term = searchQuery.trim().replace(/^[@#]/, '');
    if (!term || !userId) {
      setMatchingProfiles([]);
      setSearchLoading(false);
      setSearchError('');
      return undefined;
    }

    let active = true;
    setSearchLoading(true);
    setSearchError('');
    setMatchingProfiles([]);
    const timer = window.setTimeout(async () => {
      try {
        const context = await getDiscoverContext();
        const travelers = await searchTravelers(supabase, { userId, ...context, term });
        if (!active) return;
        setMatchingProfiles(travelers);
      } catch (queryError) {
        if (!active) return;
        console.error('Explore profile search error:', queryError.message);
        setSearchError(`Could not search travelers. ${queryError.message}`);
        setMatchingProfiles([]);
      } finally {
        if (active) setSearchLoading(false);
      }
    }, 140);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [getDiscoverContext, searchQuery, supabase, userId]);

  // Discover list: public travellers, most active and newest first, optionally by interest.
  useEffect(() => {
    if (!userId) return;
    discoverRequestRef.current += 1;
    const requestId = discoverRequestRef.current;
    getDiscoverContext()
      .then((context) => fetchTravelersPage(supabase, { userId, ...context, interest: discoverInterest }))
      .then((page) => {
        if (requestId !== discoverRequestRef.current) return;
        setDiscover({ key: discoverKey, status: 'ready', travelers: page.travelers, page: 0, hasMore: page.hasMore, error: '' });
      })
      .catch((loadError) => {
        if (requestId !== discoverRequestRef.current) return;
        console.error('Discover travelers error:', loadError?.message || loadError);
        setDiscover({ key: discoverKey, status: 'error', travelers: [], page: 0, hasMore: false, error: loadError?.message || 'Please try again.' });
      });
  }, [discoverInterest, discoverKey, getDiscoverContext, supabase, userId]);
  const discoverStatus = discover.key === discoverKey ? discover.status : 'loading';

  const loadMoreTravelers = useCallback(async () => {
    if (loadingMoreTravelers || !discover.hasMore || discover.key !== discoverKey) return;
    const requestId = discoverRequestRef.current;
    setLoadingMoreTravelers(true);
    try {
      const context = await getDiscoverContext();
      const next = await fetchTravelersPage(supabase, { userId, ...context, page: discover.page + 1, interest: discoverInterest });
      if (requestId !== discoverRequestRef.current) return;
      setDiscover((previous) => {
        const seen = new Set(previous.travelers.map((traveler) => traveler.id));
        return {
          ...previous,
          travelers: [...previous.travelers, ...next.travelers.filter((traveler) => !seen.has(traveler.id))],
          page: previous.page + 1,
          hasMore: next.hasMore,
          error: ''
        };
      });
    } catch (loadError) {
      if (requestId === discoverRequestRef.current) setDiscover((previous) => ({ ...previous, error: loadError?.message || 'Please try again.' }));
    } finally {
      setLoadingMoreTravelers(false);
    }
  }, [discover.hasMore, discover.key, discover.page, discoverInterest, discoverKey, getDiscoverContext, loadingMoreTravelers, supabase, userId]);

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

  const accountResults = useMemo(() => {
    const normalized = searchTerm.replace(/^@/, '');
    const byId = new Map(matchingProfiles.map((traveler) => [traveler.id, traveler]));
    // Partial destination/interest matches among travellers already loaded in Discover.
    if (normalized.length >= 2) {
      discover.travelers.forEach((traveler) => {
        if (!byId.has(traveler.id) && travelerMatches(traveler, normalized)) byId.set(traveler.id, traveler);
      });
    }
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
  }, [discover.travelers, followingUserIds, matchingProfiles, searchTerm]);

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

  const discoverPanel = (
    <section aria-label="Discover travelers" className="px-4 pb-6 pt-4">
      <div className="mb-3">
        <h2 className="text-lg font-extrabold tracking-[-0.02em] text-[#F3F4F6]">Discover Travelers</h2>
        <p className="mt-0.5 text-xs text-[#9CA3AF]">Public members on Caspian. Follow them or say hello, no @username needed.</p>
      </div>
      {hasTravelColumns() && (
        <div role="group" aria-label="Filter travelers by interest" className="native-scrollbar-hidden -mx-4 mb-3 flex gap-2 overflow-x-auto px-4">
          {['', ...TRAVEL_INTERESTS].map((interest) => (
            <button
              key={interest || 'all'}
              type="button"
              aria-pressed={discoverInterest === interest}
              onClick={() => setDiscoverInterest(interest)}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition duration-150 active:scale-95 ${discoverInterest === interest ? 'border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#FBBF24]' : 'border-white/[0.07] bg-white/[0.02] text-[#9CA3AF] hover:text-[#F3F4F6]'}`}
            >
              {interest || 'All'}
            </button>
          ))}
        </div>
      )}
      {discoverStatus === 'loading' && (
        <SkeletonGroup label="Loading travelers" className="space-y-3">
          {[0, 1, 2, 3].map((index) => <Skeleton key={index} className="h-[138px] rounded-2xl" />)}
        </SkeletonGroup>
      )}
      {discoverStatus === 'error' && (
        <div role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          Could not load travelers. {discover.error}
          <button type="button" onClick={() => setDiscoverReload((value) => value + 1)} className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-rose-100"><RefreshCw size={13} />Try again</button>
        </div>
      )}
      {discoverStatus === 'ready' && discover.travelers.length === 0 && (
        <EmptyState
          icon={Users}
          title={discoverInterest ? `No public travelers into ${discoverInterest} yet` : 'No other travelers here yet'}
          description={discoverInterest ? 'Try another interest, or see everyone on Caspian.' : 'When more people join Caspian, they will show up here.'}
          actionLabel={discoverInterest ? 'Show all travelers' : ''}
          onAction={() => setDiscoverInterest('')}
          className="py-10"
        />
      )}
      {discoverStatus === 'ready' && discover.travelers.length > 0 && (
        <div className="space-y-3">{discover.travelers.map(renderTraveler)}</div>
      )}
      {discoverStatus === 'ready' && discover.error && discover.travelers.length > 0 && (
        <p role="alert" className="mt-3 text-center text-xs text-rose-300">Could not load more travelers. {discover.error}</p>
      )}
      {discoverStatus === 'ready' && discover.hasMore && (
        <button type="button" disabled={loadingMoreTravelers} onClick={() => void loadMoreTravelers()} className={`${ui.secondary} mt-4 h-11 w-full text-sm`}>
          {loadingMoreTravelers ? 'Loading…' : 'Show more travelers'}
        </button>
      )}
    </section>
  );

  return (
    <section ref={scrollRef} className="relative flex h-full min-h-0 flex-col overflow-y-auto bg-black pb-20 text-white">
      <header className="sticky top-0 z-30 border-b border-zinc-900 bg-zinc-950/95 px-3 py-3 will-change-transform">
        <div className="flex items-center gap-2">
          <label className="relative min-w-0 flex-1">
            <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              value={searchQuery}
              onChange={(event) => updateQuery(event.target.value)}
              onFocus={() => setSearchFocused(true)}
              onKeyDown={(event) => { if (event.key === 'Enter') submitSearch(); }}
              placeholder="Travelers, destinations, interests or CP-TRIP-001"
              aria-label="Search travelers, destinations, interests or trip IDs"
              className="cp-input h-11 w-full rounded-xl pl-10 pr-3 text-sm"
            />
          </label>
          <button aria-label="Refresh Explore" onClick={handleRefresh} disabled={loading} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-zinc-200 disabled:opacity-50">
            <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
          </button>
          {searchFocused && (
            <button onClick={() => setSearchFocused(false)} className="shrink-0 px-1 text-sm font-medium text-zinc-300">Cancel</button>
          )}
        </div>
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
                  <button aria-label={`Remove ${item} from recent searches`} onClick={() => removeRecentSearch(item)} className="p-2 text-zinc-500"><X size={17} /></button>
                </li>
              ))}
            </ul>
          ) : <p className="py-4 text-sm text-zinc-500">No recent searches.</p>}
        </div>
      ) : isSearching ? (
        <>
          {searchFocused && (
            <div className="border-b border-zinc-900 px-4 py-3">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Suggestions</h2>
              {searchLoading && <SkeletonGroup label="Searching"><ListRowSkeleton rows={3} /></SkeletonGroup>}
              {!searchLoading && suggestions.profiles.length === 0 && suggestions.tags.length === 0 && suggestions.audio.length === 0 && (
                <p className="py-2 text-sm text-zinc-500">No suggestions yet.</p>
              )}
              {suggestions.profiles.map((profile) => (
                <button key={profile.id} onClick={() => { recordRecentSearch(`@${profile.username}`); setSearchFocused(false); onOpenProfile(profile.id); }} className="flex w-full items-center gap-3 py-2 text-left">
                  <UserRound size={17} className="shrink-0 text-zinc-400" />
                  <span className="min-w-0 flex-1 truncate text-sm">@{profile.username}</span>
                  <span className="truncate text-xs text-zinc-500">{profile.full_name}</span>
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
                  <span className="text-xs text-zinc-500">{track.count} Reels</span>
                </button>
              ))}
            </div>
          )}

          <nav aria-label="Search result filters" className="sticky top-[68px] z-20 flex overflow-x-auto border-b border-zinc-900 bg-black">
            {SEARCH_TABS.map((tab) => (
              <button key={tab} onClick={() => { setActiveTab(tab); setSearchFocused(false); }} className={`shrink-0 border-b-2 px-4 py-3 text-sm font-semibold ${activeTab === tab ? 'border-white text-white' : 'border-transparent text-zinc-500'}`}>
                {tab}
              </button>
            ))}
          </nav>

          {activeTab === 'For You' && (
            <>
              {tripResults.length > 0 && (
                <section className="border-b border-zinc-900 py-2">
                  <h2 className="px-4 py-2 text-sm font-semibold">Trips</h2>
                  {tripResults.slice(0, 3).map((trip) => <TripResult key={trip.id} trip={trip} onOpen={(id) => { recordRecentSearch(searchQuery.trim()); onOpenTrip(id); }} />)}
                  {tripResults.length > 3 && <button type="button" onClick={() => setActiveTab('Trips')} className="px-4 py-2 text-xs font-semibold text-[#F59E0B]">See all {tripResults.length} trips</button>}
                </section>
              )}
              {accountResults.length > 0 && (
                <section className="border-b border-zinc-900 px-4 py-3">
                  <h2 className="py-1 text-sm font-semibold">Travelers</h2>
                  <div className="mt-2 space-y-3">{accountResults.slice(0, 3).map(renderTraveler)}</div>
                  {accountResults.length > 3 && (
                    <button type="button" onClick={() => setActiveTab('Travelers')} className="mt-2 py-1 text-xs font-semibold text-[#F59E0B]">See all {accountResults.length} travelers</button>
                  )}
                </section>
              )}
              {matchingItems.length > 0 && <MediaGrid items={matchingItems} onOpen={openItem} />}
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
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{track.title}</span><span className="mt-1 block text-xs text-zinc-500">{track.count} Reels</span></span>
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
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">#{tag.name}</span><span className="mt-1 block text-xs text-zinc-500">{tag.count} posts &amp; Reels</span></span>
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
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{place.name}</span><span className="mt-1 block text-xs text-zinc-500">{place.count} posts &amp; Reels</span></span>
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
              <Search size={28} className="text-zinc-500" />
              <p className="mt-3 text-base font-semibold">No results found</p>
              <p className="mt-1 text-sm text-zinc-500">Try a name, an @username, an interest like Trekking, a destination like Manali or a trip ID like CP-TRIP-001.</p>
            </div>
          )}
        </>
      ) : (
        <>
          <div role="tablist" aria-label="Explore" className="mx-4 mt-3 grid grid-cols-2 gap-1 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-1">
            {[['travelers', 'Travelers', Users], ['media', 'Posts & Reels', Compass]].map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={discoverView === key}
                onClick={() => setDiscoverView(key)}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition duration-200 active:scale-95 ${discoverView === key ? 'bg-[#F59E0B] text-[#07090E] shadow-[0_2px_12px_rgba(245,158,11,0.3)]' : 'text-[#9CA3AF] hover:bg-white/[0.04] hover:text-[#F3F4F6]'}`}
              >
                <Icon size={15} aria-hidden />{label}
              </button>
            ))}
          </div>
          {discoverView === 'travelers' ? discoverPanel : loading ? (
            <SkeletonGroup label="Loading Explore" className="mt-3"><GridSkeleton tiles={12} /></SkeletonGroup>
          ) : error ? (
            <div className="flex flex-1 items-center justify-center px-8 py-12 text-center text-sm text-zinc-500">
              Explore could not be loaded. Use Retry to try again.
            </div>
          ) : rankedItems.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-8 py-16 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full border border-zinc-800 text-zinc-300"><Compass size={29} /></span>
              <h2 className="mt-4 text-base font-semibold">Explore is waiting for the first public posts</h2>
              <p className="mt-2 text-sm text-zinc-500">When public posts and Reels are shared, you’ll find them here.</p>
            </div>
          ) : (
            <div className="mt-3"><MediaGrid items={rankedItems} onOpen={openItem} /></div>
          )}
        </>
      )}

      {selectedItem && (
        <div className="fixed inset-0 z-[100] flex flex-col bg-black">
          <header className="safe-top-header flex shrink-0 items-center gap-3 border-b border-zinc-900 bg-black px-4 pb-3">
            <button aria-label="Back to Explore" onClick={closeItem} className="text-white"><ArrowLeft size={21} /></button>
            <button onClick={() => { closeItem(); onOpenProfile(selectedItem.user_id); }} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-semibold">@{selectedItem.username || 'member'}</span>
              {selectedItem.location && <span className="block truncate text-xs text-zinc-500">{selectedItem.location}</span>}
            </button>
            {selectedItem.type === 'reel' && <Film size={19} className="text-zinc-300" />}
          </header>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-zinc-950">
            {selectedItemIsVideo && selectedMediaUrl ? (
              <video key={selectedMediaUrl} src={selectedMediaUrl} poster={selectedItem.cover_url || undefined} controls autoPlay playsInline className="max-h-full max-w-full" />
            ) : selectedMediaUrl ? (
              <img src={selectedMediaUrl} alt={selectedItem.caption || ''} loading="lazy" decoding="async" className="max-h-full max-w-full object-contain" />
            ) : <p className="text-sm text-zinc-500">Media unavailable.</p>}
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
            <p className="text-xs text-zinc-500">
              {(Number(selectedItem.likes_count) || 0).toLocaleString()} likes
              {' · '}{(Number(selectedItem.comments_count) || 0).toLocaleString()} comments
              {selectedItem.type === 'reel' && ` · ${(Number(selectedItem.views_count) || 0).toLocaleString()} views`}
            </p>
            {selectedItem.type === 'post' && selectedItem.media_urls.length > 1 && <p className="text-center text-[11px] text-zinc-500">{viewerSlide + 1} / {selectedItem.media_urls.length}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
