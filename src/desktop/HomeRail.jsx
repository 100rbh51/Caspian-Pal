import React, { useEffect, useState } from 'react';
import { MapPin, ShieldCheck } from 'lucide-react';
import { fetchSuggestedTravelers } from '../connectApi';
import { formatDateRange, todayIST, tripTitleOf } from '../tripUtils';
import { VerifiedBadge } from '../travelUi';

const Face = ({ src, name, size = 'h-10 w-10' }) => (
  <span className={`flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-full bg-cp-raised text-sm font-semibold text-cp-ink`}>
    {src ? <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : String(name || 'C').slice(0, 1).toUpperCase()}
  </span>
);

const Card = ({ title, action = null, children, ...props }) => (
  <section aria-label={title} className="rounded-2xl border border-cp-line p-4" {...props}>
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-cp-ink">{title}</h2>
      {action}
    </div>
    {children}
  </section>
);

/** The column beside the desktop feed: who you are, your next trips and verified travellers. */
export default function HomeRail({ supabase, userId, profile, refreshKey, onOpenProfileTab, onVerify, onOpenTrip, onOpenTrips, onOpenProfile, onFindPeople }) {
  // null while loading; a failed read says so instead of claiming there is nothing.
  const [trips, setTrips] = useState(null);
  const [people, setPeople] = useState(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const members = await supabase.from('trip_members').select('trip_id').eq('user_id', userId).limit(100);
      if (members.error) throw members.error;
      const ids = (members.data || []).map((row) => row.trip_id);
      if (!ids.length) return [];
      const found = await supabase.from('trips').select('id,destination,origin_city,start_date,end_date,status')
        .in('id', ids).gte('end_date', todayIST()).neq('status', 'Cancelled').order('start_date', { ascending: true }).limit(3);
      if (found.error) throw found.error;
      return found.data || [];
    };
    void load().then((rows) => { if (active) setTrips(rows); }).catch(() => { if (active) setTrips('error'); });
    return () => { active = false; };
  }, [refreshKey, supabase, userId]);

  useEffect(() => {
    let active = true;
    void fetchSuggestedTravelers(supabase)
      .then((rows) => { if (active) setPeople(rows.filter((person) => person.is_verified).slice(0, 5)); })
      .catch(() => { if (active) setPeople('error'); });
    return () => { active = false; };
  }, [refreshKey, supabase, userId]);

  const name = profile?.full_name || profile?.username || 'Traveller';
  const link = 'shrink-0 text-[13px] font-semibold text-cp-link';

  return (
    <aside data-home-rail="" aria-label="Your travel summary" className="cp-home-rail">
      <section aria-label="Your profile" className="rounded-2xl border border-cp-line p-4">
        <button type="button" onClick={onOpenProfileTab} className="flex w-full min-w-0 items-center gap-3 text-left">
          <Face src={profile?.avatar_url} name={name} size="h-12 w-12" />
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-[15px] font-semibold text-cp-ink"><span className="truncate">{name}</span><VerifiedBadge verified={Boolean(profile?.is_verified)} size={15} /></span>
            {profile?.username && <span className="block truncate text-[13px] text-cp-sub">{profile.username}</span>}
          </span>
        </button>
        {profile?.city && <p className="m-0 mt-2.5 flex items-center gap-1.5 text-[13px] text-cp-sub"><MapPin size={14} aria-hidden />{profile.city}</p>}
        {!profile?.is_verified && (
          <button type="button" onClick={onVerify} className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-cp-raised text-[13px] font-semibold text-cp-ink"><ShieldCheck size={15} aria-hidden />Verify your ID</button>
        )}
      </section>

      <Card title="Upcoming trips" data-rail-trips="" action={<button type="button" onClick={onOpenTrips} className={link}>See all</button>}>
        {trips === null && <p className="m-0 text-[13px] text-cp-sub">Loading…</p>}
        {trips === 'error' && <p className="m-0 text-[13px] text-cp-sub">Couldn’t load your trips.</p>}
        {Array.isArray(trips) && !trips.length && <p className="m-0 text-[13px] text-cp-sub">No trips coming up. Join or host one.</p>}
        {Array.isArray(trips) && trips.map((trip) => (
          <button key={trip.id} type="button" onClick={() => onOpenTrip(trip.id)} className="-mx-2 block w-[calc(100%+1rem)] rounded-xl px-2 py-2 text-left hover:bg-white/[0.05]">
            <span className="block truncate text-[14px] font-semibold text-cp-ink">{tripTitleOf(trip)}</span>
            <span className="block truncate text-[12.5px] tabular-nums text-cp-sub">{trip.destination} · {formatDateRange(trip)}</span>
          </button>
        ))}
      </Card>

      <Card title="Verified travellers" data-rail-people="" action={<button type="button" onClick={onFindPeople} className={link}>Find people</button>}>
        {people === null && <p className="m-0 text-[13px] text-cp-sub">Loading…</p>}
        {people === 'error' && <p className="m-0 text-[13px] text-cp-sub">Couldn’t load travellers.</p>}
        {Array.isArray(people) && !people.length && <p className="m-0 text-[13px] text-cp-sub">No new verified travellers to show yet.</p>}
        {Array.isArray(people) && people.map((person) => (
          <button key={person.id} type="button" onClick={() => onOpenProfile(person.id)} className="-mx-2 flex w-[calc(100%+1rem)] min-w-0 items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-white/[0.05]">
            <Face src={person.avatar_url} name={person.username} size="h-9 w-9" />
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-[14px] font-semibold text-cp-ink"><span className="truncate">{person.username}</span><VerifiedBadge verified size={13} /></span>
              {person.city && <span className="block truncate text-[12.5px] text-cp-sub">{person.city}</span>}
            </span>
          </button>
        ))}
      </Card>
    </aside>
  );
}
