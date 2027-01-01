import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CaspianDateRange } from './components/CaspianDatePicker';
import { isWideNow, useWideLayout } from './desktop/wide';
import {
  Bookmark, CalendarDays, Check, CheckCircle2, ChevronRight, Clock3, Compass, Flag, Flame, IdCard, Inbox, LogOut, MapPin,
  Pencil, Plus, RefreshCw, Route, Search, Send, Share2, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Users, Wallet, X
} from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import {
  DESTINATION_REGIONS, TRAVELLER_COLUMNS,
  cleanSearchTerm, costSplitPhrase, formatDateRange, formatINR, friendlyTripError, isPolicyError, isTripCode,
  isMissingSchemaError, joinBlockCode, joinBlockReason, matchesRegion, normalizeTripCode, perPersonLabel, placeNameOf, seatsLabel, selectTripsWithCostSplit, spotsLeft,
  statsById, todayIST, tripLengthDays, tripTiming, tripTitleOf
} from './tripUtils';
import {
  CostSplitTags, EmptyState, RatingSummary, Sheet, SkeletonGroup, StatusPill, TravellerAvatar, TripCardSkeleton, VerifiedBadge
} from './travelUi';
import { ui } from './travelTheme';
import ReportSheet from './ReportSheet';
import { useBackLayer } from './backStack';
import { CostBreakdown, ExpenseSplitter, SafetyCard, TripRouteSection } from './TripPlanPanels';
import { STOP_COLUMNS, routeForTrip } from './tripRoute';
import { openTripPlace } from './components/locationSheet';
import { useTripLiveTracking } from './useTripLiveTracking';
import { stopLiveShare } from './tripLiveShare';
import { TripPartyNote } from './trips/HostParty';
import { equalShare, estimateTotalOf, formatMoney, groupSizeOf } from './tripMoney';
import OriginPicker from './OriginPicker';
const TripsMapPanel = lazy(() => import('./trips/TripsMapPanel'));
const LAYOUT_KEY = 'caspian.trips-layout';
import { originPattern } from './originFilter';
import { rankTripsForStyle, tripStyleScore } from './travelStyle';
import useEdgeFade from './drawer/useEdgeFade';
import { removeHostCover, tripCoverFor } from './trips/tripCovers';
import { shareTripLink } from './tripLink';
import ApplicantTrustCard from './trips/ApplicantTrustCard';
import { userError } from './userMessages';
import { AD_PLACEMENTS, useMonetization, useSponsoredCards, withSponsoredSlots } from './monetization/AdSlotConfig';
import NativeAdCard from './monetization/NativeAdCard';
import { hostShareOf } from './monetization/platformFee';
import TripBookingSheet, { TripCostBreakdown } from './trips/TripBookingSheet';
import DestinationPartnersCard from './trips/DestinationPartnersCard';

// Edit trip reuses the Post a trip sheet.
const CreateTripSheet = lazy(() => import('./CreateTripSheet'));

const VIEWS = [
  ['explore', 'Open trips'],
  ['mine', 'My trips'],
  ['requests', 'Requests']
];
// My trips, split up: upcoming trips you host, upcoming trips you joined, requests you sent, and
// trips that are over.
const MINE_TABS = [
  ['hosted', 'Hosted'],
  ['joined', 'Joined'],
  ['requests', 'Requests'],
  ['past', 'Past']
];
const isPastTrip = (trip) => ['ended', 'done'].includes(tripTiming(trip).phase);

