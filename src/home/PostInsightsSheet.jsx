// Post insights, for the author only: views, likes, comments and saves, and who liked it.
// get_post_insights and get_post_likers refuse anyone else.
import React, { useCallback, useEffect, useState } from 'react';
import { Bookmark, ChevronLeft, ChevronRight, Eye, Heart, MessageCircle } from 'lucide-react';
import { ListRowSkeleton, Sheet, SkeletonGroup, TravellerAvatar, VerifiedBadge } from '../travelUi';
import { useBackLayer } from '../backStack';
import { isMissingSchemaError } from '../tripUtils';
import { OFFLINE_MESSAGE, isNetworkError } from '../userMessages';
import { compactCount } from '../reels/reelsApi';

const PAGE = 50;
const failText = (error, fallback) => (isNetworkError(error) ? OFFLINE_MESSAGE
  : isMissingSchemaError(error) ? 'Insights aren’t available yet. Try again in a little while.' : fallback);

export default function PostInsightsSheet({ supabase, postId, onOpenProfile = null, onClose }) {
  const [view, setView] = useState('stats');
  const [insights, setInsights] = useState({ status: 'loading', data: null, message: '' });
  const [likers, setLikers] = useState({ status: 'idle', rows: [], more: false, message: '' });

  useBackLayer(true, onClose);
  useBackLayer(view === 'likers', () => setView('stats'));

  useEffect(() => {
    let active = true;
    void supabase.rpc('get_post_insights', { p_post_id: postId }).then(({ data, error }) => {
      if (!active) return;
      if (error) setInsights({ status: 'error', data: null, message: failText(error, 'Could not load insights. Try again.') });
      else setInsights({ status: 'ready', data: data || {}, message: '' });
    });
    return () => { active = false; };
  }, [postId, supabase]);

  const loadLikers = useCallback(async (before = null) => {
    setLikers((current) => ({ ...current, status: before ? 'more' : 'loading', message: '' }));
    const { data, error } = await supabase.rpc('get_post_likers', { p_post_id: postId, p_limit: PAGE, p_before: before });
    if (error) {
      setLikers((current) => ({ ...current, status: 'error', message: failText(error, 'Could not load who liked this. Try again.') }));
      return;
    }
    const rows = data || [];
    setLikers((current) => ({ status: 'ready', rows: before ? [...current.rows, ...rows] : rows, more: rows.length === PAGE, message: '' }));
  }, [postId, supabase]);

  const openLikers = () => {
    setView('likers');
    if (likers.status === 'idle' || likers.status === 'error') void loadLikers();
  };

  const stats = insights.data || {};
  const cells = [
    ['views', 'Views', Eye],
    ['likes', 'Likes', Heart],
    ['comments', 'Comments', MessageCircle],
    ['saves', 'Saves', Bookmark]
  ];
  const views = Number(stats.views) || 0;
  const followerViews = Number(stats.follower_views) || 0;
  const likes = Number(stats.likes) || 0;

  return (
    <Sheet title={view === 'likers' ? 'Liked by' : 'Post insights'} onClose={onClose}>
      {view === 'stats' && (
        <div data-post-insights={insights.status} className="pb-2">
          {insights.status === 'error' ? (
            <p role="alert" className="py-8 text-center text-sm text-cp-sub">{insights.message}</p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/[0.07]">
                {cells.map(([key, label, Icon]) => (
                  <div key={key} data-insight={key} className="bg-cp-card px-4 py-4">
                    <dt className="flex items-center gap-1.5 text-xs font-semibold text-cp-sub"><Icon size={14} aria-hidden />{label}</dt>
                    <dd className="mt-1 text-[26px] font-extrabold leading-none tabular-nums text-cp-ink">
                      {insights.status === 'ready' ? compactCount(Number(stats[key]) || 0) : <span aria-hidden className="cp-skeleton inline-block h-6 w-12 rounded-md" />}
                    </dd>
                  </div>
                ))}
              </dl>
              {insights.status === 'ready' && views > 0 && (
                <p className="mt-3 text-[13px] text-cp-sub" data-insight="followers">
                  {followerViews.toLocaleString()} of {views.toLocaleString()} {views === 1 ? 'view' : 'views'} from your followers.
                </p>
              )}
              <button
                type="button"
                disabled={insights.status !== 'ready' || likes === 0}
                onClick={openLikers}
                data-insight-likers=""
                className="mt-3 flex min-h-12 w-full items-center gap-3 border-y border-white/[0.06] py-2 text-left transition active:opacity-70 disabled:opacity-50"
              >
                <Heart size={18} aria-hidden className="shrink-0 text-rose-400" />
                <span className="min-w-0 flex-1 text-[14.5px] font-semibold text-cp-ink">Liked by</span>
                <span className="text-sm tabular-nums text-cp-sub">{insights.status === 'ready' ? likes.toLocaleString() : ''}</span>
                <ChevronRight size={17} aria-hidden className="shrink-0 text-cp-faint" />
              </button>
              <p className="mt-3 text-xs text-cp-faint">Only you can see these numbers.</p>
            </>
          )}
        </div>
      )}

      {view === 'likers' && (
        <div data-post-likers={likers.status} className="pb-2">
          <button type="button" onClick={() => setView('stats')} className="-ml-1 mb-1 inline-flex h-11 items-center gap-1 px-1 text-[13px] font-semibold text-cp-link">
            <ChevronLeft size={16} aria-hidden />Insights
          </button>
          {likers.status === 'loading' && <SkeletonGroup label="Loading who liked this"><ListRowSkeleton rows={4} /></SkeletonGroup>}
          {likers.status === 'error' && (
            <p role="alert" className="py-6 text-center text-sm text-cp-sub">
              {likers.message} <button type="button" onClick={() => void loadLikers()} className="font-semibold text-cp-link">Try again</button>
            </p>
          )}
          {(likers.status === 'ready' || likers.status === 'more') && !likers.rows.length && (
            <p className="py-8 text-center text-sm text-cp-sub">No likes to show.</p>
          )}
          {likers.rows.length > 0 && (
            <ul className="divide-y divide-white/[0.06]">
              {likers.rows.map((person) => (
                <li key={person.user_id}>
                  <button
                    type="button"
                    disabled={!onOpenProfile}
                    onClick={() => onOpenProfile?.(person.user_id)}
                    className="flex w-full items-center gap-3 py-2.5 text-left transition active:opacity-70"
                  >
                    <TravellerAvatar profile={{ username: person.username, avatar_url: person.avatar_url }} size="h-10 w-10" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-sm font-semibold text-cp-ink"><span className="truncate">{person.username}</span><VerifiedBadge verified={person.is_verified} size={13} /></span>
                      {person.full_name && <span className="block truncate text-xs text-cp-sub">{person.full_name}</span>}
                    </span>
                    {person.i_follow && <span className="shrink-0 text-xs text-cp-faint">Following</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {likers.more && (
            <button
              type="button"
              disabled={likers.status === 'more'}
              onClick={() => void loadLikers(likers.rows.at(-1)?.liked_at || null)}
              className="mt-1 flex h-11 w-full items-center justify-center text-[13px] font-semibold text-cp-link disabled:text-cp-faint"
            >
              {likers.status === 'more' ? <span role="status" aria-label="Loading more" className="cp-skeleton inline-block h-3 w-16 rounded-full align-middle" /> : 'Show more'}
            </button>
          )}
        </div>
      )}
    </Sheet>
  );
}
