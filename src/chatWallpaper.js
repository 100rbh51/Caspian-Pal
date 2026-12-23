// Chat themes: a photo from the gallery behind the messages of one chat (DM `user:<id>`, group
// `group:<id>`, community `community:<id>`) or of every chat, with a dim for readability, and the
// colour of your own bubbles and reply accents (BUBBLE_THEMES). A chat's own choice wins over the one
// for all chats.
//
// Kept on this device, per account, never uploaded:
//   * localStorage `caspian.chat.wallpaper.<user id>`: which photo goes where, its dim, a tiny
//     preview (so an opened chat knows its wallpaper on the very first frame) and bubble colours;
//   * IndexedDB `caspian-wallpapers`: the photos, resized on a canvas (at most 1600 px a side, JPEG),
//     kept in memory as object URLs once read. Photos no chat uses any more are deleted.
import { useEffect, useState, useSyncExternalStore } from 'react';

export const WALLPAPER_DIM_DEFAULT = 35;
export const WALLPAPER_DIM_MAX = 75;
const MAX_SIDE = 1600;
const QUALITY = 0.82;
const THUMB_SIDE = 40;
const MAX_SOURCE_BYTES = 40 * 1024 * 1024;
const SETTINGS_PREFIX = 'caspian.chat.wallpaper.';
// Where photos go when IndexedDB is unavailable (some private modes).
const FALLBACK_PREFIX = 'caspian.chat.wallpaper-image.';
const DB_NAME = 'caspian-wallpapers';
const STORE = 'images';
const CHANGED = 'caspian:wallpaper-changed';
const NO_THEMES = Object.freeze({ all: null, chats: Object.freeze({}) });
const EMPTY = Object.freeze({ all: null, chats: Object.freeze({}), themes: NO_THEMES });
const CHAT_KEY = /^(user|group|community):[\w-]{1,64}$/;
const IMAGE_ID = /^[a-z0-9-]{6,40}$/;

/**
 * Bubble colours: solid fills for your own messages, each with white text at 4.5:1 or better. The
 * colours themselves live in index.css ([data-bubble-theme]); 'classic' is the app's royal blue.
 */
export const BUBBLE_THEMES = Object.freeze([
  { id: 'classic', label: 'Classic blue', short: 'Classic', swatch: '#2563EB' },
  { id: 'ocean', label: 'Ocean', swatch: '#0E7490' },
  { id: 'sunset', label: 'Sunset', swatch: '#C2410C' },
  { id: 'emerald', label: 'Emerald', swatch: '#047857' },
  { id: 'violet', label: 'Violet', swatch: '#7C3AED' },
  { id: 'mono', label: 'Monochrome', short: 'Mono', swatch: '#52525B' }
]);
const THEME_IDS = new Set(BUBBLE_THEMES.map((theme) => theme.id));
export const bubbleThemeLabel = (id) => BUBBLE_THEMES.find((theme) => theme.id === id)?.label || 'Classic blue';

const clampDim = (value) => Math.min(WALLPAPER_DIM_MAX, Math.max(0, Math.round(Number(value) || 0)));

// ---------- settings (localStorage, read synchronously)

const cleanEntry = (entry) => {
  if (!entry || typeof entry !== 'object') return null;
  if (entry.none === true) return { none: true };
  if (typeof entry.image !== 'string' || !IMAGE_ID.test(entry.image)) return null;
  const thumb = typeof entry.thumb === 'string' && entry.thumb.startsWith('data:image/') && entry.thumb.length < 12000 ? entry.thumb : '';
  return { image: entry.image, dim: clampDim(entry.dim), thumb };
};

const cleanSettings = (value) => {
  if (!value || typeof value !== 'object') return EMPTY;
  const all = cleanEntry(value.all);
  const chats = {};
  Object.entries(value.chats && typeof value.chats === 'object' ? value.chats : {}).forEach(([key, entry]) => {
    const clean = CHAT_KEY.test(key) ? cleanEntry(entry) : null;
    if (clean) chats[key] = clean;
  });
  const themes = { all: null, chats: {} };
  const savedThemes = value.themes && typeof value.themes === 'object' ? value.themes : {};
  if (THEME_IDS.has(savedThemes.all) && savedThemes.all !== 'classic') themes.all = savedThemes.all;
  Object.entries(savedThemes.chats && typeof savedThemes.chats === 'object' ? savedThemes.chats : {}).forEach(([key, id]) => {
    if (CHAT_KEY.test(key) && THEME_IDS.has(id)) themes.chats[key] = id;
  });
  return { all: all?.none ? null : all, chats, themes };
};

