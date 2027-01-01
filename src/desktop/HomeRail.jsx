import React, { useEffect, useState } from 'react';
import { MapPin, Plus, ShieldCheck } from 'lucide-react';
import { fetchSuggestedTravelers } from '../connectApi';
import { TRAVELLER_COLUMNS, formatDateRange, formatINR, placeNameOf, seatsLabel, selectTripsWithCostSplit, spotsLeft, todayIST, tripTitleOf } from '../tripUtils';
import { equalShare, estimateTotalOf, formatMoney, groupSizeOf } from '../tripMoney';
import { tripCoverFor } from '../trips/tripCovers';
import { VerifiedBadge } from '../travelUi';

const Face = ({ src, name, size = 'h-10 w-10' }) => (
  <span className={`flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-full bg-cp-raised text-sm font-semibold text-cp-ink`}>
    {src ? <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : String(name || 'C').slice(0, 1).toUpperCase()}
  </span>
);

const Card = ({ title, action = null, children, ...props }) => (
  <section aria-label={title} className="cp-dock-glass rounded-3xl p-4" {...props}>
    <div className="mb-2.5 flex items-center justify-between gap-2">
      <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-cp-ink">{title}</h2>
      {action}
    </div>
    {children}
  </section>
);

const note = 'm-0 text-[13px] text-cp-sub';
const link = 'shrink-0 text-[13px] font-semibold text-cp-link';
const pill = 'cp-hit inline-flex h-8 shrink-0 items-center rounded-full px-3.5 text-[12.5px] font-semibold';

/** Your trips first, then open trips from others until there are three. */
async function loadTrips(supabase, userId, blocked) {
  const today = todayIST();
  const members = await supabase.from('trip_members').select('trip_id,role').eq('user_id', userId).limit(100);
  if (members.error) throw members.error;
  const roles = new Map((members.data || []).map((row) => [row.trip_id, row.role]));
  const [mine, open] = await Promise.all([
    roles.size
      ? selectTripsWithCostSplit((columns) => supabase.from('trips').select(columns).in('id', [...roles.keys()])
        .gte('end_date', today).neq('status', 'Cancelled').order('start_date', { ascending: true }).limit(50))
      : { data: [], error: null },
    selectTripsWithCostSplit((columns) => supabase.from('trips').select(columns).eq('status', 'Planning')
      .gte('start_date', today).order('start_date', { ascending: true }).limit(12))
  ]);
  if (mine.error || open.error) throw mine.error || open.error;
  const own = (mine.data || []).map((trip) => ({ ...trip, mine: roles.get(trip.id) }));
  const others = (open.data || []).filter((trip) => !roles.has(trip.id) && trip.creator_id !== userId && !blocked.has(trip.creator_id));
  return {
    activeCount: own.length,
    list: [...own, ...others.filter((trip) => spotsLeft(trip) > 0)].slice(0, 3),
    hosts: new Map(others.map((trip) => [trip.creator_id, trip]))
  };
}

/** Hosts of open trips first, then suggested travellers (verified ones ahead). */
async function loadPeople(supabase, userId, blocked, hosts) {
  const ids = [...hosts.keys()];
  const [found, suggested] = await Promise.all([
    ids.length ? supabase.from('profiles').select(`${TRAVELLER_COLUMNS},blocked_users`).in('id', ids) : { data: [] },
    fetchSuggestedTravelers(supabase).catch(() => [])
  ]);
  if (found.error) throw found.error;
  const people = new Map();
  (found.data || []).filter((person) => !(person.blocked_users || []).includes(userId)).forEach((person) => {
    people.set(person.id, { ...person, line: `Hosting a trip to ${placeNameOf(hosts.get(person.id).destination)}` });
  });
  [...suggested].sort((first, second) => Number(second.is_verified) - Number(first.is_verified)).forEach((person) => {
    if (!people.has(person.id) && !blocked.has(person.id)) people.set(person.id, { ...person, line: person.city || 'On Caspian Pal' });
  });
  return [...people.values()].slice(0, 5);
}

