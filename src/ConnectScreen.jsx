import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Lock, Plus, Search, SquarePen, UserCheck, Users, X } from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import { EmptyState, Sheet, Skeleton, SkeletonGroup, TravellerAvatar, VerifiedBadge } from './travelUi';
import { ui } from './travelTheme';
import { isMissingSchemaError } from './tripUtils';
import { messageAllowed } from './discoverApi';
import { FollowButton } from './TravelerCards';
import { followStateFor, useFollowAction } from './followActions';
import { errorReason, userError } from './userMessages';
import { timeAgo } from './reels/reelsApi';
import { cleanQuery, fetchSuggestedTravelers, rankByTravelStyle, recommendationReason, searchPeople, searchReason, withTravelStyles } from './connectApi';
import { readTravelStyle } from './travelStyle';
import { useBackLayer } from './backStack';

// Connect: your follow requests, travel and social recommendations (mutual friends, shared
// interests, your city, upcoming trips) and people search. There is no list of every member:
// people show up here for a reason, or when you search for them. The server applies blocks,
// privacy and account suggestions settings (connectApi.js).
const CIRCLE_LIMIT = 60;
const NOTE_MAX = 60;
const NOTE_TTL_MS = 24 * 60 * 60 * 1000;
const REQUESTS_PREVIEW = 3;
const SEARCH_DELAY_MS = 280;
const CIRCLE_COLUMNS = 'id,username,full_name,avatar_url,is_verified,blocked_users,privacy_settings,profile_note,note_expires_at';
const CIRCLE_BASE_COLUMNS = 'id,username,full_name,avatar_url,blocked_users,privacy_settings';

const FILTERS = [
  { id: 'suggested', label: 'Suggested' },
  { id: 'requests', label: 'Requests' },
  { id: 'interests', label: 'Same interests' },
  { id: 'nearby', label: 'Nearby' }
];
const FOCUS_BY_FILTER = { suggested: '', interests: 'interests', nearby: 'nearby' };
const RECOMMENDATION_COPY = {
  suggested: {
    title: 'Recommended for you',
    subtitle: 'Mutual friends, shared interests, your city and recent trips.',
    emptyTitle: 'No suggestions right now',
    emptyText: 'Follow a few travellers and add your interests and home city in Edit profile. Suggestions grow from there.'
  },
  interests: {
    title: 'People who share your interests',
    subtitle: 'Travellers who like the same kinds of trips as you.',
    emptyTitle: 'No one with your interests yet',
    emptyText: 'Add travel interests in Edit profile to find people who like the same trips.'
  },
  nearby: {
    title: 'Travellers near you',
    subtitle: 'People from your home city.',
    emptyTitle: 'No travellers from your city yet',
    emptyText: 'Add your home city in Edit profile to meet travellers near you.'
  }
};

const noteActive = (row) => Boolean(row?.profile_note && row?.note_expires_at && new Date(row.note_expires_at).getTime() > Date.now());

// Dismissed suggestions stay hidden on this device. Storage can be unavailable; then they reset per visit.
const dismissKey = (userId) => `caspian:connect-dismissed:${userId}`;
const readDismissed = (userId) => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(dismissKey(userId)) || '[]');
    return new Set(Array.isArray(stored) ? stored : []);
  } catch {
    return new Set();
  }
};
const writeDismissed = (userId, ids) => {
  try {
    window.localStorage.setItem(dismissKey(userId), JSON.stringify([...ids].slice(-200)));
  } catch {
    // Best-effort only.
  }
};

// Centered with flexbox.
function NoteBubble({ text, placeholder = false }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-x-0 -top-[18px] z-10 flex justify-center">
      <span className={`flex w-max max-w-[92px] shrink-0 items-center gap-0.5 rounded-2xl border px-2 py-1 text-[10px] leading-tight shadow-[0_6px_16px_-6px_rgba(0,0,0,0.8)] ${placeholder
        ? 'border-white/[0.1] bg-cp-input text-cp-sub'
        : 'border-white/[0.12] bg-cp-raised font-medium text-cp-ink'}`}
      >
        {placeholder && <Plus size={10} strokeWidth={3} className="shrink-0" />}
        <span className="line-clamp-2 break-words text-center">{text}</span>
      </span>
    </span>
  );
}

