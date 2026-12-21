import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark, CalendarDays, ChevronRight, Clock3, Compass, Flag, Flame, Inbox, LogOut, MapPin, MessageCircle,
  Plus, RefreshCw, Route, Search, ShieldCheck, SlidersHorizontal, Trash2, Users, Wallet, X
} from 'lucide-react';
import {
  DESTINATION_REGIONS, POPULAR_ORIGINS, TRAVELLER_COLUMNS, TRIP_COLUMNS,
  cleanSearchTerm, formatDateRange, formatINR, friendlyTripError, isPolicyError, isTripCode,
  isMissingSchemaError, joinBlockReason, matchesRegion, normalizeTripCode, spotsLeft, statsById, todayIST, tripLengthDays, tripTiming
} from './tripUtils';
import {
  EmptyState, RatingSummary, Sheet, SkeletonGroup, StatusPill, TravellerAvatar, TripCardSkeleton, TripCodeBadge, VerifiedBadge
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
const unique = (values) => [...new Set(values.filter(Boolean))];

const preferenceTone = (preference) => (preference === 'Anyone' ? 'neutral' : 'accent');

// Region-tinted banners give each card a sense of place without photos.
// Full gradient classes (not from-/via-/to- utilities; see index.css).
const REGION_THEMES = {
  Himachal: 'bg-[linear-gradient(to_bottom_right,rgba(14,165,233,0.25),rgba(99,102,241,0.1),transparent)]',
  Uttarakhand: 'bg-[linear-gradient(to_bottom_right,rgba(16,185,129,0.25),rgba(20,184,166,0.1),transparent)]',
  'Ladakh & Kashmir': 'bg-[linear-gradient(to_bottom_right,rgba(34,211,238,0.25),rgba(148,163,184,0.1),transparent)]',
  Goa: 'bg-[linear-gradient(to_bottom_right,rgba(6,182,212,0.28),rgba(37,99,235,0.1),transparent)]',
  Rajasthan: 'bg-[linear-gradient(to_bottom_right,rgba(37,99,235,0.3),rgba(30,64,175,0.12),transparent)]'
};
const DEFAULT_BANNER = 'bg-[linear-gradient(to_bottom_right,rgba(37,99,235,0.2),rgba(139,92,246,0.1),transparent)]';
const DEFAULT_TILE = 'bg-[linear-gradient(to_bottom_right,rgba(37,99,235,0.15),transparent)]';
const tripRegion = (destination) => Object.keys(DESTINATION_REGIONS).find((region) => matchesRegion(destination, region)) || '';

function TripMetric({ icon: Icon, label, value, children = null }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.03] px-2.5 py-2">
      <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#8A8A8A]"><Icon size={11} className="shrink-0" />{label}</p>
      <p className="mt-0.5 truncate text-[13px] font-semibold tabular-nums text-[#F3F4F6]">{value}</p>
      {children}
    </div>
  );
}

