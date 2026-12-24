// The trip route on an OpenStreetMap map (Leaflet). Loaded only when a trip with a route, or the
// route builder, is on screen. Numbered pins mark the stops; legs are drawn by how you travel:
// flights as arcs, trains dashed, roads solid, treks dotted, sea crossings in long dashes. Lines
// join the stops directly; they do not follow roads or rail lines.
//
// Small maps stay still so the sheet around them scrolls normally (the + and - buttons zoom).
// "Full screen" lets you pan and pinch. With onPick, tapping the map drops a pin there.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './tripMap.css';
import { LocateFixed, Maximize2, Minimize2, Minus, Plus } from 'lucide-react';
import { useBackLayer } from './backStack';
import { legPoints, stopHasPoint } from './tripRoute';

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

export default function TripRouteMap({
  stops = [], height = 190, onPick = null, activeIndex = -1, label = 'Trip route map', title = 'Route'
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const onPickRef = useRef(onPick);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { onPickRef.current = onPick; }, [onPick]);
  useBackLayer(expanded, () => setExpanded(false));

  const shown = useMemo(() => displayStops(stops), [stops]);
  const points = useMemo(() => shown.filter((stop) => stop.point).map((stop) => stop.point), [shown]);
  const pointsKey = points.map((point) => point.map((value) => value.toFixed(4)).join(',')).join(';');

  const fit = (animate = false) => {
    const map = mapRef.current;
    if (!map) return;
    // The zoom buttons sit on the right, so pins keep clear of them.
    const drawn = layerRef.current?.getLayers().length ? layerRef.current.getBounds() : null;
    if (points.length > 1) map.fitBounds(drawn?.isValid() ? drawn : L.latLngBounds(points), { paddingTopLeft: [28, 28], paddingBottomRight: [60, 34], maxZoom: 10, animate });
    else if (points.length === 1) map.setView(points[0], 8, { animate });
    else map.setView(INDIA.center, INDIA.zoom, { animate });
  };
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
    return () => {
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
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


  // Frame the route when its places change (not when only names or dates do).
  useEffect(() => { fitRef.current(false); }, [pointsKey]);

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

  const control = 'pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white shadow-md transition active:scale-90';
  return (
    <div
      className={expanded
        ? 'fixed inset-0 z-[96] mx-auto flex w-full max-w-[min(100vw,430px)] flex-col bg-cp-bg'
        : 'relative w-full overflow-hidden rounded-2xl border border-white/[0.08]'}
      style={expanded ? undefined : { height }}
      data-trip-map={expanded ? 'expanded' : 'inline'}
    >
      {expanded && (
        <div className="safe-top flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-cp-card px-4 pb-2.5 pt-2.5">
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold">{title}</p>
            <p className="truncate text-[11px] text-cp-sub">{onPick ? 'Tap the map to drop a pin for the next stop' : 'Drag to move, pinch to zoom'}</p>
          </div>
          <button type="button" onClick={() => setExpanded(false)} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-xs font-semibold text-cp-ink active:scale-95">
            <Minimize2 size={15} />Done
          </button>
        </div>
      )}
      <div className={`cp-map relative min-h-0 ${expanded ? 'flex-1' : 'h-full'}`}>
        <div ref={containerRef} role="region" aria-label={label} className="h-full w-full" />
        <div className="pointer-events-none absolute right-2 top-2 z-[500] flex flex-col gap-1.5">
          {!expanded && (
            <button type="button" aria-label="Open the map full screen" onClick={() => setExpanded(true)} className={control}><Maximize2 size={14} /></button>
          )}
          <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()} className={control}><Plus size={15} /></button>
          <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()} className={control}><Minus size={15} /></button>
          {points.length > 0 && (
            <button type="button" aria-label="Show the whole route" onClick={() => fit(true)} className={control}><LocateFixed size={14} /></button>
          )}
        </div>
        {!points.length && (
          <p className="pointer-events-none absolute inset-x-3 bottom-6 z-[500] rounded-xl bg-black/60 px-3 py-2 text-center text-[11px] font-medium text-white">
            {onPick ? 'Search for a place or tap the map to add your first stop' : 'No places on the map yet'}
          </p>
        )}
      </div>
    </div>
  );
}
