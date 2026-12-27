// The trip route on an OpenStreetMap map (Leaflet). Loaded only when a trip with a route, or the
// route builder, is on screen. Numbered pins mark the stops; legs are drawn by how you travel:
// flights as arcs, trains dashed, roads solid, treks dotted, sea crossings in long dashes. Lines
// join the stops directly; they do not follow roads or rail lines.
//
// Small maps stay still so the sheet around them scrolls normally (the + and - buttons zoom).
// "Full screen" lets you pan and pinch. With onPick, tapping the map drops a pin there.
//
// live: companions sharing their location, drawn as initials badges with a pulsing ring while
// fresh and how long ago they updated. They sit on their own layer and do not move the route's
// framing; the people button frames them instead. directions: { onOpen, label }, a Directions
// button that opens turn-by-turn directions inside the app.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './tripMap.css';
import { LocateFixed, Maximize2, Minimize2, Minus, Navigation, Plus, Users } from 'lucide-react';
import { useBackLayer } from './backStack';
import { legPoints, stopHasPoint } from './tripRoute';
import { removeMap } from './trips/leafletMap';

const MODE_STYLES = {
  flight: { color: '#60A5FA', weight: 2.5, dashArray: '6 7' },
  train: { color: '#2563EB', weight: 3, dashArray: '12 6' },
  road: { color: '#2563EB', weight: 3.5 },
  trek: { color: '#10B981', weight: 3.5, dashArray: '1 8', lineCap: 'round' },
  sea: { color: '#06B6D4', weight: 3, dashArray: '14 8' }
};
const INDIA = { center: [22.6, 79.2], zoom: 4 };
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';
const GESTURES = ['dragging', 'touchZoom', 'doubleClickZoom', 'scrollWheelZoom', 'boxZoom', 'keyboard'];

// Each stop's longitude moved by a whole turn when that makes the leg from the stop before it
// shorter, so pins and lines agree on a route across the Pacific.
const displayStops = (stops) => {
  let previous = null;
  return stops.map((stop, index) => {
    if (!stopHasPoint(stop)) return { ...stop, index, point: null };
    let lng = Number(stop.lng);
    if (previous !== null) {
      while (lng - previous > 180) lng -= 360;
      while (previous - lng > 180) lng += 360;
    }
    previous = lng;
    return { ...stop, index, point: [Number(stop.lat), lng] };
  });
};

