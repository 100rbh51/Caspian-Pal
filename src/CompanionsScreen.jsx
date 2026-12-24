import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw, Users } from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import { TRAVELLER_COLUMNS, friendlyTripError, isMissingSchemaError, statsById } from './tripUtils';
import { ListRowSkeleton, RatingSummary, SkeletonGroup, TravellerAvatar, TripCodeBadge, VerifiedBadge } from './travelUi';
import { ui } from './travelTheme';

// Everyone the member has shared a trip with (as host or companion), most trips first.
export default function CompanionsScreen({ supabase, currentUser, blockedIds = [], onClose, onOpenProfile, onMessage, onExplore }) {
  const userId = currentUser?.id || '';
  const [companions, setCompanions] = useState([]);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  // A string key keeps the loader stable when the parent passes a new (but equal) array.
  const blockedKey = (blockedIds || []).join(',');

  const load = useCallback(async () => {
    if (!userId) return;
    setState('loading');
    setError('');
    try {
      const { data: myRows, error: myError } = await supabase.from('trip_members')
        .select('trip_id').eq('user_id', userId).limit(300);
      if (myError) throw myError;
      const tripIds = (myRows || []).map((row) => row.trip_id);
      if (!tripIds.length) {
        setCompanions([]);
        setState('ready');
        return;
      }
      const [membersResult, tripsResult] = await Promise.all([
        supabase.from('trip_members').select('trip_id,user_id').in('trip_id', tripIds).neq('user_id', userId).limit(2000),
        supabase.from('trips').select('id,trip_code,destination,start_date,status').in('id', tripIds)
      ]);
      if (membersResult.error || tripsResult.error) throw membersResult.error || tripsResult.error;
      const trips = new Map((tripsResult.data || []).map((trip) => [trip.id, trip]));
      const hidden = new Set(blockedKey ? blockedKey.split(',') : []);
      const byUser = new Map();
      (membersResult.data || []).forEach((row) => {
        if (hidden.has(row.user_id) || !trips.has(row.trip_id)) return;
        const list = byUser.get(row.user_id) || [];
        list.push(trips.get(row.trip_id));
        byUser.set(row.user_id, list);
      });
      const ids = [...byUser.keys()];
      if (!ids.length) {
        setCompanions([]);
        setState('ready');
        return;
      }
      const [profilesResult, statsResult] = await Promise.all([
        supabase.from('profiles').select(TRAVELLER_COLUMNS).in('id', ids),
        supabase.rpc('caspian_traveller_stats', { p_user_ids: ids })
      ]);
      if (profilesResult.error) throw profilesResult.error;
      const stats = statsById(statsResult.error ? [] : statsResult.data);
      setCompanions((profilesResult.data || [])
        .map((profile) => ({
          profile,
          stats: stats.get(profile.id),
          trips: (byUser.get(profile.id) || []).sort((first, second) => second.start_date.localeCompare(first.start_date))
        }))
        .sort((first, second) => second.trips.length - first.trips.length
          || (first.profile.username || '').localeCompare(second.profile.username || '')));
      setState('ready');
    } catch (loadError) {
      setError(isMissingSchemaError(loadError) ? 'Trips are not set up on the server yet.' : friendlyTripError(loadError, 'Could not load your companions.'));
      setState('error');
    }
  }, [blockedKey, supabase, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Companions" className="absolute inset-0 z-[87] flex flex-col bg-cp-bg text-cp-ink">
      <header className="safe-top-header flex shrink-0 items-center gap-3 px-4 pb-3">
        <button type="button" aria-label="Back" onClick={onClose} className="rounded-full p-1"><ArrowLeft size={21} /></button>
        <div className="min-w-0">
          <h1 className="m-0 text-lg font-bold">Companions</h1>
          <p className="text-xs text-cp-sub">People you have shared a trip with</p>
        </div>
      </header>
      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-1">
        {state === 'loading' && <SkeletonGroup label="Loading companions"><ListRowSkeleton rows={5} /></SkeletonGroup>}
        {state === 'error' && (
          <div role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
            {error}
            <button type="button" onClick={() => void load()} className="mt-2 flex items-center gap-1.5 text-xs font-semibold"><RefreshCw size={13} />Try again</button>
          </div>
        )}
        {state === 'ready' && !companions.length && (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <Users size={40} className="text-[#3A3A3A]" />
            <p className="mt-3 text-sm font-semibold">No companions yet</p>
            <p className="mt-1 text-xs text-cp-sub">Join or host a trip. Everyone you travel with will show up here.</p>
            {onExplore && <button type="button" onClick={onExplore} className={`${ui.primary} mt-4 h-10 px-4 text-sm cp-hit`}>Explore trips</button>}
          </div>
        )}
        {state === 'ready' && companions.length > 0 && (
          <ul className="space-y-2.5">
            {companions.map(({ profile, stats, trips }) => (
              <li key={profile.id} className={`${ui.card} p-3.5`}>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => onOpenProfile(profile.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <TravellerAvatar profile={profile} size="h-11 w-11" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1 text-sm font-semibold"><span className="truncate">{profile.username || 'traveller'}</span><VerifiedBadge verified={profile.is_verified} /></span>
                      {profile.full_name && <span className="block truncate text-xs text-cp-sub">{profile.full_name}</span>}
                      <RatingSummary stats={stats} />
                    </span>
                  </button>
                  {onMessage && (
                    <button type="button" aria-label={`Message ${profile.username || 'traveller'}`} onClick={() => onMessage(profile.id)} className={`${ui.secondary} h-9 w-9 shrink-0 cp-hit`}>
                      <MessagesIcon size={16} />
                    </button>
                  )}
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/[0.08] pt-2.5">
                  <span className="text-[11px] text-cp-sub">{trips.length} trip{trips.length === 1 ? '' : 's'} together:</span>
                  {trips.slice(0, 4).map((trip) => <TripCodeBadge key={trip.id} code={trip.trip_code} />)}
                  {trips.length > 4 && <span className="text-[11px] text-cp-sub">+{trips.length - 4}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
