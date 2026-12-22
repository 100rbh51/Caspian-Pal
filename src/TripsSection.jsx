import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck, Bookmark, CalendarDays, Check, CheckCircle2, ChevronRight, Clock3, Compass, Flag, Flame, Inbox, LogOut, MapPin,
  MessageCircle, Plus, RefreshCw, Route, Search, Send, ShieldCheck, SlidersHorizontal, Trash2, Users, Wallet, X
} from 'lucide-react';
import {
  DESTINATION_REGIONS, POPULAR_ORIGINS, TRAVELLER_COLUMNS,
  cleanSearchTerm, costSplitPhrase, formatDateRange, formatINR, friendlyTripError, isPolicyError, isTripCode,
  isMissingSchemaError, joinBlockCode, joinBlockReason, matchesRegion, normalizeTripCode, selectTripsWithCostSplit, spotsLeft,
  statsById, todayIST, tripLengthDays, tripTiming
} from './tripUtils';
import {
  CostSplitTags, EmptyState, RatingSummary, Sheet, SkeletonGroup, StatusPill, TravellerAvatar, TripCardSkeleton, VerifiedBadge
} from './travelUi';
import { ui } from './travelTheme';
import ReportSheet from './ReportSheet';

const VIEWS = [
  ['explore', 'Explore'],
  ['mine', 'My trips'],
  ['requests', 'Requests']
];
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

// Region and route under the trip title, the same on the card and in the trip sheet.
function TripRoute({ trip, className = '' }) {
  const region = tripRegion(trip.destination);
  return (
    <p className={`flex min-w-0 items-center gap-1 text-[13px] text-[#9CA3AF] ${className}`}>
      <MapPin size={13} aria-hidden className="shrink-0 text-[#3B82F6]" />
      <span className="truncate"><span className="text-[#D1D5DB]">{routeLabel(trip)}</span>{region ? ` · ${region}` : ''}</span>
    </p>
  );
}

// Who can join and what's shared: cost-split tags, gender preference (when not "Anyone"),
// verified-only and the trip status once it's past Planning.
function TripTags({ trip, pendingCount = 0 }) {
  return (
    <>
      {pendingCount > 0 && <StatusPill tone="accent"><Inbox size={10} />{pendingCount} request{pendingCount === 1 ? '' : 's'}</StatusPill>}
      <CostSplitTags trip={trip} />
      {trip.gender_preference !== 'Anyone' && <StatusPill tone="accent">{trip.gender_preference}</StatusPill>}
      {trip.verified_only && <StatusPill tone="good"><ShieldCheck size={10} />Verified only</StatusPill>}
      {trip.status !== 'Planning' && <StatusPill>{trip.status}</StatusPill>}
    </>
  );
}
const hasTripTags = (trip, pendingCount = 0) => pendingCount > 0 || trip.cost_split?.length > 0
  || trip.gender_preference !== 'Anyone' || Boolean(trip.verified_only) || trip.status !== 'Planning';

function TripMetric({ icon: Icon, label, value, children = null }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.03] px-2.5 py-2">
      <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#8A8A8A]"><Icon size={11} className="shrink-0" />{label}</p>
      {/* Two lines, so a New Year trip still shows both years. */}
      <p className="mt-0.5 line-clamp-2 break-words text-[13px] font-semibold leading-snug tabular-nums text-[#F3F4F6]">{value}</p>
      {children}
    </div>
  );
}

