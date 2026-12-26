import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark, CalendarDays, Check, ChevronDown, Compass, Eye, Hash, Heart, MapPin, Music2, Search, X
} from 'lucide-react';
import {
  EmptyState, GridSkeleton, ListRowSkeleton, Sheet, SkeletonGroup, TravellerAvatar, VerifiedBadge
} from './travelUi';
import { FollowButton } from './TravelerCards';
import { followStateFor, useFollowAction } from './followActions';
import { POPULAR_DESTINATIONS, formatDateRange, seatsLabel, tripTitleOf } from './tripUtils';
import { userError } from './userMessages';
import { useBackLayer } from './backStack';
import { useHiddenAuthors } from './hiddenAuthors';
import {
  EMPTY_RESULTS, EXPLORE_PAGE, SEARCH_TABS, destinationFor, fetchExploreGrid, mixTiles, searchCaspian
} from './searchApi';
import { categoryLabel, compactCount } from './reels/reelsApi';
import { tripCoverFor } from './trips/tripCovers';
import { CATEGORIES, FOR_YOU_CHIP, searchChipFor } from './reels/reelCategories';
import TripRow from './search/TripRow';
import { LensTabs, PlacesLens, TravellersLens, TripsLens } from './search/TravelLenses';
import { EMPTY_FINDER } from './search/travelPartners';
import { CategoryIcon } from './reels/ReelCategoryPicker';

const ReelsSection = lazy(() => import('./ReelsSection'));
const PostViewer = lazy(() => import('./PostViewer'));
const ReelAudioSheet = lazy(() => import('./reels/ReelAudioSheet'));

const RECENT_LIMIT = 12;
const PLAYLIST_LIMIT = 60;
const EXPLORE_LOADING = Object.freeze({ key: '', items: [], status: 'loading', error: '', hasMore: false, loadingMore: false });
const TABS_FOR = {
  account: ['Top', 'Travellers'],
  tag: ['Top', 'Reels', 'Posts', 'Tags'],
  all: SEARCH_TABS
};
const TAB_COUNT_KEY = { Travellers: 'accounts', Trips: 'trips', Reels: 'reels', Posts: 'posts', Places: 'places', Tags: 'tags', Audio: 'audio' };

const recentKey = (userId) => `caspian-pal:recent-searches:${userId}`;

// This account's recent searches on this device.
function readRecentSearches(userId) {
  if (!userId) return { items: [], error: '' };
  try {
    const stored = window.localStorage.getItem(recentKey(userId));
    const parsed = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) throw new Error('Stored recent searches have an invalid format.');
    return { items: parsed.slice(0, RECENT_LIMIT), error: '' };
  } catch (storageError) {
    console.error('Recent search load error:', storageError);
    return { items: [], error: 'Recent searches could not be loaded from this device.' };
  }
}

const plural = (count, one, many = `${one}s`) => `${compactCount(count)} ${Number(count) === 1 ? one : many}`;
const plain = (value) => String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim();
const countLine = (parts) => parts.filter(([count]) => Number(count) > 0).map(([count, one, many]) => plural(count, one, many)).join(' · ');

