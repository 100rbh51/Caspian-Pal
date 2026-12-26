import React from 'react';
import { MapPin } from 'lucide-react';
import { StatusPill, TravellerAvatar, VerifiedBadge } from '../travelUi';
import { formatDateRange, formatINR, seatsLabel, spotsLeft, tripTitleOf } from '../tripUtils';
import { tripCoverFor } from '../trips/tripCovers';

// A trip in Search results and in the Trips and Travellers sections: its name, place, dates,
// price per person, open seats and host. The trip ID never stands in for the name.
export default function TripRow({ trip, onOpen }) {
  const left = spotsLeft(trip);
  const open = trip.status === 'Planning';
  return (
    <li>
      <button type="button" onClick={() => onOpen(trip)} className="flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left transition-colors active:bg-white/[0.04]">
        <img src={tripCoverFor(trip.destination)} alt="" loading="lazy" decoding="async" className="mt-0.5 h-12 w-12 shrink-0 rounded-xl object-cover" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-white">{tripTitleOf(trip)}</span>
          <span className="flex min-w-0 items-center gap-1 text-xs text-cp-sub">
            <MapPin size={12} aria-hidden className="shrink-0" />
            <span className="truncate">{trip.origin_city ? `${trip.destination} · from ${trip.origin_city}` : trip.destination}</span>
          </span>
          <span className="mt-0.5 block truncate text-xs tabular-nums text-cp-faint">{formatDateRange(trip)} · {formatINR(trip.budget_per_person)} per person</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusPill tone={open ? 'accent' : 'soft'}>{trip.status}</StatusPill>
            {open && <StatusPill tone={left ? 'good' : 'neutral'}>{seatsLabel(trip)}</StatusPill>}
          </span>
          <span className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[11px] text-cp-sub">
            <TravellerAvatar profile={{ avatar_url: trip.host_avatar_url, username: trip.host_username }} size="h-5 w-5" className="text-[9px]" />
            <span className="truncate">Hosted by {trip.host_username || 'member'}</span>
            <VerifiedBadge verified={trip.host_is_verified} size={11} />
          </span>
        </span>
      </button>
    </li>
  );
}
