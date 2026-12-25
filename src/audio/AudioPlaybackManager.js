// One sound at a time, across the whole app.
//
// - When any song, voice note or video starts playing with sound (or a playing video is unmuted),
//   every other audible one is paused. Muted autoplay videos don't count: they make no sound.
// - Going to the background (the screen turns off, another app opens) pauses everything.
// - useCentered(ref): whether an element is at least 60% on screen, from one IntersectionObserver
//   shared by every Home card and Reel, so a card's sound stops as soon as it scrolls away and
//   the next centred one takes over.
// Calls are left alone: live streams (calls, the selfie camera: anything playing a srcObject) and
// media marked data-audio-exempt are never paused here and never pause others.
import { createContext, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';

export const CENTER_RATIO = 0.6;

// Whether a Home card may play sound now (centred, nothing open over the feed, app in front).
// FeedMedia provides it; the post's song (MusicSegmentPlayer) stops when it turns false.
export const FeedPlaybackContext = createContext(null);

const isMedia = (node) => typeof HTMLMediaElement !== 'undefined' && node instanceof HTMLMediaElement;
const isExempt = (media) => Boolean(media.srcObject) || Boolean(media.closest?.('[data-audio-exempt]'));
const isAudible = (media) => !media.muted && media.volume > 0;

/** Pauses every playing, audible media element except `keep`. */
export function pauseOtherAudio(keep = null) {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('audio, video').forEach((media) => {
    if (media === keep || media.paused || isExempt(media) || !isAudible(media)) return;
    media.pause();
  });
}

/** Pauses every playing media element (muted or not) that is not a call. */
export function pauseAllMedia() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('audio, video').forEach((media) => {
    if (!media.paused && !isExempt(media)) media.pause();
  });
}

let installed = false;

/** Starts the app-wide rules once (App calls it on start). */
export function installAudioPlaybackManager() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  // Media events don't bubble, but a capturing listener on the document still sees them.
  document.addEventListener('play', (event) => {
    const media = event.target;
    if (isMedia(media) && !isExempt(media) && isAudible(media)) pauseOtherAudio(media);
  }, true);
  document.addEventListener('volumechange', (event) => {
    const media = event.target;
    if (isMedia(media) && !media.paused && !isExempt(media) && isAudible(media)) pauseOtherAudio(media);
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') pauseAllMedia();
  });
  window.addEventListener('pagehide', pauseAllMedia);
  if (Capacitor.isNativePlatform()) {
    void CapApp.addListener('appStateChange', ({ isActive }) => { if (!isActive) pauseAllMedia(); });
  }
}

// ---------- The shared "on screen" observer ----------
const watchers = new Map();
let observer = null;

function sharedObserver() {
  if (!observer) {
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const centered = entry.isIntersecting && entry.intersectionRatio >= CENTER_RATIO;
        watchers.get(entry.target)?.forEach((callback) => callback(centered, entry));
      }
    }, { threshold: [0, CENTER_RATIO, 1] });
  }
  return observer;
}

/** Calls back(centered, entry) as `node` moves past 60% on screen. Returns the stop function. */
export function observeCentered(node, callback) {
  if (!node || typeof IntersectionObserver === 'undefined') {
    callback(true);
    return () => {};
  }
  const set = watchers.get(node) || new Set();
  set.add(callback);
  watchers.set(node, set);
  sharedObserver().observe(node);
  return () => {
    const current = watchers.get(node);
    current?.delete(callback);
    if (!current?.size) {
      watchers.delete(node);
      observer?.unobserve(node);
    }
  };
}

/** Whether the element in `ref` is at least 60% on screen (true where that can't be measured). */
export function useCentered(ref, enabled = true) {
  const [centered, setCentered] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (!enabled) return undefined;
    return observeCentered(ref.current, (value) => setCentered(value));
  }, [enabled, ref]);
  return enabled ? centered : false;
}
