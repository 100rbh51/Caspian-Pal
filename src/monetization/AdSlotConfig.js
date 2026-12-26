import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';

// How Caspian Pal earns money without getting in anyone's way. Every switch lives in Supabase
// (app_monetization_settings), so the team can turn things on or off without an app update, and
// everything starts off: no sponsored cards, no trip service fee.
//
// Sponsored cards only ever go in two discovery places: between Reels in the Reels tab, and
// between trip cards in Explore. Never in direct messages, group chats, navigation, ID checks,
// the Search player, profiles or settings. The server sends no cards while ads are off.

export const AD_PLACEMENTS = Object.freeze({ reels: 'reels', explore: 'explore' });

// Kept for a native ad network once the store listing is approved. Nothing loads an ad network
// yet: the network's code needs its real app ID in the Android manifest or the app stops at launch,
// and its plugin for this app has no native card format. Sponsored cards come from Caspian Pal's
// own table (sponsored_cards) until then.
export const AD_UNIT_IDS = Object.freeze({
  androidAppId: import.meta.env.VITE_ADMOB_ANDROID_APP_ID || '',
  reelsNative: import.meta.env.VITE_ADMOB_REELS_NATIVE_ID || '',
  exploreNative: import.meta.env.VITE_ADMOB_EXPLORE_NATIVE_ID || ''
});

export const DEFAULT_MONETIZATION = Object.freeze({
  adsEnabled: false,
  reelsEvery: 7,
  exploreEvery: 6,
  tripFeeEnabled: false,
  tripFeePercent: 5,
  partnersEnabled: true
});

const spacing = (value, fallback) => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number >= 3 && number <= 50 ? number : fallback;
};

export function settingsFromRow(row) {
  if (!row) return DEFAULT_MONETIZATION;
  const percent = Number(row.trip_fee_percent);
  return Object.freeze({
    adsEnabled: row.ads_enabled === true,
    reelsEvery: spacing(row.reels_ad_every, DEFAULT_MONETIZATION.reelsEvery),
    exploreEvery: spacing(row.explore_ad_every, DEFAULT_MONETIZATION.exploreEvery),
    tripFeeEnabled: row.trip_fee_enabled === true && Number.isFinite(percent) && percent > 0 && percent <= 20,
    tripFeePercent: Number.isFinite(percent) ? Math.min(Math.max(percent, 0), 20) : DEFAULT_MONETIZATION.tripFeePercent,
    partnersEnabled: row.partners_enabled !== false
  });
}

// One read shared by every screen, refreshed at most every 10 minutes. If the read fails, the
// app behaves as if everything were off.
const FRESH_FOR = 10 * 60 * 1000;
let cached = { at: 0, promise: null };

export function loadMonetization() {
  const now = Date.now();
  if (cached.promise && now - cached.at < FRESH_FOR) return cached.promise;
  const promise = supabase
    .from('app_monetization_settings')
    .select('ads_enabled, reels_ad_every, explore_ad_every, trip_fee_enabled, trip_fee_percent, partners_enabled')
    .maybeSingle()
    .then(({ data, error }) => (error ? DEFAULT_MONETIZATION : settingsFromRow(data)), () => DEFAULT_MONETIZATION);
  cached = { at: now, promise };
  return promise;
}

/** The monetization switches; everything off until the first read answers. */
export function useMonetization(enabled = true) {
  const [settings, setSettings] = useState(DEFAULT_MONETIZATION);
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    void loadMonetization().then((next) => { if (!cancelled) setSettings(next); });
    return () => { cancelled = true; };
  }, [enabled]);
  return settings;
}

// ---- Sponsored cards ----

const HIDDEN_KEY = 'caspian.hiddenSponsored';
const NO_CARDS = Object.freeze([]);

const readHidden = () => {
  try {
    const list = JSON.parse(window.localStorage.getItem(HIDDEN_KEY) || '[]');
    return new Set(Array.isArray(list) ? list.filter((id) => typeof id === 'string').slice(-200) : []);
  } catch {
    return new Set();
  }
};

/** Hides one sponsored card on this phone. */
export function hideSponsoredCard(id) {
  const hidden = readHidden();
  hidden.add(id);
  try {
    window.localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden].slice(-200)));
  } catch {
    // Private mode: it stays hidden until the app closes.
  }
}

const isLive = (card, now) => card.is_active !== false
  && (!card.starts_at || Date.parse(card.starts_at) <= now)
  && (!card.ends_at || Date.parse(card.ends_at) > now);

/**
 * The live sponsored cards for a placement ('reels' or 'explore'), or none while ads are off.
 * Cards are the same for everyone: nothing about the member is used to pick them.
 */
export function useSponsoredCards(placement, enabled = true) {
  const settings = useMonetization(enabled);
  const on = enabled && settings.adsEnabled;
  const [state, setState] = useState({ key: '', cards: [] });
  const [hidden, setHidden] = useState(readHidden);
  const hide = useCallback((id) => { hideSponsoredCard(id); setHidden((current) => new Set(current).add(id)); }, []);
  const key = on ? placement : '';
  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    void supabase
      .from('sponsored_cards')
      .select('id, placement, sponsor_name, title, body, image_url, cta_label, target_url, starts_at, ends_at, is_active, sort_order')
      .in('placement', [key, 'any'])
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(12)
      .then(({ data, error }) => {
        if (cancelled) return;
        const now = Date.now();
        setState({ key, cards: error ? [] : (data || []).filter((card) => isLive(card, now)) });
      }, () => { if (!cancelled) setState({ key, cards: [] }); });
    return () => { cancelled = true; };
  }, [key]);
  const cards = useMemo(() => {
    if (!key || state.key !== key || !state.cards.length) return NO_CARDS;
    const shown = state.cards.filter((card) => !hidden.has(card.id));
    return shown.length ? shown : NO_CARDS;
  }, [hidden, key, state]);
  return {
    cards,
    every: placement === AD_PLACEMENTS.reels ? settings.reelsEvery : settings.exploreEvery,
    hide
  };
}

// ---- Where the cards go ----

/** How many sponsored slots come before item `index` when one follows every `every` items. */
export const slotsBefore = (index, every, active) => (active ? Math.floor(Math.max(index, 0) / every) : 0);

/**
 * The list with a sponsored slot after every `every` items, only between items (never first or
 * last). Each entry is { kind: 'item', item, index } or { kind: 'ad', card, key }.
 */
export function withSponsoredSlots(items, every, cards) {
  const active = cards.length > 0 && every >= 3;
  const out = [];
  let ads = 0;
  items.forEach((item, index) => {
    out.push({ kind: 'item', item, index });
    if (active && (index + 1) % every === 0 && index < items.length - 1) {
      const card = cards[ads % cards.length];
      out.push({ kind: 'ad', card, key: `sponsored-${ads}-${card.id}` });
      ads += 1;
    }
  });
  return out;
}
