// The vector map drawing library, split out so it loads only with a map.
import L from 'leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import '@maplibre/maplibre-gl-leaflet';
import 'maplibre-gl/dist/maplibre-gl.css';
import { guardRemovedMap } from './trips/leafletMap';

setWorkerUrl(workerUrl);

export const vectorLayer = (options) => guardRemovedMap(L.maplibreGL(options));
