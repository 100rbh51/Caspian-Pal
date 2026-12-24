import React from 'react';
import { Check, Clock3, Lock, MapPin, UserPlus, X } from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import { TravellerAvatar, VerifiedBadge } from './travelUi';
import { ui } from './travelTheme';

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
      aria-label={username ? `${verb} ${username}` : undefined}
      className={`${state === 'follow' ? ui.primary : ui.secondary} h-9 px-3 text-xs ${className} cp-hit`}
    >
      <Icon size={14} strokeWidth={2.4} aria-hidden />
      {busy ? '…' : label}
    </button>
  );
}

export function TravelerTags({ traveler, max = 3 }) {
  if (traveler.is_private) {
    return <p className="flex items-center gap-1 text-[11px] text-cp-sub"><Lock size={11} aria-hidden />Private account · follow to send a request</p>;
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
            ? 'border-[#2563EB]/40 bg-[#2563EB]/[0.14] text-cp-link-soft'
            : tone === 'interest'
              ? 'border-[#2563EB]/20 bg-[#2563EB]/[0.06] text-[#93C5FD]'
              : 'border-white/[0.08] bg-white/[0.04] text-cp-ink-2'}`}
        >
          {tone === 'shared' && <Check size={10} strokeWidth={3} aria-hidden className="shrink-0" />}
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
    return <span className="inline-flex shrink-0 items-center rounded-full bg-[#2563EB]/10 px-2 py-0.5 text-[10px] font-semibold text-cp-link-soft">New</span>;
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
            <span className="flex items-center gap-1 text-[15px] font-bold tracking-[-0.01em] text-cp-ink">
              <span className="truncate">{name}</span>
              <VerifiedBadge verified={traveler.is_verified} size={14} />
            </span>
            <span className="block truncate text-xs text-cp-sub">{traveler.username}</span>
            {traveler.followsYou && <span className="mt-0.5 block text-[11px] font-medium text-cp-ink-3">Follows you</span>}
          </span>
        </button>
        <MemberMeta traveler={traveler} />
      </div>
      <div className="mt-2.5 empty:hidden"><TravelerTags traveler={traveler} /></div>
      <div className={`mt-3 grid gap-2 ${traveler.canMessage ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <FollowButton state={followState} busy={busy} username={traveler.username} onClick={() => void onToggleFollow(traveler.id)} />
        {traveler.canMessage && (
          <button type="button" onClick={() => onMessage(traveler.id)} className={`${ui.secondary} h-9 px-3 text-xs cp-hit`}>
            <MessagesIcon size={14} aria-hidden />Message
          </button>
        )}
      </div>
    </article>
  );
}

/** Compact card for the Connect "Suggested for you" strip. */
// `fluid` fills a grid cell instead of the fixed-width card used in horizontal strips.
export function TravelerMiniCard({ traveler, followState, busy, onToggleFollow, onOpenProfile, onDismiss, fluid = false }) {
  const name = traveler.full_name || traveler.username;
  const [shared] = traveler.commonInterests;
  const extraShared = traveler.commonInterests.length - 1;
  return (
    <article className={`cp-surface relative flex flex-col items-center rounded-2xl px-3 pb-3 pt-4 text-center ${fluid ? 'w-full min-w-0' : 'w-[156px] shrink-0 snap-start'}`}>
      <button
        type="button"
        onClick={() => onDismiss(traveler.id)}
        aria-label={`Hide suggestion ${traveler.username}`}
        className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full text-cp-faint transition hover:bg-white/[0.06] hover:text-cp-ink active:scale-90 cp-hit"
      >
        <X size={14} aria-hidden />
      </button>
      <button type="button" onClick={() => onOpenProfile(traveler.id)} className="flex w-full min-w-0 flex-col items-center rounded-xl transition-transform duration-150 active:scale-[0.97]">
        <TravellerAvatar profile={traveler} size="h-16 w-16" className="text-lg ring-2 ring-white/10" />
        <span className="mt-2 flex max-w-full items-center justify-center gap-1 text-[13px] font-bold text-cp-ink">
          <span className="truncate">{name}</span>
          <VerifiedBadge verified={traveler.is_verified} size={13} />
        </span>
        <span className="block max-w-full truncate text-[11px] text-cp-sub">{traveler.username}</span>
        <span className="mt-2 flex h-[22px] max-w-full items-center justify-center">
          {shared ? (
            <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#2563EB]/40 bg-[#2563EB]/[0.14] px-2 py-0.5 text-[10px] font-semibold text-cp-link-soft">
              <Check size={10} strokeWidth={3} aria-hidden className="shrink-0" />
              <span className="truncate">{shared}</span>
              {extraShared > 0 && <span className="shrink-0 tabular-nums">+{extraShared}</span>}
              <span className="sr-only"> shared interest{extraShared > 0 ? 's' : ''}</span>
            </span>
          ) : traveler.interests[0] || traveler.places[0] ? (
            <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-cp-ink-2">
              {!traveler.interests[0] && <MapPin size={10} aria-hidden className="shrink-0 opacity-70" />}
              <span className="truncate">{traveler.interests[0] || traveler.places[0]}</span>
            </span>
          ) : (
            <span className="text-[10px] text-cp-faint">{traveler.followsYou ? 'Follows you' : traveler.isNew ? 'New on Caspian' : 'Caspian traveller'}</span>
          )}
        </span>
      </button>
      <FollowButton className="mt-2.5 w-full" state={followState} busy={busy} username={traveler.username} onClick={() => void onToggleFollow(traveler.id)} />
    </article>
  );
}
