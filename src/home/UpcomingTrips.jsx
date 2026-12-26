import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, MapPin, Users } from 'lucide-react';
import { Skeleton, SkeletonGroup, TravellerAvatar, VerifiedBadge } from '../travelUi';
import { formatDateRange, formatINR, seatsLabel, spotsLeft, todayIST, tripTitleOf } from '../tripUtils';
import { tripCoverFor } from '../trips/tripCovers';
import { useHiddenAuthors } from '../hiddenAuthors';

// "Upcoming trips and companions" near the top of Home: open trips that still have seats, soonest
// first, with trips from ID verified hosts ahead of the rest. Trips you host are left out (you
// can't join your own); trips you already joined say so. Trips from people you blocked never
// arrive (the trips policy), and people you muted are taken out here.

const LIMIT = 10;
const TRIP_FIELDS = 'id,trip_code,creator_id,title,destination,origin_city,start_date,end_date,budget_per_person,max_companions,companions_count,status';
// The last answer per account, so coming back to Home shows the strip at once while it refreshes.
const cache = new Map();

async function loadUpcomingTrips(supabase, userId) {
  const { data, error } = await supabase.from('trips').select(TRIP_FIELDS)
    .eq('status', 'Planning')
    .gte('start_date', todayIST())
    .neq('creator_id', userId)
    .order('start_date', { ascending: true })
    .limit(40);
  if (error) throw error;
  const open = (data || []).filter((trip) => spotsLeft(trip) > 0);
  const hostIds = [...new Set(open.map((trip) => trip.creator_id))];
  const [hosts, mine] = await Promise.all([
    hostIds.length
      ? supabase.from('profiles').select('id,username,full_name,avatar_url,is_verified').in('id', hostIds)
      : { data: [], error: null },
    open.length
      ? supabase.from('trip_members').select('trip_id').eq('user_id', userId).in('trip_id', open.map((trip) => trip.id))
      : { data: [], error: null }
  ]);
  if (hosts.error) throw hosts.error;
  const hostById = new Map((hosts.data || []).map((row) => [row.id, row]));
  const joined = new Set((mine.data || []).map((row) => row.trip_id));
  return open
    .map((trip) => ({ ...trip, host: hostById.get(trip.creator_id) || null, joined: joined.has(trip.id) }))
    .sort((first, second) => (
      Number(second.host?.is_verified === true) - Number(first.host?.is_verified === true)
      || first.start_date.localeCompare(second.start_date)
    ));
}

function UpcomingTripCard({ trip, onOpen }) {
  const title = tripTitleOf(trip);
  const going = (Number(trip.companions_count) || 0) + 1;
  return (
    <button
      type="button"
      onClick={() => onOpen(trip.id)}
      aria-label={`Open trip: ${title}, ${trip.destination}, ${formatDateRange(trip)}, ${seatsLabel(trip)}`}
      data-upcoming-trip=""
      className="block w-full overflow-hidden rounded-2xl bg-cp-card text-left ring-1 ring-white/[0.06] transition-transform duration-150 active:scale-[0.98]"
    >
      <span className="relative block aspect-[16/9] w-full overflow-hidden bg-zinc-900">
        <img src={tripCoverFor(trip.destination)} alt="" loading="lazy" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
        <span className="absolute left-2 top-2 inline-flex h-6 items-center gap-1 rounded-full bg-black/55 px-2 text-[11px] font-semibold tabular-nums text-white backdrop-blur-md">
          <Users size={12} aria-hidden />{seatsLabel(trip)}
        </span>
        <span className="absolute bottom-2 left-2 inline-flex h-6 items-center rounded-full bg-black/55 px-2 text-[11px] font-semibold tabular-nums text-white backdrop-blur-md">
          {formatINR(trip.budget_per_person)}<span className="font-normal text-white/80">/person</span>
        </span>
        {trip.joined && (
          <span className="absolute right-2 top-2 inline-flex h-6 items-center gap-1 rounded-full bg-[#2563EB] px-2 text-[11px] font-semibold text-white">
            <Check size={12} aria-hidden />You're in
          </span>
        )}
      </span>
      <span className="block px-3 pb-3 pt-2.5">
        <span className="block truncate text-sm font-semibold leading-5 tracking-[-0.01em] text-cp-ink">{title}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs leading-4 text-cp-sub">
          <MapPin size={12} aria-hidden className="shrink-0 text-cp-link" /><span className="truncate">{trip.destination}</span>
        </span>
        <span className="mt-1 flex min-w-0 items-center gap-1 text-xs leading-4 tabular-nums text-cp-sub">
          <CalendarDays size={12} aria-hidden className="shrink-0 text-cp-link" />
          <span className="truncate">{formatDateRange(trip)}</span>
        </span>
        <span className="mt-2 flex min-w-0 items-center gap-1.5">
          <TravellerAvatar profile={trip.host} size="h-5 w-5" className="text-[9px]" />
          <span className="min-w-0 truncate text-xs font-medium text-cp-ink-2">{trip.host?.username || 'traveller'}</span>
          <VerifiedBadge verified={trip.host?.is_verified === true} size={12} />
          <span className="ml-auto shrink-0 text-[11px] tabular-nums text-cp-faint">{going} going</span>
        </span>
      </span>
    </button>
  );
}

