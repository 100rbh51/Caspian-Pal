import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin, RefreshCw, UserRound, Users } from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import { TRAVELLER_COLUMNS, friendlyTripError, isMissingSchemaError, statsById, tripTitleOf } from './tripUtils';
import { EmptyState, ListRowSkeleton, RatingSummary, SkeletonGroup, StatusPill, TravellerAvatar, VerifiedBadge } from './travelUi';
import { ui } from './travelTheme';
import DrawerScreen, { ScreenTabs } from './drawer/DrawerScreen';

const followLabel = (id, followers, following) => {
  if (followers.has(id) && following.has(id)) return ['Mutual', 'accent'];
  if (followers.has(id)) return ['Follows you', 'soft'];
  if (following.has(id)) return ['You follow', 'neutral'];
  return null;
};

async function loadCompanions(supabase, userId, hidden) {
  const [myRowsResult, followersResult, followingResult] = await Promise.all([
    supabase.from('trip_members').select('trip_id').eq('user_id', userId).limit(300),
    supabase.from('follows').select('follower_id').eq('following_id', userId).eq('status', 'accepted').limit(1000),
    supabase.from('follows').select('following_id').eq('follower_id', userId).eq('status', 'accepted').limit(1000)
  ]);
  if (myRowsResult.error) throw myRowsResult.error;
  const followers = new Set(followersResult.error ? [] : (followersResult.data || []).map((row) => row.follower_id));
  const following = new Set(followingResult.error ? [] : (followingResult.data || []).map((row) => row.following_id));
  const tripIds = (myRowsResult.data || []).map((row) => row.trip_id);

  const byUser = new Map();
  if (tripIds.length) {
    const [membersResult, tripsResult] = await Promise.all([
      supabase.from('trip_members').select('trip_id,user_id').in('trip_id', tripIds).neq('user_id', userId).limit(2000),
      supabase.from('trips').select('id,trip_code,title,destination,start_date,status').in('id', tripIds)
    ]);
    if (membersResult.error || tripsResult.error) throw membersResult.error || tripsResult.error;
    const trips = new Map((tripsResult.data || []).map((trip) => [trip.id, trip]));
    (membersResult.data || []).forEach((row) => {
      if (hidden.has(row.user_id) || !trips.has(row.trip_id)) return;
      const list = byUser.get(row.user_id) || [];
      list.push(trips.get(row.trip_id));
      byUser.set(row.user_id, list);
    });
  }
  const mutualIds = [...followers].filter((id) => following.has(id) && !hidden.has(id));
  const ids = [...new Set([...byUser.keys(), ...mutualIds])];
  if (!ids.length) return { companions: [], mutual: [], followers, following };

  const [profilesResult, statsResult] = await Promise.all([
    supabase.from('profiles').select(TRAVELLER_COLUMNS).in('id', ids.slice(0, 600)),
    supabase.rpc('caspian_traveller_stats', { p_user_ids: [...byUser.keys()] })
  ]);
  if (profilesResult.error) throw profilesResult.error;
  const stats = statsById(statsResult.error ? [] : statsResult.data);
  const people = new Map((profilesResult.data || []).map((profile) => [profile.id, profile]));
  const byName = (first, second) => (first.profile.username || '').localeCompare(second.profile.username || '');
  const entry = (id) => ({
    profile: people.get(id),
    stats: stats.get(id),
    trips: [...(byUser.get(id) || [])].sort((first, second) => String(second.start_date || '').localeCompare(String(first.start_date || '')))
  });
  return {
    companions: [...byUser.keys()].filter((id) => people.has(id)).map(entry)
      .sort((first, second) => second.trips.length - first.trips.length || byName(first, second)),
    mutual: mutualIds.filter((id) => people.has(id)).map(entry)
      .sort((first, second) => second.trips.length - first.trips.length || byName(first, second)),
    followers,
    following
  };
}

// A trip you shared, named by its place (the trip ID is for search, not for reading).
const placeChip = 'inline-flex h-6 max-w-[10rem] items-center gap-1 rounded-full bg-white/[0.06] px-2 text-[11px] font-semibold text-cp-ink-2';

