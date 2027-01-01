// The top of Discover on laptops: open trips and destinations, ahead of the travel moments grid.
import React, { useEffect, useState } from 'react';
import { findTrips } from './travelPartners';
import { formatDateRange, perPersonLabel, placeNameOf, seatsLabel, tripTitleOf } from '../tripUtils';
import { tripCoverFor } from '../trips/tripCovers';

const head = 'flex items-baseline justify-between gap-3 pb-2.5';
const title = 'm-0 text-xl font-bold tracking-[-0.015em] text-cp-ink';
const more = 'text-[13px] font-semibold text-cp-link';

export default function DiscoverEditorial({ supabase, hidden, places, onOpenTrip, onOpenPlace, onAllTrips, onAllPlaces, onCreateTrip }) {
  const [trips, setTrips] = useState(null);
  useEffect(() => {
    let active = true;
    void findTrips(supabase).then((found) => { if (active) setTrips(found.error ? [] : found.trips); });
    return () => { active = false; };
  }, [supabase]);
  const shown = (trips || []).filter((trip) => !hidden.has(trip.creator_id)).slice(0, 4);
  // One or two trips get a large card each; more get a lead card beside a short list.
  const large = shown.length < 3 ? shown : shown.slice(0, 1);
  const rest = shown.slice(large.length);

  return (
    <div className="px-4 pt-4" data-discover-editorial="">
      <section aria-label="Open trips">
        <div className={head}><h2 className={title}>Open trips</h2><button type="button" onClick={onAllTrips} className={more}>See all</button></div>
        {trips && !shown.length && (
          <p className="m-0 rounded-2xl bg-cp-raised p-5 text-sm text-cp-sub">No open trips right now. <button type="button" onClick={onCreateTrip} className={more}>Host one</button></p>
        )}
        {shown.length > 0 && (
          <div className="grid gap-3" style={{ gridTemplateColumns: rest.length ? 'minmax(0,1.5fr) minmax(0,1fr)' : `repeat(${large.length}, minmax(0,1fr))` }}>
            {large.map((trip) => (
              <button key={trip.id} type="button" onClick={() => onOpenTrip(trip)} className="cp-keep-dark relative h-[300px] min-w-0 overflow-hidden rounded-3xl bg-zinc-900 text-left text-white">
              <img src={tripCoverFor(trip.destination, trip.origin_city, trip.cover_url)} alt="" className="absolute inset-0 h-full w-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 block bg-[linear-gradient(to_top,rgba(0,0,0,0.82),rgba(0,0,0,0))] p-5 pt-16">
                <span className="block truncate text-2xl font-bold tracking-[-0.02em]">{tripTitleOf(trip)}</span>
                <span className="block truncate text-sm tabular-nums text-white/85">{placeNameOf(trip.destination)} · {formatDateRange(trip)}</span>
                <span className="block truncate text-sm tabular-nums text-white/85">{perPersonLabel(trip.budget_per_person)} · {seatsLabel(trip)}</span>
              </span>
            </button>
            ))}
            {rest.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {rest.map((trip) => (
                  <li key={trip.id} className="min-h-0 flex-1">
                    <button type="button" onClick={() => onOpenTrip(trip)} className="flex h-full w-full min-w-0 items-center gap-3 rounded-2xl bg-cp-raised p-2.5 text-left">
                      <img src={tripCoverFor(trip.destination, trip.origin_city, trip.cover_url)} alt="" className="h-[76px] w-[76px] shrink-0 rounded-xl object-cover" />
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-semibold text-cp-ink">{tripTitleOf(trip)}</span>
                        <span className="block truncate text-[13px] tabular-nums text-cp-sub">{placeNameOf(trip.destination)} · {formatDateRange(trip)}</span>
                        <span className="block truncate text-[13px] tabular-nums text-cp-sub">{perPersonLabel(trip.budget_per_person)} · {seatsLabel(trip)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
      <section aria-label="Destinations" className="pt-6">
        <div className={head}><h2 className={title}>Destinations</h2><button type="button" onClick={onAllPlaces} className={more}>See all</button></div>
        <div className="grid grid-cols-4 gap-2.5 min-[1440px]:grid-cols-6">
          {places.slice(0, 6).map((place, index) => (
            <button key={place.name} type="button" onClick={() => onOpenPlace(place.name)} className={`cp-keep-dark relative aspect-[4/3] min-w-0 overflow-hidden rounded-2xl bg-zinc-900 text-left text-white ${index > 3 ? 'hidden min-[1440px]:block' : ''}`}>
              <img src={tripCoverFor(place.name)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 block truncate bg-[linear-gradient(to_top,rgba(0,0,0,0.8),rgba(0,0,0,0))] px-3 pb-2 pt-8 text-sm font-semibold">{placeNameOf(place.name) || place.name}</span>
            </button>
          ))}
        </div>
      </section>
      <h2 className={`${title} pt-6`}>Travel moments</h2>
    </div>
  );
}