function TripCard({ trip, host, hostStats, myRequest, role, onOpen }) {
  const left = spotsLeft(trip);
  const timing = tripTiming(trip);
  const days = tripLengthDays(trip);
  const region = tripRegion(trip.destination);
  const capacity = Math.max(1, Number(trip.max_companions) || 1);
  const filled = Math.min(capacity, Number(trip.companions_count) || 0);
  const canRequest = !role && myRequest?.status !== 'pending' && trip.status === 'Planning' && left > 0;
  const cta = role === 'creator' ? 'Manage'
    : role === 'member' ? 'Open'
      : myRequest?.status === 'pending' ? 'Requested'
        : canRequest ? 'Request to Join' : 'View';
  return (
    <article className={`${ui.card} cp-lift relative overflow-hidden rounded-3xl active:scale-[0.99]`}>
      {/* Whole card opens the trip; the CTA sits above this layer. */}
      <button type="button" onClick={() => onOpen(trip.id)} aria-label={`Open ${trip.trip_code}: ${trip.title}`} className="absolute inset-0 z-0 rounded-3xl focus-visible:outline-2 focus-visible:outline-[#2563EB]" />
      <div className="pointer-events-none relative z-[1]">
        <div className={`flex items-start justify-between gap-2 ${REGION_THEMES[region] || DEFAULT_BANNER} px-4 pb-6 pt-3.5`}>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <TripCodeBadge code={trip.trip_code} className="bg-[#0A0A0A]/60 backdrop-blur" />
            {trip.gender_preference !== 'Anyone' && <StatusPill tone="accent">{trip.gender_preference}</StatusPill>}
            {trip.verified_only && <StatusPill tone="good"><ShieldCheck size={10} />Verified Only</StatusPill>}
            {trip.status !== 'Planning' && <StatusPill>{trip.status}</StatusPill>}
          </div>
          {timing.phase !== 'ended' && (
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${timing.phase === 'live' ? 'bg-emerald-400/15 text-emerald-300' : 'bg-[#0A0A0A]/60 text-[#F3F4F6] backdrop-blur'}`}>
              {timing.phase === 'live' && <span className="cp-live-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />}
              {timing.label}
            </span>
          )}
        </div>
        <div className="-mt-3 px-4 pb-4">
          {region && <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9CA3AF]">{region}</p>}
          <h3 className="mt-0.5 truncate text-[20px] font-extrabold leading-tight tracking-[-0.02em] text-[#F3F4F6]">{trip.destination}</h3>
          <p className="mt-0.5 truncate text-[13px] text-[#9CA3AF]">
            {trip.origin_city ? <><span className="text-[#D1D5DB]">{trip.origin_city}</span> → {trip.destination} · </> : null}{trip.title}
          </p>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <TripMetric icon={CalendarDays} label="Dates" value={formatDateRange(trip)} />
            <TripMetric icon={Clock3} label="Duration" value={`${days} day${days === 1 ? '' : 's'}${days > 1 ? ` · ${days - 1}N` : ''}`} />
            <TripMetric icon={Wallet} label="Budget/person" value={formatINR(trip.budget_per_person)} />
            <TripMetric
              icon={Users}
              label={trip.status === 'Planning' ? 'Spots left' : 'Travellers'}
              value={trip.status === 'Planning' ? (left === 0 ? 'Full' : `${left} of ${capacity}`) : `${filled + 1} going`}
            >
              <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden>
                <span className={`cp-bar cp-bar-grow block h-full rounded-full ${left === 0 ? 'bg-slate-400' : 'bg-[linear-gradient(to_right,#3B82F6,#2563EB)]'}`} style={{ width: `${Math.round((filled / capacity) * 100)}%` }} />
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
              onClick={() => onOpen(trip.id)}
              className={`pointer-events-auto h-9 shrink-0 px-3.5 text-[13px] ${cta === 'Request to Join' ? ui.primary : ui.secondary} ${cta === 'Requested' ? 'text-[#9CA3AF]' : ''}`}
            >
              {cta}
              {cta !== 'Request to Join' && cta !== 'Requested' && <ChevronRight size={14} />}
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
        <p className="mb-2 flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
          <TripCodeBadge code={trip.trip_code} /><span className="truncate">{trip.destination} · {formatDateRange(trip)}</span>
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
  const viewer = useMemo(() => ({ id: userId, gender: travellerProfile?.gender || '', is_verified: Boolean(travellerProfile?.is_verified) }), [travellerProfile, userId]);
  const [view, setView] = useState('explore');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [region, setRegion] = useState('All');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [origin, setOrigin] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [maxBudget, setMaxBudget] = useState('');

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

  const [detailId, setDetailId] = useState('');
  const [detailRequests, setDetailRequests] = useState([]);
  const [introNote, setIntroNote] = useState('');
  const [actionBusy, setActionBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const [confirmAction, setConfirmAction] = useState('');
  const [savedTripIds, setSavedTripIds] = useState(() => new Set());
  const [savingAvailable, setSavingAvailable] = useState(true);
  const [reportTripId, setReportTripId] = useState('');
  const loadSeq = useRef(0);
  const refreshTokenRef = useRef(refreshToken);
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

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [query]);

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
    const userIds = unique([...tripRows.map((trip) => trip.creator_id), ...extraUserIds]);
    const [profileResult, statsResult, requestResult, memberResult] = await Promise.all([
      userIds.length ? supabase.from('profiles').select(TRAVELLER_COLUMNS).in('id', userIds) : EMPTY,
      userIds.length ? supabase.rpc('caspian_traveller_stats', { p_user_ids: userIds }) : EMPTY,
      tripIds.length ? supabase.from('trip_requests').select('id,trip_id,status,intro_note,created_at').eq('requester_id', userId).in('trip_id', tripIds) : EMPTY,
      tripIds.length ? supabase.from('trip_members').select('trip_id,role').eq('user_id', userId).in('trip_id', tripIds) : EMPTY
    ]);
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
    let request;
    if (isTripCode(debouncedQuery)) {
      request = supabase.from('trips').select(TRIP_COLUMNS).eq('trip_code', normalizeTripCode(debouncedQuery)).limit(1);
    } else {
      request = supabase.from('trips').select(TRIP_COLUMNS)
        .eq('status', 'Planning')
        .gte('start_date', fromDate && fromDate > today ? fromDate : today)
        .order('start_date', { ascending: true })
        .limit(60);
      const term = cleanSearchTerm(debouncedQuery);
      if (term) request = request.ilike('destination', `%${term}%`);
      const originTerm = cleanSearchTerm(origin.split('/')[0]);
      if (originTerm) request = request.ilike('origin_city', `%${originTerm}%`);
      if (maxBudget) request = request.lte('budget_per_person', Number(maxBudget));
      if (region !== 'All') {
        request = request.or(DESTINATION_REGIONS[region].map((place) => `destination.ilike.*${place}*`).join(','));
      }
    }
    const { data, error: tripsError } = await request;
    if (tripsError) throw tripsError;
    const blocked = new Set(travellerProfile?.blocked_users || []);
    const rows = (data || []).filter((trip) => !blocked.has(trip.creator_id));
    rememberTrips(rows);
    await hydrate(rows);
    return rows.map((trip) => trip.id);
  }, [debouncedQuery, fromDate, hydrate, maxBudget, origin, region, rememberTrips, supabase, travellerProfile]);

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
      ? await supabase.from('trips').select(TRIP_COLUMNS).in('id', ids)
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
      ? await supabase.from('trips').select(TRIP_COLUMNS).in('id', tripIds)
      : { data: [], error: null };
    if (tripsError) throw tripsError;
    rememberTrips(tripRows);
    await hydrate(tripRows || [], rows.map((row) => row.requester_id));
    return rows;
  }, [hydrate, rememberTrips, supabase, userId]);

  const load = useCallback(async (silent = false) => {
    if (!userId) return;
    const sequence = loadSeq.current + 1;
    loadSeq.current = sequence;
    if (!silent) setLoading(true);
    setError('');
    try {
      if (view === 'explore') {
        const ids = await loadExplore();
        if (loadSeq.current === sequence) setExploreIds(ids);
      } else if (view === 'mine') {
        const groups = await loadMine();
        if (loadSeq.current === sequence) setMine(groups);
      } else {
        const rows = await loadIncoming();
        if (loadSeq.current === sequence) {
          setIncoming(rows);
          setIncomingLoaded(true);
        }
      }
    } catch (loadError) {
      console.error('Trips load error:', loadError.message);
      if (loadSeq.current === sequence) setError(friendlyTripError(loadError, 'Could not load trips.'));
    } finally {
      if (loadSeq.current === sequence) setLoading(false);
    }
  }, [loadExplore, loadIncoming, loadMine, userId, view]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- intentional: starts the load and shows its loading state.
    if (isActive) void load();
  }, [isActive, load, reloadKey]);

  useEffect(() => {
    if (refreshTokenRef.current === refreshToken) return;
    refreshTokenRef.current = refreshToken;
    // oxlint-disable-next-line react/set-state-in-effect -- intentional: a refresh request reloads the list.
    if (isActive) void load(true);
  }, [isActive, load, refreshToken]);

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
        timer = window.setTimeout(() => { void loadRef.current(true); }, 400);
      })
      .subscribe();
    return () => {
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [isActive, supabase, userId]);

  const detailTrip = detailId ? tripsById[detailId] : null;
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
    const { data } = await supabase.from('trips').select(TRIP_COLUMNS).eq('id', tripId).maybeSingle();
    if (data) {
      rememberTrips([data]);
      await hydrate([data]);
    }
    return data;
  }, [hydrate, rememberTrips, supabase]);

  const openDetail = (tripId, tripRow = null) => {
    setDetailId(tripId);
    setActionError('');
    setConfirmAction('');
    setDetailRequests([]);
    const trip = tripRow || tripsById[tripId];
    setIntroNote(trip ? `Hi! I'd love to join your ${trip.destination} trip.` : '');
    if (trip?.creator_id === userId) void loadDetailRequests(tripId);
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

  const requestToJoin = async () => {
    if (!detailTrip || actionBusy) return;
    setActionBusy('request');
    setActionError('');
    const { data, error: insertError } = await supabase.from('trip_requests')
      .insert({ trip_id: detailTrip.id, requester_id: userId, intro_note: introNote.trim().slice(0, 300) })
      .select('id,trip_id,status,intro_note,created_at').single();
    if (insertError) {
      let message = friendlyTripError(insertError, 'Could not send your request.');
      if (isPolicyError(insertError)) {
        const { data: reason } = await supabase.rpc('caspian_trip_join_block_reason', { p_trip_id: detailTrip.id });
        message = reason || 'You cannot request to join this trip.';
      }
      setActionError(message);
      setActionBusy('');
      return;
    }
    setMyRequests((previous) => ({ ...previous, [detailTrip.id]: data }));
    setActionBusy('');
  };

  const withdrawRequest = async () => {
    const request = detailTrip ? myRequests[detailTrip.id] : null;
    if (!request || actionBusy) return;
    setActionBusy('withdraw');
    setActionError('');
    const { error: deleteError } = await supabase.from('trip_requests').delete().eq('id', request.id).eq('status', 'pending');
    setActionBusy('');
    if (deleteError) {
      setActionError(friendlyTripError(deleteError, 'Could not withdraw your request.'));
      return;
    }
    setMyRequests((previous) => {
      const next = { ...previous };
      delete next[detailTrip.id];
      return next;
    });
    setMine((previous) => ({ ...previous, requested: previous.requested.filter((id) => id !== detailTrip.id) }));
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
            onOpen={openDetail}
          />
        ))}
      </div>
    );
  };

  const activeFilterCount = [origin, fromDate, maxBudget].filter(Boolean).length;

  // Destination discovery: where the open trips are heading right now.
  const trendingDestinations = useMemo(() => {
    const counts = new Map();
    exploreIds.forEach((id) => {
      const destination = tripsById[id]?.destination?.trim();
      if (!destination) return;
      const key = destination.toLowerCase();
      const entry = counts.get(key) || { name: destination, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    });
    return [...counts.values()].sort((first, second) => second.count - first.count || first.name.localeCompare(second.name)).slice(0, 8);
  }, [exploreIds, tripsById]);
  const showTrending = view === 'explore' && !debouncedQuery && region === 'All' && !activeFilterCount && trendingDestinations.length > 1;

  return (
    <section className="flex h-full min-h-0 flex-col bg-transparent text-[#F3F4F6]">
      <div className="shrink-0 px-4 pb-3 pt-2">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="m-0 text-[22px] font-extrabold tracking-[-0.02em]">Explore</h1>
            <p className="truncate text-xs text-[#9CA3AF]">Trending trips &amp; destinations across India</p>
          </div>
          <button type="button" onClick={onCreateTrip} className={`${ui.primary} h-10 shrink-0 px-3.5 text-sm`}><Plus size={17} />Create</button>
        </div>
        <div role="tablist" aria-label="Trips views" className="mt-3 grid grid-cols-3 gap-1 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-1">
          {VIEWS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={`truncate rounded-xl py-2 text-xs font-semibold tabular-nums transition duration-200 active:scale-95 ${view === key ? 'bg-[#2563EB] text-white shadow-[0_2px_12px_rgba(37,99,235,0.3)]' : 'text-[#9CA3AF] hover:bg-white/[0.04] hover:text-[#F3F4F6]'}`}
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
                  className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition duration-150 active:scale-95 ${region === name ? 'border-[#2563EB]/60 bg-[#2563EB]/15 text-[#60A5FA]' : 'border-white/[0.07] bg-white/[0.02] text-[#9CA3AF] hover:text-[#F3F4F6]'}`}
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
        {loading && <SkeletonGroup label="Loading trips" className="space-y-4"><TripCardSkeleton /><TripCardSkeleton /></SkeletonGroup>}

        {!loading && !error && showTrending && (
          <section aria-label="Trending destinations" className="mb-4">
            <h2 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#9CA3AF]"><Flame size={13} className="text-[#3B82F6]" />Trending destinations</h2>
            <div className="native-scrollbar-hidden -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1">
              {trendingDestinations.map((place) => (
                <button
                  key={place.name}
                  type="button"
                  onClick={() => setQuery(place.name)}
                  className={`${ui.card} min-w-[132px] shrink-0 snap-start overflow-hidden ${REGION_THEMES[tripRegion(place.name)] || DEFAULT_TILE} px-3.5 py-3 text-left transition-transform duration-150 active:scale-95`}
                >
                  <span className="flex items-center gap-1.5 text-sm font-bold tracking-[-0.01em]"><MapPin size={13} className="shrink-0 text-[#3B82F6]" /><span className="truncate">{place.name}</span></span>
                  <span className="mt-0.5 block text-[11px] tabular-nums text-[#9CA3AF]">{place.count} open trip{place.count === 1 ? '' : 's'}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {!loading && !error && view === 'explore' && (
          exploreIds.length ? renderTrips(exploreIds, '') : (
            <EmptyState
              icon={Compass}
              title={debouncedQuery || region !== 'All' || activeFilterCount ? 'No open trips match these filters' : 'No open trips yet'}
              description="Post your own trip and let travel people find you."
              actionLabel="+ Create a trip"
              onAction={onCreateTrip}
            />
          )
        )}

        {!loading && !error && view === 'mine' && (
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

        {!loading && !error && view === 'requests' && (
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
            confirmAction={confirmAction}
            onRequest={requestToJoin}
            onWithdraw={withdrawRequest}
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

      {reportTripId && (
        <ReportSheet
          supabase={supabase}
          currentUser={currentUser}
          tripId={reportTripId}
          subject={tripsById[reportTripId]?.trip_code || 'trip'}
          onClose={() => setReportTripId('')}
        />
      )}
    </section>
  );
}

function TripDetail({
  trip, host, hostStats, viewer, role, isHost, myRequest, requests, profiles, stats,
  introNote, onIntroChange, actionBusy, actionError, confirmAction,
  onRequest, onWithdraw, onRespond, onCancel, onLeave, onOpenJourney, onOpenChat, onOpenProfile,
  saved = false, onToggleSave = null, onReport = null
}) {
  const left = spotsLeft(trip);
  const timing = tripTiming(trip);
  const isMember = Boolean(role);
  const blockReason = !isMember && !myRequest ? joinBlockReason(trip, viewer, { isMember }) : '';
  const canCancel = isHost && ['Planning', 'Companions Locked'].includes(trip.status);

  return (
    <div className="space-y-4 pt-1">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <TripCodeBadge code={trip.trip_code} />
          <StatusPill tone={trip.status === 'Planning' ? 'accent' : 'neutral'}>{trip.status}</StatusPill>
          <StatusPill tone={preferenceTone(trip.gender_preference)}>{trip.gender_preference}</StatusPill>
          {trip.verified_only && <StatusPill tone="accent"><ShieldCheck size={10} />Verified only</StatusPill>}
        </div>
        {onToggleSave && (
          <button type="button" aria-pressed={saved} aria-label={saved ? 'Remove from saved trips' : 'Save trip'} onClick={onToggleSave} className={`shrink-0 rounded-full p-1.5 ${saved ? 'text-[#3B82F6]' : 'text-[#9CA3AF]'}`}>
            <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {[
          [MapPin, 'Route', trip.origin_city ? `${trip.origin_city} → ${trip.destination}` : trip.destination],
          [CalendarDays, 'Dates', `${formatDateRange(trip)} · ${tripLengthDays(trip)} days`],
          [Wallet, 'Budget', `${formatINR(trip.budget_per_person)} per person`],
          [Users, 'Companions', trip.status === 'Planning' ? `${trip.companions_count}/${trip.max_companions} joined · ${left} left` : `${trip.companions_count + 1} travellers`]
        ].map(([Icon, label, value]) => (
          <div key={label} className={`${ui.card} p-3`}>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]"><Icon size={12} />{label}</p>
            <p className="mt-1 text-[13px] font-semibold leading-snug">{value}</p>
          </div>
        ))}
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

      {actionError && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{actionError}</p>}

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
        myRequest?.status === 'pending' ? (
          <div className={`${ui.card} p-3`}>
            <p className="text-sm font-semibold">Request sent</p>
            <p className="mt-0.5 text-xs text-[#9CA3AF]">@{host?.username || 'The host'} will accept or decline it. You will see the trip chat once you are in.</p>
            <button type="button" disabled={Boolean(actionBusy)} onClick={onWithdraw} className={`${ui.secondary} mt-3 h-9 w-full text-xs`}>{actionBusy === 'withdraw' ? 'Withdrawing…' : 'Withdraw request'}</button>
          </div>
        ) : myRequest?.status === 'rejected' ? (
          <p className={`${ui.card} p-3 text-xs text-[#9CA3AF]`}>Your request for this trip was not accepted. Explore other trips going your way.</p>
        ) : blockReason ? (
          <p className={`${ui.card} p-3 text-xs text-[#9CA3AF]`}>{blockReason}</p>
        ) : (
          <div className="space-y-2">
            <label className={ui.label}>Intro for the host
              <textarea rows={3} maxLength={300} value={introNote} onChange={(event) => onIntroChange(event.target.value)} className={`${ui.textarea} mt-1`} />
            </label>
            <button type="button" disabled={Boolean(actionBusy)} onClick={onRequest} className={`${ui.primary} h-12 w-full text-[15px]`}>
              {actionBusy === 'request' ? 'Sending…' : 'Request to join'}
            </button>
            <p className="text-[11px] text-[#8A8A8A]">Meet in public places first and keep your plans in the trip chat.</p>
          </div>
        )
      )}

      {(canCancel || (isMember && !isHost && trip.status !== 'Trip Completed')) && (
        <div className="border-t border-white/[0.07] pt-3">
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

      {!isHost && onReport && (
        <button type="button" onClick={onReport} className="flex w-full items-center justify-center gap-1.5 py-1 text-[11px] font-semibold text-[#8A8A8A] hover:text-rose-300">
          <Flag size={12} />Report this trip
        </button>
      )}
    </div>
  );
}
