// The right-hand pane of Trips on laptops: every listed trip pinned on a map, and a preview of the
// trip whose card is under the pointer or has focus. Places come from the trip's saved stops, or
// the built-in place list; nothing is looked up online here.
import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../tripMap.css';
import { ChevronRight, ShieldCheck } from 'lucide-react';
import { addBaseLayer } from '../mapTiles';
import { removeMap } from './leafletMap';
import { routeForTrip, stopHasPoint } from '../tripRoute';
import { formatDateRange, formatINR, placeNameOf, seatsLabel, tripTitleOf } from '../tripUtils';
import { equalShare, estimateTotalOf, formatMoney, groupSizeOf } from '../tripMoney';
import { tripCoverFor } from './tripCovers';

const INDIA = { center: [22.6, 79.2], zoom: 4 };
const pin = (active) => L.divIcon({ className: `cp-map-pin${active ? ' is-active' : ' cp-map-pin-start'}`, html: '<span></span>', iconSize: active ? [22, 22] : [14, 14] });

export default function TripsMapPanel({ trips, stopsByTrip, activeId, profiles, onActive, onOpen }) {
  const elementRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const onActiveRef = useRef(onActive);
  useEffect(() => { onActiveRef.current = onActive; });

  const routes = useMemo(() => trips.map((trip) => ({
    id: trip.id,
    title: tripTitleOf(trip),
    points: routeForTrip(trip, stopsByTrip[trip.id]).stops.filter(stopHasPoint).map((stop) => [Number(stop.lat), Number(stop.lng)])
  })), [stopsByTrip, trips]);
  const placed = routes.filter((route) => route.points.length);
  const active = trips.find((trip) => trip.id === activeId) || trips[0] || null;
  const activeKey = active?.id || '';
  const missing = routes.length - placed.length;

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return undefined;
    const map = L.map(element, { zoomControl: true, scrollWheelZoom: false, zoomSnap: 0.5, minZoom: 3, maxZoom: 17 });
    map.attributionControl.setPrefix(false);
    map.setView(INDIA.center, INDIA.zoom);
    addBaseLayer(map);
    layerRef.current = L.featureGroup().addTo(map);
    mapRef.current = map;
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(element);
    return () => {
      observer.disconnect();
      removeMap(map);
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  // Pins for every trip, the line and stops for the previewed one, framed on it.
  const drawKey = JSON.stringify([activeKey, placed.map((route) => [route.id, route.points])]);
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const [shownId, list] = JSON.parse(drawKey);
    const chosen = list.find(([id]) => id === shownId);
    list.forEach(([id, points]) => {
      if (id === shownId) return;
      L.marker(points.at(-1), { icon: pin(false), keyboard: false }).on('click', () => onActiveRef.current(id)).addTo(layer);
    });
    if (chosen) {
      const points = chosen[1];
      if (points.length > 1) L.polyline(points, { color: '#2563EB', weight: 4, interactive: false }).addTo(layer);
      points.forEach((point, index) => L.marker(point, { icon: pin(index > 0 || points.length === 1), keyboard: false, interactive: false, zIndexOffset: 500 }).addTo(layer));
    }
    const frame = chosen ? chosen[1] : list.map(([, points]) => points.at(-1));
    const animate = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (frame.length > 1) map.fitBounds(L.latLngBounds(frame), { padding: [48, 48], maxZoom: 9, animate });
    else if (frame.length === 1) map.setView(frame[0], 7, { animate });
    else map.setView(INDIA.center, INDIA.zoom, { animate: false });
  }, [drawKey]);

  const total = active ? estimateTotalOf(active) : 0;
  const host = active ? profiles[active.creator_id] : null;
  const stops = active ? routeForTrip(active, stopsByTrip[active.id]).stops.map((stop) => placeNameOf(stop.place_name)).filter(Boolean) : [];

  return (
    <aside aria-label="Trip map and preview" className="flex w-[38%] min-w-0 shrink-0 flex-col gap-3 border-l border-cp-line p-4" data-trips-map="">
      <div className="cp-map relative min-h-0 flex-1 overflow-hidden rounded-3xl border border-cp-line">
        <div ref={elementRef} role="region" aria-label="Map of the listed trips" className="h-full w-full" />
        {missing > 0 && <p className="pointer-events-none absolute left-3 top-3 z-[500] m-0 rounded-full bg-black/70 px-3 py-1 text-[11px] font-semibold text-white">{missing} trip{missing === 1 ? '' : 's'} not placed on the map</p>}
      </div>
      {active ? (
        <div className="cp-dock-glass flex shrink-0 gap-3.5 rounded-3xl p-3.5" data-trip-preview={active.id} aria-live="polite">
          <img src={tripCoverFor(active.destination, active.origin_city, active.cover_url)} alt="" className="h-28 w-28 shrink-0 rounded-2xl object-cover" />
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[16px] font-bold text-cp-ink">{tripTitleOf(active)}</p>
            <p className="m-0 mt-0.5 line-clamp-2 text-[13px] text-cp-sub">{stops.join(' → ')}</p>
            <p className="m-0 mt-0.5 truncate text-[12.5px] tabular-nums text-cp-sub">{formatDateRange(active)} · {seatsLabel(active)}</p>
            <p className="m-0 mt-0.5 flex min-w-0 items-center gap-1 text-[12.5px] text-cp-sub">
              {host?.is_verified && <ShieldCheck size={13} aria-hidden className="shrink-0 text-cp-link" />}
              <span className="truncate">{host?.is_verified ? 'ID verified host' : 'Hosted by'} {host?.username || 'traveller'}</span>
            </p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="m-0 truncate tabular-nums"><span className="text-[18px] font-extrabold text-cp-ink">{total ? formatMoney(equalShare(total, groupSizeOf(active))) : formatINR(active.budget_per_person)}</span><span className="text-[12px] text-cp-sub"> / person</span></p>
              <button type="button" onClick={() => onOpen(active.id)} data-preview-open="" className="cp-hit inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-[#2563EB] px-4 text-[13px] font-semibold text-white">View trip<ChevronRight size={14} aria-hidden /></button>
            </div>
          </div>
        </div>
      ) : (
        <p className="cp-dock-glass m-0 shrink-0 rounded-3xl p-4 text-[13px] text-cp-sub">Trips you list here show on the map, with a preview of the one you point at.</p>
      )}
    </aside>
  );
}
