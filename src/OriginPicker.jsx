// Explore's "From" filter: a button showing where trips should start from, and a sheet to choose it.
// The sheet lists Anywhere and Near me, where open trips start from right now, Delhi NCR with every
// state and union territory, cities and travel hubs, and countries abroad. Typing filters all of
// them at once, and places across India (villages, towns, landmarks) join as you type (liveSearch).
// The map search (OpenStreetMap) runs only when asked, as its usage policy requires.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Compass, Globe, Loader2, LocateFixed, Map as MapIcon, MapPin, Search, Type, X } from 'lucide-react';
import { Sheet } from './travelUi';
import { ui } from './travelTheme';
import { useBackLayer } from './backStack';
import { todayIST } from './tripUtils';
import { placeByName, searchPlacesOnline } from './placeSearch';
import { samePlace, useLivePlaces } from './liveSearch';
import PlaceCredit from './components/PlaceCredit';
import { getDevicePosition } from './devicePosition';
import {
  ABROAD_PLACES, COUNTRIES, INDIA_PLACES, KIND_LABEL, REGIONS, choiceKey, countFor, countryChoice, fold, groupChoice,
  groupOrigins, matchScore, namesOf, nearChoice, nearestPlace, onlineChoice, placeChoice, regionChoice, resolveOrigin,
  stateOf, textChoice
} from './originFilter';

const MAX_MATCHES = 25;
const IDLE_ONLINE = { status: 'idle', term: '', results: [], error: '' };
const tripsText = (count) => (count === 1 ? '1 trip' : `${count} trips`);