// A photo with a small lock for private accounts.
function PersonAvatar({ person, size, className = '' }) {
  return (
    <span className="relative shrink-0">
      <TravellerAvatar profile={person} size={size} className={className} />
      {person.is_private && (
        <span role="img" aria-label="Private account" data-private-badge="" className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-cp-card bg-cp-raised text-cp-ink">
          <Lock size={10} strokeWidth={2.6} aria-hidden />
        </span>
      )}
    </span>
  );
}

const REASON_TONES = {
  mutual: 'border-[#2563EB]/40 bg-[#2563EB]/[0.14] text-cp-link-soft',
  follows: 'border-[#2563EB]/40 bg-[#2563EB]/[0.14] text-cp-link-soft',
  interest: 'border-[#2563EB]/25 bg-[#2563EB]/[0.08] text-cp-link-soft',
  style: 'border-[#2563EB]/25 bg-[#2563EB]/[0.08] text-cp-link-soft',
  city: 'border-white/[0.1] bg-white/[0.05] text-cp-ink-2',
  active: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
  new: 'border-white/[0.1] bg-white/[0.05] text-cp-ink-2'
};
function ReasonBadge({ reason }) {
  if (!reason) return null;
  return (
    <span data-reason={reason.kind} className={`inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${REASON_TONES[reason.kind] || REASON_TONES.new}`}>
      <span className="truncate">{reason.label}</span>
    </span>
  );
}

function RecommendationCard({ person, reason, followState, busy, onToggleFollow, onOpenProfile, onDismiss }) {
  const name = person.full_name.trim() || person.username;
  return (
    <li data-recommendation={person.id} className="cp-surface relative flex min-w-0 flex-col items-center rounded-2xl px-2.5 pb-3 pt-4 text-center">
      <button
        type="button"
        onClick={() => onDismiss(person.id)}
        aria-label={`Hide suggestion ${person.username}`}
        className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full text-cp-faint transition hover:bg-white/[0.06] hover:text-cp-ink active:scale-90 cp-hit"
      >
        <X size={14} aria-hidden />
      </button>
      <button type="button" onClick={() => onOpenProfile(person.id)} aria-label={`View ${name}'s profile`} className="flex w-full min-w-0 flex-col items-center rounded-xl transition-transform duration-150 active:scale-[0.97]">
        <PersonAvatar person={person} size="h-16 w-16" className="text-lg ring-2 ring-white/10" />
        <span className="mt-2 flex max-w-full items-center justify-center gap-1 text-[13px] font-bold text-cp-ink">
          <span className="truncate">{name}</span>
          <VerifiedBadge verified={person.is_verified} size={13} />
        </span>
        <span className="block max-w-full truncate text-[11px] text-cp-sub">{person.username}</span>
        <span className="mt-2 flex h-[22px] max-w-full items-center justify-center"><ReasonBadge reason={reason} /></span>
      </button>
      <FollowButton className="mt-2.5 w-full" state={followState} busy={busy} username={person.username} onClick={() => void onToggleFollow(person.id)} />
    </li>
  );
}

