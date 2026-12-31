// The base map. CARTO's English-labelled tiles (Voyager in light, Dark Matter in dark) need a free
// key: VITE_CARTO_BASEMAPS_KEY. Without one they only say "API key required", so the app keeps the
// OpenStreetMap tiles, whose labels are in each region's own script.
import L from 'leaflet';

const KEY = String(import.meta.env.VITE_CARTO_BASEMAPS_KEY || '').trim();
const OSM = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const CARTO = '© <a href="https://carto.com/attributions" target="_blank" rel="noreferrer">CARTO</a>';

export function addBaseLayer(map, { maxZoom = 19 } = {}) {
  if (!KEY) return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom, attribution: `${OSM} contributors` }).addTo(map);
  const style = document.documentElement.dataset.theme === 'light' ? 'voyager' : 'dark_all';
  // Its dark tiles are already dark: tripMap.css must not invert them.
  map.getContainer().classList.add('cp-map-carto');
  return L.tileLayer(`https://{s}.basemaps.cartocdn.com/rastertiles/${style}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(KEY)}`, {
    maxZoom, subdomains: 'abcd', attribution: `${OSM} contributors, ${CARTO}`
  }).addTo(map);
}
