import React from 'react';
import { CalendarDays, CheckCircle2, ListChecks, MapPin, Plus, Quote, Route, Users, X } from 'lucide-react';
import { formatDateRange, formatINR, spotsLeft, tripTitleOf } from '../tripUtils';
import { POLL_MAX, POLL_MIN, POLL_OPTION_MAX, pollPercents } from './socialApi';

// What a post can carry besides photos: a quick travel poll and a quoted post or trip. Used by the
// Home cards, the post viewer and the composer.

// ---------------------------------------------------------------------------
// Polls
// ---------------------------------------------------------------------------

/**
 * A poll on a post. Before you vote the options are buttons; once you vote (or on your own poll)
 * each shows its share. Tap another option to switch, or your choice again to take it back.
 * poll undefined: still loading.
 */
export const PostPoll = React.memo(function PostPoll({ poll, busy = false, isOwn = false, onVote }) {
  if (poll === undefined) {
    return (
      <div aria-hidden className="mt-2 space-y-1.5">
        <span className="cp-skeleton block h-10 rounded-xl" />
        <span className="cp-skeleton block h-10 rounded-xl" />
      </div>
    );
  }
  if (!poll?.options?.length) return null;
  const voted = Boolean(poll.myOption);
  const results = voted || isOwn;
  const percents = pollPercents(poll);
  return (
    <div role="group" aria-label="Poll" className="mt-2 space-y-1.5" data-post-poll>
      {poll.options.map((option, index) => {
        const mine = option.id === poll.myOption;
        const share = percents[index];
        return (
          <button
            key={option.id}
            type="button"
            disabled={busy}
            aria-pressed={mine}
            aria-label={results
              ? `${option.label}, ${share} percent${mine ? ', your vote' : ''}`
              : `Vote for ${option.label}`}
            onClick={() => onVote?.(mine ? null : option.id)}
            className={`relative flex h-10 w-full min-w-0 items-center overflow-hidden rounded-xl border text-left text-[13px] font-semibold text-cp-ink transition active:scale-[0.99] disabled:opacity-70 ${mine ? 'border-[#2563EB]' : 'border-white/[0.12]'}`}
          >
            {results && (
              <span
                aria-hidden
                data-poll-bar
                className={`absolute inset-y-0 left-0 transition-[width] duration-500 ${mine ? 'bg-[#2563EB]/30' : 'bg-white/[0.08]'}`}
                style={{ width: `${share}%` }}
              />
            )}
            <span className="relative flex min-w-0 flex-1 items-center gap-1.5 px-3">
              {mine && <CheckCircle2 size={14} aria-hidden className="shrink-0 text-cp-link" />}
              <span className="min-w-0 truncate">{option.label}</span>
            </span>
            {results && <span className="relative shrink-0 px-3 text-xs tabular-nums text-cp-sub">{share}%</span>}
          </button>
        );
      })}
      <p className="m-0 text-[11px] text-cp-faint">
        {poll.total === 1 ? '1 vote' : `${poll.total.toLocaleString()} votes`}
        {voted ? ' · Tap your choice again to take it back' : results ? '' : ' · Tap to vote'}
      </p>
    </div>
  );
});

