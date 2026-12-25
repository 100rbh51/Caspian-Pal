// Leaflet finishes a zoom animation on a 250 ms timer. If the map is removed inside that window
// (a sheet closed right after the map moved), the timer runs on a map that is gone and throws.
// removeMap ends a running zoom first, so the timer finds nothing left to do.
export function removeMap(map) {
  if (!map) return;
  map.stop();
  if (map._animatingZoom && typeof map._onZoomTransitionEnd === 'function') map._onZoomTransitionEnd();
  map.remove();
}
