import React, { useEffect, useMemo, useState } from 'react';
import { CaspianDateRange } from '../components/CaspianDatePicker';
import { CalendarDays, ChevronDown, MapPin, Plus, Search, ShieldCheck } from 'lucide-react';
import { EmptyState, ListRowSkeleton, SkeletonGroup, TravellerAvatar, VerifiedBadge } from '../travelUi';
import { FollowButton } from '../TravelerCards';
import { followStateFor } from '../followActions';
import { formatDateRange, placeNameOf, seatsLabel, todayIST, tripTitleOf } from '../tripUtils';
import { tripCoverFor } from '../trips/tripCovers';
import { userError } from '../userMessages';
import { compactCount } from '../reels/reelsApi';
import TripRow from './TripRow';
import TravellerFallback from './TravellerFallback';
import { DATE_SLACK_DAYS, findTravelPartners, findTrips } from './travelPartners';

// The one-tap sections at the top of Search: Discover (the photo and Reel grid), Trips, Places and
// Travellers. In Trips and Travellers the search bar takes the destination, and a dates pill below
// it narrows the trips to the traveller's dates.

const LENSES = [
  ['discover', 'Discover'],
  ['trips', 'Trips'],
  ['places', 'Places'],
  ['travellers', 'Travellers']
];

export function LensTabs({ lens, onChange }) {
  return (
    <div role="tablist" aria-label="Search sections" data-search-lenses="" className="-mx-1 -mb-3 mt-1 grid grid-cols-4">
      {LENSES.map(([id, label]) => {
        const on = lens === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(id)}
            className={`relative h-11 min-w-0 px-1 text-sm font-semibold transition-colors duration-150 active:scale-[0.98] ${on ? 'text-cp-ink' : 'text-cp-sub hover:text-cp-ink'}`}
          >
            <span className="block truncate">{label}</span>
            <span aria-hidden className={`absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-cp-ink transition-opacity ${on ? 'opacity-100' : 'opacity-0'}`} />
          </button>
        );
      })}
    </div>
  );
}

const dateInput = 'cp-input cp-search h-10 rounded-full px-3 text-xs';

/**
 * The section's title, a one-line note and a dates pill. The destination is typed in the search
 * bar above; the dates open under the pill. Typing is debounced by the sections that read it.
 */
