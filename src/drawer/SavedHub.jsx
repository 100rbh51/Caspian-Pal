import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Bookmark, CalendarDays, ChevronRight, FolderOpen, ImageIcon, MapPin, RefreshCw, Users } from 'lucide-react';
import ReelsIcon from '../ReelsIcon';
import { useBackLayer } from '../backStack';
import { EmptyState, Skeleton, SkeletonGroup, StatusPill } from '../travelUi';
import { ui } from '../travelTheme';
import { formatDateRange, spotsLeft, todayIST, TRIP_COLUMNS } from '../tripUtils';
import { userError } from '../userMessages';
import { fetchSavedReels, listCollections } from '../reels/reelsApi';
import { ReelPoster, ReelTile } from '../reels/ReelTiles';
import DrawerScreen, { ScreenTabs } from './DrawerScreen';

const ReelsSection = lazy(() => import('../ReelsSection'));

const POSTS_BUCKET = 'social-media';
const POST_COLUMNS = 'id,user_id,username,avatar_url,media_paths,caption,location,likes_count,comments_count,created_at';
const PREVIEW = 6;

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, index * size + size));
const mediaUrl = (db, path) => {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return db.storage.from(POSTS_BUCKET).getPublicUrl(path)?.data?.publicUrl || '';
};
const isVideoPath = (path) => /\.(mp4|mov|webm|m4v)(\?|$)/i.test(String(path || ''));

async function loadByIds(db, table, columns, ids) {
  const rows = [];
  for (const part of chunks(ids, 100)) {
    const { data, error } = await db.from(table).select(columns).in('id', part);
    if (error) return { rows: [], error };
    rows.push(...(data || []));
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  return { rows: ids.map((id) => byId.get(id)).filter(Boolean), error: null };
}

/** Everything you saved, in one place: posts, Reels, trips and your Reel collections. */
async function loadSaved(db, userId) {
  const [savedResult, reelsResult, collectionsResult, tripsResult] = await Promise.all([
    db.from('saved_posts').select('post_id,created_at').eq('user_id', userId).not('post_id', 'is', null)
      .order('created_at', { ascending: false }).limit(300),
    fetchSavedReels(userId),
    listCollections(userId),
    db.from('saved_trips').select('trip_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(100)
  ]);
  if (savedResult.error) return { error: savedResult.error };
  if (reelsResult.error) return { error: reelsResult.error };
  const postIds = [...new Set((savedResult.data || []).map((row) => row.post_id))];
  const posts = await loadByIds(db, 'posts', POST_COLUMNS, postIds);
  if (posts.error) return { error: posts.error };
  // Saved trips are optional: an account without them (or an older database) still sees the rest.
  const tripIds = tripsResult.error ? [] : (tripsResult.data || []).map((row) => row.trip_id);
  const trips = tripIds.length ? await loadByIds(db, 'trips', TRIP_COLUMNS, tripIds) : { rows: [] };
  return {
    error: null,
    posts: posts.rows.map((row) => ({ ...row, media_urls: (row.media_paths || []).map((path) => mediaUrl(db, path)) })),
    reels: reelsResult.reels,
    collections: collectionsResult.error ? [] : collectionsResult.collections,
    trips: trips.rows || []
  };
}

function PostTile({ post, onOpen }) {
  const cover = post.media_urls?.[0] || '';
  const video = isVideoPath(post.media_paths?.[0]);
  return (
    <button
      type="button"
      onClick={() => onOpen(post)}
      aria-label={`Open post by ${post.username || 'a traveller'}${post.caption ? `: ${post.caption.slice(0, 60)}` : ''}`}
      className="relative block aspect-square w-full overflow-hidden rounded-lg bg-white/[0.06] transition active:scale-[0.98]"
    >
      {cover && !video && <img src={cover} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}
      {cover && video && <video src={`${cover}#t=0.1`} muted playsInline preload="metadata" aria-hidden className="pointer-events-none h-full w-full object-cover" />}
      {!cover && (
        <span className="flex h-full w-full items-center justify-center bg-[#2563EB]/10 p-2.5 text-left">
          <span className="line-clamp-5 text-[11.5px] font-medium leading-snug text-cp-ink-2">{post.caption || 'Post'}</span>
        </span>
      )}
      {(post.media_paths?.length || 0) > 1 && <ImageIcon size={13} aria-hidden className="absolute right-1.5 top-1.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]" />}
    </button>
  );
}

function TripRow({ trip, onOpen }) {
  const past = trip.end_date && trip.end_date < todayIST();
  const left = spotsLeft(trip);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(trip)}
        className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.08] bg-cp-card px-3 py-3 text-left transition active:scale-[0.99] active:bg-white/[0.05]"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2563EB]/12 text-cp-link"><MapPin size={19} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14.5px] font-semibold text-cp-ink">{trip.title || trip.destination}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-cp-sub">
            <CalendarDays size={12} aria-hidden className="shrink-0" />
            <span className="truncate">{formatDateRange(trip)}{trip.destination && trip.title ? ` · ${trip.destination}` : ''}</span>
          </span>
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {past
              ? <StatusPill>Trip ended</StatusPill>
              : <StatusPill tone={left > 0 ? 'good' : 'neutral'}><Users size={10} aria-hidden />{left > 0 ? `${left} seat${left === 1 ? '' : 's'} left` : 'Full'}</StatusPill>}
            {trip.status && !past && trip.status !== 'Planning' && <StatusPill tone="soft">{trip.status}</StatusPill>}
          </span>
        </span>
        <ChevronRight size={17} aria-hidden className="shrink-0 text-cp-faint" />
      </button>
    </li>
  );
}

