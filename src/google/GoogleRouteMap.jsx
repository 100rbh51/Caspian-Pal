// The route on a Google map, for builds with a Google key: numbered stops, lines between them and,
// with onPick, a tap that drops a pin.
import React, { useEffect, useRef } from 'react';
import { Navigation } from 'lucide-react';
import { stopHasPoint } from '../tripRoute';
import { loadGoogle } from './googleMaps';

const INDIA = { lat: 22.6, lng: 79.2 };

export default function GoogleRouteMap({ stops = [], height = 190, onPick = null, focus = null, label = 'Trip route map', directions = null }) {
  const nodeRef = useRef(null);
  const mapRef = useRef(null);
  const drawnRef = useRef([]);
  const onPickRef = useRef(onPick);
  useEffect(() => { onPickRef.current = onPick; }, [onPick]);
  const points = stops.filter(stopHasPoint).map((stop) => ({ lat: Number(stop.lat), lng: Number(stop.lng), name: stop.place_name }));
  const pointsKey = points.map((point) => `${point.lat},${point.lng}`).join(';');

  const draw = () => {
    const google = window.google;
    const map = mapRef.current;
    if (!map) return;
    drawnRef.current.forEach((item) => item.setMap(null));
    drawnRef.current = points.map((point, index) => new google.maps.Marker({ map, position: point, label: { text: String(index + 1), color: '#fff', fontWeight: '700' }, title: point.name }));
    if (points.length > 1) {
      drawnRef.current.push(new google.maps.Polyline({ map, path: points, geodesic: true, strokeColor: '#2563EB', strokeWeight: 3 }));
      const bounds = new google.maps.LatLngBounds();
      points.forEach((point) => bounds.extend(point));
      map.fitBounds(bounds, 40);
    } else if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(10);
    }
  };
  const drawRef = useRef(draw);
  useEffect(() => { drawRef.current = draw; });

  useEffect(() => {
    let live = true;
    loadGoogle().then((google) => {
      if (!live || !nodeRef.current) return;
      const map = new google.maps.Map(nodeRef.current, { center: INDIA, zoom: 4, mapTypeControl: false, streetViewControl: false, gestureHandling: 'cooperative', clickableIcons: false });
      map.addListener('click', (event) => onPickRef.current?.({ lat: event.latLng.lat(), lng: event.latLng.lng() }));
      mapRef.current = map;
      drawRef.current();
    }).catch(() => undefined);
    return () => { live = false; mapRef.current = null; };
  }, []);

  useEffect(() => { drawRef.current(); }, [pointsKey]);
  useEffect(() => {
    if (!focus || !mapRef.current) return;
    mapRef.current.setCenter({ lat: focus.lat, lng: focus.lng });
    mapRef.current.setZoom(focus.zoom || 13);
  }, [focus]);

  return (
    <div className="relative w-full overflow-clip rounded-2xl border border-white/[0.08]" style={{ height }} data-trip-map="google">
      <div ref={nodeRef} role="region" aria-label={label} className="h-full w-full" />
      {directions?.onOpen && (
        <button type="button" onClick={directions.onOpen} aria-label={directions.label || 'Directions'} data-open-in-maps="map" className="absolute bottom-6 left-2 flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-black/65 px-3 text-[11px] font-bold text-white cp-hit">
          <Navigation size={13} />Directions
        </button>
      )}
    </div>
  );
}