export function PartnerFinderBar({ value, onChange, title, note }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const today = todayIST();
  const hasDates = Boolean(value.from || value.to);
  const [datesOpen, setDatesOpen] = useState(hasDates);
  const datesLabel = hasDates ? formatDateRange({ start_date: value.from || value.to, end_date: value.to || value.from }) : 'Any dates';
  return (
    <section aria-label={title} data-partner-finder="" className="px-4 pb-2 pt-4">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h2 className="m-0 min-w-0 truncate text-lg font-bold tracking-[-0.01em] text-cp-ink">{title}</h2>
        <button
          type="button"
          aria-expanded={datesOpen}
          aria-label={`Travel dates: ${datesLabel}`}
          onClick={() => setDatesOpen((open) => !open)}
          data-dates-pill=""
          className={`inline-flex h-8 max-w-[60%] shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium tabular-nums transition active:scale-[0.98] cp-hit ${hasDates ? 'bg-cp-ink text-cp-bg' : 'bg-cp-raised text-cp-ink-2'}`}
        >
          <CalendarDays size={14} aria-hidden className="shrink-0" />
          <span className="truncate">{datesLabel}</span>
          <ChevronDown size={14} aria-hidden className={`shrink-0 transition-transform ${datesOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {note && <p className="m-0 mt-0.5 text-[13px] leading-snug text-cp-sub">{note}</p>}
      {datesOpen && (
        <div role="group" aria-label="Travel dates" className="mt-2.5 flex min-w-0 items-center gap-1.5">
          <CaspianDateRange
            from={value.from}
            to={value.to}
            min={today}
            onChange={({ from, to }) => set({ from, to })}
            className={dateInput}
            wrapperClassName="flex min-w-0 flex-1 items-center gap-1.5"
            separator={<span aria-hidden className="shrink-0 text-xs text-cp-faint">to</span>}
            fields={[{ label: 'Travel dates from', placeholder: 'Start' }, { label: 'Travel dates to', placeholder: 'End' }]}
          />
          {hasDates && (
            <button type="button" onClick={() => set({ from: '', to: '' })} className="shrink-0 px-1 text-[13px] font-semibold text-cp-link cp-hit">Any dates</button>
          )}
        </div>
      )}
    </section>
  );
}

// The finder's value, settled for a moment, so each keystroke doesn't start a search.
function useSettled(value, delay = 320) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [delay, value]);
  return settled;
}

// Runs `load` for the settled finder, keeping each answer with the search it answers.
function useFinderResults(load, finder, extraKey = '') {
  const settled = useSettled(finder);
  const key = `${settled.destination.trim().toLowerCase()}|${settled.from}|${settled.to}|${extraKey}`;
  const [state, setState] = useState({ key: '', status: 'loading', items: [], error: '' });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void load(settled).then((result) => {
      if (cancelled) return;
      setState(result.error
        ? { key, status: 'error', items: [], error: userError('Search could not finish.', result.error) }
        : { key, status: 'ready', items: result.items, error: '' });
    });
    return () => { cancelled = true; };
  }, [key, load, retry, settled]);
  const current = state.key === key ? state : { key, status: 'loading', items: [], error: '' };
  return { ...current, retry: () => setRetry((value) => value + 1) };
}

// "manali" reads "Manali" in a heading.
const placeName = (value) => value.trim().replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
const datesPhrase = (finder) => (finder.from || finder.to ? ` around ${formatDateRange({ start_date: finder.from || finder.to, end_date: finder.to || finder.from })}` : '');

function LoadError({ text, onRetry }) {
  return (
    <div role="alert" className="border-b border-cp-line px-4 py-3.5 text-sm text-rose-300">
      {text}
      <button type="button" onClick={onRetry} className="ml-2 font-semibold underline cp-hit">Try again</button>
    </div>
  );
}

/** Open trips with a seat free, soonest first, for the finder's destination and dates. */
export function TripsLens({ supabase, finder, onFinderChange, hidden, onOpenTrip, onCreateTrip }) {
  const load = useMemo(() => async (settled) => {
    const { trips, error } = await findTrips(supabase, { ...settled, joinable: true });
    return { items: trips, error };
  }, [supabase]);
  const result = useFinderResults(load, finder);
  const trips = result.items.filter((trip) => !hidden.has(trip.creator_id));
  const where = placeName(finder.destination);
  return (
    <div className="min-w-0 pb-6" data-search-lens="trips">
      <PartnerFinderBar value={finder} onChange={onFinderChange} title="Find a trip" note="Open trips with a seat free, soonest first." />
      {result.status === 'loading' && <SkeletonGroup label="Finding trips" className="px-4 pt-3"><ListRowSkeleton rows={3} size="h-12 w-12" /></SkeletonGroup>}
      {result.status === 'error' && <LoadError text={result.error} onRetry={result.retry} />}
      {result.status === 'ready' && (trips.length ? (
        <ul className="m-0 list-none divide-y divide-zinc-900 p-0">{trips.map((trip) => <TripRow key={trip.id} trip={trip} onOpen={(row) => onOpenTrip(row.id)} />)}</ul>
      ) : (
        <EmptyState
          icon={Search}
          title={where ? `No open trips to ${where}${datesPhrase(finder)}` : 'No open trips right now'}
          description="Try nearby dates or another destination, or host one yourself."
          actionLabel={typeof onCreateTrip === 'function' ? 'Plan a trip' : ''}
          onAction={onCreateTrip}
          className="py-12"
        />
      ))}
    </div>
  );
}

function PartnerRow({ partner, viewerId, followingUserIds, pendingFollowUserIds, busy, onToggleFollow, onOpenProfile, onOpenTrip }) {
  const { person, trips } = partner;
  const [first] = trips;
  const name = person.full_name || person.username || 'Traveller';
  const more = trips.length - 1;
  return (
    <li className="px-4 py-3" data-partner-row="">
      <div className="flex min-w-0 items-center gap-3">
        <button type="button" onClick={() => onOpenProfile(person.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left transition-transform duration-150 active:scale-[0.98]">
          <TravellerAvatar profile={person} size="h-12 w-12" className="text-sm ring-1 ring-white/10" />
          <span className="min-w-0">
            <span className="flex min-w-0 items-center gap-1 text-sm font-semibold text-cp-ink">
              <span className="truncate">{name}</span>
              <VerifiedBadge verified={person.is_verified} size={13} />
            </span>
            <span className="block truncate text-xs text-cp-sub">{person.username}</span>
          </span>
        </button>
        {person.id !== viewerId && (
          <FollowButton
            state={followStateFor(person.id, followingUserIds, pendingFollowUserIds)}
            busy={busy}
            username={person.username}
            onClick={() => void onToggleFollow(person.id)}
            className="w-[6.5rem] shrink-0"
          />
        )}
      </div>
      <button
        type="button"
        onClick={() => onOpenTrip(first.id)}
        aria-label={`Open trip: ${tripTitleOf(first)}`}
        className="mt-2.5 flex w-full min-w-0 items-center gap-3 rounded-xl bg-cp-raised p-2 pr-3 text-left transition active:scale-[0.98]"
      >
        <img src={tripCoverFor(first.destination, first.origin_city, first.cover_url)} alt="" loading="lazy" decoding="async" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-cp-ink">{tripTitleOf(first)}</span>
          <span className="block truncate text-[13px] tabular-nums text-cp-sub">
            {[placeNameOf(first.destination), formatDateRange(first), first.status === 'Planning' ? seatsLabel(first) : 'Group set'].join(' · ')}
          </span>
        </span>
        {more > 0 && <span className="shrink-0 text-[11px] font-semibold tabular-nums text-cp-faint">+{more} more</span>}
      </button>
    </li>
  );
}

/** ID verified travellers heading to the finder's destination around its dates. */
export function TravellersLens({
  supabase, finder, onFinderChange, viewerId, hidden, followingUserIds, pendingFollowUserIds, followBusyIds,
  onToggleFollow, onOpenProfile, onOpenTrip, onCreateTrip
}) {
  const load = useMemo(() => async (settled) => {
    const { partners, error } = await findTravelPartners(supabase, { ...settled, viewerId });
    return { items: partners, error };
  }, [supabase, viewerId]);
  const result = useFinderResults(load, finder, viewerId);
  const partners = result.items.filter((partner) => !hidden.has(partner.person.id));
  const where = placeName(finder.destination);
  return (
    <div className="min-w-0 pb-6" data-search-lens="travellers">
      <PartnerFinderBar
        value={finder}
        onChange={onFinderChange}
        title="Find travel partner"
        note={`ID verified travellers heading to the same place within ${DATE_SLACK_DAYS} days of your dates.`}
      />
      {result.status === 'loading' && <SkeletonGroup label="Finding travellers" className="px-4 pt-3"><ListRowSkeleton rows={3} /></SkeletonGroup>}
      {result.status === 'error' && <LoadError text={result.error} onRetry={result.retry} />}
      {result.status === 'ready' && (partners.length ? (
        <>
          <p className="m-0 flex items-center gap-1.5 px-4 pt-3 text-xs text-cp-sub">
            <ShieldCheck size={14} aria-hidden className="shrink-0 text-emerald-300" />
            <span className="tabular-nums">{partners.length} ID verified {partners.length === 1 ? 'traveller' : 'travellers'}{where ? ` heading to ${where}` : ' with upcoming trips'}</span>
          </p>
          <ul className="m-0 list-none divide-y divide-zinc-900 p-0">
            {partners.map((partner) => (
              <PartnerRow
                key={partner.person.id}
                partner={partner}
                viewerId={viewerId}
                followingUserIds={followingUserIds}
                pendingFollowUserIds={pendingFollowUserIds}
                busy={followBusyIds.has(partner.person.id)}
                onToggleFollow={onToggleFollow}
                onOpenProfile={onOpenProfile}
                onOpenTrip={onOpenTrip}
              />
            ))}
          </ul>
        </>
      ) : (
        <TravellerFallback
          supabase={supabase}
          destination={finder.destination.trim()}
          viewerId={viewerId}
          hidden={hidden}
          followingUserIds={followingUserIds}
          pendingFollowUserIds={pendingFollowUserIds}
          followBusyIds={followBusyIds}
          onToggleFollow={onToggleFollow}
          onOpenProfile={onOpenProfile}
          onOpenTrip={onOpenTrip}
          onCreateTrip={onCreateTrip}
        />
      ))}
    </div>
  );
}

/** Destinations as photo tiles: trending ones with their counts, popular ones otherwise. */
export function PlacesLens({ destinations, onOpenPlace, onCreateTrip }) {
  return (
    <div className="min-w-0 pb-6" data-search-lens="places">
      <h2 className="m-0 px-4 pb-2.5 pt-4 text-lg font-bold tracking-[-0.01em] text-cp-ink">Trending destinations</h2>
      <ul className="m-0 grid list-none grid-cols-2 gap-2 px-4 py-0">
        {destinations.map((place) => {
          const trips = Number(place.trips) || 0;
          const posts = (Number(place.posts) || 0) + (Number(place.reels) || 0);
          const detail = [trips ? `${compactCount(trips)} ${trips === 1 ? 'trip' : 'trips'}` : '', posts ? `${compactCount(posts)} ${posts === 1 ? 'post' : 'posts'}` : ''].filter(Boolean).join(' · ');
          return (
            <li key={place.name} className="min-w-0">
              <button type="button" onClick={() => onOpenPlace(place.name)} data-place-tile="" className="relative block aspect-[4/3] w-full overflow-hidden rounded-2xl bg-zinc-900 text-left transition-transform duration-150 active:scale-[0.98]">
                <img src={tripCoverFor(place.name)} alt="" loading="lazy" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
                <span aria-hidden className="absolute inset-x-0 bottom-0 h-2/3 bg-[linear-gradient(to_top,rgba(0,0,0,0.78),rgba(0,0,0,0))]" />
                <span className="absolute inset-x-2.5 bottom-2 block min-w-0 text-white">
                  <span className="flex min-w-0 items-center gap-1 text-sm font-semibold leading-5"><MapPin size={13} aria-hidden className="shrink-0" /><span className="truncate">{placeNameOf(place.name) || place.name}</span></span>
                  {detail && <span className="block truncate text-[11px] tabular-nums text-white/80">{detail}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {typeof onCreateTrip === 'function' && (
        <div className="px-4 pt-4">
          <button type="button" onClick={onCreateTrip} className="flex h-11 w-full items-center justify-center gap-1.5 rounded-full bg-cp-raised text-sm font-semibold text-cp-ink transition active:scale-[0.98]">
            <Plus size={16} aria-hidden />Plan a trip somewhere new
          </button>
        </div>
      )}
    </div>
  );
}