// scroll-mt-16: a row brought into view (keyboard focus moving up the list) stops below the
// sticky search box instead of behind it.
function OptionRow({ icon: Icon, label, detail = '', count = 0, selected = false, kind, busy = false, onClick }) {
  return (
    <button
      type="button"
      data-origin-option={label}
      data-origin-kind={kind}
      aria-current={selected ? 'true' : undefined}
      disabled={busy}
      onClick={onClick}
      className={`flex min-h-12 w-full min-w-0 scroll-mt-16 items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/[0.04] active:bg-white/[0.06] disabled:opacity-60 ${selected ? 'bg-[#2563EB]/10' : ''}`}
    >
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${selected ? 'bg-[#2563EB] text-white' : 'bg-white/[0.05] text-cp-link'}`}>
        {busy ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Icon size={15} aria-hidden />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-cp-ink">{label}</span>
        {detail && <span className="block truncate text-[11px] text-cp-sub">{detail}</span>}
      </span>
      {count > 0 && <span className="shrink-0 text-[11px] font-semibold tabular-nums text-cp-sub">{tripsText(count)}</span>}
      {selected && <Check size={16} className="shrink-0 text-cp-link" aria-label="Selected" />}
    </button>
  );
}

const Section = ({ title, children }) => (
  <section aria-label={title} className="mt-3 first:mt-1">
    <h3 className="m-0 px-2.5 pb-1 text-xs font-semibold text-cp-faint">{title}</h3>
    {children}
  </section>
);

/** Every option the sheet can list, built once per set of open trips. */
function buildOptions(groups) {
  const unknown = groups.filter((group) => !group.hit).map((group) => ({
    id: group.key, kind: 'place', icon: MapPin, label: group.label, detail: 'As the host wrote it', count: group.count,
    names: group.raws, key: choiceKey('place', group.label), choose: () => groupChoice(group, groups)
  }));
  const regions = REGIONS.map((region) => ({
    id: `r:${region.name}`, kind: region.kind, icon: MapIcon, label: region.name, detail: KIND_LABEL[region.kind],
    count: countFor(groups, { region }), names: namesOf(region), key: choiceKey('region', region.name), choose: () => regionChoice(region, groups)
  }));
  const place = (item, detail) => ({
    id: `p:${item.name}`, kind: 'city', icon: MapPin, label: item.name, detail, count: countFor(groups, { place: item }),
    names: namesOf(item), key: choiceKey('place', item.name), choose: () => placeChoice(item, groups)
  });
  const cities = INDIA_PLACES.map((item) => place(item, [item.district !== item.name && item.district, stateOf(item)?.name || 'India'].filter(Boolean).join(', ')));
  const abroad = ABROAD_PLACES.map((item) => place(item, item.country));
  const countries = COUNTRIES.map((country) => ({
    id: `c:${country.name}`, kind: 'country', icon: Globe, label: country.name, detail: KIND_LABEL.country,
    count: countFor(groups, { country }), names: namesOf(country), key: choiceKey('country', country.name), choose: () => countryChoice(country, groups)
  }));
  // Where open trips start from: known places first by trips, then what hosts wrote that is not on the list.
  // A place listed as its state or country (Delhi, Goa, Singapore) shows as that.
  const live = groups.map((group) => {
    if (group.hit?.place) {
      const { name, country } = group.hit.place;
      return cities.find((item) => item.label === name) || abroad.find((item) => item.label === name)
        || regions.find((item) => item.label === name) || countries.find((item) => item.label === country);
    }
    if (group.hit?.region) return regions.find((item) => item.label === group.hit.region.name);
    if (group.hit?.country) return countries.find((item) => item.label === group.hit.country.name);
    return unknown.find((item) => item.id === group.key);
  }).filter(Boolean).filter((item, index, list) => list.indexOf(item) === index);
  return { unknown, regions, cities, abroad, countries, live, all: [...unknown, ...regions, ...cities, ...countries, ...abroad] };
}

/**
 * The "From" button and its sheet. value is the choice in use (null = Anywhere); onChange gets
 * the new one. Trips from hosts the member blocked are not counted.
 */
export default function OriginPicker({ supabase, userId, value, onChange, blockedUsers }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [origins, setOrigins] = useState({ status: 'idle', rows: [] });
  const [homeCity, setHomeCity] = useState('');
  const [online, setOnline] = useState(IDLE_ONLINE);
  const [locating, setLocating] = useState({ status: 'idle', error: '' });
  const requestRef = useRef(0);
  const openRef = useRef(false);

  const close = useCallback(() => {
    openRef.current = false;
    requestRef.current += 1;
    setOpen(false);
    setText('');
    setOnline(IDLE_ONLINE);
    setLocating({ status: 'idle', error: '' });
  }, []);
  useBackLayer(open, close);
  const openSheet = () => {
    openRef.current = true;
    setOrigins((previous) => ({ status: previous.rows.length ? 'refreshing' : 'loading', rows: previous.rows }));
    setOpen(true);
  };

  // Fresh each time the sheet opens, so a trip posted a minute ago shows up.
  useEffect(() => {
    if (!open || !supabase) return undefined;
    let cancelled = false;
    supabase.from('trips').select('origin_city,creator_id')
      .eq('status', 'Planning').gte('start_date', todayIST()).not('origin_city', 'is', null)
      .limit(1000)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) setOrigins((previous) => ({ status: 'error', rows: previous.rows }));
        else setOrigins({ status: 'done', rows: data || [] });
      }, () => { if (!cancelled) setOrigins((previous) => ({ status: 'error', rows: previous.rows })); });
    if (userId) {
      supabase.from('profiles').select('city').eq('id', userId).maybeSingle()
        .then(({ data, error }) => { if (!cancelled && !error) setHomeCity(String(data?.city || '').trim()); }, () => undefined);
    }
    return () => { cancelled = true; };
  }, [open, supabase, userId]);

  const groups = useMemo(
    () => groupOrigins(origins.rows.filter((row) => !blockedUsers?.has(row.creator_id)).map((row) => row.origin_city)),
    [blockedUsers, origins.rows]
  );
  const options = useMemo(() => buildOptions(groups), [groups]);
  const homePlace = useMemo(() => (homeCity ? resolveOrigin(homeCity)?.place || null : null), [homeCity]);

  const term = text.trim();
  const matches = useMemo(() => {
    if (!fold(term)) return [];
    return options.all
      .map((option, index) => ({ option, index, score: matchScore(option.names, term) + Math.min(option.count, 9) }))
      .filter((entry) => entry.score >= 20)
      .sort((first, second) => second.score - first.score || first.index - second.index)
      .slice(0, MAX_MATCHES)
      .map((entry) => entry.option);
  }, [options, term]);

  // Places from the live search that the list above doesn't already show, one row for each name.
  const liveRows = useLivePlaces(term, !open);
  const livePlaces = useMemo(() => {
    const seen = new Set();
    return liveRows.filter((place) => {
      const listed = placeByName(place.place_name);
      return !(listed && samePlace(listed, place) && matches.some((option) => fold(option.label) === fold(listed.place_name)));
    }).map((place) => {
      const made = onlineChoice(place, groups);
      // A place off the built-in list says which district it is in.
      return { place, choice: made && made.detail === [place.state, place.country].filter(Boolean).join(', ') ? { ...made, detail: place.line } : made };
    }).filter(({ choice }) => choice && !seen.has(choice.key) && seen.add(choice.key));
  }, [groups, liveRows, matches]);

  const pick = (choice) => {
    if (!choice) return;
    onChange(choice);
    close();
  };

  const locate = async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setLocating({ status: 'loading', error: '' });
    try {
      const point = await getDevicePosition();
      if (requestRef.current !== request || !openRef.current) return;
      pick(nearChoice(point, nearestPlace(point)?.name || '', groups));
    } catch (error) {
      if (requestRef.current !== request) return;
      setLocating({ status: 'error', error: error?.message || 'Your location is not available right now.' });
    }
  };

  const nearMe = () => {
    if (homePlace) pick(nearChoice(homePlace, homePlace.name, groups));
    else void locate();
  };

  const searchOnline = async () => {
    if (term.length < 2) return;
    const request = requestRef.current + 1;
    requestRef.current = request;
    setOnline({ status: 'loading', term, results: [], error: '' });
    try {
      const found = await searchPlacesOnline(term);
      if (requestRef.current !== request) return;
      const seen = new Set();
      const results = found.map((result) => ({ result, choice: onlineChoice(result, groups) }))
        .filter(({ choice }) => choice && !seen.has(choice.key) && seen.add(choice.key));
      setOnline({ status: 'done', term, results, error: results.length ? '' : `No places found for “${term}”. Try another spelling.` });
    } catch (error) {
      if (requestRef.current !== request) return;
      setOnline({ status: 'done', term, results: [], error: navigator.onLine === false ? 'You are offline. Pick a place from the list.' : error?.message || 'Map search is not available right now.' });
    }
  };
  const showOnline = online.status !== 'idle' && online.term === term;

  const selectedKey = value?.key || '';
  const row = (option) => (
    <OptionRow key={option.id} icon={option.icon} kind={option.kind} label={option.label} detail={option.detail} count={option.count}
      selected={selectedKey === option.key} onClick={() => pick(option.choose())} />
  );
  const nearDetail = locating.status === 'loading' ? 'Finding where you are…'
    : homePlace ? `Around ${homePlace.name}, your home city` : 'Uses your location once';

  return (
    <>
      <div className="relative">
        <button
          type="button"
          data-origin-filter=""
          aria-haspopup="dialog"
          aria-label={`Trips starting from: ${value?.label || 'Anywhere'}`}
          onClick={openSheet}
          className={`cp-input cp-search flex h-10 w-full items-center gap-2 rounded-full px-3 text-left text-sm ${value ? 'pr-10' : ''}`}
        >
          {value?.kind === 'near' ? <LocateFixed size={15} aria-hidden className="shrink-0 text-cp-link" /> : <MapPin size={15} aria-hidden className="shrink-0 text-cp-link" />}
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-cp-ink">{value?.label || 'Anywhere'}</span>
          {value?.detail && <span className="max-w-[40%] shrink-0 truncate text-[11px] text-cp-sub">{value.detail}</span>}
          {!value && <ChevronDown size={15} aria-hidden className="shrink-0 text-cp-sub" />}
        </button>
        {value && (
          <button type="button" aria-label="Show trips from anywhere" onClick={() => onChange(null)} className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full text-cp-sub transition hover:bg-white/[0.06] hover:text-cp-ink cp-hit">
            <X size={15} />
          </button>
        )}
      </div>

      {open && (
        // Outside the frosted filter bar: its blur would trap the sheet's backdrop inside the bar.
        createPortal((
        <Sheet title="Trips starting from" onClose={close}>
          <div data-origin-picker="" className="min-w-0">
            <div className="sticky top-0 z-10 bg-cp-card pb-2 pt-0.5">
              <label className="relative block min-w-0">
                <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-3.5 text-cp-faint" />
                <input
                  value={text}
                  maxLength={80}
                  enterKeyHint="search"
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    const top = matches[0];
                    const exact = livePlaces.find(({ place }) => fold(place.place_name) === fold(term));
                    if (top && matchScore(top.names, term) >= 90) pick(top.choose());
                    else if (exact) pick(exact.choice);
                    else void searchOnline();
                  }}
                  placeholder="City, town or village"
                  aria-label="Search places"
                  className={`${ui.input} pl-9 pr-9`}
                />
                {text && <button type="button" aria-label="Clear search" onClick={() => setText('')} className="absolute right-2 top-3 text-cp-sub"><X size={16} /></button>}
              </label>
            </div>

            <div className="pb-1">
              {!term && (
                <>
                  <Section title="Quick picks">
                    <OptionRow icon={Compass} kind="anywhere" label="Anywhere" detail="Every open trip" selected={!value} onClick={() => pick(null)} />
                    <OptionRow icon={LocateFixed} kind="near" label="Near me" detail={nearDetail} busy={locating.status === 'loading'}
                      selected={value?.kind === 'near'} onClick={nearMe} />
                    {homePlace && (
                      <button type="button" data-origin-gps="" disabled={locating.status === 'loading'} onClick={() => void locate()} className="ml-[54px] mt-0.5 text-xs font-semibold text-cp-link disabled:opacity-60">
                        Use my current location instead
                      </button>
                    )}
                    {locating.error && <p role="alert" className="mx-2.5 mt-1 text-xs text-rose-300">{locating.error}</p>}
                  </Section>

                  <Section title="Open trips start from">
                    {options.live.map(row)}
                    {origins.status === 'loading' && <div role="status" aria-label="Loading where trips start" className="space-y-2 px-2.5 py-2"><span className="cp-skeleton block h-9 rounded-xl" /><span className="cp-skeleton block h-9 w-4/5 rounded-xl" /></div>}
                    {origins.status === 'error' && !options.live.length && <p className="px-2.5 py-2 text-xs text-cp-sub">Could not load where trips start. Pick a place below.</p>}
                    {origins.status === 'done' && !options.live.length && <p className="px-2.5 py-2 text-xs text-cp-sub">No open trips yet. Pick a place below.</p>}
                  </Section>

                  <Section title="States and union territories">{options.regions.map(row)}</Section>
                  <Section title="Cities and travel hubs">{options.cities.map(row)}</Section>
                  <Section title="Abroad">{options.countries.map(row)}</Section>
                </>
              )}

              {term && (
                <>
                  <Section title="Matches">
                    {matches.map(row)}
                    {!matches.length && <p className="px-2.5 py-2 text-xs text-cp-sub">Nothing on the list matches “{term}”.</p>}
                    {fold(term).length >= 2 && (
                      <OptionRow icon={Type} kind="text" label={`Trips from “${term}”`} detail="Starting points that mention this"
                        selected={selectedKey === choiceKey('text', term)} onClick={() => pick(textChoice(term))} />
                    )}
                  </Section>
                  {livePlaces.length > 0 && (
                    <Section title="Places in India">
                      {livePlaces.map(({ place, choice }) => (
                        <OptionRow key={`live-${place.lat},${place.lng}`} icon={MapPin} kind="live" label={place.place_name} detail={place.line}
                          selected={selectedKey === choice.key} onClick={() => pick(choice)} />
                      ))}
                      <PlaceCredit className="px-2.5 pt-1" />
                    </Section>
                  )}
                  {term.length >= 2 && (
                    <Section title="On the map">
                      {showOnline && online.results.map(({ result, choice }, index) => (
                        <OptionRow key={`map-${index}-${choice.key}`} icon={result.kind === 'country' ? Globe : MapPin} kind={`map-${choice.kind}`}
                          label={choice.label} detail={choice.detail || [result.state, result.country].filter(Boolean).join(', ')}
                          selected={selectedKey === choice.key} onClick={() => pick(choice)} />
                      ))}
                      {showOnline && online.status === 'loading' && <p className="px-2.5 py-2 text-xs text-cp-sub">Searching the map…</p>}
                      {showOnline && online.error && <p className="px-2.5 py-2 text-xs text-cp-sub">{online.error}</p>}
                      {!showOnline && (
                        <button type="button" data-origin-map-search="" onClick={() => void searchOnline()} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 text-left text-sm font-semibold text-cp-link transition hover:bg-white/[0.04]">
                          <Search size={15} aria-hidden className="shrink-0" />
                          <span className="min-w-0 flex-1 truncate">Search the map for “{term}”</span>
                        </button>
                      )}
                    </Section>
                  )}
                </>
              )}
            </div>
          </div>
        </Sheet>
        ), document.querySelector('[data-app-frame]') || document.body)
      )}
    </>
  );
}
