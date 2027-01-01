// A travel community's chat, full screen: a header that opens Community info, a ••• menu (info, search,
// theme and wallpaper, mute, disappearing messages, leave), pinned messages, in-chat search, rich
// messages (photos and videos, voice notes, documents, locations, live polls, trips) and the shared
// chat composer (camera, paste a copied image, attachment grid, emoji, mic or send). Swipe a message to
// the right to answer it with a quote; hold it for Reply, Copy and (for admins) Pin. Community info
// (GroupInfoScreen with communityInfoApi) adds what was shared and the community's groups: create
// one, join one, or open its chat.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deviceError } from './userMessages';
import {
  ArrowLeft, ChevronDown, ChevronRight, ChevronUp, CornerUpLeft, Hash, Info, Loader2, LogOut, MoreHorizontal, Palette, Pin, Plus, Search,
  ShieldCheck, Users, X
} from 'lucide-react';
import { ListRowSkeleton, SkeletonGroup } from './travelUi';
import { ui } from './travelTheme';
import { toMs } from './chatReadState';
import { useNativeBackLayer } from './backStack';
import GroupInfoScreen from './GroupInfoScreen';
import {
  AttachmentSheet, BottomSheet, LocationSheet, MediaLightbox, PollBuilderSheet, RichMessageContent, TripPickerSheet
} from './RichMessageParts';
import {
  COMMUNITY_GROUP_NAME_MAX, COMMUNITY_GROUP_SUGGESTIONS, COMMUNITY_REPLIES_PENDING, clearCommunityVanish, communityError, communityInfoApi,
  communityInfoErrorText, communityRepliesReady, createCommunityGroup, joinCommunityGroup, leaveCommunity, listCommunityGroups,
  loadCommunityMembers, loadCommunityMessages, loadFollowCandidates, mergeCommunityMessage, removeCommunityMedia, sendCommunityMessage,
  syncCommunityMessages, uploadCommunityMedia, voteCommunityPoll
} from './communitiesApi';
import {
  documentInfo, locationBody, newPollOptions, nextPollChoice, pollOf, richKind, richSnippet, tripBody, tripMetadata, uploadChatDocument,
  votesWithChoice
} from './richMessages';
import ChatComposer from './ChatComposer';
import { startVoiceRecording } from './voiceRecorder';
import { keepEndInView, useSwipeToReply } from './swipeToReply';
import { communityTypingTopic, typingLabel, useTypingSender, useTypingWatch } from './typingLive';
import TypingBubble from './TypingBubble';
import ChatWallpaperSheet from './ChatWallpaperSheet';
import { appearanceSummary, useChatWallpaper, wallpaperStyle } from './chatWallpaper';
import { copyToClipboard, useLongPress } from './chatActions';
import MessageActionsOverlay from './MessageActionsOverlay';
import { useChatPins } from './chatPins';
import PinnedBanner from './PinnedBanner';
import SharedChatContent from './SharedChatContent';
import SwipeReplyIcon from './SwipeReplyIcon';
import { ACTIVE_SYNC_MS, RECENT_SYNC_COUNT, useLiveResume } from './liveSync';

