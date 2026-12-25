import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowUp, CalendarDays, Check, CheckCircle2, MapPin, MessagesSquare, Plus, Quote, RefreshCw, Route, Users, WifiOff } from 'lucide-react';
import { EmptyState, Sheet, VerifiedBadge } from '../travelUi';
import RepostIcon from '../RepostIcon';
import { formatDateRange, formatINR, spotsLeft } from '../tripUtils';
import { PULL_THRESHOLD } from './usePullToRefresh';

// The pieces around the Home feed: the For you / Following / Favorites / Trips / Communities switch
// with Refresh, the "New posts" pill, the pull-to-refresh spinner, the offline and
// retry banner, the end of the feed, the card for an open trip, the latest talk in your
// communities (or, in none yet, suggested communities to join and Create), and the Repost or
// Quote choice.

const MODES = [['Home', 'For you'], ['Following', 'Following'], ['Favorites', 'Favorites'], ['Trips', 'Trips'], ['Communities', 'Communities']];

// How far the edge fade reaches (see .cp-edge-fade); a chosen mode is scrolled clear of it.
const EDGE_FADE = 28;

export function FeedModeBar({ mode, onChange, refreshing = false, onRefresh }) {
  const barRef = useRef(null);
  // The bar fades out only on a side with more modes to scroll to, so a word is never cut off hard.
  const markEdges = useCallback(() => {
    const bar = barRef.current;
    if (!bar) return;
    const end = bar.scrollWidth - bar.clientWidth;
    bar.toggleAttribute('data-more-start', bar.scrollLeft > 1);
    bar.toggleAttribute('data-more-end', bar.scrollLeft < end - 1);
  }, []);
  useEffect(() => {
    const bar = barRef.current;
    markEdges();
    if (!bar || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(markEdges);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [markEdges]);
  // The chosen mode scrolls fully into view, clear of the fade.
  useEffect(() => {
    const bar = barRef.current;
    const active = bar?.querySelector('[aria-pressed="true"]');
    if (!bar || !active) return;
    const left = active.offsetLeft - bar.offsetLeft;
    const right = left + active.offsetWidth;
    if (left - EDGE_FADE < bar.scrollLeft) bar.scrollTo({ left: Math.max(0, left - EDGE_FADE), behavior: 'smooth' });
    else if (right + EDGE_FADE > bar.scrollLeft + bar.clientWidth) bar.scrollTo({ left: right - bar.clientWidth + EDGE_FADE, behavior: 'smooth' });
  }, [mode]);
  return (
    <div className="flex items-center gap-2 px-4 pb-2">
      {/* The outline sits on its own layer, so it stays crisp while the modes fade under it. The scroller
          reaches 6px past it above and below, which keeps each mode's full 44px tap area. */}
      <div className="relative flex min-w-0 flex-1">
        <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full border border-white/[0.08] bg-cp-card" />
        <div
          ref={barRef}
          role="group"
          aria-label="Feed"
          onScroll={markEdges}
          className="cp-edge-fade no-scrollbar relative -my-1.5 flex min-w-0 flex-1 snap-x snap-proximity scroll-px-[3px] gap-0.5 overflow-x-auto overscroll-x-contain px-[3px] py-[9px]"
        >
          {MODES.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => onChange(value)}
              className={`h-8 shrink-0 snap-start whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition active:scale-[0.97] ${mode === value ? 'bg-[#2563EB] text-white shadow-sm' : 'text-cp-sub'} cp-hit`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        aria-label={refreshing ? 'Refreshing feed' : 'Refresh feed'}
        aria-busy={refreshing || undefined}
        disabled={refreshing}
        onClick={onRefresh}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-cp-card text-cp-ink transition active:scale-90 disabled:text-cp-link cp-hit"
      >
        <RefreshCw size={16} aria-hidden className={refreshing ? 'animate-spin' : ''} />
      </button>
    </div>
  );
}

export function NewPostsPill({ count, onShow }) {
  if (!count) return null;
  return (
    <button
      type="button"
      onClick={onShow}
      className="cp-new-posts-pill flex h-9 items-center gap-1.5 rounded-full bg-[#2563EB] px-4 text-xs font-bold text-white shadow-lg shadow-black/40 transition active:scale-95 cp-hit"
    >
      <ArrowUp size={14} aria-hidden />
      {count === 1 ? '1 new post' : count > 9 ? 'New posts' : `${count} new posts`}
    </button>
  );
}

export function PullIndicator({ distance = 0, refreshing = false }) {
  if (!distance && !refreshing) return null;
  const ready = distance >= PULL_THRESHOLD;
  const offset = refreshing && !distance ? 48 : distance;
  return (
    <span
      role={refreshing ? 'status' : undefined}
      aria-label={refreshing ? 'Refreshing feed' : undefined}
      className="pointer-events-none flex justify-center overflow-hidden transition-[height] duration-150"
      style={{ height: `${offset}px` }}
    >
      <span className={`mt-2 flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.08] bg-cp-card shadow-lg ${ready || refreshing ? 'text-cp-link' : 'text-cp-sub'}`}>
        <RefreshCw
          size={17}
          aria-hidden
          className={refreshing ? 'animate-spin' : ''}
          style={refreshing ? undefined : { transform: `rotate(${Math.round(distance * 4)}deg)` }}
        />
      </span>
    </span>
  );
}

// Offline, or the last load failed while cards are on screen: the cards stay, this says why.
export function FeedNotice({ offline = false, error = '', busy = false, onRetry }) {
  if (!offline && !error) return null;
  if (offline) {
    return (
      <div role="status" className="mx-4 mb-3 flex items-center gap-2.5 rounded-2xl border border-[#2563EB]/30 bg-[#2563EB]/10 px-3 py-2.5">
        <WifiOff size={16} aria-hidden className="shrink-0 text-cp-link" />
        <p className="min-w-0 flex-1 text-xs text-cp-ink">You're offline. Showing what was already loaded.</p>
      </div>
    );
  }
  return (
    <div role="alert" className="mx-4 mb-3 flex items-center gap-2.5 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3 py-2.5">
      <AlertCircle size={16} aria-hidden className="shrink-0 text-rose-300" />
      <p className="min-w-0 flex-1 text-xs text-cp-ink">{error}</p>
      <button type="button" disabled={busy} onClick={onRetry} className="h-8 shrink-0 rounded-full bg-[#2563EB] px-3.5 text-xs font-bold text-white transition active:scale-95 disabled:opacity-60 cp-hit">
        {busy ? 'Trying again…' : 'Try again'}
      </button>
    </div>
  );
}

export function CaughtUpCard({ onBackToTop }) {
  return (
    <div className="mx-4 my-6 flex flex-col items-center rounded-2xl border border-white/[0.08] bg-cp-card px-6 py-7 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#2563EB]/15 text-cp-link">
        <CheckCircle2 size={26} aria-hidden />
      </span>
      <p className="mt-3 text-sm font-bold text-cp-ink">You're all caught up</p>
      <p className="mt-1 text-xs text-cp-sub">That's everything for now. Pull down or tap refresh to see new posts.</p>
      <button type="button" onClick={onBackToTop} className="mt-4 flex h-9 items-center gap-1.5 rounded-full border border-white/[0.12] px-4 text-xs font-semibold text-cp-ink transition active:scale-95 cp-hit">
        <ArrowUp size={14} aria-hidden />Back to top
      </button>
    </div>
  );
}

const STATUS_LABELS = { Planning: 'Planning', 'Companions Locked': 'Companions locked' };

// An open trip in the feed: who is going, where and when, spots and budget, and a way in.
export const TripFeedCard = React.memo(function TripFeedCard({
  trip,
  isFollowing = false,
  isPending = false,
  showFollowPill = false,
  followBusy = false,
  isOnline = false,
  timestamp = '',
  joinBusy = false,
  onOpenProfile,
  onOpenTrip,
  onToggleFollow,
  onJoin = null,
  onQuote = null
}) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const shape = {
    start_date: trip.trip_start,
    end_date: trip.trip_end,
    max_companions: trip.trip_max_companions,
    companions_count: trip.trip_companions
  };
  const left = spotsLeft(shape);
  const dates = trip.trip_start && trip.trip_end ? formatDateRange(shape) : '';
  const route = [trip.trip_origin, trip.trip_destination].filter(Boolean).join(' to ');
  const initial = (trip.username || 'M').slice(0, 1).toUpperCase();
  // Your place on the trip: asked (pending), in (accepted or a member), or turned down.
  const status = trip.trip_request_status || '';
  const going = status === 'accepted' || status === 'member';
  const canAsk = Boolean(onJoin) && !status && left > 0;
  return (
    <article aria-label={`Trip by ${trip.username}`} data-trip-card className="relative pb-4">
      <div className="flex items-center gap-2.5 px-3 py-2">
        <button type="button" onClick={onOpenProfile} aria-label={`Open ${trip.username}'s profile`} className="relative h-9 w-9 shrink-0 rounded-full transition-transform active:scale-95 cp-hit">
          <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-cp-raised text-xs font-bold text-white ring-1 ring-white/10">
            {trip.avatar_url && !avatarFailed
              ? <img src={trip.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full rounded-full object-cover" onError={() => setAvatarFailed(true)} />
              : initial}
          </span>
          {isOnline && <span aria-label="Active now" className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-black bg-emerald-400" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1">
            <button type="button" onClick={onOpenProfile} className="min-w-0 truncate text-[13px] font-bold text-cp-ink">{trip.username}</button>
            <VerifiedBadge verified={trip.is_verified} size={13} />
            {showFollowPill && (
              <button
                type="button"
                disabled={followBusy}
                aria-label={isFollowing ? `Unfollow ${trip.username}` : isPending ? `Cancel follow request to ${trip.username}` : `Follow ${trip.username}`}
                onClick={onToggleFollow}
                className={`ml-1 flex h-6 shrink-0 items-center rounded-full px-2.5 text-[11px] font-bold transition active:scale-95 disabled:opacity-60 ${isFollowing || isPending ? 'border border-white/[0.14] text-cp-ink-3' : 'bg-[#2563EB] text-white'} cp-hit`}
              >
                {isFollowing ? 'Following' : isPending ? 'Requested' : 'Follow'}
              </button>
            )}
          </div>
          <p className="truncate text-[11px] leading-tight text-cp-sub">is planning a trip{isFollowing ? '' : ' · Suggested for you'}</p>
        </div>
        {onQuote && (
          <button type="button" aria-label="Quote this trip" onClick={onQuote} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-cp-ink transition active:scale-90 cp-hit">
            <Quote size={19} aria-hidden />
          </button>
        )}
      </div>
      <div className="mx-2 rounded-2xl border border-white/[0.08] bg-cp-card p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex h-6 items-center gap-1 rounded-full bg-[#2563EB] px-2.5 text-[11px] font-bold text-white"><Route size={12} aria-hidden />Trip</span>
          {STATUS_LABELS[trip.trip_status] && <span className="flex h-6 items-center rounded-full border border-white/[0.12] px-2.5 text-[11px] font-semibold text-cp-sub">{STATUS_LABELS[trip.trip_status]}</span>}
          {trip.trip_code && <span className="ml-auto text-[10px] font-semibold uppercase tracking-wide text-cp-faint">{trip.trip_code}</span>}
        </div>
        <h3 className="mt-2.5 text-base font-bold leading-snug text-cp-ink">{trip.trip_title || 'Trip'}</h3>
        <ul className="mt-2 space-y-1.5 text-xs text-cp-sub">
          {route && <li className="flex items-center gap-1.5"><MapPin size={13} aria-hidden className="shrink-0 text-cp-link" /><span className="truncate">{route}</span></li>}
          {dates && <li className="flex items-center gap-1.5"><CalendarDays size={13} aria-hidden className="shrink-0 text-cp-link" /><span className="truncate">{dates}</span></li>}
          <li className="flex items-center gap-1.5">
            <Users size={13} aria-hidden className="shrink-0 text-cp-link" />
            <span className="truncate">
              {left > 0 ? `${left} of ${trip.trip_max_companions || 0} ${left === 1 ? 'spot' : 'spots'} left` : 'Group is full'}
              {trip.trip_budget ? ` · ${formatINR(trip.trip_budget)} per person` : ''}
            </span>
          </li>
        </ul>
        {trip.caption && <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-cp-ink-3">{trip.caption}</p>}
        <div className="mt-3.5 flex gap-2">
          {canAsk && (
            <button type="button" disabled={joinBusy} onClick={onJoin} aria-label="Request to join this trip" className="flex h-10 min-w-0 flex-1 items-center justify-center rounded-xl bg-[#2563EB] px-2 text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-60">
              <span className="truncate">{joinBusy ? 'Sending…' : 'Request to join'}</span>
            </button>
          )}
          {(status === 'pending' || going) && (
            <button type="button" onClick={onOpenTrip} className="flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#2563EB]/50 bg-[#2563EB]/10 px-2 text-sm font-bold text-cp-link transition active:scale-[0.98]">
              <Check size={15} aria-hidden className="shrink-0" /><span className="truncate">{going ? "You're going" : 'Requested'}</span>
            </button>
          )}
          <button type="button" onClick={onOpenTrip} className={`flex h-10 min-w-0 flex-1 items-center justify-center rounded-xl px-2 text-sm font-bold transition active:scale-[0.98] ${canAsk || status === 'pending' || going ? 'border border-white/[0.12] text-cp-ink' : 'bg-[#2563EB] text-white'}`}>
            <span className="truncate">View trip</span>
          </button>
        </div>
      </div>
      {timestamp && <p className="mt-2 px-3 text-left text-[9px] uppercase tracking-wide text-cp-faint">{timestamp}</p>}
    </article>
  );
});

// ---------------------------------------------------------------------------
// Communities on Home: your travel communities and their latest talk
// ---------------------------------------------------------------------------

const ago = (value) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
};

// `discover` is what to show while you are in no community (SuggestedCommunities from App).
export function CommunityFeed({ state, hidden, discover = null, onOpenCommunity, onCreate }) {
  if (state.status === 'loading' && !state.communities.length) {
    return (
      <div aria-hidden className="space-y-2 px-4 pb-3">
        <span className="cp-skeleton block h-9 w-2/3 rounded-full" />
        <span className="cp-skeleton block h-24 rounded-2xl" />
      </div>
    );
  }
  if (!state.communities.length) return discover;
  const discussions = state.discussions
    .map((thread) => ({ ...thread, messages: thread.messages.filter((message) => !hidden.has(message.user_id)) }))
    .filter((thread) => thread.messages.length);
  return (
    <section aria-label="Your communities" className="pb-3">
      <div className="no-scrollbar flex gap-2 overflow-x-auto overscroll-x-contain px-4 pb-2.5">
        {state.communities.map((community) => (
          <button
            key={community.id}
            type="button"
            onClick={() => onOpenCommunity(community.id)}
            aria-label={`Open ${community.name}`}
            className="flex h-9 max-w-[70%] shrink-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-cp-card px-3 text-xs font-semibold text-cp-ink transition active:scale-95 cp-hit"
          >
            <MessagesSquare size={13} aria-hidden className="shrink-0 text-cp-link" />
            <span className="min-w-0 truncate">{community.name}</span>
            <span className="shrink-0 font-normal text-cp-faint">{Number(community.member_count) || 0}</span>
          </button>
        ))}
        {onCreate && (
          <button
            type="button"
            data-community-strip-create=""
            onClick={onCreate}
            aria-label="Create a travel community"
            className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-dashed border-white/[0.16] px-3 text-xs font-semibold text-cp-sub transition active:scale-95 cp-hit"
          >
            <Plus size={14} strokeWidth={2.4} aria-hidden /> New
          </button>
        )}
      </div>
      {discussions.length > 0 && (
        <>
          <h2 className="px-4 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-cp-faint">Latest discussions</h2>
          <ul className="m-0 list-none space-y-2 px-4">
            {discussions.map(({ community, messages }) => (
              <li key={community.id}>
                <button
                  type="button"
                  onClick={() => onOpenCommunity(community.id)}
                  data-community-discussion
                  className="block w-full rounded-2xl border border-white/[0.08] bg-cp-card px-3.5 py-3 text-left transition active:scale-[0.99]"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="min-w-0 truncate text-sm font-bold text-cp-ink">{community.name}</span>
                    {community.tag && <span className="shrink-0 rounded-full border border-white/[0.12] px-2 py-0.5 text-[10px] font-semibold text-cp-sub">{community.tag}</span>}
                    <span className="ml-auto shrink-0 text-[11px] text-cp-faint">{ago(messages[0].created_at)}</span>
                  </span>
                  {messages.map((message) => (
                    <span key={message.id} className="mt-1.5 flex min-w-0 items-baseline gap-1.5 text-xs">
                      <span className="shrink-0 font-semibold text-cp-ink-3">{message.username ? message.username : message.sender_name || 'Member'}</span>
                      <span className="min-w-0 truncate text-cp-sub">{message.preview}</span>
                    </span>
                  ))}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <h2 className="px-4 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-cp-faint">From your communities</h2>
    </section>
  );
}

// An empty Trips or Communities stream (Communities without any community shows CommunityFeed).
export function ModeEmpty({ mode, onCreateTrip }) {
  if (mode === 'Trips') {
    return (
      <EmptyState
        icon={Route}
        title="No open trips right now"
        description="Trips that are still looking for companions show up here, with stories from the road."
        actionLabel="Post a trip"
        onAction={onCreateTrip}
        className="py-12"
      />
    );
  }
  return (
    <EmptyState
      icon={MessagesSquare}
      title="Nothing shared in your communities yet"
      description="Posts and Reels from fellow members will show up here."
      className="py-10"
    />
  );
}

// Tapping Repost on a post: repost it as it is, or quote it with your own words.
export function RepostChoiceSheet({ item, reposted = false, onRepost, onQuote, onClose }) {
  return (
    <Sheet title="Repost" onClose={onClose}>
      <div className="space-y-2 pb-1">
        <button type="button" onClick={onRepost} className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.08] bg-cp-card p-3.5 text-left transition active:scale-[0.99]">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cp-raised text-cp-ink"><RepostIcon size={21} active={reposted} /></span>
          <span className="min-w-0">
            <span className="block text-sm font-bold text-cp-ink">{reposted ? 'Undo repost' : 'Repost'}</span>
            <span className="block text-xs text-cp-sub">{reposted ? 'Take it off your profile' : `Share ${item.username}'s post on your profile now`}</span>
          </span>
        </button>
        <button type="button" onClick={onQuote} className="flex w-full items-center gap-3 rounded-2xl border border-[#2563EB]/50 bg-[#2563EB]/10 p-3.5 text-left transition active:scale-[0.99]">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white"><Quote size={20} aria-hidden /></span>
          <span className="min-w-0">
            <span className="block text-sm font-bold text-cp-ink">Quote</span>
            <span className="block text-xs text-cp-sub">Add your own words, with the post inside yours</span>
          </span>
        </button>
      </div>
    </Sheet>
  );
}
