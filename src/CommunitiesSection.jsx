// Community tab: the Global Travellers Lounge pinned on top, then travel communities to create,
// join and chat in (communitiesApi.js). Until the communities migration runs, the Lounge works and
// the rest explains it is on its way.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { ArrowLeft, Globe, Pin, Plus, Search, Send, ShieldCheck, Users, X } from 'lucide-react';
import { APP_FRAME } from './appFrame';
import { ListRowSkeleton, SkeletonGroup } from './travelUi';
import {
  COMMUNITIES_PENDING, COMMUNITY_ABOUT_MAX, COMMUNITY_NAME_MAX, COMMUNITY_NAME_MIN, COMMUNITY_TAGS, COMMUNITY_TAG_MAX,
  communityError, createCommunity, isMissingCommunities, joinCommunity, leaveCommunity, listCommunities,
  loadCommunityMessages, mergeCommunityMessage, sendCommunityMessage
} from './communitiesApi';

const CATCH_UP_MS = 8000;
const VERIFIED_ONLY = 'This community is for verified travellers only.';
const membersLabel = (count) => `${count || 0} ${count === 1 ? 'member' : 'members'}`;
const timeOf = (value) => (value ? new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');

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

function CommunityIcon({ community, size = 'h-12 w-12' }) {
  const letters = String(community?.name || '?').trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  return (
    <span aria-hidden className={`flex ${size} shrink-0 items-center justify-center rounded-2xl bg-[#2563EB]/15 text-sm font-extrabold tracking-wide text-cp-link`}>
      {letters || <Users size={18} />}
    </span>
  );
}

function CreateCommunitySheet({ busy, isVerified, onClose, onCreate }) {
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [about, setAbout] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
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
    const problem = await onCreate({ name: trimmed, tag, description: about, verifiedOnly });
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
        className="cp-sheet-up relative flex max-h-[90%] w-full flex-col overflow-hidden rounded-t-[22px] border border-white/[0.08] bg-cp-card text-cp-ink shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-white/20" />
        <header className="flex shrink-0 items-center gap-3 px-4 pb-1 pt-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/15 text-cp-link"><Globe size={18} /></span>
          <h2 className="m-0 min-w-0 flex-1 text-lg font-bold tracking-[-0.02em]">Create community</h2>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full text-cp-sub transition hover:bg-white/[0.06] active:scale-90"><X size={19} /></button>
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
                <button key={option} type="button" aria-pressed={tag === option} onClick={() => setTag(tag === option ? '' : option)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${tag === option ? 'bg-[#2563EB] text-white' : 'bg-white/[0.06] text-cp-sub'}`}>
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
              <span className="block text-xs leading-snug text-cp-sub">{isVerified ? 'Only travellers with a verified profile can join.' : 'Only travellers with a verified profile can join. You stay in as the creator.'}</span>
            </span>
            <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${verifiedOnly ? 'bg-[#2563EB]' : 'bg-zinc-700'}`}>
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${verifiedOnly ? 'left-[22px]' : 'left-0.5'}`} />
            </span>
          </button>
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

function CommunityRoom({ supabase, userId, community, onBack, onLeft, onToast }) {
  const [messages, setMessages] = useState([]);
  const [status, setStatus] = useState('loading');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const endRef = useRef(null);
  const communityId = community.id;
  useBackClose(true, () => { if (confirmLeave) setConfirmLeave(false); else onBack(); });

  const refresh = useCallback(async () => {
    const { messages: rows, error } = await loadCommunityMessages(supabase, communityId);
    if (error) {
      console.error('Community chat could not load:', error);
      setStatus((current) => (current === 'ready' ? current : 'error'));
      return;
    }
    setMessages((previous) => rows.reduce(mergeCommunityMessage, previous));
    setStatus('ready');
  }, [communityId, supabase]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- opening a room loads its chat.
    void refresh();
    const channel = supabase.channel(`community-room-${communityId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'travel_community_messages', filter: `community_id=eq.${communityId}`
      }, (payload) => setMessages((previous) => mergeCommunityMessage(previous, payload.new)))
      .subscribe();
    // Safety net if live updates are blocked.
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, CATCH_UP_MS);
    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [communityId, refresh, supabase]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);

  const send = async (event) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    const { message, error } = await sendCommunityMessage(supabase, communityId, body);
    setSending(false);
    if (error) {
      console.error('Community message could not be sent:', error);
      onToast?.(communityError('Message not sent.', error, 'Join the community to post here.'), 'err');
      return;
    }
    setDraft('');
    setMessages((previous) => mergeCommunityMessage(previous, message));
  };

  const leave = async () => {
    if (leaving) return;
    setLeaving(true);
    const { error } = await leaveCommunity(supabase, communityId, userId);
    setLeaving(false);
    if (error) {
      console.error('Leave community error:', error);
      onToast?.(communityError('Could not leave the community.', error), 'err');
      return;
    }
    onToast?.(`You left ${community.name}.`);
    onLeft(communityId);
  };

  return (
    <section aria-label={community.name} data-community-room={community.name} className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-2 border-b border-white/[0.08] px-2 py-2">
        <button type="button" aria-label="Back to communities" onClick={onBack} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-cp-ink transition hover:bg-white/[0.06] active:scale-90"><ArrowLeft size={21} /></button>
        <CommunityIcon community={community} size="h-9 w-9" />
        <div className="min-w-0 flex-1">
          <h4 className="flex items-center gap-1 truncate text-sm font-bold">
            <span className="truncate">{community.name}</span>
            {community.verified_only && <ShieldCheck size={14} aria-label="Verified travellers only" className="shrink-0 text-cp-link" />}
          </h4>
          <p className="truncate text-[11px] text-cp-sub">{[membersLabel(community.member_count), community.tag].filter(Boolean).join(' · ')}</p>
        </div>
        {community.role === 'member' && (
          <button type="button" onClick={() => setConfirmLeave(true)} className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold text-cp-sub transition hover:bg-white/[0.06]">Leave</button>
        )}
      </header>
      {confirmLeave && (
        <div role="alertdialog" aria-label="Leave community" className="flex shrink-0 items-center gap-2 border-b border-white/[0.08] bg-rose-500/10 px-4 py-2.5">
          <p className="min-w-0 flex-1 text-xs text-cp-ink">Leave {community.name}? You can join again later.</p>
          <button type="button" onClick={() => setConfirmLeave(false)} className="rounded-full px-3 py-1.5 text-xs font-semibold text-cp-sub">Cancel</button>
          <button type="button" disabled={leaving} onClick={() => void leave()} className="rounded-full bg-rose-500 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Leave</button>
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {community.description && (
          <p className="mx-auto max-w-[92%] rounded-2xl bg-white/[0.04] px-3.5 py-2.5 text-center text-xs leading-relaxed text-cp-sub">{community.description}</p>
        )}
        {status === 'loading' && <SkeletonGroup label="Loading messages"><ListRowSkeleton rows={4} /></SkeletonGroup>}
        {status === 'error' && (
          <div role="status" className="py-8 text-center">
            <p className="text-sm text-slate-400">Couldn't load this chat.</p>
            <button type="button" onClick={() => void refresh()} className="mt-2 text-xs font-semibold text-cp-link-soft">Try again</button>
          </div>
        )}
        {status === 'ready' && messages.length === 0 && <p className="py-8 text-center text-sm text-slate-400">No messages yet. Start the conversation.</p>}
        {messages.map((message) => {
          const mine = message.user_id === userId;
          return (
            <div key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className="max-w-[78%]">
                <div className={`whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${mine ? 'rounded-br-md bg-[#2563EB] text-white' : 'rounded-bl-md bg-cp-raised text-slate-100'}`}>{message.body}</div>
                <p className={`mt-1 text-[10px] text-cp-faint ${mine ? 'text-right' : ''}`}>{mine ? 'You' : message.sender_name || 'Traveller'} · {timeOf(message.created_at)}</p>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <form onSubmit={send} className="flex shrink-0 gap-2 border-t border-cp-raised p-3">
        <input
          value={draft}
          maxLength={2000}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={`Message ${community.name}`}
          aria-label="Message"
          className="cp-input h-11 min-w-0 flex-1 rounded-xl px-4 text-sm"
        />
        <button type="submit" aria-label="Send" disabled={sending || !draft.trim()} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white disabled:opacity-50"><Send size={17} /></button>
      </form>
    </section>
  );
}

export default function CommunitiesSection({ supabase, currentUser, isVerified = false, onOpenLounge, onRoomChange, onToast }) {
  const userId = currentUser?.id || '';
  const [directory, setDirectory] = useState({ status: 'loading', communities: [], missing: false });
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [joiningId, setJoiningId] = useState('');
  const [roomId, setRoomId] = useState('');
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
    // oxlint-disable-next-line react/set-state-in-effect -- opening the tab loads the directory.
    void load();
  }, [load]);

  useEffect(() => { onRoomChange?.(Boolean(roomId)); }, [onRoomChange, roomId]);
  useEffect(() => () => onRoomChange?.(false), [onRoomChange]);

  const room = roomId ? directory.communities.find((community) => community.id === roomId) : null;
  const term = query.trim().toLowerCase();
  const filtered = useMemo(() => directory.communities.filter((community) => (
    !term || `${community.name} ${community.tag} ${community.description}`.toLowerCase().includes(term)
  )), [directory.communities, term]);
  const joined = filtered.filter((community) => community.role);
  const discover = filtered.filter((community) => !community.role);

  const handleCreate = async (fields) => {
    setCreating(true);
    const { community, missing, error } = await createCommunity(supabase, fields);
    setCreating(false);
    if (error) {
      console.error('Create community error:', error);
      if (missing) {
        setDirectory((previous) => ({ ...previous, missing: true }));
        setCreateOpen(false);
        toast(COMMUNITIES_PENDING, 'err');
        return '';
      }
      return communityError('Community not created.', error, 'Please sign in again and try once more.');
    }
    setDirectory((previous) => ({ ...previous, communities: [community, ...previous.communities.filter((item) => item.id !== community.id)] }));
    setCreateOpen(false);
    setQuery('');
    setRoomId(community.id);
    toast(`${community.name} is live. Invite travellers to join.`);
    return '';
  };

  const join = async (community) => {
    if (joiningId) return;
    if (community.verified_only && !isVerified) {
      toast(`${VERIFIED_ONLY} Get verified in Settings and privacy.`, 'err');
      return;
    }
    setJoiningId(community.id);
    const { error } = await joinCommunity(supabase, community.id);
    setJoiningId('');
    if (error) {
      console.error('Join community error:', error);
      toast(isMissingCommunities(error) ? COMMUNITIES_PENDING : communityError('Could not join.', error, VERIFIED_ONLY), 'err');
      return;
    }
    setDirectory((previous) => ({
      ...previous,
      communities: previous.communities.map((item) => (item.id === community.id
        ? { ...item, role: 'member', member_count: (item.member_count || 0) + 1 }
        : item))
    }));
    toast(`You joined ${community.name}.`);
    setRoomId(community.id);
  };

  const afterLeave = (communityId) => {
    setRoomId('');
    setDirectory((previous) => ({
      ...previous,
      communities: previous.communities.map((item) => (item.id === communityId
        ? { ...item, role: null, member_count: Math.max(0, (item.member_count || 1) - 1) }
        : item))
    }));
  };

  if (room) {
    return (
      <CommunityRoom
        key={room.id}
        supabase={supabase}
        userId={userId}
        community={room}
        onBack={() => { setRoomId(''); void load(); }}
        onLeft={afterLeave}
        onToast={toast}
      />
    );
  }

  const row = (community) => {
    const locked = community.verified_only && !isVerified && !community.role;
    return (
      <li key={community.id} data-community={community.name} className="flex items-center gap-3 px-4 py-3">
        <button type="button" disabled={!community.role} onClick={() => setRoomId(community.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default">
          <CommunityIcon community={community} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-sm font-semibold text-cp-ink">
              <span className="truncate">{community.name}</span>
              {community.verified_only && <ShieldCheck size={14} aria-label="Verified travellers only" className="shrink-0 text-cp-link" />}
            </span>
            <span className="block truncate text-xs text-cp-sub">{[community.tag, membersLabel(community.member_count)].filter(Boolean).join(' · ')}</span>
            {community.description && <span className="line-clamp-1 block text-xs text-cp-faint">{community.description}</span>}
          </span>
        </button>
        {community.role ? (
          <button type="button" onClick={() => setRoomId(community.id)} className="shrink-0 rounded-full bg-white/[0.07] px-4 py-1.5 text-xs font-bold text-cp-ink transition active:scale-95">Open</button>
        ) : (
          <button
            type="button"
            disabled={joiningId === community.id}
            aria-disabled={locked}
            onClick={() => void join(community)}
            className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-bold transition active:scale-95 disabled:opacity-50 ${locked ? 'bg-white/[0.05] text-cp-faint' : 'bg-[#2563EB] text-white'}`}
          >
            {joiningId === community.id ? 'Joining…' : locked ? 'Verified only' : 'Join'}
          </button>
        )}
      </li>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-communities="">
      <div className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-1">
        <div className="min-w-0 flex-1">
          <h4 className="text-[15px] font-bold">Travel communities</h4>
          <p className="truncate text-xs text-cp-sub">Chats by place or passion</p>
        </div>
        <button
          type="button"
          data-create-community-button=""
          disabled={directory.missing}
          onClick={() => setCreateOpen(true)}
          className="flex shrink-0 items-center gap-1 rounded-full bg-[#2563EB] py-2 pl-2.5 pr-3.5 text-xs font-bold text-white transition active:scale-95 disabled:opacity-40"
        >
          <Plus size={16} strokeWidth={2.6} /> Create community
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-3">
        <button type="button" data-lounge-card="" onClick={onOpenLounge} className="mx-3 mb-2 flex w-[calc(100%-1.5rem)] items-center gap-3 rounded-2xl bg-cp-card px-3.5 py-3 text-left ring-1 ring-[#2563EB]/30 transition active:scale-[0.99]">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#2563EB] text-white"><Globe size={22} /></span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-sm font-bold text-cp-ink"><span className="truncate">Global Travellers Lounge</span><Pin size={12} aria-label="Pinned" className="shrink-0 rotate-45 text-cp-link" /></span>
            <span className="block truncate text-xs text-cp-sub">Everyone on Caspian Pal · Live chat</span>
          </span>
        </button>

        {directory.missing ? (
          <p role="status" data-communities-pending="" className="mx-3 mt-1 rounded-2xl bg-white/[0.04] px-4 py-3 text-xs leading-relaxed text-cp-sub ring-1 ring-white/[0.06]">{COMMUNITIES_PENDING}</p>
        ) : (
          <>
            <label className="relative mx-3 mb-1 mt-1 block">
              <Search size={16} aria-hidden className="absolute left-3.5 top-3 text-cp-faint" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search communities" aria-label="Search communities" className="cp-input h-10 w-full rounded-full pl-10 pr-3.5 text-sm" />
            </label>
            {directory.status === 'loading' && <SkeletonGroup label="Loading communities"><ListRowSkeleton rows={4} /></SkeletonGroup>}
            {directory.status === 'error' && !directory.communities.length && (
              <div role="status" className="px-6 py-8 text-center">
                <p className="text-sm text-slate-400">Couldn't load communities.</p>
                <button type="button" onClick={() => void load()} className="mt-2 text-xs font-semibold text-cp-link-soft">Try again</button>
              </div>
            )}
            {joined.length > 0 && (
              <>
                <p className="px-4 pb-0.5 pt-3 text-[13px] font-bold">Your communities</p>
                <ul className="m-0 list-none p-0">{joined.map(row)}</ul>
              </>
            )}
            {discover.length > 0 && (
              <>
                <p className="px-4 pb-0.5 pt-3 text-[13px] font-bold">Discover</p>
                <ul className="m-0 list-none p-0">{discover.map(row)}</ul>
              </>
            )}
            {directory.status === 'ready' && !filtered.length && (
              <div className="px-6 py-8 text-center">
                <p className="text-sm text-cp-sub">{term ? `No communities match “${query.trim()}”.` : 'No travel communities yet. Start the first one for your favourite region.'}</p>
                {!term && <button type="button" onClick={() => setCreateOpen(true)} className="mt-3 rounded-full bg-white/[0.07] px-4 py-2 text-xs font-bold text-cp-ink">Create community</button>}
              </div>
            )}
          </>
        )}
      </div>

      {createOpen && <CreateCommunitySheet busy={creating} isVerified={isVerified} onClose={() => setCreateOpen(false)} onCreate={handleCreate} />}
    </div>
  );
}