/** The poll part of the composer: 2 to 4 short options. */
export function PollEditor({ options, onChange, disabled = false }) {
  const update = (index, value) => onChange(options.map((option, at) => (at === index ? value.slice(0, POLL_OPTION_MAX) : option)));
  const remove = (index) => onChange(options.filter((_, at) => at !== index));
  return (
    <fieldset className="m-0 space-y-2 rounded-xl border border-white/[0.08] bg-cp-bg p-3" disabled={disabled}>
      <legend className="sr-only">Poll options</legend>
      <p className="m-0 flex items-center gap-1.5 text-xs font-semibold text-cp-ink">
        <ListChecks size={15} aria-hidden className="text-cp-link" />Poll options
        <span className="ml-auto font-normal text-cp-faint">Your caption is the question</span>
      </p>
      {options.map((option, index) => (
        <div key={index} className="flex items-center gap-2">
          <input
            value={option}
            maxLength={POLL_OPTION_MAX}
            onChange={(event) => update(index, event.target.value)}
            aria-label={`Option ${index + 1}`}
            placeholder={index === 0 ? 'e.g. Spiti' : index === 1 ? 'e.g. Meghalaya' : `Option ${index + 1}`}
            className="h-10 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-cp-card px-3 text-sm text-cp-ink placeholder:text-cp-faint outline-none focus:border-[#2563EB]"
          />
          {options.length > POLL_MIN && (
            <button type="button" aria-label={`Remove option ${index + 1}`} onClick={() => remove(index)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-cp-sub transition active:scale-90 cp-hit">
              <X size={15} aria-hidden />
            </button>
          )}
        </div>
      ))}
      {options.length < POLL_MAX && (
        <button type="button" onClick={() => onChange([...options, ''])} className="flex h-9 items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-cp-link cp-hit">
          <Plus size={14} aria-hidden />Add an option
        </button>
      )}
    </fieldset>
  );
}

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------

const TRIP_STATUS = { Planning: 'Planning', 'Companions Locked': 'Companions locked', 'Trip Completed': 'Completed' };

/**
 * The post or trip a post quotes, as a small card inside it. original undefined: still loading;
 * null: gone, or you may not see it.
 */
export function QuoteEmbed({ kind, original, onOpen = null }) {
  if (original === undefined) {
    return <span aria-hidden className="cp-skeleton mt-2 block h-20 rounded-2xl" />;
  }
  if (!original) {
    return (
      <p className="m-0 mt-2 flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-cp-card px-3 py-3 text-xs text-cp-sub">
        <Quote size={14} aria-hidden className="shrink-0 text-cp-faint" />
        {kind === 'trip' ? 'This trip is no longer available.' : 'This post is no longer available.'}
      </p>
    );
  }
  const Wrapper = onOpen ? 'button' : 'div';
  const wrapperProps = onOpen
    ? { type: 'button', onClick: onOpen, 'aria-label': kind === 'trip' ? `Open the quoted trip ${original.title || ''}`.trim() : `Open the quoted post by ${original.username}` }
    : {};
  if (kind === 'trip') {
    const left = spotsLeft(original);
    const route = [original.origin_city, original.destination].filter(Boolean).join(' to ');
    return (
      <Wrapper {...wrapperProps} data-quote-embed="trip" className="mt-2 block w-full min-w-0 rounded-2xl border border-white/[0.08] bg-cp-card p-3 text-left transition active:scale-[0.99]">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="flex h-5 shrink-0 items-center gap-1 rounded-full bg-[#2563EB] px-2 text-[10px] font-bold text-white"><Route size={11} aria-hidden />Trip</span>
          {TRIP_STATUS[original.status] && <span className="shrink-0 text-[10px] font-semibold text-cp-sub">{TRIP_STATUS[original.status]}</span>}
          <span className="min-w-0 truncate text-[11px] text-cp-faint">by {original.username || 'member'}</span>
        </span>
        <span className="mt-1.5 block truncate text-sm font-bold text-cp-ink">{tripTitleOf(original)}</span>
        <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-cp-sub">
          {route && <span className="flex min-w-0 items-center gap-1"><MapPin size={11} aria-hidden className="shrink-0 text-cp-link" /><span className="truncate">{route}</span></span>}
          {original.start_date && original.end_date && <span className="flex items-center gap-1"><CalendarDays size={11} aria-hidden className="shrink-0 text-cp-link" />{formatDateRange(original)}</span>}
          <span className="flex items-center gap-1">
            <Users size={11} aria-hidden className="shrink-0 text-cp-link" />
            {left > 0 ? `${left} ${left === 1 ? 'seat' : 'seats'} left` : 'Group is full'}
            {original.budget_per_person ? ` · ${formatINR(original.budget_per_person)}` : ''}
          </span>
        </span>
      </Wrapper>
    );
  }
  const photo = original.media?.[0] || '';
  return (
    <Wrapper {...wrapperProps} data-quote-embed="post" className="mt-2 flex w-full min-w-0 items-start gap-3 rounded-2xl border border-white/[0.08] bg-cp-card p-3 text-left transition active:scale-[0.99]">
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <Quote size={12} aria-hidden className="shrink-0 text-cp-link" />
          <span className="min-w-0 truncate text-xs font-bold text-cp-ink">{original.username || 'member'}</span>
          {original.location && <span className="min-w-0 truncate text-[11px] text-cp-faint">· {original.location}</span>}
        </span>
        {original.caption && <span className="mt-1 line-clamp-3 block whitespace-pre-wrap text-xs leading-relaxed text-cp-ink-3 [overflow-wrap:anywhere]">{original.caption}</span>}
        {original.has_poll && <span className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-cp-link"><ListChecks size={12} aria-hidden />Poll</span>}
      </span>
      {photo && <img src={photo} alt="" loading="lazy" decoding="async" className="h-16 w-16 shrink-0 rounded-xl object-cover" />}
    </Wrapper>
  );
}

// A profile grid tile for a post without photos: its words, and what kind of post it is.
export function TextPostTile({ post }) {
  const Icon = post.has_poll ? ListChecks : post.quote_kind ? Quote : null;
  return (
    <span data-text-tile className="flex h-full w-full flex-col justify-between gap-1 bg-cp-raised p-2 text-left">
      <span className="line-clamp-4 break-words text-[11px] font-semibold leading-snug text-cp-ink">{post.caption}</span>
      {Icon && (
        <span className="flex items-center gap-1 text-[10px] font-semibold text-cp-link">
          <Icon size={11} aria-hidden />{post.has_poll ? 'Poll' : 'Quote'}
        </span>
      )}
    </span>
  );
}
