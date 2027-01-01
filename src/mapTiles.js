// The base map: vector tiles from OpenFreeMap (OpenStreetMap data, no key), with every label in
// English or Hindi, whichever the person picks on the map. Dark style in dark mode. If the browser
// cannot draw vector maps, the plain OpenStreetMap tiles are used instead.
import L from 'leaflet';

const OSM = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';
const VECTOR = '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> © OpenMapTiles';
const LANG_KEY = 'cp-map-lang';
const LANG_EVENT = 'cp-map-lang';

export const mapLang = () => {
  try { return localStorage.getItem(LANG_KEY) === 'hi' ? 'hi' : 'en'; } catch { return 'en'; }
};
const setMapLang = (lang) => {
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* the choice lasts until reload */ }
  window.dispatchEvent(new CustomEvent(LANG_EVENT, { detail: lang }));
};

// Never the raw local name: outside India it can be in a script the reader does not know.
const nameIn = (lang) => ['coalesce', ...(lang === 'hi' ? [['get', 'name:hi']] : []), ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin']];

const relabel = (gl, lang) => {
  (gl.getStyle()?.layers || []).forEach((layer) => {
    if (layer.type !== 'symbol') return;
    const field = JSON.stringify(layer.layout?.['text-field'] || '');
    // Road number shields keep their numbers.
    if (field.includes('name')) gl.setLayoutProperty(layer.id, 'text-field', nameIn(lang));
  });
};

const languageControl = (map) => {
  const control = L.control({ position: 'bottomleft' });
  control.onAdd = () => {
    const box = L.DomUtil.create('div', 'cp-map-lang');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Map label language');
    const paint = () => box.querySelectorAll('button').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mapLang === mapLang())));
    [['en', 'English'], ['hi', 'हिंदी']].forEach(([key, label]) => {
      const button = L.DomUtil.create('button', '', box);
      button.type = 'button';
      button.lang = key;
      button.dataset.mapLang = key;
      button.textContent = label;
      L.DomEvent.on(button, 'click', () => setMapLang(key));
    });
    paint();
    window.addEventListener(LANG_EVENT, paint);
    map.on('unload', () => window.removeEventListener(LANG_EVENT, paint));
    L.DomEvent.disableClickPropagation(box);
    return box;
  };
  return control.addTo(map);
};

const raster = (group, maxZoom) => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom, attribution: OSM }).addTo(group);

export function addBaseLayer(map, { maxZoom = 19 } = {}) {
  const group = L.layerGroup().addTo(map);
  let gone = false;
  map.once('unload', () => { gone = true; });
  // Loaded only when a map opens: the drawing library is large.
  void import('./vectorMap').then(({ vectorLayer }) => {
    if (gone) return;
    const dark = document.documentElement.dataset.theme !== 'light';
    const layer = vectorLayer({ style: `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'liberty'}`, attribution: `${VECTOR}, ${OSM}` });
    layer.addTo(group);
    // Its dark style is already dark: tripMap.css must not invert it.
    map.getContainer().classList.add('cp-map-vector');
    const gl = layer.getMaplibreMap();
    const apply = () => { if (!gone && gl.isStyleLoaded()) relabel(gl, mapLang()); };
    const choose = (event) => relabel(gl, event.detail);
    gl.once('styledata', () => relabel(gl, mapLang()));
    gl.once('load', apply);
    window.addEventListener(LANG_EVENT, choose);
    map.once('unload', () => window.removeEventListener(LANG_EVENT, choose));
    languageControl(map);
  }).catch((error) => {
    console.warn('Vector map unavailable:', error?.message || error);
    if (!gone) raster(group, maxZoom);
  });
  return group;
}
