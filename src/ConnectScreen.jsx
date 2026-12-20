import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, MessageCircle, Plus, Search, SquarePen, UserRoundPlus, Users, X } from 'lucide-react';
import { EmptyState, Sheet, Skeleton, SkeletonGroup, TravellerAvatar, VerifiedBadge } from './travelUi';
import { ui } from './travelTheme';
import { isMissingSchemaError } from './tripUtils';
import {
  fetchMembersPage, loadRecentActivity, loadViewerContext, messageAllowed, searchTravelers, suggestTravelers, travelerMatches
} from './discoverApi';
import { FollowButton, TravelerMiniCard, TravelerTags } from './TravelerCards';
import { followStateFor, useFollowAction } from './followActions';

// Every person on this screen is a real row from public.profiles (see discoverApi.js for the
// visibility rules: no self, no blocked accounts either way, opted-out accounts hidden).
const SUGGESTION_LIMIT = 5;
// "See all" shows every eligible suggestion from the newest public members, not just the first 5.
const SUGGESTION_POOL = 100;
const MEMBERS_PAGE_SIZE = 30;
const CIRCLE_LIMIT = 60;
const NOTE_MAX = 60;
const NOTE_TTL_MS = 24 * 60 * 60 * 1000;
const CIRCLE_COLUMNS = 'id,username,full_name,avatar_url,is_verified,blocked_users,privacy_settings,profile_note,note_expires_at';
const CIRCLE_BASE_COLUMNS = 'id,username,full_name,avatar_url,blocked_users,privacy_settings';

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