const iconFor = (index, active) => L.divIcon({
  className: `cp-map-pin${index === 0 ? ' cp-map-pin-start' : ''}${active ? ' is-active' : ''}`,
  html: `<span>${index + 1}</span>`,
  iconSize: [24, 24],
  iconAnchor: [12, 12]
});

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const liveIconKey = (pin) => `${pin.initials}|${pin.short}|${pin.fresh}|${pin.me}`;
const liveIconFor = (pin) => L.divIcon({
  className: `cp-live-pin${pin.fresh ? ' is-fresh' : ''}${pin.me ? ' is-me' : ''}`,
  html: `<span class="cp-live-badge">${escapeHtml(pin.initials)}</span><span class="cp-live-time">${escapeHtml(pin.me ? 'You' : pin.short || 'live')}</span>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15]
});

// Moves a longitude by whole turns to sit nearest the route (whose pins may have been moved too).
const nearLng = (lng, around) => {
  let value = lng;
  if (around === null) return value;
  while (value - around > 180) value -= 360;
  while (around - value > 180) value += 360;
  return value;
};

export default function TripRouteMap({
  stops = [], height = 190, onPick = null, activeIndex = -1, label = 'Trip route map', title = 'Route',
  live = [], directions = null, focus = null
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const liveLayerRef = useRef(null);
  const liveMarkersRef = useRef(new Map());
  const onPickRef = useRef(onPick);
  const [expanded, setExpanded] = useState(false);
  // What the frame button shows next on the small map, where there is room for one: the whole
  // route or the companions. Full screen has both buttons.
  const [framing, setFraming] = useState('route');
  useEffect(() => { onPickRef.current = onPick; }, [onPick]);
  // Leaving full screen frames the route again, so the small map's button starts from there too.
  const collapse = () => { setExpanded(false); setFraming('route'); };
  useBackLayer(expanded, collapse);

  const shown = useMemo(() => displayStops(stops), [stops]);
  const points = useMemo(() => shown.filter((stop) => stop.point).map((stop) => stop.point), [shown]);
  const pointsKey = points.map((point) => point.map((value) => value.toFixed(4)).join(',')).join(';');
  const routeLng = points.length ? points.reduce((sum, point) => sum + point[1], 0) / points.length : null;
  const livePoints = useMemo(() => live
    .filter((pin) => Number.isFinite(pin.lat) && Number.isFinite(pin.lng))
    .map((pin) => ({ ...pin, point: [pin.lat, nearLng(pin.lng, routeLng)] })), [live, routeLng]);
  const bottomRoom = directions ? 46 : 34;

  const fit = (animate = false) => {
    const map = mapRef.current;
    if (!map) return;
    // The zoom buttons sit on the right, so pins keep clear of them.
    const drawn = layerRef.current?.getLayers().length ? layerRef.current.getBounds() : null;
    if (points.length > 1) map.fitBounds(drawn?.isValid() ? drawn : L.latLngBounds(points), { paddingTopLeft: [28, 28], paddingBottomRight: [60, bottomRoom], maxZoom: 10, animate });
    else if (points.length === 1) map.setView(points[0], 8, { animate });
    else if (livePoints.length) showCompanions(animate);
    else map.setView(INDIA.center, INDIA.zoom, { animate });
  };
  function showCompanions(animate = true) {
    const map = mapRef.current;
    if (!map || !livePoints.length) return;
    if (livePoints.length === 1) map.setView(livePoints[0].point, 14, { animate });
    else map.fitBounds(L.latLngBounds(livePoints.map((pin) => pin.point)), { paddingTopLeft: [36, 36], paddingBottomRight: [60, bottomRoom + 12], maxZoom: 15, animate });
  }
  const fitRef = useRef(fit);
  useEffect(() => { fitRef.current = fit; });

  // The map itself, made once.
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return undefined;
    const map = L.map(element, {
      zoomControl: false,
      attributionControl: true,
      worldCopyJump: true,
      minZoom: 0,
      maxZoom: 17,
      zoomSnap: 0.5,
      ...Object.fromEntries(GESTURES.map((gesture) => [gesture, false]))
    });
    map.attributionControl.setPrefix(false);
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
    layerRef.current = L.featureGroup().addTo(map);
    liveLayerRef.current = L.layerGroup().addTo(map);
    map.setView(INDIA.center, INDIA.zoom);
    map.on('click', (event) => {
      const pick = onPickRef.current;
      if (!pick) return;
      pick({ lat: event.latlng.lat, lng: L.Util.wrapNum(event.latlng.lng, [-180, 180], true) });
    });
    let sized = element.clientWidth > 0 && element.clientHeight > 0;
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      map.invalidateSize();
      const now = element.clientWidth > 0 && element.clientHeight > 0;
      if (now && !sized) fitRef.current(false);
      sized = now;
    }) : null;
    observer?.observe(element);
    mapRef.current = map;
    const liveMarkers = liveMarkersRef.current;
    return () => {
      observer?.disconnect();
      removeMap(map);
      mapRef.current = null;
      layerRef.current = null;
      liveLayerRef.current = null;
      liveMarkers.clear();
    };
  }, []);

  // Pins and legs.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    shown.forEach((stop, index) => {
      if (index === 0 || !stop.point) return;
      const from = shown[index - 1];
      if (!from?.point) return;
      const mode = stop.travel_mode || 'road';
      L.polyline(
        legPoints({ lat: from.point[0], lng: from.point[1] }, { lat: stop.point[0], lng: stop.point[1] }, mode),
        { ...MODE_STYLES[mode] || MODE_STYLES.road, opacity: 0.95, interactive: false }
      ).addTo(layer);
    });
    shown.forEach((stop) => {
      if (!stop.point) return;
      L.marker(stop.point, { icon: iconFor(stop.index, stop.index === activeIndex), interactive: false, keyboard: false, title: stop.place_name })
        .addTo(layer);
    });
  }, [activeIndex, shown]);

  // Companions sharing their location. Markers are kept and moved, so pins glide rather than blink.
  useEffect(() => {
    const layer = liveLayerRef.current;
    if (!layer) return;
    const markers = liveMarkersRef.current;
    const seen = new Set();
    livePoints.forEach((pin) => {
      seen.add(pin.id);
      const key = liveIconKey(pin);
      const current = markers.get(pin.id);
      if (current) {
        current.marker.setLatLng(pin.point);
        if (current.key !== key) current.marker.setIcon(liveIconFor(pin));
        current.key = key;
        return;
      }
      const marker = L.marker(pin.point, {
        icon: liveIconFor(pin), interactive: false, keyboard: false, zIndexOffset: pin.me ? 900 : 1000, title: `${pin.name}: ${pin.label}`
      }).addTo(layer);
      markers.set(pin.id, { marker, key });
    });
    markers.forEach((entry, id) => {
      if (seen.has(id)) return;
      entry.marker.remove();
      markers.delete(id);
    });
  }, [livePoints]);

  // Frame the route when its places change (not when only names or dates do).
  useEffect(() => { fitRef.current(false); }, [pointsKey]);
  // With no stops on the map, frame the companions once they appear.
  const liveOnly = !points.length && livePoints.length > 0;
  useEffect(() => { if (liveOnly) fitRef.current(false); }, [liveOnly]);

  // A place to look at before it has a pin.
  useEffect(() => { if (focus && mapRef.current) mapRef.current.setView([focus.lat, focus.lng], focus.zoom || 13, { animate: false }); }, [focus]);

  // Full screen: pan and pinch; small: still, so the page scrolls.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    GESTURES.forEach((gesture) => { if (map[gesture]) map[gesture][expanded ? 'enable' : 'disable'](); });
    const frame = window.requestAnimationFrame(() => {
      map.invalidateSize();
      fitRef.current(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [expanded]);

  const control = 'cp-hit pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white shadow-md transition active:scale-90';
  return (
    <div
      className={expanded
        ? 'fixed inset-0 z-[96] mx-auto flex w-full max-w-[min(100vw,430px)] flex-col bg-cp-bg'
        : 'relative w-full overflow-clip rounded-2xl border border-white/[0.08]'}
      style={expanded ? undefined : { height }}
      data-trip-map={expanded ? 'expanded' : 'inline'}
    >
      {expanded && (
        <div className="safe-top flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-cp-card px-4 pb-2.5 pt-2.5">
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold">{title}</p>
            <p className="truncate text-[11px] text-cp-sub">{onPick ? 'Tap the map to drop a pin for the next stop' : 'Drag to move, pinch to zoom'}</p>
          </div>
          <button type="button" onClick={collapse} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-xs font-semibold text-cp-ink active:scale-95 cp-hit">
            <Minimize2 size={15} />Done
          </button>
        </div>
      )}
      <div className={`cp-map relative min-h-0 ${expanded ? 'flex-1' : 'h-full'}`}>
        <div ref={containerRef} role="region" aria-label={label} className="h-full w-full" />
        {/* Full screen sits in its own corner, so the zoom stack stays short enough for the small map
            and every control keeps a 44px tap area clear of its neighbours. */}
        {!expanded && (
          <div className="pointer-events-none absolute left-2 top-2 z-[500]">
            <button type="button" aria-label="Open the map full screen" onClick={() => setExpanded(true)} className={control}><Maximize2 size={14} /></button>
          </div>
        )}
        <div className="pointer-events-none absolute right-2 top-2 z-[500] flex flex-col gap-3">
          <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()} className={control}><Plus size={15} /></button>
          <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()} className={control}><Minus size={15} /></button>
          {points.length > 0 && (expanded || !livePoints.length || framing === 'companions') && (
            <button type="button" aria-label="Show the whole route" data-map-route="" onClick={() => { fit(true); setFraming('route'); }} className={control}><LocateFixed size={14} /></button>
          )}
          {livePoints.length > 0 && (expanded || !points.length || framing === 'route') && (
            <button type="button" aria-label="Show trip companions on the map" data-map-companions="" onClick={() => { showCompanions(true); setFraming('companions'); }} className={`${control} border-emerald-400/60`}><Users size={14} /></button>
          )}
        </div>
        {directions?.onOpen && (
          <button
            type="button"
            onClick={directions.onOpen}
            aria-label={directions.label || 'Directions'}
            data-open-in-maps="map"
            className="absolute bottom-2 left-2 z-[500] flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-black/65 px-3 text-[11px] font-bold text-white shadow-md active:scale-95 cp-hit"
          >
            <Navigation size={13} />Directions
          </button>
        )}
        {!points.length && !livePoints.length && (
          <p className="pointer-events-none absolute inset-x-3 bottom-6 z-[500] rounded-xl bg-black/60 px-3 py-2 text-center text-[11px] font-medium text-white">
            {onPick ? 'Search for a place or tap the map to add your first stop' : 'No places on the map yet'}
          </p>
        )}
      </div>
    </div>
  );
}
