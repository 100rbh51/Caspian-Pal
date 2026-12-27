// Directions inside the app, over the phone frame: the road (or walking) route from where you are
// to a trip stop or a shared place, drawn on the OpenStreetMap map with your position as a live
// dot, the distance, the time and each turn. Your position updates while this is open; the next
// turn moves on as you pass each one, and "Recalculate" offers a new route if you leave this one.
// Without your location it shows the way from the trip's start instead. "Open in external maps app"
// hands over to the phone's own maps app (Android geo: link) only when someone taps it.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../tripMap.css';
import { Capacitor } from '@capacitor/core';
import {
  ArrowLeft, ArrowUp, ArrowUpLeft, ArrowUpRight, CornerUpLeft, CornerUpRight, ExternalLink, Flag, LocateFixed, Navigation, RotateCw, Undo2
} from 'lucide-react';
import { APP_FRAME } from '../appFrame';
import { useBackLayer } from '../backStack';
import { removeMap } from './leafletMap';
import { fetchRoute, formatDistance, formatDuration, geoUri, metresBetween, metresFromLine, webDirectionsUrl } from './routing';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors · Route: <a href="https://project-osrm.org" target="_blank" rel="noreferrer">OSRM</a>';
const PASS_METRES = 30;
const OFF_ROUTE_METRES = 90;
const FIRST_FIX_MS = 12_000;

const stepIcon = (step) => {
  if (!step) return Navigation;
  if (step.type === 'arrive') return Flag;
  if (step.type === 'depart') return Navigation;
  if (/roundabout|rotary/.test(step.type)) return RotateCw;
  return {
    left: CornerUpLeft, 'sharp left': CornerUpLeft, 'slight left': ArrowUpLeft,
    right: CornerUpRight, 'sharp right': CornerUpRight, 'slight right': ArrowUpRight,
    uturn: Undo2
  }[step.modifier] || ArrowUp;
};

const fixOf = (position) => ({
  point: [position.coords.latitude, position.coords.longitude],
  accuracy: Number.isFinite(position.coords.accuracy) ? Math.round(position.coords.accuracy) : null
});

// Your position every few seconds while directions are open (high accuracy, foreground only).
async function watchPosition(onFix, onFail) {
  if (Capacitor.isNativePlatform()) {
    const { Geolocation } = await import('@capacitor/geolocation');
    const granted = (state) => state && (state.location === 'granted' || state.coarseLocation === 'granted');
    let permission = await Geolocation.checkPermissions().catch(() => null);
    if (!granted(permission)) permission = await Geolocation.requestPermissions({ permissions: ['location', 'coarseLocation'] }).catch(() => null);
    if (!granted(permission)) throw new Error('denied');
    const id = await Geolocation.watchPosition({ enableHighAccuracy: true, timeout: 20_000, maximumAge: 3_000, minimumUpdateInterval: 2_000 }, (position, error) => {
      if (error) onFail(error);
      else if (position) onFix(fixOf(position));
    });
    return () => { void Geolocation.clearWatch({ id }).catch(() => undefined); };
  }
  const geo = typeof navigator !== 'undefined' ? navigator.geolocation : null;
  if (!geo) throw new Error('unavailable');
  const id = geo.watchPosition((position) => onFix(fixOf(position)), onFail, { enableHighAccuracy: true, maximumAge: 3_000, timeout: 20_000 });
  return () => geo.clearWatch(id);
}

const routeMessage = (error) => {
  const code = String(error?.message || '');
  if (code === 'no-route') return 'No road route was found between these places.';
  if (code === 'busy') return 'The route service is busy. Try again in a moment.';
  return 'The route could not load. Check your connection and try again.';
};

/**
 * destination: { lat, lng, name, mode? ('walking' | 'driving') }.
 * fallbackStart: { lat, lng, name } used when your location is off (the trip's first stop).
 */
