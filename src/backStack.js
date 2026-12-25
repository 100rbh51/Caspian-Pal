// Android back (and Escape on a keyboard) for screens stacked on top of each other: only the
// layer opened last reacts, so one press closes one thing. A layer is on while `active` is true.
import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';

const layers = [];
let nativeListener = null;
// Anything open over the screen (sheets, the drawer, viewers): the feed pauses its sound for them.
const layerListeners = new Set();
const notifyLayers = () => layerListeners.forEach((listener) => listener());
export const subscribeBackLayers = (listener) => {
  layerListeners.add(listener);
  return () => layerListeners.delete(listener);
};
export const backLayerCount = () => layers.length;

const runTop = () => layers.at(-1)?.current?.();
const onKey = (event) => {
  if (event.key !== 'Escape' || !layers.length) return;
  // A field keeps Escape for itself (clearing a search box, closing a keyboard).
  if (event.defaultPrevented) return;
  runTop();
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

export function useBackLayer(active, onBack) {
  const backRef = useRef(onBack);
  useEffect(() => { backRef.current = onBack; });
  useEffect(() => {
    if (!active) return undefined;
    layers.push(backRef);
    listen();
    notifyLayers();
    return () => {
      const index = layers.lastIndexOf(backRef);
      if (index >= 0) layers.splice(index, 1);
      stopListening();
      notifyLayers();
    };
  }, [active]);
}