// Private accounts only match on name and @username; their bio and interests stay hidden.
const matchesTerm = (traveler, term) => {
  if (!traveler.is_private) return travelerMatches(traveler, term);
  const lower = term.replace(/^[@#]/, '').toLowerCase();
  return [traveler.username, traveler.full_name].some((value) => String(value || '').toLowerCase().includes(lower));
};
const searchRank = (traveler, lower) => {
  const username = String(traveler.username || '').toLowerCase();
  const name = String(traveler.full_name || '').toLowerCase();
  if (username === lower) return 0;
  if (username.startsWith(lower)) return 1;
  if (name.startsWith(lower) || name.includes(` ${lower}`)) return 2;
  if (username.includes(lower) || name.includes(lower)) return 3;
  return 4;
};

// Centered with flexbox, not translate utilities (the v3 CDN and v4 would both apply a translate).
function NoteBubble({ text, placeholder = false }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-x-0 -top-[18px] z-10 flex justify-center">
      <span className={`flex w-max max-w-[92px] shrink-0 items-center gap-0.5 rounded-2xl border px-2 py-1 text-[10px] leading-tight shadow-[0_6px_16px_-6px_rgba(0,0,0,0.8)] ${placeholder
        ? 'border-white/[0.1] bg-[#171717] text-[#9CA3AF]'
        : 'border-white/[0.12] bg-[#1E1E1E] font-medium text-[#F3F4F6]'}`}
      >
        {placeholder && <Plus size={10} strokeWidth={3} className="shrink-0" />}
        <span className="line-clamp-2 break-words text-center">{text}</span>
      </span>
    </span>
  );
}

function MemberRow({ traveler, followState, busy, onToggleFollow, onMessage, onOpenProfile }) {
  const name = traveler.full_name || traveler.username;
  const hasTags = traveler.interests.length > 0 || traveler.places.length > 0;
  return (
    <li>
      <div
        onClick={() => onOpenProfile(traveler.id)}
        className="flex cursor-pointer gap-3 rounded-2xl px-2 py-2.5 transition-colors duration-150 hover:bg-white/[0.03] active:bg-white/[0.05]"
      >
        <TravellerAvatar profile={traveler} size="h-12 w-12" className="mt-0.5 text-sm ring-1 ring-white/10" />
        <div className="min-w-0 flex-1">
          <button type="button" aria-label={`View ${name}'s profile`} className="block w-full min-w-0 text-left">
            <span className="flex items-center gap-1 text-[14px] font-bold tracking-[-0.01em] text-[#F3F4F6]">
              <span className="truncate">{name}</span>
              <VerifiedBadge verified={traveler.is_verified} size={13} />
            </span>
            <span className="block truncate text-xs text-[#9CA3AF]">
              @{traveler.username}{traveler.followsYou ? ' · Follows you' : ''}
            </span>
          </button>
          {traveler.is_private || hasTags ? (
            <div className="mt-1.5"><TravelerTags traveler={traveler} max={2} /></div>
          ) : traveler.bio ? (
            <p className="mt-1 line-clamp-1 text-xs text-[#9CA3AF]">{traveler.bio}</p>
          ) : null}
          <div className="mt-2 flex gap-2" onClick={(event) => event.stopPropagation()}>
            <FollowButton
              className="max-w-[136px] flex-1"
              state={followState}
              busy={busy}
              username={traveler.username}
              onClick={() => void onToggleFollow(traveler.id)}
            />
            {traveler.canMessage && (
              <button
                type="button"
                aria-label={`Message @${traveler.username}`}
                onClick={() => onMessage(traveler.id)}
                className={`${ui.secondary} h-9 max-w-[136px] flex-1 px-3 text-xs`}
              >
                <MessageCircle size={14} aria-hidden />Message
              </button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

const MemberRowsSkeleton = ({ rows = 4 }) => (
  <SkeletonGroup label="Loading travelers" className="space-y-1 px-2">
    {Array.from({ length: rows }, (_, index) => (
      <div key={index} className="flex gap-3 py-2.5">
        <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2 pt-1">
          <Skeleton className="h-3.5 w-1/2" />
          <Skeleton className="h-3 w-1/3" />
          <div className="flex gap-2 pt-1"><Skeleton className="h-9 w-28 rounded-xl" /><Skeleton className="h-9 w-28 rounded-xl" /></div>
        </div>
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
  onToggleFollow,
  onOpenProfile,
  onMessage,
  onCompose,
  onClose,
  refreshToken = 0
}) {
  const userId = currentUser?.id || '';
  const [reloadKey, setReloadKey] = useState(0);
  const loadKey = `${userId}:${refreshToken}:${reloadKey}`;
  const [data, setData] = useState({ key: '', status: 'loading', ctx: null, activity: null, suggested: [], members: [], page: 0, hasMore: false, error: '' });
  const [moreState, setMoreState] = useState('idle');
  const [dismissed, setDismissed] = useState(() => readDismissed(userId));
  const [term, setTerm] = useState('');
  const [remote, setRemote] = useState({ query: '', status: 'idle', travelers: [] });
  const [circle, setCircle] = useState({ key: '', own: null, rows: [] });
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [suggestionsExpanded, setSuggestionsExpanded] = useState(false);
  const [busyIds, toggleFollow] = useFollowAction(onToggleFollow);
  const scrollRef = useRef(null);
  const sentinelRef = useRef(null);
  const friendsRef = useRef(null);
  const suggestedRef = useRef(null);
  const loadingMoreRef = useRef(false);
  const loadMoreRef = useRef(() => {});

  const status = data.key === loadKey ? data.status : 'loading';
  const query = term.trim();
  const displayName = username || viewerProfile?.username || '';

  // Viewer context + suggestions + the first page of members.
  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    (async () => {
      try {
        const [ctx, activity] = await Promise.all([loadViewerContext(supabase, userId), loadRecentActivity(supabase)]);
        const [suggested, firstPage] = await Promise.all([
          suggestTravelers(supabase, { userId, ctx, activity, limit: SUGGESTION_POOL, pageSize: SUGGESTION_POOL }).catch((error) => {
            console.error('Connect suggestions error:', error?.message || error);
            return [];
          }),
          fetchMembersPage(supabase, { userId, ctx, activity, page: 0, pageSize: MEMBERS_PAGE_SIZE })
        ]);
        if (!active) return;
        setData({ key: loadKey, status: 'ready', ctx, activity, suggested, members: firstPage.travelers, page: 0, hasMore: firstPage.hasMore, error: '' });
        setMoreState('idle');
      } catch (error) {
        console.error('Connect load error:', error?.message || error);
        if (active) setData({ key: loadKey, status: 'error', ctx: null, activity: null, suggested: [], members: [], page: 0, hasMore: false, error: error?.message || 'Unknown error' });
      }
    })();
    return () => { active = false; };
  }, [loadKey, supabase, userId]);

  const loadMore = useCallback(async () => {
    if (data.status !== 'ready' || data.key !== loadKey || !data.hasMore || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setMoreState('loading');
    try {
      const next = await fetchMembersPage(supabase, { userId, ctx: data.ctx, activity: data.activity, page: data.page + 1, pageSize: MEMBERS_PAGE_SIZE });
      setData((previous) => {
        if (previous.key !== data.key) return previous;
        const seen = new Set(previous.members.map((member) => member.id));
        return { ...previous, members: [...previous.members, ...next.travelers.filter((member) => !seen.has(member.id))], page: previous.page + 1, hasMore: next.hasMore };
      });
      setMoreState('idle');
    } catch (error) {
      console.error('Connect members page error:', error?.message || error);
      setMoreState('error');
    } finally {
      loadingMoreRef.current = false;
    }
  }, [data, loadKey, supabase, userId]);

  useEffect(() => { loadMoreRef.current = loadMore; });

  // Infinite scroll. Re-observing after each page re-checks a sentinel that is still on screen.
  const membersCount = data.members.length;
  const canLoadMore = status === 'ready' && data.hasMore && moreState !== 'error' && !query;
  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = scrollRef.current;
    if (!canLoadMore || !sentinel || !root || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMoreRef.current();
    }, { root, rootMargin: '0px 0px 600px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [canLoadMore, membersCount]);

  // Typed search on the server (names include private accounts; bio, interests and places are public only).
  useEffect(() => {
    if (!query || status !== 'ready' || !data.ctx) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      searchTravelers(supabase, { userId, ctx: data.ctx, activity: data.activity, term: query })
        .then((travelers) => { if (active) setRemote({ query, status: 'ready', travelers }); })
        .catch((error) => {
          console.error('Connect search error:', error?.message || error);
          if (active) setRemote({ query, status: 'error', travelers: [] });
        });
    }, 280);
    return () => { active = false; clearTimeout(timer); };
  }, [data.activity, data.ctx, query, status, supabase, userId]);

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
      setNoteError(isMissingSchemaError(error) ? 'Notes are not set up on this server yet.' : `Could not update your note. ${error.message}`);
      return;
    }
    setCircle((previous) => ({ ...previous, own: { ...previous.own, ...saved } }));
    setNoteOpen(false);
  };

  const ctx = data.ctx;
  const canMessageRow = (row) => Boolean(ctx) && messageAllowed(row, ctx.followerIds.has(row.id));
  const onlineSet = new Set(onlineUserIds);
  const circleRows = circle.key === circleKey || circle.rows.length ? circle.rows : [];
  const strip = [...circleRows].sort((first, second) => (
    Number(onlineSet.has(second.id)) - Number(onlineSet.has(first.id)) || Number(noteActive(second)) - Number(noteActive(first))
  )).slice(0, 20);
  const ownNote = noteActive(circle.own) ? circle.own.profile_note : '';
  const eligibleSuggestions = data.suggested.filter((traveler) => !dismissed.has(traveler.id));
  const canExpandSuggestions = eligibleSuggestions.length > SUGGESTION_LIMIT;
  const showAllSuggestions = suggestionsExpanded && canExpandSuggestions;
  const suggestions = showAllSuggestions ? eligibleSuggestions : eligibleSuggestions.slice(0, SUGGESTION_LIMIT);
  const toggleSuggestions = () => {
    setSuggestionsExpanded((value) => !value);
    // Keep the section heading in view whether the list grows or shrinks.
    window.requestAnimationFrame(() => suggestedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  // Live filter: loaded members instantly, merged with server matches once they arrive.
  let results = [];
  if (query) {
    const byId = new Map();
    [...data.members, ...data.suggested].forEach((traveler) => { if (matchesTerm(traveler, query)) byId.set(traveler.id, traveler); });
    if (remote.query === query) remote.travelers.forEach((traveler) => byId.set(traveler.id, traveler));
    const lower = query.replace(/^[@#]/, '').toLowerCase();
    results = [...byId.values()].sort((first, second) => searchRank(first, lower) - searchRank(second, lower) || second.activity - first.activity);
  }
  const searching = Boolean(query) && status === 'ready' && remote.query !== query;

  const renderRows = (rows) => (
    <ul className="space-y-0.5">
      {rows.map((traveler) => (
        <MemberRow
          key={traveler.id}
          traveler={traveler}
          followState={followStateFor(traveler.id, followingUserIds, pendingFollowUserIds)}
          busy={busyIds.has(traveler.id)}
          onToggleFollow={toggleFollow}
          onMessage={onMessage}
          onOpenProfile={onOpenProfile}
        />
      ))}
    </ul>
  );

  return (
    <section aria-label="Connect" className="cp-ambient flex h-full min-h-0 flex-col text-[#F3F4F6]">
      <header className="cp-glass-header shrink-0 px-3 pb-2">
        <div className="mx-auto flex h-11 w-full max-w-lg items-center gap-2">
          <button type="button" onClick={() => onClose?.()} aria-label="Back" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/[0.06] active:scale-90">
            <ArrowLeft size={21} />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-[17px] font-extrabold tracking-[-0.02em]">{displayName ? `@${displayName}` : 'Connect'}</h1>
          <button type="button" onClick={() => onCompose?.()} aria-label="New message" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/[0.06] active:scale-90">
            <SquarePen size={21} strokeWidth={1.9} />
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-lg pb-[max(2rem,var(--cp-safe-bottom))]">
          <div className="px-4 pt-2">
            <label className="relative block">
              <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-3.5 text-[#8A8A8A]" />
              <input
                type="search"
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="Search travelers by name, @username, or interest..."
                aria-label="Search travelers by name, @username, or interest"
                autoComplete="off"
                enterKeyHint="search"
                className="cp-input h-11 w-full rounded-xl pl-10 pr-10 text-sm"
              />
              {term && (
                <button type="button" onClick={() => setTerm('')} aria-label="Clear search" className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full text-[#9CA3AF] hover:text-[#F3F4F6]">
                  <X size={15} />
                </button>
              )}
            </label>
          </div>

          {query ? (
            <section aria-label="Search results" aria-busy={searching} className="px-2 pt-4">
              <p className="mb-1 flex items-center justify-between px-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[#8A8A8A]">
                <span>{status === 'ready' ? `${results.length} traveler${results.length === 1 ? '' : 's'}` : 'Travelers'}</span>
                {searching && <span className="normal-case tracking-normal text-[#9CA3AF]">Searching…</span>}
              </p>
              {status === 'loading' ? <MemberRowsSkeleton rows={3} /> : status === 'error' ? (
                <EmptyState icon={Users} title="Couldn't load travelers" description={data.error} actionLabel="Try again" onAction={() => setReloadKey((key) => key + 1)} />
              ) : results.length ? renderRows(results) : !searching && (
                <EmptyState
                  icon={Search}
                  title="No travelers found"
                  description={remote.status === 'error' && remote.query === query ? 'Search is unavailable right now. Try again in a moment.' : `Nobody matches “${query}”. Try a name, @username or an interest like Trekking.`}
                />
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
                  <span className="mt-1.5 block truncate text-[11px] text-[#9CA3AF]">Your note</span>
                </button>
                {strip.map((person) => {
                  const note = noteActive(person) ? person.profile_note : '';
                  const online = onlineSet.has(person.id);
                  const chat = canMessageRow(person);
                  return (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => (chat ? onMessage(person.id) : onOpenProfile(person.id))}
                      aria-label={`${chat ? 'Message' : 'View'} @${person.username}${online ? ', active now' : ''}${note ? `. Note: ${note}` : ''}`}
                      className="w-[72px] shrink-0 text-center transition-transform duration-150 active:scale-95"
                    >
                      <span className="relative mx-auto block w-fit">
                        {note && <NoteBubble text={note} />}
                        <TravellerAvatar profile={person} size="h-16 w-16" className="text-lg ring-1 ring-white/10" />
                        {online && <span aria-hidden className="absolute bottom-0.5 right-0.5 h-4 w-4 rounded-full border-[3px] border-[#0A0A0A] bg-emerald-400" />}
                      </span>
                      <span className="mt-1.5 block truncate text-[11px] text-[#D1D5DB]">{person.full_name?.split(' ')[0] || person.username}</span>
                    </button>
                  );
                })}
                {circle.key !== circleKey && !circle.rows.length && followingUserIds.length > 0 && [0, 1, 2].map((index) => (
                  <span key={index} aria-hidden className="w-[72px] shrink-0"><Skeleton className="mx-auto h-16 w-16 rounded-full" /><Skeleton className="mx-auto mt-2 h-2.5 w-12" /></span>
                ))}
              </section>

              {(status === 'loading' || suggestions.length > 0) && (
                <section ref={suggestedRef} aria-labelledby="cp-connect-suggested" className="scroll-mt-2 pt-5">
                  <div className="mb-2.5 flex items-end justify-between gap-3 px-4">
                    <h2 id="cp-connect-suggested" className="text-[15px] font-bold tracking-[-0.02em]">
                      Suggested for you
                      {showAllSuggestions && <span className="ml-1.5 text-xs font-semibold tabular-nums text-[#9CA3AF]">{eligibleSuggestions.length}</span>}
                    </h2>
                    {status === 'ready' && canExpandSuggestions && (
                      <button
                        type="button"
                        aria-expanded={showAllSuggestions}
                        aria-controls="cp-connect-suggested-list"
                        onClick={toggleSuggestions}
                        className="shrink-0 rounded-full px-2 py-1 text-xs font-semibold text-[#60A5FA] transition hover:bg-white/[0.04] active:scale-95"
                      >
                        {showAllSuggestions ? 'Show less' : 'See all'}
                      </button>
                    )}
                  </div>
                  {status === 'loading' ? (
                    <SkeletonGroup label="Loading suggestions" className="flex gap-2.5 overflow-hidden px-4 pb-1">
                      {[0, 1, 2].map((index) => <Skeleton key={index} className="h-[214px] w-[156px] shrink-0 rounded-2xl" />)}
                    </SkeletonGroup>
                  ) : (
                    <div
                      id="cp-connect-suggested-list"
                      className={showAllSuggestions
                        ? 'grid grid-cols-2 gap-2.5 px-4 pb-1'
                        : 'native-scrollbar-hidden flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1'}
                    >
                      {suggestions.map((traveler) => (
                        <TravelerMiniCard
                          key={traveler.id}
                          fluid={showAllSuggestions}
                          traveler={traveler}
                          followState={followStateFor(traveler.id, followingUserIds, pendingFollowUserIds)}
                          busy={busyIds.has(traveler.id)}
                          onToggleFollow={toggleFollow}
                          onOpenProfile={onOpenProfile}
                          onDismiss={dismissSuggestion}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )}

              <section ref={friendsRef} aria-labelledby="cp-connect-friends" className="scroll-mt-2 px-2 pt-6">
                <div className="mb-1.5 px-2">
                  <h2 id="cp-connect-friends" className="flex items-center gap-1.5 text-[15px] font-bold tracking-[-0.02em]">
                    <UserRoundPlus size={16} aria-hidden className="shrink-0 text-[#3B82F6]" />
                    Find friends to follow and message
                  </h2>
                  <p className="mt-0.5 text-xs text-[#9CA3AF]">Everyone on Caspian, newest members first. Tap anyone to see their profile.</p>
                </div>
                {status === 'loading' ? <MemberRowsSkeleton rows={4} /> : status === 'error' ? (
                  <EmptyState icon={Users} title="Couldn't load travelers" description={data.error} actionLabel="Try again" onAction={() => setReloadKey((key) => key + 1)} />
                ) : !data.members.length ? (
                  <EmptyState icon={Users} title="No other travelers yet" description="When friends join Caspian, they'll show up here to follow and message." />
                ) : (
                  <>
                    {renderRows(data.members)}
                    {data.hasMore && (
                      <div ref={sentinelRef} className="pt-1">
                        {moreState === 'error' ? (
                          <button type="button" onClick={() => { setMoreState('idle'); void loadMore(); }} className={`${ui.secondary} mx-auto mt-2 flex h-10 px-4 text-xs`}>
                            Couldn't load more · Try again
                          </button>
                        ) : <MemberRowsSkeleton rows={2} />}
                      </div>
                    )}
                    {!data.hasMore && data.members.length > 6 && (
                      <p className="py-6 text-center text-xs text-[#8A8A8A]">You've seen everyone on Caspian.</p>
                    )}
                  </>
                )}
              </section>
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
            <p className="flex justify-between text-[11px] text-[#8A8A8A]">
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
