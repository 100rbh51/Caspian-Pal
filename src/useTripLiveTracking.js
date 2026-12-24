// Live pins for one trip: the shared points in trip_live_locations (only the trip's companions can
// read them, and only until the trip finishes), kept current over Realtime, with "Live · 8s ago"
// labels that tick. Also the trip's roster, for names on the pins and the trip status message,
// and this traveller's own sharing switch (the GPS side is in tripLiveShare.js).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { TRAVELLER_COLUMNS, isMissingSchemaError } from './tripUtils';
import { initialsOf, liveFreshness } from './tripLive';
import { getLiveShareSnapshot, serverNow, startLiveShare, stopLiveShare, subscribeLiveShare } from './tripLiveShare';

const LIVE_COLUMNS = 'trip_id,user_id,lat,lng,accuracy,is_sharing,updated_at';
const TICK_MS = 5_000;
const EMPTY = Object.freeze({});

const isPoint = (row) => row?.is_sharing && Number.isFinite(Number(row.lat)) && Number.isFinite(Number(row.lng))
  && row.lat !== null && row.lng !== null;

export function useTripLiveTracking({ supabase, trip, viewerId, enabled = true }) {
  const tripId = trip?.id || '';
  const creatorId = trip?.creator_id || '';
  const finished = trip?.status === 'Trip Completed';
  const active = Boolean(enabled && supabase && tripId && viewerId && !finished);
  // Kept with the trip they belong to, so another trip's pins never flash up.
  const [live, setLive] = useState({ tripId: '', rows: EMPTY });
  const [roster, setRoster] = useState({ tripId: '', members: [], profiles: EMPTY });
  const [now, setNow] = useState(() => serverNow());
  const shares = useSyncExternalStore(subscribeLiveShare, getLiveShareSnapshot, getLiveShareSnapshot);
  const mine = tripId ? shares[tripId] || null : null;
  const rows = live.tripId === tripId ? live.rows : EMPTY;
  const profiles = roster.tripId === tripId ? roster.profiles : EMPTY;
  const members = roster.tripId === tripId ? roster.members : [];
  const profilesRef = useRef(profiles);
  useEffect(() => { profilesRef.current = profiles; }, [profiles]);

  const load = useCallback(async () => {
    if (!active) return;
    const [liveResult, memberResult] = await Promise.all([
      supabase.from('trip_live_locations').select(LIVE_COLUMNS).eq('trip_id', tripId).eq('is_sharing', true),
      supabase.from('trip_members').select('user_id,role').eq('trip_id', tripId)
    ]);
    if (liveResult.error) {
      if (!isMissingSchemaError(liveResult.error)) console.warn('Live locations load error:', liveResult.error.message);
    } else {
      setLive({ tripId, rows: Object.fromEntries((liveResult.data || []).map((row) => [row.user_id, row])) });
      setNow(serverNow());
    }
    const memberRows = memberResult.error ? [] : memberResult.data || [];
    const ids = [...new Set([creatorId, ...memberRows.map((row) => row.user_id), ...(liveResult.data || []).map((row) => row.user_id)].filter(Boolean))];
    const known = profilesRef.current;
    const missing = ids.filter((id) => !known[id]);
    const profileResult = missing.length
      ? await supabase.from('profiles').select(TRAVELLER_COLUMNS).in('id', missing)
      : { data: [], error: null };
    setRoster({
      tripId,
      members: memberRows,
      profiles: { ...known, ...Object.fromEntries((profileResult.data || []).map((profile) => [profile.id, profile])) }
    });
  }, [active, creatorId, supabase, tripId]);

  // Rows now, then changes over Realtime; again when the app comes back to the front.
  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setTimeout(() => { void load(); }, 0);
    const channel = supabase.channel(`trip-live-${tripId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_live_locations', filter: `trip_id=eq.${tripId}` }, (payload) => {
        const row = payload.new?.user_id ? payload.new : null;
        // Removals arrive for every trip (they cannot be filtered), so check the trip here.
        const gone = payload.eventType === 'DELETE' ? payload.old : null;
        if (row && row.trip_id !== tripId) return;
        if (!row && !(gone?.user_id && gone.trip_id === tripId)) return;
        setLive((current) => {
          const next = { ...(current.tripId === tripId ? current.rows : EMPTY) };
          if (row?.is_sharing) next[row.user_id] = row;
          else delete next[(row || gone).user_id];
          return { tripId, rows: next };
        });
        setNow(serverNow());
        if (row?.is_sharing && !profilesRef.current[row.user_id]) void load();
      })
      .subscribe();
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      void supabase.removeChannel(channel);
    };
  }, [active, load, supabase, tripId]);

  // "8s ago" keeps counting while anyone is sharing.
  const anyone = Object.keys(rows).length > 0 || Boolean(mine);
  useEffect(() => {
    if (!active || !anyone) return undefined;
    const timer = window.setInterval(() => setNow(serverNow()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [active, anyone]);

  // The trip finished: the server already cleared every point, so stop the GPS here too.
  const sharingHere = Boolean(mine);
  useEffect(() => {
    if (finished && sharingHere) void stopLiveShare(supabase, tripId, { server: false });
  }, [finished, sharingHere, supabase, tripId]);

  const pins = useMemo(() => {
    if (!active) return [];
    return Object.values(rows).filter(isPoint).map((row) => {
      const me = row.user_id === viewerId;
      const username = profiles[row.user_id]?.username || 'traveller';
      const freshness = liveFreshness(row.updated_at, now);
      return {
        id: row.user_id,
        lat: Number(row.lat),
        lng: Number(row.lng),
        accuracy: row.accuracy === null ? null : Number(row.accuracy),
        me,
        name: me ? 'You' : username,
        initials: initialsOf(username),
        profile: profiles[row.user_id] || null,
        fresh: freshness.fresh,
        label: freshness.label,
        short: freshness.short,
        isHost: row.user_id === creatorId
      };
    }).sort((first, second) => Number(first.me) - Number(second.me) || first.name.localeCompare(second.name));
  }, [active, creatorId, now, profiles, rows, viewerId]);

  const myRow = rows[viewerId];
  const start = useCallback(() => startLiveShare(supabase, viewerId, tripId), [supabase, tripId, viewerId]);
  const stop = useCallback(async () => {
    setLive((current) => {
      if (current.tripId !== tripId || !current.rows[viewerId]) return current;
      const next = { ...current.rows };
      delete next[viewerId];
      return { tripId, rows: next };
    });
    return stopLiveShare(supabase, tripId);
  }, [supabase, tripId, viewerId]);

  return {
    active,
    pins,
    companions: pins.filter((pin) => !pin.me),
    mine,
    myFreshness: mine?.sentAt ? liveFreshness(mine.sentAt, now) : null,
    // Sharing from another phone signed in to this account.
    otherDevice: Boolean(isPoint(myRow) && !mine),
    members,
    profiles,
    start,
    stop
  };
}
