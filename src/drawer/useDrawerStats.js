// The numbers on the side drawer: followers, following, companions, saved items and your Caspian Coins. They load every time the drawer opens (and when `refreshKey` changes while it is
// open), each on its own, so one failing count never blanks the others. The last numbers are kept
// on this phone per account, so the drawer shows them at once; a count that fails is retried.
import { useEffect, useRef, useState } from 'react';
import { isMissingSchemaError } from '../tripUtils';
import { FEATURES } from '../featureFlags';

const STORE = 'caspian.drawerStats.';
const RETRY_MS = 1500;
const MAX_TRIES = 3;
// The ID check is not on the drawer; its loader below serves the help screens.
export const STAT_KEYS = ['followers', 'following', 'companions', 'saved', FEATURES.creatorMonetization && 'coins'].filter(Boolean);
const EMPTY = Object.freeze(Object.fromEntries(STAT_KEYS.map((key) => [key, null])));

const readStored = (userId) => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE + userId) || 'null');
    if (!saved || typeof saved !== 'object') return EMPTY;
    return Object.fromEntries(STAT_KEYS.map((key) => [key, saved[key] ?? null]));
  } catch {
    return EMPTY;
  }
};
const store = (userId, stats) => {
  try { localStorage.setItem(STORE + userId, JSON.stringify(stats)); } catch { /* storage full or off: counts still show */ }
};

const head = { count: 'exact', head: true };
const counted = (result) => {
  if (result.error) throw result.error;
  return result.count || 0;
};

// Each loader returns a number (or a status), or throws.
const LOADERS = {
  followers: async (db, userId) => counted(await db.from('follows').select('follower_id', head).eq('following_id', userId).eq('status', 'accepted')),
  following: async (db, userId) => counted(await db.from('follows').select('following_id', head).eq('follower_id', userId).eq('status', 'accepted')),
  // Everyone sharing one of your trips, once each.
  companions: async (db, userId) => {
    const mine = await db.from('trip_members').select('trip_id').eq('user_id', userId).limit(300);
    if (mine.error) throw mine.error;
    const tripIds = (mine.data || []).map((row) => row.trip_id);
    if (!tripIds.length) return 0;
    const others = await db.from('trip_members').select('user_id').in('trip_id', tripIds).neq('user_id', userId).limit(2000);
    if (others.error) throw others.error;
    return new Set((others.data || []).map((row) => row.user_id)).size;
  },
  // Posts, Reels (saved from the feed or the Reels player, once each) and trips.
  saved: async (db, userId) => {
    const [posts, reels, trips] = await Promise.all([
      db.from('saved_posts').select('post_id,reel_id').eq('user_id', userId).limit(500),
      db.from('reel_saves').select('reel_id').eq('user_id', userId).limit(300),
      db.from('saved_trips').select('trip_id', head).eq('user_id', userId)
    ]);
    if (posts.error || reels.error) throw posts.error || reels.error;
    const postIds = new Set();
    const reelIds = new Set((reels.data || []).map((row) => row.reel_id));
    for (const row of posts.data || []) {
      if (row.reel_id) reelIds.add(row.reel_id);
      else if (row.post_id) postIds.add(row.post_id);
    }
    // Saved trips need a newer database; without it they simply don't add up.
    return postIds.size + reelIds.size + (trips.error ? 0 : trips.count || 0);
  },
  // Your Caspian Coins balance (20261231230000); 0 before you have a wallet.
  coins: async (db, userId) => {
    const { data, error } = await db.from('creator_wallets').select('coins_balance').eq('user_id', userId).maybeSingle();
    if (error) {
      if (isMissingSchemaError(error)) return 0;
      throw error;
    }
    return Math.round((Number(data?.coins_balance) || 0) * 100) / 100;
  },
  // 'verified', 'pending' (an ID is with the team) or 'none'.
  verification: async (db, userId) => {
    const [profile, requests] = await Promise.all([
      db.from('profiles').select('is_verified').eq('id', userId).maybeSingle(),
      db.from('verification_requests').select('status').eq('user_id', userId).order('created_at', { ascending: false }).limit(1)
    ]);
    if (profile.error) throw profile.error;
    if (profile.data?.is_verified) return 'verified';
    if (requests.error) return 'none';
    return requests.data?.[0]?.status === 'pending' ? 'pending' : 'none';
  }
};

/** 'verified', 'pending' or 'none' for the ID check; throws when the profile cannot load. */
export const loadVerificationStatus = (db, userId) => LOADERS.verification(db, userId);

/** { stats, loading }: a stat is null only until its first load on this phone. */
export default function useDrawerStats({ supabase, userId, open, refreshKey = '' }) {
  const [state, setState] = useState(() => ({ userId, stats: userId ? readStored(userId) : EMPTY }));
  const [loading, setLoading] = useState(false);
  const latest = useRef(state.stats);
  // Another account on this phone starts from its own saved numbers.
  if (state.userId !== userId) setState({ userId, stats: userId ? readStored(userId) : EMPTY });
  const stats = state.userId === userId ? state.stats : EMPTY;

  useEffect(() => { latest.current = stats; }, [stats]);

  useEffect(() => {
    if (!open || !userId || !supabase) return undefined;
    let cancelled = false;
    let timer = 0;
    const run = async (keys, attempt) => {
      if (attempt === 1) setLoading(true);
      const results = await Promise.allSettled(keys.map((key) => LOADERS[key](supabase, userId)));
      if (cancelled) return;
      const next = { ...latest.current };
      const failed = [];
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') next[keys[index]] = result.value;
        else failed.push(keys[index]);
      });
      latest.current = next;
      setState({ userId, stats: next });
      store(userId, next);
      if (failed.length && attempt < MAX_TRIES) {
        timer = window.setTimeout(() => { void run(failed, attempt + 1); }, RETRY_MS * attempt);
      } else {
        setLoading(false);
        if (failed.length) console.warn('Drawer counts could not load:', failed.join(', '));
      }
    };
    void run(STAT_KEYS, 1);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, refreshKey, supabase, userId]);

  return { stats, loading };
}

/** 1234 -> 1.2k, 12345 -> 12k. */
export const compactStat = (value) => {
  const number = Number(value) || 0;
  if (number > 9999) return `${Math.round(number / 1000)}k`;
  if (number > 999) return `${(number / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(number);
};