function PersonCard({ person, followers, following, onOpenProfile, onMessage, onOpenTrip }) {
  const { profile, stats, trips } = person;
  const name = profile.username || 'traveller';
  const relation = followLabel(profile.id, followers, following);
  return (
    <li className={`${ui.card} p-3.5`}>
      <button type="button" onClick={() => onOpenProfile(profile.id)} className="flex w-full min-w-0 items-center gap-3 text-left">
        <TravellerAvatar profile={profile} size="h-12 w-12" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1 text-[14.5px] font-semibold"><span className="truncate">{name}</span><VerifiedBadge verified={profile.is_verified} /></span>
          {profile.full_name && <span className="block truncate text-xs text-cp-sub">{profile.full_name}</span>}
          {stats && <RatingSummary stats={stats} />}
        </span>
        {relation && <StatusPill tone={relation[1]}>{relation[0]}</StatusPill>}
      </button>
      {trips.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11.5px] text-cp-sub">{trips.length} trip{trips.length === 1 ? '' : 's'} together</span>
          {trips.slice(0, 3).map((trip) => (
            onOpenTrip
              ? <button key={trip.id} type="button" aria-label={`Open trip: ${tripTitleOf(trip)}`} onClick={() => onOpenTrip(trip.id)} className={`${placeChip} transition active:scale-95 cp-hit`}><MapPin size={11} aria-hidden className="shrink-0" /><span className="truncate">{trip.destination || tripTitleOf(trip)}</span></button>
              : <span key={trip.id} title={tripTitleOf(trip)} className={placeChip}><MapPin size={11} aria-hidden className="shrink-0" /><span className="truncate">{trip.destination || tripTitleOf(trip)}</span></span>
          ))}
          {trips.length > 3 && <span className="text-[11px] tabular-nums text-cp-sub">+{trips.length - 3}</span>}
        </div>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-3">
        {onMessage && (
          <button type="button" aria-label={`Message ${name}`} onClick={() => onMessage(profile.id)} className={`${ui.primary} h-11 text-[13px]`}>
            <MessagesIcon size={16} />Message
          </button>
        )}
        <button type="button" aria-label={`View ${name}'s profile`} onClick={() => onOpenProfile(profile.id)} className={`${ui.secondary} h-11 text-[13px] ${onMessage ? '' : 'col-span-2'}`}>
          <UserRound size={16} aria-hidden />View profile
        </button>
      </div>
    </li>
  );
}

// Everyone the member has shared a trip with (as host or companion), and the travellers who
// follow them back. Blocked accounts never show.
export default function CompanionsScreen({ supabase, currentUser, blockedIds = [], onClose, onOpenProfile, onMessage, onExplore, onOpenTrip }) {
  const userId = currentUser?.id || '';
  const [data, setData] = useState({ companions: [], mutual: [], followers: new Set(), following: new Set() });
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [tab, setTab] = useState('trips');
  // A string key keeps the loader stable when the parent passes a new (but equal) array.
  const blockedKey = (blockedIds || []).join(',');

  const load = useCallback(async () => {
    if (!userId) return;
    setState('loading');
    setError('');
    try {
      const result = await loadCompanions(supabase, userId, new Set(blockedKey ? blockedKey.split(',') : []));
      setData(result);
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

  const ready = state === 'ready';
  const list = tab === 'trips' ? data.companions : data.mutual;
  const tabs = useMemo(() => [
    ['trips', 'Travelled with', ready ? data.companions.length : null],
    ['mutual', 'Mutual', ready ? data.mutual.length : null]
  ], [data.companions.length, data.mutual.length, ready]);

  return (
    <DrawerScreen title="Companions" subtitle="People you travel with and know" onClose={onClose}>
      <ScreenTabs label="Companions" tabs={tabs} value={tab} onChange={setTab} />
      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-3 pb-10 pt-1" data-companions-tab={tab}>
        {state === 'loading' && <SkeletonGroup label="Loading companions"><ListRowSkeleton rows={5} /></SkeletonGroup>}
        {state === 'error' && (
          <div role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
            {error}
            <button type="button" onClick={() => void load()} className="mt-2 flex items-center gap-1.5 text-xs font-semibold cp-hit"><RefreshCw size={13} />Try again</button>
          </div>
        )}
        {ready && !list.length && (
          tab === 'trips'
            ? (
              <EmptyState
                icon={Users}
                title="No companions yet"
                description="Join or host a trip. Everyone you travel with shows up here, ready to message."
                actionLabel={onExplore ? 'Explore trips' : ''}
                onAction={onExplore}
                className="py-14"
              />
            )
            : (
              <EmptyState
                icon={UserRound}
                title="No mutual connections yet"
                description="Travellers you follow who follow you back show up here."
                actionLabel={onExplore ? 'Explore trips' : ''}
                onAction={onExplore}
                className="py-14"
              />
            )
        )}
        {ready && list.length > 0 && (
          <ul className="m-0 list-none space-y-2.5 p-0">
            {list.map((person) => (
              <PersonCard
                key={person.profile.id}
                person={person}
                followers={data.followers}
                following={data.following}
                onOpenProfile={onOpenProfile}
                onMessage={onMessage}
                onOpenTrip={onOpenTrip}
              />
            ))}
          </ul>
        )}
      </div>
    </DrawerScreen>
  );
}