// The My trips segments; on a small phone the row scrolls and fades at the edge with more.
function MineTabs({ value, counts, onChange }) {
  const ref = useEdgeFade(value);
  return (
    <div ref={ref} role="tablist" aria-label="My trips" className="cp-edge-fade native-scrollbar-hidden -mx-4 mb-1 flex gap-1.5 overflow-x-auto overscroll-x-contain px-4 pb-2 pt-1">
      {MINE_TABS.map(([key, label]) => {
        const on = value === key;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(key)}
            className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors duration-150 ${on ? 'bg-cp-ink text-cp-bg' : 'bg-white/[0.06] text-cp-ink-3 hover:text-cp-ink'} cp-hit`}
          >
            {label}
            <span className={`text-xs font-semibold tabular-nums ${on ? 'opacity-70' : 'text-cp-faint'}`}>{counts[key]}</span>
          </button>
        );
      })}
    </div>
  );
}
const REGIONS = ['All', ...Object.keys(DESTINATION_REGIONS)];
const EMPTY = Promise.resolve({ data: [], error: null });
// Coming back to the Explore tab within this long keeps the list as it is.
const TAB_REFRESH_AFTER_MS = 30_000;
const unique = (values) => [...new Set(values.filter(Boolean))];

const tripRegion = (destination) => Object.keys(DESTINATION_REGIONS).find((region) => matchesRegion(destination, region)) || '';
const routeLabel = (trip) => (trip.origin_city ? `${trip.origin_city} → ${trip.destination}` : trip.destination);
// Each date stays on one line, so a long range wraps at the dash ("29 Dec 2026 –" / "1 Jan 2027").
const datesLabel = (trip) => formatDateRange(trip).split(' – ').map((part) => part.replace(/ /g, '\u00a0')).join(' – ');
const durationLabel = (trip) => {
  const days = tripLengthDays(trip);
  return `${days} day${days === 1 ? '' : 's'}${days > 1 ? ` · ${days - 1}N` : ''}`;
};

// Region and route under the trip title, the same on the card and in the trip sheet. With onOpen
// (the trip sheet) it is a button that opens the place on the map.
function TripRoute({ trip, className = '', onOpen = null }) {
  const region = tripRegion(trip.destination);
  const text = <span className="truncate"><span className="text-cp-ink-3">{routeLabel(trip)}</span>{region ? ` · ${region}` : ''}</span>;
  if (onOpen) {
    return (
      <button type="button" onClick={onOpen} aria-label={`${routeLabel(trip)}. Open on the map`} data-trip-place="" className={`flex min-h-8 max-w-full min-w-0 items-center gap-1 text-left text-[13px] text-cp-sub ${className}`}>
        <MapPin size={13} aria-hidden className="shrink-0 text-cp-link" />
        {text}
        <span className="ml-1 shrink-0 rounded-full bg-[#2563EB]/[0.12] px-2 py-0.5 text-[11px] font-semibold text-cp-link">Map</span>
      </button>
    );
  }
  return (
    <p className={`flex min-w-0 items-center gap-1 text-[13px] text-cp-sub ${className}`}>
      <MapPin size={13} aria-hidden className="shrink-0 text-cp-faint" />
      {text}
    </p>
  );
}

// Who can join and what's shared: cost-split tags, gender preference (when not "Anyone"),
// verified-only and the trip status once it's past Planning.
// The status tag is left out where the timing chip already says it (a completed trip).
const showsStatusTag = (trip) => trip.status !== 'Planning' && trip.status !== 'Trip Completed';

function TripTags({ trip, pendingCount = 0 }) {
  return (
    <>
      {pendingCount > 0 && <StatusPill tone="accent"><Inbox size={10} />{pendingCount} request{pendingCount === 1 ? '' : 's'}</StatusPill>}
      <CostSplitTags trip={trip} />
      {trip.gender_preference !== 'Anyone' && <StatusPill tone="accent">{trip.gender_preference}</StatusPill>}
      {trip.trusted_only && <StatusPill tone="good"><Sparkles size={10} />Extra trusted</StatusPill>}
      {showsStatusTag(trip) && <StatusPill>{trip.status}</StatusPill>}
    </>
  );
}
const hasTripTags = (trip, pendingCount = 0) => pendingCount > 0 || trip.cost_split?.length > 0
  || trip.gender_preference !== 'Anyone' || Boolean(trip.trusted_only) || showsStatusTag(trip);

// The host's estimate split equally (total / (1 + companions)), or the budget per person.
function CostMetric({ trip }) {
  const total = estimateTotalOf(trip);
  if (!total) return <TripMetric icon={Wallet} label="Budget/person" value={formatINR(trip.budget_per_person)} />;
  return (
    <TripMetric icon={Wallet} label="Per person" value={formatMoney(equalShare(total, groupSizeOf(trip)))}>
      <span className="mt-0.5 block truncate text-[10px] tabular-nums text-cp-faint" data-card-total>of {formatMoney(total)} total</span>
    </TripMetric>
  );
}

function TripMetric({ icon: Icon, label, value, children = null }) {
  return (
    <div className="min-w-0 rounded-xl bg-white/[0.04] px-2.5 py-2">
      <p className="flex items-center gap-1 text-[11px] font-medium text-cp-faint"><Icon size={11} className="shrink-0" />{label}</p>
      {/* Two lines, so a New Year trip still shows both years. */}
      <p className="mt-0.5 line-clamp-2 break-words text-[13px] font-semibold leading-snug tabular-nums text-cp-ink">{value}</p>
      {children}
    </div>
  );
}

// An Explore trip, magazine style: the destination's photo edge to edge with the title, place, dates
// and spots over it; under it the budget and length, what's shared, the host and one action.
function TripCard({ trip, host, hostStats, myRequest, role, viewer, pendingCount = 0, onOpen, onRequest, onVerify, match = false, onEdit = null, onPreview = null }) {
  const title = tripTitleOf(trip);
  const timing = tripTiming(trip);
  const capacity = Math.max(1, Number(trip.max_companions) || 1);
  const filled = Math.min(capacity, Number(trip.companions_count) || 0);
  const blockCode = !role && !myRequest ? joinBlockCode(trip, viewer) : '';
  // What the viewer can do from the card. Anything that needs more than one tap opens the trip.
  const action = role === 'creator' ? 'manage'
    : role === 'member' ? 'open'
      : myRequest?.status === 'pending' ? 'sent'
        : myRequest ? 'view'
          : blockCode === 'not_verified' ? 'verify'
            : blockCode ? 'view' : 'request';
  const cta = { manage: 'Manage', open: 'Open', sent: 'Request sent', view: 'View', verify: 'Verify ID to join', request: 'Request to join' }[action];
  const onCta = action === 'request' ? () => onRequest(trip.id)
    : action === 'verify' ? onVerify
      : () => onOpen(trip.id);
  const total = estimateTotalOf(trip);
  const spots = trip.status === 'Planning' ? seatsLabel(trip) : `${filled + 1} going`;
  const place = placeNameOf(trip.destination);
  const from = trip.origin_city ? placeNameOf(trip.origin_city) : '';
  return (
    <article className="relative border-b border-cp-line pb-4" data-explore-trip="" onMouseEnter={onPreview ? () => onPreview(trip.id) : undefined} onFocus={onPreview ? () => onPreview(trip.id) : undefined}>
      {/* Whole card opens the trip; the action and edit buttons sit above this layer. */}
      <button type="button" onClick={() => onOpen(trip.id)} aria-label={`Open trip: ${title}`} className="peer absolute inset-0 z-0 focus-visible:outline-2 focus-visible:outline-[#2563EB]" />
      <div className="pointer-events-none relative z-[1] origin-center transition-transform duration-150 peer-active:scale-[0.98]">
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-900">
          <img src={tripCoverFor(trip.destination, trip.origin_city, trip.cover_url)} alt="" loading="lazy" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap gap-1.5">
              {timing.phase !== 'ended' && (
                <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-black/50 px-2.5 text-[11px] font-semibold tabular-nums text-white backdrop-blur-md">
                  {timing.phase === 'live' && <span className="cp-live-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />}
                  {timing.label}
                </span>
              )}
              {match && (
                <span className="inline-flex h-6 items-center gap-1 rounded-full bg-black/50 px-2.5 text-[11px] font-semibold text-white backdrop-blur-md" data-style-match="">
                  <Sparkles size={11} aria-hidden />Fits your style
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="px-4 pt-3">
          <h3 className="m-0 line-clamp-2 break-words text-lg font-bold leading-snug tracking-[-0.01em] text-cp-ink">{title}</h3>
          <p className="m-0 mt-1.5 flex min-w-0 items-center gap-2 text-[13px] text-cp-sub">
            <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-[#2563EB]/[0.12] px-2.5 py-1 text-[12px] font-semibold text-cp-link" data-card-route="">
              <MapPin size={12} aria-hidden className="shrink-0" /><span className="truncate">{from ? `${from} → ${place}` : place}</span>
            </span>
          </p>
          <p className="m-0 mt-1.5 truncate text-[13px] tabular-nums text-cp-sub">{datesLabel(trip).replace(/\u00a0/g, ' ')}</p>
          <div className="mt-2 flex items-end justify-between gap-3">
            <p className="m-0 min-w-0 tabular-nums">
              <span className="text-[21px] font-extrabold tracking-[-0.02em] text-cp-ink">{total ? formatMoney(equalShare(total, groupSizeOf(trip))) : formatINR(trip.budget_per_person)}</span>
              <span className="text-[12.5px] text-cp-sub"> / person</span>
              {total > 0 && <span className="block truncate text-[11.5px] text-cp-faint" data-card-total="">{formatMoney(total)} total</span>}
            </p>
            <p className="m-0 flex shrink-0 flex-col items-end gap-1 text-[12px] font-semibold text-cp-ink-3">
              {trip.status === 'Planning' && capacity <= 8 && (
                <span aria-hidden className="flex gap-1">
                  {Array.from({ length: capacity }, (_, seat) => <span key={seat} className={`h-1.5 w-3 rounded-full ${seat < filled ? 'bg-cp-sub/40' : 'bg-[#F59E0B]'}`} />)}
                </span>
              )}
              <span data-trip-seats="">{spots}</span>
            </p>
          </div>
          {hasTripTags(trip, pendingCount) && <div className="mt-2 flex flex-wrap items-center gap-1.5"><TripTags trip={trip} pendingCount={pendingCount} /></div>}
          <div className="mt-3 flex items-center gap-2.5">
            <TravellerAvatar profile={host} size="h-8 w-8" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 text-[13px] font-semibold text-cp-ink"><span className="truncate">{host?.username || 'traveller'}</span><VerifiedBadge verified={host?.is_verified} size={13} /></span>
              {hostStats ? <RatingSummary stats={hostStats} /> : host?.is_verified ? <span className="flex items-center gap-1 text-xs text-cp-link"><ShieldCheck size={12} aria-hidden />ID verified host</span> : <span className="block text-xs text-cp-faint">Host</span>}
            </span>
            {onEdit && role === 'creator' && trip.status === 'Planning' && (
              <button
                type="button"
                onClick={() => onEdit(trip.id)}
                aria-label={`Edit trip: ${title}`}
                title="Edit trip"
                data-trip-card-edit=""
                className="pointer-events-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cp-raised text-cp-ink transition active:scale-90 cp-hit"
              >
                <Pencil size={15} />
              </button>
            )}
            <button
              type="button"
              onClick={onCta}
              className={`pointer-events-auto inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-semibold transition active:scale-[0.97] ${action === 'request' ? 'bg-[#2563EB] text-white' : 'bg-cp-raised text-cp-ink'} ${action === 'sent' ? 'text-emerald-300' : ''} cp-hit`}
            >
              {action === 'sent' && <Check size={14} />}
              {action === 'verify' && <IdCard size={14} className="text-cp-link" />}
              {cta}
              {['manage', 'open', 'view'].includes(action) && <ChevronRight size={14} className="-mr-1" />}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function RequestRow({ supabase, request, requester, trip, busy, onRespond, onOpenProfile }) {
  return (
    <article className="border-b border-cp-line px-4 py-3.5">
      {trip && (
        <p className="mb-2 truncate text-xs text-cp-sub">
          <span className="font-semibold text-cp-ink-3">{trip.title}</span> · {routeLabel(trip)} · {formatDateRange(trip)}
        </p>
      )}
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => onOpenProfile?.(request.requester_id)} aria-label={`Open ${requester?.username || 'traveller'}'s profile`}>
          <TravellerAvatar profile={requester} size="h-11 w-11" />
        </button>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => onOpenProfile?.(request.requester_id)} className="flex max-w-full items-center gap-1 text-left text-sm font-semibold text-cp-ink">
            <span className="truncate">{requester?.username || 'traveller'}</span><VerifiedBadge verified={requester?.is_verified} />
          </button>
          {requester?.gender && <p className="m-0 text-[11px] text-cp-sub">{requester.gender}</p>}
          {request.intro_note && <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-cp-ink">“{request.intro_note}”</p>}
        </div>
      </div>
      <ApplicantTrustCard supabase={supabase} requestId={request.id} />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} onClick={() => onRespond(request, false)} className={`${ui.secondary} h-9 rounded-full text-[13px] cp-hit`}>Decline</button>
        <button type="button" disabled={busy} onClick={() => onRespond(request, true)} className={`${ui.primary} h-9 rounded-full text-[13px] cp-hit`}>{busy ? 'Saving…' : 'Accept'}</button>
      </div>
    </article>
  );
}

// Quick notes for a join request. Tapping one adds its sentence to the note (or takes it out).
const quickNotes = (trip) => {
  const split = costSplitPhrase(trip);
  return [split ? `Want to split ${split}` : 'Happy to split costs', 'Travelling solo', 'Flexible with plans'];
};

function JoinComposer({ trip, note, onNoteChange, busy, onSend }) {
  const toggle = (phrase) => {
    const sentence = `${phrase}.`;
    const next = note.includes(sentence)
      ? note.replace(sentence, '').replace(/ {2,}/g, ' ').trim()
      : [note.trim(), sentence].filter(Boolean).join(' ');
    onNoteChange(next.slice(0, 300));
  };
  return (
    <div className="space-y-2.5">
      <div role="group" aria-label="Quick notes for the host" className="flex flex-wrap gap-1.5">
        {quickNotes(trip).map((phrase) => {
          const selected = note.includes(`${phrase}.`);
          return (
            <button
              key={phrase}
              type="button"
              aria-pressed={selected}
              onClick={() => toggle(phrase)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition duration-150 active:scale-95 ${selected ? 'border-[#2563EB] bg-[#2563EB]/15 text-cp-link-soft' : 'border-white/[0.08] bg-cp-input text-cp-ink-2 hover:border-white/[0.16]'} cp-hit`}
            >
              {phrase}
            </button>
          );
        })}
      </div>
      <label className={ui.label}>Note for the host (optional)
        <textarea rows={2} maxLength={300} value={note} onChange={(event) => onNoteChange(event.target.value)} placeholder="Say hi, or what you'd like to share on the trip" className={`${ui.textarea} mt-1`} />
      </label>
      <button type="button" disabled={Boolean(busy)} onClick={onSend} className={`${ui.primary} h-12 w-full text-[15px]`}>
        <Send size={16} />{busy === 'request' ? 'Sending…' : 'Send request'}
      </button>
      <p className="text-[11px] text-cp-faint">Meet in public places first and keep your plans in the trip chat.</p>
    </div>
  );
}

function RequestSentPanel({ host, busy, onCancel }) {
  return (
    <div role="status" className={`${ui.card} p-3.5`}>
      <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-300"><CheckCircle2 size={16} />Request sent</p>
      <p className="mt-1 text-xs leading-relaxed text-cp-sub">
        {host?.username ? host.username : 'The host'} will accept or decline it. You'll get a notification when they reply, and the trip chat opens once you're in.
      </p>
      <button type="button" disabled={Boolean(busy)} onClick={onCancel} className={`${ui.secondary} mt-3 h-9 w-full text-xs`}>{busy === 'withdraw' ? 'Cancelling…' : 'Cancel request'}</button>
    </div>
  );
}

function VerifyToJoin({ onVerify }) {
  return (
    <div data-verify-gate="join" className="rounded-2xl border border-[#2563EB]/35 bg-[#2563EB]/[0.09] p-3.5">
      <p className="flex items-center gap-1.5 text-sm font-bold"><ShieldCheck size={16} className="text-cp-link" />Verify government ID to host or join trips</p>
      <p className="mt-1 text-xs leading-relaxed text-cp-sub">Every traveller shows a government ID before joining a group. It takes about 2 minutes, and the ID number is blacked out on your photos before they upload.</p>
      <button type="button" onClick={onVerify} className={`${ui.primary} mt-3 h-10 w-full text-sm`}><IdCard size={16} />Verify my ID</button>
    </div>
  );
}

// A failed action. When the only problem is verification, it offers the way forward.
function ActionError({ text, needsVerify = false, onVerify }) {
  if (!text) return null;
  return (
    <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
      {text}
      {needsVerify && <button type="button" onClick={onVerify} className={`${ui.primary} mt-2.5 h-9 w-full text-xs`}><IdCard size={14} />Verify my ID</button>}
    </div>
  );
}

// What a traveller who isn't on the trip sees: the request composer, their pending request, or
// why they can't join (with a way forward when it's only verification).
function JoinSection({ trip, host, viewer, isMember = false, myRequest, note, onNoteChange, busy, onRequest, onWithdraw, onVerify }) {
  if (isMember || myRequest?.status === 'accepted') {
    return <p className={`${ui.card} flex items-center gap-1.5 p-3 text-xs text-emerald-300`}><CheckCircle2 size={14} className="shrink-0" />You're on this trip. Open the trip details for the plan and group chat.</p>;
  }
  if (myRequest?.status === 'pending') return <RequestSentPanel host={host} busy={busy} onCancel={onWithdraw} />;
  if (myRequest?.status === 'rejected') {
    return <p className={`${ui.card} p-3 text-xs text-cp-sub`}>Your request for this trip was not accepted. Explore other trips going your way.</p>;
  }
  const blockCode = joinBlockCode(trip, viewer);
  if (blockCode === 'not_verified') return <VerifyToJoin onVerify={onVerify} />;
  if (blockCode) return <p className={`${ui.card} p-3 text-xs text-cp-sub`}>{joinBlockReason(trip, viewer)}</p>;
  return <JoinComposer trip={trip} note={note} onNoteChange={onNoteChange} busy={busy} onSend={onRequest} />;
}

export default function TripsSection({
  currentUser,
  supabase,
  travellerProfile = null,
  isActive = true,
  refreshToken = 0,
  reloadKey = 0,
  pendingCount = 0,
  onCreateTrip,
  onOpenJourney,
  onOpenTripChat,
  onOpenProfile,
  onPendingCountChange,
  viewRequest = null,
  focusTripRequest = null,
  // Government ID checks (App opens the sheet), the admin review queue, and the member's safety contact.
  onOpenVerification = null,
  onOpenAdminReview = null,
  safetySettings = null,
  onOpenSafetySettings = null,
  // The member's travel style (travelStyle.js): open trips that fit it come first in Explore.
  travelStyle = null
}) {
  const userId = currentUser?.id || '';
  // Sponsored cards between Explore trips, only while the team has them switched on.
  const exploreSponsored = useSponsoredCards(AD_PLACEMENTS.explore, Boolean(userId));
  // Built from the values, not the profile object: App hands down a new object after every feed
  // refresh, and that must not look like a different member (it used to reload the whole list).
  const viewerGender = travellerProfile?.gender || '';
  const viewerVerified = Boolean(travellerProfile?.is_verified);
  const viewer = useMemo(() => ({ id: userId, gender: viewerGender, is_verified: viewerVerified }), [userId, viewerGender, viewerVerified]);
  const isAdmin = Boolean(travellerProfile?.is_admin);
  // Trips from hosts the member has blocked are hidden while rendering, so a block-list change
  // needs no reload.
  const blockedKey = (travellerProfile?.blocked_users || []).join(',');
  const blockedUsers = useMemo(() => new Set(blockedKey ? blockedKey.split(',') : []), [blockedKey]);
  const [view, setView] = useState('explore');
  // "Join a trip": the open trips, with the list brought up to the top of the screen.
  const viewsBarRef = useRef(null);
  const joinATrip = () => {
    setView('explore');
    viewsBarRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  // A destination picked on the website ("Find people for Kasol") starts in the search box.
  const [query, setQuery] = useState(() => {
    try { return String(window.sessionStorage.getItem('caspian.site-search') || '').slice(0, 60); } catch { return ''; }
  });
  useEffect(() => { try { window.sessionStorage.removeItem('caspian.site-search'); } catch { /* Storage is off. */ } }, []);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [region, setRegion] = useState('All');
  // Open from the start on a laptop or desktop, where there is room for them.
  const [filtersOpen, setFiltersOpen] = useState(isWideNow);
  // Laptops: the list beside a map, or the list across the whole window (remembered).
  const wide = useWideLayout();
  const [layout, setLayout] = useState(() => {
    try { return window.localStorage.getItem(LAYOUT_KEY) === 'grid' ? 'grid' : 'split'; } catch { return 'split'; }
  });
  const chooseLayout = (next) => {
    setLayout(next);
    try { window.localStorage.setItem(LAYOUT_KEY, next); } catch { /* Kept for this visit only. */ }
  };
  const split = wide && layout === 'split';
  const [previewId, setPreviewId] = useState('');
  // Where trips start from (originFilter.js): null for Anywhere.
  const [origin, setOrigin] = useState(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [debouncedBudget, setDebouncedBudget] = useState('');

  const [tripsById, setTripsById] = useState({});
  const [exploreIds, setExploreIds] = useState([]);
  const [mine, setMine] = useState({ hosting: [], joined: [], requested: [] });
  const [incoming, setIncoming] = useState([]);
  const [incomingLoaded, setIncomingLoaded] = useState(false);
  const [profiles, setProfiles] = useState({});
  const [stats, setStats] = useState(new Map());
  const [myRequests, setMyRequests] = useState({});
  const [roles, setRoles] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Views that have finished a load. Until then the skeleton stands in (no empty-state flash).
  const [loadedViews, setLoadedViews] = useState(() => new Set());
  const loadedViewsRef = useRef(loadedViews);
  useEffect(() => { loadedViewsRef.current = loadedViews; }, [loadedViews]);

  const [detailId, setDetailId] = useState('');
  const [detailRequests, setDetailRequests] = useState([]);
  const [introNote, setIntroNote] = useState('');
  const [actionBusy, setActionBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const [confirmAction, setConfirmAction] = useState('');
  const [savedTripIds, setSavedTripIds] = useState(() => new Set());
  const [savingAvailable, setSavingAvailable] = useState(true);
  const [reportTripId, setReportTripId] = useState('');
  // The quick "Request to join" sheet opened from a trip card.
  const [joinTripId, setJoinTripId] = useState('');
  // Routes per trip (trip_stops), loaded when a trip opens; and the trip being edited.
  const [stopsByTrip, setStopsByTrip] = useState({});
  const [editTripId, setEditTripId] = useState('');
  // The My trips segment the member picked ('' until they pick one: the first with trips shows).
  const [mineTab, setMineTab] = useState('');
  const openVerify = useCallback(() => onOpenVerification?.('join'), [onOpenVerification]);
  // The server refused a request only because the member isn't verified.
  const [actionNeedsVerify, setActionNeedsVerify] = useState(false);
  // Pending join requests per trip the viewer hosts.
  const [hostPending, setHostPending] = useState({});
  const loadSeq = useRef(0);
  const focusRequestKey = useRef(0);

  // Another screen (header Trips icon, side drawer) asked for a specific view.
  const [handledViewRequestKey, setHandledViewRequestKey] = useState(0);
  if (viewRequest?.key && viewRequest.key !== handledViewRequestKey) {
    setHandledViewRequestKey(viewRequest.key);
    if (VIEWS.some(([key]) => key === viewRequest.view)) setView(viewRequest.view);
    // "Similar trips" on a Feed post searches its destination.
    if (viewRequest.query) { setQuery(String(viewRequest.query).split(',')[0].trim().slice(0, 60)); setRegion('All'); }
  }

  // Saved trips (bookmarks) for the signed-in member.
  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    void supabase.from('saved_trips').select('trip_id').eq('user_id', userId).limit(500).then(({ data, error: savedError }) => {
      if (!active) return;
      if (savedError) {
        if (isMissingSchemaError(savedError)) setSavingAvailable(false);
        return;
      }
      setSavedTripIds(new Set((data || []).map((row) => row.trip_id)));
    });
    return () => { active = false; };
  }, [supabase, userId, reloadKey]);

  // Search text and the budget box reload the list once typing pauses, not on every keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
      setDebouncedBudget(maxBudget);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [maxBudget, query]);

  const rememberTrips = useCallback((rows) => {
    if (!rows?.length) return;
    setTripsById((previous) => {
      const next = { ...previous };
      rows.forEach((row) => { next[row.id] = row; });
      return next;
    });
  }, []);

  // Loads hosts/requesters, their trust stats and the viewer's own requests/roles for these trips.
  const hydrate = useCallback(async (tripRows, extraUserIds = []) => {
    const tripIds = tripRows.map((trip) => trip.id);
    const hostedIds = tripRows.filter((trip) => trip.creator_id === userId).map((trip) => trip.id);
    const userIds = unique([...tripRows.map((trip) => trip.creator_id), ...extraUserIds]);
    const [profileResult, statsResult, requestResult, memberResult, pendingResult] = await Promise.all([
      userIds.length ? supabase.from('profiles').select(TRAVELLER_COLUMNS).in('id', userIds) : EMPTY,
      userIds.length ? supabase.rpc('caspian_traveller_stats', { p_user_ids: userIds }) : EMPTY,
      tripIds.length ? supabase.from('trip_requests').select('id,trip_id,status,intro_note,created_at').eq('requester_id', userId).in('trip_id', tripIds) : EMPTY,
      tripIds.length ? supabase.from('trip_members').select('trip_id,role').eq('user_id', userId).in('trip_id', tripIds) : EMPTY,
      // Hosts see how many requests wait on each of their trips.
      hostedIds.length ? supabase.from('trip_requests').select('trip_id').eq('status', 'pending').neq('requester_id', userId).in('trip_id', hostedIds) : EMPTY
    ]);
    if (!pendingResult.error) {
      setHostPending((previous) => {
        const next = { ...previous };
        hostedIds.forEach((id) => { delete next[id]; });
        (pendingResult.data || []).forEach((row) => { next[row.trip_id] = (next[row.trip_id] || 0) + 1; });
        return next;
      });
    }
    const hydrateError = profileResult.error || statsResult.error || requestResult.error || memberResult.error;
    if (hydrateError) console.error('Trip details load error:', hydrateError.message);
    setProfiles((previous) => {
      const next = { ...previous };
      (profileResult.data || []).forEach((profile) => { next[profile.id] = profile; });
      return next;
    });
    setStats((previous) => {
      const next = new Map(previous);
      statsById(statsResult.data).forEach((value, key) => next.set(key, value));
      return next;
    });
    setMyRequests((previous) => {
      const next = { ...previous };
      tripIds.forEach((id) => { delete next[id]; });
      (requestResult.data || []).forEach((request) => { next[request.trip_id] = request; });
      return next;
    });
    setRoles((previous) => {
      const next = { ...previous };
      tripIds.forEach((id) => { delete next[id]; });
      (memberResult.data || []).forEach((member) => { next[member.trip_id] = member.role; });
      return next;
    });
  }, [supabase, userId]);

  const loadExplore = useCallback(async () => {
    const today = todayIST();
    const buildRequest = (columns) => {
      if (isTripCode(debouncedQuery)) {
        return supabase.from('trips').select(columns).eq('trip_code', normalizeTripCode(debouncedQuery)).limit(1);
      }
      let request = supabase.from('trips').select(columns)
        .eq('status', 'Planning')
        .gte('start_date', today)
        .order('start_date', { ascending: true })
        .limit(60);
      // Travel dates: trips that overlap them.
      if (fromDate) request = request.gte('end_date', fromDate);
      if (toDate) request = request.lte('start_date', toDate);
      const term = cleanSearchTerm(debouncedQuery);
      if (term) request = request.ilike('destination', `%${term}%`);
      const fromPattern = originPattern(origin);
      if (fromPattern) request = request.filter('origin_city', 'imatch', fromPattern);
      if (debouncedBudget) request = request.lte('budget_per_person', Number(debouncedBudget));
      if (region !== 'All') {
        request = request.or(DESTINATION_REGIONS[region].map((place) => `destination.ilike.*${place}*`).join(','));
      }
      return request;
    };
    const { data, error: tripsError } = await selectTripsWithCostSplit(buildRequest);
    if (tripsError) throw tripsError;
    const rows = data || [];
    rememberTrips(rows);
    await hydrate(rows);
    return rows.map((trip) => trip.id);
  }, [debouncedBudget, debouncedQuery, fromDate, hydrate, origin, region, rememberTrips, supabase, toDate]);

  const loadMine = useCallback(async () => {
    const [memberResult, requestResult] = await Promise.all([
      supabase.from('trip_members').select('trip_id,role,joined_at').eq('user_id', userId).order('joined_at', { ascending: false }).limit(100),
      supabase.from('trip_requests').select('id,trip_id,status,created_at').eq('requester_id', userId).order('created_at', { ascending: false }).limit(100)
    ]);
    if (memberResult.error || requestResult.error) throw memberResult.error || requestResult.error;
    const memberRows = memberResult.data || [];
    const memberTripIds = new Set(memberRows.map((row) => row.trip_id));
    const requestRows = (requestResult.data || []).filter((row) => !memberTripIds.has(row.trip_id));
    const ids = unique([...memberRows.map((row) => row.trip_id), ...requestRows.map((row) => row.trip_id)]);
    const { data, error: tripsError } = ids.length
      ? await selectTripsWithCostSplit((columns) => supabase.from('trips').select(columns).in('id', ids))
      : { data: [], error: null };
    if (tripsError) throw tripsError;
    rememberTrips(data);
    await hydrate(data || []);
    const visible = new Set((data || []).map((trip) => trip.id));
    const startDates = new Map((data || []).map((trip) => [trip.id, trip.start_date]));
    const byStart = (first, second) => (startDates.get(first) || '').localeCompare(startDates.get(second) || '');
    return {
      hosting: memberRows.filter((row) => row.role === 'creator' && visible.has(row.trip_id)).map((row) => row.trip_id).sort(byStart),
      joined: memberRows.filter((row) => row.role === 'member' && visible.has(row.trip_id)).map((row) => row.trip_id).sort(byStart),
      requested: requestRows.filter((row) => visible.has(row.trip_id)).map((row) => row.trip_id)
    };
  }, [hydrate, rememberTrips, supabase, userId]);

  const loadIncoming = useCallback(async () => {
    // Row-level security returns the viewer's own requests plus requests on trips they host,
    // so every row not sent by the viewer is a request on one of their trips.
    const { data, error: requestError } = await supabase.from('trip_requests')
      .select('id,trip_id,requester_id,intro_note,status,created_at')
      .eq('status', 'pending')
      .neq('requester_id', userId)
      .order('created_at', { ascending: true })
      .limit(100);
    if (requestError) throw requestError;
    const rows = data || [];
    const tripIds = unique(rows.map((row) => row.trip_id));
    const { data: tripRows, error: tripsError } = tripIds.length
      ? await selectTripsWithCostSplit((columns) => supabase.from('trips').select(columns).in('id', tripIds))
      : { data: [], error: null };
    if (tripsError) throw tripsError;
    rememberTrips(tripRows);
    await hydrate(tripRows || [], rows.map((row) => row.requester_id));
    return rows;
  }, [hydrate, rememberTrips, supabase, userId]);

  // `background`: a refresh of what's already on screen (tab shown again, reconnect, live update).
  // It never touches the loading state, and if it fails the loaded list simply stays.
  const load = useCallback(async ({ background = false } = {}) => {
    if (!userId) return;
    const sequence = loadSeq.current + 1;
    loadSeq.current = sequence;
    const loadView = view;
    if (!background) {
      setLoading(true);
      setError('');
    }
    try {
      if (loadView === 'explore') {
        const ids = await loadExplore();
        if (loadSeq.current === sequence) setExploreIds(ids);
      } else if (loadView === 'mine') {
        const groups = await loadMine();
        if (loadSeq.current === sequence) setMine(groups);
      } else {
        const rows = await loadIncoming();
        if (loadSeq.current === sequence) {
          setIncoming(rows);
          setIncomingLoaded(true);
        }
      }
      if (loadSeq.current === sequence) setError('');
    } catch (loadError) {
      if (loadSeq.current === sequence) {
        if (background && loadedViewsRef.current.has(loadView)) {
          console.warn('Trips refresh failed; keeping the list on screen:', loadError.message);
        } else {
          console.error('Trips load error:', loadError.message);
          setError(friendlyTripError(loadError, 'Could not load trips.'));
        }
      }
    } finally {
      if (loadSeq.current === sequence) {
        setLoading(false);
        setLoadedViews((previous) => (previous.has(loadView) ? previous : new Set(previous).add(loadView)));
      }
    }
  }, [loadExplore, loadIncoming, loadMine, userId, view]);

  // One place decides when the list loads:
  // - a new list (Explore first opened, another view, new search or filters) loads straight away;
  // - a trip just posted (reloadKey) or the connection back (refreshToken) refreshes quietly;
  // - showing the tab again refreshes quietly only if the list is over 30 s old.
  // `load` only changes with the view, filters or member, so parent re-renders never reload.
  const lastLoadRef = useRef({ load: null, reloadKey, refreshToken, at: 0 });
  useEffect(() => {
    if (!isActive) return;
    const last = lastLoadRef.current;
    const newList = last.load !== load;
    const refresh = last.reloadKey !== reloadKey || last.refreshToken !== refreshToken;
    if (!newList && !refresh && Date.now() - last.at < TAB_REFRESH_AFTER_MS) return;
    lastLoadRef.current = { load, reloadKey, refreshToken, at: Date.now() };
    // oxlint-disable-next-line react/set-state-in-effect -- intentional: starts the load; loaded cards stay on screen.
    void load({ background: !newList });
  }, [isActive, load, refreshToken, reloadKey]);

  useEffect(() => {
    if (incomingLoaded) onPendingCountChange?.(incoming.length);
  }, [incoming, incomingLoaded, onPendingCountChange]);

  // Live updates for requests (new requests for hosts, accept/decline for requesters).
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);
  useEffect(() => {
    if (!userId || !isActive) return undefined;
    let timer = null;
    const channel = supabase.channel(`trip-requests-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_requests' }, () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { void loadRef.current({ background: true }); }, 400);
      })
      .subscribe();
    return () => {
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [isActive, supabase, userId]);

  const detailTrip = detailId ? tripsById[detailId] : null;
  useEffect(() => {
    if (!detailId || stopsByTrip[detailId]) return undefined;
    let active = true;
    void supabase.from('trip_stops').select(STOP_COLUMNS).eq('trip_id', detailId).order('stop_order', { ascending: true }).then(({ data, error: stopsError }) => {
      if (!active) return;
      if (stopsError && !isMissingSchemaError(stopsError)) console.error('Trip route load error:', stopsError.message);
      setStopsByTrip((previous) => ({ ...previous, [detailId]: data || [] }));
    });
    return () => { active = false; };
  }, [detailId, stopsByTrip, supabase]);
  const joinTrip = joinTripId ? tripsById[joinTripId] : null;
  const detailRole = detailId ? roles[detailId] : '';
  const isHost = Boolean(detailTrip && detailTrip.creator_id === userId);

  const loadDetailRequests = useCallback(async (tripId) => {
    const { data, error: requestError } = await supabase.from('trip_requests')
      .select('id,trip_id,requester_id,intro_note,status,created_at')
      .eq('trip_id', tripId).eq('status', 'pending')
      .order('created_at', { ascending: true });
    if (requestError) {
      setActionError(friendlyTripError(requestError, 'Could not load join requests.'));
      return;
    }
    setDetailRequests(data || []);
    await hydrate([], (data || []).map((row) => row.requester_id));
  }, [hydrate, supabase]);

  const refreshTrip = useCallback(async (tripId) => {
    const { data } = await selectTripsWithCostSplit((columns) => supabase.from('trips').select(columns).eq('id', tripId).maybeSingle());
    if (data) {
      rememberTrips([data]);
      await hydrate([data]);
    }
    return data;
  }, [hydrate, rememberTrips, supabase]);

  const openDetail = (tripId, tripRow = null) => {
    // Coming from the quick request sheet for this trip keeps the note typed there.
    if (joinTripId !== tripId) setIntroNote('');
    setJoinTripId('');
    setDetailId(tripId);
    setActionError('');
    setActionNeedsVerify(false);
    setConfirmAction('');
    setDetailRequests([]);
    const trip = tripRow || tripsById[tripId];
    if (trip?.creator_id === userId) void loadDetailRequests(tripId);
  };

  // "Request to join" on a card: a short sheet to add an optional note, or send in one tap.
  const openJoin = (tripId) => {
    setJoinTripId(tripId);
    setActionError('');
    setActionNeedsVerify(false);
    setIntroNote('');
  };

  const closeJoin = () => {
    if (actionBusy) return;
    setJoinTripId('');
  };

  // Search results and the side drawer can open one trip directly.
  const openDetailRef = useRef(openDetail);
  useEffect(() => { openDetailRef.current = openDetail; });
  useEffect(() => {
    if (!focusTripRequest?.id || !focusTripRequest.key || focusRequestKey.current === focusTripRequest.key) return;
    focusRequestKey.current = focusTripRequest.key;
    // A trip chat can ask for one part of the trip: wait for it to appear, then scroll to it.
    const { section } = focusTripRequest;
    if (section === 'route' || section === 'expenses') {
      let tries = 0;
      const look = () => {
        const node = document.querySelector(`[data-trip-section="${section}"]`);
        if (node) window.setTimeout(() => node.scrollIntoView({ block: 'start' }), 300);
        else if ((tries += 1) < 30) window.setTimeout(look, 150);
      };
      look();
    }
    void refreshTrip(focusTripRequest.id).then((trip) => {
      if (trip) openDetailRef.current(trip.id, trip);
      else setError('This trip is no longer available.');
    });
  }, [focusTripRequest, refreshTrip]);

  const toggleSaveTrip = async (tripId) => {
    if (!userId || !savingAvailable) return;
    const wasSaved = savedTripIds.has(tripId);
    setSavedTripIds((previous) => {
      const next = new Set(previous);
      if (wasSaved) next.delete(tripId);
      else next.add(tripId);
      return next;
    });
    const { error: saveError } = wasSaved
      ? await supabase.from('saved_trips').delete().eq('user_id', userId).eq('trip_id', tripId)
      : await supabase.from('saved_trips').insert({ user_id: userId, trip_id: tripId });
    if (saveError && saveError.code !== '23505') {
      setSavedTripIds((previous) => {
        const next = new Set(previous);
        if (wasSaved) next.add(tripId);
        else next.delete(tripId);
        return next;
      });
      console.error('Saved trip update error:', saveError);
      setActionError(isMissingSchemaError(saveError)
        ? 'Saving trips is not available right now. Try again in a little while.'
        : friendlyTripError(saveError, 'Could not update saved trips.'));
    }
  };

  const closeDetail = () => {
    if (actionBusy) return;
    setDetailId('');
    setConfirmAction('');
  };
  // Android back (and Escape) closes the trip sheets, the one opened last first, while Explore shows.
  useBackLayer(isActive && Boolean(detailId), closeDetail);
  useBackLayer(isActive && Boolean(joinTripId), closeJoin);

  const requestToJoin = async (trip) => {
    if (!trip || actionBusy) return;
    setActionBusy('request');
    setActionError('');
    setActionNeedsVerify(false);
    const { data, error: insertError } = await supabase.from('trip_requests')
      .insert({ trip_id: trip.id, requester_id: userId, intro_note: introNote.trim().slice(0, 300) })
      .select('id,trip_id,status,intro_note,created_at').single();
    if (insertError) {
      let message = friendlyTripError(insertError, 'Could not send your request.');
      let needsVerify = false;
      if (isPolicyError(insertError)) {
        const { data: reason } = await supabase.rpc('caspian_trip_join_block_reason', { p_trip_id: trip.id });
        message = reason || 'You cannot request to join this trip.';
        // Not verified yet: offer the ID check instead of a dead end.
        needsVerify = !viewer.is_verified && /government ID/i.test(message);
      }
      setActionError(message);
      setActionNeedsVerify(needsVerify);
      setActionBusy('');
      return;
    }
    setMyRequests((previous) => ({ ...previous, [trip.id]: data }));
    setMine((previous) => ({ ...previous, requested: [trip.id, ...previous.requested.filter((id) => id !== trip.id)] }));
    setActionBusy('');
  };

  const withdrawRequest = async (trip) => {
    const request = trip ? myRequests[trip.id] : null;
    if (!request || actionBusy) return;
    setActionBusy('withdraw');
    setActionError('');
    const { error: deleteError, count } = await supabase.from('trip_requests').delete({ count: 'exact' })
      .eq('id', request.id).eq('status', 'pending');
    setActionBusy('');
    if (deleteError) {
      setActionError(friendlyTripError(deleteError, 'Could not cancel your request.'));
      return;
    }
    if (count === 0) {
      // The host answered meanwhile: show where the request stands now.
      await refreshTrip(trip.id);
      setActionError('The host has already answered this request.');
      return;
    }
    setMyRequests((previous) => {
      const next = { ...previous };
      delete next[trip.id];
      return next;
    });
    setMine((previous) => ({ ...previous, requested: previous.requested.filter((id) => id !== trip.id) }));
  };

  const respond = async (request, accept) => {
    if (actionBusy) return;
    setActionBusy(`respond-${request.id}`);
    setActionError('');
    const { error: respondError } = await supabase.rpc('caspian_respond_to_trip_request', { p_request_id: request.id, p_accept: accept });
    setActionBusy('');
    if (respondError) {
      setActionError(friendlyTripError(respondError, 'Could not update the request.'));
      return;
    }
    setDetailRequests((previous) => previous.filter((row) => row.id !== request.id));
    setIncoming((previous) => previous.filter((row) => row.id !== request.id));
    setHostPending((previous) => ({ ...previous, [request.trip_id]: Math.max(0, (previous[request.trip_id] || 0) - 1) }));
    if (accept) await refreshTrip(request.trip_id);
  };

  const cancelTrip = async () => {
    if (!detailTrip || actionBusy) return;
    if (confirmAction !== 'cancel') {
      setConfirmAction('cancel');
      return;
    }
    setActionBusy('cancel');
    setActionError('');
    const { error: deleteError, count } = await supabase.from('trips').delete({ count: 'exact' }).eq('id', detailTrip.id);
    setActionBusy('');
    setConfirmAction('');
    if (deleteError || count === 0) {
      setActionError(deleteError ? friendlyTripError(deleteError, 'Could not cancel this trip.') : 'Trips can only be cancelled before they start.');
      return;
    }
    const removedId = detailTrip.id;
    // Its cover photo goes with it.
    removeHostCover(supabase, detailTrip.cover_url);
    setDetailId('');
    setExploreIds((previous) => previous.filter((id) => id !== removedId));
    setMine((previous) => ({ ...previous, hosting: previous.hosting.filter((id) => id !== removedId) }));
    setIncoming((previous) => previous.filter((row) => row.trip_id !== removedId));
  };

  const leaveTrip = async () => {
    if (!detailTrip || actionBusy) return;
    if (confirmAction !== 'leave') {
      setConfirmAction('leave');
      return;
    }
    setActionBusy('leave');
    setActionError('');
    const { error: deleteError, count } = await supabase.from('trip_members').delete({ count: 'exact' })
      .eq('trip_id', detailTrip.id).eq('user_id', userId);
    setActionBusy('');
    setConfirmAction('');
    if (deleteError || count === 0) {
      setActionError(deleteError ? friendlyTripError(deleteError, 'Could not leave this trip.') : 'You cannot leave a completed trip.');
      return;
    }
    setRoles((previous) => {
      const next = { ...previous };
      delete next[detailTrip.id];
      return next;
    });
    setMine((previous) => ({ ...previous, joined: previous.joined.filter((id) => id !== detailTrip.id) }));
    // Leaving already cleared the point on the server; this lets go of the GPS too.
    void stopLiveShare(supabase, detailTrip.id);
    await refreshTrip(detailTrip.id);
  };

  const renderTrips = (ids, emptyText, { matches = null, editable = false, emptyAction = null, sponsored = null, fill = false } = {}) => {
    const rows = ids.map((id) => tripsById[id]).filter(Boolean);
    if (!rows.length) {
      return (
        <div className="flex flex-col items-center px-8 py-12 text-center">
          <p className="m-0 text-[15px] text-cp-sub">{emptyText}</p>
          {emptyAction}
        </div>
      );
    }
    return (
      <div data-trip-grid="">
        {withSponsoredSlots(rows, sponsored?.every || 0, sponsored?.cards || []).map((slot) => {
          if (slot.kind === 'ad') return <NativeAdCard key={slot.key} card={slot.card} variant="explore" onHide={sponsored.hide} />;
          const trip = slot.item;
          return (
            <TripCard
              key={trip.id}
              trip={trip}
              host={profiles[trip.creator_id]}
              hostStats={stats.get(trip.creator_id)}
              myRequest={myRequests[trip.id]}
              role={roles[trip.id]}
              viewer={viewer}
              pendingCount={trip.creator_id === userId ? hostPending[trip.id] || 0 : 0}
              onOpen={openDetail}
              onRequest={openJoin}
              onVerify={openVerify}
              match={Boolean(matches?.has(trip.id))}
              onEdit={editable ? setEditTripId : null}
              onPreview={split ? setPreviewId : null}
            />
          );
        })}
        {/* Takes what is left of the last row, so a short list never leaves a blank half. */}
        {fill && (
          <div className="flex min-h-[200px] flex-col items-center justify-center gap-1 self-stretch p-6 text-center" data-grid-fill="">
            <p className="m-0 text-[18px] font-bold text-cp-ink">Going somewhere else?</p>
            <p className="m-0 text-[13.5px] text-cp-sub">Post your route and dates and find companions.</p>
            <button type="button" onClick={onCreateTrip} className={`${ui.primary} mt-3 h-10 rounded-full px-5 text-sm`}><Plus size={16} />Host a trip</button>
          </div>
        )}
      </div>
    );
  };

  const activeFilterCount = [origin, fromDate || toDate, maxBudget].filter(Boolean).length;
  const visibleExploreIds = useMemo(
    () => exploreIds.filter((id) => !blockedUsers.has(tripsById[id]?.creator_id)),
    [blockedUsers, exploreIds, tripsById]
  );
  // With no search or filters, open trips that fit the member's travel style come first.
  const styleKey = travelStyle ? JSON.stringify(travelStyle) : '';
  const interestsKey = (travellerProfile?.travel_interests || []).join('|');
  const personalised = !debouncedQuery && region === 'All' && !activeFilterCount;
  const exploreOrder = useMemo(() => {
    if (!personalised) return { ids: visibleExploreIds, matches: null };
    const style = styleKey ? JSON.parse(styleKey) : null;
    const interests = interestsKey ? interestsKey.split('|') : [];
    const trips = visibleExploreIds.map((id) => tripsById[id]).filter(Boolean);
    const ranked = rankTripsForStyle(trips, style, interests);
    if (ranked === trips) return { ids: visibleExploreIds, matches: null };
    const matches = new Set(ranked.filter((trip) => tripStyleScore(trip, style, interests) >= 2).map((trip) => trip.id));
    return { ids: ranked.map((trip) => trip.id), matches: matches.size ? matches : null };
  }, [interestsKey, personalised, styleKey, tripsById, visibleExploreIds]);
  const mineGroups = useMemo(() => {
    const past = (id) => Boolean(tripsById[id]) && isPastTrip(tripsById[id]);
    const byEndDesc = (first, second) => String(tripsById[second]?.end_date || '').localeCompare(String(tripsById[first]?.end_date || ''));
    return {
      hosted: mine.hosting.filter((id) => !past(id)),
      joined: mine.joined.filter((id) => !past(id)),
      requests: mine.requested,
      past: [...mine.hosting, ...mine.joined].filter(past).sort(byEndDesc)
    };
  }, [mine, tripsById]);
  const mineSelected = mineTab || MINE_TABS.map(([key]) => key).find((key) => mineGroups[key].length) || 'hosted';
  const mineCounts = Object.fromEntries(MINE_TABS.map(([key]) => [key, mineGroups[key].length]));
  const incomingCount = incomingLoaded ? incoming.length : pendingCount;
  const viewHasContent = view === 'explore' ? visibleExploreIds.length > 0
    : view === 'mine' ? mine.hosting.length + mine.joined.length + mine.requested.length > 0
      : incoming.length > 0;
  // The skeleton only stands in for a list with nothing to show yet. Loaded cards stay on screen
  // through every refresh and filter change, and are swapped for the new ones when they arrive.
  const showSkeleton = !error && !viewHasContent && (loading || !loadedViews.has(view));
  const showList = !showSkeleton && (!error || viewHasContent);

  // Destination discovery: where the open trips are heading right now.
  const trendingDestinations = useMemo(() => {
    const counts = new Map();
    visibleExploreIds.forEach((id) => {
      const destination = tripsById[id]?.destination?.trim();
      if (!destination) return;
      const key = destination.toLowerCase();
      const entry = counts.get(key) || { name: destination, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    });
    return [...counts.values()].sort((first, second) => second.count - first.count || first.name.localeCompare(second.name)).slice(0, 8);
  }, [visibleExploreIds, tripsById]);
  const showTrending = view === 'explore' && !debouncedQuery && region === 'All' && !activeFilterCount && trendingDestinations.length > 1;

  // The trips the map pins: the ones listed in the view on screen.
  const listedIds = view === 'explore' ? exploreOrder.ids
    : view === 'mine' ? mineGroups[mineSelected] || []
      : unique(incoming.map((request) => request.trip_id));
  const listedKey = listedIds.join(',');
  const listedTrips = useMemo(() => (listedKey ? listedKey.split(',') : []).map((id) => tripsById[id]).filter(Boolean), [listedKey, tripsById]);
  useEffect(() => {
    if (!split || !isActive) return;
    const missing = (listedKey ? listedKey.split(',') : []).filter((id) => !stopsByTrip[id]);
    if (!missing.length) return;
    void supabase.from('trip_stops').select(STOP_COLUMNS).in('trip_id', missing).order('stop_order', { ascending: true }).then(({ data, error: stopsError }) => {
      if (stopsError && !isMissingSchemaError(stopsError)) console.error('Trip route load error:', stopsError.message);
      setStopsByTrip((previous) => {
        const next = { ...previous };
        missing.forEach((id) => { next[id] = (data || []).filter((row) => row.trip_id === id); });
        return next;
      });
    });
  }, [isActive, listedKey, split, stopsByTrip, supabase]);

  return (
    <section className="relative flex h-full min-h-0 flex-col bg-transparent text-cp-ink" data-trips-layout={wide ? layout : 'phone'}>
      <div className="flex min-h-0 flex-1">
      <div className="native-scrollbar-hidden min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain pb-8" data-explore-scroller="">
      {/* What the app is for, and its two actions, before anything else. It scrolls away; the views,
          search and filters below stay at the top on frosted glass. */}
      <div className="px-4 pb-3 pt-2" data-trips-intro="">
        <div className="flex items-center justify-between gap-3">
          <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Trips</h1>
          {wide && (
            <div role="group" aria-label="Trips layout" className="ml-auto flex rounded-full bg-cp-raised p-1" data-trips-layout-toggle="">
              {[['split', 'Split map view'], ['grid', 'Full-width grid']].map(([key, label]) => (
                <button key={key} type="button" aria-pressed={layout === key} data-layout-choice={key} onClick={() => chooseLayout(key)} className={`h-8 rounded-full px-3 text-[12.5px] font-semibold ${layout === key ? 'bg-cp-ink text-cp-bg' : 'text-cp-sub hover:text-cp-ink'}`}>{label}</button>
              ))}
            </div>
          )}
          {isAdmin && onOpenAdminReview && (
            <button type="button" aria-label="ID review" title="ID review" onClick={onOpenAdminReview} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cp-raised text-cp-ink transition active:scale-90 cp-hit" data-admin-review-open><ShieldCheck size={17} /></button>
          )}
        </div>
        <p className="m-0 mt-1 text-[14px] leading-snug text-cp-sub">Verified travel companions. Split expenses. Travel together.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={joinATrip} className={`${ui.primary} h-11 rounded-full text-[14px]`} data-trips-join=""><Search size={16} />Join a trip</button>
          <button type="button" onClick={onCreateTrip} className={`${ui.secondary} h-11 rounded-full text-[14px]`} data-trips-host=""><Plus size={16} />Host a trip</button>
        </div>
      </div>
      <div ref={viewsBarRef} className="cp-glass-bar sticky top-0 z-20 shadow-[0_var(--cp-hair)_0_var(--cp-line)]">
        <div role="tablist" aria-label="Trips views" className="mt-1 grid grid-cols-3 px-2">
          {VIEWS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={`relative h-11 min-w-0 text-[13px] font-semibold tabular-nums transition-colors duration-150 ${view === key ? 'text-cp-ink' : 'text-cp-sub hover:text-cp-ink'}`}
            >
              <span className="block truncate">{label}{key === 'requests' && (incomingLoaded ? incoming.length : pendingCount) > 0 ? ` · ${incomingLoaded ? incoming.length : pendingCount}` : ''}</span>
              <span aria-hidden className={`absolute inset-x-6 bottom-0 h-0.5 rounded-full bg-cp-ink transition-opacity ${view === key ? 'opacity-100' : 'opacity-0'}`} />
            </button>
          ))}
        </div>
        {view === 'explore' && (
          <div className="border-t border-cp-line px-4 pb-2.5 pt-2.5">
            <div data-trips-dock="">
            <div className="flex gap-2" data-dock-row="">
              <div className="min-w-0 flex-1" data-dock-where="">
              <span className="cp-dock-label" aria-hidden>Where</span>
              <label className="relative block">
                <Search size={16} className="pointer-events-none absolute left-3.5 top-3 text-cp-faint" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Where to? Manali, Goa, Spiti" aria-label="Search trips by destination" className="cp-input cp-search h-10 w-full rounded-full pl-10 pr-10 text-[15px]" />
                {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full text-cp-sub"><X size={16} /></button>}
              </label>
              </div>
              <button type="button" aria-label="Filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)} className={`cp-hit relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition active:scale-90 ${filtersOpen || activeFilterCount ? 'bg-cp-ink text-cp-bg' : 'bg-cp-raised text-cp-ink'}`}>
                <SlidersHorizontal size={17} />
                {activeFilterCount > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2563EB] px-1 text-[10px] font-bold text-white ring-2 ring-cp-bg">{activeFilterCount}</span>}
              </button>
            </div>
            {filtersOpen && (
              <div className="mt-2 space-y-1.5" data-explore-filters="">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="w-[4.5rem] shrink-0 text-[13px] text-cp-sub">From</span>
                  <div className="min-w-0 flex-1"><OriginPicker supabase={supabase} userId={userId} value={origin} onChange={setOrigin} blockedUsers={blockedUsers} /></div>
                </div>
                <div className="flex min-w-0 items-center gap-3" role="group" aria-label="Travel dates">
                  <span className="w-[4.5rem] shrink-0 text-[13px] text-cp-sub">Dates</span>
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <CaspianDateRange
                      from={fromDate}
                      to={toDate}
                      min={todayIST()}
                      onChange={({ from, to }) => { setFromDate(from); setToDate(to); }}
                      className="cp-input cp-search h-10 rounded-full px-3 text-xs"
                      wrapperClassName="flex min-w-0 flex-1 items-center gap-1.5"
                      separator={<span aria-hidden className="shrink-0 text-xs text-cp-faint">to</span>}
                      fields={[{ label: 'Travelling from', placeholder: 'Start' }, { label: 'Travelling until', placeholder: 'End' }]}
                    />
                  </div>
                </div>
                <label className="flex min-w-0 items-center gap-3">
                  <span className="w-[4.5rem] shrink-0 text-[13px] text-cp-sub">Max ₹</span>
                  <input inputMode="numeric" aria-label="Max ₹ per person" value={maxBudget} placeholder="Any budget per person" onChange={(event) => setMaxBudget(event.target.value.replace(/\D/g, '').slice(0, 8))} className="cp-input cp-search h-10 min-w-0 flex-1 rounded-full px-3 text-[13px]" />
                </label>
                {activeFilterCount > 0 && (
                  <button type="button" onClick={() => { setOrigin(null); setFromDate(''); setToDate(''); setMaxBudget(''); }} className="ml-[5.25rem] text-[13px] font-semibold text-cp-link cp-hit">Clear filters</button>
                )}
              </div>
            )}
            </div>
            <div className="native-scrollbar-hidden -mx-4 mt-1 flex gap-1.5 overflow-x-auto px-4 py-1.5">
              {REGIONS.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={region === name}
                  onClick={() => setRegion(name)}
                  className={`h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition duration-150 active:scale-[0.98] ${region === name ? 'bg-cp-ink text-cp-bg' : 'text-cp-sub hover:text-cp-ink'} cp-hit`}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

        {error && (
          <div role="alert" className="flex items-center gap-2.5 border-b border-cp-line px-4 py-3 text-[13px] text-rose-200">
            <span className="min-w-0 flex-1">{error}</span>
            <button type="button" onClick={() => void load()} className="flex shrink-0 items-center gap-1.5 text-[13px] font-semibold text-cp-link"><RefreshCw size={13} />Try again</button>
          </div>
        )}
        {showSkeleton && <SkeletonGroup label="Loading trips"><TripCardSkeleton /><TripCardSkeleton /></SkeletonGroup>}

        {showList && showTrending && (
          <section aria-label="Trending destinations" className="border-b border-cp-line pb-4 pt-3.5">
            <h2 className="m-0 mb-2.5 flex items-center gap-1.5 px-4 text-[15px] font-semibold tracking-[-0.01em]"><Flame size={15} aria-hidden className="text-cp-sub" />Trending destinations</h2>
            <div className="native-scrollbar-hidden flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4">
              {trendingDestinations.map((place) => (
                <button
                  key={place.name}
                  type="button"
                  onClick={() => setQuery(place.name)}
                  aria-label={`${place.name}, ${place.count} open trip${place.count === 1 ? '' : 's'}`}
                  className="relative aspect-[4/5] w-[118px] shrink-0 snap-start overflow-hidden rounded-xl bg-zinc-900 text-left transition-transform duration-150 active:scale-[0.98]"
                >
                  <img src={tripCoverFor(place.name)} alt="" loading="lazy" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover" data-trending-cover="" />
                  <span className="absolute inset-x-0 bottom-0 block bg-[linear-gradient(180deg,rgba(0,0,0,0)_0%,rgba(0,0,0,0.78)_100%)] px-2.5 pb-2 pt-8 text-white">
                    <span className="block truncate text-sm font-semibold tracking-[-0.01em]">{placeNameOf(place.name) || place.name}</span>
                    <span className="block text-[11px] tabular-nums text-white/80">{place.count} open trip{place.count === 1 ? '' : 's'}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {showList && view === 'explore' && (
          visibleExploreIds.length ? (
            <>
              {exploreOrder.matches && (
                <p className="m-0 flex items-center gap-1.5 px-4 pb-1 pt-3 text-xs text-cp-sub" data-style-note="">
                  <Sparkles size={13} aria-hidden className="shrink-0" />Picked for your travel style
                </p>
              )}
              {renderTrips(exploreOrder.ids, '', { matches: exploreOrder.matches, sponsored: exploreSponsored, fill: wide })}
            </>
          ) : (
            <EmptyState
              icon={Compass}
              title={debouncedQuery || region !== 'All' || activeFilterCount ? 'No trips on this route yet' : 'No trips posted yet'}
              description="Post your dates and find companions."
              actionLabel="Host a trip"
              onAction={onCreateTrip}
            />
          )
        )}

        {showList && view === 'mine' && (
          <div data-mine-tab={mineSelected} className="pt-2">
            <div className="px-4"><MineTabs value={mineSelected} counts={mineCounts} onChange={setMineTab} /></div>
            {mineSelected === 'hosted' && renderTrips(mineGroups.hosted, 'You are not hosting any upcoming trips.', {
              editable: true,
              emptyAction: <button type="button" onClick={onCreateTrip} className={`${ui.primary} mt-3 h-10 rounded-full px-5 text-sm cp-hit`}><Plus size={16} />Host a trip</button>
            })}
            {mineSelected === 'joined' && renderTrips(mineGroups.joined, 'Upcoming trips you join show up here.', {
              emptyAction: <button type="button" onClick={() => setView('explore')} className={`${ui.secondary} mt-3 h-10 rounded-full px-5 text-sm cp-hit`}><Compass size={16} />Explore trips</button>
            })}
            {mineSelected === 'requests' && (
              <div>
                {incomingCount > 0 && (
                  <button type="button" onClick={() => setView('requests')} className="flex w-full items-center gap-3 border-b border-cp-line px-4 py-3 text-left transition active:bg-white/[0.04]" data-mine-incoming="">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cp-raised text-cp-ink"><Inbox size={18} aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">{incomingCount} request{incomingCount === 1 ? '' : 's'} on your trips</span>
                    </span>
                    <ChevronRight size={17} aria-hidden className="shrink-0 text-cp-faint" />
                  </button>
                )}
                {renderTrips(mineGroups.requests, 'Requests you send to join trips show up here.')}
              </div>
            )}
            {mineSelected === 'past' && renderTrips(mineGroups.past, 'Trips you hosted or joined show up here once they end.')}
          </div>
        )}

        {showList && view === 'requests' && (
          incoming.length ? (
            <div>
              {actionError && <p role="alert" className="m-0 px-4 pt-3 text-xs text-rose-300">{actionError}</p>}
              {incoming.map((request) => (
                <RequestRow
                  key={request.id}
                  supabase={supabase}
                  request={request}
                  requester={profiles[request.requester_id]}
                  trip={tripsById[request.trip_id]}
                  busy={actionBusy === `respond-${request.id}`}
                  onRespond={respond}
                  onOpenProfile={onOpenProfile}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Inbox}
              title="No pending join requests"
              description="When someone asks to join a trip you host, you can accept or decline them here."
            />
          )
        )}
      </div>
      {split && (
        <Suspense fallback={<div className="w-[38%] shrink-0 border-l border-cp-line" />}>
          {isActive && <TripsMapPanel trips={listedTrips} stopsByTrip={stopsByTrip} activeId={previewId} profiles={profiles} onActive={setPreviewId} onOpen={openDetail} />}
        </Suspense>
      )}
      </div>

      {detailTrip && (
        <Sheet wide title={detailTrip.title} onClose={closeDetail} busy={Boolean(actionBusy)}>
          <TripDetail
            trip={detailTrip}
            host={profiles[detailTrip.creator_id]}
            hostStats={stats.get(detailTrip.creator_id)}
            viewer={viewer}
            role={detailRole}
            isHost={isHost}
            myRequest={myRequests[detailTrip.id]}
            requests={detailRequests}
            profiles={profiles}
            introNote={introNote}
            onIntroChange={setIntroNote}
            actionBusy={actionBusy}
            actionError={actionError}
            actionNeedsVerify={actionNeedsVerify}
            confirmAction={confirmAction}
            onRequest={() => void requestToJoin(detailTrip)}
            onWithdraw={() => void withdrawRequest(detailTrip)}
            onVerify={openVerify}
            onRespond={respond}
            onCancel={cancelTrip}
            onLeave={leaveTrip}
            onOpenJourney={() => { onOpenJourney?.(detailTrip.id); setDetailId(''); }}
            onOpenChat={() => { onOpenTripChat?.(detailTrip.group_chat_id); setDetailId(''); }}
            onOpenProfile={onOpenProfile}
            saved={savedTripIds.has(detailTrip.id)}
            onToggleSave={savingAvailable ? () => void toggleSaveTrip(detailTrip.id) : null}
            onReport={() => setReportTripId(detailTrip.id)}
            supabase={supabase}
            stops={stopsByTrip[detailTrip.id]}
            safetySettings={safetySettings}
            onOpenSafetySettings={onOpenSafetySettings}
            onEdit={() => setEditTripId(detailTrip.id)}
          />
        </Sheet>
      )}

      {editTripId && tripsById[editTripId] && (
        <Suspense fallback={null}>
          <CreateTripSheet
            currentUser={currentUser}
            supabase={supabase}
            travellerProfile={travellerProfile}
            editTrip={tripsById[editTripId]}
            onClose={() => setEditTripId('')}
            onSaved={(trip, stops) => {
              rememberTrips([trip]);
              if (stops) setStopsByTrip((previous) => ({ ...previous, [trip.id]: stops }));
            }}
          />
        </Suspense>
      )}

      {joinTrip && (
        <TripBookingSheet
          trip={joinTrip}
          busy={Boolean(actionBusy)}
          onClose={closeJoin}
          onOpenDetail={openDetail}
          showDone={myRequests[joinTrip.id]?.status === 'pending'}
          summary={(
            <div className={`${ui.card} p-3.5`}>
              <p className="line-clamp-2 break-words text-[15px] font-bold leading-snug">{tripTitleOf(joinTrip)}</p>
              <TripRoute trip={joinTrip} className="mt-1" />
              <p className="mt-1.5 text-xs tabular-nums text-cp-sub">{formatDateRange(joinTrip)} · {durationLabel(joinTrip)} · {perPersonLabel(joinTrip.budget_per_person)}</p>
              {joinTrip.cost_split?.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5"><CostSplitTags trip={joinTrip} /></div>}
              <p className="mt-2.5 flex items-center gap-1.5 text-xs text-cp-sub">
                <TravellerAvatar profile={profiles[joinTrip.creator_id]} size="h-6 w-6" />
                Hosted by <span className="font-semibold text-cp-ink">{profiles[joinTrip.creator_id]?.username || 'traveller'}</span>
                <VerifiedBadge verified={profiles[joinTrip.creator_id]?.is_verified} size={13} />
              </p>
            </div>
          )}
        >
          <ActionError text={actionError} needsVerify={actionNeedsVerify} onVerify={openVerify} />
          <JoinSection
            trip={joinTrip}
            host={profiles[joinTrip.creator_id]}
            viewer={viewer}
            isMember={Boolean(roles[joinTrip.id])}
            myRequest={myRequests[joinTrip.id]}
            note={introNote}
            onNoteChange={setIntroNote}
            busy={actionBusy}
            onRequest={() => void requestToJoin(joinTrip)}
            onWithdraw={() => void withdrawRequest(joinTrip)}
            onVerify={openVerify}
          />
        </TripBookingSheet>
      )}

      {reportTripId && (
        <ReportSheet
          supabase={supabase}
          currentUser={currentUser}
          tripId={reportTripId}
          subject="this trip"
          onClose={() => setReportTripId('')}
        />
      )}
    </section>
  );
}

function TripDetail({
  trip, host, hostStats, viewer, role, isHost, myRequest, requests, profiles,
  introNote, onIntroChange, actionBusy, actionError, actionNeedsVerify = false, confirmAction,
  onRequest, onWithdraw, onVerify, onRespond, onCancel, onLeave, onOpenJourney, onOpenChat, onOpenProfile,
  saved = false, onToggleSave = null, onReport = null,
  supabase = null, stops = undefined, safetySettings = null, onOpenSafetySettings = null, onEdit = null
}) {
  const left = spotsLeft(trip);
  const timing = tripTiming(trip);
  const isMember = Boolean(role);
  const canCancel = isHost && ['Planning', 'Companions Locked'].includes(trip.status);
  const capacity = Math.max(1, Number(trip.max_companions) || 1);
  const filled = Math.min(capacity, Number(trip.companions_count) || 0);
  const canEdit = isHost && trip.status === 'Planning' && Boolean(onEdit);
  const routeStops = routeForTrip(trip, stops || []).stops;
  const live = useTripLiveTracking({ supabase, trip, viewerId: viewer?.id, enabled: isHost || isMember });
  const monetization = useMonetization();
  // "Share trip link": opens the trip's public preview (caspianpal.me/t/<code>) and copies the link.
  const [share, setShare] = useState({ busy: false, link: '', copied: false, error: '' });
  const canShare = Boolean(supabase) && (isHost || isMember) && trip.status === 'Planning';
  const copyShareLink = async () => {
    setShare((current) => ({ ...current, busy: true, error: '' }));
    const { link, error } = await shareTripLink(supabase, trip.id);
    if (!link) {
      const message = isMissingSchemaError(error) ? 'Trip links need the latest database update.' : userError('Could not make the trip link. Try again.', error);
      setShare({ busy: false, link: '', copied: false, error: message });
      return;
    }
    let copied = false;
    try { await navigator.clipboard.writeText(link); copied = true; } catch { /* Shown below, to copy by hand. */ }
    setShare({ busy: false, link, copied, error: '' });
  };

  return (
    <div className="space-y-4 pt-1">
      {/* Same order as the trip card: title (sheet header), route, then who can join and what's shared. */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-2">
          <TripRoute trip={trip} onOpen={() => openTripPlace(trip, routeStops)} />
          {hasTripTags(trip) && <div className="flex flex-wrap items-center gap-1.5"><TripTags trip={trip} /></div>}
        </div>
        {onToggleSave && (
          <button type="button" aria-pressed={saved} aria-label={saved ? 'Remove from saved trips' : 'Save trip'} onClick={onToggleSave} className={`cp-hit -mt-1 shrink-0 rounded-full p-1.5 ${saved ? 'text-cp-link' : 'text-cp-sub'}`}>
            <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <TripMetric icon={CalendarDays} label="Dates" value={datesLabel(trip)} />
        <TripMetric icon={Clock3} label="Duration" value={durationLabel(trip)} />
        <CostMetric trip={trip} />
        <TripMetric
          icon={Users}
          label={trip.status === 'Planning' ? 'Seats left' : 'Travellers'}
          value={trip.status === 'Planning' ? (left === 0 ? 'Full' : `${left} of ${capacity}`) : `${filled + 1} going`}
        >
          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden>
            <span className={`block h-full rounded-full ${left === 0 ? 'bg-slate-400' : 'bg-[#2563EB]'}`} style={{ width: `${Math.round((filled / capacity) * 100)}%` }} />
          </span>
        </TripMetric>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-cp-sub"><Clock3 size={13} />{timing.label}</p>

      {trip.description && <p className="whitespace-pre-wrap text-sm leading-relaxed text-cp-ink">{trip.description}</p>}

      <div data-trip-section="route">
      <TripRouteSection trip={trip} stops={stops} loading={stops === undefined} livePins={live.pins} />
      </div>
      <CostBreakdown trip={trip} />
      <TripPartyNote supabase={supabase} trip={trip} />

      <button type="button" onClick={() => onOpenProfile?.(trip.creator_id)} className={`${ui.card} flex w-full items-center gap-3 p-3 text-left`}>
        <TravellerAvatar profile={host} size="h-11 w-11" />
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-cp-sub">Hosted by</span>
          <span className="flex items-center gap-1 text-sm font-semibold"><span className="truncate">{host?.username || 'traveller'}</span><VerifiedBadge verified={host?.is_verified} /></span>
          <RatingSummary stats={hostStats} />
        </span>
        <ChevronRight size={17} className="text-cp-sub" />
      </button>

      <ActionError text={actionError} needsVerify={actionNeedsVerify} onVerify={onVerify} />

      {(isHost || isMember) && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onOpenJourney} className={`${ui.primary} h-11 text-sm`}><Route size={16} />Journey tracker</button>
          <button type="button" disabled={!trip.group_chat_id} onClick={onOpenChat} className={`${ui.secondary} h-11 text-sm`}><MessagesIcon size={16} />Trip chat</button>
          {!trip.group_chat_id && <p className="col-span-2 text-[11px] text-cp-sub">The trip chat opens automatically when the first companion is accepted.</p>}
          {canShare && (
            <button type="button" disabled={share.busy} onClick={() => void copyShareLink()} data-trip-share="" className={`${ui.secondary} col-span-2 h-11 text-sm`}>
              {share.copied ? <Check size={15} /> : <Share2 size={15} />}{share.busy ? 'Making the link…' : share.copied ? 'Trip link copied' : 'Share trip link'}
            </button>
          )}
          {share.link && (
            <div className="col-span-2 space-y-1" data-trip-share-link="">
              <p className="m-0 select-all break-all rounded-xl bg-white/[0.05] px-3 py-2 font-mono text-[12px] text-cp-ink">{share.link}</p>
              <p className="m-0 text-[11px] leading-relaxed text-cp-sub">{share.copied ? '' : 'Copy the link above. '}Anyone with this link can see the trip’s plan, dates, price, seats and the host’s first name.</p>
            </div>
          )}
          {share.error && <p role="alert" className="col-span-2 text-[11px] text-cp-danger">{share.error}</p>}
          {canEdit && <button type="button" onClick={onEdit} className={`${ui.secondary} col-span-2 h-10 text-sm cp-hit`} data-trip-edit><Pencil size={15} />Edit trip</button>}
        </div>
      )}

      {(isHost || isMember) && supabase && <div data-trip-section="expenses"><ExpenseSplitter supabase={supabase} trip={trip} userId={viewer.id} isHost={isHost} /></div>}
      {(isHost || isMember) && <SafetyCard trip={trip} stops={routeStops} safetySettings={safetySettings} onOpenSafetySettings={onOpenSafetySettings} live={live} host={host} />}

      {isHost && trip.status === 'Planning' && (
        <section>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-cp-sub">Join requests ({requests.length})</h3>
          {requests.length === 0 ? <p className="text-xs text-cp-sub">No pending requests for this trip.</p> : (
            <div className="space-y-2">
              {requests.map((request) => (
                <RequestRow
                  key={request.id}
                  supabase={supabase}
                  request={request}
                  requester={profiles[request.requester_id]}
                  busy={actionBusy === `respond-${request.id}`}
                  onRespond={onRespond}
                  onOpenProfile={onOpenProfile}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {!isHost && !isMember && (
        <section aria-label="Join this trip" className="space-y-3">
          <TripCostBreakdown share={hostShareOf(trip)} settings={monetization} />
          <JoinSection
            trip={trip}
            host={host}
            viewer={viewer}
            myRequest={myRequest}
            note={introNote}
            onNoteChange={onIntroChange}
            busy={actionBusy}
            onRequest={onRequest}
            onWithdraw={onWithdraw}
            onVerify={onVerify}
          />
        </section>
      )}

      {trip.status !== 'Trip Completed' && <DestinationPartnersCard trip={trip} stops={routeStops} />}

      {(canCancel || (isMember && !isHost && trip.status !== 'Trip Completed')) && (
        <div className="border-t border-white/[0.08] pt-3">
          {canCancel && (
            <button type="button" disabled={Boolean(actionBusy)} onClick={onCancel} className={`${ui.danger} h-10 w-full text-xs`}>
              <Trash2 size={14} />{confirmAction === 'cancel' ? 'Tap again to cancel this trip for everyone' : actionBusy === 'cancel' ? 'Cancelling…' : 'Cancel trip'}
            </button>
          )}
          {isMember && !isHost && trip.status !== 'Trip Completed' && (
            <button type="button" disabled={Boolean(actionBusy)} onClick={onLeave} className={`${ui.danger} h-10 w-full text-xs`}>
              <LogOut size={14} />{confirmAction === 'leave' ? 'Tap again to leave this trip' : actionBusy === 'leave' ? 'Leaving…' : 'Leave trip'}
            </button>
          )}
        </div>
      )}

      {/* For sharing: friends can search for the trip by this ID. */}
      <p className="text-center text-[11px] tabular-nums text-[#6B7280]">Trip ID {trip.trip_code}</p>

      {!isHost && onReport && (
        <button type="button" onClick={onReport} className="flex w-full items-center justify-center gap-1.5 py-1 text-[11px] font-semibold text-cp-faint hover:text-rose-300">
          <Flag size={12} />Report this trip
        </button>
      )}
    </div>
  );
}
