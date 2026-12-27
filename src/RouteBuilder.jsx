// Route & stops for Post a trip / Edit trip: the map, a place search and the list of stops with
// how you travel between them ("Leg 1: Delhi → Chennai by train").
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import CaspianDatePicker from './components/CaspianDatePicker';
import { ArrowDown, ArrowUp, Loader2, MapPin, Plus, Search, Trash2, X } from 'lucide-react';
import { MAX_STOPS, TRAVEL_MODES, distanceKm, newStop, travelModeOf } from './tripRoute';
import { nameForPoint, searchPlacesOnline, suggestPlaces } from './placeSearch';
import { fullPlaceLabel, placeDetailLine } from './placeLabels';
import { samePlace, searchPlacesLive } from './liveSearch';
import { ui } from './travelTheme';

const TripRouteMap = lazy(() => import('./TripRouteMap'));

export const MapFallback = ({ height }) => (
  <div aria-hidden className="cp-skeleton w-full rounded-2xl" style={{ height }} />
);

/**
 * A place box: suggestions as you type (the built-in list at once, then places across India), and a
 * wider map search on Enter or the button.
 */
export function PlaceSearch({ onPick, disabled = false, placeholder = 'Search a city, town or trek', autoFocus = false }) {
  const [text, setText] = useState('');
  const [online, setOnline] = useState({ status: 'idle', term: '', results: [], error: '' });
  const [live, setLive] = useState({ status: 'idle', term: '', results: [] });
  const [adding, setAdding] = useState(false);
  const requestRef = useRef(0);
  const suggestions = useMemo(() => suggestPlaces(text), [text]);
  const term = text.trim();
  // The latest onPick: a pick that waits for its district must add to the stops as they are by then.
  const onPickRef = useRef(onPick);
  useEffect(() => { onPickRef.current = onPick; }, [onPick]);

  useEffect(() => {
    if (disabled || term.length < 3) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchPlacesLive(term, { signal: controller.signal })
        .then((results) => { if (!controller.signal.aborted) setLive({ status: 'done', term, results }); })
        .catch(() => { if (!controller.signal.aborted) setLive({ status: 'failed', term, results: [] }); });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [disabled, term]);
  // While the next letters load, the last answer stays on screen.
  const liveRows = term.length >= 3 && live.term && term.startsWith(live.term) ? live.results : [];
  const found = [...suggestions, ...liveRows.filter((place) => !suggestions.some((listed) => samePlace(listed, place)))].slice(0, 8);

  const pick = async (place) => {
    let chosen = place;
    if (place.provider === 'photon') {
      // This service doesn't give the district, so it is looked up once for the chosen point.
      setAdding(true);
      try {
        const around = await nameForPoint(place.lat, place.lng, { signal: AbortSignal.timeout?.(5000) });
        chosen = { ...place, district: around.district || '', state: place.state || around.state || '' };
      } catch {
        // Saved with its state only.
      }
      setAdding(false);
    }
    onPickRef.current(chosen);
    setText('');
    setOnline({ status: 'idle', term: '', results: [], error: '' });
  };
  const searchOnline = async () => {
    if (term.length < 2 || disabled) return;
    const request = requestRef.current + 1;
    requestRef.current = request;
    setOnline({ status: 'loading', term, results: [], error: '' });
    try {
      // India first. With Indian matches already on screen, the button is for places elsewhere.
      let results = liveRows.length ? [] : await searchPlacesOnline(term, { country: 'in' });
      if (!results.length) results = await searchPlacesOnline(term);
      if (requestRef.current !== request) return;
      setOnline({ status: 'done', term, results, error: results.length ? '' : `No places found for “${term}”. Try another spelling.` });
    } catch (error) {
      if (requestRef.current !== request) return;
      setOnline({ status: 'done', term, results: [], error: navigator.onLine === false ? 'You are offline. Pick a suggestion or tap the map.' : error.message || 'Map search is not available right now.' });
    }
  };
  const showOnline = online.status !== 'idle' && online.term === term;
  const rowClass = 'flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-[13px] transition hover:bg-white/[0.04] active:bg-white/[0.06]';

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-3.5 text-cp-faint" />
          <input
            value={text}
            disabled={disabled || adding}
            autoFocus={autoFocus}
            maxLength={120}
            enterKeyHint="search"
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              if (found.length === 1 && !showOnline) void pick(found[0]);
              else void searchOnline();
            }}
            placeholder={placeholder}
            aria-label="Search for a place to add"
            className={`${ui.input} pl-9 pr-8`}
          />
          {text && <button type="button" aria-label="Clear" onClick={() => setText('')} className="absolute right-2 top-3 text-cp-sub"><X size={16} /></button>}
        </label>
        <button type="button" disabled={disabled || term.length < 2 || online.status === 'loading'} onClick={() => void searchOnline()} className={`${ui.secondary} h-11 shrink-0 px-3 text-xs`}>
          {online.status === 'loading' ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}Search
        </button>
      </div>
      {adding && <p role="status" className="text-xs text-cp-sub">Adding the place…</p>}
      {(found.length > 0 || showOnline || term.length >= 2) && term && !adding && (
        <div role="listbox" aria-label="Places" className="overflow-hidden rounded-xl border border-white/[0.08] bg-cp-input">
          {!showOnline && found.map((place) => (
            <button key={`${place.source}-${place.place_name}-${place.lat},${place.lng}`} type="button" role="option" aria-selected="false" onClick={() => void pick(place)} className={rowClass}>
              <MapPin size={14} className="shrink-0 text-cp-link" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-cp-ink">{place.place_name}</span>
                <span className="block truncate text-[11px] text-cp-sub">{place.line || placeDetailLine(place) || place.country}</span>
              </span>
            </button>
          ))}
          {showOnline && online.results.map((place, index) => (
            <button key={`map-${index}-${place.lat},${place.lng}`} type="button" role="option" aria-selected="false" onClick={() => void pick(place)} className={`${rowClass} border-t border-white/[0.06]`}>
              <Search size={13} className="shrink-0 text-cp-sub" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-cp-ink">{place.place_name}</span>
                <span className="block truncate text-[11px] text-cp-sub">{placeDetailLine(place) || [place.detail, place.country].filter(Boolean).join(', ')}</span>
              </span>
            </button>
          ))}
          {showOnline && online.status === 'loading' && <p className="border-t border-white/[0.06] px-3 py-2.5 text-xs text-cp-sub">Searching the map…</p>}
          {showOnline && online.error && <p className="border-t border-white/[0.06] px-3 py-2.5 text-xs text-cp-sub">{online.error}</p>}
          {!showOnline && term.length >= 2 && (
            <button type="button" onClick={() => void searchOnline()} className={`${rowClass} border-t border-white/[0.06] text-cp-link`}>
              <Search size={13} className="shrink-0" />{liveRows.length ? 'Not listed? Search the map, including abroad' : `Search the map for “${term}”`}
            </button>
          )}
          {!showOnline && liveRows.some((place) => place.provider === 'geonames') && (
            <p className="border-t border-white/[0.06] px-3 py-1.5 text-[10px] text-cp-faint">
              Place names: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">Open-Meteo</a>, GeoNames and OpenStreetMap
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ModePicker({ value, onChange, legLabel }) {
  return (
    <div role="radiogroup" aria-label={`How you travel, ${legLabel}`} className="flex flex-wrap gap-1.5">
      {TRAVEL_MODES.map((mode) => {
        const Icon = mode.icon;
        const selected = value === mode.key;
        return (
          <button
            key={mode.key}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(mode.key)}
            className={`inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold transition active:scale-95 ${selected ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.08] bg-cp-input text-cp-ink-3 hover:border-white/[0.16]'} cp-hit`}
          >
            <Icon size={12} />{mode.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * stops: [{ key, place_name, country, lat, lng, arrival_date, departure_date, travel_mode }]
 * startDate / endDate bound the stop dates. error: a message for the whole route.
 */
export default function RouteBuilder({ stops, onChange, startDate, endDate, error = '', disabled = false }) {
  const [pinning, setPinning] = useState(false);
  const [pinError, setPinError] = useState('');
  const full = stops.length >= MAX_STOPS;

  const update = (index, patch) => onChange(stops.map((stop, at) => (at === index ? { ...stop, ...patch } : stop)));
  const remove = (index) => onChange(stops.filter((_, at) => at !== index).map((stop, at) => (at === 0 ? { ...stop, travel_mode: null } : stop)));
  const move = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= stops.length) return;
    const next = [...stops];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next.map((stop, at) => ({ ...stop, travel_mode: at === 0 ? null : stop.travel_mode || 'road' })));
  };
  const add = (place) => {
    if (full) return;
    // A far-away next stop suggests a flight; a nearby one the road.
    const last = stops.at(-1);
    const mode = last && distanceKm(last, place) > 900 ? 'flight' : 'road';
    // Stored with its district and state ("Sahson, Prayagraj, Uttar Pradesh"), so trips say where they are.
    onChange([...stops, { ...newStop({ ...place, place_name: fullPlaceLabel(place) || place.place_name }, stops.length ? mode : null) }]);
  };
  const pickOnMap = async ({ lat, lng }) => {
    if (disabled || pinning || full) return;
    setPinning(true);
    setPinError('');
    try {
      add(await nameForPoint(lat, lng));
    } catch {
      add({ place_name: 'Pinned place', country: '', lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) });
      setPinError('Could not name this place. Rename it below if you like.');
    } finally {
      setPinning(false);
    }
  };

  return (
    <div className="space-y-3">
      <Suspense fallback={<MapFallback height={180} />}>
        <TripRouteMap stops={stops} height={180} onPick={disabled || full ? null : pickOnMap} title="Route" label="Route map. Tap to drop a pin for the next stop." />
      </Suspense>
      <p className="-mt-1 text-[11px] text-cp-faint">
        {pinning ? 'Finding the place you tapped…' : pinError || 'Tap the map to drop a pin, or search below. Lines join the stops directly.'}
      </p>

      {stops.length > 0 && (
        <ol className="space-y-0" aria-label="Stops">
          {stops.map((stop, index) => {
            const isFirst = index === 0;
            const isLast = index === stops.length - 1;
            const legLabel = `Leg ${index}: ${stops[index - 1]?.place_name || 'previous stop'} → ${stop.place_name || 'this stop'}`;
            const km = isFirst ? 0 : distanceKm(stops[index - 1], stop);
            const Mode = travelModeOf(stop.travel_mode).icon;
            return (
              <li key={stop.key} className="relative">
                {!isFirst && (
                  <div className="ml-[13px] border-l-2 border-dashed border-white/[0.12] py-2 pl-5">
                    <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-cp-sub">
                      <Mode size={12} className="text-cp-link" />
                      <span className="line-clamp-2 min-w-0 whitespace-normal">{legLabel}</span>
                      {km > 0 && <span className="shrink-0 font-normal tabular-nums text-cp-faint">· {km.toLocaleString('en-IN')} km</span>}
                    </p>
                    <ModePicker value={stop.travel_mode || 'road'} onChange={(mode) => update(index, { travel_mode: mode })} legLabel={legLabel} />
                  </div>
                )}
                <div className="flex items-start gap-2.5">
                  <span className={`mt-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold tabular-nums text-white ${isFirst ? 'bg-[#1D4ED8] ring-2 ring-[#2563EB]/30' : 'bg-[#2563EB]'}`}>{index + 1}</span>
                  <div className="min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5">
                    <div className="flex items-center gap-1.5">
                      {/* Long names wrap to two lines: the hidden copy sets the height of the box. */}
                      <span className="grid min-w-0 flex-1 text-[14px] font-semibold leading-5">
                        <span aria-hidden className="invisible col-start-1 row-start-1 line-clamp-2 whitespace-pre-wrap break-words">{stop.place_name || ' '}</span>
                        <textarea
                          rows={1}
                          value={stop.place_name}
                          maxLength={120}
                          disabled={disabled}
                          onChange={(event) => update(index, { place_name: event.target.value.replace(/[\r\n]+/g, ' ') })}
                          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
                          aria-label={`Stop ${index + 1} name`}
                          data-stop-name
                          className="col-start-1 row-start-1 h-full w-full min-w-0 resize-none overflow-hidden whitespace-pre-wrap break-words bg-transparent text-cp-ink outline-none placeholder:text-cp-faint"
                          placeholder="Place name"
                        />
                      </span>
                      <button type="button" aria-label={`Move stop ${index + 1} up`} disabled={disabled || isFirst} onClick={() => move(index, -1)} className="rounded-full p-1 text-cp-sub disabled:opacity-25"><ArrowUp size={14} /></button>
                      <button type="button" aria-label={`Move stop ${index + 1} down`} disabled={disabled || isLast} onClick={() => move(index, 1)} className="rounded-full p-1 text-cp-sub disabled:opacity-25"><ArrowDown size={14} /></button>
                      <button type="button" aria-label={`Remove stop ${index + 1}`} disabled={disabled} onClick={() => remove(index)} className="rounded-full p-1 text-cp-sub hover:text-cp-danger disabled:opacity-25"><Trash2 size={14} /></button>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-cp-faint">
                      {isFirst ? 'Start' : isLast ? 'Last stop' : `Stop ${index + 1}`}
                      {stop.country ? ` · ${stop.country}` : ''}
                      {stop.lat === null ? ' · not on the map' : ''}
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {!isFirst && (
                        <label className="min-w-0 text-[10px] font-semibold uppercase tracking-wider text-cp-faint">Arrive
                          <CaspianDatePicker label="Arrival date" disabled={disabled} min={startDate || undefined} max={endDate || undefined} value={stop.arrival_date || ''} onChange={(next) => update(index, { arrival_date: next })} className={`${ui.input} mt-0.5 h-9 px-2 text-xs normal-case tracking-normal`} />
                        </label>
                      )}
                      {!isLast && (
                        <label className={`min-w-0 text-[10px] font-semibold uppercase tracking-wider text-cp-faint ${isFirst ? 'col-span-2' : ''}`}>Leave
                          <CaspianDatePicker label="Departure date" disabled={disabled} min={stop.arrival_date || startDate || undefined} max={endDate || undefined} value={stop.departure_date || ''} onChange={(next) => update(index, { departure_date: next })} className={`${ui.input} mt-0.5 h-9 px-2 text-xs normal-case tracking-normal`} />
                        </label>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {!full ? (
        <div className={stops.length ? 'border-t border-white/[0.06] pt-3' : ''}>
          <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-cp-sub"><Plus size={13} />{stops.length ? 'Add next stop' : 'Where does the trip start?'}</p>
          <PlaceSearch onPick={add} disabled={disabled} placeholder={stops.length ? 'Next stop, like Chennai or New York' : 'Starting city, like Delhi'} />
        </div>
      ) : (
        <p className="text-[11px] text-cp-sub">A route can have up to {MAX_STOPS} stops.</p>
      )}
      {error && <p role="alert" className="text-[11px] text-cp-danger">{error}</p>}
    </div>
  );
}