const settingsCache = new Map();

/** Everyone's wallpaper settings on this device for `userId` (the same object until it changes). */
export function readWallpapers(userId) {
  if (!userId) return EMPTY;
  if (!settingsCache.has(userId)) {
    let value = EMPTY;
    try { value = cleanSettings(JSON.parse(window.localStorage.getItem(SETTINGS_PREFIX + userId) || 'null')); } catch { value = EMPTY; }
    settingsCache.set(userId, value);
  }
  return settingsCache.get(userId);
}

function writeWallpapers(userId, next) {
  window.localStorage.setItem(SETTINGS_PREFIX + userId, JSON.stringify(next));
  settingsCache.set(userId, next);
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: { userId } }));
}

const subscribe = (callback) => {
  const onStorage = (event) => {
    if (!event.key?.startsWith(SETTINGS_PREFIX)) return;
    settingsCache.delete(event.key.slice(SETTINGS_PREFIX.length));
    callback();
  };
  window.addEventListener(CHANGED, callback);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGED, callback);
    window.removeEventListener('storage', onStorage);
  };
};

/**
 * The wallpaper a chat shows: `{ image, dim, thumb, scope: 'chat' | 'all' }`, or null for the
 * default background (none set, or this chat set back to the default while others keep one).
 */
export function wallpaperFor(settings, chatKey) {
  const own = chatKey ? settings.chats[chatKey] : null;
  if (own?.none) return null;
  if (own) return { ...own, scope: 'chat' };
  return settings.all ? { ...settings.all, scope: 'all' } : null;
}

// ---------- photos (IndexedDB, with object URLs kept in memory)

let dbPromise = null;
const openDb = () => {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is unavailable')); return; }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB could not open'));
      request.onblocked = () => reject(new Error('IndexedDB is blocked'));
    }).catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
};
const inStore = async (mode, run) => {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = run(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB write was aborted'));
  });
};

const photoKey = (userId, image) => `${userId}/${image}`;
const urls = new Map();
const loading = new Map();

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function storePhoto(userId, image, blob) {
  try {
    await inStore('readwrite', (store) => store.put(blob, photoKey(userId, image)));
  } catch {
    try {
      window.localStorage.setItem(`${FALLBACK_PREFIX}${photoKey(userId, image)}`, await blobToDataUrl(blob));
    } catch {
      throw new Error('There is not enough space on this device for this wallpaper.');
    }
  }
  urls.set(photoKey(userId, image), URL.createObjectURL(blob));
}

/** The photo's URL if it is already in memory (so a chat can show it on its first frame). */
export const peekWallpaperUrl = (userId, image) => (userId && image ? urls.get(photoKey(userId, image)) || '' : '');

/** The photo's URL, read from the device once. Resolves to '' when it is gone. */
export function loadWallpaperUrl(userId, image) {
  const key = photoKey(userId, image);
  if (urls.has(key)) return Promise.resolve(urls.get(key));
  if (!loading.has(key)) {
    loading.set(key, (async () => {
      let blob = null;
      try { blob = await inStore('readonly', (store) => store.get(key)); } catch { blob = null; }
      let url = blob instanceof Blob ? URL.createObjectURL(blob) : '';
      if (!url) {
        try { url = window.localStorage.getItem(`${FALLBACK_PREFIX}${key}`) || ''; } catch { url = ''; }
      }
      if (url) urls.set(key, url);
      return url;
    })().finally(() => loading.delete(key)));
  }
  return loading.get(key);
}

const preloaded = new Set();
/** Reads every photo this account uses into memory, so opening any chat shows it at once. */
export function preloadWallpapers(userId) {
  if (!userId || preloaded.has(userId)) return;
  preloaded.add(userId);
  const settings = readWallpapers(userId);
  const images = new Set([settings.all?.image, ...Object.values(settings.chats).map((entry) => entry.image)].filter(Boolean));
  images.forEach((image) => { void loadWallpaperUrl(userId, image); });
}

