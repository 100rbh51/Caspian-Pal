// Android back (and Escape on a keyboard) for screens stacked on top of each other: only the
// layer opened last reacts, so one press closes one thing. A layer is on while `active` is true.
// This file owns the one Android back listener: Capacitor calls every backButton listener on each
// press, so a screen with a listener of its own would close together with the sheet over it.
import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';

// { run: ref to the close function, keys: true when Escape on a keyboard closes it too }
const layers = [];
let nativeListener = null;
// Anything open over the screen (sheets, the drawer, viewers): the feed pauses its sound for them.
// Screens that read Escape themselves (an open chat, Settings) are not counted, as before.
const layerListeners = new Set();
const notifyLayers = () => layerListeners.forEach((listener) => listener());
export const subscribeBackLayers = (listener) => {
  layerListeners.add(listener);
  return () => layerListeners.delete(listener);
};
export const backLayerCount = () => layers.filter((layer) => layer.keys).length;

const runTop = () => layers.at(-1)?.run.current?.();
const onKey = (event) => {
  if (event.key !== 'Escape' || !layers.length) return;
  // A field keeps Escape for itself (clearing a search box, closing a keyboard).
  if (event.defaultPrevented) return;
  // A screen on top that reads Escape itself handles the key on its own.
  const top = layers.at(-1);
  if (top.keys) top.run.current?.();
};

function listen() {
  if (layers.length !== 1) return;
  window.addEventListener('keydown', onKey);
  if (Capacitor.isNativePlatform()) nativeListener = CapApp.addListener('backButton', runTop);
}

function stopListening() {
  if (layers.length) return;
  window.removeEventListener('keydown', onKey);
  const listener = nativeListener;
  nativeListener = null;
  if (listener) void listener.then((handle) => handle.remove());
}

function useLayer(active, onBack, keys) {
  const backRef = useRef(onBack);
  useEffect(() => { backRef.current = onBack; });
  useEffect(() => {
    if (!active) return undefined;
    const layer = { run: backRef, keys };
    layers.push(layer);
    listen();
    notifyLayers();
    return () => {
      const index = layers.lastIndexOf(layer);
      if (index >= 0) layers.splice(index, 1);
      stopListening();
      notifyLayers();
    };
  }, [active, keys]);
}

export function useBackLayer(active, onBack) {
  useLayer(active, onBack, true);
}

// For a screen that handles Escape with its own key listener (an open chat, a community room,
// Settings): it still takes its turn for Android back in the same stack, so a profile or sheet
// opened over it closes first and the screen stays.
export function useNativeBackLayer(active, onBack) {
  useLayer(active, onBack, false);
}