function TripCard({ trip, host, hostStats, myRequest, role, viewer, pendingCount = 0, onOpen, onRequest, onVerify }) {
  const left = spotsLeft(trip);
  const timing = tripTiming(trip);
  const capacity = Math.max(1, Number(trip.max_companions) || 1);
  const filled = Math.min(capacity, Number(trip.companions_count) || 0);
  const blockCode = !role && !myRequest ? joinBlockCode(trip, viewer) : '';
  // What the viewer can do from the card. Anything that needs more than one tap opens the trip.
  const action = role === 'creator' ? 'manage'
    : role === 'member' ? 'open'
      : myRequest?.status === 'pending' ? 'sent'
        : myRequest ? 'view'
          : blockCode === 'verified_only' ? 'verify'
            : blockCode ? 'view' : 'request';
  const cta = { manage: 'Manage', open: 'Open', sent: 'Request sent', view: 'View', verify: 'Verify to join', request: 'Request to join' }[action];
  const onCta = action === 'request' ? () => onRequest(trip.id)
    : action === 'verify' ? onVerify
      : () => onOpen(trip.id);
  return (
    <article className={`${ui.card} cp-lift relative overflow-hidden rounded-2xl active:scale-[0.99]`}>
      {/* Whole card opens the trip; the CTA sits above this layer. */}
      <button type="button" onClick={() => onOpen(trip.id)} aria-label={`Open trip: ${trip.title}`} className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-[#2563EB]" />
      <div className="pointer-events-none relative z-[1]">
        <div className="flex items-start justify-between gap-2 px-4 pb-2 pt-3.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {hasTripTags(trip, pendingCount) && <TripTags trip={trip} pendingCount={pendingCount} />}
          </div>
          {timing.phase !== 'ended' && (
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${timing.phase === 'live' ? 'bg-emerald-400/15 text-emerald-300' : 'bg-white/[0.06] text-[#D1D5DB]'}`}>
              {timing.phase === 'live' && <span className="cp-live-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />}
              {timing.label}
            </span>
          )}
        </div>
        <div className="px-4 pb-4">
          <h3 className="line-clamp-2 break-words text-[19px] font-extrabold leading-tight tracking-[-0.02em] text-[#F3F4F6]">{trip.title}</h3>
          <TripRoute trip={trip} className="mt-1" />

          <div className="mt-3 grid grid-cols-2 gap-2">
            <TripMetric icon={CalendarDays} label="Dates" value={datesLabel(trip)} />
            <TripMetric icon={Clock3} label="Duration" value={durationLabel(trip)} />
            <TripMetric icon={Wallet} label="Budget/person" value={formatINR(trip.budget_per_person)} />
            <TripMetric
              icon={Users}
              label={trip.status === 'Planning' ? 'Spots left' : 'Travellers'}
              value={trip.status === 'Planning' ? (left === 0 ? 'Full' : `${left} of ${capacity}`) : `${filled + 1} going`}
            >
              <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden>
                <span className={`cp-bar cp-bar-grow block h-full rounded-full ${left === 0 ? 'bg-slate-400' : 'bg-[#2563EB]'}`} style={{ width: `${Math.round((filled / capacity) * 100)}%` }} />
              </span>
            </TripMetric>
          </div>

          <div className="mt-3.5 flex items-center gap-2.5">
            <TravellerAvatar profile={host} size="h-9 w-9" className="ring-1 ring-white/10" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 text-[13px] font-semibold text-[#F3F4F6]"><span className="truncate">@{host?.username || 'traveller'}</span><VerifiedBadge verified={host?.is_verified} size={13} /></span>
              {hostStats
                ? <span className="mt-0.5 inline-flex rounded-full bg-white/[0.05] px-1.5 py-px"><RatingSummary stats={hostStats} /></span>
                : <span className="block text-[11px] text-[#8A8A8A]">Host</span>}
            </span>
            <button
              type="button"
              onClick={onCta}
              className={`pointer-events-auto h-9 shrink-0 px-3.5 text-[13px] ${action === 'request' ? ui.primary : ui.secondary} ${action === 'sent' ? 'text-emerald-300' : ''}`}
            >
              {action === 'sent' && <Check size={14} />}
              {action === 'verify' && <BadgeCheck size={14} className="text-[#3B82F6]" />}
              {cta}
              {['manage', 'open', 'view'].includes(action) && <ChevronRight size={14} />}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function RequestRow({ request, requester, stats, trip, busy, onRespond, onOpenProfile }) {
  return (
    <article className={`${ui.card} p-3.5`}>
      {trip && (
        <p className="mb-2 truncate text-[11px] text-[#9CA3AF]">
          <span className="font-semibold text-[#D1D5DB]">{trip.title}</span> · {routeLabel(trip)} · {formatDateRange(trip)}
        </p>
      )}
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => onOpenProfile?.(request.requester_id)} aria-label={`Open @${requester?.username || 'traveller'}'s profile`}>
          <TravellerAvatar profile={requester} size="h-11 w-11" />
        </button>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => onOpenProfile?.(request.requester_id)} className="flex max-w-full items-center gap-1 text-left text-sm font-semibold text-[#F3F4F6]">
            <span className="truncate">@{requester?.username || 'traveller'}</span><VerifiedBadge verified={requester?.is_verified} />
          </button>
          <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#9CA3AF]">
            {requester?.gender && <span>{requester.gender}</span>}
            <RatingSummary stats={stats} />
          </p>
          {request.intro_note && <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-[#F3F4F6]">“{request.intro_note}”</p>}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} onClick={() => onRespond(request, false)} className={`${ui.secondary} h-9 text-xs`}>Decline</button>
        <button type="button" disabled={busy} onClick={() => onRespond(request, true)} className={`${ui.primary} h-9 text-xs`}>{busy ? 'Saving…' : 'Accept'}</button>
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
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition duration-150 active:scale-95 ${selected ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#60A5FA]' : 'border-white/[0.08] bg-[#171D2B] text-[#E5E7EB] hover:border-white/[0.16]'}`}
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
      <p className="text-[11px] text-[#8A8A8A]">Meet in public places first and keep your plans in the trip chat.</p>
    </div>
  );
}

function RequestSentPanel({ host, busy, onCancel }) {
  return (
    <div role="status" className={`${ui.card} p-3.5`}>
      <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-300"><CheckCircle2 size={16} />Request sent</p>
      <p className="mt-1 text-xs leading-relaxed text-[#9CA3AF]">
        {host?.username ? `@${host.username}` : 'The host'} will accept or decline it. You'll get a notification when they reply, and the trip chat opens once you're in.
      </p>
      <button type="button" disabled={Boolean(busy)} onClick={onCancel} className={`${ui.secondary} mt-3 h-9 w-full text-xs`}>{busy === 'withdraw' ? 'Cancelling…' : 'Cancel request'}</button>
    </div>
  );
}

function VerifyToJoin({ text, onVerify }) {
  return (
    <div className={`${ui.card} p-3.5`}>
      <p className="flex items-center gap-1.5 text-sm font-semibold"><ShieldCheck size={15} className="text-[#3B82F6]" />Verified members only</p>
      <p className="mt-1 text-xs leading-relaxed text-[#9CA3AF]">{text} Verification is free, and once your badge is approved you can send your request.</p>
      <button type="button" onClick={onVerify} className={`${ui.primary} mt-3 h-10 w-full text-sm`}><BadgeCheck size={16} />Verify profile to join</button>
    </div>
  );
}

// A failed action. When the only problem is verification, it offers the way forward.
function ActionError({ text, needsVerify = false, onVerify }) {
  if (!text) return null;
  return (
    <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
      {text}
      {needsVerify && <button type="button" onClick={onVerify} className={`${ui.primary} mt-2.5 h-9 w-full text-xs`}><BadgeCheck size={14} />Verify profile to join</button>}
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
    return <p className={`${ui.card} p-3 text-xs text-[#9CA3AF]`}>Your request for this trip was not accepted. Explore other trips going your way.</p>;
  }
  const blockCode = joinBlockCode(trip, viewer);
  if (blockCode === 'verified_only') return <VerifyToJoin text={joinBlockReason(trip, viewer)} onVerify={onVerify} />;
  if (blockCode) return <p className={`${ui.card} p-3 text-xs text-[#9CA3AF]`}>{joinBlockReason(trip, viewer)}</p>;
  return <JoinComposer trip={trip} note={note} onNoteChange={onNoteChange} busy={busy} onSend={onRequest} />;
}

// Free profile verification, requested right from the trip (the same request as Settings →
// Free safety verification). The team approves it; the badge then unlocks verified-only trips.
function VerifySheet({ supabase, userId, verified, onClose }) {
  const [state, setState] = useState('loading');
  const [requests, setRequests] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.from('verification_requests')
      .select('id,status,created_at').eq('user_id', userId)
      .order('created_at', { ascending: false }).limit(5);
    if (loadError) {
      console.error('Verification status load error:', loadError.message);
      setState(isMissingSchemaError(loadError) ? 'missing' : 'error');
      return;
    }
    setRequests(data || []);
    setState('ready');
  }, [supabase, userId]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- false positive: state is only set after the fetch.
    void load();
  }, [load]);

  const pending = requests.find((row) => row.status === 'pending');
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const { data, error: insertError } = await supabase.from('verification_requests')
      .insert({ user_id: userId, note: note.trim().slice(0, 300) })
      .select('id,status,created_at').single();
    setBusy(false);
    if (insertError) {
      console.error('Verification request error:', insertError.message);
      // Already under review (sent from another device or Settings): show that instead.
      if (insertError.code === '23505') {
        void load();
        return;
      }
      setError(isMissingSchemaError(insertError)
        ? 'Verification is not available right now. Please try again later.'
        : /already verified/i.test(insertError.message || '')
          ? 'Your profile is already verified. Reopen the app to see your badge.'
          : friendlyTripError(insertError, 'Could not send the verification request.'));
      return;
    }
    setRequests((rows) => [data, ...rows]);
  };

  const done = verified || pending;
  return (
    <Sheet title="Verify your profile" onClose={onClose} busy={busy}>
      <div className="space-y-4 pt-1">
        <div className={`flex items-start gap-3 rounded-2xl border p-4 ${done ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-white/[0.08] bg-white/[0.03]'}`}>
          <BadgeCheck size={22} className={`shrink-0 ${done ? 'text-emerald-300' : 'text-[#3B82F6]'}`} />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{verified ? 'Your profile is verified' : pending ? 'Verification under review' : 'Get the free verified badge'}</p>
            <p className="mt-1 text-xs leading-relaxed text-[#9CA3AF]">
              {verified
                ? 'You can request to join verified-only trips.'
                : pending
                  ? `Requested ${new Date(pending.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}. Our team will contact you if anything else is needed. Once it's approved, you can request to join verified-only trips.`
                  : 'Verification is free. Our team checks that your profile belongs to a real person, which helps hosts and companions trust you. Once it\'s approved, you can join verified-only trips.'}
            </p>
          </div>
        </div>
        {state === 'loading' && !done && <p className="text-center text-sm text-[#8A8A8A]">Checking your verification status…</p>}
        {state === 'missing' && <p className="text-center text-sm text-[#8A8A8A]">Verification isn't available right now. Please try again later.</p>}
        {state === 'error' && (
          <p className="text-center text-sm text-[#8A8A8A]">
            Could not load your verification status. <button type="button" onClick={() => { setState('loading'); void load(); }} className="font-semibold text-[#3B82F6]">Try again</button>
          </p>
        )}
        {state === 'ready' && !done && (
          <form onSubmit={submit} className="space-y-3">
            {requests[0]?.status === 'rejected' && (
              <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">Your last request was not approved. Add a clear profile photo and your real name, then try again.</p>
            )}
            <label className={ui.label}>Anything we should know? (optional)
              <textarea rows={3} maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. I head to the hills most weekends from Delhi." className={`${ui.textarea} mt-1`} />
            </label>
            <p className="text-[11px] leading-relaxed text-[#8A8A8A]">Tip: a clear face photo, your real name and a short bio speed up approval. We never ask for passwords or OTPs.</p>
            {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
            <button type="submit" disabled={busy} className={`${ui.primary} h-12 w-full text-[15px]`}>{busy ? 'Sending…' : 'Request free verification'}</button>
          </form>
        )}
        {(done || state === 'missing') && <button type="button" onClick={onClose} className={`${ui.secondary} h-11 w-full text-sm`}>Done</button>}
      </div>
    </Sheet>
  );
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
  focusTripRequest = null
}) {
  const userId = currentUser?.id || '';
  // Built from the values, not the profile object: App hands down a new object after every feed
  // refresh, and that must not look like a different member (it used to reload the whole list).
  const viewerGender = travellerProfile?.gender || '';
  const viewerVerified = Boolean(travellerProfile?.is_verified);
  const viewer = useMemo(() => ({ id: userId, gender: viewerGender, is_verified: viewerVerified }), [userId, viewerGender, viewerVerified]);
  // Trips from hosts the member has blocked are hidden while rendering, so a block-list change
  // needs no reload.
  const blockedKey = (travellerProfile?.blocked_users || []).join(',');
  const blockedUsers = useMemo(() => new Set(blockedKey ? blockedKey.split(',') : []), [blockedKey]);
  const [view, setView] = useState('explore');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [region, setRegion] = useState('All');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [origin, setOrigin] = useState('');
  const [fromDate, setFromDate] = useState('');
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
  const [verifyOpen, setVerifyOpen] = useState(false);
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
        .gte('start_date', fromDate && fromDate > today ? fromDate : today)
        .order('start_date', { ascending: true })
        .limit(60);
      const term = cleanSearchTerm(debouncedQuery);
      if (term) request = request.ilike('destination', `%${term}%`);
      const originTerm = cleanSearchTerm(origin.split('/')[0]);
      if (originTerm) request = request.ilike('origin_city', `%${originTerm}%`);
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
  }, [debouncedBudget, debouncedQuery, fromDate, hydrate, origin, region, rememberTrips, supabase]);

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
        ? 'Saving trips is not available right now. Please try again later.'
        : friendlyTripError(saveError, 'Could not update saved trips.'));
    }
  };

  const closeDetail = () => {
    if (actionBusy) return;
    setDetailId('');
    setConfirmAction('');
  };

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
        // Verified members only (the trip's setting or the host's own): offer verification
        // instead of a dead end.
        needsVerify = !viewer.is_verified && /verified members/i.test(message);
        if (needsVerify) message = message.replace(/\s*Request free verification.*$/i, '');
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
    await refreshTrip(detailTrip.id);
  };

  const renderTrips = (ids, emptyText) => {
    const rows = ids.map((id) => tripsById[id]).filter(Boolean);
    if (!rows.length) return <p className="rounded-2xl border border-dashed border-white/[0.08] px-4 py-6 text-center text-sm text-[#9CA3AF]">{emptyText}</p>;
    return (
      <div className="space-y-4">
        {rows.map((trip) => (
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
            onVerify={() => setVerifyOpen(true)}
          />
        ))}
      </div>
    );
  };

  const activeFilterCount = [origin, fromDate, maxBudget].filter(Boolean).length;
  const visibleExploreIds = useMemo(
    () => exploreIds.filter((id) => !blockedUsers.has(tripsById[id]?.creator_id)),
    [blockedUsers, exploreIds, tripsById]
  );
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

  return (
    <section className="flex h-full min-h-0 flex-col bg-transparent text-[#F3F4F6]">
      <div className="shrink-0 px-4 pb-3 pt-2">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="m-0 text-[22px] font-extrabold tracking-[-0.02em]">Explore</h1>
            <p className="truncate text-xs text-[#9CA3AF]">Open trips from travellers across India</p>
          </div>
          <button type="button" onClick={onCreateTrip} className={`${ui.primary} h-10 shrink-0 px-3.5 text-sm`}><Plus size={17} />Post a trip</button>
        </div>
        <div role="tablist" aria-label="Trips views" className="mt-3 grid grid-cols-3 gap-1 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-1">
          {VIEWS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={`truncate rounded-xl py-2 text-xs font-semibold tabular-nums transition duration-200 active:scale-95 ${view === key ? 'bg-[#2563EB] text-white' : 'text-[#9CA3AF] hover:bg-white/[0.04] hover:text-[#F3F4F6]'}`}
            >
              {label}{key === 'requests' && (incomingLoaded ? incoming.length : pendingCount) > 0 ? ` · ${incomingLoaded ? incoming.length : pendingCount}` : ''}
            </button>
          ))}
        </div>
        {view === 'explore' && (
          <>
            <div className="mt-3 flex gap-2">
              <label className="relative min-w-0 flex-1">
                <Search size={16} className="pointer-events-none absolute left-3 top-3.5 text-[#8A8A8A]" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Destination or CP-TRIP-001" aria-label="Search trips by destination or trip ID" className={`${ui.input} pl-9 pr-9`} />
                {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-2.5 top-3 text-[#9CA3AF]"><X size={17} /></button>}
              </label>
              <button type="button" aria-label="Filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)} className={`${ui.secondary} relative h-11 w-11 shrink-0`}>
                <SlidersHorizontal size={18} />
                {activeFilterCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2563EB] px-1 text-[9px] font-bold text-white">{activeFilterCount}</span>}
              </button>
            </div>
            {filtersOpen && (
              <div className="mt-2 grid grid-cols-3 gap-2">
                <label className={ui.label}>From
                  <select value={origin} onChange={(event) => setOrigin(event.target.value)} className={`${ui.input} mt-1 px-2 text-xs`}>
                    <option value="">Anywhere</option>
                    {POPULAR_ORIGINS.map((city) => <option key={city} value={city}>{city}</option>)}
                  </select>
                </label>
                <label className={ui.label}>Starts after
                  <input type="date" min={todayIST()} value={fromDate} onChange={(event) => setFromDate(event.target.value)} className={`${ui.input} mt-1 px-2 text-xs [color-scheme:dark]`} />
                </label>
                <label className={ui.label}>Max ₹/person
                  <input inputMode="numeric" value={maxBudget} placeholder="Any" onChange={(event) => setMaxBudget(event.target.value.replace(/\D/g, '').slice(0, 8))} className={`${ui.input} mt-1 px-2 text-xs`} />
                </label>
                {activeFilterCount > 0 && (
                  <button type="button" onClick={() => { setOrigin(''); setFromDate(''); setMaxBudget(''); }} className="col-span-3 justify-self-start text-xs font-semibold text-[#3B82F6]">Clear filters</button>
                )}
              </div>
            )}
            <div className="native-scrollbar-hidden -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
              {REGIONS.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={region === name}
                  onClick={() => setRegion(name)}
                  className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition duration-150 active:scale-95 ${region === name ? 'border-[#2563EB]/60 bg-[#2563EB]/15 text-[#60A5FA]' : 'border-white/[0.08] bg-white/[0.02] text-[#9CA3AF] hover:text-[#F3F4F6]'}`}
                >
                  {name}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-4">
        {error && (
          <div role="alert" className="mb-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
            {error}
            <button type="button" onClick={() => void load()} className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-rose-100"><RefreshCw size={13} />Try again</button>
          </div>
        )}
        {showSkeleton && <SkeletonGroup label="Loading trips" className="space-y-4"><TripCardSkeleton /><TripCardSkeleton /></SkeletonGroup>}

        {showList && showTrending && (
          <section aria-label="Trending destinations" className="mb-4">
            <h2 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#9CA3AF]"><Flame size={13} className="text-[#3B82F6]" />Trending destinations</h2>
            <div className="native-scrollbar-hidden -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1">
              {trendingDestinations.map((place) => (
                <button
                  key={place.name}
                  type="button"
                  onClick={() => setQuery(place.name)}
                  className={`${ui.card} min-w-[132px] shrink-0 snap-start overflow-hidden px-3.5 py-3 text-left transition-transform duration-150 active:scale-95`}
                >
                  <span className="flex items-center gap-1.5 text-sm font-bold tracking-[-0.01em]"><MapPin size={13} className="shrink-0 text-[#3B82F6]" /><span className="truncate">{place.name}</span></span>
                  <span className="mt-0.5 block text-[11px] tabular-nums text-[#9CA3AF]">{place.count} open trip{place.count === 1 ? '' : 's'}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {showList && view === 'explore' && (
          visibleExploreIds.length ? renderTrips(visibleExploreIds, '') : (
            <EmptyState
              icon={Compass}
              title={debouncedQuery || region !== 'All' || activeFilterCount ? 'No trips posted for this route yet' : 'No trips posted yet'}
              description="Heading to Manali, Rishikesh or Goa soon? Post your dates and see who wants to join."
              actionLabel="Post a trip"
              onAction={onCreateTrip}
            />
          )
        )}

        {showList && view === 'mine' && (
          <div className="space-y-6">
            <section>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">Hosting</h2>
              {renderTrips(mine.hosting, 'You are not hosting any trips yet.')}
            </section>
            <section>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">Joined</h2>
              {renderTrips(mine.joined, 'Trips you join will show up here.')}
            </section>
            {mine.requested.length > 0 && (
              <section>
                <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">Requests sent</h2>
                {renderTrips(mine.requested, '')}
              </section>
            )}
          </div>
        )}

        {showList && view === 'requests' && (
          incoming.length ? (
            <div className="space-y-3">
              {actionError && <p role="alert" className="text-xs text-rose-300">{actionError}</p>}
              {incoming.map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  requester={profiles[request.requester_id]}
                  stats={stats.get(request.requester_id)}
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

      {detailTrip && (
        <Sheet title={detailTrip.title} onClose={closeDetail} busy={Boolean(actionBusy)}>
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
            stats={stats}
            introNote={introNote}
            onIntroChange={setIntroNote}
            actionBusy={actionBusy}
            actionError={actionError}
            actionNeedsVerify={actionNeedsVerify}
            confirmAction={confirmAction}
            onRequest={() => void requestToJoin(detailTrip)}
            onWithdraw={() => void withdrawRequest(detailTrip)}
            onVerify={() => setVerifyOpen(true)}
            onRespond={respond}
            onCancel={cancelTrip}
            onLeave={leaveTrip}
            onOpenJourney={() => { onOpenJourney?.(detailTrip.id); setDetailId(''); }}
            onOpenChat={() => { onOpenTripChat?.(detailTrip.group_chat_id); setDetailId(''); }}
            onOpenProfile={onOpenProfile}
            saved={savedTripIds.has(detailTrip.id)}
            onToggleSave={savingAvailable ? () => void toggleSaveTrip(detailTrip.id) : null}
            onReport={() => setReportTripId(detailTrip.id)}
          />
        </Sheet>
      )}

      {joinTrip && (
        <Sheet title="Request to join" onClose={closeJoin} busy={Boolean(actionBusy)}>
          <div className="space-y-4 pt-1">
            <div className={`${ui.card} p-3.5`}>
              <p className="line-clamp-2 break-words text-[15px] font-bold leading-snug">{joinTrip.title}</p>
              <TripRoute trip={joinTrip} className="mt-1" />
              <p className="mt-1.5 text-xs tabular-nums text-[#9CA3AF]">{formatDateRange(joinTrip)} · {durationLabel(joinTrip)} · {formatINR(joinTrip.budget_per_person)}/person</p>
              {joinTrip.cost_split?.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5"><CostSplitTags trip={joinTrip} /></div>}
              <p className="mt-2.5 flex items-center gap-1.5 text-xs text-[#9CA3AF]">
                <TravellerAvatar profile={profiles[joinTrip.creator_id]} size="h-6 w-6" />
                Hosted by <span className="font-semibold text-[#F3F4F6]">@{profiles[joinTrip.creator_id]?.username || 'traveller'}</span>
                <VerifiedBadge verified={profiles[joinTrip.creator_id]?.is_verified} size={13} />
              </p>
            </div>
            <ActionError text={actionError} needsVerify={actionNeedsVerify} onVerify={() => setVerifyOpen(true)} />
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
              onVerify={() => setVerifyOpen(true)}
            />
            <div className="flex items-center justify-between gap-3 pb-1">
              <button type="button" disabled={Boolean(actionBusy)} onClick={() => openDetail(joinTrip.id)} className="text-xs font-semibold text-[#3B82F6] disabled:opacity-40">See trip details</button>
              {myRequests[joinTrip.id]?.status === 'pending' && (
                <button type="button" disabled={Boolean(actionBusy)} onClick={closeJoin} className={`${ui.secondary} h-9 px-5 text-xs`}>Done</button>
              )}
            </div>
          </div>
        </Sheet>
      )}

      {verifyOpen && (
        <VerifySheet supabase={supabase} userId={userId} verified={viewer.is_verified} onClose={() => setVerifyOpen(false)} />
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
  trip, host, hostStats, viewer, role, isHost, myRequest, requests, profiles, stats,
  introNote, onIntroChange, actionBusy, actionError, actionNeedsVerify = false, confirmAction,
  onRequest, onWithdraw, onVerify, onRespond, onCancel, onLeave, onOpenJourney, onOpenChat, onOpenProfile,
  saved = false, onToggleSave = null, onReport = null
}) {
  const left = spotsLeft(trip);
  const timing = tripTiming(trip);
  const isMember = Boolean(role);
  const canCancel = isHost && ['Planning', 'Companions Locked'].includes(trip.status);
  const capacity = Math.max(1, Number(trip.max_companions) || 1);
  const filled = Math.min(capacity, Number(trip.companions_count) || 0);

  return (
    <div className="space-y-4 pt-1">
      {/* Same order as the trip card: title (sheet header), route, then who can join and what's shared. */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-2">
          <TripRoute trip={trip} />
          {hasTripTags(trip) && <div className="flex flex-wrap items-center gap-1.5"><TripTags trip={trip} /></div>}
        </div>
        {onToggleSave && (
          <button type="button" aria-pressed={saved} aria-label={saved ? 'Remove from saved trips' : 'Save trip'} onClick={onToggleSave} className={`-mt-1 shrink-0 rounded-full p-1.5 ${saved ? 'text-[#3B82F6]' : 'text-[#9CA3AF]'}`}>
            <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <TripMetric icon={CalendarDays} label="Dates" value={datesLabel(trip)} />
        <TripMetric icon={Clock3} label="Duration" value={durationLabel(trip)} />
        <TripMetric icon={Wallet} label="Budget/person" value={formatINR(trip.budget_per_person)} />
        <TripMetric
          icon={Users}
          label={trip.status === 'Planning' ? 'Spots left' : 'Travellers'}
          value={trip.status === 'Planning' ? (left === 0 ? 'Full' : `${left} of ${capacity}`) : `${filled + 1} going`}
        >
          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden>
            <span className={`block h-full rounded-full ${left === 0 ? 'bg-slate-400' : 'bg-[#2563EB]'}`} style={{ width: `${Math.round((filled / capacity) * 100)}%` }} />
          </span>
        </TripMetric>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-[#9CA3AF]"><Clock3 size={13} />{timing.label}</p>

      {trip.description && <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#F3F4F6]">{trip.description}</p>}

      <button type="button" onClick={() => onOpenProfile?.(trip.creator_id)} className={`${ui.card} flex w-full items-center gap-3 p-3 text-left`}>
        <TravellerAvatar profile={host} size="h-11 w-11" />
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">Hosted by</span>
          <span className="flex items-center gap-1 text-sm font-semibold"><span className="truncate">@{host?.username || 'traveller'}</span><VerifiedBadge verified={host?.is_verified} /></span>
          <RatingSummary stats={hostStats} />
        </span>
        <ChevronRight size={17} className="text-[#9CA3AF]" />
      </button>

      <ActionError text={actionError} needsVerify={actionNeedsVerify} onVerify={onVerify} />

      {(isHost || isMember) && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onOpenJourney} className={`${ui.primary} h-11 text-sm`}><Route size={16} />Journey tracker</button>
          <button type="button" disabled={!trip.group_chat_id} onClick={onOpenChat} className={`${ui.secondary} h-11 text-sm`}><MessageCircle size={16} />Trip chat</button>
          {!trip.group_chat_id && <p className="col-span-2 text-[11px] text-[#9CA3AF]">The trip chat opens automatically when the first companion is accepted.</p>}
        </div>
      )}

      {isHost && trip.status === 'Planning' && (
        <section>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">Join requests ({requests.length})</h3>
          {requests.length === 0 ? <p className="text-xs text-[#9CA3AF]">No pending requests for this trip.</p> : (
            <div className="space-y-2">
              {requests.map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  requester={profiles[request.requester_id]}
                  stats={stats.get(request.requester_id)}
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
        <section aria-label="Join this trip">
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
        <button type="button" onClick={onReport} className="flex w-full items-center justify-center gap-1.5 py-1 text-[11px] font-semibold text-[#8A8A8A] hover:text-rose-300">
          <Flag size={12} />Report this trip
        </button>
      )}
    </div>
  );
}