// Deletes photos of `userId` that no setting points at any more.
async function prunePhotos(userId, settings) {
  const used = new Set([settings.all?.image, ...Object.values(settings.chats).map((entry) => entry.image)].filter(Boolean));
  const prefix = `${userId}/`;
  const stale = (key) => key.startsWith(prefix) && !used.has(key.slice(prefix.length));
  urls.forEach((url, key) => {
    if (!stale(key)) return;
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    urls.delete(key);
  });
  try {
    const keys = await inStore('readonly', (store) => store.getAllKeys());
    const gone = (keys || []).map(String).filter(stale);
    if (gone.length) await inStore('readwrite', (store) => { gone.forEach((key) => store.delete(key)); return null; });
  } catch { /* nothing stored there */ }
  try {
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith(FALLBACK_PREFIX) && stale(key.slice(FALLBACK_PREFIX.length)))
      .forEach((key) => window.localStorage.removeItem(key));
  } catch { /* storage unavailable */ }
}

// ---------- choosing, saving and removing

const loadImage = async (file) => {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* try the element below */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This photo could not be opened. Try a JPEG or PNG.')); };
    image.src = url;
  });
};
const canvasBlob = (canvas) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This photo could not be prepared. Try another one.'))), 'image/jpeg', QUALITY);
});
const draw = (image, width, height, side) => {
  const scale = Math.min(1, side / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This device cannot prepare photos here.');
  // Transparent parts of a PNG would turn black in a JPEG anyway; make that deliberate.
  context.fillStyle = '#000';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
};

/**
 * A gallery photo made ready for a wallpaper: `{ blob, thumb, width, height }`, at most 1600 px a
 * side as a JPEG, plus a 40 px preview as a data URL.
 */
export async function prepareWallpaperPhoto(file) {
  if (!file || !String(file.type || '').startsWith('image/')) throw new Error('Choose a photo (JPEG, PNG or WebP).');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('This photo is too large. Choose one under 40 MB.');
  const image = await loadImage(file);
  try {
    const width = image.width || image.naturalWidth;
    const height = image.height || image.naturalHeight;
    if (!width || !height) throw new Error('This photo could not be opened. Try a JPEG or PNG.');
    const full = draw(image, width, height, MAX_SIDE);
    const blob = await canvasBlob(full);
    const thumb = draw(full, full.width, full.height, THUMB_SIDE).toDataURL('image/jpeg', 0.6);
    return { blob, thumb, width: full.width, height: full.height };
  } finally {
    image.close?.();
  }
}

const newImageId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Sets a wallpaper for one chat (`scope: 'chat'`) or for all chats (`scope: 'all'`), from a newly
 * chosen `photo` (prepareWallpaperPhoto) or the photo already in use (`image`, `thumb`), with `dim`
 * in percent. Setting one for all chats also clears the open chat's own choice, so it shows there
 * too; other chats keep their own.
 */
export async function saveWallpaper(userId, { scope, chatKey, photo = null, image = '', thumb = '', dim }) {
  if (!userId) throw new Error('Sign in to set a wallpaper.');
  if (scope === 'chat' && !CHAT_KEY.test(chatKey || '')) throw new Error('This chat cannot have a wallpaper.');
  let id = image;
  let preview = thumb;
  if (photo) {
    id = newImageId();
    preview = photo.thumb;
    await storePhoto(userId, id, photo.blob);
  }
  if (!IMAGE_ID.test(id || '')) throw new Error('Choose a photo first.');
  const entry = { image: id, dim: clampDim(dim), thumb: preview };
  const current = readWallpapers(userId);
  const chats = { ...current.chats };
  if (scope === 'all') {
    if (chatKey) delete chats[chatKey];
  } else {
    chats[chatKey] = entry;
  }
  const next = { ...current, all: scope === 'all' ? entry : current.all, chats };
  writeWallpapers(userId, next);
  void prunePhotos(userId, next);
}

/** This chat goes back to the default background (even while all chats have a wallpaper). */
export function removeChatWallpaper(userId, chatKey) {
  const current = readWallpapers(userId);
  const chats = { ...current.chats };
  if (current.all) chats[chatKey] = { none: true };
  else delete chats[chatKey];
  const next = { ...current, chats };
  writeWallpapers(userId, next);
  void prunePhotos(userId, next);
}

/** This chat shows the wallpaper for all chats again. */
export function followAllChatsWallpaper(userId, chatKey) {
  const current = readWallpapers(userId);
  const chats = { ...current.chats };
  delete chats[chatKey];
  writeWallpapers(userId, { ...current, chats });
}

/** Every chat goes back to the default background and bubble colour. */
export function resetAllWallpapers(userId) {
  writeWallpapers(userId, { all: null, chats: {}, themes: { all: null, chats: {} } });
  void prunePhotos(userId, EMPTY);
}

/** Whether any chat of this account has a wallpaper. */
export const hasAnyWallpaper = (settings) => Boolean(settings.all) || Object.values(settings.chats).some((entry) => entry.image);
/** Whether any chat of this account has a bubble colour other than the default. */
export const hasAnyBubbleTheme = (settings) => Boolean(settings.themes.all) || Object.keys(settings.themes.chats).length > 0;

// ---------- bubble colours

/** A chat's bubble colour: `{ id, scope: 'chat' | 'all' | 'default' }`. */
export function bubbleThemeFor(settings, chatKey) {
  const own = chatKey ? settings.themes.chats[chatKey] : '';
  if (own) return { id: own, scope: 'chat' };
  if (settings.themes.all) return { id: settings.themes.all, scope: 'all' };
  return { id: 'classic', scope: 'default' };
}

/**
 * Sets the bubble colour for one chat (`scope: 'chat'`) or for all chats (`scope: 'all'`, which
 * also clears the open chat's own choice so it follows; other chats keep their own).
 */
export function saveBubbleTheme(userId, { scope, chatKey, theme }) {
  if (!userId) throw new Error('Sign in to change chat colours.');
  if (!THEME_IDS.has(theme)) throw new Error('Choose a bubble colour.');
  if (scope === 'chat' && !CHAT_KEY.test(chatKey || '')) throw new Error('This chat cannot have its own colour.');
  const current = readWallpapers(userId);
  const chats = { ...current.themes.chats };
  let all = current.themes.all;
  if (scope === 'all') {
    all = theme === 'classic' ? null : theme;
    if (chatKey) delete chats[chatKey];
  } else {
    chats[chatKey] = theme;
  }
  writeWallpapers(userId, { ...current, themes: { all, chats } });
}

/** This chat uses the bubble colour for all chats again. */
export function followAllChatsTheme(userId, chatKey) {
  const current = readWallpapers(userId);
  const chats = { ...current.themes.chats };
  delete chats[chatKey];
  writeWallpapers(userId, { ...current, themes: { all: current.themes.all, chats } });
}

// ---------- showing it

/**
 * The open chat's look: `{ settings, active, url, theme }`. `active` (the wallpaper) comes from
 * wallpaperFor; `url` is the full photo once it is in memory (the tiny preview stands in until
 * then); `theme` is the bubble colour from bubbleThemeFor.
 */
export function useChatWallpaper(userId, chatKey) {
  const settings = useSyncExternalStore(subscribe, () => readWallpapers(userId), () => EMPTY);
  const active = chatKey ? wallpaperFor(settings, chatKey) : null;
  const image = active?.image || '';
  const [loaded, setLoaded] = useState({ key: '', url: '' });

  useEffect(() => { preloadWallpapers(userId); }, [userId]);
  useEffect(() => {
    if (!userId || !image || peekWallpaperUrl(userId, image)) return undefined;
    let alive = true;
    void loadWallpaperUrl(userId, image).then((url) => {
      if (alive) setLoaded({ key: photoKey(userId, image), url });
    });
    return () => { alive = false; };
  }, [image, userId]);

  const url = image ? peekWallpaperUrl(userId, image) || (loaded.key === photoKey(userId, image) ? loaded.url : '') : '';
  const theme = bubbleThemeFor(settings, chatKey);
  return { settings, active, url, theme };
}

/**
 * Inline style that draws a wallpaper on a scrolling message list: fixed behind the messages
 * (a scroll container's own background does not scroll), dimmed by multiplying with grey.
 */
export function wallpaperStyle(active, url, dim = active?.dim) {
  const source = url || active?.thumb || '';
  if (!active || !source) return undefined;
  const level = Math.round(255 * (1 - clampDim(dim) / 100));
  return {
    backgroundImage: `url("${source}")`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
    backgroundColor: `rgb(${level}, ${level}, ${level})`,
    backgroundBlendMode: 'multiply'
  };
}

/** One line for Group and Community info. */
export function wallpaperSummary(active) {
  if (!active) return 'Default';
  return active.scope === 'chat' ? 'Own photo for this chat' : 'Same as all chats';
}

/** "Ocean · Own photo for this chat": the bubble colour and the wallpaper, for chat info screens. */
export const appearanceSummary = (active, theme) => `${bubbleThemeLabel(theme?.id)} · ${active ? wallpaperSummary(active) : 'No wallpaper'}`;
