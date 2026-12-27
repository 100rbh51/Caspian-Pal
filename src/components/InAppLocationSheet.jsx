// The place sheet: what a location tag on a post, a Reel or a trip opens, so a tap never leaves the
// app. A map of the place (with the road route from a trip's start when there is one), open trips
// going there and travel posts from there, then in-app directions. Only the small "Open in
// external maps app" link hands over to another app, and only when someone taps it.
//
// Where the place is: the point it came with, else the built-in place list, else one place search
// (OpenStreetMap's Nominatim) because someone tapped it. Trips and posts come from search_caspian,
// which runs with the viewer's own rights, so blocked people and private accounts stay hidden.
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../tripMap.css';
import { ArrowLeft, MapPin, Minus, Navigation, Plane, Plus, Search, X } from 'lucide-react';
import { APP_FRAME } from '../appFrame';
import { useBackLayer } from '../backStack';
import { useSheetDrag } from '../useSheetDrag';
import { useWideLayout } from '../desktop/wide';
import { SheetHandle, Skeleton, SkeletonGroup } from '../travelUi';
import { ui } from '../travelTheme';
import { removeMap } from '../trips/leafletMap';
import { fetchRoute, formatDistance, formatDuration, metresBetween } from '../trips/routing';
import { flightOnly } from '../trips/international';
import { placeByName, searchPlacesOnline } from '../placeSearch';
import GoogleRouteMap from '../google/GoogleRouteMap';
import { googleEnabled } from '../google/googleMaps';
import { foldPlace, searchPlacesLive } from '../liveSearch';
import { placeDetailLine } from '../placeLabels';
import { cleanSearchTerm, placeNameOf } from '../tripUtils';
import { searchCaspian } from '../searchApi';
import TripRow from '../search/TripRow';

const InAppNavigationSheet = lazy(() => import('../trips/InAppNavigationSheet'));

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const ROUTE_ATTRIBUTION = ' · Route: <a href="https://project-osrm.org" target="_blank" rel="noreferrer">OSRM</a>';
const MAX_TRIPS = 4;
const MAX_POSTS = 6;
// Closer than this, a road route says nothing the pin doesn't.
const MIN_ROUTE_METRES = 2000;

const plain = (value) => String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim();
const hasPoint = (value) => Number.isFinite(value?.lat) && Number.isFinite(value?.lng);
const VIDEO = /\.(mp4|mov|webm|m4v)(\?|$)/i;
const countLine = (parts) => parts.filter(([count]) => count > 0).map(([count, word]) => `${count} ${word}${count === 1 ? '' : 's'}`).join(' · ');

// The built-in list first; a point that came with the tag wins.
const listedPoint = (target) => {
  if (hasPoint(target)) return { lat: target.lat, lng: target.lng };
  const listed = placeByName(target?.name || '');
  return listed && hasPoint(listed) ? { lat: listed.lat, lng: listed.lng } : null;
};

/**
 * place: { name, lat, lng, origin: { name, lat, lng }, tripId, query, queryLabel } (see
 * locationSheet.js). onOpenTrip(id), onOpenPost(id) and onSeeAll(name) close the sheet first.
 */