function PersonRow({ person, reason, followState, busy, onToggleFollow, onMessage, onOpenProfile }) {
  const name = person.full_name.trim() || person.username;
  return (
    <li data-person-row={person.id}>
      <div className="flex items-center gap-3 rounded-2xl px-2 py-2.5">
        <button type="button" onClick={() => onOpenProfile(person.id)} aria-label={`View ${name}'s profile`} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <PersonAvatar person={person} size="h-12 w-12" className="text-sm ring-1 ring-white/10" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-[14px] font-bold tracking-[-0.01em] text-cp-ink">
              <span className="truncate">{name}</span>
              <VerifiedBadge verified={person.is_verified} size={13} />
            </span>
            <span className="block truncate text-xs text-cp-sub">{person.username}{person.is_private ? ' · Private' : ''}</span>
            {reason && <span className="mt-1 flex"><ReasonBadge reason={reason} /></span>}
          </span>
        </button>
        <div className="flex shrink-0 flex-col gap-1.5">
          <FollowButton className="w-[104px]" state={followState} busy={busy} username={person.username} onClick={() => void onToggleFollow(person.id)} />
          {person.messages_open && (
            <button type="button" aria-label={`Message ${person.username}`} onClick={() => onMessage(person.id)} className={`${ui.secondary} h-9 w-[104px] px-2 text-xs cp-hit`}>
              <MessagesIcon size={14} aria-hidden />Message
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function RequestRow({ request, busy, onRespond, onOpenProfile }) {
  const person = request.profile || {};
  const name = person.full_name?.trim() || person.username || 'Traveller';
  return (
    <li data-connect-request={request.follower_id} className="flex items-center gap-3 px-4 py-2.5">
      <button type="button" onClick={() => onOpenProfile(request.follower_id)} aria-label={`View ${name}'s profile`} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <TravellerAvatar profile={person} size="h-11 w-11" className="text-sm ring-1 ring-white/10" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-bold text-cp-ink">{name}</span>
          <span className="block truncate text-xs text-cp-sub">{person.username || 'member'}{request.created_at ? ` · ${timeAgo(request.created_at)}` : ''}</span>
        </span>
      </button>
      <div className="flex shrink-0 gap-1.5">
        <button type="button" disabled={busy} onClick={() => void onRespond(request, true)} aria-label={`Confirm ${person.username || 'member'}`} className={`${ui.primary} h-9 px-3 text-xs cp-hit`}>
          {busy ? '…' : 'Confirm'}
        </button>
        <button type="button" disabled={busy} onClick={() => void onRespond(request, false)} aria-label={`Delete request from ${person.username || 'member'}`} className={`${ui.secondary} h-9 px-3 text-xs cp-hit`}>
          Delete
        </button>
      </div>
    </li>
  );
}

const CardsSkeleton = () => (
  <SkeletonGroup label="Loading suggestions" className="grid grid-cols-2 gap-2.5 px-4">
    {[0, 1, 2, 3].map((index) => <Skeleton key={index} className="h-[206px] rounded-2xl" />)}
  </SkeletonGroup>
);
const RowsSkeleton = ({ rows = 3 }) => (
  <SkeletonGroup label="Searching" className="space-y-1 px-2">
    {Array.from({ length: rows }, (_, index) => (
      <div key={index} className="flex items-center gap-3 py-2.5">
        <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-3.5 w-1/2" /><Skeleton className="h-3 w-1/3" /></div>
        <Skeleton className="h-9 w-[104px] rounded-xl" />
      </div>
    ))}
  </SkeletonGroup>
);

export default function ConnectScreen({
  supabase,
  currentUser,
  viewerProfile = null,
  username = '',
  avatarUrl = '',
  followingUserIds = [],
  pendingFollowUserIds = [],
  onlineUserIds = [],
  followRequests = [],
  requestBusyId = null,
  onRespondRequest,
  onToggleFollow,
  onOpenProfile,
  onMessage,
  onCompose,
  onClose,
  refreshToken = 0
}) {
  const userId = currentUser?.id || '';
  const [reloadKey, setReloadKey] = useState(0);
  const [filter, setFilter] = useState('suggested');
  const [recs, setRecs] = useState({});
  const [dismissed, setDismissed] = useState(() => readDismissed(userId));
  const [term, setTerm] = useState('');
  const [found, setFound] = useState({ query: '', status: 'idle', people: [] });
  const [searchRetry, setSearchRetry] = useState(0);
  const loadingKeysRef = useRef(new Set());
  const [circle, setCircle] = useState({ key: '', own: null, rows: [] });
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState('');
  // Android back and Escape close the note sheet before Connect itself.
  useBackLayer(noteOpen, () => { if (!noteSaving) setNoteOpen(false); });
  const [busyIds, toggleFollow] = useFollowAction(onToggleFollow);

  const displayName = username || viewerProfile?.username || '';
  const typed = term.trim();
  const query = cleanQuery(term);
  const focus = FOCUS_BY_FILTER[filter];
  const recsKey = `${userId}:${refreshToken}:${reloadKey}:${focus ?? 'none'}`;
  const current = focus === undefined ? null : recs[recsKey] || null;
  // Your travel preferences explain matches, and lead the Shared interests list.
  const myStyleKey = JSON.stringify(viewerProfile?.privacy_settings?.travel_style || null);
  const myStyle = useMemo(() => readTravelStyle({ travel_style: JSON.parse(myStyleKey) }), [myStyleKey]);

  // Recommendations for the chosen filter, once per filter until a refresh. Each answer is kept
  // under its own filter, so switching back and forth never loads one twice.
  useEffect(() => {
    const key = recsKey;
    if (!userId || focus === undefined || recs[key] || loadingKeysRef.current.has(key)) return undefined;
    loadingKeysRef.current.add(key);
    fetchSuggestedTravelers(supabase, { focus })
      .then((people) => withTravelStyles(supabase, people))
      .then((people) => setRecs((previous) => ({ ...previous, [key]: { status: 'ready', people, error: '' } })))
      .catch((error) => {
        console.error('Connect suggestions error:', error?.message || error);
        setRecs((previous) => ({ ...previous, [key]: { status: 'error', people: [], error: errorReason(error) } }));
      })
      .finally(() => loadingKeysRef.current.delete(key));
    return undefined;
  }, [focus, recs, recsKey, supabase, userId]);

  // Search on the server, a moment after typing stops.
  useEffect(() => {
    if (!query || !userId) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      searchPeople(supabase, query)
        .then((people) => { if (active) setFound({ query, status: 'ready', people }); })
        .catch((error) => {
          console.error('Connect search error:', error?.message || error);
          if (active) setFound({ query, status: 'error', people: [] });
        });
    }, SEARCH_DELAY_MS);
    return () => { active = false; clearTimeout(timer); };
  }, [query, searchRetry, supabase, userId]);

  // "Your note" plus the people you follow, for the quick strip.
  const circleIds = followingUserIds.slice(0, CIRCLE_LIMIT).join(',');
  const circleKey = `${userId}:${refreshToken}:${circleIds}`;
  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    const ids = [userId, ...(circleIds ? circleIds.split(',') : [])];
    const fetchRows = (columns) => supabase.from('profiles').select(columns).in('id', ids);
    (async () => {
      const first = await fetchRows(CIRCLE_COLUMNS);
      const result = isMissingSchemaError(first.error) ? await fetchRows(CIRCLE_BASE_COLUMNS) : first;
      if (!active) return;
      if (result.error) {
        console.error('Connect circle error:', result.error.message);
        setCircle({ key: circleKey, own: null, rows: [] });
        return;
      }
      const rows = result.data || [];
      const own = rows.find((row) => row.id === userId) || null;
      const blocked = new Set(own?.blocked_users || []);
      const order = new Map(ids.map((id, index) => [id, index]));
      setCircle({
        key: circleKey,
        own,
        rows: rows
          .filter((row) => row.id !== userId && row.username && !blocked.has(row.id) && !(row.blocked_users || []).includes(userId))
          .sort((first, second) => (order.get(first.id) ?? 0) - (order.get(second.id) ?? 0))
      });
    })();
    return () => { active = false; };
  }, [circleIds, circleKey, supabase, userId]);

  const dismissSuggestion = useCallback((id) => {
    setDismissed((previous) => {
      const next = new Set(previous).add(id);
      writeDismissed(userId, next);
      return next;
    });
  }, [userId]);
  const restoreDismissed = () => {
    setDismissed(new Set());
    writeDismissed(userId, new Set());
  };

  const openNote = () => {
    setNoteDraft(noteActive(circle.own) ? circle.own.profile_note : '');
    setNoteError('');
    setNoteOpen(true);
  };

  const saveNote = async (nextNote) => {
    if (!userId || noteSaving) return;
    const note = String(nextNote).trim().slice(0, NOTE_MAX);
    setNoteSaving(true);
    setNoteError('');
    const { data: saved, error } = await supabase.from('profiles')
      .update({ profile_note: note || null, note_expires_at: note ? new Date(Date.now() + NOTE_TTL_MS).toISOString() : null })
      .eq('id', userId)
      .select('id,profile_note,note_expires_at')
      .single();
    setNoteSaving(false);
    if (error) {
      setNoteError(isMissingSchemaError(error) ? 'Notes are not set up on this server yet.' : userError(`Could not update your note.`, error));
      return;
    }
    setCircle((previous) => ({ ...previous, own: { ...previous.own, ...saved } }));
    setNoteOpen(false);
  };

  const onlineSet = new Set(onlineUserIds);
  const circleRows = circle.key === circleKey || circle.rows.length ? circle.rows : [];
  const strip = [...circleRows].sort((first, second) => (
    Number(onlineSet.has(second.id)) - Number(onlineSet.has(first.id)) || Number(noteActive(second)) - Number(noteActive(first))
  )).slice(0, 20);
  const ownNote = noteActive(circle.own) ? circle.own.profile_note : '';
  const followState = (id) => followStateFor(id, followingUserIds, pendingFollowUserIds);
  const requests = followRequests.filter((request) => request?.follower_id && request.profile);
  const recStatus = current?.status || 'loading';
  const allPeople = focus === 'interests' ? rankByTravelStyle(current?.people || [], myStyle) : current?.people || [];
  const people = allPeople.filter((person) => !dismissed.has(person.id));
  const hiddenCount = allPeople.length - people.length;
  const copy = RECOMMENDATION_COPY[filter];
  const searching = Boolean(query) && found.query !== query;
  const results = found.query === query ? found.people : [];

  const requestRows = (rows) => (
    <ul className="divide-y divide-white/[0.05]">
      {rows.map((request) => (
        <RequestRow
          key={request.follower_id}
          request={request}
          busy={requestBusyId === request.follower_id}
          onRespond={onRespondRequest}
          onOpenProfile={onOpenProfile}
        />
      ))}
    </ul>
  );

  return (
    <section aria-label="Connect" className="cp-ambient flex h-full min-h-0 flex-col text-cp-ink">
      <header className="cp-glass-header shrink-0 px-3 pb-2">
        <div className="mx-auto flex h-11 w-full max-w-lg items-center gap-2">
          <button type="button" onClick={() => onClose?.()} aria-label="Back" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/[0.06] active:scale-90 cp-hit">
            <ArrowLeft size={21} />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-[17px] font-extrabold tracking-[-0.02em]">{displayName ? `${displayName}` : 'Connect'}</h1>
          <button type="button" onClick={() => onCompose?.()} aria-label="New message" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/[0.06] active:scale-90 cp-hit">
            <SquarePen size={21} strokeWidth={1.9} />
          </button>
        </div>
      </header>

      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <div className="mx-auto w-full max-w-lg pb-[max(2rem,var(--cp-safe-bottom))]">
          <div className="px-4 pt-2">
            <label className="relative block">
              <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-3.5 text-cp-faint" />
              <input
                type="search"
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="Search by name, username, city, or interest"
                aria-label="Search by name, username, city, or interest"
                autoComplete="off"
                enterKeyHint="search"
                maxLength={80}
                className={`cp-input h-11 w-full rounded-xl pl-9 text-sm placeholder:text-[13px] [&::-webkit-search-cancel-button]:hidden ${term ? 'pr-10' : 'pr-2.5'}`}
              />
              {term && (
                <button type="button" onClick={() => setTerm('')} aria-label="Clear search" className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full text-cp-sub hover:text-cp-ink cp-hit">
                  <X size={15} />
                </button>
              )}
            </label>
          </div>

          {typed ? (
            <section aria-label="Search results" aria-busy={searching} className="px-2 pt-4">
              {!query ? (
                <p className="px-2 py-6 text-center text-sm text-cp-sub">Type a name, username, city or interest.</p>
              ) : (
                <>
                  <p className="mb-1 flex items-center justify-between px-2 text-[11px] font-bold uppercase tracking-[0.14em] text-cp-faint">
                    <span>{searching ? 'Travellers' : `${results.length} traveller${results.length === 1 ? '' : 's'}`}</span>
                    {searching && <span className="normal-case tracking-normal text-cp-sub">Searching…</span>}
                  </p>
                  {searching ? <RowsSkeleton /> : found.status === 'error' ? (
                    <EmptyState icon={Search} title="Search is unavailable" description="Search is unavailable right now. Try again in a moment." actionLabel="Try again" onAction={() => { setFound({ query: '', status: 'idle', people: [] }); setSearchRetry((value) => value + 1); }} />
                  ) : results.length ? (
                    <ul className="space-y-0.5">
                      {results.map((person) => (
                        <PersonRow
                          key={person.id}
                          person={person}
                          reason={searchReason(person, query)}
                          followState={followState(person.id)}
                          busy={busyIds.has(person.id)}
                          onToggleFollow={toggleFollow}
                          onMessage={onMessage}
                          onOpenProfile={onOpenProfile}
                        />
                      ))}
                    </ul>
                  ) : (
                    <EmptyState
                      icon={Search}
                      title="No travellers found"
                      description={`Nobody matches “${query}”. Try a name, a username, a city like Delhi or an interest like Trekking.`}
                    />
                  )}
                </>
              )}
            </section>
          ) : (
            <>
              <section aria-label="Notes and people you follow" className="native-scrollbar-hidden flex gap-3 overflow-x-auto px-4 pb-1 pt-9">
                <button type="button" onClick={openNote} aria-label={ownNote ? `Your note: ${ownNote}. Edit note` : 'Add a note'} className="w-[72px] shrink-0 text-center transition-transform duration-150 active:scale-95">
                  <span className="relative mx-auto block w-fit">
                    <NoteBubble text={ownNote || 'Your note'} placeholder={!ownNote} />
                    <TravellerAvatar profile={{ username: displayName, avatar_url: avatarUrl }} size="h-16 w-16" className="text-lg ring-1 ring-white/10" />
                  </span>
                  <span className="mt-1.5 block truncate text-[11px] text-cp-sub">Your note</span>
                </button>
                {strip.map((person) => {
                  const note = noteActive(person) ? person.profile_note : '';
                  const online = onlineSet.has(person.id);
                  const chat = messageAllowed(person);
                  return (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => (chat ? onMessage(person.id) : onOpenProfile(person.id))}
                      aria-label={`${chat ? 'Message' : 'View'} ${person.username}${online ? ', active now' : ''}${note ? `. Note: ${note}` : ''}`}
                      className="w-[72px] shrink-0 text-center transition-transform duration-150 active:scale-95"
                    >
                      <span className="relative mx-auto block w-fit">
                        {note && <NoteBubble text={note} />}
                        <TravellerAvatar profile={person} size="h-16 w-16" className="text-lg ring-1 ring-white/10" />
                        {online && <span aria-hidden className="absolute bottom-0.5 right-0.5 h-4 w-4 rounded-full border-[3px] border-cp-bg bg-emerald-400" />}
                      </span>
                      <span className="mt-1.5 block truncate text-[11px] text-cp-ink-3">{person.full_name?.split(' ')[0] || person.username}</span>
                    </button>
                  );
                })}
                {circle.key !== circleKey && !circle.rows.length && followingUserIds.length > 0 && [0, 1, 2].map((index) => (
                  <span key={index} aria-hidden className="w-[72px] shrink-0"><Skeleton className="mx-auto h-16 w-16 rounded-full" /><Skeleton className="mx-auto mt-2 h-2.5 w-12" /></span>
                ))}
              </section>

              <div role="group" aria-label="Show" className="native-scrollbar-hidden -mb-0.5 flex gap-2 overflow-x-auto px-4 pb-1.5 pt-4">
                {FILTERS.map((item) => {
                  const on = filter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-connect-filter={item.id}
                      aria-pressed={on}
                      onClick={() => setFilter(item.id)}
                      className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition active:scale-95 ${on
                        ? 'border-[#2563EB] bg-[#2563EB] text-white'
                        : 'border-white/[0.1] bg-white/[0.04] text-cp-ink-2 hover:bg-white/[0.07]'} cp-hit`}
                    >
                      {item.label}
                      {item.id === 'requests' && requests.length > 0 && (
                        <span className={`min-w-[18px] rounded-full px-1 text-[10px] tabular-nums leading-[18px] ${on ? 'bg-white/25 text-white' : 'bg-[#2563EB] text-white'}`}>{requests.length}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {filter === 'requests' ? (
                <section aria-labelledby="cp-connect-requests" className="pt-4">
                  <h2 id="cp-connect-requests" className="px-4 text-[15px] font-bold tracking-[-0.02em]">Follow requests</h2>
                  {requests.length ? <div className="pt-1">{requestRows(requests)}</div> : (
                    <EmptyState icon={UserCheck} title="No follow requests" description="When someone asks to follow your private account, it shows up here." />
                  )}
                </section>
              ) : (
                <>
                  {filter === 'suggested' && requests.length > 0 && (
                    <section aria-labelledby="cp-connect-requests" className="pt-4">
                      <div className="flex items-end justify-between gap-3 px-4">
                        <h2 id="cp-connect-requests" className="text-[15px] font-bold tracking-[-0.02em]">
                          Follow requests<span className="ml-1.5 text-xs font-semibold tabular-nums text-cp-sub">{requests.length}</span>
                        </h2>
                        {requests.length > REQUESTS_PREVIEW && (
                          <button type="button" onClick={() => setFilter('requests')} className="shrink-0 rounded-full px-2 py-1 text-xs font-semibold text-cp-link-soft transition hover:bg-white/[0.04] active:scale-95 cp-hit">See all</button>
                        )}
                      </div>
                      <div className="pt-1">{requestRows(requests.slice(0, REQUESTS_PREVIEW))}</div>
                    </section>
                  )}

                  <section aria-labelledby="cp-connect-recommended" aria-busy={recStatus === 'loading'} className="pt-5">
                    <div className="mb-2.5 px-4">
                      <h2 id="cp-connect-recommended" className="text-[15px] font-bold tracking-[-0.02em]">{copy.title}</h2>
                      <p className="mt-0.5 text-xs text-cp-sub">{copy.subtitle}</p>
                    </div>
                    {recStatus === 'loading' ? <CardsSkeleton /> : recStatus === 'error' ? (
                      <EmptyState icon={Users} title="Couldn't load suggestions" description={current.error} actionLabel="Try again" onAction={() => setReloadKey((key) => key + 1)} />
                    ) : people.length ? (
                      <ul aria-label={copy.title} className="grid grid-cols-2 gap-2.5 px-4">
                        {people.map((person) => (
                          <RecommendationCard
                            key={person.id}
                            person={person}
                            reason={recommendationReason(person, focus, myStyle)}
                            followState={followState(person.id)}
                            busy={busyIds.has(person.id)}
                            onToggleFollow={toggleFollow}
                            onOpenProfile={onOpenProfile}
                            onDismiss={dismissSuggestion}
                          />
                        ))}
                      </ul>
                    ) : hiddenCount > 0 ? (
                      <EmptyState icon={Users} title="You're all caught up" description="You hid every suggestion here." actionLabel="Show hidden suggestions" onAction={restoreDismissed} />
                    ) : (
                      <EmptyState icon={Users} title={copy.emptyTitle} description={copy.emptyText} />
                    )}
                  </section>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {noteOpen && (
        <Sheet title="Your note" onClose={() => setNoteOpen(false)} busy={noteSaving}>
          <form onSubmit={(event) => { event.preventDefault(); void saveNote(noteDraft); }} className="space-y-4 pb-2 pt-8">
            <div className="flex justify-center">
              <span className="relative block w-fit">
                <NoteBubble text={noteDraft.trim() || 'Share a thought…'} placeholder={!noteDraft.trim()} />
                <TravellerAvatar profile={{ username: displayName, avatar_url: avatarUrl }} size="h-20 w-20" className="text-xl ring-1 ring-white/10" />
              </span>
            </div>
            <label className="block">
              <span className="sr-only">Note</span>
              <input
                value={noteDraft}
                onChange={(event) => setNoteDraft(event.target.value.slice(0, NOTE_MAX))}
                maxLength={NOTE_MAX}
                placeholder="Heading to Spiti next month…"
                className={ui.input}
              />
            </label>
            <p className="flex justify-between text-[11px] text-cp-faint">
              <span>People who follow you see it for 24 hours.</span>
              <span className="tabular-nums">{noteDraft.length}/{NOTE_MAX}</span>
            </p>
            {noteError && <p role="alert" className="text-sm text-rose-300">{noteError}</p>}
            <button type="submit" disabled={noteSaving || !noteDraft.trim()} className={`${ui.primary} h-11 w-full text-sm`}>
              {noteSaving ? 'Saving…' : 'Share note'}
            </button>
            {ownNote && (
              <button type="button" disabled={noteSaving} onClick={() => void saveNote('')} className="w-full py-1 text-sm font-semibold text-rose-300 disabled:opacity-60">
                Remove note
              </button>
            )}
          </form>
        </Sheet>
      )}
    </section>
  );
}