export default function InAppNavigationSheet({ destination, fallbackStart = null, onClose }) {
  const target = useMemo(() => [Number(destination.lat), Number(destination.lng)], [destination.lat, destination.lng]);
  const [profile, setProfile] = useState(destination.mode === 'walking' ? 'walking' : 'driving');
  const [me, setMe] = useState(null);
  const [origin, setOrigin] = useState(null);
  const [originKind, setOriginKind] = useState('');
  const [locationNote, setLocationNote] = useState('');
  const [route, setRoute] = useState(null);
  const [routeState, setRouteState] = useState('locating');
  const [routeError, setRouteError] = useState('');
  const [nextIndex, setNextIndex] = useState(1);
  const [offRoute, setOffRoute] = useState(false);
  const [follow, setFollow] = useState(true);
  const [showSteps, setShowSteps] = useState(false);
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({});
  const offCountRef = useRef(0);
  const originKindRef = useRef('');
  const routeRef = useRef(null);
  useEffect(() => { routeRef.current = route; }, [route]);
  const startLat = fallbackStart ? Number(fallbackStart.lat) : NaN;
  const startLng = fallbackStart ? Number(fallbackStart.lng) : NaN;
  useBackLayer(true, onClose);

  // ---- Where you are. The first fix becomes the start of the route; without one, the trip's first
  // stop does (and a fix that arrives later takes over from it once).
  useEffect(() => {
    let stop = null;
    let cancelled = false;
    const hasStart = Number.isFinite(startLat) && Number.isFinite(startLng) && metresBetween([startLat, startLng], target) > 50;
    const fallback = (note) => {
      if (cancelled || originKindRef.current) return;
      if (note) setLocationNote(note);
      if (hasStart) {
        originKindRef.current = 'start';
        setOriginKind('start');
        setOrigin([startLat, startLng]);
      } else {
        setRouteState('error');
        setRouteError('Turn on location to see the way from where you are.');
      }
    };
    const timer = window.setTimeout(() => fallback(hasStart ? 'Still finding your location, so this shows the way from the trip’s start.' : ''), FIRST_FIX_MS);
    const offNote = hasStart ? 'Your location is off, so this shows the way from the trip’s start.' : '';
    watchPosition((fix) => {
      if (cancelled) return;
      setMe(fix);
      // Following along: pass each turn as you reach it, and notice leaving the route.
      const current = routeRef.current;
      if (current && originKindRef.current === 'me') {
        setNextIndex((index) => {
          let next = index;
          while (next < current.steps.length && metresBetween(fix.point, current.steps[next].point) < PASS_METRES) next += 1;
          return next;
        });
        const away = metresFromLine(fix.point, current.line) > OFF_ROUTE_METRES + (fix.accuracy || 0);
        offCountRef.current = away ? offCountRef.current + 1 : 0;
        setOffRoute(offCountRef.current >= 2);
      }
      if (originKindRef.current !== 'me') {
        originKindRef.current = 'me';
        setOriginKind('me');
        setOrigin(fix.point);
        setLocationNote('');
      }
    }, () => fallback(offNote)).then((cleanup) => {
      if (cancelled) cleanup();
      else stop = cleanup;
    }).catch(() => fallback(offNote));
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      stop?.();
    };
  }, [startLat, startLng, target]);

  // ---- The route
  const loadRoute = useCallback(async (from) => {
    setRouteState('routing');
    setRouteError('');
    try {
      const result = await fetchRoute(from, target, profile, { destination: destination.name });
      setRoute(result);
      setNextIndex(1);
      setOffRoute(false);
      offCountRef.current = 0;
      setRouteState('ready');
    } catch (error) {
      setRoute(null);
      setRouteState('error');
      setRouteError(routeMessage(error));
    }
  }, [destination.name, profile, target]);

  useEffect(() => {
    if (!origin) return undefined;
    const timer = window.setTimeout(() => { void loadRoute(origin); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadRoute, origin]);

  // ---- The map
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return undefined;
    const map = L.map(node, { zoomControl: false, attributionControl: true, minZoom: 2, maxZoom: 19, worldCopyJump: true }).setView(target, 13);
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
    map.attributionControl.setPrefix(false);
    layersRef.current.destination = L.marker(target, {
      icon: L.divIcon({ className: 'cp-map-pin is-active', html: '<span></span>', iconSize: [24, 24], iconAnchor: [12, 12] }),
      keyboard: false
    }).addTo(map);
    map.on('dragstart', () => setFollow(false));
    mapRef.current = map;
    const resize = window.setTimeout(() => map.invalidateSize(), 60);
    return () => {
      window.clearTimeout(resize);
      removeMap(map);
      mapRef.current = null;
      layersRef.current = {};
    };
  }, [target]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    layersRef.current.line?.remove();
    layersRef.current.start?.remove();
    layersRef.current.line = null;
    layersRef.current.start = null;
    if (!route?.line?.length) return;
    layersRef.current.line = L.polyline(route.line, { color: '#2563EB', weight: 5, opacity: 0.9, lineJoin: 'round' }).addTo(map);
    if (originKind === 'start' && origin) {
      layersRef.current.start = L.marker(origin, {
        icon: L.divIcon({ className: 'cp-map-pin cp-map-pin-start', html: '<span>1</span>', iconSize: [24, 24], iconAnchor: [12, 12] }),
        keyboard: false
      }).addTo(map);
    }
    map.fitBounds(layersRef.current.line.getBounds(), { padding: [36, 36], animate: false });
  }, [origin, originKind, route]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !me) return;
    if (!layersRef.current.me) {
      layersRef.current.me = L.marker(me.point, {
        icon: L.divIcon({ className: 'cp-nav-me', html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] }),
        keyboard: false,
        zIndexOffset: 1000
      }).addTo(map);
    } else {
      layersRef.current.me.setLatLng(me.point);
    }
    if (follow && route && originKind === 'me') map.panTo(me.point, { animate: true });
  }, [follow, me, originKind, route]);

  const recentre = () => {
    const map = mapRef.current;
    if (!map) return;
    setFollow(true);
    if (me) map.setView(me.point, Math.max(map.getZoom(), 16));
    else if (layersRef.current.line) map.fitBounds(layersRef.current.line.getBounds(), { padding: [36, 36] });
  };

  // ---- What to show
  const steps = route?.steps || [];
  const arrived = route && originKind === 'me' && nextIndex >= steps.length;
  const next = steps[Math.min(nextIndex, steps.length - 1)] || null;
  const toNext = me && next && originKind === 'me' ? metresBetween(me.point, next.point) : next ? steps[Math.max(0, nextIndex - 1)]?.distance : 0;
  const remaining = route ? (originKind === 'me' && me && next
    ? toNext + steps.slice(nextIndex).reduce((sum, step) => sum + step.distance, 0)
    : route.distance) : 0;
  const remainingTime = route && route.distance ? route.duration * Math.min(1, remaining / route.distance) : 0;
  const native = Capacitor.isNativePlatform();
  const externalHref = native ? geoUri(target[0], target[1], destination.name) : webDirectionsUrl(target[0], target[1], profile);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Directions to ${destination.name}`} data-nav-sheet={routeState} className={`${APP_FRAME} z-[96] flex flex-col bg-cp-bg text-cp-ink`}>
      <header className="safe-top flex shrink-0 items-center gap-2 border-b-[0.5px] border-white/[0.1] px-2 pb-2">
        <button type="button" aria-label="Close directions" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-white/[0.06] cp-hit"><ArrowLeft size={21} /></button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-bold leading-tight">{destination.name}</p>
          <p data-nav-summary="" className="truncate text-[12px] text-cp-sub">
            {route ? `${formatDistance(remaining)} · ${formatDuration(remainingTime)} ${profile === 'walking' ? 'on foot' : 'by road'}` : routeState === 'error' ? 'No route yet' : 'Finding the route…'}
          </p>
        </div>
        <div role="radiogroup" aria-label="How you travel" className="flex shrink-0 rounded-full bg-white/[0.06] p-0.5">
          {[['driving', 'Drive'], ['walking', 'Walk']].map(([key, label]) => (
            <button key={key} type="button" role="radio" aria-checked={profile === key} data-nav-profile={key} onClick={() => setProfile(key)} className={`h-9 rounded-full px-3 text-[12px] font-semibold transition cp-hit ${profile === key ? 'bg-[#2563EB] text-white' : 'text-cp-sub'}`}>{label}</button>
          ))}
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <div ref={containerRef} role="region" aria-label={`Map of the route to ${destination.name}`} className="cp-map h-full w-full" />
        <button type="button" aria-label={me ? 'Centre on my location' : 'Show the whole route'} data-nav-recentre="" onClick={recentre} className={`absolute right-3 top-3 z-[500] flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white shadow-md active:scale-95 ${follow && me ? 'text-[#60A5FA]' : ''}`}>
          <LocateFixed size={18} />
        </button>
        {offRoute && (
          <button type="button" data-nav-recalculate="" onClick={() => { if (me) void loadRoute(me.point); }} className="absolute left-1/2 top-3 z-[500] h-10 -translate-x-1/2 rounded-full bg-[#2563EB] px-4 text-[13px] font-semibold text-white shadow-md active:scale-95">
            Off the route · Recalculate
          </button>
        )}
      </div>

      <section aria-label="Directions" className="shrink-0 border-t-[0.5px] border-white/[0.1] bg-cp-card px-4 pt-3" style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}>
        {routeState === 'ready' && route ? (
          <>
            <div data-nav-next="" className="flex items-center gap-3">
              <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white">{React.createElement(arrived ? Flag : stepIcon(next), { size: 22 })}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-bold leading-snug">{arrived ? `You have arrived at ${destination.name}` : next?.text}</p>
                {!arrived && toNext > 0 && <p className="text-[12px] tabular-nums text-cp-sub">{originKind === 'me' ? 'In ' : ''}{formatDistance(toNext)}</p>}
              </div>
            </div>
            {(locationNote || (me?.accuracy && me.accuracy > 60)) && (
              <p data-nav-note="" className="mt-2 text-[12px] text-cp-sub">{locationNote || `Your location is approximate (about ${formatDistance(me.accuracy)}).`}</p>
            )}
            <button type="button" aria-expanded={showSteps} data-nav-steps-toggle="" onClick={() => setShowSteps((value) => !value)} className="mt-2 flex min-h-11 w-full items-center justify-between border-t-[0.5px] border-white/[0.08] text-[13px] font-semibold text-cp-link-soft">
              <span>{showSteps ? 'Hide steps' : `All steps (${steps.length})`}</span>
              <span className="text-cp-faint">{formatDistance(route.distance)} total</span>
            </button>
            {showSteps && (
              <ol data-nav-steps="" className="native-scrollbar-hidden max-h-[30dvh] divide-y-[0.5px] divide-white/[0.08] overflow-y-auto overscroll-contain">
                {steps.map((step, index) => {
                  const Icon = stepIcon(step);
                  return (
                    <li key={`${index}-${step.point.join(',')}`} className={`flex items-center gap-3 py-2.5 ${index < nextIndex && originKind === 'me' ? 'opacity-45' : ''}`}>
                      <Icon size={16} aria-hidden className="shrink-0 text-cp-link" />
                      <span className="min-w-0 flex-1 text-[13px] leading-snug">{step.text}</span>
                      {step.distance > 0 && <span className="shrink-0 text-[11px] tabular-nums text-cp-faint">{formatDistance(step.distance)}</span>}
                    </li>
                  );
                })}
              </ol>
            )}
          </>
        ) : routeState === 'error' ? (
          <div data-nav-error="" className="py-1">
            <p role="alert" className="text-[14px] font-semibold">{routeError}</p>
            {origin && <button type="button" onClick={() => void loadRoute(origin)} className="mt-1 min-h-11 text-[13px] font-semibold text-cp-link-soft">Try again</button>}
          </div>
        ) : (
          <p className="py-2 text-[14px] text-cp-sub">{routeState === 'locating' ? (locationNote || 'Finding your location…') : 'Finding the route…'}</p>
        )}
        <a
          href={externalHref}
          {...(native ? {} : { target: '_blank', rel: 'noreferrer' })}
          data-nav-external=""
          className="mt-2 flex h-11 items-center justify-center gap-2 rounded-full border-[0.5px] border-white/[0.14] text-[13px] font-semibold text-cp-ink-2 active:bg-white/[0.06]"
        >
          <ExternalLink size={15} aria-hidden />Open in external maps app
        </a>
      </section>
    </div>,
    document.body
  );
}