/**
 * The strip itself. It stays out of the way when there is nothing to show: no open trips, or the
 * trips could not load (the Trips tab says why in that case).
 */
export default function UpcomingTrips({ supabase, userId = '', refreshKey = 0, onOpenTrip, onSeeAll }) {
  const [state, setState] = useState(() => cache.get(userId) || { userId, status: 'loading', trips: [] });
  const { hidden } = useHiddenAuthors();

  useEffect(() => {
    if (!userId || !supabase) return undefined;
    let cancelled = false;
    loadUpcomingTrips(supabase, userId)
      .then((trips) => {
        const next = { userId, status: 'ready', trips };
        cache.set(userId, next);
        if (!cancelled) setState(next);
      })
      .catch((loadError) => {
        console.error('Upcoming trips load error:', loadError);
        if (!cancelled) setState((previous) => (previous.userId === userId && previous.status === 'ready' ? previous : { userId, status: 'error', trips: [] }));
      });
    return () => { cancelled = true; };
  }, [refreshKey, supabase, userId]);

  const current = state.userId === userId ? state : { status: 'loading', trips: [] };
  const trips = useMemo(
    () => current.trips.filter((trip) => !hidden.has(trip.creator_id)).slice(0, LIMIT),
    [current.trips, hidden]
  );
  if (!userId || current.status === 'error' || (current.status === 'ready' && !trips.length)) return null;

  return (
    <section aria-labelledby="home-upcoming-trips" data-home-upcoming="" className="border-b border-cp-line pb-3.5 pt-1">
      <div className="flex items-center justify-between gap-3 px-4 pb-2">
        <h2 id="home-upcoming-trips" className="m-0 min-w-0 truncate text-[15px] font-semibold tracking-[-0.01em] text-cp-ink">Upcoming trips and companions</h2>
        {typeof onSeeAll === 'function' && (
          <button type="button" onClick={onSeeAll} className="shrink-0 text-[13px] font-semibold text-cp-link cp-hit">See all</button>
        )}
      </div>
      {current.status === 'loading' ? (
        <SkeletonGroup label="Loading upcoming trips" className="flex gap-3 overflow-hidden px-4">
          <Skeleton className="h-[12.75rem] w-[11.5rem] shrink-0 rounded-2xl" />
          <Skeleton className="h-[12.75rem] w-[11.5rem] shrink-0 rounded-2xl" />
        </SkeletonGroup>
      ) : (
        <ul className="native-scrollbar-hidden m-0 flex list-none snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 py-0">
          {trips.map((trip) => (
            <li key={trip.id} className="w-[11.5rem] shrink-0 snap-start">
              <UpcomingTripCard trip={trip} onOpen={onOpenTrip} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
