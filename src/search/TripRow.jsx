import React from 'react';
import { MapPin } from 'lucide-react';
import { TravellerAvatar, VerifiedBadge } from '../travelUi';
import { formatDateRange, perPersonLabel, placeNameOf, seatsLabel, spotsLeft, tripTitleOf } from '../tripUtils';
import { tripCoverFor } from '../trips/tripCovers';

const STATUS_TEXT = { 'Companions Locked': 'Group set', 'Trip Completed': 'Completed' };

// A trip in Search results and in the Trips and Travellers sections: its name, then place and
// dates, then price per person and open seats, then the host. The trip ID never stands in for the
// name, and a number is never shown as one.
export default function TripRow({ trip, onOpen }) {
  const left = spotsLeft(trip);
  const open = trip.status === 'Planning';
  const place = placeNameOf(trip.destination);
  const from = trip.origin_city ? placeNameOf(trip.origin_city) : '';
  return (
    <li>
      <button type="button" onClick={() => onOpen(trip)} data-trip-row="" className="flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left transition active:scale-[0.98] active:bg-white/[0.04]">
        <img src={tripCoverFor(trip.destination, trip.origin_city, trip.cover_url)} alt="" loading="lazy" decoding="async" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-bold leading-snug tracking-[-0.01em] text-cp-ink">{tripTitleOf(trip)}</span>
          <span className="flex min-w-0 items-center gap-1 text-[13px] tabular-nums text-cp-sub">
            <MapPin size={12} aria-hidden className="shrink-0" />
            <span className="truncate">{[from ? `${place} from ${from}` : place, formatDateRange(trip)].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="mt-0.5 block truncate text-[13px] tabular-nums text-cp-sub">
            <span className="font-semibold text-cp-ink">{perPersonLabel(trip.budget_per_person)}</span>
            {' · '}
            {open
              ? <span data-trip-seats="" className={left ? 'text-emerald-300' : ''}>{seatsLabel(trip)}</span>
              : <span>{STATUS_TEXT[trip.status] || trip.status}</span>}
          </span>
          <span className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs text-cp-sub">
            <TravellerAvatar profile={{ avatar_url: trip.host_avatar_url, username: trip.host_username }} size="h-5 w-5" className="text-[9px]" />
            <span className="truncate">Hosted by {trip.host_username || 'member'}</span>
            <VerifiedBadge verified={trip.host_is_verified} size={11} />
          </span>
        </span>
      </button>
    </li>
  );
}
