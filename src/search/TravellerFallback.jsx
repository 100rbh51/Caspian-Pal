// When no verified traveller matches: open trips to the place (or elsewhere) and other members.
import React, { useEffect, useState } from 'react';
import { TravellerAvatar, VerifiedBadge } from '../travelUi';
import { FollowButton } from '../TravelerCards';
import { followStateFor } from '../followActions';
import { placeNameOf } from '../tripUtils';
import TripRow from './TripRow';
import { findTrips } from './travelPartners';

const title = 'm-0 px-4 pb-1 pt-5 text-[15px] font-semibold text-cp-ink';

export default function TravellerFallback({
  supabase, destination, viewerId, hidden, followingUserIds, pendingFollowUserIds, followBusyIds,
  onToggleFollow, onOpenProfile, onOpenTrip, onCreateTrip
}) {
  const [data, setData] = useState(null);
  const where = destination ? placeNameOf(destination) : '';
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      let found = await findTrips(supabase, { destination });
      const matched = Boolean(destination) && found.trips.length > 0;
      if (destination && !matched) found = await findTrips(supabase);
      const { data: members } = await supabase.from('profiles').select('id,username,full_name,avatar_url,is_verified').limit(30);
      // Hosts of the trips shown come first.
      const hosts = [...found.hosts.values()];
      const seen = new Set();
      const people = [...hosts, ...(members || [])].filter((person) => person.username && !seen.has(person.id) && seen.add(person.id));
      if (active) setData({ trips: found.trips, people, matched });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [destination, supabase]);

  if (!data) return null;
  const trips = data.trips.filter((trip) => !hidden.has(trip.creator_id)).slice(0, 4);
  const people = data.people.filter((person) => person.id !== viewerId && !hidden.has(person.id)).slice(0, 8);

  return (
    <div data-traveller-fallback="">
      <p className="m-0 px-4 pt-4 text-[13px] text-cp-sub">
        {where ? `No ID verified traveller has a trip to ${where} on these dates yet.` : 'No ID verified traveller has an upcoming trip yet.'}
        {typeof onCreateTrip === 'function' && <button type="button" onClick={onCreateTrip} className="ml-1.5 font-semibold text-cp-link">Plan a trip</button>}
      </p>
      {trips.length > 0 && (
        <section aria-label="Open trips">
          <h2 className={title}>{data.matched ? `Open trips to ${where}` : 'Open trips you can look at'}</h2>
          <ul className="m-0 list-none p-0">{trips.map((trip) => <TripRow key={trip.id} trip={trip} onOpen={(item) => onOpenTrip(item.id)} />)}</ul>
        </section>
      )}
      {people.length > 0 && (
        <section aria-label="Members">
          <h2 className={title}>Members on Caspian Pal</h2>
          <ul className="m-0 list-none p-0">
            {people.map((person) => (
              <li key={person.id} className="flex min-w-0 items-center gap-3 px-4 py-2.5">
                <button type="button" onClick={() => onOpenProfile(person.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <TravellerAvatar profile={person} size="h-11 w-11" className="text-sm" />
                  <span className="min-w-0">
                    <span className="flex min-w-0 items-center gap-1 text-sm font-semibold text-cp-ink"><span className="truncate">{person.full_name || person.username}</span><VerifiedBadge verified={person.is_verified} size={13} /></span>
                    <span className="block truncate text-xs text-cp-sub">{person.username}</span>
                  </span>
                </button>
                <FollowButton state={followStateFor(person.id, followingUserIds, pendingFollowUserIds)} busy={followBusyIds.has(person.id)} username={person.username} onClick={() => void onToggleFollow(person.id)} className="w-[6.5rem] shrink-0" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
