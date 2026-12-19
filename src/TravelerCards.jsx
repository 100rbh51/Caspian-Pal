import React, { useEffect, useState } from 'react';
import { Check, Clock3, Lock, MapPin, MessageCircle, Sparkles, UserPlus, Users, X } from 'lucide-react';
import { Skeleton, SkeletonGroup, TravellerAvatar, VerifiedBadge } from './travelUi';
import { ui } from './travelTheme';
import { loadSuggestedTravelers } from './discoverApi';
import { followStateFor, useFollowAction } from './followActions';

const FOLLOW_COPY = {
  follow: { label: 'Follow', Icon: UserPlus, verb: 'Follow' },
  following: { label: 'Following', Icon: Check, verb: 'Unfollow' },
  requested: { label: 'Requested', Icon: Clock3, verb: 'Cancel follow request to' }
};

export function FollowButton({ state = 'follow', busy = false, username = '', onClick, className = '' }) {
  const { label, Icon, verb } = FOLLOW_COPY[state] || FOLLOW_COPY.follow;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      aria-label={username ? `${verb} @${username}` : undefined}
      className={`${state === 'follow' ? ui.primary : ui.secondary} h-9 px-3 text-xs ${className}`}
    >
      <Icon size={14} strokeWidth={2.4} aria-hidden />
      {busy ? '…' : label}
    </button>
  );
}

