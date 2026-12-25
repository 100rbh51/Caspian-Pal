import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Eye, Heart, Lock, Plus, RefreshCw, Users } from 'lucide-react';
import ReelsIcon from '../ReelsIcon';
import { EmptyState, Skeleton, SkeletonGroup } from '../travelUi';
import { ui } from '../travelTheme';
import { userError } from '../userMessages';
import { categoryLabel, compactCount, fetchCreatorAnalytics } from '../reels/reelsApi';
import { ReelPoster } from '../reels/ReelTiles';
import DrawerScreen, { ScreenTabs } from './DrawerScreen';

const ReelsSection = lazy(() => import('../ReelsSection'));

const SORTS = [['newest', 'Newest'], ['views', 'Most viewed'], ['likes', 'Most liked']];
const sorters = {
  newest: (first, second) => String(second.created_at || '').localeCompare(String(first.created_at || '')),
  views: (first, second) => (second.views_count || 0) - (first.views_count || 0),
  likes: (first, second) => (second.likes_count || 0) - (first.likes_count || 0)
};

const Stat = ({ label, value }) => (
  <div className="min-w-0 rounded-2xl border border-white/[0.08] bg-cp-card px-3 py-2.5">
    <p className="m-0 truncate text-[18px] font-extrabold leading-tight tabular-nums tracking-[-0.02em]">{value === null ? '·' : compactCount(value)}</p>
    <p className="m-0 mt-0.5 truncate text-[11.5px] text-cp-sub">{label}</p>
  </div>
);

/** Your Reels in a grid with views, likes and category; a tap plays them full screen. */
export default function MyReelsScreen({ currentUser, onClose, onOpenStudio, onCreateReel, onOpenProfile, onBrowseTag }) {
  const [state, setState] = useState({ status: 'loading', reels: [], totals: null, error: '' });
  const [sort, setSort] = useState('newest');
  const [player, setPlayer] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetchCreatorAnalytics().then(({ stats, error }) => {
      if (cancelled) return;
      if (error) {
        setState({ status: 'error', reels: [], totals: null, error: userError('Your Reels could not load.', error) });
        return;
      }
      setState({ status: 'ready', reels: stats.reels, totals: stats.totals, error: '' });
    });
    return () => { cancelled = true; };
  }, [reloadToken]);

  const reels = useMemo(() => [...state.reels].sort(sorters[sort]), [sort, state.reels]);
  const totals = state.totals;
  const play = useCallback((reel) => {
    setPlayer({ ids: reels.slice(0, 60).map((item) => item.id), startId: reel.id, token: Date.now(), title: 'My Reels' });
  }, [reels]);

  return (
    <DrawerScreen
      title="My Reels"
      subtitle={state.status === 'ready' ? `${state.reels.length} Reel${state.reels.length === 1 ? '' : 's'} posted` : 'Your Reels and how they are doing'}
      onClose={onClose}
      actions={(
        <button type="button" onClick={onOpenStudio} className={`${ui.secondary} mr-1 h-10 shrink-0 gap-1.5 px-3 text-[13px] cp-hit`}>
          <BarChart3 size={16} aria-hidden />Creator studio
        </button>
      )}
    >
      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto pb-8">
        {state.status === 'loading' && (
          <SkeletonGroup label="Loading your Reels" className="space-y-3 p-3">
            <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((key) => <Skeleton key={key} className="h-[60px] rounded-2xl" />)}</div>
            <div className="grid grid-cols-3 gap-1.5">{[0, 1, 2, 3, 4, 5].map((key) => <Skeleton key={key} className="aspect-[9/16] rounded-xl" />)}</div>
          </SkeletonGroup>
        )}
        {state.status === 'error' && (
          <div role="alert" className="px-6 py-14 text-center">
            <p className="m-0 text-sm text-rose-300">{state.error}</p>
            <button type="button" onClick={() => setReloadToken((value) => value + 1)} className={`${ui.secondary} mt-4 h-10 gap-1.5 px-5 text-sm cp-hit`}><RefreshCw size={14} aria-hidden />Try again</button>
          </div>
        )}
        {state.status === 'ready' && state.reels.length === 0 && (
          <EmptyState
            icon={ReelsIcon}
            title="No Reels yet"
            description="Share a short clip from your last trip. Your Reels, their views and likes show up here."
            actionLabel="Post a Reel"
            onAction={onCreateReel}
            className="py-16"
          />
        )}
        {state.status === 'ready' && state.reels.length > 0 && (
          <>
            <div className="grid grid-cols-3 gap-2 px-3 pt-3" data-my-reels-stats="">
              <Stat label="Reels" value={totals?.reels ?? state.reels.length} />
              <Stat label="Views" value={totals?.views ?? null} />
              <Stat label="Likes" value={totals?.likes ?? null} />
            </div>
            <ScreenTabs label="Sort Reels" tabs={SORTS} value={sort} onChange={setSort} />
            <ul className="m-0 grid list-none grid-cols-3 gap-1.5 px-3 pb-2" aria-label="My Reels">
              {reels.map((reel) => {
                const hidden = reel.visibility && reel.visibility !== 'public';
                return (
                  <li key={reel.id}>
                    <button
                      type="button"
                      onClick={() => play(reel)}
                      aria-label={`Play your Reel${reel.caption ? `: ${reel.caption.slice(0, 50)}` : ''}, ${compactCount(reel.views_count)} views, ${categoryLabel(reel.category)}`}
                      className="relative block aspect-[9/16] w-full overflow-hidden rounded-xl bg-white/[0.06] transition active:scale-[0.98]"
                    >
                      <ReelPoster reel={reel} />
                      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-[linear-gradient(to_bottom,rgba(0,0,0,0.45),rgba(0,0,0,0))]" />
                      <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-[linear-gradient(to_top,rgba(0,0,0,0.6),rgba(0,0,0,0))]" />
                      <span aria-hidden className="absolute left-1.5 top-1.5 max-w-[calc(100%-12px)] truncate rounded-full bg-black/45 px-2 py-0.5 text-[10.5px] font-semibold text-white backdrop-blur-sm">
                        {hidden && (reel.visibility === 'private' ? <Lock size={9.5} strokeWidth={2.6} className="mr-0.5 inline align-[-1px]" /> : <Users size={9.5} strokeWidth={2.6} className="mr-0.5 inline align-[-1px]" />)}
                        {categoryLabel(reel.category)}
                      </span>
                      <span aria-hidden className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between gap-1 text-[11px] font-semibold tabular-nums text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]">
                        <span className="flex min-w-0 items-center gap-1"><Eye size={12} className="shrink-0" />{compactCount(reel.views_count)}</span>
                        <span className="flex min-w-0 items-center gap-1"><Heart size={11} fill="currentColor" className="shrink-0" />{compactCount(reel.likes_count)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="px-3 pt-2">
              <button type="button" onClick={onCreateReel} className={`${ui.secondary} h-11 w-full gap-1.5 text-sm`}><Plus size={16} aria-hidden />Post a Reel</button>
            </div>
          </>
        )}
      </div>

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