// created_at is when the poster's transaction started, so a message can be saved a moment after a
// newer one: the regular check looks this far back past the newest message on screen.
const SYNC_MARGIN_MS = 60000;
const NO_IDS = [];
const membersLabel = (count) => `${count || 0} ${count === 1 ? 'member' : 'members'}`;
const timeOf = (value) => (value ? new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
const NOT_SENT = { image: 'Photo not sent.', video: 'Video not sent.', audio: 'Voice note not sent.', document: 'Document not sent.' };
const MEDIA_LABEL = { image: 'Photo', video: 'Video', audio: 'Voice note' };
const logError = (label, error) => console.error(`${label}:`, error?.code ? `${error.code}: ${error.message}` : error?.message || error);
// What a quoted message says: its text, or a line about a photo, poll, place, trip or document.
const quoteText = (message) => (richKind(message) === 'text' ? message.body || '' : richSnippet(message));
const senderOf = (message) => message?.sender_name || 'Traveller';

// One message: who sent it (above the first of theirs in a row), the quote it answers, and the
// bubble with its time. Swipe it right to reply; hold it (or right-click, or the hover button on a
// desktop) for its actions. Memoized so typing does not redraw the whole chat.
const CommunityMessage = React.memo(function CommunityMessage({
  message, mine, reply, replyIsMine, highlighted, pinned, showSender, userId, votePending, onVote, onOpenMedia, onOpenTrip, onReply,
  onOpenActions, onJumpToMessage
}) {
  const bubbleRef = useRef(null);
  const openActions = () => {
    if (bubbleRef.current) onOpenActions(message, bubbleRef.current);
  };
  // A swipe stops the long press, and a long press that wins drops the swipe.
  const cancelSwipeRef = useRef(null);
  const press = useLongPress(() => {
    cancelSwipeRef.current?.();
    openActions();
  });
  const { attachTrack, attachIcon, handlers: swipeHandlers, cancel: cancelSwipe } = useSwipeToReply(
    onReply ? () => onReply(message) : null,
    { onStart: press.cancel }
  );
  useEffect(() => { cancelSwipeRef.current = cancelSwipe; });
  const replyLabel = mine
    ? (replyIsMine ? 'You replied to yourself' : `You replied to ${senderOf(reply)}`)
    : (replyIsMine ? 'Replied to you' : `Replied to ${senderOf(reply)}`);
  const actionsButton = (
    <button
      type="button"
      aria-label="Message actions"
      onClick={openActions}
      className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 opacity-0 transition-opacity hover:bg-white/10 hover:text-white focus-visible:opacity-100 group-hover:opacity-100 pointer-fine:flex cp-hit"
    >
      <MoreHorizontal size={16} />
    </button>
  );
  return (
    <div data-message-id={message.id} className={`group flex items-center gap-1 ${mine ? 'justify-end' : 'justify-start'}`}>
      {mine && actionsButton}
      <div className="relative flex min-w-0 max-w-[80%]">
        {onReply && <SwipeReplyIcon attach={attachIcon} />}
        <div ref={attachTrack} {...swipeHandlers} data-swipe-track="" className={`relative z-[1] flex min-w-0 max-w-full touch-pan-y flex-col ${mine ? 'items-end' : 'items-start'}`}>
          {showSender && !mine && !reply && <span data-sender-name="" className="block max-w-full truncate px-3 pb-0.5 text-[11px] font-semibold text-cp-sub">{senderOf(message)}</span>}
          {reply && (
            <button type="button" data-reply-quote="" onClick={() => onJumpToMessage(reply.id)} className={`mb-0.5 flex max-w-full flex-col text-left ${mine ? 'items-end' : 'items-start'}`}>
              <span className="block px-1 pb-0.5 text-[10px] text-zinc-500">{!mine && showSender ? `${senderOf(message)} · ${replyLabel.toLowerCase()}` : replyLabel}</span>
              <span className="cp-quote line-clamp-2 block max-w-full break-words rounded-2xl bg-zinc-900 py-1.5 pl-2.5 pr-3 text-left text-xs text-zinc-400">{quoteText(reply)}</span>
            </button>
          )}
          <div
            ref={bubbleRef}
            data-message-bubble="true"
            {...press.handlers}
            onContextMenu={(event) => {
              event.preventDefault();
              // A long press on Android fires this too, after the actions are already open.
              if (!press.longPressedRef.current) openActions();
            }}
            className={`max-w-full select-none rounded-[20px] px-3 py-2 text-[15px] leading-snug [-webkit-touch-callout:none] ${mine ? 'cp-bubble-mine rounded-br-md' : 'rounded-bl-md bg-zinc-800 text-zinc-100'}${highlighted ? ' cp-bubble-flash' : ''}`}
          >
            <RichMessageContent
              message={message}
              mine={mine}
              userId={userId}
              votePending={votePending}
              onVote={onVote}
              onOpenMedia={onOpenMedia}
              onOpenTrip={onOpenTrip}
            />
            <div data-message-meta="" className={`mt-0.5 flex items-center gap-1 text-[9px] ${mine ? 'justify-end text-white/65' : 'text-cp-faint'}`}>
              {pinned && <Pin size={9} aria-label="Pinned" />}
              {message.is_vanish && <span>Disappearing</span>}
              {timeOf(message.created_at)}
            </div>
          </div>
        </div>
      </div>
      {!mine && actionsButton}
    </div>
  );
});

/** The community's photo, or its initials on a blue tile. */
export function CommunityIcon({ community, size = 'h-12 w-12', rounded = 'rounded-2xl' }) {
  const letters = String(community?.name || '?').trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  return (
    <span aria-hidden className={`flex ${size} shrink-0 items-center justify-center overflow-hidden ${rounded} bg-[#2563EB]/15 text-sm font-extrabold tracking-wide text-cp-link`}>
      {community?.avatar_url
        ? <img src={community.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
        : letters || <Users size={18} />}
    </span>
  );
}

// "Create group in community": a name, with quick picks.
function CreateCommunityGroupSheet({ communityName, busy, onCreate, onClose }) {
  const [name, setName] = useState('');
  const trimmed = name.trim();
  return (
    <BottomSheet label="Create group in community" busy={busy} onClose={onClose} data="community-group">
      <form className="px-5 pt-3" onSubmit={(event) => { event.preventDefault(); if (trimmed && !busy) onCreate(trimmed); }}>
        <h2 className="m-0 text-lg font-bold tracking-[-0.02em]">New group in {communityName}</h2>
        <p className="m-0 mt-1 text-sm text-cp-sub">A chat for a topic or a trip. Anyone in the community can join it.</p>
        <label className="mt-3 block">
          <span className="mb-1 flex items-baseline justify-between text-xs font-semibold text-cp-sub"><span>Group name</span><span className="font-normal text-cp-faint">{name.length}/{COMMUNITY_GROUP_NAME_MAX}</span></span>
          <input autoFocus value={name} maxLength={COMMUNITY_GROUP_NAME_MAX} onChange={(event) => setName(event.target.value)} placeholder="e.g. Weekend batch" aria-label="Group name" data-community-group-name="" className="cp-input h-11 w-full rounded-xl px-3.5 text-sm" />
        </label>
        <div className="native-scrollbar-hidden mt-2 flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Suggested names">
          {COMMUNITY_GROUP_SUGGESTIONS.map((option) => (
            <button key={option} type="button" aria-pressed={trimmed === option} onClick={() => setName(option)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${trimmed === option ? 'bg-[#2563EB] text-white' : 'bg-white/[0.06] text-cp-sub'} cp-hit`}>
              {option}
            </button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 pb-1">
          <button type="button" disabled={busy} onClick={onClose} className={`${ui.secondary} h-11 text-sm`}>Cancel</button>
          <button type="submit" disabled={!trimmed || busy} data-community-group-create="" className="flex h-11 items-center justify-center rounded-xl bg-[#2563EB] text-sm font-bold text-white transition active:scale-[0.97] disabled:opacity-40">{busy ? 'Creating…' : 'Create group'}</button>
        </div>
      </form>
    </BottomSheet>
  );
}

// Community info's "Groups" section: the community's groups to open or join, and + Create group.
function CommunityGroupsSection({ state, busyId, onCreate, onOpen }) {
  const rowClass = 'flex w-full items-center gap-3.5 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] active:bg-white/[0.07] disabled:opacity-50';
  return (
    <section aria-label="Groups in this community" data-community-groups={state.status} className="mx-4 mt-5 overflow-hidden rounded-2xl border border-white/[0.06] bg-cp-card">
      <div className="flex items-center justify-between pb-1 pl-4 pr-4 pt-3">
        <h3 className="m-0 text-[15px] font-bold text-cp-ink">Groups</h3>
        {state.groups.length > 0 && <span className="text-xs text-zinc-500">{state.groups.length}</span>}
      </div>
      {state.status === 'pending' ? (
        <p className="m-0 px-4 pb-4 pt-1 text-xs leading-relaxed text-cp-sub">Groups inside communities need a database update. Your chat works as usual meanwhile.</p>
      ) : (
        <>
          <button type="button" data-create-community-group="" onClick={onCreate} className={rowClass}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white"><Plus size={21} strokeWidth={2.2} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-cp-link">Create group in community</span>
              <span className="block truncate text-xs text-zinc-400">Topics, trips, ride shares</span>
            </span>
          </button>
          {state.status === 'loading' && <SkeletonGroup label="Loading groups" className="px-4 pb-3"><ListRowSkeleton rows={2} /></SkeletonGroup>}
          {state.status === 'error' && <p className="m-0 px-4 pb-4 text-xs text-cp-sub">Couldn't load this community's groups.</p>}
          <ul className="m-0 list-none p-0 pb-1">
            {state.groups.map((group) => (
              <li key={group.id} data-community-group={group.name}>
                <button type="button" disabled={busyId === group.id} onClick={() => onOpen(group)} className={rowClass} aria-label={`${group.name}: ${group.is_member ? 'open chat' : 'join group'}`}>
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-zinc-300">
                    {group.avatar_url ? <img src={group.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Hash size={19} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-cp-ink">{group.name}</span>
                    <span className="block truncate text-xs text-zinc-400">{membersLabel(group.member_count)}{group.is_member ? ' · You’re in' : ''}</span>
                  </span>
                  {busyId === group.id
                    ? <Loader2 size={17} className="shrink-0 animate-spin text-cp-link" aria-label="Opening" />
                    : group.is_member
                      ? <ChevronRight size={17} aria-hidden className="shrink-0 text-zinc-600" />
                      : <span className="shrink-0 rounded-full bg-[#2563EB] px-3 py-1 text-xs font-bold text-white">Join</span>}
                </button>
              </li>
            ))}
          </ul>
          {state.status === 'ready' && !state.groups.length && <p className="m-0 px-4 pb-4 pt-0.5 text-xs text-cp-faint">No groups yet. Start one for a topic or a trip.</p>}
        </>
      )}
    </section>
  );
}

export default function CommunityRoom({
  supabase, userId, username = '', typingIndicator = true, community, chatInbox, onBack, onLeft, onDeleted, onCommunityChanged, onToast,
  onOpenTrip, onOpenGroup, onOpenProfile, onMessageMember,
  // False while another tab is on screen: Escape and Android back then leave the room alone.
  isActive = true
}) {
  const communityId = community.id;
  const chatKey = `community:${communityId}`;
  const [messages, setMessages] = useState([]);
  const messagesRef = useRef(messages);
  useEffect(() => { messagesRef.current = messages; });
  const [status, setStatus] = useState('loading');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingMedia, setPendingMedia] = useState(null);
  const [vanishMode, setVanishMode] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [search, setSearch] = useState(null);
  const [searchIndex, setSearchIndex] = useState(0);
  const [highlightedId, setHighlightedId] = useState('');
  const [sheet, setSheet] = useState(null);
  const [richBusy, setRichBusy] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [votingId, setVotingId] = useState('');
  const [infoOpen, setInfoOpen] = useState(false);
  const [members, setMembers] = useState({ status: 'idle', list: [] });
  const [people, setPeople] = useState({ candidates: [], blockedIds: NO_IDS });
  const [groups, setGroups] = useState({ status: 'idle', groups: [] });
  const [groupBusyId, setGroupBusyId] = useState('');
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [createGroupBusy, setCreateGroupBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  // The held message's actions: { id, anchor }.
  const [actionMenu, setActionMenu] = useState(null);
  const listRef = useRef(null);
  const endRef = useRef(null);
  const composerRef = useRef(null);
  const inputRef = useRef(null);
  // The message being answered, for sends that finish later (a voice note stops recording).
  const replyRef = useRef(null);
  const recorderRef = useRef(null);
  const leftRef = useRef(false);
  const infoBackRef = useRef(null);
  const highlightTimerRef = useRef(0);
  const toast = useCallback((text, type) => onToast?.(text, type), [onToast]);

  const inbox = chatInbox;
  const muted = Boolean(inbox?.muted?.has(chatKey));
  const clearedUpTo = inbox?.cleared?.[chatKey] || 0;
  const isOwner = community.role === 'owner';

  // ----- Loading and live updates -----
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

  // The open chat's regular check (and the one when live updates rejoin): new messages, and the
  // votes and deletes of the newest ones on screen. Light, and one at a time; one stuck for over
  // 10 s (a request lost while the phone slept) no longer holds up the next.
  const syncBusyRef = useRef(0);
  const sync = useCallback(async () => {
    const startedAt = Date.now();
    if (syncBusyRef.current && startedAt - syncBusyRef.current < 10000) return;
    syncBusyRef.current = startedAt;
    const onScreen = messagesRef.current;
    let newest = 0;
    for (const message of onScreen) newest = Math.max(newest, toMs(message.created_at));
    const since = newest ? new Date(newest - SYNC_MARGIN_MS).toISOString() : '';
    const ids = onScreen.slice(-RECENT_SYNC_COUNT).map((message) => message.id).filter(Boolean);
    let result;
    try {
      result = await syncCommunityMessages(supabase, communityId, { since, ids });
    } catch (syncError) {
      result = { messages: [], fresh: null, error: syncError };
    } finally {
      if (syncBusyRef.current === startedAt) syncBusyRef.current = 0;
    }
    if (result.error) {
      console.warn('Community chat check failed (will retry):', result.error?.message || result.error);
      return;
    }
    const rows = result.messages;
    const fetchedIds = new Set(rows.map((row) => row.id));
    const fresh = result.fresh ? new Map(result.fresh.map((row) => [row.id, row])) : null;
    const gone = fresh ? ids.filter((id) => !fresh.has(id) && !fetchedIds.has(id)) : [];
    setMessages((previous) => {
      let next = rows.reduce(mergeCommunityMessage, previous);
      if (fresh) {
        for (const row of fresh.values()) {
          if (!fetchedIds.has(row.id) && next.some((item) => item.id === row.id)) next = mergeCommunityMessage(next, row);
        }
      }
      return gone.length ? next.filter((item) => !gone.includes(item.id)) : next;
    });
    if (gone.length) setReplyTo((current) => (current && gone.includes(current.id) ? null : current));
    setStatus('ready');
  }, [communityId, supabase]);

  // Opening a room loads its chat; leaving it clears disappearing messages, as in group chats.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- opening a room loads its chat.
    void refresh();
    return () => { void clearCommunityVanish(supabase, communityId); };
  }, [communityId, refresh, supabase]);

  // Back on screen (app reopened, window focused, network back): sync at once, and after a pause
  // rebuild the live channel below (resumeKey), as the old connection may be dead without knowing it.
  const resumeKey = useLiveResume(refresh, supabase);

  // This community's wallpaper (this device only; see chatWallpaper.js).
  const wallpaperKey = `community:${communityId}`;
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const { active: wallpaper, url: wallpaperUrl, theme } = useChatWallpaper(userId, wallpaperKey);

  // Pinned messages, shared with the whole community; only its owner and admins pin.
  const pins = useChatPins(supabase, userId, chatKey);
  const isAdmin = community.role === 'owner' || community.role === 'admin';
  const canPin = isAdmin && pins.mode === 'shared';
  const pinnedIds = useMemo(() => new Set(pins.mode === 'shared' ? pins.ids : NO_IDS), [pins.ids, pins.mode]);

  // "typing…" in this community, over its own broadcast topic (see typingLive.js): in the header
  // and as a bubble at the end of the chat. Typing indicators off in Privacy sends nothing.
  const typingTopic = communityTypingTopic(communityId);
  const { onDraft: typingDraft, stop: stopTyping } = useTypingSender(supabase, typingTopic, { user_id: userId, username }, typingIndicator);
  const typingNow = useTypingWatch(supabase, [typingTopic], userId);
  const typers = typingNow[typingTopic] || [];
  const typingText = typingLabel(typers);
  const someoneTyping = typers.length > 0;
  // The bubble comes into view when it appears, if you were reading the latest messages.
  useEffect(() => {
    if (someoneTyping) keepEndInView(listRef.current);
  }, [someoneTyping]);

  useEffect(() => {
    const channel = supabase.channel(`community-room-${communityId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'travel_community_messages', filter: `community_id=eq.${communityId}`
      }, (payload) => setMessages((previous) => mergeCommunityMessage(previous, payload.new)))
      // Poll votes arrive as updates.
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'travel_community_messages', filter: `community_id=eq.${communityId}`
      }, (payload) => setMessages((previous) => (previous.some((item) => item.id === payload.new?.id) ? mergeCommunityMessage(previous, payload.new) : previous)))
      // Deletes carry only the id (and can't be filtered), so drop it if it is here.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'travel_community_messages' }, (payload) => {
        const removedId = payload.old?.id;
        if (!removedId) return;
        setMessages((previous) => (previous.some((item) => item.id === removedId) ? previous.filter((item) => item.id !== removedId) : previous));
        setReplyTo((current) => (current?.id === removedId ? null : current));
      })
      // Joined, or rejoined after a drop: fetch what was posted before live updates resumed.
      .subscribe((state) => { if (state === 'SUBSCRIBED') void sync(); });
    // Safety net while the chat is on screen: if live updates are blocked or silently stop, new
    // messages, voice notes and votes still appear within about 2.5 seconds.
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void sync(); }, ACTIVE_SYNC_MS);
    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [communityId, resumeKey, supabase, sync]);

  const visibleMessages = useMemo(() => (
    clearedUpTo ? messages.filter((message) => toMs(message.created_at) > clearedUpTo) : messages
  ), [clearedUpTo, messages]);
  const messagesById = useMemo(() => new Map(messages.map((message) => [message.id, message])), [messages]);

  // A pin further back than the loaded messages is read on its own, for the banner.
  const [pinnedExtra, setPinnedExtra] = useState({});
  const missingPinIds = status === 'ready' ? [...pinnedIds].filter((id) => !messagesById.has(id) && !pinnedExtra[id]).join(',') : '';
  useEffect(() => {
    if (!missingPinIds) return undefined;
    let alive = true;
    const ids = missingPinIds.split(',');
    void supabase.from('travel_community_messages').select('*').eq('community_id', communityId).in('id', ids).then(({ data }) => {
      if (!alive) return;
      const found = Object.fromEntries((data || []).map((row) => [row.id, row]));
      ids.forEach((id) => { if (!found[id]) found[id] = { id, gone: true }; });
      setPinnedExtra((current) => ({ ...current, ...found }));
    });
    return () => { alive = false; };
  }, [communityId, missingPinIds, supabase]);
  // Newest first, for the banner.
  const pinBanner = (pins.mode === 'shared' ? [...pins.ids].reverse() : NO_IDS)
    .map((id) => messagesById.get(id) || pinnedExtra[id])
    .filter((message) => message && !message.gone && !(clearedUpTo && toMs(message.created_at) <= clearedUpTo))
    .map((message) => ({ id: message.id, snippet: quoteText(message) || 'Message' }));

  useEffect(() => {
    replyRef.current = replyTo;
  }, [replyTo]);

  const lastKey = visibleMessages.length ? `${visibleMessages.length}:${visibleMessages[visibleMessages.length - 1].id}` : '';
  useEffect(() => {
    if (lastKey) endRef.current?.scrollIntoView({ block: 'end' });
  }, [lastKey]);

  // Leaving mid-recording throws the recording away.
  useEffect(() => () => {
    leftRef.current = true;
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);
  useEffect(() => () => window.clearTimeout(highlightTimerRef.current), []);

  // ----- Search -----
  // False when the message isn't on screen (further back than the loaded messages).
  const jumpToMessage = useCallback((messageId) => {
    const node = listRef.current?.querySelector(`[data-message-id="${CSS.escape(messageId)}"]`);
    if (!node) return false;
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setHighlightedId('');
    window.requestAnimationFrame(() => setHighlightedId(messageId));
    window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => setHighlightedId(''), 1400);
    return true;
  }, []);
  const jumpOrSay = (messageId) => { if (!jumpToMessage(messageId)) toast('This message is further back in the chat.'); };
  const findInChat = useCallback((value) => {
    const term = String(value || '').trim().toLowerCase();
    if (!term) return [];
    return visibleMessages
      .filter((message) => `${message.body || ''} ${message.sender_name || ''}`.toLowerCase().includes(term))
      .map((message) => message.id)
      .reverse();
  }, [visibleMessages]);
  const searchMatches = useMemo(() => findInChat(search), [findInChat, search]);
  const searchAt = Math.min(searchIndex, Math.max(0, searchMatches.length - 1));
  const searchChat = (value) => {
    setSearch(value);
    setSearchIndex(0);
    const found = findInChat(value);
    if (found.length) jumpToMessage(found[0]);
  };
  const stepSearch = (step) => {
    if (!searchMatches.length) return;
    const next = (searchAt + step + searchMatches.length) % searchMatches.length;
    setSearchIndex(next);
    jumpToMessage(searchMatches[next]);
  };
  const openSearch = () => {
    setMenuOpen(false);
    setInfoOpen(false);
    setSearchIndex(0);
    setSearch('');
  };

  // ----- Community info -----
  const loadInfo = useCallback(async () => {
    setMembers((current) => ({ ...current, status: 'loading' }));
    setGroups((current) => ({ ...current, status: current.groups.length ? current.status : 'loading' }));
    const [memberResult, groupResult, candidateResult] = await Promise.all([
      loadCommunityMembers(supabase, communityId),
      listCommunityGroups(supabase, communityId),
      loadFollowCandidates(supabase, userId).catch(() => ({ candidates: [], blockedIds: NO_IDS }))
    ]);
    if (memberResult.error) logError('Community members could not load', memberResult.error);
    setMembers((current) => ({ status: memberResult.error ? 'error' : 'ready', list: memberResult.error ? current.list : memberResult.members }));
    if (groupResult.error && !groupResult.migrationPending) logError('Community groups could not load', groupResult.error);
    setGroups({
      status: groupResult.migrationPending ? 'pending' : groupResult.error ? 'error' : 'ready',
      groups: Array.isArray(groupResult.data) ? groupResult.data : []
    });
    setPeople({ candidates: candidateResult.candidates || [], blockedIds: candidateResult.blockedIds?.length ? candidateResult.blockedIds : NO_IDS });
  }, [communityId, supabase, userId]);

  const openInfo = () => {
    setMenuOpen(false);
    setInfoOpen(true);
    void loadInfo();
  };

  // Until the member list loads, you are its only (known) member, with your role.
  const infoMembers = useMemo(() => (
    members.list.length ? members.list : [{ community_id: communityId, user_id: userId, role: community.role || 'member', profile: null }]
  ), [community.role, communityId, members.list, userId]);
  const infoEntity = useMemo(() => ({
    ...community,
    description: community.description || '',
    admins_only_edit: community.admins_only_edit ?? true,
    admins_only_add: Boolean(community.admins_only_add),
    members: infoMembers
  }), [community, infoMembers]);
  const api = useMemo(() => communityInfoApi(supabase, userId, community), [community, supabase, userId]);

  const changeCommunity = (change) => {
    const next = change(infoEntity);
    const added = next.members.length - infoEntity.members.length;
    if (next.members !== infoEntity.members) setMembers((current) => ({ ...current, list: next.members }));
    onCommunityChanged(communityId, {
      name: next.name,
      description: next.description,
      avatar_url: next.avatar_url,
      admins_only_edit: next.admins_only_edit,
      admins_only_add: next.admins_only_add,
      ...(next.is_discoverable !== undefined ? { is_discoverable: next.is_discoverable } : {}),
      ...(added ? { member_count: Math.max(1, (community.member_count || 0) + added) } : {})
    });
  };

  const openGroup = async (group) => {
    if (groupBusyId) return;
    if (!group.is_member) {
      setGroupBusyId(group.id);
      const { error, migrationPending } = await joinCommunityGroup(supabase, group.id);
      setGroupBusyId('');
      if (error) {
        logError('Join community group error', error);
        toast(communityInfoErrorText('Could not join the group.', error, migrationPending), 'err');
        return;
      }
      toast(`You joined “${group.name}”.`);
    }
    setInfoOpen(false);
    onOpenGroup?.(group.id, communityId);
  };

  const createGroup = async (name) => {
    setCreateGroupBusy(true);
    const { data, error, migrationPending } = await createCommunityGroup(supabase, communityId, name);
    setCreateGroupBusy(false);
    if (error) {
      logError('Create community group error', error);
      toast(communityInfoErrorText('Group not created.', error, migrationPending), 'err');
      return;
    }
    setCreateGroupOpen(false);
    toast(`Group “${name}” created.`);
    const groupId = String(data || '');
    if (groupId) {
      setInfoOpen(false);
      onOpenGroup?.(groupId, communityId);
    } else {
      void loadInfo();
    }
  };

  // ----- Replying -----
  // Swiping a message (or Reply on a desktop) quotes it above the composer and puts the cursor there.
  const startReply = useCallback((message) => {
    if (!communityRepliesReady()) {
      toast(COMMUNITY_REPLIES_PENDING, 'err');
      return;
    }
    setReplyTo(message);
    keepEndInView(listRef.current);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [toast]);
  // After a send: the quote has gone out (or could not, on an older database).
  const replySent = (replyToId, result) => {
    if (!replyToId) return;
    setReplyTo((current) => (current?.id === replyToId ? null : current));
    if (result.replyDropped) toast(`Sent without the quote. ${COMMUNITY_REPLIES_PENDING}`);
  };

  // ----- Holding a message: Reply, Copy, Pin -----
  const openMessageActions = useCallback((message, anchor) => {
    // Closes the keyboard so the menu has the whole screen.
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
    setMenuOpen(false);
    setActionMenu((current) => (current?.id === message.id ? current : { id: message.id, anchor }));
  }, []);
  const menuMessage = actionMenu ? messagesById.get(actionMenu.id) || null : null;
  const copyMessage = async (message) => {
    setActionMenu(null);
    if (await copyToClipboard(message.body || '')) toast('Message copied.');
    else toast('Message could not be copied. Try again.', 'err');
  };
  const togglePin = async (message, on) => {
    setActionMenu(null);
    const { error } = await pins.setPin(message.id, on);
    if (error) {
      logError('Community pin error', error);
      toast(communityError(on ? 'Message not pinned.' : 'Message not unpinned.', error), 'err');
      return;
    }
    toast(on ? 'Message pinned for everyone in the community.' : 'Message unpinned.');
  };

  // ----- Sending -----
  const report = (firstSentence, error) => {
    logError(firstSentence, error);
    toast(error?.pendingUpdate ? error.message : communityError(firstSentence, error, 'Join the community to post here.'), 'err');
  };

  const sendRich = async (body, rich) => {
    const replyToId = replyRef.current?.id || '';
    setRichBusy(true);
    const result = await sendCommunityMessage(supabase, communityId, body, { ...rich, vanish: vanishMode }, { replyToId });
    setRichBusy(false);
    if (result.error) {
      report('Message not sent.', result.error);
      return false;
    }
    setMessages((previous) => mergeCommunityMessage(previous, result.message));
    replySent(replyToId, result);
    if (result.asText) toast('Sent as a text message. Location and trip cards in communities need a database update.');
    return true;
  };

  // Uploads and posts a photo, video, voice note or document; resolves to true once sent.
  const sendAttachment = async ({ file, kind, waveform = [] }, caption) => {
    const replyToId = replyRef.current?.id || '';
    let uploaded = null;
    try {
      let result;
      if (kind === 'document') {
        uploaded = await uploadChatDocument(supabase, userId, file);
        result = await sendCommunityMessage(supabase, communityId, caption || uploaded.metadata.name, {
          type: 'file', mediaUrl: uploaded.url, metadata: uploaded.metadata, vanish: vanishMode
        }, { replyToId });
      } else {
        uploaded = await uploadCommunityMedia(supabase, userId, file);
        const bars = uploaded.mediaType === 'audio' ? waveform.slice(0, 64).map((bar) => Math.round(bar * 1000) / 1000) : [];
        result = await sendCommunityMessage(supabase, communityId, caption || MEDIA_LABEL[uploaded.mediaType] || 'Photo', {
          type: 'media', mediaUrl: uploaded.url, mediaType: uploaded.mediaType, vanish: vanishMode, metadata: bars.length ? { waveform: bars } : {}
        }, { replyToId });
      }
      if (result.error) throw result.error;
      setMessages((previous) => mergeCommunityMessage(previous, result.message));
      replySent(replyToId, result);
      return true;
    } catch (error) {
      if (uploaded?.path) await removeCommunityMedia(supabase, uploaded.path);
      report(NOT_SENT[kind] || 'Not sent.', error);
      return false;
    }
  };

  const send = async (event) => {
    event?.preventDefault();
    const body = draft.trim();
    if (sending || (!body && !pendingMedia)) return;
    stopTyping();
    setSending(true);
    if (pendingMedia) {
      const sent = await sendAttachment(pendingMedia, body);
      setSending(false);
      if (sent) {
        setPendingMedia(null);
        setDraft('');
      }
      return;
    }
    const replyToId = replyRef.current?.id || '';
    const result = await sendCommunityMessage(supabase, communityId, body, vanishMode ? { type: 'text', vanish: true } : null, { replyToId });
    setSending(false);
    if (result.error) {
      report('Message not sent.', result.error);
      return;
    }
    setDraft('');
    setMessages((previous) => mergeCommunityMessage(previous, result.message));
    replySent(replyToId, result);
  };

  const pickAttachment = (kind) => {
    setSheet(null);
    if (['gallery', 'camera', 'document'].includes(kind)) composerRef.current?.pick(kind);
    else setSheet(kind);
  };

  // A picked, taken or pasted file waits above the composer until it is sent.
  const chooseFile = (file) => {
    const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'document';
    if (kind === 'document') {
      const { error } = documentInfo(file);
      if (error) {
        toast(error, 'err');
        return;
      }
    }
    setPendingMedia({ file, kind });
  };

  // A finished voice note is sent at once; the message being typed stays.
  const toggleRecording = async () => {
    if (recording) {
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      recorderRef.current = await startVoiceRecording({
        onRecorded: (recorded, waveform) => { if (!leftRef.current) void sendAttachment({ file: recorded, kind: 'audio', waveform }, ''); }
      });
      setRecording(true);
    } catch (error) {
      toast(error.unsupported ? error.message : deviceError('Microphone', error), 'err');
    }
  };

  const sendLocation = async (place) => {
    const sent = await sendRich(locationBody(place), {
      type: 'location', metadata: { lat: place.lat, lng: place.lng, label: place.label || '', accuracy: place.accuracy ?? null }
    });
    if (sent) setSheet(null);
  };
  const sendPoll = async ({ question, options, multiple }) => {
    const sent = await sendRich(question, { type: 'poll', pollOptions: newPollOptions(options), metadata: { multiple } });
    if (sent) setSheet(null);
  };
  const sendTrip = async (trip) => {
    const sent = await sendRich(tripBody(trip), { type: 'trip', metadata: tripMetadata(trip) });
    if (sent) setSheet(null);
  };

  const vote = useCallback(async (message, optionId) => {
    if (votingId) return;
    const poll = pollOf(message);
    const chosen = nextPollChoice(poll, userId, optionId);
    const before = message.poll_votes;
    setMessages((previous) => previous.map((item) => (item.id === message.id ? { ...item, poll_votes: votesWithChoice(poll, userId, chosen) } : item)));
    setVotingId(message.id);
    const { votes, error, migrationPending } = await voteCommunityPoll(supabase, message.id, chosen);
    setVotingId('');
    if (error) {
      setMessages((previous) => previous.map((item) => (item.id === message.id ? { ...item, poll_votes: before } : item)));
      logError('Community poll vote error', error);
      toast(communityInfoErrorText('Vote not saved.', error, migrationPending), 'err');
      return;
    }
    if (votes) setMessages((previous) => previous.map((item) => (item.id === message.id ? { ...item, poll_votes: votes } : item)));
  }, [supabase, toast, userId, votingId]);

  // ----- Leave, mute, disappearing messages, clear -----
  const leave = async () => {
    if (leaving) return;
    setLeaving(true);
    const { error } = await leaveCommunity(supabase, communityId, userId);
    setLeaving(false);
    if (error) {
      logError('Leave community error', error);
      toast(communityError('Could not leave the community.', error), 'err');
      return;
    }
    toast(`You left ${community.name}.`);
    onLeft(communityId);
  };

  const toggleMute = () => {
    const on = !muted;
    inbox?.setMuted(chatKey, on);
    toast(on ? `Notifications muted for ${community.name}.` : `Notifications on for ${community.name}.`);
  };
  const toggleVanish = () => {
    const on = !vanishMode;
    setVanishMode(on);
    toast(on ? 'Disappearing messages on. They clear when you leave the chat.' : 'Disappearing messages off.');
  };
  const clearChat = () => {
    let upTo = 0;
    messages.forEach((message) => { upTo = Math.max(upTo, toMs(message.created_at)); });
    inbox?.clearChat(chatKey, upTo || Date.now());
    toast('Chat cleared.');
  };

  // ----- Android back and Escape: the top layer first -----
  const backRef = useRef(null);
  useEffect(() => {
    backRef.current = (fromKeyboard) => {
      if (lightbox) { setLightbox(null); return; }
      if (actionMenu) { setActionMenu(null); return; }
      if (createGroupOpen) { if (!createGroupBusy) setCreateGroupOpen(false); return; }
      if (sheet) { if (!richBusy) setSheet(null); return; }
      if (wallpaperOpen) { setWallpaperOpen(false); return; }
      if (composerRef.current?.closePanel()) return;
      // Community info handles Escape itself; the back button goes through it.
      if (infoOpen) { if (!fromKeyboard) infoBackRef.current?.(); return; }
      if (menuOpen) { setMenuOpen(false); return; }
      if (confirmLeave) { setConfirmLeave(false); return; }
      if (search !== null) { setSearch(null); return; }
      onBack();
    };
  });
  useEffect(() => {
    if (!isActive) return undefined;
    const onKey = (event) => { if (event.key === 'Escape' && !event.defaultPrevented) backRef.current?.(true); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive]);
  // Android back goes through the app's back stack, so a profile opened from the room closes first.
  useNativeBackLayer(isActive, () => backRef.current?.(false));

  const hasContent = Boolean(draft.trim() || pendingMedia);
  // Community info's shared media leaves out what you cleared.
  const isHiddenInChat = useCallback((row) => Boolean(clearedUpTo && toMs(row.created_at) <= clearedUpTo), [clearedUpTo]);
  const subtitle = [membersLabel(community.member_count), community.tag].filter(Boolean).join(' · ');
  const menuRow = 'flex w-full items-center justify-between px-4 py-3 text-left text-[15px] text-zinc-100 hover:bg-white/[0.06]';

  return (
    <section aria-label={community.name} data-community-room={community.name} data-bubble-theme={theme.id} className="flex min-h-0 flex-1 flex-col bg-black">
      <header className="cp-chat-top relative z-20 flex shrink-0 items-center gap-1 border-b border-white/[0.06] bg-black pb-2 pl-1 pr-1.5">
        <button type="button" aria-label="Back to communities" onClick={onBack} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 active:bg-white/15 cp-hit"><ArrowLeft size={22} /></button>
        <button type="button" data-chat-header-target="" onClick={openInfo} aria-label={`${community.name}: community info`} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-0.5 pr-2 text-left">
          <CommunityIcon community={community} size="h-9 w-9" rounded="rounded-full" />
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-[15px] font-semibold leading-tight text-white">
              <span className="truncate" data-chat-title="">{community.name}</span>
              {community.verified_only && <ShieldCheck size={14} aria-label="Verified travellers only" className="shrink-0 text-cp-link" />}
            </span>
            {typingText
              ? <span data-chat-typing="true" className="cp-typing-text block truncate text-xs font-medium leading-tight text-cp-link-soft">{typingText}</span>
              : <span className="block truncate text-xs leading-tight text-zinc-400">{subtitle}</span>}
          </span>
        </button>
        <div className="relative shrink-0">
          <button type="button" aria-label="More chat options" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)} className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${menuOpen ? 'bg-white/10 text-white' : 'text-zinc-200'} cp-hit`}><MoreHorizontal size={22} /></button>
          {menuOpen && (
            <>
              <div aria-hidden="true" className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div role="menu" aria-label="Chat options" className="cp-pop-in absolute right-0 top-full z-40 mt-1 w-60 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-[0_12px_40px_rgba(0,0,0,0.6)]" style={{ transformOrigin: 'top right' }}>
                <button type="button" role="menuitem" onClick={openInfo} className={menuRow}><span>Community info</span><Info size={18} strokeWidth={1.9} className="text-zinc-300" /></button>
                <button type="button" role="menuitem" data-menu-search="" onClick={openSearch} className={menuRow}><span>Search in chat</span><Search size={18} strokeWidth={1.9} className="text-zinc-300" /></button>
                <button type="button" role="menuitem" data-menu-wallpaper="" onClick={() => { setMenuOpen(false); setWallpaperOpen(true); }} className={menuRow}><span>Theme & wallpaper</span><Palette size={18} strokeWidth={1.9} className="text-zinc-300" /></button>
                <button type="button" role="menuitemcheckbox" aria-checked={muted} onClick={() => { setMenuOpen(false); toggleMute(); }} className={menuRow}>
                  <span>Mute notifications</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${muted ? 'bg-[#2563EB] text-white' : 'bg-zinc-800 text-zinc-400'}`}>{muted ? 'On' : 'Off'}</span>
                </button>
                <button type="button" role="menuitemcheckbox" aria-checked={vanishMode} onClick={() => { setMenuOpen(false); toggleVanish(); }} className={menuRow}>
                  <span>Disappearing messages</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${vanishMode ? 'bg-violet-600 text-white' : 'bg-zinc-800 text-zinc-400'}`}>{vanishMode ? 'On' : 'Off'}</span>
                </button>
                {!isOwner && (
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setConfirmLeave(true); }} className={`${menuRow} font-semibold text-rose-400`}>
                    <span>Leave community</span><LogOut size={18} strokeWidth={1.9} className="text-rose-400" />
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </header>

      {search !== null && (
        <div data-chat-search="" className="flex shrink-0 items-center gap-1 border-b border-white/[0.06] bg-black py-1.5 pl-3.5 pr-1.5">
          <Search size={16} aria-hidden className="shrink-0 text-zinc-500" />
          <input
            autoFocus
            value={search}
            onChange={(event) => searchChat(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); stepSearch(1); }
              if (event.key === 'Escape') { event.preventDefault(); setSearch(null); }
            }}
            placeholder="Search in this chat"
            aria-label="Search in this chat"
            className="min-w-0 flex-1 bg-transparent px-1.5 py-1.5 text-sm text-white outline-none placeholder:text-zinc-500"
          />
          <span aria-live="polite" data-chat-search-count="" className="shrink-0 px-1 text-xs tabular-nums text-zinc-400">
            {searchMatches.length ? `${searchAt + 1} of ${searchMatches.length}` : search.trim() ? 'No results' : ''}
          </span>
          <button type="button" aria-label="Older match" disabled={!searchMatches.length} onClick={() => stepSearch(1)} className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 disabled:opacity-30 cp-hit"><ChevronUp size={18} /></button>
          <button type="button" aria-label="Newer match" disabled={!searchMatches.length} onClick={() => stepSearch(-1)} className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 disabled:opacity-30 cp-hit"><ChevronDown size={18} /></button>
          <button type="button" aria-label="Close search" onClick={() => setSearch(null)} className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 cp-hit"><X size={17} /></button>
        </div>
      )}
      {confirmLeave && (
        <div role="alertdialog" aria-label="Leave community" className="flex shrink-0 items-center gap-2 border-b border-white/[0.08] bg-rose-500/10 px-4 py-2.5">
          <p className="min-w-0 flex-1 text-xs text-cp-ink">Leave {community.name}? You can join again later.</p>
          <button type="button" onClick={() => setConfirmLeave(false)} className="rounded-full px-3 py-1.5 text-xs font-semibold text-cp-sub cp-hit">Cancel</button>
          <button type="button" disabled={leaving} onClick={() => void leave()} className="rounded-full bg-rose-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50 cp-hit">Leave</button>
        </div>
      )}
      <PinnedBanner pins={pinBanner} onJump={jumpOrSay} />
      {vanishMode && <p className="m-0 shrink-0 bg-violet-950/50 px-3 py-1.5 text-center text-[10px] text-violet-200">Disappearing messages are on. They clear when you leave this chat.</p>}

      <div ref={listRef} data-message-list="true" data-wallpaper={wallpaper?.scope} style={wallpaperStyle(wallpaper, wallpaperUrl)} className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-3">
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
        {status === 'ready' && visibleMessages.length === 0 && <p className="py-8 text-center text-sm text-slate-400">No messages yet. Start the conversation.</p>}
        {visibleMessages.map((message, index) => {
          const reply = message.reply_to_id ? messagesById.get(message.reply_to_id) || null : null;
          const startsRun = index === 0 || visibleMessages[index - 1].user_id !== message.user_id;
          return (
            <CommunityMessage
              key={message.id}
              message={message}
              mine={message.user_id === userId}
              reply={reply}
              replyIsMine={reply?.user_id === userId}
              highlighted={highlightedId === message.id}
              pinned={pinnedIds.has(message.id)}
              showSender={startsRun}
              onOpenActions={openMessageActions}
              userId={userId}
              votePending={votingId === message.id}
              onVote={vote}
              onOpenMedia={setLightbox}
              onOpenTrip={onOpenTrip}
              onReply={startReply}
              onJumpToMessage={jumpToMessage}
            />
          );
        })}
        {someoneTyping && <TypingBubble label={typingText} />}
        <div ref={endRef} />
      </div>

      <div className="cp-chat-bottom shrink-0 bg-black px-2 pt-1.5">
        {replyTo && (
          <div data-reply-bar="true" className="cp-quote mb-1.5 flex items-center gap-2.5 rounded-2xl bg-zinc-900 px-3 py-2">
            <CornerUpLeft size={16} className="cp-bubble-accent shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-xs font-semibold text-zinc-200">{replyTo.user_id === userId ? 'Replying to yourself' : `Replying to ${senderOf(replyTo)}`}</p>
              <p className="m-0 truncate text-xs text-zinc-400">{quoteText(replyTo)}</p>
            </div>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 cp-hit"><X size={16} /></button>
          </div>
        )}
        <ChatComposer
          ref={composerRef}
          inputRef={inputRef}
          value={draft}
          onChange={(text) => {
            setDraft(text);
            typingDraft(text);
          }}
          onBlur={stopTyping}
          onSubmit={(event) => void send(event)}
          placeholder={recording ? 'Recording voice note…' : pendingMedia ? 'Add a caption…' : `Message ${community.name}`}
          canSend={hasContent}
          sending={sending}
          recording={recording}
          onToggleRecording={() => void toggleRecording()}
          pending={pendingMedia}
          onClearPending={() => setPendingMedia(null)}
          onFile={chooseFile}
          onOpenAttachments={() => setSheet('attach')}
        />
      </div>

      {sheet === 'attach' && <AttachmentSheet onPick={pickAttachment} onClose={() => setSheet(null)} />}
      {sheet === 'poll' && <PollBuilderSheet busy={richBusy} onSubmit={(poll) => void sendPoll(poll)} onClose={() => setSheet(null)} />}
      {sheet === 'location' && <LocationSheet busy={richBusy} onSend={(place) => void sendLocation(place)} onClose={() => setSheet(null)} />}
      {sheet === 'trip' && <TripPickerSheet supabase={supabase} userId={userId} busy={richBusy} onPick={(trip) => void sendTrip(trip)} onClose={() => setSheet(null)} />}
      {lightbox && <MediaLightbox media={lightbox} onClose={() => setLightbox(null)} />}
      {menuMessage && (
        <MessageActionsOverlay
          key={menuMessage.id}
          message={menuMessage}
          anchor={actionMenu.anchor}
          mine={menuMessage.user_id === userId}
          canCopy={Boolean(menuMessage.body) && richKind(menuMessage) === 'text'}
          canEdit={false}
          canDeleteForEveryone={false}
          pinned={pinnedIds.has(menuMessage.id)}
          timeLabel=""
          bubbleTheme={theme.id}
          senderLabel={menuMessage.user_id === userId ? '' : senderOf(menuMessage)}
          onReact={null}
          onReply={() => { setActionMenu(null); startReply(menuMessage); }}
          onCopy={() => void copyMessage(menuMessage)}
          onEdit={null}
          onTogglePin={canPin ? () => void togglePin(menuMessage, !pinnedIds.has(menuMessage.id)) : null}
          onDeleteForYou={null}
          onDeleteForEveryone={null}
          onClose={() => setActionMenu(null)}
        />
      )}

      {infoOpen && (
        <GroupInfoScreen
          key={communityId}
          supabase={supabase}
          userId={userId}
          group={infoEntity}
          title={community.name}
          api={api}
          memberTotal={community.member_count || 0}
          membersLoading={members.status === 'loading' || members.status === 'idle'}
          candidates={people.candidates}
          blockedIds={people.blockedIds}
          muted={muted}
          vanishMode={vanishMode}
          backRef={infoBackRef}
          wallpaperLabel={appearanceSummary(wallpaper, theme)}
          onOpenWallpaper={() => setWallpaperOpen(true)}
          sharedSection={(
            <SharedChatContent
              supabase={supabase}
              chat={{ kind: 'community', id: communityId }}
              isHidden={isHiddenInChat}
              onShowMessage={(messageId) => {
                setInfoOpen(false);
                window.setTimeout(() => jumpOrSay(messageId), 60);
              }}
              onOpenTrip={typeof onOpenTrip === 'function' ? (tripId) => { setInfoOpen(false); onOpenTrip(tripId); } : null}
            />
          )}
          extraSection={(
            <CommunityGroupsSection
              state={groups}
              busyId={groupBusyId}
              onCreate={() => setCreateGroupOpen(true)}
              onOpen={(group) => void openGroup(group)}
            />
          )}
          onToggleMute={toggleMute}
          onToggleVanish={toggleVanish}
          onSearch={openSearch}
          onMessageMember={typeof onMessageMember === 'function' ? (profileId) => { setInfoOpen(false); onMessageMember(profileId); } : null}
          onOpenProfile={typeof onOpenProfile === 'function' ? (profileId) => { setInfoOpen(false); onOpenProfile(profileId); } : null}
          onClearChat={clearChat}
          onClose={() => setInfoOpen(false)}
          onGroupChanged={changeCommunity}
          onGone={(kind) => {
            setInfoOpen(false);
            if (kind === 'deleted') {
              toast(`“${community.name}” was deleted.`);
              onDeleted(communityId);
            } else {
              toast(`You left ${community.name}.`);
              onLeft(communityId);
            }
          }}
          onToast={toast}
        />
      )}
      {wallpaperOpen && (
        <ChatWallpaperSheet userId={userId} chatKey={wallpaperKey} onClose={() => setWallpaperOpen(false)} onToast={toast} />
      )}
      {createGroupOpen && (
        <CreateCommunityGroupSheet
          communityName={community.name}
          busy={createGroupBusy}
          onCreate={(name) => void createGroup(name)}
          onClose={() => setCreateGroupOpen(false)}
        />
      )}
    </section>
  );
}
