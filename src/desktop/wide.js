import { useSyncExternalStore } from 'react';
import { DEVICE_FRAME } from '../appFrame';

// The laptop and desktop layout: on the web from 1024 px wide. Below that, and always in the
// Android app, the phone layout is used. The matching CSS is in desktop.css.
const query = DEVICE_FRAME && typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 1024px)') : null;

const subscribe = (notify) => {
  query?.addEventListener('change', notify);
  return () => query?.removeEventListener('change', notify);
};

export const isWideNow = () => Boolean(query?.matches);
export const useWideLayout = () => useSyncExternalStore(subscribe, isWideNow, () => false);
