// "Trips leaving soon" on the website: real open trips from caspian_public_open_trips()
// (supabase/migrations/20261231244000_public_open_trips.sql), which returns no host names, photos
// or trip titles. One plain request with the public key, so the website doesn't load the app's
// Supabase client or touch a saved sign-in. Each trip is drawn as a ticket with its landmark cover.
import { useEffect, useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { getDestinationCoverUrl } from '../data/destinationCovers.js';
import { formatDateRange, formatINR, tripLengthDays } from '../tripUtils.js';
import { fetchOpenTrips } from './publicTrips.js';

// relative: the visually hidden "Dates" label is positioned absolutely, and in the sideways ticket
// scroller on a phone it must stay inside the ticket, or it widens the whole page.
function Ticket({ trip, AppLink }) {
  const dates = formatDateRange(trip);
  const days = tripLengthDays(trip);
  const seats = `${trip.seats} ${trip.seats === 1 ? 'seat' : 'seats'} left`;
  return (
    <li className="w-[82%] shrink-0 snap-start sm:w-auto" data-site-trip="">
      <AppLink
        label={`${trip.place}, ${dates}, ${seats}. Open the app to ask to join.`}
        className="group relative flex h-full flex-col rounded-[22px] border border-[#DCE3EE] bg-white transition-[border-color,box-shadow] duration-200 hover:border-[#B9C6DA] hover:shadow-[0_18px_40px_-28px_rgba(11,18,32,0.45)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
      >
        <img
          src={getDestinationCoverUrl(trip.destination, trip.origin)}
          alt=""
          width="800"
          height="500"
          loading="lazy"
          decoding="async"
          className="aspect-[16/10] w-full rounded-t-[21px] bg-[#E6ECF5] object-cover"
        />
        <div className="flex items-start justify-between gap-3 px-5 pb-4 pt-4">
          <div className="min-w-0">
            <h3 className="m-0 truncate text-[21px] font-extrabold leading-tight tracking-[-0.02em] text-[#0B1220]" data-site-trip-place="">{trip.place}</h3>
            <p className="m-0 mt-1 truncate text-[14px] text-[#526071]">
              {tripPlaceLine(trip)}
            </p>
          </div>
          {trip.join && <span className="mt-1 shrink-0 rounded-full bg-[#EEF3FF] px-2.5 py-1 text-[12px] font-semibold text-[#1D4ED8]">{trip.join}</span>}
        </div>
        <div aria-hidden className="cp-ticket-perf" />
        <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3 px-5 pb-5 pt-4">
          <div className="col-span-2 flex items-baseline justify-between gap-3">
            <dt className="sr-only">Dates</dt>
            <dd className="m-0 text-[16px] font-bold tabular-nums text-[#0B1220]">{dates}</dd>
            <dd className="m-0 shrink-0 text-[13px] text-[#526071]">{days} {days === 1 ? 'day' : 'days'}</dd>
          </div>
          <div>
            <dt className="text-[12.5px] text-[#526071]">Seats left</dt>
            <dd className="m-0 mt-0.5 text-[16px] font-bold tabular-nums text-[#0B1220]" data-site-trip-seats="">{trip.seats}</dd>
          </div>
          <div>
            <dt className="text-[12.5px] text-[#526071]">Per person</dt>
            <dd className="m-0 mt-0.5 text-[16px] font-bold tabular-nums text-[#0B1220]">{trip.price ? formatINR(trip.price) : 'Not set yet'}</dd>
          </div>
        </dl>
        {trip.verified && (
          <p className="m-0 -mt-1 flex items-center gap-1.5 px-5 pb-5 text-[13px] font-semibold text-[#1D4ED8]" data-site-trip-verified="">
            <BadgeCheck size={16} strokeWidth={2.2} aria-hidden /> ID-verified host
          </p>
        )}
      </AppLink>
    </li>
  );
}

// 'Himachal Pradesh, from Delhi', 'From Mumbai' or 'Uttarakhand'.
const tripPlaceLine = (trip) => {
  const line = [trip.region, trip.origin && `from ${trip.origin}`].filter(Boolean).join(', ') || 'India';
  return line.charAt(0).toUpperCase() + line.slice(1);
};

function TicketSkeleton() {
  return (
    <li aria-hidden className="w-[82%] shrink-0 snap-start overflow-hidden rounded-[22px] border border-[#DCE3EE] bg-white sm:w-auto">
      <div className="aspect-[16/10] w-full animate-pulse bg-[#E6ECF5] motion-reduce:animate-none" />
      <div className="space-y-2.5 px-5 py-5">
        <div className="h-5 w-2/5 rounded-full bg-[#E6ECF5]" />
        <div className="h-3.5 w-3/5 rounded-full bg-[#EEF2F8]" />
        <div className="h-3.5 w-1/2 rounded-full bg-[#EEF2F8]" />
      </div>
    </li>
  );
}

export default function OpenTrips({ AppLink }) {
  const [state, setState] = useState({ status: 'loading', trips: [], total: 0 });

  useEffect(() => {
    const controller = new AbortController();
    fetchOpenTrips(controller.signal)
      .then(({ trips, total }) => setState({ status: trips.length ? 'ready' : 'empty', trips, total }))
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.warn('Open trips could not load:', error?.message || error);
        setState({ status: 'error', trips: [], total: 0 });
      });
    return () => controller.abort();
  }, []);

  const { status, trips, total } = state;
  return (
    <section id="trips" aria-labelledby="cp-site-trips" className="scroll-mt-20 bg-[#F2F5FA] py-20 sm:py-24" data-site-trips={status}>
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl">
            <h2 id="cp-site-trips" className="m-0 text-[34px] font-extrabold leading-[1.05] tracking-[-0.03em] text-[#0B1220] sm:text-[44px]">Trips leaving soon</h2>
            <p className="m-0 mt-3 text-[16.5px] leading-relaxed text-[#526071]">Open trips on Caspian Pal right now. Hosts’ names and photos stay inside the app.</p>
          </div>
          {status === 'ready' && (
            <p className="m-0 shrink-0 text-[15px] font-semibold text-[#0B1220]" data-site-trips-total="">
              {total} open {total === 1 ? 'trip' : 'trips'}
            </p>
          )}
        </div>

        {status === 'loading' && (
          <ul aria-busy="true" aria-label="Loading open trips" className="-mx-5 mt-10 flex list-none snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
            <TicketSkeleton /><TicketSkeleton /><TicketSkeleton />
          </ul>
        )}

        {status === 'ready' && (
          <>
            <ul className="-mx-5 mt-10 flex list-none snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3 [&::-webkit-scrollbar]:hidden" data-site-trip-list="">
              {trips.map((trip) => <Ticket key={`${trip.destination}-${trip.start_date}-${trip.seats}-${trip.price}`} trip={trip} AppLink={AppLink} />)}
            </ul>
            <AppLink className="mt-8 inline-flex h-12 items-center rounded-full bg-[#0B1220] px-6 text-[15px] font-semibold text-white transition-colors hover:bg-[#1B2436]">
              {total > trips.length ? `See all ${total} trips in the app` : 'See them in the app'}
            </AppLink>
          </>
        )}

        {(status === 'empty' || status === 'error') && (
          <div className="mt-10 rounded-[22px] border border-dashed border-[#B9C6DA] bg-white px-6 py-10 sm:px-10" data-site-trips-message="">
            <p className="m-0 text-[19px] font-bold text-[#0B1220]">
              {status === 'empty' ? 'No trips are open right now.' : 'Open trips couldn’t load here.'}
            </p>
            <p className="m-0 mt-2 max-w-md text-[15.5px] leading-relaxed text-[#526071]">
              {status === 'empty' ? 'Post the first one: pick a place and dates, and travellers can ask to join.' : 'They’re all in the app. Open it to search by place and dates.'}
            </p>
            <AppLink className="mt-6 inline-flex h-12 items-center rounded-full bg-[#2563EB] px-6 text-[15px] font-semibold text-white transition-colors hover:bg-[#1D4ED8]">
              {status === 'empty' ? 'Post a trip' : 'Open web app'}
            </AppLink>
          </div>
        )}
      </div>
    </section>
  );
}
