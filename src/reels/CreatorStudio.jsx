import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Bookmark, FileVideo, Heart, MessageCircle, Plus, RotateCcw, Share2, Trash2 } from 'lucide-react';
import { EmptyState, Skeleton, SkeletonGroup } from '../travelUi';
import { ui } from '../travelTheme';
import { userError } from '../userMessages';
import { agoLabel, categoryLabel, compactCount, fetchCreatorAnalytics, formatClock } from './reelsApi';
import { MAX_DRAFTS, deleteDraft, listDrafts } from './reelDrafts';
import { ReelPanel, ReelPoster } from './ReelTiles';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'reels', label: 'Reels' },
  { id: 'drafts', label: 'Drafts' }
];
const SORTS = [
  { id: 'newest', label: 'Newest', value: (reel) => new Date(reel.created_at).getTime() },
  { id: 'views', label: 'Most viewed', value: (reel) => reel.views_count },
  { id: 'engagement', label: 'Most engaging', value: (reel) => reel.engagement_rate },
  { id: 'completion', label: 'Watched to the end', value: (reel) => reel.completion_rate }
];

const percent = (rate) => {
  const value = (Number(rate) || 0) * 100;
  if (value === 0) return '0%';
  return `${value < 10 ? value.toFixed(1) : Math.round(value)}%`;
};
const watchTime = (seconds) => {
  const value = Number(seconds) || 0;
  return value < 60 ? `${value.toFixed(1)}s` : formatClock(value);
};
const shortDate = (value) => new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** A label, one figure and a short note. */
function StatTile({ label, value, note }) {
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-cp-card p-3.5">
      <p className="m-0 text-xs font-semibold text-cp-sub">{label}</p>
      <p className="m-0 mt-1 text-2xl font-bold tracking-[-0.02em] text-cp-ink">{value}</p>
      {note && <p className="m-0 mt-0.5 text-[11px] leading-snug text-cp-faint">{note}</p>}
    </div>
  );
}

/** One row of a ranked bar list: name, a thin bar from a shared baseline, and the figure at its tip. */
function BarRow({ icon: Icon, label, value, max, display }) {
  const width = max > 0 ? Math.max((value / max) * 100, value > 0 ? 2 : 0) : 0;
  return (
    <li className="grid grid-cols-[6.5rem_1fr] items-center gap-3">
      <span className="flex min-w-0 items-center gap-2 text-sm text-cp-ink">
        {Icon && <Icon size={15} className="shrink-0 text-cp-sub" aria-hidden />}
        <span className="truncate">{label}</span>
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span aria-hidden className="relative h-2 min-w-0 flex-1">
          <span className="absolute inset-y-0 left-0 rounded-r bg-[#2563EB]" style={{ width: `${width}%` }} />
        </span>
        <span className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums text-cp-ink">{display ?? compactCount(value)}</span>
      </span>
    </li>
  );
}

