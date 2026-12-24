import React, { useEffect, useMemo, useState } from 'react';
import { History, X } from 'lucide-react';
import { EmptyState, Sheet, Skeleton, SkeletonGroup } from '../travelUi';
import { ui } from '../travelTheme';
import { userError } from '../userMessages';
import { clearWatchHistory, fetchWatchHistory, formatClock, reelMatches, removeFromHistory, timeAgo } from './reelsApi';
import { ReelPoster, SearchField } from './ReelTiles';

const DAY = 86400000;
const groupOf = (value) => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const time = new Date(value).getTime();
  if (time >= start.getTime()) return 'Today';
  if (time >= start.getTime() - DAY) return 'Yesterday';
  if (time >= start.getTime() - 6 * DAY) return 'This week';
  return 'Earlier';
};

const watchedText = (item) => {
  if (item.completed) return 'Watched to the end';
  if (!item.isVideo) return 'Viewed';
  const length = Number(item.duration_sec) || 0;
  return length ? `Watched ${formatClock(item.watched_sec)} of ${formatClock(length)}` : `Watched ${formatClock(item.watched_sec)}`;
};

/**
 * Watch history: Reels you've watched, newest first, with search, remove one, and clear all.
 * Clearing only changes your list; creators keep their view counts.
 */
export default function ReelHistorySheet({ userId, onOpenReel, onClose }) {
  const [state, setState] = useState({ status: 'loading', items: [], error: '' });
  const [query, setQuery] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void fetchWatchHistory(userId).then(({ items, error: loadError }) => {
      if (cancelled) return;
      setState(loadError
        ? { status: 'error', items: [], error: userError('Your watch history could not load.', loadError) }
        : { status: 'ready', items, error: '' });
    });
    return () => { cancelled = true; };
  }, [userId]);

  const shown = useMemo(() => state.items.filter((item) => reelMatches(item, query)), [state.items, query]);
  const groups = useMemo(() => {
    const list = [];
    for (const item of shown) {
      const name = groupOf(item.viewed_at);
      if (list.at(-1)?.name !== name) list.push({ name, items: [] });
      list.at(-1).items.push(item);
    }
    return list;
  }, [shown]);

  const remove = async (item) => {
    setError('');
    const index = state.items.findIndex((entry) => entry.id === item.id);
    setState((current) => ({ ...current, items: current.items.filter((entry) => entry.id !== item.id) }));
    const { error: removeError } = await removeFromHistory(userId, item.id);
    if (removeError) {
      setState((current) => {
        const items = [...current.items];
        items.splice(Math.min(index, items.length), 0, item);
        return { ...current, items };
      });
      setError(userError('That Reel could not be removed from your history.', removeError));
    }
  };

  const clearAll = async () => {
    setBusy(true);
    setError('');
    const { error: clearError } = await clearWatchHistory(userId);
    setBusy(false);
    setConfirm(false);
    if (clearError) {
      setError(userError('Your watch history could not be cleared.', clearError));
      return;
    }
    setQuery('');
    setState((current) => ({ ...current, items: [] }));
  };

  const hasItems = state.status === 'ready' && state.items.length > 0;

  return (
    <Sheet
      title="Watch history"
      onClose={onClose}
      busy={busy}
      footer={hasItems && (
        confirm ? (
          <div className="mb-1">
            <p className="m-0 text-xs text-cp-sub">Clear all {state.items.length} Reels from your history? Creators keep their view counts.</p>
            <div className="mt-2 flex gap-2">
              <button type="button" disabled={busy} onClick={() => setConfirm(false)} className={`${ui.secondary} h-11 flex-1 text-sm`}>Cancel</button>
              <button type="button" disabled={busy} onClick={() => void clearAll()} className={`${ui.danger} h-11 flex-1 text-sm`}>{busy ? 'Clearing…' : 'Clear all'}</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className={`${ui.danger} mb-1 h-11 w-full text-sm`}>Clear watch history</button>
        )
      )}
    >
      {(hasItems || query) && (
        <div className="sticky top-0 z-10 -mx-5 bg-cp-card px-5 pb-2">
          <SearchField value={query} onChange={setQuery} placeholder="Search watch history" />
        </div>
      )}
      {error && <p role="alert" className="m-0 mb-2 text-xs text-rose-300">{error}</p>}
      {state.status === 'loading' && (
        <SkeletonGroup label="Loading watch history" className="space-y-3 py-1">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="flex items-center gap-3"><Skeleton className="h-16 w-11 rounded-lg" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-1/3" /><Skeleton className="h-3 w-3/4" /></div></div>
          ))}
        </SkeletonGroup>
      )}
      {state.status === 'error' && <p role="alert" className="py-8 text-center text-sm text-rose-300">{state.error}</p>}
      {state.status === 'ready' && state.items.length === 0 && (
        <EmptyState icon={History} title="No watch history" description="Reels you watch show up here, so you can find them again." className="py-8" />
      )}
      {hasItems && shown.length === 0 && (
        <p className="py-8 text-center text-sm text-cp-sub">No Reels in your history match “{query.trim()}”.</p>
      )}
      {groups.map((group) => (
        <section key={group.name} aria-label={group.name} className="pb-2">
          <h3 className="m-0 py-2 text-xs font-bold uppercase tracking-wide text-cp-faint">{group.name}</h3>
          <ul className="m-0 list-none space-y-1 p-0">
            {group.items.map((item) => (
              <li key={item.id} className="flex items-center gap-2">
                <button type="button" onClick={() => onOpenReel(item)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-1.5 text-left active:bg-white/[0.04]">
                  <span className="relative block h-16 w-11 shrink-0 overflow-hidden rounded-lg bg-white/[0.06]">
                    <ReelPoster reel={item} />
                    {item.isVideo && !item.completed && Number(item.duration_sec) > 0 && (
                      <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
                        <span className="block h-full bg-[#2563EB]" style={{ width: `${Math.min(100, (item.watched_sec / Number(item.duration_sec)) * 100)}%` }} />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-cp-ink">{item.username || 'Member'}</span>
                    <span className="block truncate text-xs text-cp-sub">{item.caption || 'No caption'}</span>
                    <span className="block truncate text-[11px] text-cp-faint">{watchedText(item)} · {timeAgo(item.viewed_at)}</span>
                  </span>
                </button>
                <button type="button" onClick={() => void remove(item)} aria-label={`Remove Reel by ${item.username || 'member'} from watch history`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-cp-faint active:bg-white/[0.06] cp-hit">
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Sheet>
  );
}