export default function InAppLocationSheet({ place, supabase, onClose, onOpenTrip, onOpenPost, onSeeAll }) {
  const name = place.name;
  const shortName = placeNameOf(name) || name;
  const detail = placeDetailLine({ name }) || (name.includes(',') ? name.split(',').slice(1).join(',').trim() : '');
  const [point, setPoint] = useState(() => listedPoint(place));
  const [pointState, setPointState] = useState(() => (listedPoint(place) ? 'ready' : 'looking'));
  const origin = useMemo(() => (place.origin ? { ...place.origin, ...(listedPoint(place.origin) || {}) } : null), [place.origin]);
  const [routeResult, setRouteResult] = useState(null);
  const searchTerm = cleanSearchTerm(shortName);
  const canSearch = searchTerm.length >= 2 && Boolean(supabase);
  const [results, setResults] = useState(() => ({ status: canSearch ? 'loading' : 'ready', trips: [], posts: [], counts: {} }));
  const [navOpen, setNavOpen] = useState(false);
  const panelRef = useRef(null);
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({});
  // The whole window on a laptop, with a Back button in place of drag to close.
  const wide = useWideLayout();
  const handleProps = useSheetDrag(panelRef, { onClose, disabled: wide });
  // Directions open over this sheet with their own back layer, so Back closes them first.
  useBackLayer(true, onClose);

  // ---- Where the place is: one place search when it isn't in the built-in list.
  useEffect(() => {
    if (pointState !== 'looking') return undefined;
    const controller = new AbortController();
    const [first] = name.split(',');
    searchPlacesOnline(name, { signal: controller.signal })
      .catch(() => [])
      .then(async (rows) => {
        // Villages the map search doesn't know are looked up by name, district and state.
        const found = (rows || []).find(hasPoint)
          || (await searchPlacesLive(name, { signal: controller.signal })).find((place) => foldPlace(place.place_name) === foldPlace(first));
        if (found) setPoint({ lat: found.lat, lng: found.lng });
        setPointState(found ? 'ready' : 'none');
      })
      .catch(() => { if (!controller.signal.aborted) setPointState('none'); });
    return () => controller.abort();
  }, [name, pointState]);

  // Overseas and very far places get a flight badge: no road route, no GPS navigation.
  const flight = point ? flightOnly({ ...point, name }, origin) : null;
  const apart = Boolean(point && hasPoint(origin) && metresBetween([origin.lat, origin.lng], [point.lat, point.lng]) > MIN_ROUTE_METRES);
  const routeWanted = apart && !flight;
  const straightMetres = point && hasPoint(origin) ? metresBetween([origin.lat, origin.lng], [point.lat, point.lng]) : 0;
  const route = routeResult?.route || null;
  const routeState = !routeWanted ? 'idle' : routeResult ? routeResult.state : 'loading';

  // ---- The road route from the trip's start, with its distance and time.
  useEffect(() => {
    if (!routeWanted) return undefined;
    const controller = new AbortController();
    fetchRoute([origin.lat, origin.lng], [point.lat, point.lng], 'driving', { destination: shortName, signal: controller.signal })
      .then((found) => setRouteResult({ state: 'ready', route: found }))
      .catch(() => { if (!controller.signal.aborted) setRouteResult({ state: 'error', route: null }); });
    return () => controller.abort();
  }, [origin, point, routeWanted, shortName]);

  // ---- Open trips going there and posts from there.
  useEffect(() => {
    if (!canSearch) return undefined;
    const term = searchTerm;
    let live = true;
    searchCaspian(supabase, term, 24).then((found) => {
      if (!live) return;
      if (found.error) {
        setResults({ status: 'error', trips: [], posts: [], counts: {} });
        return;
      }
      const wanted = plain(term);
      const trips = found.trips
        .filter((trip) => trip.status === 'Planning' && String(trip.id) !== place.tripId && plain(trip.destination).includes(wanted))
        .sort((first, second) => String(first.start_date).localeCompare(String(second.start_date)))
        .slice(0, MAX_TRIPS);
      const posts = found.posts
        .filter((post) => post.tileUrl && !VIDEO.test(post.tileUrl) && plain(post.location).includes(wanted))
        .slice(0, MAX_POSTS);
      const reels = found.reels.filter((reel) => plain(reel.location).includes(wanted)).length;
      setResults({ status: 'ready', trips, posts, counts: { reels } });
    }).catch(() => { if (live) setResults({ status: 'error', trips: [], posts: [], counts: {} }); });
    return () => { live = false; };
  }, [canSearch, place.tripId, searchTerm, supabase]);

  // ---- The map: the place's pin, and the trip's start and route when there is one.
  useEffect(() => {
    const node = containerRef.current;
    if (!node || !point) return undefined;
    const map = L.map(node, {
      zoomControl: false, attributionControl: true, scrollWheelZoom: false, minZoom: 3, maxZoom: 18, worldCopyJump: true
    }).setView([point.lat, point.lng], 11);
    L.tileLayer(TILE_URL, { maxZoom: 18, attribution: ATTRIBUTION }).addTo(map);
    L.marker([point.lat, point.lng], {
      icon: L.divIcon({ className: 'cp-map-pin is-active', html: '<span></span>', iconSize: [24, 24], iconAnchor: [12, 12] }),
      keyboard: false, title: shortName
    }).addTo(map);
    if (hasPoint(origin) && apart) {
      L.marker([origin.lat, origin.lng], {
        icon: L.divIcon({ className: 'cp-map-pin cp-map-pin-start', html: '<span></span>', iconSize: [20, 20], iconAnchor: [10, 10] }),
        keyboard: false, title: placeNameOf(origin.name) || 'Start'
      }).addTo(map);
      layersRef.current.guide = L.polyline([[origin.lat, origin.lng], [point.lat, point.lng]], { color: '#2563EB', weight: 3, opacity: 0.6, dashArray: '6 8' }).addTo(map);
      map.fitBounds(layersRef.current.guide.getBounds(), { padding: [28, 28], animate: false });
    }
    mapRef.current = map;
    return () => {
      mapRef.current = null;
      layersRef.current = {};
      removeMap(map);
    };
  }, [apart, origin, point, shortName]);

  // The road route replaces the straight guide line once it arrives.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !route?.line?.length) return;
    layersRef.current.guide?.remove();
    layersRef.current.line?.remove();
    layersRef.current.line = L.polyline(route.line, { color: '#2563EB', weight: 5, opacity: 0.9, lineJoin: 'round' }).addTo(map);
    map.attributionControl.addAttribution(ROUTE_ATTRIBUTION);
    map.fitBounds(layersRef.current.line.getBounds(), { padding: [28, 28], animate: false });
  }, [route]);

  const zoom = (step) => mapRef.current?.setZoom(mapRef.current.getZoom() + step);
  const trips = results.trips;
  const posts = results.posts;
  const seeAllLine = countLine([[trips.length, 'open trip'], [results.counts.reels || 0, 'Reel'], [posts.length, 'post']]);
  const fromName = origin ? placeNameOf(origin.name) : '';

  const routeLine = !routeWanted ? '' : routeState === 'ready' && route
    ? `${formatDistance(route.distance)} · about ${formatDuration(route.duration)} by road`
    : routeState === 'error'
      ? `About ${formatDistance(straightMetres)} apart in a straight line`
      : 'Working out the road route…';

  // The directions sheet is a sibling of the scrim, not inside it: React passes a portal's taps up
  // to its React parents, and a tap in the directions must not reach the scrim and close this sheet.
  return createPortal(
    <>
    <div data-location-sheet={pointState} className={`${APP_FRAME} z-[95] flex items-end justify-center overflow-hidden bg-black/60 cp-fade-in`} onClick={onClose}>
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cp-location-title"
        onClick={(event) => event.stopPropagation()}
        data-location-panel=""
        className="cp-sheet-up box-border flex max-h-[min(86dvh,86%)] w-full min-w-0 max-w-full flex-col overflow-hidden rounded-t-[22px] bg-cp-card text-cp-ink shadow-[0_-1px_0_var(--cp-line),0_-12px_32px_rgba(0,0,0,0.35)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div data-sheet-grab="" {...handleProps} className="shrink-0 touch-none select-none">
          <div className="pb-1 pt-2"><SheetHandle /></div>
          {wide && (
            <button type="button" data-sheet-back="" onClick={onClose} className="mx-4 mb-2 mt-1 flex h-10 items-center gap-1.5 rounded-full bg-white/[0.07] pl-3 pr-4 text-[13px] font-semibold text-cp-ink hover:bg-white/10">
              <ArrowLeft size={16} aria-hidden />Back
            </button>
          )}
          <header className="flex items-start gap-3 px-4 pb-3 pt-1.5">
            <span aria-hidden className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/[0.14] text-cp-link">
              <MapPin size={18} strokeWidth={2} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="cp-location-title" className="m-0 truncate text-[19px] font-bold leading-tight tracking-[-0.02em]">{shortName}</h2>
              <p className="m-0 mt-0.5 truncate text-[13px] text-cp-sub" data-location-detail="">{detail || (pointState === 'none' ? 'Not on the map yet' : 'On the map')}</p>
            </div>
            <button type="button" aria-label="Close" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-cp-sub transition hover:bg-white/10 hover:text-cp-ink active:scale-90 cp-hit"><X size={17} /></button>
          </header>
        </div>

        <div data-location-body="" className="native-scrollbar-hidden min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-2">
          <div className="px-4">
            <div className="relative h-[190px] overflow-hidden rounded-2xl" data-location-map={pointState}>
              {point && googleEnabled() ? (
                <GoogleRouteMap stops={[...(hasPoint(origin) ? [{ ...origin, place_name: origin.name }] : []), { ...point, place_name: shortName }]} height="100%" label={`Map of ${shortName}`} />
              ) : point ? (
                <>
                  <div ref={containerRef} role="region" aria-label={`Map of ${shortName}`} className="cp-map h-full w-full" />
                  <div className="absolute right-2 top-2 z-[500] flex flex-col gap-2">
                    <button type="button" aria-label="Zoom in" onClick={() => zoom(1)} className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white shadow-md active:scale-95 cp-hit"><Plus size={16} /></button>
                    <button type="button" aria-label="Zoom out" onClick={() => zoom(-1)} className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white shadow-md active:scale-95 cp-hit"><Minus size={16} /></button>
                  </div>
                </>
              ) : pointState === 'looking' ? (
                <SkeletonGroup label={`Finding ${shortName} on the map`} className="h-full w-full">
                  <Skeleton className="h-full w-full rounded-2xl" />
                </SkeletonGroup>
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-cp-raised px-6 text-center">
                  <MapPin size={20} aria-hidden className="text-cp-faint" />
                  <p className="m-0 text-[14px] font-semibold text-cp-ink">{shortName} isn’t on the map yet</p>
                  <p className="m-0 text-[12px] text-cp-sub">Trips and posts from there are listed here.</p>
                </div>
              )}
            </div>

            {routeWanted && (
              <p className="m-0 mt-3 flex min-w-0 items-baseline justify-between gap-3 text-[13px]" data-location-route={routeState}>
                <span className="min-w-0 truncate font-semibold text-cp-ink">{fromName} → {shortName}</span>
                <span className="shrink-0 tabular-nums text-cp-sub">{routeLine}</span>
              </p>
            )}

            {flight ? (
              <p className="m-0 mt-3 flex min-h-12 items-center gap-2.5 rounded-xl bg-[#2563EB]/[0.12] px-3.5 py-2.5" data-location-flight="">
                <Plane size={18} aria-hidden className="shrink-0 text-cp-link" />
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-cp-ink">{flight.abroad ? 'International destination' : 'Long distance'}</span>
                  <span className="block text-[12px] tabular-nums text-cp-sub">~{flight.km.toLocaleString('en-IN')} km{flight.fromName ? ` from ${flight.fromName}` : ''} · Flight route</span>
                </span>
              </p>
            ) : <button
              type="button"
              disabled={!point}
              onClick={() => setNavOpen(true)}
              data-location-navigate=""
              className={`${ui.primary} mt-3 h-12 w-full text-[15px]`}
            >
              <Navigation size={17} aria-hidden />Start in-app GPS navigation
            </button>}
          </div>

          <section aria-labelledby="cp-location-trips" className="mt-2 border-t border-cp-line pt-3" data-location-trips={results.status}>
            <h3 id="cp-location-trips" className="m-0 px-4 text-[15px] font-semibold tracking-[-0.01em]">Open trips to {shortName}</h3>
            {results.status === 'loading' ? (
              <SkeletonGroup label="Loading trips" className="space-y-3 px-4 py-3">
                <div className="flex gap-3"><Skeleton className="h-16 w-16 rounded-xl" /><div className="flex-1 space-y-2 pt-1"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /></div></div>
              </SkeletonGroup>
            ) : trips.length ? (
              <ul className="m-0 mt-1 list-none divide-y divide-cp-line p-0">
                {trips.map((trip) => <TripRow key={trip.id} trip={trip} onOpen={(row) => onOpenTrip(row.id)} />)}
              </ul>
            ) : (
              <p className="m-0 px-4 pb-1 pt-1.5 text-[13px] text-cp-sub">{results.status === 'error' ? 'Trips could not be loaded. Close and open the place to try again.' : `No open trips to ${shortName} right now.`}</p>
            )}
          </section>

          {(results.status !== 'ready' || posts.length > 0) && results.status !== 'error' && (
            <section aria-labelledby="cp-location-posts" className="mt-3 border-t border-cp-line pt-3" data-location-posts="">
              <h3 id="cp-location-posts" className="m-0 px-4 text-[15px] font-semibold tracking-[-0.01em]">Travel posts from {shortName}</h3>
              {results.status === 'loading' ? (
                <SkeletonGroup label="Loading posts" className="grid grid-cols-3 gap-1 px-4 pt-2.5">
                  {[0, 1, 2].map((index) => <Skeleton key={index} className="aspect-square w-full rounded-lg" />)}
                </SkeletonGroup>
              ) : (
                <ul className="m-0 grid list-none grid-cols-3 gap-1 px-4 pt-2.5">
                  {posts.map((post) => (
                    <li key={post.id} className="min-w-0">
                      <button type="button" onClick={() => onOpenPost(post.id)} aria-label={`Post by ${post.username || 'a member'}${post.caption ? `: ${post.caption.slice(0, 60)}` : ''}`} data-location-post="" className="block aspect-square w-full overflow-hidden rounded-lg bg-cp-raised active:opacity-80">
                        <img src={post.tileUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {onSeeAll && (
            <div className="px-4 pt-3">
              <button type="button" onClick={() => onSeeAll(shortName)} data-location-search="" className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-white/[0.045] px-3.5 py-2.5 text-left active:bg-white/[0.08]">
                <Search size={17} aria-hidden className="shrink-0 text-cp-faint" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-cp-ink">See all of {shortName} in Search</span>
                  {seeAllLine && <span className="block truncate text-[12px] tabular-nums text-cp-sub">{seeAllLine}</span>}
                </span>
              </button>
            </div>
          )}
        </div>
      </section>
    </div>

      {navOpen && point && (
        <Suspense fallback={null}>
          <InAppNavigationSheet
            destination={{ lat: point.lat, lng: point.lng, name: shortName, mode: 'driving' }}
            fallbackStart={hasPoint(origin) ? { lat: origin.lat, lng: origin.lng, name: fromName } : null}
            onClose={() => setNavOpen(false)}
          />
        </Suspense>
      )}
    </>,
    document.body
  );
}
