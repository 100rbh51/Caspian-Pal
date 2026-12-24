import React, { useState } from 'react';
import { AlertCircle, ArrowUp, CalendarDays, CheckCircle2, Hash, MapPin, RefreshCw, Route, TrendingUp, Users, WifiOff } from 'lucide-react';
import { VerifiedBadge } from '../travelUi';
import { formatDateRange, formatINR, spotsLeft } from '../tripUtils';
import { PULL_THRESHOLD } from './usePullToRefresh';

// The pieces around the Home feed: the For you / Following switch with Refresh, Trending now,
// the "New posts" pill, the pull-to-refresh spinner, the offline and retry banner, the end of
// the feed, and the card for an open trip.

const MODES = [['Home', 'For you'], ['Following', 'Following'], ['Favorites', 'Favorites']];

export function FeedModeBar({ mode, onChange, refreshing = false, onRefresh }) {
  return (
    <div className="flex items-center gap-2 px-4 pb-2">
      <div role="group" aria-label="Feed" className="flex min-w-0 flex-1 rounded-full border border-white/[0.08] bg-cp-card p-0.5">
        {MODES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            onClick={() => onChange(value)}
            className={`h-8 min-w-0 flex-1 truncate rounded-full px-2 text-xs font-semibold transition active:scale-[0.97] ${mode === value ? 'bg-[#2563EB] text-white shadow-sm' : 'text-cp-sub'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-label={refreshing ? 'Refreshing feed' : 'Refresh feed'}
        aria-busy={refreshing || undefined}
        disabled={refreshing}
        onClick={onRefresh}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-cp-card text-cp-ink transition active:scale-90 disabled:text-cp-link"
      >
        <RefreshCw size={16} aria-hidden className={refreshing ? 'animate-spin' : ''} />
      </button>
    </div>
  );
}

export function TrendingStrip({ tags = [], places = [], onTag, onPlace }) {
  if (!tags.length && !places.length) return null;
  const chips = [];
  const longest = Math.max(tags.length, places.length);
  // Hashtags and places take turns so both show on a small screen.
  for (let index = 0; index < longest; index += 1) {
    if (tags[index]) chips.push({ kind: 'tag', value: tags[index] });
    if (places[index]) chips.push({ kind: 'place', value: places[index] });
  }
  return (
    <section aria-label="Trending now" className="pb-2.5">
      <h2 className="flex items-center gap-1.5 px-4 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-cp-faint">
        <TrendingUp size={13} aria-hidden className="text-cp-link" />Trending now
      </h2>
      <div className="native-scrollbar-hidden flex gap-2 overflow-x-auto overscroll-x-contain px-4">
        {chips.map((chip) => (
          <button
            key={`${chip.kind}-${chip.value}`}
            type="button"
            onClick={() => (chip.kind === 'tag' ? onTag(chip.value) : onPlace(chip.value))}
            aria-label={chip.kind === 'tag' ? `Trending hashtag #${chip.value}` : `Trending destination ${chip.value}`}
            className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-white/[0.08] bg-cp-card px-3 text-xs font-semibold text-cp-ink transition active:scale-95"
          >
            {chip.kind === 'tag'
              ? <Hash size={12} aria-hidden className="text-cp-link" />
              : <MapPin size={12} aria-hidden className="text-cp-link" />}
            <span className="max-w-36 truncate">{chip.value}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function NewPostsPill({ count, onShow }) {
  if (!count) return null;
  return (
    <button
      type="button"
      onClick={onShow}
      className="cp-new-posts-pill flex h-9 items-center gap-1.5 rounded-full bg-[#2563EB] px-4 text-xs font-bold text-white shadow-lg shadow-black/40 transition active:scale-95"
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
      <button type="button" disabled={busy} onClick={onRetry} className="h-8 shrink-0 rounded-full bg-[#2563EB] px-3.5 text-xs font-bold text-white transition active:scale-95 disabled:opacity-60">
        {busy ? 'Retrying…' : 'Retry'}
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
      <button type="button" onClick={onBackToTop} className="mt-4 flex h-9 items-center gap-1.5 rounded-full border border-white/[0.12] px-4 text-xs font-semibold text-cp-ink transition active:scale-95">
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
  onOpenProfile,
  onOpenTrip,
  onToggleFollow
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
  return (
    <article aria-label={`Trip by @${trip.username}`} data-trip-card className="relative pb-4">
      <div className="flex items-center gap-2.5 px-3 py-2">
        <button type="button" onClick={onOpenProfile} aria-label={`Open @${trip.username}'s profile`} className="relative h-9 w-9 shrink-0 rounded-full transition-transform active:scale-95">
          <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-cp-raised text-xs font-bold text-white ring-1 ring-white/10">
            {trip.avatar_url && !avatarFailed
              ? <img src={trip.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full rounded-full object-cover" onError={() => setAvatarFailed(true)} />
              : initial}
          </span>
          {isOnline && <span aria-label="Active now" className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-black bg-emerald-400" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1">
            <button type="button" onClick={onOpenProfile} className="min-w-0 truncate text-[13px] font-bold text-cp-ink">@{trip.username}</button>
            <VerifiedBadge verified={trip.is_verified} size={13} />
            {showFollowPill && (
              <button
                type="button"
                disabled={followBusy}
                aria-label={isFollowing ? `Unfollow @${trip.username}` : isPending ? `Cancel follow request to @${trip.username}` : `Follow @${trip.username}`}
                onClick={onToggleFollow}
                className={`ml-1 flex h-6 shrink-0 items-center rounded-full px-2.5 text-[11px] font-bold transition active:scale-95 disabled:opacity-60 ${isFollowing || isPending ? 'border border-white/[0.14] text-cp-ink-3' : 'bg-[#2563EB] text-white'}`}
              >
                {isFollowing ? 'Following' : isPending ? 'Requested' : 'Follow'}
              </button>
            )}
          </div>
          <p className="truncate text-[11px] leading-tight text-cp-sub">is planning a trip{isFollowing ? '' : ' · Suggested for you'}</p>
        </div>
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
        <button type="button" onClick={onOpenTrip} className="mt-3.5 flex h-10 w-full items-center justify-center rounded-xl bg-[#2563EB] text-sm font-bold text-white transition active:scale-[0.98]">
          View trip
        </button>
      </div>
      {timestamp && <p className="mt-2 px-3 text-left text-[9px] uppercase tracking-wide text-cp-faint">{timestamp}</p>}
    </article>
  );
});
