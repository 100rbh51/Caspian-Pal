// Preferences kept on this device, the same for every account that signs in on it:
// the Dark/Light theme, message sound and banners, and data saver.
import { useSyncExternalStore } from 'react';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

const THEME_KEY = 'caspian.theme';
const PREFS_KEY = 'caspian.device.prefs';
export const THEMES = ['dark', 'light'];
const THEME_COLORS = { dark: '#0A0E17', light: '#F3F5F9' };
const DEFAULT_PREFS = Object.freeze({ messageSound: true, messageBanners: true, dataSaver: false });

const readJson = (key) => {
  try {
    return JSON.parse(window.localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
};
const writeValue = (key, value) => {
  try {
    window.localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    // Private mode or full storage: the choice still applies until the app closes.
  }
};

/** A tiny store per key: React components subscribe, other tabs stay in step through `storage`. */
function createStore(key, read) {
  let value = read();
  const listeners = new Set();
  const emit = () => listeners.forEach((listener) => listener());
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
      if (event.key !== key) return;
      value = read();
      emit();
    });
  }
  return {
    get: () => value,
    set(next) {
      value = next;
      writeValue(key, next);
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

const readTheme = () => {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
};
const readPrefs = () => {
  const saved = readJson(PREFS_KEY);
  return Object.freeze({
    ...DEFAULT_PREFS,
    ...Object.fromEntries(Object.entries(saved || {}).filter(([name, value]) => (
      name in DEFAULT_PREFS && typeof value === 'boolean'
    )))
  });
};

const themeStore = createStore(THEME_KEY, readTheme);
const prefsStore = createStore(PREFS_KEY, readPrefs);

/** Paints the theme: the page colours, the browser bar colour and the Android status bar icons. */
export function applyTheme(theme = themeStore.get()) {
  const root = document.documentElement;
  if (theme === 'light') root.dataset.theme = 'light';
  else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme] || THEME_COLORS.dark);
  if (Capacitor.isNativePlatform()) {
    // LIGHT means dark icons for a light page; DARK, light icons for a dark page.
    void SystemBars.setStyle({ style: theme === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark })
      .catch(() => undefined);
  }
}
themeStore.subscribe(() => applyTheme(themeStore.get()));

export const getTheme = () => themeStore.get();
export function setTheme(theme) {
  if (THEMES.includes(theme) && theme !== themeStore.get()) themeStore.set(theme);
}
export const toggleTheme = () => setTheme(themeStore.get() === 'light' ? 'dark' : 'light');
export const useTheme = () => useSyncExternalStore(themeStore.subscribe, themeStore.get, themeStore.get);

export const readDevicePrefs = () => prefsStore.get();
export function setDevicePref(name, value) {
  if (!(name in DEFAULT_PREFS) || typeof value !== 'boolean') return;
  const current = prefsStore.get();
  if (current[name] !== value) prefsStore.set(Object.freeze({ ...current, [name]: value }));
}
export const useDevicePrefs = () => useSyncExternalStore(prefsStore.subscribe, prefsStore.get, prefsStore.get);

// A soft two-note chime for a new message while the app is open (no audio file to download).
let chimeContext = null;
let lastChimeAt = 0;
export function playMessageChime() {
  if (!prefsStore.get().messageSound) return;
  const now = Date.now();
  if (now - lastChimeAt < 1200) return;
  lastChimeAt = now;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    chimeContext ||= new AudioContextClass();
    if (chimeContext.state === 'suspended') void chimeContext.resume().catch(() => undefined);
    const start = chimeContext.currentTime + 0.01;
    [[880, 0], [1320, 0.09]].forEach(([frequency, offset]) => {
      const oscillator = chimeContext.createOscillator();
      const gain = chimeContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.08, start + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.22);
      oscillator.connect(gain).connect(chimeContext.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.24);
    });
  } catch {
    // No audio output available: the banner still shows.
  }
}