/** The column beside the desktop feed: who you are, upcoming trips and people to travel with. */
export default function HomeRail({
  supabase, userId, profile, isAdmin = false, blockedKey = '', refreshKey, followStateFor, onToggleFollow,
  onOpenProfileTab, onVerify, onHost, onOpenTrip, onOpenTrips, onOpenProfile, onFindPeople
}) {
  // null while loading; a failed read says so instead of claiming there is nothing.
  const [trips, setTrips] = useState(null);
  const [people, setPeople] = useState(null);

  useEffect(() => {
    let active = true;
    const blocked = new Set(blockedKey.split(',').filter(Boolean));
    void loadTrips(supabase, userId, blocked)
      .then((found) => {
        if (active) setTrips(found);
        return found.hosts;
      })
      .catch(() => { if (active) setTrips('error'); return new Map(); })
      .then((hosts) => loadPeople(supabase, userId, blocked, hosts))
      .then((rows) => { if (active) setPeople(rows); })
      .catch(() => { if (active) setPeople('error'); });
    return () => { active = false; };
  }, [blockedKey, refreshKey, supabase, userId]);

  const name = profile?.full_name || profile?.username || 'Traveller';
  const verified = Boolean(profile?.is_verified);
  const activeCount = trips && trips !== 'error' ? trips.activeCount : null;

  return (
    <aside data-home-rail="" aria-label="Your travel summary" className="cp-home-rail">
      <section aria-label="Your profile" className="cp-dock-glass rounded-3xl p-4" data-rail-me="">
        <button type="button" onClick={onOpenProfileTab} className="flex w-full min-w-0 items-center gap-3 text-left">
          <Face src={profile?.avatar_url} name={name} size="h-12 w-12" />
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-[15px] font-semibold text-cp-ink"><span className="truncate">{name}</span><VerifiedBadge verified={verified} size={15} /></span>
            {profile?.username && <span className="block truncate text-[13px] text-cp-sub">{profile.username}</span>}
          </span>
        </button>
        <p className="m-0 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-cp-sub">
          {(verified || isAdmin) && (
            <span className="flex items-center gap-1 font-semibold text-cp-link" data-rail-status=""><ShieldCheck size={14} aria-hidden />{verified ? 'ID verified' : 'Team admin'}</span>
          )}
          {activeCount !== null && <span data-rail-active="">{activeCount} active trip{activeCount === 1 ? '' : 's'}</span>}
          {profile?.city && <span className="flex items-center gap-1"><MapPin size={13} aria-hidden />{profile.city}</span>}
        </p>
        <button type="button" onClick={onHost} data-rail-host="" className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-[#2563EB] text-[13.5px] font-semibold text-white"><Plus size={16} aria-hidden />Host a trip</button>
        {!verified && !isAdmin && (
          <button type="button" onClick={onVerify} className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-cp-raised text-[13px] font-semibold text-cp-ink"><ShieldCheck size={15} aria-hidden />Verify your ID</button>
        )}
      </section>

      <Card title="Upcoming trips" data-rail-trips="" action={<button type="button" onClick={onOpenTrips} className={link}>See all</button>}>
        {trips === null && <p className={note}>Loading…</p>}
        {trips === 'error' && <p className={note}>Couldn’t load trips.</p>}
        {trips && trips !== 'error' && !trips.list.length && <p className={note}>Post your dates and your trip shows here.</p>}
        {trips && trips !== 'error' && trips.list.map((trip) => {
          const total = estimateTotalOf(trip);
          const price = total ? formatMoney(equalShare(total, groupSizeOf(trip))) : formatINR(trip.budget_per_person);
          const route = [trip.origin_city ? placeNameOf(trip.origin_city) : '', placeNameOf(trip.destination)].filter(Boolean).join(' → ');
          return (
            <article key={trip.id} className="flex gap-3 border-t border-cp-line py-3 first:border-t-0 first:pt-0 last:pb-0" data-rail-trip="">
              <img src={tripCoverFor(trip.destination, trip.origin_city, trip.cover_url)} alt="" loading="lazy" decoding="async" className="h-[76px] w-[76px] shrink-0 rounded-2xl object-cover" />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[14px] font-semibold text-cp-ink">{tripTitleOf(trip)}</p>
                <p className="m-0 mt-1 flex min-w-0"><span className="truncate rounded-full bg-[#2563EB]/[0.12] px-2 py-0.5 text-[11.5px] font-semibold text-cp-link" data-rail-route="">{route}</span></p>
                <p className="m-0 mt-1 truncate text-[12px] tabular-nums text-cp-sub">{formatDateRange(trip)}</p>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <p className="m-0 min-w-0 truncate text-[12px] tabular-nums text-cp-sub"><b className="text-[13.5px] text-cp-ink">{price}</b> / person · {seatsLabel(trip)}</p>
                  <button type="button" onClick={() => onOpenTrip(trip.id)} aria-label={`${trip.mine ? 'View' : 'Join'} trip: ${tripTitleOf(trip)}`} className={`${pill} ${trip.mine ? 'bg-cp-raised text-cp-ink' : 'bg-[#2563EB] text-white'}`}>{trip.mine ? 'View' : 'Join'}</button>
                </div>
              </div>
            </article>
          );
        })}
      </Card>

      <Card title="Travellers and trip hosts" data-rail-people="" action={<button type="button" onClick={onFindPeople} className={link}>Find people</button>}>
        {people === null && <p className={note}>Loading…</p>}
        {people === 'error' && <p className={note}>Couldn’t load travellers.</p>}
        {Array.isArray(people) && !people.length && <p className={note}>Invite a friend, or search for someone by name or city.</p>}
        {Array.isArray(people) && people.map((person) => {
          const state = followStateFor(person.id);
          return (
            <div key={person.id} className="flex min-w-0 items-center gap-2.5 py-1.5" data-rail-person="">
              <button type="button" onClick={() => onOpenProfile(person.id)} aria-label={`View ${person.username}'s profile`} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                <Face src={person.avatar_url} name={person.username} size="h-9 w-9" />
                <span className="min-w-0">
                  <span className="flex items-center gap-1 text-[14px] font-semibold text-cp-ink"><span className="truncate">{person.username}</span><VerifiedBadge verified={Boolean(person.is_verified)} size={13} /></span>
                  <span className="block truncate text-[12px] text-cp-sub">{person.line}</span>
                </span>
              </button>
              <button type="button" onClick={() => onToggleFollow(person.id)} className={`${pill} ${state === 'follow' ? 'bg-[#2563EB] text-white' : 'bg-cp-raised text-cp-ink'}`}>
                {state === 'following' ? 'Following' : state === 'requested' ? 'Requested' : 'Follow'}
              </button>
            </div>
          );
        })}
      </Card>
    </aside>
  );
}
