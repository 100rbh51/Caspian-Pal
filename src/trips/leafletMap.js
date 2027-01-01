import L from 'leaflet';
// The vector layer answers a zoom or resize on the next frame, and does not check that it is still
// on a map. Switching tabs can remove the map in between, so each late step checks first. This must
// run before the layer is added, because the layer binds these methods as it is added.
export function guardRemovedMap(layer) {
  const { _zoomEnd: zoomEnd } = layer;
  layer._zoomEnd = function guardedZoomEnd() {
    if (this._map && this._glMap) zoomEnd.call(this);
  };
  // The plugin's own _transitionEnd, with the check inside the frame it waits for.
  layer._transitionEnd = function guardedTransitionEnd() {
    requestAnimationFrame(() => {
      const map = this._map;
      if (!map || !this._glMap) return;
      const zoom = map.getZoom();
      const center = map.getCenter();
      const offset = map.latLngToContainerPoint(map.getBounds().getNorthWest());
      this._resizeContainer();
      L.DomUtil.setTransform(this._glMap._actualCanvas, offset, 1);
      this._glMap.once('moveend', () => this._zoomEnd());
      this._glMap.jumpTo({ center, zoom: zoom - 1 });
    });
  };
  return layer;
}

// Leaflet finishes a zoom animation on a 250 ms timer. If the map is removed inside that window
// (a sheet closed right after the map moved), the timer runs on a map that is gone and throws.
// removeMap ends a running zoom first, so the timer finds nothing left to do.
export function removeMap(map) {
  if (!map) return;
  map.stop();
  if (map._animatingZoom && typeof map._onZoomTransitionEnd === 'function') map._onZoomTransitionEnd();
  map.remove();
}
