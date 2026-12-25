// Community tab: the travel communities you are in (communitiesApi.js). Communities are private by
// default: one shows here once you created it, a member added you, or you joined it from the
// suggestions (only communities whose admins switched on "Show in suggestions" are listed there,
// under your own). Tapping one opens its chat (CommunityRoom.jsx). Home's "Create a travel
// community" and its starter ideas open Create community here (createRequest from App).
// Until the communities migration runs, the tab explains it is on its way.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Compass, Globe, Plus, Search, ShieldCheck, X } from 'lucide-react';
import { APP_FRAME } from './appFrame';
import { ListRowSkeleton, SkeletonGroup } from './travelUi';
import {
  COMMUNITIES_PENDING, COMMUNITY_ABOUT_MAX, COMMUNITY_NAME_MAX, COMMUNITY_NAME_MIN, COMMUNITY_TAGS, COMMUNITY_TAG_MAX,
  communityError, createCommunity, listCommunities, setCommunityDiscoverable
} from './communitiesApi';
import CommunityRoom, { CommunityIcon } from './CommunityRoom';
import SuggestedCommunities from './SuggestedCommunities';
import { useLiveResume } from './liveSync';

const membersLabel = (count) => `${count || 0} ${count === 1 ? 'member' : 'members'}`;

// Android back and Escape close the top layer.
function useBackClose(active, onBack) {
  const backRef = useRef(onBack);
  useEffect(() => { backRef.current = onBack; });
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') backRef.current?.(); };
    window.addEventListener('keydown', onKey);
    const listener = Capacitor.isNativePlatform() ? CapApp.addListener('backButton', () => backRef.current?.()) : null;
    return () => {
      window.removeEventListener('keydown', onKey);
      if (listener) void listener.then((handle) => handle.remove());
    };
  }, [active]);
}