// Tiles stay uniform: the picture and a small view or like count, nothing in the corners.
function MediaGrid({ items, onOpen }) {
  return (
    <div className="grid grid-cols-3 gap-px">
      {items.map((item) => {
        const isAlbum = !item.isReel && item.media_urls.length > 1;
        return (
          <button
            key={`${item.kind}-${item.id}`}
            type="button"
            aria-label={`Open ${item.isReel ? 'Reel' : isAlbum ? 'album' : 'post'} by ${item.username || 'member'}`}
            onClick={() => onOpen(item)}
            className="relative aspect-[3/4] min-w-0 overflow-hidden bg-zinc-900 text-left active:opacity-80"
          >
            {item.tileUrl ? (
              item.isVideo && !item.cover_url ? (
                // No cover: the first frame of the video is the thumbnail.
                <video src={`${item.tileUrl}#t=0.1`} muted playsInline preload="metadata" aria-hidden className="h-full w-full object-cover" />
              ) : (
                <img src={item.tileUrl} alt={item.caption || ''} loading="lazy" decoding="async" className="h-full w-full object-cover" />
              )
            ) : <span className="flex h-full items-center justify-center text-zinc-600"><Compass size={22} aria-hidden /></span>}
            <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-[linear-gradient(to_top,rgba(0,0,0,0.55),rgba(0,0,0,0))]" />
            <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[11px] font-semibold tabular-nums text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]">
              {item.isReel ? <Eye size={13} aria-hidden /> : <Heart size={12} fill="currentColor" aria-hidden />}
              {compactCount(item.isReel ? item.views_count : item.likes_count)}
              <span className="sr-only">{item.isReel ? ' views' : ' likes'}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

const MENU_ITEMS = [{ id: '', label: 'All', note: FOR_YOU_CHIP, chip: FOR_YOU_CHIP }, ...CATEGORIES.map((item) => ({ ...item, chip: item.label }))];

/** Every Search category in one list: All (For You) first, the active one ticked. */
function CategoryMenu({ chip, onPick, onClose }) {
  return (
    <Sheet title="Choose a category" onClose={onClose}>
      <div role="radiogroup" aria-label="Category" className="-mx-2 pb-1">
        {MENU_ITEMS.map((item) => {
          const on = chip === item.chip;
          return (
            <button
              key={item.chip}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onPick(item.chip)}
              className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-2 py-1 text-left transition-colors duration-150 active:bg-white/[0.08] ${on ? 'bg-[#2563EB]/[0.14]' : 'hover:bg-white/[0.04]'}`}
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${on ? 'bg-[#2563EB] text-white' : 'bg-white/[0.06] text-cp-ink-2'}`}>
                <CategoryIcon id={item.id} size={17} strokeWidth={2} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold leading-5 text-cp-ink">{item.label}</span>
                {item.note && <span className="block truncate text-xs leading-4 text-cp-sub">{item.note}</span>}
              </span>
              {on && <Check size={18} strokeWidth={2.4} className="shrink-0 text-cp-link" aria-hidden />}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

function AccountRow({ account, followState, busy, isSelf, onToggleFollow, onOpen }) {
  const name = account.full_name || account.username;
  const places = account.visited_places || [];
  const detail = account.bio?.trim()
    || (places.length ? `Been to ${places.slice(0, 2).join(', ')}${places.length > 2 ? ` and ${places.length - 2} more` : ''}` : '')
    || (account.is_private ? 'Private account' : '');
  return (
    <li className="flex min-w-0 items-center gap-3 px-4 py-2.5">
      <button type="button" onClick={() => onOpen(account)} className="flex min-w-0 flex-1 items-center gap-3 text-left transition-transform duration-150 active:scale-[0.98]">
        <TravellerAvatar profile={account} size="h-12 w-12" className="text-sm ring-1 ring-white/10" />
        <span className="min-w-0">
          <span className="flex min-w-0 items-center gap-1 text-sm font-semibold text-cp-ink">
            <span className="truncate">{name}</span>
            <VerifiedBadge verified={account.is_verified} size={13} />
          </span>
          <span className="block truncate text-xs text-cp-sub">{account.username}{account.follows_you ? ' · Follows you' : ''}</span>
          {detail && <span className="block truncate text-xs text-cp-faint">{detail}</span>}
        </span>
      </button>
      {!isSelf && (
        <FollowButton state={followState} busy={busy} username={account.username} onClick={() => void onToggleFollow(account.id)} className="w-[6.5rem] shrink-0" />
      )}
    </li>
  );
}

function ListRow({ icon, title, detail, onClick, round = true }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left transition-colors active:bg-white/[0.04]">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center bg-cp-raised text-cp-ink-3 ${round ? 'rounded-full' : 'rounded-lg'}`}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-white">{title}</span>
          {detail && <span className="mt-0.5 block truncate text-xs text-cp-faint">{detail}</span>}
        </span>
      </button>
    </li>
  );
}

function SectionHead({ id, title, action = '', onAction }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 pb-1 pt-3">
      <h2 id={id} className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-white">{title}</h2>
      {action && <button type="button" onClick={onAction} className="shrink-0 text-xs font-semibold text-cp-link">{action}</button>}
    </div>
  );
}

const chipClass = 'flex h-8 max-w-full shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-[13px] font-medium text-cp-ink-2 transition active:scale-95';

function HubCard({ name, trips, counts, onOpenTrip, onTab }) {
  const upcoming = trips.slice(0, 2);
  const summary = countLine([[trips.length, 'upcoming trip'], [counts.reels, 'Reel'], [counts.posts, 'post']]);
  return (
    <section aria-labelledby="destination-hub" className="border-b border-cp-line pb-4">
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-cp-card">
        <img src={tripCoverFor(name)} alt="" decoding="async" className="h-full w-full object-cover" />
        <div className="absolute inset-x-0 bottom-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.78),rgba(0,0,0,0.3)_60%,transparent)] px-4 pb-3.5 pt-12 text-white">
          <h2 id="destination-hub" className="m-0 truncate text-[26px] font-bold leading-tight tracking-[-0.02em] text-white">{name}</h2>
          <p className="m-0 mt-0.5 truncate text-[13px] tabular-nums text-white/80">{summary || 'No trips or posts here yet'}</p>
        </div>
      </div>
      {upcoming.length > 0 && (
        <ul className="m-0 list-none p-0">
          {upcoming.map((trip) => {
            return (
              <li key={trip.id}>
                <button type="button" onClick={() => onOpenTrip(trip)} className="flex w-full min-w-0 items-center gap-3 border-b border-cp-line px-4 py-3 text-left active:bg-white/[0.04]">
                  <CalendarDays size={18} strokeWidth={1.75} aria-hidden className="shrink-0 text-cp-faint" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-white">{tripTitleOf(trip)}</span>
                    <span className="block truncate text-xs tabular-nums text-cp-sub">
                      {formatDateRange(trip)} · {trip.status === 'Planning' ? seatsLabel(trip) : trip.status}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-3 grid grid-cols-3 gap-2 px-4">
        {[['Trips', trips.length], ['Reels', counts.reels], ['Posts', counts.posts]].map(([label, count]) => (
          <button key={label} type="button" onClick={() => onTab(label)} className="h-9 min-w-0 rounded-full bg-cp-raised px-2 text-[13px] font-semibold text-white active:scale-95 cp-hit">
            {label} <span className="tabular-nums text-cp-faint">{compactCount(count || 0)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * The Search tab. Explore: For You and a category menu over a ranked grid of posts and Reels. Focused with
 * nothing typed: recent searches (kept per account on this device) and trending destinations and
 * hashtags. Typing searches accounts, trips, places, Reels, posts, tags and named audio, with a
 * Destination Hub for a place like Manali. Reels open in the full Reels player and posts in a
 * post viewer; Back, the Android back button or Escape closes them.
 */
export default function SearchSection({
  currentUser,
  supabase,
  isActive = true,
  refreshToken = 0,
  autoRefreshToken = 0,
  followingUserIds = [],
  pendingFollowUserIds = [],
  onToggleFollow = () => {},
  onOpenProfile = () => {},
  onOpenTrip = () => {},
  onOpenSaved = () => {},
  onUseAudio = () => {},
  onCreateTrip = null,
  tagRequest = null
}) {
  const userId = currentUser?.id || '';
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [tab, setTab] = useState('Top');
  // Discover (the grid), Trips, Places or Travellers, and the destination and dates the Trips and
  // Travellers sections search by.
  const [lens, setLens] = useState('discover');
  const [finder, setFinder] = useState(EMPTY_FINDER);
  const [chip, setChip] = useState(FOR_YOU_CHIP);
  const [categoryMenu, setCategoryMenu] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [explore, setExplore] = useState(EXPLORE_LOADING);
  const [results, setResults] = useState({ ...EMPTY_RESULTS, status: 'idle', error: '' });
  const [trending, setTrending] = useState({ key: '', destinations: [], tags: [] });
  const [recent, setRecent] = useState([]);
  const [recentError, setRecentError] = useState('');
  const [hubPlace, setHubPlace] = useState('');
  const [reelViewer, setReelViewer] = useState(null);
  const [postViewer, setPostViewer] = useState(null);
  const [audioSheet, setAudioSheet] = useState(null);
  const [followBusyIds, toggleFollowFromCard] = useFollowAction(onToggleFollow);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const sentinelRef = useRef(null);
  const exploreRef = useRef(EXPLORE_LOADING);
  const loadingMore = useRef(false);

  const trimmed = query.trim();
  const searching = trimmed.length > 0;

  // ---- Reset when the Search tab is tapped again, and per-account recent searches ----
  const [handledRefresh, setHandledRefresh] = useState(refreshToken);
  if (refreshToken !== handledRefresh) {
    setHandledRefresh(refreshToken);
    if (refreshToken) {
      setQuery('');
      setFocused(false);
      setTab('Top');
      setLens('discover');
      setHubPlace('');
      setReelViewer(null);
      setPostViewer(null);
      setAudioSheet(null);
    }
  }
  const [recentUserId, setRecentUserId] = useState(null);
  if (recentUserId !== userId) {
    setRecentUserId(userId);
    const stored = readRecentSearches(userId);
    setRecent(stored.items);
    setRecentError(stored.error);
  }

  const saveRecent = useCallback((next) => {
    setRecent(next);
    try {
      if (next.length) window.localStorage.setItem(recentKey(userId), JSON.stringify(next));
      else window.localStorage.removeItem(recentKey(userId));
      setRecentError('');
    } catch (storageError) {
      console.error('Recent search save error:', storageError);
      setRecentError('Recent searches could not be saved on this device.');
    }
  }, [userId]);
  const remember = useCallback((value) => {
    const term = String(value || '').trim();
    if (!term || !userId) return;
    saveRecent([term, ...recent.filter((item) => item.toLowerCase() !== term.toLowerCase())].slice(0, RECENT_LIMIT));
  }, [recent, saveRecent, userId]);

  // ---- Explore grid ----
  const exploreKey = `${userId}|${chip}|${refreshToken}|${autoRefreshToken}|${reloadToken}`;
  const exploreState = explore.key === exploreKey ? explore : EXPLORE_LOADING;
  // Paging counts what was loaded, before people you blocked or muted are taken out.
  useEffect(() => { exploreRef.current = exploreState; });
  // Someone you block or mute anywhere in the app leaves these results at once.
  const { hidden: hiddenAuthors } = useHiddenAuthors();
  const exploreView = useMemo(() => (hiddenAuthors.size
    ? { ...exploreState, items: exploreState.items.filter((item) => !hiddenAuthors.has(item.user_id)) }
    : exploreState), [exploreState, hiddenAuthors]);

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    loadingMore.current = false;
    void fetchExploreGrid(supabase, { chip }).then(({ items, error, note }) => {
      if (cancelled) return;
      setExplore({
        key: exploreKey,
        items,
        status: error ? 'error' : 'ready',
        error: error ? note || userError('Explore could not load.', error) : '',
        hasMore: !error && items.length >= EXPLORE_PAGE,
        loadingMore: false
      });
    });
    return () => { cancelled = true; };
  }, [chip, exploreKey, supabase, userId]);

  const loadMoreExplore = useCallback(async () => {
    const current = exploreRef.current;
    if (current.status !== 'ready' || !current.hasMore || loadingMore.current) return;
    loadingMore.current = true;
    setExplore((state) => (state.key === current.key ? { ...state, loadingMore: true } : state));
    const { items, error } = await fetchExploreGrid(supabase, { chip, offset: current.items.length });
    loadingMore.current = false;
    setExplore((state) => {
      if (state.key !== current.key) return state;
      const known = new Set(state.items.map((item) => `${item.kind}-${item.id}`));
      const fresh = items.filter((item) => !known.has(`${item.kind}-${item.id}`));
      return { ...state, loadingMore: false, items: [...state.items, ...fresh], hasMore: !error && fresh.length > 0 && items.length >= EXPLORE_PAGE };
    });
  }, [chip, supabase]);

  const showExplore = !searching && !focused;
  const showDiscover = showExplore && lens === 'discover';
  // In Trips and Travellers the search bar takes the destination, so there is one search bar.
  const destinationMode = showExplore && (lens === 'trips' || lens === 'travellers');
  const activeCategory = CATEGORIES.find((item) => item.label === chip) || null;
  useEffect(() => {
    const node = sentinelRef.current;
    if (!showDiscover || !node || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMoreExplore();
    }, { root: scrollRef.current, rootMargin: '600px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [exploreView.hasMore, exploreView.status, loadMoreExplore, showDiscover]);

  const pickLens = useCallback((next) => {
    setLens(next);
    setCategoryMenu(false);
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);

  const pickChip = useCallback((next) => {
    setCategoryMenu(false);
    setChip(next);
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);

  // ---- Typed search (results are kept with the query they answer, so stale ones never show) ----
  const [searchRetry, setSearchRetry] = useState(0);
  useEffect(() => {
    if (!userId || !trimmed) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const next = await searchCaspian(supabase, trimmed, 24);
      if (cancelled) return;
      setResults({ ...next, status: next.error ? 'error' : 'ready', error: next.error ? next.note || userError('Search could not finish.', next.error) : '' });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchRetry, supabase, trimmed, userId]);
  const resultsView = results.query === trimmed ? results : null;
  const view = useMemo(() => {
    if (!resultsView) return { ...EMPTY_RESULTS, status: 'loading', error: '' };
    if (!hiddenAuthors.size) return resultsView;
    const shown = (id) => !hiddenAuthors.has(id);
    return {
      ...resultsView,
      accounts: (resultsView.accounts || []).filter((account) => shown(account.id)),
      trips: (resultsView.trips || []).filter((trip) => shown(trip.creator_id)),
      posts: (resultsView.posts || []).filter((tile) => shown(tile.user_id)),
      reels: (resultsView.reels || []).filter((tile) => shown(tile.user_id))
    };
  }, [hiddenAuthors, resultsView]);

  // Trending destinations and hashtags for the focused, empty search box.
  const trendingKey = `${userId}|${refreshToken}`;
  useEffect(() => {
    if (!userId || !(focused || lens === 'places') || trending.key === trendingKey) return undefined;
    let cancelled = false;
    void searchCaspian(supabase, '', 10).then((next) => {
      if (!cancelled) setTrending({ key: trendingKey, destinations: next.trendingDestinations, tags: next.trendingTags });
    });
    return () => { cancelled = true; };
  }, [focused, lens, supabase, trending.key, trendingKey, userId]);
  // Places: trending destinations first, then popular ones, a dozen in all.
  const placeTiles = useMemo(() => {
    const seen = new Set();
    return [...trending.destinations, ...POPULAR_DESTINATIONS.map((name) => ({ name }))]
      .filter((place) => {
        const key = plain(place.name);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 12);
  }, [trending.destinations]);
  const trendingDestinations = trending.destinations.length
    ? trending.destinations
    : POPULAR_DESTINATIONS.slice(0, 8).map((name) => ({ name }));

  // ---- Actions ----
  const runSearch = useCallback((value, { place = '' } = {}) => {
    setQuery(value);
    setTab('Top');
    setHubPlace(place);
    setFocused(false);
    inputRef.current?.blur();
    remember(value);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [remember]);

  const cancelSearch = useCallback(() => {
    setQuery('');
    setFocused(false);
    setTab('Top');
    setHubPlace('');
    inputRef.current?.blur();
  }, []);

  const openReels = useCallback((list, picked, title) => {
    const reels = list.filter((item) => item.isReel !== false && (!item.kind || item.kind === 'reel'));
    const index = Math.max(reels.findIndex((item) => item.id === picked.id), 0);
    const start = Math.max(0, Math.min(index - Math.floor(PLAYLIST_LIMIT / 2), reels.length - PLAYLIST_LIMIT));
    const ids = reels.slice(start, start + PLAYLIST_LIMIT).map((item) => item.id);
    if (searching) remember(trimmed);
    setReelViewer({ ids: ids.length ? ids : [picked.id], startId: picked.id, token: Date.now(), title });
  }, [remember, searching, trimmed]);

  const openTile = useCallback((list, title) => (item) => {
    if (item.isReel) openReels(list, item, title);
    else {
      if (searching) remember(trimmed);
      setPostViewer(item);
    }
  }, [openReels, remember, searching, trimmed]);

  const browseTag = useCallback((tag) => {
    setReelViewer(null);
    setPostViewer(null);
    setAudioSheet(null);
    runSearch(`#${tag}`);
  }, [runSearch]);

  // A #hashtag ({ tag, key }) or a trending destination ({ place, key }) tapped on Home: open it
  // here, once per tap.
  const handledTagRequest = useRef(0);
  useEffect(() => {
    if (!tagRequest?.key || tagRequest.key === handledTagRequest.current) return;
    handledTagRequest.current = tagRequest.key;
    // oxlint-disable-next-line react/set-state-in-effect -- opens the place tapped on Home, once per tap.
    if (tagRequest.place) runSearch(tagRequest.place, { place: tagRequest.place });
    else browseTag(tagRequest.tag);
  }, [browseTag, runSearch, tagRequest]);

  const browseCategory = useCallback((category) => {
    setReelViewer(null);
    setPostViewer(null);
    setAudioSheet(null);
    const categoryChip = searchChipFor(category);
    if (categoryChip) {
      cancelSearch();
      pickChip(categoryChip);
    } else {
      runSearch(categoryLabel(category));
    }
  }, [cancelSearch, pickChip, runSearch]);

  const openAccount = (account) => {
    remember(account.username);
    onOpenProfile(account.id);
  };
  const openTrip = (trip) => {
    remember(trimmed || trip.destination);
    onOpenTrip(trip.id);
  };
  const openAudio = (track) => {
    remember(trimmed);
    setAudioSheet({ name: track.name, artist: track.artist || '' });
  };

  // A place from the Places section opens its destination hub.
  const openPlace = (name) => {
    const place = String(name || '').split(',')[0].trim();
    if (place) runSearch(place, { place });
  };
  // Android back from Trips, Places or Travellers goes back to Discover.
  useBackLayer(isActive && showExplore && lens !== 'discover' && !reelViewer && !postViewer, () => pickLens('discover'));

  // Android back and Escape: the category menu, the audio sheet, then the search itself. The players handle their own.
  useBackLayer(isActive && !reelViewer && !postViewer && (categoryMenu || Boolean(audioSheet) || focused || searching), () => {
    if (categoryMenu) setCategoryMenu(false);
    else if (audioSheet) setAudioSheet(null);
    else cancelSearch();
  });

  // ---- What the results show ----
  const queryKind = trimmed.startsWith('@') ? 'account' : trimmed.startsWith('#') ? 'tag' : 'all';
  const tabs = TABS_FOR[queryKind];
  const activeTab = tabs.includes(tab) ? tab : 'Top';
  const hubName = searching && view.status === 'ready' && queryKind === 'all'
    ? (hubPlace && plain(hubPlace) === plain(trimmed) ? hubPlace : destinationFor(trimmed, view.places))
    : '';
  const hubTrips = useMemo(() => (hubName
    ? view.trips.filter((trip) => plain(trip.destination).includes(plain(hubName).split(' ')[0]))
    : []), [hubName, view.trips]);
  const mixed = useMemo(() => mixTiles(view.reels, view.posts), [view.posts, view.reels]);
  const nothingFound = view.status === 'ready' && !hubName && !view.accounts.length && !view.trips.length && !view.places.length
    && !view.reels.length && !view.posts.length && !view.tags.length && !view.audio.length;
  const searchTitle = queryKind === 'tag' ? trimmed : `Results for ${trimmed}`;

  const renderAccounts = (accounts) => (
    <ul className="m-0 list-none p-0">
      {accounts.map((account) => (
        <AccountRow
          key={account.id}
          account={account}
          isSelf={account.id === userId}
          followState={followStateFor(account.id, followingUserIds, pendingFollowUserIds)}
          busy={followBusyIds.has(account.id)}
          onToggleFollow={toggleFollowFromCard}
          onOpen={openAccount}
        />
      ))}
    </ul>
  );
  const renderTrips = (trips) => <ul className="m-0 list-none divide-y divide-zinc-900 p-0">{trips.map((trip) => <TripRow key={trip.id} trip={trip} onOpen={openTrip} />)}</ul>;
  const renderPlaces = (places) => (
    <ul className="m-0 list-none p-0">
      {places.map((place) => (
        <ListRow
          key={place.name}
          icon={<MapPin size={19} aria-hidden />}
          title={place.name}
          detail={countLine([[place.trips, 'trip'], [place.posts, 'post'], [place.reels, 'Reel']])}
          onClick={() => runSearch(place.name.split(',')[0].trim(), { place: place.name.split(',')[0].trim() })}
        />
      ))}
    </ul>
  );
  const renderTags = (tags) => (
    <ul className="m-0 list-none p-0">
      {tags.map((tag) => (
        <ListRow key={tag.tag} icon={<Hash size={19} aria-hidden />} title={`#${tag.tag}`} detail={countLine([[tag.reels, 'Reel'], [tag.posts, 'post']])} onClick={() => runSearch(`#${tag.tag}`)} />
      ))}
    </ul>
  );
  const renderAudio = (audio) => (
    <ul className="m-0 list-none p-0">
      {audio.map((track) => (
        <ListRow
          key={`${track.name}|${track.artist || ''}`}
          round={false}
          icon={<Music2 size={19} aria-hidden />}
          title={track.name}
          detail={[track.artist, plural(track.reels, 'Reel')].filter(Boolean).join(' · ')}
          onClick={() => openAudio(track)}
        />
      ))}
    </ul>
  );
  const emptyTab = (text) => <p className="m-0 px-6 py-14 text-center text-sm text-cp-faint [overflow-wrap:anywhere]">{text}</p>;

  const renderTop = () => (
    <>
      {hubName && <HubCard name={hubName} trips={hubTrips} counts={view.counts} onOpenTrip={openTrip} onTab={setTab} />}
      {queryKind === 'tag' && view.tags.length > 0 && (
        <section aria-labelledby="top-tags" className="border-b border-zinc-900 pb-2">
          <SectionHead id="top-tags" title="Tags" action={view.tags.length > 4 ? 'See all' : ''} onAction={() => setTab('Tags')} />
          {renderTags(view.tags.slice(0, 4))}
        </section>
      )}
      {view.accounts.length > 0 && (
        <section aria-labelledby="top-accounts" className="border-b border-zinc-900 pb-1">
          <SectionHead id="top-accounts" title="Travellers" action={view.accounts.length > 3 ? 'See all' : ''} onAction={() => setTab('Travellers')} />
          {renderAccounts(view.accounts.slice(0, 3))}
        </section>
      )}
      {view.trips.length > 0 && !hubName && (
        <section aria-labelledby="top-trips" className="border-b border-zinc-900">
          <SectionHead id="top-trips" title="Trips" action={view.trips.length > 2 ? 'See all' : ''} onAction={() => setTab('Trips')} />
          {renderTrips(view.trips.slice(0, 2))}
        </section>
      )}
      {view.places.length > 0 && !hubName && (
        <section aria-labelledby="top-places" className="border-b border-zinc-900 pb-1">
          <SectionHead id="top-places" title="Places" action={view.places.length > 3 ? 'See all' : ''} onAction={() => setTab('Places')} />
          {renderPlaces(view.places.slice(0, 3))}
        </section>
      )}
      {queryKind === 'all' && view.tags.length > 0 && (
        <section aria-labelledby="top-tag-chips" className="border-b border-zinc-900 pb-3">
          <SectionHead id="top-tag-chips" title="Tags" action={view.tags.length > 6 ? 'See all' : ''} onAction={() => setTab('Tags')} />
          <div className="flex flex-wrap gap-2 px-4 pt-1">
            {view.tags.slice(0, 6).map((tag) => (
              <button key={tag.tag} type="button" onClick={() => runSearch(`#${tag.tag}`)} className={chipClass}>
                <span className="truncate">#{tag.tag}</span><span className="text-cp-faint">{compactCount(tag.count)}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {view.audio.length > 0 && (
        <section aria-labelledby="top-audio" className="border-b border-zinc-900 pb-1">
          <SectionHead id="top-audio" title="Audio" action={view.audio.length > 2 ? 'See all' : ''} onAction={() => setTab('Audio')} />
          {renderAudio(view.audio.slice(0, 2))}
        </section>
      )}
      {mixed.length > 0 && (
        <section aria-labelledby="top-media" className="pt-1">
          <SectionHead id="top-media" title="Reels and posts" />
          <div className="pt-1"><MediaGrid items={mixed} onOpen={openTile(view.reels, searchTitle)} /></div>
        </section>
      )}
    </>
  );

  const renderTab = () => {
    if (activeTab === 'Top') return renderTop();
    if (activeTab === 'Travellers') return view.accounts.length ? renderAccounts(view.accounts) : emptyTab(`No travellers match ${trimmed}.`);
    if (activeTab === 'Trips') return view.trips.length ? renderTrips(view.trips) : emptyTab(`No upcoming trips match ${trimmed}. Try a destination like Manali or a trip name.`);
    if (activeTab === 'Reels') return view.reels.length ? <MediaGrid items={view.reels} onOpen={openTile(view.reels, searchTitle)} /> : emptyTab(`No Reels match ${trimmed}.`);
    if (activeTab === 'Posts') return view.posts.length ? <MediaGrid items={view.posts} onOpen={openTile(view.reels, searchTitle)} /> : emptyTab(`No posts match ${trimmed}.`);
    if (activeTab === 'Places') return view.places.length ? renderPlaces(view.places) : emptyTab(`No places match ${trimmed}.`);
    if (activeTab === 'Tags') return view.tags.length ? renderTags(view.tags) : emptyTab(`No tags match ${trimmed}.`);
    return view.audio.length ? renderAudio(view.audio) : emptyTab(`No named audio matches ${trimmed}.`);
  };

  return (
    <section ref={scrollRef} className="native-scrollbar-hidden relative flex h-full min-h-0 flex-col overflow-y-auto overflow-x-hidden bg-black pb-20 text-white">
      <header className="cp-glass-bar sticky top-0 z-30 px-4 py-3 shadow-[0_var(--cp-hair)_0_var(--cp-line)] will-change-transform">
        <div className="flex items-center gap-2">
          <label className="relative min-w-0 flex-1">
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-cp-faint">{destinationMode ? <MapPin size={18} strokeWidth={1.75} /> : <Search size={18} strokeWidth={1.75} />}</span>
            <input
              ref={inputRef}
              type="search"
              value={destinationMode ? finder.destination : query}
              enterKeyHint="search"
              autoCapitalize={destinationMode ? 'words' : 'none'}
              autoCorrect="off"
              spellCheck={false}
              onChange={(event) => {
                if (destinationMode) {
                  const destination = event.target.value.slice(0, 60);
                  setFinder((current) => ({ ...current, destination }));
                  return;
                }
                setQuery(event.target.value); setTab('Top'); setHubPlace('');
              }}
              onFocus={() => { if (!destinationMode) setFocused(true); }}
              onKeyDown={(event) => {
                if (destinationMode) {
                  if (event.key === 'Enter') event.currentTarget.blur();
                  return;
                }
                if (event.key === 'Enter' && trimmed) {
                  remember(trimmed);
                  event.currentTarget.blur();
                  setFocused(false);
                }
              }}
              placeholder={destinationMode ? 'Where to? Manali, Goa, Spiti' : 'Search trips, places, people'}
              aria-label={destinationMode ? 'Destination' : 'Search places, trips, people, tags, Reels and audio'}
              className={`cp-input cp-search h-11 w-full rounded-full pl-10 text-[15px] ${destinationMode && finder.destination ? 'pr-11' : 'pr-4'}`}
            />
            {destinationMode && finder.destination && (
              <button type="button" aria-label="Clear destination" onClick={() => setFinder((current) => ({ ...current, destination: '' }))} className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full text-cp-sub cp-hit">
                <X size={16} aria-hidden />
              </button>
            )}
          </label>
          {focused || searching ? (
            <button type="button" onClick={cancelSearch} className="shrink-0 px-1 text-[15px] font-medium text-cp-ink-2">Cancel</button>
          ) : (
            <button
              type="button"
              aria-label="Saved posts and Reels"
              onClick={onOpenSaved}
              className="-mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-cp-ink transition hover:bg-white/[0.06] active:scale-95"
            >
              <Bookmark size={23} strokeWidth={1.75} />
            </button>
          )}
        </div>
        {showExplore && <LensTabs lens={lens} onChange={pickLens} />}
      </header>

      {recentError && <p role="alert" className="m-0 px-4 pt-3 text-xs text-rose-300">{recentError}</p>}

      {focused && !searching ? (
        <div className="min-w-0 pb-6">
          <div className="flex items-center justify-between px-4 pb-1 pt-4">
            <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em]">Recent</h2>
            {recent.length > 0 && <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => saveRecent([])} className="text-xs font-semibold text-cp-link">Clear all</button>}
          </div>
          {recent.length ? (
            <ul className="m-0 list-none p-0">
              {recent.map((item) => (
                <li key={item} className="flex min-w-0 items-center gap-2 pl-4 pr-2">
                  <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => runSearch(item)} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cp-raised text-cp-sub"><Search size={15} strokeWidth={1.75} aria-hidden /></span>
                    <span className="truncate text-[15px] text-cp-ink-2">{item}</span>
                  </button>
                  <button type="button" aria-label={`Remove ${item} from recent searches`} onMouseDown={(event) => event.preventDefault()} onClick={() => saveRecent(recent.filter((entry) => entry !== item))} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-cp-faint active:bg-white/[0.06] cp-hit">
                    <X size={17} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="m-0 px-4 py-3 text-sm text-cp-faint">No recent searches.</p>}

          <h2 className="m-0 px-4 pb-2.5 pt-6 text-[15px] font-semibold tracking-[-0.01em]">Trending destinations</h2>
          <div className="flex flex-wrap gap-2 px-4">
            {trendingDestinations.map((place) => (
              <button key={place.name} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => runSearch(place.name, { place: place.name })} className={chipClass}>
                <MapPin size={13} aria-hidden className="shrink-0 text-cp-faint" /><span className="truncate">{place.name}</span>
              </button>
            ))}
          </div>

          {trending.tags.length > 0 && (
            <>
              <h2 className="m-0 px-4 pb-2.5 pt-6 text-[15px] font-semibold tracking-[-0.01em]">Trending hashtags</h2>
              <div className="flex flex-wrap gap-2 px-4">
                {trending.tags.map((tag) => (
                  <button key={tag.tag} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => runSearch(`#${tag.tag}`)} className={chipClass}>
                    <span className="truncate">#{tag.tag}</span><span className="tabular-nums text-cp-faint">{compactCount(tag.count)}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : searching ? (
        <>
          <nav aria-label="Search results" className="native-scrollbar-hidden cp-glass-bar sticky top-[68px] z-20 flex shrink-0 overflow-x-auto px-2 shadow-[0_var(--cp-hair)_0_var(--cp-line)]">
            {tabs.map((name) => {
              const count = view.status === 'ready' && TAB_COUNT_KEY[name] ? Number(view.counts[TAB_COUNT_KEY[name]]) || 0 : 0;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={activeTab === name}
                  onClick={() => { setTab(name); scrollRef.current?.scrollTo({ top: 0 }); }}
                  className={`relative shrink-0 px-3 py-3 text-sm font-semibold transition-colors ${activeTab === name ? 'text-white' : 'text-cp-faint'}`}
                >
                  {name}{count > 0 && <span className="ml-1 text-[11px] font-medium tabular-nums text-cp-faint">{compactCount(count)}</span>}
                  <span aria-hidden className={`absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-cp-ink transition-opacity ${activeTab === name ? 'opacity-100' : 'opacity-0'}`} />
                </button>
              );
            })}
          </nav>

          {view.status === 'loading' && (
            <SkeletonGroup label="Searching" className="px-4 pt-3"><ListRowSkeleton rows={4} /></SkeletonGroup>
          )}
          {view.status === 'error' && (
            <div role="alert" className="border-b border-cp-line px-4 py-3.5 text-sm text-rose-300">
              {view.error}
              <button type="button" onClick={() => setSearchRetry((value) => value + 1)} className="ml-2 font-semibold underline">Try again</button>
            </div>
          )}
          {view.status === 'ready' && (nothingFound ? (
            <div className="flex flex-col items-center px-6 py-16 text-center [overflow-wrap:anywhere]">
              <Search size={30} strokeWidth={1.5} aria-hidden className="text-cp-faint" />
              <p className="m-0 mt-3 text-[17px] font-semibold tracking-[-0.01em]">No results for {trimmed}</p>
              <p className="m-0 mt-1 text-sm text-cp-faint">Try a place, a trip name, a username or a #tag.</p>
            </div>
          ) : renderTab())}
        </>
      ) : lens === 'trips' ? (
        <TripsLens supabase={supabase} finder={finder} onFinderChange={setFinder} hidden={hiddenAuthors} onOpenTrip={onOpenTrip} onCreateTrip={onCreateTrip} />
      ) : lens === 'travellers' ? (
        <TravellersLens
          supabase={supabase}
          finder={finder}
          onFinderChange={setFinder}
          viewerId={userId}
          hidden={hiddenAuthors}
          followingUserIds={followingUserIds}
          pendingFollowUserIds={pendingFollowUserIds}
          followBusyIds={followBusyIds}
          onToggleFollow={toggleFollowFromCard}
          onOpenProfile={onOpenProfile}
          onOpenTrip={onOpenTrip}
          onCreateTrip={onCreateTrip}
        />
      ) : lens === 'places' ? (
        <PlacesLens destinations={placeTiles} onOpenPlace={openPlace} onCreateTrip={onCreateTrip} />
      ) : (
        <>
          <div role="group" aria-label="Explore" className="flex min-w-0 items-center gap-2 px-4 pb-2.5 pt-3.5">
            <button
              type="button"
              aria-pressed={!activeCategory}
              onClick={() => pickChip(FOR_YOU_CHIP)}
              className={`h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition duration-150 active:scale-[0.98] ${activeCategory ? 'bg-cp-raised text-cp-ink-2 hover:text-cp-ink' : 'bg-cp-ink text-cp-bg'} cp-hit`}
            >
              For You
            </button>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={categoryMenu}
              aria-label={activeCategory ? `Category, ${activeCategory.label}. Change category` : 'Choose a category'}
              onClick={() => setCategoryMenu(true)}
              className={`inline-flex h-8 min-w-0 items-center gap-1.5 rounded-full pl-3.5 pr-2.5 text-[13px] font-medium transition duration-150 active:scale-[0.98] ${activeCategory ? 'bg-cp-ink text-cp-bg' : 'bg-cp-raised text-cp-ink-2 hover:text-cp-ink'} cp-hit`}
            >
              {activeCategory && <CategoryIcon id={activeCategory.id} size={15} strokeWidth={2} aria-hidden className="shrink-0" />}
              <span className="min-w-0 truncate">{activeCategory ? activeCategory.label : 'Category'}</span>
              <ChevronDown size={16} strokeWidth={2.2} aria-hidden className="shrink-0" />
            </button>
          </div>
      {exploreView.status === 'loading' ? (
        <SkeletonGroup label="Loading Explore" className="mt-0.5"><GridSkeleton tiles={12} /></SkeletonGroup>
      ) : exploreView.status === 'error' ? (
        <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 px-8 py-12 text-center text-sm text-rose-200">
          {exploreView.error}
          <button type="button" onClick={() => setReloadToken((value) => value + 1)} className="font-semibold text-white underline cp-hit">Try again</button>
        </div>
      ) : exploreView.items.length === 0 ? (
        chip === FOR_YOU_CHIP ? (
          <EmptyState icon={Compass} title="Nothing to explore yet" description="Public photos and Reels appear here." className="flex-1 py-16" />
        ) : (
          <EmptyState icon={Compass} title={`No ${chip} posts or Reels yet`} description="Try another category." actionLabel="Show For You" onAction={() => pickChip(FOR_YOU_CHIP)} className="flex-1 py-16" />
        )
      ) : (
        <div className="mt-0.5">
          <MediaGrid items={exploreView.items} onOpen={openTile(exploreView.items, chip === FOR_YOU_CHIP ? 'Explore' : chip)} />
          {exploreView.hasMore && <div ref={sentinelRef} aria-hidden className="h-px" />}
          {exploreView.loadingMore && <SkeletonGroup label="Loading more" className="mt-0.5"><GridSkeleton tiles={6} /></SkeletonGroup>}
        </div>
      )}
        </>
      )}

      {categoryMenu && showDiscover && <CategoryMenu chip={chip} onPick={pickChip} onClose={() => setCategoryMenu(false)} />}

      <Suspense fallback={null}>
        {audioSheet && (
          <ReelAudioSheet
            reel={{ id: '', username: '', audio_name: audioSheet.name, audio_artist: audioSheet.artist, is_original_audio: false }}
            onOpenReel={(reel, list) => openReels(list?.length ? list : [reel], reel, audioSheet.name)}
            onUseAudio={(audio) => { setAudioSheet(null); onUseAudio(audio); }}
            onClose={() => setAudioSheet(null)}
          />
        )}
        {postViewer && (
          <PostViewer
            key={postViewer.id}
            post={postViewer}
            supabase={supabase}
            currentUser={currentUser}
            isActive={isActive && !reelViewer}
            followState={followStateFor(postViewer.user_id, followingUserIds, pendingFollowUserIds)}
            followBusy={followBusyIds.has(postViewer.user_id)}
            onToggleFollow={toggleFollowFromCard}
            onOpenProfile={onOpenProfile}
            onOpenTag={browseTag}
            onClose={() => setPostViewer(null)}
          />
        )}
      </Suspense>
      {reelViewer && (
        <div className="cp-keep-dark fixed inset-0 z-[85] bg-black pb-[var(--cp-safe-bottom)]">
          <Suspense fallback={<div className="h-full bg-black" />}>
            <ReelsSection
              currentUser={currentUser}
              isActive={isActive}
              playlist={reelViewer}
              onClose={() => setReelViewer(null)}
              onOpenProfile={onOpenProfile}
              onBrowseTag={browseTag}
              onBrowseCategory={browseCategory}
            />
          </Suspense>
        </div>
      )}
    </section>
  );
}