const SectionHead = ({ title, count, onAll }) => (
  <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-4">
    <h2 className="m-0 text-[15px] font-bold tracking-[-0.01em]">{title} <span className="font-semibold tabular-nums text-cp-sub">{count}</span></h2>
    {count > PREVIEW && <button type="button" onClick={onAll} className="text-[13px] font-semibold text-cp-link cp-hit">See all</button>}
  </div>
);

export default function SavedHub({ supabase, currentUser, initialTab = 'all', onClose, onOpenPost, onOpenTrip, onOpenProfile, onBrowseTag, onExplore }) {
  const userId = currentUser?.id || '';
  const [state, setState] = useState({ status: 'loading', posts: [], reels: [], trips: [], collections: [], error: '' });
  const [tab, setTab] = useState(initialTab);
  const [collectionId, setCollectionId] = useState('');
  const [player, setPlayer] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!supabase || !userId) return undefined;
    let cancelled = false;
    void loadSaved(supabase, userId).then((result) => {
      if (cancelled) return;
      if (result.error) setState({ status: 'error', posts: [], reels: [], trips: [], collections: [], error: userError('Your saved items could not load.', result.error) });
      else setState({ status: 'ready', ...result, error: '' });
    });
    return () => { cancelled = true; };
  }, [reloadToken, supabase, userId]);

  const collectionCounts = useMemo(() => {
    const map = new Map();
    for (const reel of state.reels) if (reel.collection_id) map.set(reel.collection_id, [...(map.get(reel.collection_id) || []), reel]);
    return map;
  }, [state.reels]);
  const collection = state.collections.find((item) => item.id === collectionId) || null;
  useBackLayer(Boolean(collection), () => setCollectionId(''));

  const playReels = useCallback((list, reel, title) => {
    setPlayer({ ids: list.slice(0, 60).map((item) => item.id), startId: reel.id, token: Date.now(), title });
  }, []);
  const openPost = useCallback((post) => onOpenPost?.(post.id), [onOpenPost]);
  const openTrip = useCallback((trip) => onOpenTrip?.(trip.id), [onOpenTrip]);

  const { posts, reels, trips, collections } = state;
  const total = posts.length + reels.length + trips.length;
  const ready = state.status === 'ready';
  const tabs = [
    ['all', 'All', ready ? total : null],
    ['posts', 'Posts', ready ? posts.length : null],
    ['reels', 'Reels', ready ? reels.length : null],
    ['trips', 'Trips', ready ? trips.length : null],
    ['collections', 'Collections', ready ? collections.length : null]
  ];

  const postGrid = (list) => (
    <ul className="m-0 grid list-none grid-cols-3 gap-1 px-3" aria-label="Saved posts">
      {list.map((post) => <li key={post.id}><PostTile post={post} onOpen={openPost} /></li>)}
    </ul>
  );
  const reelGrid = (list, title) => (
    <ul className="m-0 grid list-none grid-cols-3 gap-1.5 px-3" aria-label={title}>
      {list.map((reel) => <li key={reel.id}><ReelTile reel={reel} onOpen={(item) => playReels(list, item, title)} /></li>)}
    </ul>
  );
  const tripList = (list) => (
    <ul className="m-0 list-none space-y-2 px-3" aria-label="Saved trips">
      {list.map((trip) => <TripRow key={trip.id} trip={trip} onOpen={openTrip} />)}
    </ul>
  );

  const body = () => {
    if (tab === 'all') {
      if (!total) {
        return (
          <EmptyState
            icon={Bookmark}
            title="Nothing saved yet"
            description="Tap the save button on a post, Reel or trip to keep it here for later."
            actionLabel="Explore trips"
            onAction={onExplore}
            className="py-16"
          />
        );
      }
      return (
        <div className="pb-2">
          {posts.length > 0 && <><SectionHead title="Posts" count={posts.length} onAll={() => setTab('posts')} />{postGrid(posts.slice(0, PREVIEW))}</>}
          {reels.length > 0 && <><SectionHead title="Reels" count={reels.length} onAll={() => setTab('reels')} />{reelGrid(reels.slice(0, PREVIEW), 'Saved Reels')}</>}
          {trips.length > 0 && <><SectionHead title="Trips" count={trips.length} onAll={() => setTab('trips')} />{tripList(trips.slice(0, PREVIEW / 2))}</>}
          {trips.length > PREVIEW / 2 && trips.length <= PREVIEW && (
            <div className="px-3 pt-2"><button type="button" onClick={() => setTab('trips')} className="text-[13px] font-semibold text-cp-link cp-hit">See all trips</button></div>
          )}
        </div>
      );
    }
    if (tab === 'posts') {
      return posts.length
        ? <div className="pt-1">{postGrid(posts)}</div>
        : <EmptyState icon={ImageIcon} title="No saved posts" description="Save a post from Home or a profile and it shows up here." className="py-16" />;
    }
    if (tab === 'reels') {
      return reels.length
        ? <div className="pt-1">{reelGrid(reels, 'Saved Reels')}</div>
        : <EmptyState icon={ReelsIcon} title="No saved Reels" description="Tap save on a Reel to watch it again later." className="py-16" />;
    }
    if (tab === 'trips') {
      return trips.length
        ? <div className="pt-1">{tripList(trips)}</div>
        : <EmptyState icon={MapPin} title="No saved trips" description="Save a trip from Explore to compare plans and come back to it." actionLabel="Explore trips" onAction={onExplore} className="py-16" />;
    }
    return collections.length
      ? (
        <ul className="m-0 grid list-none grid-cols-2 gap-2.5 px-3 pt-1" aria-label="Collections">
          {collections.map((item) => {
            const items = collectionCounts.get(item.id) || [];
            return (
              <li key={item.id}>
                <button type="button" onClick={() => setCollectionId(item.id)} className="block w-full text-left transition active:scale-[0.98]">
                  <span className="grid aspect-square grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-2xl bg-white/[0.05]">
                    {[0, 1, 2, 3].map((index) => (
                      <span key={index} className="relative overflow-hidden bg-white/[0.04]">
                        {items[index] ? <ReelPoster reel={items[index]} /> : index === 0 && <FolderOpen size={20} aria-hidden className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-cp-faint" />}
                      </span>
                    ))}
                  </span>
                  <span className="mt-1.5 block truncate text-[13.5px] font-semibold text-cp-ink">{item.name}</span>
                  <span className="block text-xs tabular-nums text-cp-sub">{items.length} Reel{items.length === 1 ? '' : 's'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )
      : <EmptyState icon={FolderOpen} title="No collections yet" description="When you save a Reel, choose a collection to group trips and ideas together." className="py-16" />;
  };

  return (
    <DrawerScreen
      title="Saved"
      subtitle={ready ? `${total} saved item${total === 1 ? '' : 's'}` : 'Posts, Reels and trips you kept'}
      label="Saved trips and Reels"
      onClose={onClose}
    >
      <ScreenTabs label="Saved items" tabs={tabs} value={tab} onChange={(next) => { setTab(next); setCollectionId(''); }} />
      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto pb-8" data-saved-tab={tab}>
        {state.status === 'loading' && (
          <SkeletonGroup label="Loading saved items" className="grid grid-cols-3 gap-1.5 p-3">
            {[0, 1, 2, 3, 4, 5].map((key) => <Skeleton key={key} className="aspect-square rounded-lg" />)}
          </SkeletonGroup>
        )}
        {state.status === 'error' && (
          <div role="alert" className="px-6 py-14 text-center">
            <p className="m-0 text-sm text-rose-300">{state.error}</p>
            <button type="button" onClick={() => setReloadToken((value) => value + 1)} className={`${ui.secondary} mt-4 h-10 gap-1.5 px-5 text-sm cp-hit`}><RefreshCw size={14} aria-hidden />Try again</button>
          </div>
        )}
        {ready && body()}
      </div>

      {collection && (
        <section role="dialog" aria-modal="true" aria-label={collection.name} className="cp-fade-in absolute inset-0 z-[5] flex flex-col bg-cp-bg">
          <header className="safe-top-header flex shrink-0 items-center gap-1.5 border-b border-white/[0.06] px-2 pb-2">
            <button type="button" aria-label="Back to collections" onClick={() => setCollectionId('')} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-cp-ink transition active:scale-90 active:bg-white/[0.08]">
              <ArrowLeft size={21} />
            </button>
            <div className="min-w-0 flex-1">
              <h2 className="m-0 truncate text-lg font-bold leading-tight tracking-[-0.02em]">{collection.name}</h2>
              <p className="m-0 mt-0.5 text-xs tabular-nums text-cp-sub">{(collectionCounts.get(collection.id) || []).length} saved Reels</p>
            </div>
          </header>
          <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto pb-8 pt-3">
            {(collectionCounts.get(collection.id) || []).length
              ? reelGrid(collectionCounts.get(collection.id), collection.name)
              : <EmptyState icon={FolderOpen} title="This collection is empty" description="Save a Reel and pick this collection to add it here." className="py-16" />}
          </div>
        </section>
      )}

      {player && (
        <div className="cp-keep-dark absolute inset-0 z-10 bg-black pb-[var(--cp-safe-bottom)]">
          <Suspense fallback={<div className="h-full bg-black" />}>
            <ReelsSection
              currentUser={currentUser}
              isActive
              playlist={player}
              onClose={() => setPlayer(null)}
              onOpenProfile={onOpenProfile}
              onBrowseTag={onBrowseTag}
            />
          </Suspense>
        </div>
      )}
    </DrawerScreen>
  );
}