function Overview({ stats, onOpenReel, onShowReels }) {
  const { totals, reels } = stats;
  const interactions = [
    { key: 'likes', label: 'Likes', icon: Heart, value: totals.likes },
    { key: 'saves', label: 'Saves', icon: Bookmark, value: totals.saves },
    { key: 'comments', label: 'Comments', icon: MessageCircle, value: totals.comments },
    { key: 'shares', label: 'Shares', icon: Share2, value: totals.shares }
  ].sort((a, b) => b.value - a.value);
  const interactionMax = Math.max(...interactions.map((item) => item.value), 0);
  const top = [...reels].sort((a, b) => b.views_count - a.views_count || new Date(b.created_at) - new Date(a.created_at)).slice(0, 3);
  const topMax = top[0]?.views_count || 0;

  return (
    <div className="space-y-3 p-3">
      <section aria-label="Views" className="rounded-2xl border border-white/[0.06] bg-cp-card p-4">
        <p className="m-0 text-xs font-semibold text-cp-sub">Views</p>
        <p className="m-0 mt-1 text-5xl font-bold tracking-[-0.03em] text-cp-ink">{compactCount(totals.views)}</p>
        <p className="m-0 mt-1.5 text-xs text-cp-sub">
          {compactCount(totals.plays)} {totals.plays === 1 ? 'play' : 'plays'} across {totals.reels} {totals.reels === 1 ? 'Reel' : 'Reels'}. Your own views don't count.
        </p>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <StatTile label="Reach" value={compactCount(totals.reach)} note="Accounts that watched" />
        <StatTile label="Avg watch time" value={watchTime(totals.avg_watch_sec)} note="Per play" />
        <StatTile label="Engagement rate" value={percent(totals.engagement_rate)} note="Likes, comments, shares and saves per view" />
        <StatTile label="Completion rate" value={percent(totals.completion_rate)} note="Views watched to the end" />
      </div>

      <section aria-labelledby="studio-interactions" className="rounded-2xl border border-white/[0.06] bg-cp-card p-4">
        <h3 id="studio-interactions" className="m-0 text-sm font-bold text-cp-ink">Interactions</h3>
        <ul className="m-0 mt-3 list-none space-y-3 p-0">
          {interactions.map((item) => <BarRow key={item.key} icon={item.icon} label={item.label} value={item.value} max={interactionMax} />)}
        </ul>
      </section>

      {top.length > 0 && (
        <section aria-labelledby="studio-top" className="rounded-2xl border border-white/[0.06] bg-cp-card p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 id="studio-top" className="m-0 text-sm font-bold text-cp-ink">Top Reels by views</h3>
            <button type="button" onClick={onShowReels} className="text-xs font-semibold text-cp-link">See all</button>
          </div>
          <ol className="m-0 mt-3 list-none space-y-3 p-0">
            {top.map((reel) => (
              <li key={reel.id}>
                <button type="button" onClick={() => onOpenReel(reel)} className="flex w-full items-center gap-3 text-left">
                  <span className="block h-14 w-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.06]"><ReelPoster reel={reel} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-cp-ink">{reel.caption || categoryLabel(reel.category)}</span>
                    <span className="mt-1.5 flex items-center gap-2">
                      <span aria-hidden className="relative h-2 min-w-0 flex-1">
                        <span className="absolute inset-y-0 left-0 rounded-r bg-[#2563EB]" style={{ width: `${topMax ? Math.max((reel.views_count / topMax) * 100, reel.views_count ? 2 : 0) : 0}%` }} />
                      </span>
                      <span className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums text-cp-ink">{compactCount(reel.views_count)}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function ReelStats({ reel, maxViews, onOpenReel }) {
  const width = maxViews ? Math.max((reel.views_count / maxViews) * 100, reel.views_count ? 2 : 0) : 0;
  return (
    <article className="rounded-2xl border border-white/[0.06] bg-cp-card p-3" aria-label={`Reel from ${shortDate(reel.created_at)}`}>
      <div className="flex gap-3">
        <button type="button" onClick={() => onOpenReel(reel)} aria-label="Play this Reel" className="block h-[88px] w-[50px] shrink-0 overflow-hidden rounded-lg bg-white/[0.06]">
          <ReelPoster reel={reel} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="m-0 line-clamp-2 break-words text-sm text-cp-ink">{reel.caption || 'No caption'}</p>
          <p className="m-0 mt-0.5 text-[11px] text-cp-faint">
            {shortDate(reel.created_at)} · {categoryLabel(reel.category)}{reel.visibility && reel.visibility !== 'public' ? ' · Followers only' : ''}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <span className="text-xs text-cp-sub">Views</span>
            <span aria-hidden className="relative h-2 min-w-0 flex-1">
              <span className="absolute inset-y-0 left-0 rounded-r bg-[#2563EB]" style={{ width: `${width}%` }} />
            </span>
            <span className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums text-cp-ink">{compactCount(reel.views_count)}</span>
          </div>
        </div>
      </div>
      <dl className="m-0 mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-3">
        {[
          ['Avg watch', watchTime(reel.avg_watch_sec)],
          ['Completion', percent(reel.completion_rate)],
          ['Engagement', percent(reel.engagement_rate)]
        ].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-[11px] text-cp-faint">{label}</dt>
            <dd className="m-0 text-sm font-semibold tabular-nums text-cp-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-cp-sub">
        <span className="inline-flex items-center gap-1"><Heart size={12} aria-hidden /> {compactCount(reel.likes_count)}<span className="sr-only"> likes</span></span>
        <span className="inline-flex items-center gap-1"><MessageCircle size={12} aria-hidden /> {compactCount(reel.comments_count)}<span className="sr-only"> comments</span></span>
        <span className="inline-flex items-center gap-1"><Share2 size={12} aria-hidden /> {compactCount(reel.shares_count)}<span className="sr-only"> shares</span></span>
        <span className="inline-flex items-center gap-1"><Bookmark size={12} aria-hidden /> {compactCount(reel.saves_count)}<span className="sr-only"> saves</span></span>
      </p>
    </article>
  );
}

function DraftCover({ draft }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!draft.cover) return undefined;
    const next = URL.createObjectURL(draft.cover);
    const frame = window.requestAnimationFrame(() => setUrl(next));
    return () => {
      window.cancelAnimationFrame(frame);
      URL.revokeObjectURL(next);
    };
  }, [draft.cover]);
  return url
    ? <img decoding="async" src={url} alt="" className="h-full w-full object-cover" />
    : <span className="flex h-full w-full items-center justify-center text-cp-faint"><FileVideo size={18} aria-hidden /></span>;
}

function Drafts({ userId, token, onEditDraft, onCreate }) {
  const [state, setState] = useState({ status: 'loading', drafts: [], error: '' });
  const [confirm, setConfirm] = useState('');

  useEffect(() => {
    let cancelled = false;
    listDrafts(userId)
      .then((drafts) => { if (!cancelled) setState({ status: 'ready', drafts, error: '' }); })
      .catch((error) => { if (!cancelled) setState({ status: 'error', drafts: [], error: error?.message || 'Your drafts could not load.' }); });
    return () => { cancelled = true; };
  }, [userId, token]);

  const remove = async (id) => {
    setConfirm('');
    try {
      await deleteDraft(id);
      setState((current) => ({ ...current, drafts: current.drafts.filter((item) => item.id !== id) }));
    } catch (error) {
      setState((current) => ({ ...current, error: error?.message || 'The draft could not be deleted.' }));
    }
  };

  if (state.status === 'loading') {
    return (
      <SkeletonGroup label="Loading drafts" className="space-y-2 p-3">
        {[0, 1].map((item) => <Skeleton key={item} className="h-24 rounded-2xl" />)}
      </SkeletonGroup>
    );
  }
  return (
    <div className="p-3">
      <p className="m-0 mb-3 text-xs text-cp-sub">Drafts stay on this phone, up to {MAX_DRAFTS}. They are not backed up.</p>
      {state.error && <p role="alert" className="m-0 mb-3 text-xs text-rose-300">{state.error}</p>}
      {state.drafts.length === 0 ? (
        <EmptyState icon={FileVideo} title="No drafts" description="When you leave the Reel editor, you can save your work here and finish it later." actionLabel="Create a Reel" onAction={onCreate} />
      ) : (
        <ul className="m-0 list-none space-y-2 p-0" aria-label="Drafts">
          {state.drafts.map((draft) => (
            <li key={draft.id} className="rounded-2xl border border-white/[0.06] bg-cp-card p-3">
              <div className="flex gap-3">
                <span className="block h-[88px] w-[50px] shrink-0 overflow-hidden rounded-lg bg-white/[0.06]"><DraftCover draft={draft} /></span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 line-clamp-2 break-words text-sm text-cp-ink">{draft.caption?.trim() || 'No caption yet'}</p>
                  <p className="m-0 mt-0.5 text-[11px] text-cp-faint">
                    Saved {agoLabel(draft.updatedAt)} · {formatClock(Math.max((draft.trim?.end || draft.length || 0) - (draft.trim?.start || 0), 0))} · {categoryLabel(draft.category)}
                  </p>
                  {confirm === draft.id ? (
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => setConfirm('')} className={`${ui.secondary} h-9 flex-1 text-xs`}>Keep</button>
                      <button type="button" onClick={() => void remove(draft.id)} className={`${ui.danger} h-9 flex-1 text-xs`}>Delete draft</button>
                    </div>
                  ) : (
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => onEditDraft(draft)} className={`${ui.primary} h-9 flex-1 text-xs`}>Continue editing</button>
                      <button type="button" onClick={() => setConfirm(draft.id)} aria-label="Delete draft" className={`${ui.secondary} h-9 w-9 shrink-0 cp-hit`}><Trash2 size={15} /></button>
                    </div>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Creator studio: views, reach, watch time, engagement and completion across your Reels, a
 * card per Reel to compare them, and the drafts saved on this phone.
 */
export default function CreatorStudio({ userId, draftsToken = 0, initialTab = 'overview', onBack, onOpenReel, onEditDraft, onCreate }) {
  const [tab, setTab] = useState(initialTab);
  const [sort, setSort] = useState('newest');
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState({ status: 'loading', stats: null, error: '' });

  useEffect(() => {
    let cancelled = false;
    void fetchCreatorAnalytics().then(({ stats, error, missing }) => {
      if (cancelled) return;
      setState(error
        ? { status: 'error', stats: null, error: missing ? 'Creator stats are being set up. Check back in a few minutes.' : userError('Your stats could not load.', error) }
        : { status: 'ready', stats, error: '' });
    });
    return () => { cancelled = true; };
  }, [reloadToken]);

  const sorted = useMemo(() => {
    if (!state.stats) return [];
    const by = SORTS.find((item) => item.id === sort) || SORTS[0];
    return [...state.stats.reels].sort((a, b) => by.value(b) - by.value(a));
  }, [state.stats, sort]);
  const maxViews = Math.max(0, ...(state.stats?.reels || []).map((reel) => reel.views_count));
  const reload = () => {
    setState((current) => ({ ...current, status: 'loading' }));
    setReloadToken((value) => value + 1);
  };

  return (
    <ReelPanel
      title="Creator studio"
      onBack={onBack}
      actions={(
        <button type="button" onClick={onCreate} aria-label="Create a Reel" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-cp-ink active:bg-white/[0.06] cp-hit">
          <Plus size={21} />
        </button>
      )}
    >
      <div role="tablist" aria-label="Creator studio" className="sticky top-0 z-10 flex gap-1 border-b border-white/[0.06] bg-cp-bg px-3 py-2">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`h-9 flex-1 rounded-full text-[13px] font-semibold transition-colors ${tab === item.id ? 'bg-cp-ink text-cp-bg' : 'text-cp-sub active:bg-white/[0.06]'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'drafts' && <Drafts userId={userId} token={draftsToken} onEditDraft={onEditDraft} onCreate={onCreate} />}

      {tab !== 'drafts' && state.status === 'loading' && (
        <SkeletonGroup label="Loading your stats" className="space-y-3 p-3">
          <Skeleton className="h-32 rounded-2xl" />
          <div className="grid grid-cols-2 gap-3">{[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-24 rounded-2xl" />)}</div>
          <Skeleton className="h-40 rounded-2xl" />
        </SkeletonGroup>
      )}
      {tab !== 'drafts' && state.status === 'error' && (
        <div role="alert" className="px-6 py-12 text-center">
          <p className="m-0 text-sm text-rose-300">{state.error}</p>
          <button type="button" onClick={reload} className={`${ui.secondary} mt-4 h-10 px-5 text-sm cp-hit`}><RotateCcw size={15} /> Try again</button>
        </div>
      )}
      {tab !== 'drafts' && state.status === 'ready' && state.stats.totals.reels === 0 && (
        <EmptyState icon={BarChart3} title="No Reels yet" description="Post your first Reel to see views, watch time and engagement here." actionLabel="Create a Reel" onAction={onCreate} />
      )}
      {tab === 'overview' && state.status === 'ready' && state.stats.totals.reels > 0 && (
        <>
          <Overview stats={state.stats} onOpenReel={onOpenReel} onShowReels={() => setTab('reels')} />
          <p className="m-0 px-4 pb-4 text-[11px] text-cp-faint">
            Updated {state.stats.generatedAt ? agoLabel(state.stats.generatedAt) : 'just now'}.{' '}
            <button type="button" onClick={reload} className="font-semibold text-cp-link">Refresh</button>
          </p>
        </>
      )}
      {tab === 'reels' && state.status === 'ready' && state.stats.totals.reels > 0 && (
        <div className="p-3">
          <div role="radiogroup" aria-label="Sort Reels" className="native-scrollbar-hidden -mx-3 mb-3 flex gap-1.5 overflow-x-auto px-3">
            {SORTS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={sort === item.id}
                onClick={() => setSort(item.id)}
                className={`h-8 shrink-0 rounded-full px-3.5 text-[13px] font-semibold ${sort === item.id ? 'bg-[#2563EB] text-white' : 'border border-white/[0.08] bg-white/[0.06] text-cp-ink'} cp-hit`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <ul className="m-0 list-none space-y-2 p-0" aria-label="Your Reels">
            {sorted.map((reel) => <li key={reel.id}><ReelStats reel={reel} maxViews={maxViews} onOpenReel={onOpenReel} /></li>)}
          </ul>
          {state.stats.totals.reels > sorted.length && (
            <p className="m-0 mt-3 text-center text-[11px] text-cp-faint">Showing your newest {sorted.length} Reels. Totals include all {state.stats.totals.reels}.</p>
          )}
        </div>
      )}
    </ReelPanel>
  );
}