function TravelerTags({ traveler, max = 3 }) {
  if (traveler.is_private) {
    return <p className="flex items-center gap-1 text-[11px] text-[#9CA3AF]"><Lock size={11} aria-hidden />Private account · follow to send a request</p>;
  }
  // Shared interests first (highlighted), then other interests, then visited places.
  const shared = new Set(traveler.commonInterests);
  const tags = [
    ...traveler.commonInterests.map((value) => ({ value, tone: 'shared' })),
    ...traveler.interests.filter((value) => !shared.has(value)).map((value) => ({ value, tone: 'interest' })),
    ...traveler.places.map((value) => ({ value, tone: 'place' }))
  ].slice(0, max);
  if (!tags.length) return null;
  return (
    <ul aria-label="Travel interests and places" className="flex flex-wrap gap-1.5">
      {tags.map(({ value, tone }) => (
        <li
          key={`${tone}-${value}`}
          className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${tone === 'shared'
            ? 'border-[#F59E0B]/40 bg-[#F59E0B]/[0.14] text-[#FBBF24]'
            : tone === 'interest'
              ? 'border-[#F59E0B]/20 bg-[#F59E0B]/[0.06] text-[#FCD34D]'
              : 'border-white/[0.08] bg-white/[0.04] text-[#E5E7EB]'}`}
        >
          {tone === 'shared' && <Sparkles size={10} aria-hidden className="shrink-0" />}
          {tone === 'place' && <MapPin size={10} aria-hidden className="shrink-0 opacity-70" />}
          <span className="truncate">{value}</span>
          {tone === 'shared' && <span className="sr-only"> (shared interest)</span>}
        </li>
      ))}
    </ul>
  );
}

function MemberMeta({ traveler }) {
  if (traveler.activity > 0) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden />Recently active
      </span>
    );
  }
  if (traveler.isNew) {
    return <span className="inline-flex shrink-0 items-center rounded-full bg-[#F59E0B]/10 px-2 py-0.5 text-[10px] font-semibold text-[#FBBF24]">New</span>;
  }
  return null;
}

/** Full-width traveller card for the Search "Discover Travelers" list and search results. */
export function TravelerRow({ traveler, followState, busy, onToggleFollow, onMessage, onOpenProfile }) {
  const name = traveler.full_name || traveler.username;
  return (
    <article className="cp-surface rounded-2xl p-3.5">
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => onOpenProfile(traveler.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left transition-transform duration-150 active:scale-[0.98]">
          <TravellerAvatar profile={traveler} size="h-12 w-12" className="text-sm ring-1 ring-white/10" />
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-[15px] font-bold tracking-[-0.01em] text-[#F3F4F6]">
              <span className="truncate">{name}</span>
              <VerifiedBadge verified={traveler.is_verified} size={14} />
            </span>
            <span className="block truncate text-xs text-[#9CA3AF]">@{traveler.username}</span>
            {traveler.followsYou && <span className="mt-0.5 block text-[11px] font-medium text-[#D1D5DB]">Follows you</span>}
          </span>
        </button>
        <MemberMeta traveler={traveler} />
      </div>
      <div className="mt-2.5 empty:hidden"><TravelerTags traveler={traveler} /></div>
      <div className={`mt-3 grid gap-2 ${traveler.canMessage ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <FollowButton state={followState} busy={busy} username={traveler.username} onClick={() => void onToggleFollow(traveler.id)} />
        {traveler.canMessage && (
          <button type="button" onClick={() => onMessage(traveler.id)} className={`${ui.secondary} h-9 px-3 text-xs`}>
            <MessageCircle size={14} aria-hidden />Message
          </button>
        )}
      </div>
    </article>
  );
}

/** Compact card for the Home "Suggested Travelers" strip. */
export function TravelerMiniCard({ traveler, followState, busy, onToggleFollow, onOpenProfile, onDismiss }) {
  const name = traveler.full_name || traveler.username;
  const [shared] = traveler.commonInterests;
  const extraShared = traveler.commonInterests.length - 1;
  return (
    <article className="cp-surface relative flex w-[156px] shrink-0 snap-start flex-col items-center rounded-2xl px-3 pb-3 pt-4 text-center">
      <button
        type="button"
        onClick={() => onDismiss(traveler.id)}
        aria-label={`Hide suggestion @${traveler.username}`}
        className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full text-[#6B7280] transition hover:bg-white/[0.06] hover:text-[#F3F4F6] active:scale-90"
      >
        <X size={14} aria-hidden />
      </button>
      <button type="button" onClick={() => onOpenProfile(traveler.id)} className="flex w-full min-w-0 flex-col items-center rounded-xl transition-transform duration-150 active:scale-[0.97]">
        <TravellerAvatar profile={traveler} size="h-16 w-16" className="text-lg ring-2 ring-white/10" />
        <span className="mt-2 flex max-w-full items-center justify-center gap-1 text-[13px] font-bold text-[#F3F4F6]">
          <span className="truncate">{name}</span>
          <VerifiedBadge verified={traveler.is_verified} size={13} />
        </span>
        <span className="block max-w-full truncate text-[11px] text-[#9CA3AF]">@{traveler.username}</span>
        <span className="mt-2 flex h-[22px] max-w-full items-center justify-center">
          {shared ? (
            <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/[0.14] px-2 py-0.5 text-[10px] font-semibold text-[#FBBF24]">
              <Sparkles size={10} aria-hidden className="shrink-0" />
              <span className="truncate">{shared}</span>
              {extraShared > 0 && <span className="shrink-0 tabular-nums">+{extraShared}</span>}
              <span className="sr-only"> shared interest{extraShared > 0 ? 's' : ''}</span>
            </span>
          ) : traveler.interests[0] || traveler.places[0] ? (
            <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-[#E5E7EB]">
              {!traveler.interests[0] && <MapPin size={10} aria-hidden className="shrink-0 opacity-70" />}
              <span className="truncate">{traveler.interests[0] || traveler.places[0]}</span>
            </span>
          ) : (
            <span className="text-[10px] text-[#6B7280]">{traveler.followsYou ? 'Follows you' : traveler.isNew ? 'New on Caspian' : 'Caspian traveller'}</span>
          )}
        </span>
      </button>
      <FollowButton className="mt-2.5 w-full" state={followState} busy={busy} username={traveler.username} onClick={() => void onToggleFollow(traveler.id)} />
    </article>
  );
}

// Survives the strip remounting (it moves within the feed once posts load) without refetching.
const suggestionCache = { key: '', at: 0, travelers: null };
const SUGGESTION_CACHE_MS = 120_000;

/** Home feed strip of real public members to follow. Hides itself when there is nobody to suggest. */
export function SuggestedTravelers({
  supabase, currentUser, followingUserIds = [], pendingFollowUserIds = [], onToggleFollow, onOpenProfile, onSeeAll,
  refreshToken = 0, className = ''
}) {
  const userId = currentUser?.id || '';
  const [result, setResult] = useState({ key: '', status: 'loading', travelers: [] });
  const [dismissed, setDismissed] = useState(() => new Set());
  const [busyIds, toggleFollow] = useFollowAction(onToggleFollow);
  const requestKey = `${userId}:${refreshToken}`;

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    const fresh = suggestionCache.key === requestKey && Date.now() - suggestionCache.at < SUGGESTION_CACHE_MS;
    (fresh ? Promise.resolve(suggestionCache.travelers) : loadSuggestedTravelers(supabase, userId))
      .then((travelers) => {
        if (!fresh) Object.assign(suggestionCache, { key: requestKey, at: Date.now(), travelers });
        if (active) setResult({ key: requestKey, status: 'ready', travelers });
      })
      .catch((error) => {
        console.error('Suggested travelers error:', error?.message || error);
        if (active) setResult({ key: requestKey, status: 'error', travelers: [] });
      });
    return () => { active = false; };
  }, [requestKey, supabase, userId]);

  // A refresh token change shows the skeleton again until the new list arrives.
  const status = result.key === requestKey ? result.status : 'loading';
  const visible = result.travelers.filter((traveler) => !dismissed.has(traveler.id));
  if (!userId || status === 'error' || (status === 'ready' && !visible.length)) return null;

  return (
    <section aria-label="Suggested travelers to connect" className={className}>
      <div className="mb-2.5 flex items-end justify-between gap-3 px-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-1.5 text-[15px] font-bold tracking-[-0.02em] text-[#F3F4F6]">
            <Users size={16} aria-hidden className="shrink-0 text-[#F59E0B]" />
            <span>Suggested Travelers to Connect</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#9CA3AF]">Real Caspian members. Follow to see their trips and Reels.</p>
        </div>
        {typeof onSeeAll === 'function' && (
          <button type="button" onClick={onSeeAll} className="shrink-0 rounded-full px-2 py-1 text-xs font-semibold text-[#FBBF24] transition hover:bg-white/[0.04] active:scale-95">See all</button>
        )}
      </div>
      {status === 'loading' ? (
        <SkeletonGroup label="Loading suggested travelers" className="flex gap-2.5 overflow-hidden px-4 pb-1">
          {[0, 1, 2].map((index) => <Skeleton key={index} className="h-[214px] w-[156px] shrink-0 rounded-2xl" />)}
        </SkeletonGroup>
      ) : (
        <div className="native-scrollbar-hidden flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1">
          {visible.map((traveler) => (
            <TravelerMiniCard
              key={traveler.id}
              traveler={traveler}
              followState={followStateFor(traveler.id, followingUserIds, pendingFollowUserIds)}
              busy={busyIds.has(traveler.id)}
              onToggleFollow={toggleFollow}
              onOpenProfile={onOpenProfile}
              onDismiss={(id) => setDismissed((previous) => new Set(previous).add(id))}
            />
          ))}
        </div>
      )}
    </section>
  );
}
