// Upcoming trips from the live database, for signed-out visitors. Only what
// caspian_public_open_trips() returns: never a surname, id, contact detail or member.
import React from 'react';
import { ArrowRight, BadgeCheck } from 'lucide-react';

const day = (value, year) => new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
const dates = (trip) => (!trip.end_date || trip.end_date === trip.start_date ? day(trip.start_date, true) : `${day(trip.start_date)} to ${day(trip.end_date, true)}`);

export default function LiveTrips({ trips }) {
  return (
    <div className="mt-10" data-site-live="">
      <h3 className="cp-display m-0 text-[24px] font-bold leading-tight text-[#090D16]">Live trips hosted by verified travellers</h3>
      <ul role="list" className="m-0 mt-4 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {trips.map((trip) => {
          const left = Math.max(trip.seats_total - trip.seats_filled, 0);
          return (
            <li key={trip.trip_code}>
              <div data-tilt="4" className="flex h-full flex-col overflow-hidden rounded-3xl border border-black/[0.07] bg-white shadow-[0_24px_40px_-28px_rgba(15,23,42,0.35)]" data-site-trip="">
                {trip.cover_photo && <img src={trip.cover_photo} alt="" width="400" height="200" loading="lazy" decoding="async" className="h-36 w-full object-cover" />}
                <div className="flex flex-1 flex-col p-5">
                  <p className="m-0 mb-3 self-start rounded-full bg-[#FEF3C7] px-3 py-1 text-[12px] font-bold leading-snug text-[#92400E]" data-site-badge="">
                    LIVE TRIP · Verified Host · {left} seat{left === 1 ? '' : 's'} left{trip.budget_per_person ? ` · ₹${trip.budget_per_person.toLocaleString('en-IN')}/person` : ''}
                  </p>
                  <p className="cp-display m-0 text-[20px] font-bold leading-snug text-[#060911]">{trip.origin ? `${trip.origin} → ${trip.destination}` : trip.destination}</p>
                  {trip.title && <p className="m-0 mt-1 break-words text-[14px] text-[#5B616D]">{trip.title}</p>}
                  <p className="m-0 mt-3 text-[14.5px] font-semibold text-[#15181D]">{dates(trip)}</p>
                  <p className="m-0 mt-3 flex items-center gap-1.5 text-[13.5px] font-semibold text-[#2563EB]">
                    <BadgeCheck size={16} aria-hidden />Hosted by {trip.host_first_name || 'a verified traveller'} · ID verified
                  </p>
                  <a href={`/t/${encodeURIComponent(trip.trip_code)}`} className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-5 text-[14.5px] font-semibold text-white hover:bg-[#1D4ED8]">
                    View and join trip <ArrowRight size={16} aria-hidden />
                  </a>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