// A switch drawn inside a row button (the row carries role="switch").
const SheetSwitch = ({ on }) => (
  <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-[#2563EB]' : 'bg-zinc-700'}`}>
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${on ? 'left-[22px]' : 'left-0.5'}`} />
  </span>
);

// `initial` fills it in (a starter idea from Home); everything stays editable.
function CreateCommunitySheet({ busy, isVerified, initial = null, onClose, onCreate }) {
  const [name, setName] = useState(() => String(initial?.name || '').slice(0, COMMUNITY_NAME_MAX));
  const [tag, setTag] = useState(() => String(initial?.tag || '').slice(0, COMMUNITY_TAG_MAX));
  const [about, setAbout] = useState(() => String(initial?.description || '').slice(0, COMMUNITY_ABOUT_MAX));
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [discoverable, setDiscoverable] = useState(false);
  const [error, setError] = useState('');
  useBackClose(true, () => { if (!busy) onClose(); });
  const trimmed = name.trim();
  const valid = trimmed.length >= COMMUNITY_NAME_MIN && trimmed.length <= COMMUNITY_NAME_MAX;

  const submit = async (event) => {
    event.preventDefault();
    if (!valid || busy) {
      if (!valid) setError(`Give your community a name of ${COMMUNITY_NAME_MIN} to ${COMMUNITY_NAME_MAX} characters.`);
      return;
    }
    setError('');
    const problem = await onCreate({ name: trimmed, tag, description: about, verifiedOnly, discoverable });
    if (problem) setError(problem);
  };

  return createPortal(
    <div className={`${APP_FRAME} z-[150] flex items-end`} data-create-community="">
      <div className="cp-fade-in absolute inset-0 bg-black/60" onClick={() => { if (!busy) onClose(); }} />
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Create community"
        onSubmit={submit}
        noValidate
        className="cp-sheet-up relative box-border flex max-h-[min(82dvh,82%)] w-full flex-col overflow-hidden rounded-t-[20px] border border-white/[0.08] bg-cp-card text-cp-ink shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-white/20" />
        <header className="flex shrink-0 items-center gap-3 px-4 pb-1 pt-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/15 text-cp-link"><Globe size={18} /></span>
          <h2 className="m-0 min-w-0 flex-1 text-lg font-bold tracking-[-0.02em]">Create community</h2>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full text-cp-sub transition hover:bg-white/[0.06] active:scale-90 cp-hit"><X size={19} /></button>
        </header>

        <div className="native-scrollbar-hidden min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-3 pt-2">
          <label className="block">
            <span className="mb-1 flex items-baseline justify-between text-xs font-semibold text-cp-sub"><span>Community name</span><span className="font-normal text-cp-faint">{trimmed.length}/{COMMUNITY_NAME_MAX}</span></span>
            <input
              value={name}
              maxLength={COMMUNITY_NAME_MAX}
              onChange={(event) => { setName(event.target.value); setError(''); }}
              placeholder="e.g. Himalayan Trekkers"
              className="cp-input h-11 w-full rounded-xl px-3.5 text-sm"
            />
          </label>

          <div>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-cp-sub">Region or interest</span>
              <input
                value={tag}
                maxLength={COMMUNITY_TAG_MAX}
                onChange={(event) => setTag(event.target.value)}
                placeholder="e.g. Ladakh, Solo travel, Food trails"
                className="cp-input h-11 w-full rounded-xl px-3.5 text-sm"
              />
            </label>
            <div className="native-scrollbar-hidden mt-2 flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Suggested tags">
              {COMMUNITY_TAGS.map((option) => (
                <button key={option} type="button" aria-pressed={tag === option} onClick={() => setTag(tag === option ? '' : option)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${tag === option ? 'bg-[#2563EB] text-white' : 'bg-white/[0.06] text-cp-sub'} cp-hit`}>
                  {option}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <span className="mb-1 flex items-baseline justify-between text-xs font-semibold text-cp-sub"><span>Short description</span><span className="font-normal text-cp-faint">{about.length}/{COMMUNITY_ABOUT_MAX}</span></span>
            <textarea
              value={about}
              maxLength={COMMUNITY_ABOUT_MAX}
              rows={3}
              onChange={(event) => setAbout(event.target.value)}
              placeholder="Who is it for and what will you talk about?"
              className="cp-input w-full resize-none rounded-xl px-3.5 py-2.5 text-sm leading-relaxed"
            />
          </label>

          <button
            type="button"
            role="switch"
            aria-checked={verifiedOnly}
            data-verified-only=""
            onClick={() => setVerifiedOnly((value) => !value)}
            className="flex w-full items-center gap-3 rounded-2xl bg-white/[0.04] px-3.5 py-3 text-left ring-1 ring-white/[0.06]"
          >
            <ShieldCheck size={20} className="shrink-0 text-cp-link" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Verified travellers only</span>
              <span className="block text-xs leading-snug text-cp-sub">{isVerified ? 'Only travellers with a verified profile can join or be added.' : 'Only travellers with a verified profile can join or be added. You stay in as the creator.'}</span>
            </span>
            <SheetSwitch on={verifiedOnly} />
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={discoverable}
            data-create-discoverable=""
            onClick={() => setDiscoverable((value) => !value)}
            className="flex w-full items-center gap-3 rounded-2xl bg-white/[0.04] px-3.5 py-3 text-left ring-1 ring-white/[0.06]"
          >
            <Compass size={20} className="shrink-0 text-cp-link" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Show in suggestions</span>
              <span className="block text-xs leading-snug text-cp-sub">Travellers can find it on Home and join with one tap. You can change this later in Community info.</span>
            </span>
            <SheetSwitch on={discoverable} />
          </button>
          <p data-private-note="" className="px-1 text-xs leading-snug text-cp-sub">
            {discoverable
              ? 'Listed. Travellers see its name, description and member count in suggestions and can join. Only members read its chat.'
              : 'Private. Only travellers you or other members add can see it and read its chat.'}
          </p>
          {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        </div>

        <div className="shrink-0 border-t border-white/[0.06] px-4 pt-3">
          <button type="submit" disabled={busy} className={`flex h-11 w-full items-center justify-center rounded-full bg-[#2563EB] text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-45 ${valid ? '' : 'opacity-60'}`}>
            {busy ? 'Creating…' : 'Create community'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}

export default function CommunitiesSection({
  supabase, currentUser, isVerified = false, typingIndicator = true, chatInbox, roomRequest = null, createRequest = null,
  onCreateRequestDone, onRoomChange, onToast, onOpenTrip, onOpenGroup, onOpenProfile, onMessageMember, onVerify
}) {
  const userId = currentUser?.id || '';
  const [directory, setDirectory] = useState({ status: 'loading', communities: [], missing: false });
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createDraft, setCreateDraft] = useState(null);
  const [creating, setCreating] = useState(false);
  // Back from a group inside a community returns to that community's chat (roomRequest from App).
  const [roomId, setRoomId] = useState(() => roomRequest?.id || '');
  const [seenRequest, setSeenRequest] = useState(roomRequest?.key || 0);
  if (roomRequest?.key && roomRequest.key !== seenRequest) {
    setSeenRequest(roomRequest.key);
    setRoomId(roomRequest.id || '');
  }
  // Create a travel community (or a starter idea) from Home: the sheet opens over the list.
  const [seenCreate, setSeenCreate] = useState(0);
  if (createRequest?.key && createRequest.key !== seenCreate) {
    setSeenCreate(createRequest.key);
    setCreateDraft(createRequest.starter || null);
    setCreateOpen(true);
    setRoomId('');
  }
  // Once seen, App forgets the request so coming back to the tab never reopens the sheet.
  useEffect(() => { if (createRequest) onCreateRequestDone?.(); }, [createRequest, onCreateRequestDone]);
  const openCreate = () => { setCreateDraft(null); setCreateOpen(true); };
  const toastRef = useRef(onToast);
  useEffect(() => { toastRef.current = onToast; });
  const toast = useCallback((text, type) => toastRef.current?.(text, type), []);

  const load = useCallback(async () => {
    if (!userId) return;
    const { communities, missing, error } = await listCommunities(supabase, userId);
    if (error && !missing) console.error('Communities could not load:', error);
    setDirectory((previous) => ({
      status: error && !missing ? 'error' : 'ready',
      // Keep what was shown if a refresh fails.
      communities: error ? previous.communities : communities,
      missing
    }));
  }, [supabase, userId]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- opening the tab loads your communities.
    void load();
  }, [load]);
  // Back on screen: someone may have added you to a community meanwhile.
  const resumeKey = useLiveResume(load, supabase);
  // Added to a community while the list is open: it appears at once. Only your own membership
  // rows reach you (the members table is readable by fellow members only).
  useEffect(() => {
    if (!supabase || !userId) return undefined;
    const channel = supabase
      .channel(`community-membership-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'travel_community_members', filter: `user_id=eq.${userId}` }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load, resumeKey, supabase, userId]);

  useEffect(() => () => onRoomChange?.(''), [onRoomChange]);

  const room = roomId ? directory.communities.find((community) => community.id === roomId && community.role) : null;
  // Tells App which community's room is open ('' for none).
  const shownRoomId = room?.id || '';
  useEffect(() => { onRoomChange?.(shownRoomId); }, [onRoomChange, shownRoomId]);
  const term = query.trim().toLowerCase();
  const filtered = useMemo(() => directory.communities.filter((community) => (
    !term || `${community.name} ${community.tag} ${community.description}`.toLowerCase().includes(term)
  )), [directory.communities, term]);

  const handleCreate = async (fields) => {
    setCreating(true);
    const { community, missing, error } = await createCommunity(supabase, fields);
    // "Show in suggestions" is a second step (admins switch it through a database function).
    const listed = community && fields.discoverable ? await setCommunityDiscoverable(supabase, community.id, true) : null;
    setCreating(false);
    if (error) {
      console.error('Create community error:', error);
      if (missing) {
        setDirectory((previous) => ({ ...previous, missing: true }));
        setCreateOpen(false);
        toast(COMMUNITIES_PENDING, 'err');
        return '';
      }
      return communityError('Community not created.', error, 'Sign in again, then try once more.');
    }
    if (listed?.error) console.warn('Show in suggestions error:', listed.error);
    const created = listed && !listed.error ? { ...community, is_discoverable: true } : community;
    setDirectory((previous) => ({ ...previous, communities: [created, ...previous.communities.filter((item) => item.id !== created.id)] }));
    setCreateOpen(false);
    setCreateDraft(null);
    setQuery('');
    setRoomId(created.id);
    if (!listed) toast(`${created.name} is live. Add travellers from Community info.`);
    else if (listed.error) toast(`${created.name} is live, but it isn’t in suggestions yet. Switch it on in Community info.`, 'err');
    else toast(`${created.name} is live and shown in suggestions.`);
    return '';
  };

  // Joined from the suggestions under your communities: it joins the list and its chat opens.
  const afterJoin = (community) => {
    setDirectory((previous) => ({ ...previous, communities: [community, ...previous.communities.filter((item) => item.id !== community.id)] }));
    setRoomId(community.id);
  };

  // Left: it is gone from the list (a listed one can show up in the suggestions again).
  const afterLeave = (communityId) => {
    setRoomId('');
    setDirectory((previous) => ({ ...previous, communities: previous.communities.filter((item) => item.id !== communityId) }));
  };

  const changeCommunity = (communityId, patch) => setDirectory((previous) => ({
    ...previous,
    communities: previous.communities.map((item) => (item.id === communityId ? { ...item, ...patch } : item))
  }));
  const afterDelete = (communityId) => {
    setRoomId('');
    setDirectory((previous) => ({ ...previous, communities: previous.communities.filter((item) => item.id !== communityId) }));
  };

  if (room) {
    return (
      <CommunityRoom
        key={room.id}
        supabase={supabase}
        userId={userId}
        username={currentUser?.username || ''}
        typingIndicator={typingIndicator}
        community={room}
        chatInbox={chatInbox}
        onBack={() => { setRoomId(''); void load(); }}
        onLeft={afterLeave}
        onDeleted={afterDelete}
        onCommunityChanged={changeCommunity}
        onToast={toast}
        onOpenTrip={onOpenTrip}
        onOpenGroup={onOpenGroup}
        onOpenProfile={onOpenProfile}
        onMessageMember={onMessageMember}
      />
    );
  }

  const row = (community) => (
    <li key={community.id} data-community={community.name} className="flex items-center gap-3 px-4 py-3">
      <button type="button" onClick={() => setRoomId(community.id)} aria-label={`Open ${community.name}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left transition active:scale-[0.99] disabled:cursor-default disabled:active:scale-100">
        <CommunityIcon community={community} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-sm font-semibold text-cp-ink">
            <span className="truncate">{community.name}</span>
            {community.verified_only && <ShieldCheck size={14} aria-label="Verified travellers only" className="shrink-0 text-cp-link" />}
          </span>
          <span className="block truncate text-xs text-cp-sub">{[community.tag, membersLabel(community.member_count)].filter(Boolean).join(' · ')}</span>
          {community.description && <span className="line-clamp-1 text-xs text-cp-faint">{community.description}</span>}
        </span>
      </button>
    </li>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-communities="">
      <div className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-1">
        <div className="min-w-0 flex-1">
          <h4 className="text-[15px] font-bold">Travel communities</h4>
          <p className="truncate text-xs text-cp-sub">Chats are for members only</p>
        </div>
        <button
          type="button"
          data-create-community-button=""
          disabled={directory.missing}
          onClick={openCreate}
          className="flex shrink-0 items-center gap-1 rounded-full bg-[#2563EB] py-2 pl-2.5 pr-3.5 text-xs font-bold text-white transition active:scale-95 disabled:opacity-40 cp-hit"
        >
          <Plus size={16} strokeWidth={2.6} /> Create community
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-3">
        {directory.missing ? (
          <p role="status" data-communities-pending="" className="mx-3 mt-1 rounded-2xl bg-white/[0.04] px-4 py-3 text-xs leading-relaxed text-cp-sub ring-1 ring-white/[0.06]">{COMMUNITIES_PENDING}</p>
        ) : (
          <>
            {directory.communities.length > 0 && (
              <label className="relative mx-3 mb-1 mt-1 block">
                <Search size={16} aria-hidden className="absolute left-3.5 top-3 text-cp-faint" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your communities" aria-label="Search your communities" className="cp-input h-10 w-full rounded-full pl-10 pr-3.5 text-sm" />
              </label>
            )}
            {directory.status === 'loading' && <SkeletonGroup label="Loading communities"><ListRowSkeleton rows={4} /></SkeletonGroup>}
            {directory.status === 'error' && !directory.communities.length && (
              <div role="status" className="px-6 py-8 text-center">
                <p className="text-sm text-slate-400">Couldn't load communities.</p>
                <button type="button" onClick={() => void load()} className="mt-2 text-xs font-semibold text-cp-link-soft">Try again</button>
              </div>
            )}
            {filtered.length > 0 && (
              <>
                <p className="px-4 pb-0.5 pt-3 text-[13px] font-bold">Your communities</p>
                <ul className="m-0 list-none p-0">{filtered.map(row)}</ul>
              </>
            )}
            {directory.status === 'ready' && !filtered.length && (
              <div className="px-6 py-8 text-center" data-communities-empty="">
                <p className="text-sm text-cp-sub">{term ? `None of your communities match “${query.trim()}”.` : 'You are not in a community yet. Join a suggested one, start one for your favourite region, or ask a member to add you.'}</p>
                {!term && <button type="button" onClick={openCreate} className="mt-3 rounded-full bg-white/[0.07] px-4 py-2 text-xs font-bold text-cp-ink cp-hit">Create community</button>}
              </div>
            )}
            {directory.status !== 'loading' && !term && (
              <SuggestedCommunities supabase={supabase} variant="list" reloadKey={resumeKey} onJoined={afterJoin} onVerify={onVerify} onToast={toast} />
            )}
          </>
        )}
      </div>

      {createOpen && <CreateCommunitySheet key={seenCreate} busy={creating} isVerified={isVerified} initial={createDraft} onClose={() => { setCreateOpen(false); setCreateDraft(null); }} onCreate={handleCreate} />}
    </div>
  );
}
