// What a trip link (caspianpal.me/t/<code>) shows first: the trip's public facts from
// get_shared_trip_preview, with "Join on Caspian Pal". Signed out, joining signs you in and then
// opens the trip; signed in, it opens the trip, where you ask to join.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, CalendarDays, MapPin, Route, Users, X } from 'lucide-react';
import { fetchTripPreview } from './tripLink';
import { useBackLayer } from './backStack';
import { formatDateRange, perPersonLabel, placeNameOf } from './tripUtils';
import { VerifiedBadge } from './travelUi';
import { tripCoverFor } from './trips/tripCovers';

const primary = 'flex h-14 w-full items-center justify-center rounded-2xl bg-[#2563EB] text-base font-bold text-white transition-[transform,background-color] duration-150 hover:bg-[#1D4ED8] active:scale-[0.98] disabled:opacity-60';
const quiet = 'flex h-11 w-full items-center justify-center rounded-full text-sm font-semibold text-cp-sub transition-colors duration-150 hover:text-cp-ink';

const Fact = ({ icon: Icon, children }) => (
  <p className="m-0 flex items-center gap-2.5 text-[14.5px] text-cp-ink">
    <Icon size={17} strokeWidth={1.9} aria-hidden className="shrink-0 text-cp-link" />
    <span className="min-w-0 truncate">{children}</span>
  </p>
);

export default function TripLinkCard({ supabase, code, signedIn = false, busy = false, onJoin, onClose, onBackToWebsite = null }) {
  // loading, found, closed (not shared or no longer open) or unknown (couldn't check: offline).
  const [state, setState] = useState({ status: 'loading', trip: null });
  // Signed in, it sits over the app: Back closes it.
  useBackLayer(signedIn, onClose);

  useEffect(() => {
    let active = true;
    void fetchTripPreview(supabase, code).then(({ trip, error }) => {
      if (!active) return;
      if (error) console.warn('Trip preview could not load:', error.message);
      setState({ status: error ? 'unknown' : trip ? 'found' : 'closed', trip });
    });
    return () => { active = false; };
  }, [supabase, code]);

  const { status, trip } = state;
  const place = trip ? placeNameOf(trip.destination) : '';
  const title = trip ? trip.title || `Trip to ${place}` : '';
  const seats = trip ? Number(trip.seats_left) || 0 : 0;
  const host = trip?.host_first_name || 'A Caspian Pal traveller';

  return (
    <section aria-labelledby="cp-trip-link-title" data-trip-link-card={status} className="flex h-full min-h-0 flex-col bg-cp-bg text-cp-ink">
      <header className="safe-top-header flex shrink-0 items-center justify-between gap-2 px-3 pb-1">
        {onBackToWebsite ? (
          <a
            href="/"
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              onBackToWebsite();
            }}
            className="inline-flex h-11 items-center gap-1.5 rounded-full px-2 text-[14px] font-semibold text-cp-sub hover:text-cp-ink"
          >
            <ArrowLeft size={17} aria-hidden /> Back to website
          </a>
        ) : <span className="px-2 text-[15px] font-bold">Caspian Pal</span>}
        {signedIn && (
          <button type="button" aria-label="Close" onClick={onClose} className="flex size-11 items-center justify-center rounded-full text-cp-sub hover:text-cp-ink">
            <X size={20} aria-hidden />
          </button>
        )}
      </header>

      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-5 pb-4">
        {status === 'loading' && (
          <div role="status" aria-label="Loading trip">
            <span aria-hidden className="cp-skeleton block aspect-[16/10] w-full rounded-3xl" />
            <span aria-hidden className="cp-skeleton mt-4 block h-7 w-3/4 rounded-lg" />
            <span aria-hidden className="cp-skeleton mt-3 block h-4 w-1/2 rounded-md" />
          </div>
        )}
        {status === 'found' && (
          <article className="mx-auto w-full max-w-md" data-trip-preview="">
            <img src={tripCoverFor(trip.destination, trip.origin || '', trip.cover_photo || '')} alt="" decoding="async" className="aspect-[16/10] w-full rounded-3xl object-cover" />
            <h1 id="cp-trip-link-title" className="m-0 mt-4 text-[24px] font-extrabold leading-tight tracking-tight">{title}</h1>
            <p className="m-0 mt-1.5 flex items-center gap-1 text-[14px] text-cp-sub">
              Hosted by <span className="font-semibold text-cp-ink">{host}</span>
              <VerifiedBadge verified={trip.host_verified} size={15} />
            </p>
            <div className="mt-4 space-y-2.5 rounded-2xl border border-white/[0.08] bg-cp-card p-4">
              <Fact icon={MapPin}>{trip.destination}</Fact>
              {trip.origin && <Fact icon={Route}>From {trip.origin}</Fact>}
              <Fact icon={CalendarDays}>{formatDateRange(trip)}</Fact>
              <Fact icon={Users}>{seats === 0 ? 'No seats left' : `${seats} seat${seats === 1 ? '' : 's'} left`}</Fact>
            </div>
            {trip.budget_per_person > 0 && <p data-trip-preview-price="" className="m-0 mt-4 text-[22px] font-extrabold tabular-nums">{perPersonLabel(trip.budget_per_person)}</p>}
          </article>
        )}
        {(status === 'closed' || status === 'unknown') && (
          <div className="flex h-full flex-col items-center justify-center py-8 text-center">
            <span aria-hidden className="flex size-20 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub"><Route size={32} strokeWidth={1.7} /></span>
            <h1 id="cp-trip-link-title" className="m-0 mt-5 text-[22px] font-extrabold leading-tight">
              {status === 'closed' ? 'This trip link isn’t open' : 'This trip couldn’t load'}
            </h1>
            <p className="m-0 mt-2 max-w-[300px] text-[15px] leading-relaxed text-cp-sub">
              {status === 'closed' ? 'The trip may be full, over or not shared. Open Caspian Pal to find other trips.' : 'Check your connection and open the link again.'}
            </p>
          </div>
        )}
      </div>

      <div className="shrink-0 space-y-1.5 px-5 pb-[max(1rem,var(--cp-safe-bottom))] pt-2">
        {status !== 'closed' ? (
          <button type="button" data-trip-link-join="" disabled={status === 'loading' || busy} onClick={onJoin} className={primary}>
            {busy ? 'Opening…' : 'Join on Caspian Pal'}
          </button>
        ) : (
          <button type="button" data-trip-link-continue="" onClick={onClose} className={primary}>Open Caspian Pal</button>
        )}
        {!signedIn && status !== 'closed' && <button type="button" onClick={onClose} className={quiet}>What is Caspian Pal?</button>}
      </div>
    </section>
  );
}
