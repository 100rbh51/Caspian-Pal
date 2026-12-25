import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import {
  ArrowLeft, Ban, Bell, BellOff, Camera, CheckCheck, ChevronDown, ChevronUp, CircleDot, CornerUpLeft,
  ImagePlus, Info, Maximize2, Mic, MoreHorizontal, Palette, Pencil, Phone, Pin, PinOff, Plus, Search, Trash2, UserRound,
  Users, Video, WifiOff, X
} from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import { MAX_VIDEO_UPLOAD_BYTES, prepareMediaForUpload } from './mediaUploadUtils';
import { FEATURES } from './featureFlags';
import { BlockConfirm, EmptyState, ListRowSkeleton, Skeleton, SkeletonGroup } from './travelUi';
import { ui } from './travelTheme';
import { setAccountBlocked } from './blockActions';
import { toMs } from './chatReadState';
import {
  buildDirectMessageRow, describeDmError, dmError, dmUnavailableText, formatSupabaseError, insertMessageRow,
  confirmMessage, mergeFetchedMessages, newMessageId, openDmThread, upsertMessages,
  DM_FRESH_FIELDS, DM_MESSAGE_COLUMNS, GROUP_FRESH_FIELDS, GROUP_MESSAGE_COLUMNS, catchUpSince, changedMessages, compareFreshFields,
  recentSavedIds
} from './dmApi';
import { OFFLINE_REASON, userError } from './userMessages';
import { createRetryPacer, notReadyError, readyToLoad, showWaiting } from './backgroundRetry';
import useNow from './useNow';
import CreateGroupSheet from './CreateGroupSheet';
import GroupInfoScreen from './GroupInfoScreen';
import { createGroupChat, groupCreateErrorText, selectGroupChats } from './groupApi';
import { APP_FRAME } from './appFrame';
import {
  AttachmentSheet, FileCard, LocationCard, LocationSheet, MediaLightbox, PollBuilderSheet, PollCard, TripCard, TripPickerSheet
} from './RichMessageParts';
import {
  documentInfo, fileOf, isMediaFile, isMissingColumnError, isMissingFunctionError, locationBody, newPollOptions, nextPollChoice,
  pollOf, richKind, richSnippet, tripBody, tripMetadata, uploadChatDocument, votesWithChoice
} from './richMessages';
import ChatComposer from './ChatComposer';
import { startVoiceRecording } from './voiceRecorder';
import { keepEndInView, useSwipeToReply } from './swipeToReply';
import SwipeReplyIcon from './SwipeReplyIcon';
import { storyHeaderLabel, storyMessageOf, storyPreview, storySnippet } from './storyReplies';
import { ACTIVE_SYNC_MS, RECENT_SYNC_COUNT, useLiveResume } from './liveSync';
import { dmTypingTopic, groupTypingTopic, typingLabel, useTypingSender, useTypingWatch } from './typingLive';
import TypingBubble from './TypingBubble';
import ChatWallpaperSheet from './ChatWallpaperSheet';
import { appearanceSummary, useChatWallpaper, wallpaperStyle } from './chatWallpaper';
import { ALL_REACTIONS, LONG_PRESS_MS, LONG_PRESS_SLOP_PX, copyToClipboard, mediaLabel } from './chatActions';
import MessageActionsOverlay from './MessageActionsOverlay';
import { PIN_LIMIT, useChatPins } from './chatPins';
import PinnedBanner from './PinnedBanner';
import DirectChatInfo from './DirectChatInfo';
import SharedChatContent from './SharedChatContent';
import { placeholderFor } from './accountLifecycle';

const MEDIA_BUCKET = 'social-media';
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_VIDEO_BYTES = MAX_VIDEO_UPLOAD_BYTES;
const EDIT_WINDOW_MS = 15 * 60 * 1000;
// How many Primary chats, from the top of the inbox, show 'typing…' on their row.
const INBOX_TYPING_ROWS = 20;
// "Delete for you" is kept on this device, per account; so are pins until the shared pins update
// (20261231060000) runs (see chatPins.js).
const HIDDEN_LIMIT = 1000;
const NO_PINS = [];
const hiddenStorageKey = (id) => `caspian.dm.hidden.${id}`;
const pinStorageKey = (id) => `caspian.dm.pins.${id}`;

// Group messages carry metadata (locations, trips, poll settings) after 20261231020000; before it the
// column is missing and messages load without it.
const RICH_GROUP_MESSAGE_COLUMNS = `${GROUP_MESSAGE_COLUMNS},metadata`;
let groupMetadataColumn = true;
async function selectGroupMessages(build) {
  if (groupMetadataColumn) {
    const result = await build(RICH_GROUP_MESSAGE_COLUMNS);
    if (!isMissingColumnError(result.error)) return result;
    groupMetadataColumn = false;
  }
  return build(GROUP_MESSAGE_COLUMNS);
}

// Direct messages carry polls, locations, trips and documents after 20261231020000; before it those
// columns are missing and messages load without them.
const DM_RICH_COLUMNS = 'message_type,metadata,poll_options,poll_votes';
const INBOX_DM_COLUMNS = 'id,sender_id,recipient_id,body,read_at,shared_post_id,media_url,media_type,is_view_once,viewed_at,is_vanish,reply_to_id,reactions,edited_at,is_request,created_at';
// Story replies point at their story after 20261231140000.
const DM_STORY_COLUMNS = 'story_id,story_kind';
let dmRichColumns = true;
let dmStoryColumns = true;
async function selectDirectMessages(build, base = DM_MESSAGE_COLUMNS, rich = DM_RICH_COLUMNS) {
  if (dmRichColumns && dmStoryColumns) {
    const result = await build(`${base},${rich},${DM_STORY_COLUMNS}`);
    if (!isMissingColumnError(result.error)) return result;
    dmStoryColumns = false;
  }
  if (dmRichColumns) {
    const result = await build(`${base},${rich}`);
    if (!isMissingColumnError(result.error)) return result;
    dmRichColumns = false;
  }
  return build(base);
}

// The ids of your trip companions (anyone on a trip with you, host or member), cached in `cacheRef`
// for five minutes. Never rejects; a failed read is an empty set.
const COMPANIONS_TTL_MS = 5 * 60 * 1000;
async function loadCompanionIds(supabase, userId, cacheRef) {
  const cached = cacheRef.current;
  if (cached.userId === userId && Date.now() - cached.at < COMPANIONS_TTL_MS) return cached.ids;
  const ids = new Set();
  try {
    const [memberResult, hostResult] = await Promise.all([
      supabase.from('trip_members').select('trip_id').eq('user_id', userId).limit(300),
      supabase.from('trips').select('id').eq('creator_id', userId).limit(300)
    ]);
    const tripIds = [...new Set([...(memberResult.data || []).map((row) => row.trip_id), ...(hostResult.data || []).map((row) => row.id)])].filter(Boolean);
    if (tripIds.length) {
      const [peopleResult, hostsResult] = await Promise.all([
        supabase.from('trip_members').select('user_id').in('trip_id', tripIds).limit(2000),
        supabase.from('trips').select('creator_id').in('id', tripIds)
      ]);
      (peopleResult.data || []).forEach((row) => { if (row.user_id) ids.add(row.user_id); });
      (hostsResult.data || []).forEach((row) => { if (row.creator_id) ids.add(row.creator_id); });
    }
    ids.delete(userId);
    if (!memberResult.error && !hostResult.error) cacheRef.current = { userId, at: Date.now(), ids };
  } catch (companionError) {
    console.warn('Trip companions could not load for Message requests:', companionError?.message || companionError);
  }
  return ids;
}

// Sends a group message. A location or trip that the database can't take yet (before 20261231020000:
// no metadata column, so the insert rule refuses the type) goes out as text, its body says where.
async function insertGroupMessage(supabase, row) {
  const result = await insertMessageRow(supabase, 'group_messages', row, { returnRow: true });
  const pendingUpdate = result.dropped.includes('metadata');
  if (result.error && pendingUpdate && result.error.code === '42501' && ['location', 'trip'].includes(row.message_type)) {
    const { metadata: _metadata, ...rest } = row;
    const asText = await insertMessageRow(supabase, 'group_messages', { ...rest, message_type: 'text' }, { returnRow: true });
    return { ...asText, asText: !asText.error, pendingUpdate };
  }
  if (result.error && result.error.code === '42501' && row.message_type === 'file') {
    // An older insert rule only knows media: the document goes out as media (its media type says file).
    const asMedia = await insertMessageRow(supabase, 'group_messages', { ...row, message_type: 'media' }, { returnRow: true });
    return { ...asMedia, asText: false, pendingUpdate };
  }
  return { ...result, asText: false, pendingUpdate };
}

const profileLabel = (profile) => profile?.username || profile?.full_name || 'Conversation';
const getMediaType = (file) => (
  file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'image'
);
// What a picked file is for the preview bar: a photo, video, voice note or document.
const pendingKindOf = (file) => (isMediaFile(file) ? getMediaType(file) : 'document');

// A photo or video sent without a caption reads "Photo" or "Video" (its stored body is "Shared media").
const messageSnippet = (message) => (
  richKind(message) !== 'text' ? richSnippet(message) : storySnippet(message) || message?.body || mediaLabel(message)
);

// Story thumbnails for replies in the open chat. Only stories you may still see come back, so an
// expired or hidden one shows a plain tile. Each story is asked for once.
const STORY_MEDIA_BUCKET = 'social-media';
function useStoryThumbs(supabase, messages) {
  const [thumbs, setThumbs] = useState({});
  const askedRef = useRef(new Set());
  const key = useMemo(() => [...new Set(messages.map((message) => message.story_id).filter(Boolean))].sort().join(','), [messages]);
  useEffect(() => {
    const wanted = key ? key.split(',').filter((id) => !askedRef.current.has(id)) : [];
    if (!wanted.length || !supabase) return;
    wanted.forEach((id) => askedRef.current.add(id));
    void Promise.resolve(supabase.from('stories').select('id, media_path, media_edits').in('id', wanted))
      .then(({ data, error }) => {
        if (error || !data?.length) return;
        setThumbs((previous) => {
          const next = { ...previous };
          data.forEach((row) => {
            const video = row.media_edits?.shared_media_type === 'video' || /\.(mp4|webm|mov|m4v)$/i.test(row.media_path || '');
            next[row.id] = { video, url: supabase.storage.from(STORY_MEDIA_BUCKET).getPublicUrl(row.media_path).data.publicUrl };
          });
          return next;
        });
      })
      .catch(() => {});
  }, [key, supabase]);
  return thumbs;
}

// "Fri, 11:24 pm" within the week, "12 Dec, 11:24 pm" before that.
function formatMessageMoment(value, now = Date.now()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  if (now - date.getTime() < 6 * 86_400_000) return `${date.toLocaleDateString([], { weekday: 'short' })}, ${time}`;
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return `${date.toLocaleDateString([], { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })}, ${time}`;
}

function readStoredJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) ?? fallback : fallback;
  } catch {
    return fallback;
  }
}
function writeStoredJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (storageError) {
    console.warn('Chat preferences could not be saved on this device:', storageError);
  }
}
function loadChatPrefs(userId) {
  if (!userId) return { userId, hidden: [], pins: {} };
  const hidden = readStoredJson(hiddenStorageKey(userId), []);
  const pins = readStoredJson(pinStorageKey(userId), {});
  return {
    userId,
    hidden: Array.isArray(hidden) ? hidden.filter((id) => typeof id === 'string') : [],
    pins: pins && typeof pins === 'object' && !Array.isArray(pins) ? pins : {}
  };
}

// One chat bubble. Memoized so typing in the composer (or any other chat state change) does not
// re-render every message: a row only re-renders when its own message or row state changes.
// Holding the bubble (or right-clicking it, or the hover button on desktop) opens its actions, and
// swiping it to the right replies to it (swipeToReply.js), when `onSwipeReply` is given.
const ChatMessage = React.memo(function ChatMessage({
  message,
  mine,
  reply,
  replyIsMine,
  editing,
  pinned,
  highlighted,
  senderName = '',
  readReceiptsEnabled,
  userId,
  votePending,
  onVotePoll,
  onOpenTrip,
  onOpenImage,
  onVideoPlay,
  onRetry,
  onDiscard,
  onOpenActions,
  onJumpToMessage,
  onSwipeReply,
  storyThumb = null
}) {
  const viewedOnce = message.is_view_once && message.viewed_at && !mine;
  const kind = richKind(message);
  const story = kind === 'text' ? storyMessageOf(message) : null;
  const canAct = !message.localStatus;
  const bubbleRef = useRef(null);
  const pressRef = useRef(null);
  const longPressedRef = useRef(false);

  useEffect(() => () => window.clearTimeout(pressRef.current?.timer), []);

  const cancelPress = () => {
    if (pressRef.current) window.clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  };
  // A swipe stops the long press, and a long press that wins drops the swipe.
  const swipeEnabled = canAct && typeof onSwipeReply === 'function';
  const { attachTrack, attachIcon, handlers: swipeHandlers, cancel: cancelSwipe } = useSwipeToReply(
    swipeEnabled ? () => onSwipeReply(message) : null,
    { onStart: cancelPress }
  );
  const openActions = () => {
    cancelPress();
    if (canAct && bubbleRef.current) onOpenActions(message, bubbleRef.current);
  };
  const startPress = (event) => {
    longPressedRef.current = false;
    cancelPress();
    if (!canAct || (event.pointerType === 'mouse' && event.button !== 0)) return;
    pressRef.current = {
      x: event.clientX,
      y: event.clientY,
      timer: window.setTimeout(() => {
        pressRef.current = null;
        longPressedRef.current = true;
        cancelSwipe();
        openActions();
      }, LONG_PRESS_MS)
    };
  };
  const movePress = (event) => {
    const press = pressRef.current;
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > LONG_PRESS_SLOP_PX) cancelPress();
  };
  // The click that ends a long press must not also open the photo or vote in the poll.
  const swallowLongPressClick = (event) => {
    if (!longPressedRef.current) return;
    longPressedRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  const reactionEntries = Object.entries(message.reactions || {}).filter(([, voters]) => voters?.length > 0);
  const reactionTotal = reactionEntries.reduce((sum, [, voters]) => sum + voters.length, 0);
  const replyLabel = mine
    ? (replyIsMine ? 'You replied to yourself' : 'You replied')
    : (replyIsMine ? 'Replied to you' : 'Replied');
  const actionsButton = canAct && (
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
        {swipeEnabled && <SwipeReplyIcon attach={attachIcon} />}
        <div ref={attachTrack} {...swipeHandlers} data-swipe-track="" className={`relative z-[1] flex min-w-0 max-w-full touch-pan-y flex-col ${mine ? 'items-end' : 'items-start'}`}>
          {senderName && !reply && <span data-sender-name="" className="block max-w-full truncate px-3 pb-0.5 text-[11px] font-semibold text-cp-sub">{senderName}</span>}
          {reply && (
            <button type="button" data-reply-quote="" onClick={() => onJumpToMessage(reply.id)} className={`mb-0.5 flex max-w-full flex-col text-left ${mine ? 'items-end' : 'items-start'}`}>
              <span className="block px-1 pb-0.5 text-[10px] text-zinc-500">{senderName ? `${senderName} · ${replyLabel.toLowerCase()}` : replyLabel}</span>
              <span className="cp-quote line-clamp-2 block max-w-full break-words rounded-2xl bg-zinc-900 py-1.5 pl-2.5 pr-3 text-left text-xs text-zinc-400">{messageSnippet(reply)}</span>
            </button>
          )}
          {story && !reply && (
            <span data-story-ref={story.kind} className={`mb-1 flex max-w-full items-end gap-2 px-1 ${mine ? 'flex-row-reverse' : ''}`}>
              {story.storyId && (storyThumb?.url && !storyThumb.video
                ? <img src={storyThumb.url} alt="Story" loading="lazy" decoding="async" draggable={false} className="h-14 w-10 shrink-0 rounded-lg bg-zinc-800 object-cover" />
                : <span aria-hidden="true" className="flex h-14 w-10 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-zinc-500"><CircleDot size={16} /></span>)}
              <span className="pb-0.5 text-[11px] text-cp-sub">{storyHeaderLabel(story.kind, mine)}</span>
            </span>
          )}
          <div
            ref={bubbleRef}
            data-message-bubble="true"
            onPointerDown={startPress}
            onPointerMove={movePress}
            onPointerUp={cancelPress}
            onPointerCancel={cancelPress}
            onPointerLeave={cancelPress}
            onClickCapture={swallowLongPressClick}
            onContextMenu={(event) => {
              event.preventDefault();
              // A long press on Android fires this too, after the actions are already open.
              if (!longPressedRef.current) openActions();
            }}
            className={`max-w-full select-none rounded-[20px] px-3 py-2 text-[15px] leading-snug [-webkit-touch-callout:none] ${mine ? 'cp-bubble-mine rounded-br-md' : 'rounded-bl-md bg-zinc-800 text-zinc-100'}${message.localStatus === 'failed' ? ' opacity-80 ring-2 ring-rose-500' : ''}${editing ? ' ring-2 ring-amber-300/80' : ''}${highlighted ? ' cp-bubble-flash' : ''}`}
          >
            {kind === 'poll' ? (
              <PollCard message={message} userId={userId} mine={mine} pending={votePending} onVote={onVotePoll} />
            ) : kind === 'location' ? (
              <LocationCard message={message} mine={mine} />
            ) : kind === 'trip' ? (
              <TripCard message={message} mine={mine} onOpenTrip={onOpenTrip} />
            ) : kind === 'file' ? (
              <>
                <FileCard message={message} mine={mine} />
                {message.body && message.body !== fileOf(message).name && <p className="mt-1.5 whitespace-pre-wrap break-words">{message.body}</p>}
              </>
            ) : viewedOnce ? <p className="text-xs italic">Photo or video opened</p> : (
              <>
                {message.media_url && message.media_type === 'audio' && (
                  <div>
                    {message.waveform?.length > 0 && <div aria-label="Voice note waveform" className="mb-1 flex h-6 items-center gap-[2px]">{message.waveform.map((height, index) => <span key={index} className="w-1 rounded-full bg-current/70" style={{ height: `${Math.max(3, Math.round(height * 24))}px` }} />)}</div>}
                    <audio src={message.media_url} controls className="max-w-full" />
                  </div>
                )}
                {message.media_url && message.media_type === 'image' && <button type="button" aria-label="Open photo" data-media-thumb="image" onClick={() => void onOpenImage(message)}><img src={message.media_url} alt="Shared media" loading="lazy" decoding="async" draggable={false} className="max-h-64 max-w-full rounded-lg object-cover" /></button>}
                {message.media_url && message.media_type === 'video' && (
                  <div className="relative">
                    <video src={message.media_url} controls playsInline preload="metadata" className="max-h-64 max-w-full rounded-lg" onPlay={() => void onVideoPlay(message, mine)} />
                    {!message.is_view_once && <button type="button" aria-label="Open video full screen" data-media-thumb="video" onClick={() => void onOpenImage(message)} className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white cp-hit"><Maximize2 size={15} /></button>}
                  </div>
                )}
                {story
                  ? <p data-story-text={story.kind} className={story.kind === 'reaction' ? 'py-0.5 text-4xl leading-none' : 'whitespace-pre-wrap break-words'}>{story.text}</p>
                  : message.body && message.media_type !== 'audio' && !(message.media_url && message.body === 'Shared media') && <p className="whitespace-pre-wrap break-words">{message.body}</p>}
              </>
            )}
            {message.shared_post_id && <p className="mt-1 text-[10px] opacity-70">Shared a post</p>}
            <div className={`mt-0.5 flex items-center gap-1 text-[9px] ${mine ? 'justify-end text-white/65' : 'text-cp-faint'}`}>
              {pinned && <Pin size={9} aria-label="Pinned" />}
              {message.edited_at && <span>Edited</span>}{message.is_vanish && <span>Vanish</span>}
              {new Date(message.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              {mine && message.localStatus === 'sending' && <span>Sending…</span>}
              {mine && readReceiptsEnabled && message.read_at && <><CheckCheck size={11} />Seen</>}
            </div>
          </div>
          {reactionEntries.length > 0 && (
            <span
              role="img"
              aria-label={`Reactions: ${reactionEntries.map(([emoji, voters]) => `${emoji} ${voters.length}`).join(', ')}`}
              className={`relative -mt-1.5 inline-flex items-center gap-0.5 rounded-full border-2 border-cp-bg bg-zinc-800 px-1.5 py-0.5 text-[13px] leading-none ${mine ? 'mr-2' : 'ml-2'}`}
            >
              {reactionEntries.slice(0, 3).map(([emoji]) => <span key={emoji}>{emoji}</span>)}
              {reactionTotal > 1 && <span className="ml-0.5 text-[10px] font-semibold text-zinc-300">{reactionTotal}</span>}
            </span>
          )}
          {mine && message.localStatus === 'failed' && (
            <div role="status" className="mt-1 flex items-center justify-end gap-2 text-[11px] font-semibold text-rose-400">
              <span>Not sent{message.localError?.code ? ` (${message.localError.code})` : ''}</span>
              <button type="button" onClick={() => void onRetry(message)} className="rounded-md bg-rose-600 px-2 py-0.5 text-white cp-hit">Try again</button>
              <button type="button" onClick={() => onDiscard(message.id)} className="px-1 text-zinc-400">Delete</button>
            </div>
          )}
        </div>
      </div>
      {!mine && actionsButton}
    </div>
  );
});

// Without the app's inbox settings (pinned, muted, unread, deleted chats) nothing is changed.
const NO_INBOX = Object.freeze({
  pinned: {}, muted: new Set(), unread: new Set(), cleared: {},
  setPinned: () => {}, setMuted: () => {}, setUnread: () => {}, clearChat: () => {}
});

// The inbox time: "now", minutes, hours, days, then a short date.
const inboxTime = (value) => {
  const at = toMs(value);
  if (!at) return '';
  const elapsed = Math.max(0, Date.now() - at);
  if (elapsed < 60_000) return 'now';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h`;
  if (elapsed < 604_800_000) return `${Math.floor(elapsed / 86_400_000)}d`;
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

// One conversation in the inbox. A tap opens it at once; holding it (or a right-click, or the •••
// that shows on hover with a mouse) opens its actions instead.
const InboxThreadRow = React.memo(function InboxThreadRow({ thread, online, unread, pinned, muted, typing, onOpen, onActions }) {
  const pressRef = useRef(null);
  const longPressedRef = useRef(false);
  useEffect(() => () => window.clearTimeout(pressRef.current?.timer), []);

  const cancelPress = () => {
    if (pressRef.current) window.clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  };
  const openActions = () => {
    cancelPress();
    onActions(thread.partnerId);
  };
  const startPress = (event) => {
    longPressedRef.current = false;
    cancelPress();
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pressRef.current = {
      x: event.clientX,
      y: event.clientY,
      timer: window.setTimeout(() => {
        pressRef.current = null;
        longPressedRef.current = true;
        onActions(thread.partnerId);
      }, LONG_PRESS_MS)
    };
  };
  // Scrolling the list is not a hold.
  const movePress = (event) => {
    const press = pressRef.current;
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > LONG_PRESS_SLOP_PX) cancelPress();
  };
  const profile = thread.profile;
  const handle = profileLabel(profile);

  return (
    <div data-chat-row={thread.partnerId} className="group flex items-center transition-colors hover:bg-white/5">
      <button
        type="button"
        onClick={(event) => {
          // The click that ends a hold must not also open the chat.
          if (longPressedRef.current) {
            longPressedRef.current = false;
            event.preventDefault();
            return;
          }
          onOpen(thread.partnerId);
        }}
        onPointerDown={startPress}
        onPointerMove={movePress}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onPointerLeave={cancelPress}
        onContextMenu={(event) => {
          event.preventDefault();
          // A hold on Android fires this too, after the actions are already open.
          if (!longPressedRef.current) openActions();
        }}
        className="flex min-w-0 flex-1 select-none items-center gap-3 py-2.5 pl-4 pr-3 text-left transition-colors active:bg-white/[0.04] [-webkit-touch-callout:none]"
      >
        <span className="relative h-[52px] w-[52px] shrink-0">
          <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-cp-raised text-base font-semibold">
            {profile?.avatar_url ? <img src={profile.avatar_url} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" /> : profile?.username?.slice(0, 1).toUpperCase()}
          </span>
          {online && <i className="absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full border-[2.5px] border-cp-bg bg-emerald-500" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] ${unread ? 'font-bold text-cp-ink' : 'font-semibold text-cp-ink-2'}`}>{handle}</span>
          <span className="flex min-w-0 items-center gap-1 text-[13px]">
            {typing
              ? <span data-row-typing="true" className="cp-typing-text min-w-0 truncate font-medium text-cp-link-soft">typing…</span>
              : <span className={`min-w-0 truncate ${unread ? 'font-semibold text-cp-ink' : 'text-cp-sub'}`}>{thread.shared_post_id && !thread.media_url ? 'Shared a post' : storyPreview(thread, thread.sender_id !== thread.partnerId) || richSnippet(thread)}</span>}
            {!typing && inboxTime(thread.created_at) && <span data-row-time="" className="shrink-0 tabular-nums text-cp-faint">· {inboxTime(thread.created_at)}</span>}
          </span>
        </span>
        {(muted || pinned) && (
          <span className="flex shrink-0 items-center gap-1.5 text-zinc-500">
            {muted && <BellOff size={14} strokeWidth={2} role="img" aria-label="Muted" data-row-badge="muted" />}
            {pinned && <Pin size={14} strokeWidth={2} role="img" aria-label="Pinned" data-row-badge="pinned" className="rotate-45" />}
          </span>
        )}
        {unread && <span aria-label="Unread" data-row-badge="unread" className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#2563EB]" />}
      </button>
      <button
        type="button"
        aria-label={`Chat options for ${handle}`}
        aria-haspopup="dialog"
        onClick={openActions}
        className="mr-2 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 opacity-0 transition-opacity hover:bg-white/10 hover:text-white focus-visible:opacity-100 group-hover:opacity-100 pointer-fine:flex cp-hit"
      >
        <MoreHorizontal size={18} />
      </button>
    </div>
  );
});

// A conversation's actions in a bottom sheet with the person at the top: from holding a chat in
// the inbox, and (straight to the confirmation) for Block and Delete chat in the open chat's menu.
function ChatActionsSheet({
  profile, view, busy, pinned, muted, unread, onView, onTogglePin, onToggleMute, onToggleUnread, onDelete, onBlock, onClose
}) {
  // Whether the press now ending started inside the sheet: the release that ends the hold which
  // opened it lands on the backdrop and must not close it again.
  const pressedInsideRef = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const ignoreStrayClick = (event) => {
    const pressedInside = pressedInsideRef.current;
    pressedInsideRef.current = false;
    if (event.detail === 0 || pressedInside) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const handle = profileLabel(profile);
  const title = view === 'delete' ? `Delete chat with ${handle}?` : view === 'block' ? `Block ${handle}?` : handle;
  const action = (label, Icon, onSelect, { danger = false } = {}) => (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      className={`flex w-full items-center gap-3.5 px-5 py-3.5 text-left text-[15px] transition-colors hover:bg-white/[0.05] active:bg-white/10 ${danger ? 'font-semibold text-rose-400' : 'text-zinc-100'}`}
    >
      <Icon size={20} strokeWidth={1.9} aria-hidden className={danger ? 'text-rose-400' : 'text-zinc-300'} />
      <span>{label}</span>
    </button>
  );

  return createPortal(
    <div
      className={`${APP_FRAME} z-[150] flex items-end justify-center`}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDownCapture={() => { pressedInsideRef.current = true; }}
      onClickCapture={ignoreStrayClick}
    >
      <div data-sheet-backdrop="true" className="cp-fade-in absolute inset-0 bg-black/60" onClick={() => { if (!busy) onClose(); }} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-chat-actions={view}
        className="cp-sheet-up relative box-border max-h-[min(82dvh,82%)] w-full overflow-y-auto overflow-x-hidden overscroll-contain rounded-t-[20px] border border-white/[0.08] bg-cp-card text-cp-ink shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-white/20" />
        {view === 'menu' ? (
          <>
            <header className="flex items-center gap-3 border-b border-white/[0.06] px-5 pb-3.5 pt-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-sm font-semibold">
                {profile?.avatar_url ? <img src={profile.avatar_url} alt="" decoding="async" className="h-full w-full object-cover" /> : (profile?.username || profile?.full_name || '?').slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold">{handle}</span>
                {profile?.full_name && profile?.username && <span className="block truncate text-xs text-zinc-400">{profile.full_name}</span>}
              </span>
            </header>
            <div role="menu" aria-label={`Chat with ${handle}`} className="py-1">
              {action(pinned ? 'Unpin chat' : 'Pin chat', pinned ? PinOff : Pin, onTogglePin)}
              {action(muted ? 'Unmute notifications' : 'Mute notifications', muted ? Bell : BellOff, onToggleMute)}
              {action(unread ? 'Mark as read' : 'Mark as unread', unread ? CheckCheck : CircleDot, onToggleUnread)}
              {action('Block', Ban, () => onView('block'))}
              {action('Delete chat', Trash2, () => onView('delete'), { danger: true })}
            </div>
          </>
        ) : (
          <div className="px-5 pt-3">
            <h2 className="m-0 break-words text-lg font-bold leading-snug tracking-[-0.02em]">{title}</h2>
            {view === 'delete' ? (
              <div className="space-y-4 pb-2 pt-2">
                <p className="text-sm leading-relaxed text-cp-ink-3">This clears the conversation from your inbox.</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={onClose} className={`${ui.secondary} h-11 text-sm`}>Cancel</button>
                  <button type="button" onClick={onDelete} className={`${ui.danger} h-11 text-sm`}><Trash2 size={16} aria-hidden />Delete chat</button>
                </div>
              </div>
            ) : (
              <BlockConfirm busy={busy} onCancel={onClose} onConfirm={onBlock} unblockFrom="their profile or Settings and privacy → Mute and block" />
            )}
          </div>
        )}
      </section>
    </div>,
    document.body
  );
}

export default function MessagesSection({
  currentUser,
  supabase,
  initialRecipientId = '',
  initialGroupId = '',
  initialGroupKey = 0,
  initialRecipientKey = 0,
  sharedPostId = '',
  onSharedPostConsumed = () => {},
  refreshToken = 0,
  onToast = null,
  onThreadOpenChange = null,
  onOpenProfile = null,
  // Opens a trip from a trip card in a group chat.
  onOpenTrip = null,
  // 'user:<id>' or 'group:<id>' of the open chat, '' for the inbox. The app uses it to read the chat
  // and to hold back alerts for it.
  onActiveChatChange = null,
  // Unread messages per chat key, counted by the app (see useChatAlerts). Null: use read_at alone.
  unreadByChat = null,
  // Your read receipts setting if the app already knows it (true/false), else null.
  initialReadReceipts = null,
  // Settings → Chat and messages → Typing indicator.
  typingIndicator = true,
  // Pinned, muted, marked-unread and deleted chats (see useChatInboxPrefs).
  chatInbox = null,
  // Marks a chat's new messages read (the app's unread counts).
  onMarkChatRead = null,
  // Your saved profile row after a change here (blocking someone).
  onPrivacyUpdated = null
}) {
  const [threads, setThreads] = useState([]);
  const [requests, setRequests] = useState([]);
  const [groups, setGroups] = useState([]);
  const [messages, setMessages] = useState([]);
  const storyThumbs = useStoryThumbs(supabase, messages);
  const [profiles, setProfiles] = useState([]);
  const [onlinePals, setOnlinePals] = useState([]);
  // Who a status change can show as online: followed people from the last inbox load. A heartbeat
  // then updates the row from its own payload instead of reloading the inbox.
  const presencePoolRef = useRef({ enabled: false, byId: new Map() });
  const [activeNotes, setActiveNotes] = useState([]);
  const [activeUserId, setActiveUserId] = useState(initialRecipientId);
  const [activeGroupId, setActiveGroupId] = useState('');
  const [search, setSearch] = useState('');
  const [profileResults, setProfileResults] = useState([]);
  // Who you follow and who follows you (accepted), for message requests and group suggestions.
  const [relations, setRelations] = useState({ following: [], followers: [] });
  // Requests accepted on this device and not yet in the saved list (see acceptRequest).
  const acceptedRef = useRef(new Set());
  // Trip companions (same trip, as host or member) count as connections for Message requests. Read at
  // most every few minutes; a failed read just counts nobody.
  const companionsRef = useRef({ userId: '', at: 0, ids: new Set() });
  const [draft, setDraft] = useState('');
  const [tab, setTab] = useState('Primary');
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [blockedIds, setBlockedIds] = useState([]);
  // Read receipts: true or false once your settings are known, null until then. While unknown no
  // read mark is sent (a chat opened straight from a notification would otherwise send one before
  // the setting has loaded); they are held and sent once it turns out receipts are on.
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(initialReadReceipts);
  // Read receipts switched in Settings while Messages is open apply at once.
  const [receiptsProp, setReceiptsProp] = useState(initialReadReceipts);
  if (receiptsProp !== initialReadReceipts) {
    setReceiptsProp(initialReadReceipts);
    if (initialReadReceipts !== null) setReadReceiptsEnabled(initialReadReceipts);
  }
  const pendingReadIdsRef = useRef(new Set());
  const [showActivityStatus, setShowActivityStatus] = useState(true);
  const [vanishMode, setVanishMode] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  // The held message whose actions are open: { id, anchor } (anchor is its bubble on screen).
  const [actionMenu, setActionMenu] = useState(null);
  const [threadMenuOpen, setThreadMenuOpen] = useState(false);
  // The conversation whose actions sheet is open: { partnerId, view: 'menu' | 'delete' | 'block' }.
  const [chatSheet, setChatSheet] = useState(null);
  const [chatSheetBusy, setChatSheetBusy] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState('');
  // In-chat search: null when closed, else the typed text; the index counts back from the newest match.
  const [chatSearch, setChatSearch] = useState(null);
  const [chatSearchIndex, setChatSearchIndex] = useState(0);
  const [replyMessage, setReplyMessage] = useState(null);
  const [editingMessageId, setEditingMessageId] = useState('');
  const [editDraft, setEditDraft] = useState('');
  const [groupComposerOpen, setGroupComposerOpen] = useState(false);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  // Chat info for a one-to-one chat (DirectChatInfo).
  const [directInfoOpen, setDirectInfoOpen] = useState(false);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [mediaFile, setMediaFile] = useState(null);
  const [recording, setRecording] = useState(false);
  const [pendingCall, setPendingCall] = useState(null);
  const [activeCall, setActiveCall] = useState(null);
  const [callError, setCallError] = useState('');
  const [micMuted, setMicMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [watchOpen, setWatchOpen] = useState(false);
  const [watchItems, setWatchItems] = useState([]);
  const [watchItem, setWatchItem] = useState(null);
  const [watchSearch, setWatchSearch] = useState('');
  // The + sheet in group chats and what it opened: 'attach' | 'poll' | 'location' | 'trip'.
  const [richSheet, setRichSheet] = useState(null);
  const [richBusy, setRichBusy] = useState(false);
  const [votingId, setVotingId] = useState('');
  const [lightbox, setLightbox] = useState(null);
  // The open 1-on-1 chat: may you send (false only for a block or "No one") and does it land in Requests.
  const [threadStatus, setThreadStatus] = useState({ userId: '', status: 'idle', canMessage: true, reason: null, isRequest: false });
  // The exact Supabase error behind the last failed send/open, shown above the composer.
  const [sendFailure, setSendFailure] = useState(null);
  // Set when the inbox could not load at all, so an empty list is not mistaken for "no messages".
  const [inboxError, setInboxError] = useState('');
  // Set while nothing has loaded yet and quiet retries are still waiting for the connection.
  const [inboxWaiting, setInboxWaiting] = useState(false);

  const scrollRef = useRef(null);
  const messageListRef = useRef(null);
  const composerInputRef = useRef(null);
  const highlightTimerRef = useRef(null);
  const hiddenIdsRef = useRef(new Set());
  const onThreadOpenChangeRef = useRef(onThreadOpenChange);
  const backActionRef = useRef(null);
  const groupInfoBackRef = useRef(null);
  const directInfoBackRef = useRef(null);
  const composerRef = useRef(null);
  const recorderRef = useRef(null);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const watchVideoRef = useRef(null);
  const rtcInboxRef = useRef(null);
  const pendingIceRef = useRef([]);
  // Only the newest conversation load may update the screen (switching chats discards older ones).
  const conversationRequestRef = useRef(0);
  const loadedChatRef = useRef('');
  // The chat on screen now, so a send that finishes after you switch chats doesn't touch the new one.
  const openChatRef = useRef('');
  const activeCallRef = useRef(null);
  const refreshTokenRef = useRef(refreshToken);
  const initialRecipientRef = useRef(initialRecipientId);
  const initialRecipientKeyRef = useRef(initialRecipientKey);
  const onToastRef = useRef(onToast);
  const initialGroupKeyRef = useRef(0);
  const remoteWatchControlRef = useRef(false);
  // Latest values for catch-up fetches, which must not restart the live subscriptions.
  const messagesRef = useRef([]);
  const blockedIdsRef = useRef([]);
  const readReceiptsRef = useRef(initialReadReceipts);
  const typingIndicatorRef = useRef(typingIndicator);
  // Quiet retries for a failed inbox load (see loadInbox), and whether it has loaded at least once.
  const loadInboxRef = useRef(null);
  const [inboxRetry] = useState(createRetryPacer);
  const inboxLoadedRef = useRef(false);
  // The "could not load this conversation" text, cleared once a quiet catch-up gets through.
  const conversationLoadErrorRef = useRef('');
  const userId = currentUser?.id || '';
  // Messages you deleted for yourself and your pins, kept on this device for this account.
  const [chatPrefs, setChatPrefs] = useState(() => loadChatPrefs(userId));
  if (chatPrefs.userId !== userId) setChatPrefs(loadChatPrefs(userId));
  const hiddenIds = useMemo(() => new Set(chatPrefs.hidden), [chatPrefs.hidden]);
  // Settings → Chat and messages → Clear hidden and deleted chats brings them back.
  useEffect(() => {
    const reload = () => setChatPrefs(loadChatPrefs(userId));
    window.addEventListener('caspian:chat-local-reset', reload);
    return () => window.removeEventListener('caspian:chat-local-reset', reload);
  }, [userId]);
  useEffect(() => { typingIndicatorRef.current = typingIndicator; }, [typingIndicator]);
  const inbox = chatInbox || NO_INBOX;

  useEffect(() => { onToastRef.current = onToast; });
  useEffect(() => { onThreadOpenChangeRef.current = onThreadOpenChange; });
  const onActiveChatChangeRef = useRef(onActiveChatChange);
  useEffect(() => { onActiveChatChangeRef.current = onActiveChatChange; });
  useEffect(() => {
    messagesRef.current = messages;
    blockedIdsRef.current = blockedIds;
    readReceiptsRef.current = readReceiptsEnabled;
    hiddenIdsRef.current = hiddenIds;
  });
  // Errors show inline and as a toast, so a failed load or send is never silent.
  const reportError = useCallback((message) => {
    setError(message);
    if (typeof onToastRef.current === 'function') onToastRef.current(message, 'err');
  }, []);

  const activeProfile = profiles.find((profile) => profile.id === activeUserId) || null;
  const activeGroup = groups.find((group) => group.id === activeGroupId) || null;
  const isGroupChat = Boolean(activeGroupId);
  const activeConversationKey = activeGroupId || [userId, activeUserId].sort().join('-');
  const isOnlineVisible = showActivityStatus && onlinePals.some((profile) => profile.id === activeUserId);
  const activeThread = !activeGroupId && threadStatus.userId === activeUserId ? threadStatus : null;
  const sendBlocked = Boolean(activeThread && activeThread.canMessage === false);
  const activeChatKey = activeGroupId ? `group:${activeGroupId}` : `user:${activeUserId}`;
  // The open chat's wallpaper and bubble colour (this device only; see chatWallpaper.js).
  const { active: chatWallpaper, url: chatWallpaperUrl, theme: chatTheme } = useChatWallpaper(userId, activeUserId || activeGroupId ? activeChatKey : '');
  // Its pinned messages, shared with everyone in it (see chatPins.js).
  const chatPins = useChatPins(supabase, userId, activeUserId || activeGroupId ? activeChatKey : '');
  const setSharedPin = chatPins.setPin;
  const chatFailure = sendFailure?.chatKey === activeChatKey ? sendFailure : null;

  // Loads the inbox. mode:
  // - 'initial': the first load when Messages opens; shows loading rows.
  // - 'explicit': the person tapped Try again; if it fails, they are told (inline and as a toast).
  // - 'background' (everything else: waking up, reconnecting, live updates, after sending): no
  //   loading rows and no error. A failure is retried quietly once the network or the sign-in
  //   settles, and whatever is already on screen stays.
  const loadInbox = useCallback(async ({ mode = 'background' } = {}) => {
    if (!userId) {
      setThreads([]);
      setRequests([]);
      setGroups([]);
      setProfiles([]);
      setLoading(false);
      return;
    }

    if (mode !== 'background') setLoading(true);
    if (mode === 'explicit') {
      setError('');
      setInboxError('');
    }
    const startedAt = Date.now();
    try {
      if (!(await readyToLoad(supabase))) throw notReadyError();
      const companionsPromise = loadCompanionIds(supabase, userId, companionsRef);
      const [messageResult, membershipResult, profileResult, followResult, ownResult, followerResult] = await Promise.all([
        selectDirectMessages((columns) => supabase.from('direct_messages')
          .select(columns)
          .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
          .order('created_at', { ascending: false }).limit(800), INBOX_DM_COLUMNS, 'message_type,metadata'),
        supabase.from('group_members').select('group_id,user_id,role').eq('user_id', userId),
        supabase.from('profiles')
          .select('id,username,full_name,avatar_url,profile_note,note_expires_at,privacy_settings,blocked_users,muted_users')
          .neq('id', userId).limit(500),
        supabase.from('follows').select('following_id,status').eq('follower_id', userId),
        supabase.from('profiles').select('username,privacy_settings,blocked_users,muted_users,hidden_words')
          .eq('id', userId).maybeSingle(),
        supabase.from('follows').select('follower_id,status').eq('following_id', userId)
      ]);
      // Only the messages query is essential; anything else that fails just shows less.
      if (messageResult.error) throw messageResult.error;
      inboxRetry.succeeded();
      inboxLoadedRef.current = true;
      setInboxError('');
      setInboxWaiting(false);
      [['group memberships', membershipResult], ['profiles', profileResult], ['follows', followResult], ['your settings', ownResult], ['followers', followerResult]]
        .forEach(([label, result]) => { if (result.error) console.error(`Messages inbox: ${label} could not load:`, formatSupabaseError(result.error)); });

      const own = ownResult.data || {};
      const hidden = new Set(own.blocked_users || []);
      const hiddenWords = (own.hidden_words || []).map((word) => String(word).trim().toLowerCase()).filter(Boolean);
      const containsHiddenWord = (body) => hiddenWords.some((word) => String(body || '').toLowerCase().includes(word));
      // Only from a successful read: a failed one must not switch receipts on.
      if (!ownResult.error && ownResult.data) setReadReceiptsEnabled(own.privacy_settings?.read_receipts !== false);
      setShowActivityStatus(own.privacy_settings?.show_activity_status !== false);
      if (!ownResult.error && ownResult.data) typingIndicatorRef.current = own.privacy_settings?.typing_indicator !== false;
      // Keep the same array when nothing changed: a new one would re-create loadConversation,
      // whose effects reload the chat, which reloads the inbox -- an endless refetch loop.
      setBlockedIds((previous) => (
        previous.length === hidden.size && previous.every((id) => hidden.has(id)) ? previous : [...hidden]
      ));

      // The general list is capped at 500, so conversation partners outside it are loaded by id.
      const listedIds = new Set((profileResult.data || []).map((profile) => profile.id));
      // People you follow and your followers too, for the new-group suggestions.
      const partnerIds = [...new Set([
        ...(messageResult.data || []).map((message) => (message.sender_id === userId ? message.recipient_id : message.sender_id)),
        ...(followResult.data || []).filter((follow) => follow.status === 'accepted').map((follow) => follow.following_id),
        ...(followerResult.data || []).filter((follow) => follow.status === 'accepted').map((follow) => follow.follower_id)
      ])].filter((id) => id && !listedIds.has(id));
      let partnerRows = [];
      if (partnerIds.length) {
        const partnerResult = await supabase.from('profiles')
          .select('id,username,full_name,avatar_url,profile_note,note_expires_at,privacy_settings,blocked_users,muted_users')
          .in('id', partnerIds.slice(0, 300));
        if (partnerResult.error) console.error('Messages inbox: partner profiles could not load:', formatSupabaseError(partnerResult.error));
        partnerRows = partnerResult.data || [];
      }
      const isVisibleProfile = (profile) => !hidden.has(profile.id) && !(profile.blocked_users || []).includes(userId);
      const fetchedProfiles = [...(profileResult.data || []), ...partnerRows];
      const blockedMe = new Set(fetchedProfiles.filter((profile) => (profile.blocked_users || []).includes(userId)).map((profile) => profile.id));
      const allProfiles = fetchedProfiles.filter(isVisibleProfile);
      // Keep a chat target added by get_or_create_dm_thread before any message exists.
      setProfiles((previous) => {
        const byId = new Map(allProfiles.map((profile) => [profile.id, profile]));
        previous.forEach((profile) => { if (!byId.has(profile.id) && isVisibleProfile(profile)) byId.set(profile.id, profile); });
        return [...byId.values()];
      });
      const profileMap = new Map(allProfiles.map((profile) => [profile.id, profile]));
      const follows = new Set((followResult.data || [])
        .filter((follow) => follow.status === 'accepted')
        .map((follow) => follow.following_id));
      const followers = new Set((followerResult.data || [])
        .filter((follow) => follow.status === 'accepted')
        .map((follow) => follow.follower_id));
      setRelations({ following: [...follows], followers: [...followers] });
      const latestByUser = new Map();
      const incomingRequestsByUser = new Map();
      // Anyone you have written to is a conversation, not a request.
      const wroteTo = new Set((messageResult.data || []).filter((message) => message.sender_id === userId).map((message) => message.recipient_id));
      // Message requests: chats from people you don't follow, who don't follow you, whom you haven't
      // written to or accepted. If the follow lists couldn't load, only chats the sender's app marked
      // as requests go there, so a bad connection never moves friends out of Primary.
      const accepted = new Set([...(Array.isArray(own.privacy_settings?.accepted_requests) ? own.privacy_settings.accepted_requests : []), ...acceptedRef.current]);
      const relationsKnown = !followResult.error && !followerResult.error;
      const companions = await companionsPromise;
      const isRequestFrom = (message) => !follows.has(message.sender_id) && !followers.has(message.sender_id)
        && !companions.has(message.sender_id)
        && !wroteTo.has(message.sender_id) && !accepted.has(message.sender_id)
        && (message.is_request || relationsKnown);
      for (const message of messageResult.data || []) {
        // "Delete for you" hides a message from previews too; the next one stands in.
        if (hiddenIdsRef.current.has(message.id)) continue;
        const partnerId = message.sender_id === userId ? message.recipient_id : message.sender_id;
        // Hidden only across a block; a profile that can't be read still shows its messages.
        if (!partnerId || hidden.has(partnerId) || blockedMe.has(partnerId)) continue;
        if (!profileMap.has(partnerId)) profileMap.set(partnerId, { id: partnerId, username: '', full_name: 'Traveller', avatar_url: '', unreadable: true });
        if (message.recipient_id === userId && isRequestFrom(message)) {
          if (containsHiddenWord(message.body)) continue;
          if (!incomingRequestsByUser.has(partnerId)) incomingRequestsByUser.set(partnerId, { ...message, partnerId });
          continue;
        }
        if (!latestByUser.has(partnerId)) latestByUser.set(partnerId, { ...message, partnerId });
      }
      // People whose profile can't be read are usually deactivated or deleting their account.
      const unreadableIds = [...profileMap.values()].filter((profile) => profile.unreadable).map((profile) => profile.id);
      if (unreadableIds.length) {
        const { data: states, error: statesError } = await supabase.rpc('caspian_account_states', { p_ids: unreadableIds });
        if (!statesError) (states || []).forEach((row) => {
          const stub = profileMap.get(row.id);
          if (stub) profileMap.set(row.id, { ...stub, full_name: placeholderFor(row.account_status), account_state: row.account_status });
        });
      }
      setThreads([...latestByUser.values()].map((message) => ({
        ...message,
        profile: profileMap.get(message.partnerId),
        unread: message.recipient_id === userId && !message.read_at
      })));
      setRequests([...incomingRequestsByUser.values()].map((message) => ({
        ...message,
        profile: profileMap.get(message.partnerId)
      })));

      const memberships = membershipResult.data || [];
      const groupIds = memberships.map((membership) => membership.group_id);
      try {
        if (groupIds.length) {
          const [groupResult, allMemberResult] = await Promise.all([
            selectGroupChats(supabase, groupIds),
            supabase.from('group_members').select('group_id,user_id,role').in('group_id', groupIds)
          ]);
          if (groupResult.error || allMemberResult.error) throw groupResult.error || allMemberResult.error;
          const memberRows = allMemberResult.data || [];
          const { data: memberProfiles, error: memberProfileError } = memberRows.length
            ? await supabase.from('profiles')
              .select('id,username,full_name,avatar_url').in('id', [...new Set(memberRows.map((row) => row.user_id))])
            : { data: [], error: null };
          if (memberProfileError) throw memberProfileError;
          const memberProfileMap = new Map((memberProfiles || []).map((profile) => [profile.id, profile]));
          const latestGroupMessages = await Promise.all((groupResult.data || []).map(async (group) => {
            const { data, error: latestError } = await supabase.from('group_messages')
              .select('id,group_id,sender_id,body,message_type,created_at')
              .eq('group_id', group.id).order('created_at', { ascending: false }).limit(1);
            if (latestError) throw latestError;
            return {
              ...group,
              lastMessage: data?.[0] || null,
              members: memberRows.filter((member) => member.group_id === group.id)
                .map((member) => ({ ...member, profile: memberProfileMap.get(member.user_id) }))
            };
          }));
          setGroups(latestGroupMessages.sort((first, second) => (
            new Date(second.lastMessage?.created_at || second.created_at)
            - new Date(first.lastMessage?.created_at || first.created_at)
          )));
        } else {
          setGroups([]);
        }
      } catch (groupError) {
        console.error('Messages inbox: group chats could not load:', formatSupabaseError(groupError));
      }

      try {
        if (own.privacy_settings?.show_activity_status !== false && follows.size) {
          const followedIds = [...follows];
          const [presenceResult, notesResult] = await Promise.all([
            supabase.from('user_activity_status').select('user_id,updated_at')
              .in('user_id', followedIds).eq('is_online', true),
            supabase.from('profiles')
              .select('id,username,full_name,avatar_url,profile_note,note_expires_at')
              .in('id', followedIds).not('profile_note', 'is', null)
              .gt('note_expires_at', new Date().toISOString())
          ]);
          if (presenceResult.error || notesResult.error) throw presenceResult.error || notesResult.error;
          const onlineIds = new Set((presenceResult.data || []).map((row) => row.user_id));
          presencePoolRef.current = { enabled: true, byId: new Map(allProfiles.filter((profile) => follows.has(profile.id)).map((profile) => [profile.id, profile])) };
          setOnlinePals(allProfiles.filter((profile) => onlineIds.has(profile.id)));
          setActiveNotes(notesResult.data || []);
        } else {
          presencePoolRef.current = { enabled: false, byId: new Map() };
          setOnlinePals([]);
          setActiveNotes([]);
        }
      } catch (presenceError) {
        console.error('Messages inbox: activity status could not load:', formatSupabaseError(presenceError));
      }
    } catch (loadError) {
      if (mode === 'explicit') {
        console.error('Messages inbox load error:', formatSupabaseError(loadError));
        const text = userError('Could not load messages.', loadError.notReady ? OFFLINE_REASON : loadError);
        setInboxError(text);
        setInboxWaiting(false);
        setLoading(false);
        reportError(text);
      } else {
        console.warn('Messages inbox load failed, retrying quietly:', formatSupabaseError(loadError));
        // Nothing on screen yet: once it's clearly taking a while, say it is still connecting
        // instead of showing loading rows.
        if (!inboxLoadedRef.current && showWaiting(inboxRetry, startedAt)) {
          setInboxWaiting(true);
          setLoading(false);
        }
      }
      inboxRetry.failed(() => { void loadInboxRef.current?.(); });
      return;
    }
    setLoading(false);
  }, [inboxRetry, reportError, supabase, userId]);

  useEffect(() => {
    loadInboxRef.current = loadInbox;
  }, [loadInbox]);
  useEffect(() => () => inboxRetry.cancel(), [inboxRetry]);

  // Marks messages sent to you as read (best-effort) and shows it on screen.
  const markConversationRead = useCallback(async (ids) => {
    if (!ids.length) return;
    if (readReceiptsRef.current === null) {
      ids.forEach((id) => pendingReadIdsRef.current.add(id));
      return;
    }
    if (readReceiptsRef.current === false) return;
    const readAt = new Date().toISOString();
    const { error: readError } = await supabase.from('direct_messages')
      .update({ read_at: readAt }).eq('recipient_id', userId).in('id', ids);
    if (readError) {
      console.error('Read receipt update error:', formatSupabaseError(readError));
      return;
    }
    setMessages((previous) => previous.map((message) => (
      ids.includes(message.id) ? { ...message, read_at: readAt } : message
    )));
  }, [supabase, userId]);
  // The setting just loaded: send the held read marks, or drop them if receipts are off.
  useEffect(() => {
    if (readReceiptsEnabled === null || !pendingReadIdsRef.current.size) return;
    const ids = [...pendingReadIdsRef.current];
    pendingReadIdsRef.current.clear();
    // oxlint-disable-next-line react/set-state-in-effect -- state only changes after the update is saved.
    if (readReceiptsEnabled) void markConversationRead(ids);
  }, [markConversationRead, readReceiptsEnabled]);

  // Opening a chat shows a skeleton; refreshing an open chat never does, and merges by id so
  // just-sent or just-received messages never vanish or jump (see dmApi.mergeFetchedMessages).
  const loadConversation = useCallback(async (partnerId, groupId = '') => {
    if (!userId || (!partnerId && !groupId)) return;
    const requestId = conversationRequestRef.current + 1;
    conversationRequestRef.current = requestId;
    const chatKey = groupId ? `group:${groupId}` : `user:${partnerId}`;
    // Opening a chat is something the person did, so a failure is shown. Reloading the chat that is
    // already open stays quiet: the regular catch-up keeps trying.
    const opening = loadedChatRef.current !== chatKey;
    if (opening) {
      loadedChatRef.current = chatKey;
      setMessages([]);
      setLoadingMessages(true);
    }
    const isCurrent = () => conversationRequestRef.current === requestId;
    setError('');
    conversationLoadErrorRef.current = '';
    try {
      if (groupId) {
        const { data, error: queryError } = await selectGroupMessages((columns) => supabase.from('group_messages')
          .select(columns)
          .eq('group_id', groupId).order('created_at', { ascending: true }).limit(500));
        if (!isCurrent()) return;
        if (queryError) throw queryError;
        const rows = (data || []).filter((message) => !blockedIds.includes(message.sender_id));
        setMessages((previous) => mergeFetchedMessages(previous, rows));
      } else {
        const { data, error: queryError } = await selectDirectMessages((columns) => supabase.from('direct_messages')
          .select(columns)
          .or(`and(sender_id.eq.${userId},recipient_id.eq.${partnerId}),and(sender_id.eq.${partnerId},recipient_id.eq.${userId})`)
          .order('created_at', { ascending: true }).limit(500));
        if (!isCurrent()) return;
        if (queryError) throw queryError;
        const rows = data || [];
        setMessages((previous) => mergeFetchedMessages(previous, rows));
        if (readReceiptsEnabled !== false) {
          await markConversationRead(rows.filter((message) => message.recipient_id === userId && !message.read_at).map((message) => message.id));
        }
      }
      void loadInbox();
    } catch (loadError) {
      // Keep anything already on screen (including just-sent messages).
      if (opening && isCurrent()) {
        console.error('Conversation load error:', formatSupabaseError(loadError));
        const text = userError('Could not load this conversation.', loadError);
        conversationLoadErrorRef.current = text;
        reportError(text);
      } else {
        console.warn('Conversation reload failed, catch-up will retry:', formatSupabaseError(loadError));
      }
    } finally {
      if (isCurrent()) setLoadingMessages(false);
    }
  }, [blockedIds, loadInbox, markConversationRead, readReceiptsEnabled, reportError, supabase, userId]);

  // Fetches what live updates missed (the moment a chat opens, a reconnect, the app coming back
  // from the background, every few seconds while the chat is on screen, or live updates not
  // arriving at all) and merges it by id: new messages, and for the newest ones on screen any vote,
  // reaction, edit, seen or delete. It never reorders what is on screen, never shows loading, and
  // only re-renders on change.
  const catchUpBusyRef = useRef(0);
  const catchUpConversation = useCallback(async (partnerId, groupId = '') => {
    if (!userId || (!partnerId && !groupId)) return;
    const chatKey = groupId ? `group:${groupId}` : `user:${partnerId}`;
    if (openChatRef.current !== chatKey || loadedChatRef.current !== chatKey) return;
    // One check at a time. One stuck for over 10 s (a request lost while the phone slept) no longer
    // holds up the next.
    const startedAt = Date.now();
    if (catchUpBusyRef.current && startedAt - catchUpBusyRef.current < 10000) return;
    catchUpBusyRef.current = startedAt;
    const table = groupId ? 'group_messages' : 'direct_messages';
    const selectMessages = groupId ? selectGroupMessages : selectDirectMessages;
    const since = catchUpSince(messagesRef.current);
    const recentIds = recentSavedIds(messagesRef.current, RECENT_SYNC_COUNT);
    const freshColumns = groupId ? GROUP_FRESH_FIELDS : dmRichColumns ? `${DM_FRESH_FIELDS},poll_votes` : DM_FRESH_FIELDS;
    const build = (columns) => {
      let query = groupId
        ? supabase.from('group_messages').select(columns).eq('group_id', groupId)
        : supabase.from('direct_messages').select(columns)
          .or(`and(sender_id.eq.${userId},recipient_id.eq.${partnerId}),and(sender_id.eq.${partnerId},recipient_id.eq.${userId})`);
      if (since) query = query.gte('created_at', since);
      return query.order('created_at', { ascending: true }).limit(500);
    };
    let result;
    let fresh = { data: null, error: null };
    try {
      [result, fresh] = await Promise.all([
        selectMessages(build),
        recentIds.length ? supabase.from(table).select(freshColumns).in('id', recentIds) : fresh
      ]);
    } catch (catchUpError) {
      result = { data: null, error: catchUpError };
    } finally {
      if (catchUpBusyRef.current === startedAt) catchUpBusyRef.current = 0;
    }
    if (result.error) {
      console.warn('Message catch-up failed (will retry):', formatSupabaseError(result.error));
      return;
    }
    if (openChatRef.current !== chatKey) return;
    // Got through: an earlier "could not load this conversation" no longer applies.
    if (conversationLoadErrorRef.current) {
      const stale = conversationLoadErrorRef.current;
      conversationLoadErrorRef.current = '';
      setError((current) => (current === stale ? '' : current));
    }
    const rows = (result.data || []).filter((row) => !groupId || !blockedIdsRef.current.includes(row.sender_id));
    // The newest messages on screen: votes, reactions, edits and seen are fetched again in full
    // where they differ; ones gone from the server are taken off screen. (Rows the fetch above
    // brought are already up to date.)
    if (fresh?.error) console.warn('Message check failed (will retry):', formatSupabaseError(fresh.error));
    else if (recentIds.length && fresh?.data) {
      const fetchedIds = new Set(rows.map((row) => row.id));
      const compared = compareFreshFields(messagesRef.current, recentIds, fresh.data, freshColumns);
      const gone = compared.gone.filter((id) => !fetchedIds.has(id));
      const outdated = compared.changed.filter((id) => !fetchedIds.has(id));
      if (gone.length) setMessages((previous) => previous.filter((message) => !gone.includes(message.id)));
      if (outdated.length) {
        void selectMessages((columns) => supabase.from(table).select(columns).in('id', outdated)).then((full) => {
          if (full.error || openChatRef.current !== chatKey) return;
          const updated = (full.data || []).filter((row) => !groupId || !blockedIdsRef.current.includes(row.sender_id));
          setMessages((previous) => upsertMessages(previous, changedMessages(previous, updated)));
        }, (refetchError) => console.warn('Message check failed (will retry):', formatSupabaseError(refetchError)));
      }
    }
    const changed = changedMessages(messagesRef.current, rows);
    if (!changed.length) return;
    const onScreen = new Set(messagesRef.current.map((message) => message.id));
    setMessages((previous) => upsertMessages(previous, changedMessages(previous, rows)));
    if (!groupId && readReceiptsRef.current !== false) {
      const unread = changed.filter((row) => row.recipient_id === userId && !row.read_at).map((row) => row.id);
      if (unread.length) void markConversationRead(unread);
    }
    // Something new arrived that was never pushed live: refresh the inbox previews too.
    if (changed.some((row) => !onScreen.has(row.id))) void loadInbox();
  }, [loadInbox, markConversationRead, supabase, userId]);

  // Anything tied to the chat on screen: open menus, a reply or an edit in progress.
  const resetThreadUi = useCallback(() => {
    setActionMenu(null);
    setThreadMenuOpen(false);
    setGroupInfoOpen(false);
    setDirectInfoOpen(false);
    setWallpaperOpen(false);
    setChatSearch(null);
    setRichSheet(null);
    setLightbox(null);
    setReplyMessage(null);
    setEditingMessageId('');
    setEditDraft('');
  }, []);

  const openDirectChat = useCallback((profileId) => {
    resetThreadUi();
    setActiveGroupId('');
    setActiveUserId(profileId);
    setGroupComposerOpen(false);
    setSearch('');
    setProfileResults([]);
    setDraft('');
    setError('');
  }, [resetThreadUi]);

  const openGroupChat = useCallback((groupId) => {
    resetThreadUi();
    setActiveUserId('');
    setActiveGroupId(groupId);
    setDraft('');
    setError('');
  }, [resetThreadUi]);

  const closeConversation = useCallback(() => {
    resetThreadUi();
    setActiveUserId('');
    setActiveGroupId('');
    setTab('Primary');
  }, [resetThreadUi]);

  // "typing…" for the open chat, over its own broadcast topic (see typingLive.js). What is sent is
  // gated where the draft changes: typing indicators off, a request not yet accepted or a blocked
  // chat send nothing.
  const activeTypingTopic = activeGroupId ? groupTypingTopic(activeGroupId) : dmTypingTopic(userId, activeUserId);
  const { onDraft: typingDraft, stop: stopTyping } = useTypingSender(supabase, activeTypingTopic, {
    user_id: userId,
    username: currentUser?.username || currentUser?.user_metadata?.username || ''
  }, true);

  // `voice` ({ file, waveform }): a finished voice note, sent on its own; what is typed stays in the box.
  const sendMessage = useCallback(async (event, voice = null) => {
    event?.preventDefault();
    const file = voice ? voice.file : mediaFile;
    const body = voice ? 'Voice note' : draft.trim();
    const waveformBars = voice ? voice.waveform || [] : [];
    const postId = voice ? '' : sharedPostId;
    if ((!body && !file) || (sending && !voice) || !userId || (!activeUserId && !activeGroupId)) return;
    if (body.length > 2000) {
      setError('Messages must be 2000 characters or fewer.');
      return;
    }
    setSending(true);
    setError('');
    setSendFailure(null);
    const chatKey = activeGroupId ? `group:${activeGroupId}` : `user:${activeUserId}`;
    const table = activeGroupId ? 'group_messages' : 'direct_messages';
    let optimisticId = '';
    let shownOnScreen = false;
    let mediaUrl = '';
    const bucket = supabase.storage.from(MEDIA_BUCKET);
    let uploadedPath = '';
    const asDocument = Boolean(file) && !isMediaFile(file);
    let documentMeta = null;
    // Shows the message at once (marked "Sending…") and frees the composer. The copy keeps
    // its insert payload so a failed send can be retried with the same id (never twice).
    const showSending = (row) => {
      if (openChatRef.current === chatKey) {
        setMessages((previous) => upsertMessages(previous, [{
          reactions: {}, read_at: null, edited_at: null,
          ...row,
          created_at: new Date().toISOString(),
          localStatus: 'sending',
          localRow: row,
          localTable: table
        }]));
      }
      shownOnScreen = true;
      if (!voice) {
        setDraft('');
        setMediaFile(null);
        setViewOnce(false);
      }
      setReplyMessage(null);
      stopTyping();
    };
    try {
      if (asDocument) {
        // Documents go up as they are (no compression), to the same messages folder.
        const uploaded = await uploadChatDocument(supabase, userId, file);
        uploadedPath = uploaded.path;
        mediaUrl = uploaded.url;
        documentMeta = uploaded.metadata;
      } else if (file) {
        if (file.type.startsWith('video/') && file.size > MAX_VIDEO_BYTES) {
          throw new Error('Choose a video under 25 MB');
        }
        if (!file.type.startsWith('video/') && file.size > MAX_UPLOAD_BYTES) {
          throw new Error('Media files must be 50 MB or smaller.');
        }
        const uploadFile = await prepareMediaForUpload(file);
        uploadedPath = `${userId}/messages/${newMessageId()}-${uploadFile.name.replace(/[^\w.-]/g, '_')}`;
        const { error: uploadError } = await bucket.upload(uploadedPath, uploadFile, {
          contentType: uploadFile.type,
          upsert: false
        });
        if (uploadError) throw uploadError;
        mediaUrl = bucket.getPublicUrl(uploadedPath).data.publicUrl;
      }

      let row;
      if (activeGroupId) {
        optimisticId = newMessageId();
        row = {
          id: optimisticId,
          group_id: activeGroupId,
          sender_id: userId,
          body: body || (asDocument ? documentMeta.name : file ? 'Shared media' : ''),
          message_type: asDocument ? 'file' : file ? 'media' : 'text'
        };
        if (mediaUrl) {
          row.media_url = mediaUrl;
          row.media_type = asDocument ? 'file' : getMediaType(file);
        }
        if (documentMeta) row.metadata = documentMeta;
        if (file?.type.startsWith('audio/') && waveformBars.length) row.waveform = waveformBars;
        if (vanishMode) row.is_vanish = true;
        if (replyMessage?.id) row.reply_to_id = replyMessage.id;
      } else {
        // Use what opening the chat already learned; check now only if it hasn't finished.
        const known = threadStatus.userId === activeUserId && threadStatus.status === 'ready'
          ? threadStatus
          : await openDmThread(supabase, { userId, targetId: activeUserId });
        if (known.canMessage === false) {
          throw dmError(known.reason === 'blocked' ? 'DM_BLOCKED' : 'DM_NO_ONE', dmUnavailableText(known.reason, activeProfile));
        }
        // A reply (they have written in this chat) never lands in Requests.
        const isRequest = Boolean(known.isRequest) && !messages.some((message) => message.sender_id === activeUserId);
        optimisticId = newMessageId();
        row = buildDirectMessageRow({
          id: optimisticId,
          senderId: userId,
          recipientId: activeUserId,
          body: body || (asDocument ? documentMeta.name : file ? 'Shared media' : ''),
          sharedPostId: postId,
          mediaUrl,
          mediaType: asDocument ? 'file' : file ? getMediaType(file) : '',
          waveform: file?.type.startsWith('audio/') && waveformBars.length ? waveformBars : null,
          viewOnce: Boolean(file && viewOnce && !asDocument && !voice),
          messageType: asDocument ? 'file' : '',
          metadata: documentMeta,
          vanish: vanishMode,
          replyToId: replyMessage?.id || '',
          isRequest
        });
      }
      showSending(row);
      if (postId && !activeGroupId) onSharedPostConsumed();
      // insert(...).select().single(): the saved row replaces the on-screen copy by id.
      const { data: saved, error: insertError, dropped } = activeGroupId
        ? await insertGroupMessage(supabase, row)
        : await insertMessageRow(supabase, table, row, { returnRow: true });
      if (insertError) throw insertError;
      if (dropped.length) console.warn(`Message sent without: ${dropped.join(', ')}.`);
      if (openChatRef.current === chatKey) setMessages((previous) => confirmMessage(previous, optimisticId, saved));
      // No refetch (it could be stale); the inbox preview updates in the background.
      void loadInbox();
    } catch (sendError) {
      const failure = describeDmError(sendError);
      console.error('Message send error:', formatSupabaseError(sendError), sendError);
      if (shownOnScreen) {
        // Keep it visible as "Not sent" with Retry; its media stays uploaded for the retry.
        setMessages((previous) => previous.map((message) => (
          message.id === optimisticId ? { ...message, localStatus: 'failed', localError: failure } : message
        )));
      } else if (uploadedPath) {
        const { error: cleanupError } = await bucket.remove([uploadedPath]);
        if (cleanupError) console.error('Message media cleanup error:', cleanupError.message);
      }
      setSendFailure({ chatKey, ...failure });
      // The open chat already shows the failure (red panel + "Not sent" with Retry); toast only if it was left.
      if (openChatRef.current !== chatKey && typeof onToastRef.current === 'function') {
        onToastRef.current(userError(`Message not sent.`, sendError), 'err');
      }
    } finally {
      setSending(false);
    }
  }, [activeGroupId, activeProfile, activeUserId, draft, loadInbox, mediaFile, messages, onSharedPostConsumed, replyMessage, sharedPostId, sending, stopTyping, supabase, threadStatus, userId, vanishMode, viewOnce]);

  // Sends a "Not sent" message again with the same id, so it can never be saved twice.
  const retryMessage = useCallback(async (message) => {
    if (!message?.localRow || message.localStatus === 'sending') return;
    const chatKey = message.localTable === 'group_messages' ? `group:${message.group_id}` : `user:${message.recipient_id}`;
    setSendFailure(null);
    setMessages((previous) => previous.map((item) => (
      item.id === message.id ? { ...item, localStatus: 'sending', localError: null } : item
    )));
    const { data: saved, error: insertError } = await insertMessageRow(supabase, message.localTable, message.localRow, { returnRow: true });
    if (insertError) {
      const failure = describeDmError(insertError);
      console.error('Message retry error:', formatSupabaseError(insertError), insertError);
      setMessages((previous) => previous.map((item) => (
        item.id === message.id ? { ...item, localStatus: 'failed', localError: failure } : item
      )));
      setSendFailure({ chatKey, ...failure });
      if (openChatRef.current !== chatKey && typeof onToastRef.current === 'function') {
        onToastRef.current(userError(`Message not sent.`, insertError), 'err');
      }
      return;
    }
    setMessages((previous) => confirmMessage(previous, message.id, saved));
    void loadInbox();
  }, [loadInbox, supabase]);

  const discardMessage = useCallback((messageId) => {
    setMessages((previous) => previous.filter((item) => item.id !== messageId));
    setSendFailure(null);
  }, []);

  // Accept: the chat moves to Primary at once and stays there on every device (the accepted list
  // in profiles.privacy_settings). Their messages marked as requests are unmarked too.
  const acceptRequest = useCallback(async (request) => {
    const partnerId = request?.partnerId;
    if (!partnerId || !userId) return;
    acceptedRef.current.add(partnerId);
    setRequests((previous) => previous.filter((item) => item.partnerId !== partnerId));
    setThreads((previous) => (previous.some((thread) => thread.partnerId === partnerId)
      ? previous
      : [{ ...request, unread: false }, ...previous].sort((first, second) => toMs(second.created_at) - toMs(first.created_at))));
    setTab('Primary');
    onToastRef.current?.(`You can now chat with ${profileLabel(request.profile)}.`);
    const [flagResult, ownResult] = await Promise.all([
      supabase.from('direct_messages').update({ is_request: false })
        .eq('sender_id', partnerId).eq('recipient_id', userId).eq('is_request', true),
      supabase.from('profiles').select('privacy_settings').eq('id', userId).maybeSingle()
    ]);
    if (flagResult.error) console.error('Accept request: messages could not be unmarked:', formatSupabaseError(flagResult.error));
    if (ownResult.error) {
      console.error('Accept request: settings could not load:', formatSupabaseError(ownResult.error));
      return;
    }
    const settings = ownResult.data?.privacy_settings || {};
    const list = [...new Set([...(Array.isArray(settings.accepted_requests) ? settings.accepted_requests : []), partnerId])].slice(-500);
    const { data: saved, error: saveError } = await supabase.from('profiles')
      .update({ privacy_settings: { ...settings, accepted_requests: list } }).eq('id', userId).select('*').maybeSingle();
    if (saveError) {
      console.error('Accept request: could not be saved to the account:', formatSupabaseError(saveError));
      return;
    }
    // The app's copy of your profile is what later settings saves start from.
    if (saved) onPrivacyUpdated?.(saved);
  }, [onPrivacyUpdated, supabase, userId]);

  // ---- Chat actions: pin, mute, mark unread, block and delete (the inbox sheet and the ••• menu)
  const openChatSheet = useCallback((partnerId) => setChatSheet({ partnerId, view: 'menu' }), []);
  const toast = (text, type) => onToastRef.current?.(text, type);

  const setChatMuted = (chatKey, on, name) => {
    inbox.setMuted(chatKey, on);
    toast(on ? `Notifications muted for ${name}.` : `Notifications on for ${name}.`);
  };

  // Gone from the inbox and the chat; anything they send later starts the chat afresh. Kept as the
  // time of the newest message (server time), so a new message never hides behind this device's clock.
  const deleteChat = (partnerId) => {
    const chatKey = `user:${partnerId}`;
    const isOpen = activeUserId === partnerId && !activeGroupId;
    let upTo = toMs(threads.find((thread) => thread.partnerId === partnerId)?.created_at);
    if (isOpen) messages.forEach((message) => { if (!message.localStatus) upTo = Math.max(upTo, toMs(message.created_at)); });
    inbox.clearChat(chatKey, upTo);
    onMarkChatRead?.(chatKey);
    setChatSheet(null);
    if (isOpen) closeConversation();
    toast('Chat deleted.');
  };

  const blockChatPartner = async (partnerId, profile) => {
    if (!userId || chatSheetBusy) return;
    const handle = profileLabel(profile);
    setChatSheetBusy(true);
    const { updated, restored, error: blockError } = await setAccountBlocked(supabase, { userId, targetId: partnerId, blocking: true });
    setChatSheetBusy(false);
    setChatSheet(null);
    if (blockError) {
      if (restored) onPrivacyUpdated?.(restored);
      console.error('Block from chat error:', formatSupabaseError(blockError));
      toast(userError(`Could not block ${handle}.`, blockError), 'err');
      return;
    }
    onPrivacyUpdated?.(updated);
    const chatKey = `user:${partnerId}`;
    inbox.setPinned(chatKey, false);
    inbox.setUnread(chatKey, false);
    setBlockedIds((previous) => (previous.includes(partnerId) ? previous : [...previous, partnerId]));
    setThreads((previous) => previous.filter((thread) => thread.partnerId !== partnerId));
    setRequests((previous) => previous.filter((item) => item.partnerId !== partnerId));
    if (activeUserId === partnerId) closeConversation();
    toast(`${handle} blocked.`);
    void loadInbox();
  };

  // Delete: gone from Requests on this device (their request-marked messages are deleted too). If they
  // write again it comes back as a new request.
  const deleteRequest = (request) => {
    const partnerId = request?.partnerId;
    if (!partnerId || !userId) return;
    const chatKey = `user:${partnerId}`;
    let upTo = toMs(request.created_at);
    if (activeUserId === partnerId) messages.forEach((message) => { if (!message.localStatus) upTo = Math.max(upTo, toMs(message.created_at)); });
    inbox.clearChat(chatKey, upTo);
    onMarkChatRead?.(chatKey);
    setRequests((previous) => previous.filter((item) => item.partnerId !== partnerId));
    if (activeUserId === partnerId && !activeGroupId) closeConversation();
    toast('Request deleted.');
    void supabase.from('direct_messages').delete()
      .eq('sender_id', partnerId).eq('recipient_id', userId).eq('is_request', true)
      .then(({ error: deleteError }) => { if (deleteError) console.error('Delete request error:', formatSupabaseError(deleteError)); });
  };

  // groupName may be empty: the list then shows the members' names.
  const createGroup = useCallback(async (groupName, chosenIds) => {
    const memberIds = [...new Set((chosenIds || []).filter((id) => id && id !== userId))];
    if (!memberIds.length || !userId) return;
    setSending(true);
    setError('');
    const name = String(groupName || '').trim();
    try {
      const { groupId, error: createError, migrationPending } = await createGroupChat(supabase, { userId, name, memberIds });
      if (createError) {
        console.error('Group creation error:', formatSupabaseError(createError), createError.details || '', createError.hint || '',
          migrationPending ? '(run supabase/migrations/20261231000000_fix_group_chat_create.sql)' : '');
        onToastRef.current?.(groupCreateErrorText(createError, migrationPending), 'err');
        return;
      }
      setGroupComposerOpen(false);
      setTab('Groups');
      onToastRef.current?.(name ? `Group “${name}” created.` : 'Group created.');
      await loadInbox();
      openGroupChat(groupId);
    } catch (createError) {
      console.error('Group creation error:', formatSupabaseError(createError));
      onToastRef.current?.(groupCreateErrorText(createError), 'err');
    } finally {
      setSending(false);
    }
  }, [loadInbox, openGroupChat, supabase, userId]);

  // Whether a direct message can go to this person, and whether it lands in their requests.
  const dmSendContext = useCallback(async () => {
    const known = threadStatus.userId === activeUserId && threadStatus.status === 'ready'
      ? threadStatus
      : await openDmThread(supabase, { userId, targetId: activeUserId });
    if (known.canMessage === false) {
      throw dmError(known.reason === 'blocked' ? 'DM_BLOCKED' : 'DM_NO_ONE', dmUnavailableText(known.reason, activeProfile));
    }
    return { isRequest: Boolean(known.isRequest) && !messages.some((message) => message.sender_id === activeUserId) };
  }, [activeProfile, activeUserId, messages, supabase, threadStatus, userId]);

  // A poll, location or trip from the attachment grid, in a group or a direct chat. Resolves to true once sent.
  const sendRichMessage = useCallback(async (fields) => {
    if (!userId || richBusy || (!activeGroupId && !activeUserId)) return false;
    const isGroup = Boolean(activeGroupId);
    const chatKey = isGroup ? `group:${activeGroupId}` : `user:${activeUserId}`;
    let row = null;
    let outcome;
    setRichBusy(true);
    try {
      if (isGroup) {
        row = { id: newMessageId(), group_id: activeGroupId, sender_id: userId, ...fields };
        if (vanishMode) row.is_vanish = true;
        if (replyMessage?.id) row.reply_to_id = replyMessage.id;
        outcome = await insertGroupMessage(supabase, row);
      } else {
        const { isRequest } = await dmSendContext();
        row = buildDirectMessageRow({
          id: newMessageId(), senderId: userId, recipientId: activeUserId, body: fields.body, vanish: vanishMode,
          replyToId: replyMessage?.id || '', isRequest, messageType: fields.message_type, metadata: fields.metadata, pollOptions: fields.poll_options
        });
        // A poll can't go out as plain text; a location or trip can (its body says where, with a link).
        const keep = fields.message_type === 'poll' ? ['message_type', 'poll_options', 'metadata'] : [];
        const inserted = await insertMessageRow(supabase, 'direct_messages', row, { returnRow: true, keep });
        const pendingUpdate = inserted.dropped.includes('metadata') || inserted.dropped.includes('message_type') || isMissingColumnError(inserted.error);
        outcome = { ...inserted, asText: !inserted.error && pendingUpdate, pendingUpdate };
      }
    } catch (sendError) {
      outcome = { data: null, error: sendError, asText: false, pendingUpdate: false };
    } finally {
      setRichBusy(false);
    }
    const { data: saved, error: insertError, asText, pendingUpdate } = outcome;
    if (insertError) {
      console.error('Rich message send error:', formatSupabaseError(insertError), insertError);
      const text = !isGroup && pendingUpdate && fields.message_type === 'poll'
        ? 'Polls in direct messages need a database update.'
        : String(insertError.code || '').startsWith('DM_') ? insertError.message
          : userError(fields.message_type === 'poll' ? 'Poll not sent.' : 'Message not sent.', insertError);
      onToastRef.current?.(text, 'err');
      return false;
    }
    setReplyMessage(null);
    if (openChatRef.current === chatKey) {
      const shown = saved || { ...row, ...(asText ? { message_type: 'text', metadata: {} } : {}), reactions: {}, created_at: new Date().toISOString() };
      setMessages((previous) => upsertMessages(previous, [shown]));
    }
    if (asText) onToastRef.current?.('Sent as a text message. Location and trip cards need a database update.');
    else if (isGroup && pendingUpdate && fields.metadata?.multiple) onToastRef.current?.('Poll sent with one answer each. Multiple answers need a database update.');
    void loadInbox();
    return true;
  }, [activeGroupId, activeUserId, dmSendContext, loadInbox, replyMessage, richBusy, supabase, userId, vanishMode]);

  const sendPoll = useCallback(async ({ question, options, multiple }) => {
    const sent = await sendRichMessage({
      body: question, message_type: 'poll', poll_options: newPollOptions(options), poll_votes: {}, metadata: { multiple }
    });
    if (sent) setRichSheet(null);
  }, [sendRichMessage]);
  const sendLocation = useCallback(async (place) => {
    const sent = await sendRichMessage({
      body: locationBody(place), message_type: 'location',
      metadata: { lat: place.lat, lng: place.lng, label: place.label || '', accuracy: place.accuracy ?? null }
    });
    if (sent) setRichSheet(null);
  }, [sendRichMessage]);
  const sendTrip = useCallback(async (trip) => {
    const sent = await sendRichMessage({ body: tripBody(trip), message_type: 'trip', metadata: tripMetadata(trip) });
    if (sent) setRichSheet(null);
  }, [sendRichMessage]);
  const pickAttachment = (kind) => {
    setRichSheet(null);
    if (['gallery', 'camera', 'document'].includes(kind)) composerRef.current?.pick(kind);
    else setRichSheet(kind);
  };

  // Tapping an option: your new choice shows at once, then is saved (only your own vote can change).
  const votingRef = useRef('');
  const votePoll = useCallback(async (message, optionId) => {
    if (votingRef.current || !userId) return;
    const poll = pollOf(message);
    const chosen = nextPollChoice(poll, userId, optionId);
    const nextVotes = votesWithChoice(poll, userId, chosen);
    const before = message.poll_votes;
    votingRef.current = message.id;
    setVotingId(message.id);
    setMessages((previous) => previous.map((item) => (item.id === message.id ? { ...item, poll_votes: nextVotes } : item)));
    const inGroup = Boolean(message.group_id);
    let { data: savedVotes, error: voteError } = await supabase.rpc(inGroup ? 'caspian_vote_group_poll' : 'caspian_vote_dm_poll', { p_message_id: message.id, p_option_ids: chosen });
    if (inGroup && isMissingFunctionError(voteError)) {
      // Before 20261231020000: write the votes directly, as earlier versions did.
      const legacy = await supabase.from('group_messages').update({ poll_votes: nextVotes }).eq('id', message.id).eq('message_type', 'poll');
      voteError = legacy.error;
      savedVotes = null;
    }
    votingRef.current = '';
    setVotingId('');
    if (voteError) {
      setMessages((previous) => previous.map((item) => (item.id === message.id ? { ...item, poll_votes: before } : item)));
      setError(!inGroup && isMissingFunctionError(voteError) ? 'Votes in direct-message polls need a database update.' : userError('Poll vote could not be saved.', voteError));
      return;
    }
    if (savedVotes && typeof savedVotes === 'object') {
      setMessages((previous) => previous.map((item) => (item.id === message.id ? { ...item, poll_votes: savedVotes } : item)));
    }
  }, [supabase, userId]);

  // One reaction per person: a new emoji replaces yours, the same one removes it.
  // Shown at once; put back if it can't be saved.
  const updateReaction = useCallback(async (message, choice) => {
    if (!ALL_REACTIONS.has(choice) || !userId) return;
    const previousReactions = message.reactions || {};
    const hadChoice = (previousReactions[choice] || []).includes(userId);
    const reactions = {};
    Object.entries(previousReactions).forEach(([emoji, voters]) => {
      const others = (voters || []).filter((voter) => voter !== userId);
      if (others.length) reactions[emoji] = others;
    });
    if (!hadChoice) reactions[choice] = [...(reactions[choice] || []), userId];
    setActionMenu(null);
    setError('');
    setMessages((previous) => previous.map((item) => (item.id === message.id ? { ...item, reactions } : item)));
    const table = activeGroupId ? 'group_messages' : 'direct_messages';
    const { error: reactionError } = await supabase.from(table)
      .update({ reactions }).eq('id', message.id);
    if (reactionError) {
      console.error('Reaction could not be saved:', formatSupabaseError(reactionError));
      setMessages((previous) => previous.map((item) => (item.id === message.id ? { ...item, reactions: previousReactions } : item)));
      reportError(userError('Reaction could not be saved.', reactionError));
    }
  }, [activeGroupId, reportError, supabase, userId]);

  const cancelEdit = useCallback(() => {
    setEditingMessageId('');
    setEditDraft('');
  }, []);

  const editMessage = useCallback(async (message) => {
    const body = editDraft.trim();
    if (!body || body.length > 2000) return;
    if (body === message.body) {
      cancelEdit();
      return;
    }
    setError('');
    const table = activeGroupId ? 'group_messages' : 'direct_messages';
    const editedAt = new Date().toISOString();
    const { error: editError } = await supabase.from(table)
      .update({ body, edited_at: editedAt }).eq('id', message.id).eq('sender_id', userId);
    if (editError) {
      console.error('Message could not be edited:', formatSupabaseError(editError));
      reportError(userError('Message could not be edited.', editError));
    } else {
      cancelEdit();
      setMessages((previous) => previous.map((item) => (item.id === message.id ? { ...item, body, edited_at: editedAt } : item)));
    }
  }, [activeGroupId, cancelEdit, editDraft, reportError, supabase, userId]);

  // A reply or edit that points at a message which just went away is dropped with it.
  const forgetMessage = useCallback((messageId) => {
    setReplyMessage((current) => (current?.id === messageId ? null : current));
    if (editingMessageId === messageId) {
      setEditingMessageId('');
      setEditDraft('');
    }
  }, [editingMessageId]);

  // Hidden on this device for this account only; the other person still sees it.
  const deleteForYou = useCallback((message) => {
    setActionMenu(null);
    forgetMessage(message.id);
    const nextHidden = new Set(hiddenIdsRef.current);
    nextHidden.add(message.id);
    hiddenIdsRef.current = nextHidden;
    setChatPrefs((current) => {
      if (!current.userId || current.hidden.includes(message.id)) return current;
      const hidden = [...current.hidden, message.id].slice(-HIDDEN_LIMIT);
      writeStoredJson(hiddenStorageKey(current.userId), hidden);
      return { ...current, hidden };
    });
    onToastRef.current?.('Deleted for you. Others in the chat can still see it.');
    void loadInbox();
  }, [forgetMessage, loadInbox]);

  // Unsends your message for everyone. Taken off the screen at once and put back if the delete fails
  // or removes nothing (it was already gone, or the database refused it).
  const deleteForEveryone = useCallback(async (message) => {
    setActionMenu(null);
    if (message.sender_id !== userId) return;
    setError('');
    forgetMessage(message.id);
    setMessages((previous) => previous.filter((item) => item.id !== message.id));
    const table = activeGroupId ? 'group_messages' : 'direct_messages';
    const { error: deleteError, count } = await supabase.from(table)
      .delete({ count: 'exact' }).eq('id', message.id).eq('sender_id', userId);
    if (deleteError || count === 0) {
      if (deleteError) console.error('Message could not be deleted for everyone:', formatSupabaseError(deleteError));
      else console.error('Message could not be deleted for everyone: no row was deleted for id', message.id);
      setMessages((previous) => upsertMessages(previous, [message]));
      reportError(deleteError
        ? userError('Message could not be deleted for everyone.', deleteError)
        : 'Message could not be deleted for everyone. Try again.');
      return;
    }
    onToastRef.current?.('Message deleted for everyone.');
    void loadInbox();
  }, [activeGroupId, forgetMessage, loadInbox, reportError, supabase, userId]);

  // Pins are shared with everyone in the chat; before the update that makes them shared they stay on
  // this device, as they always did.
  const togglePin = useCallback(async (chatKey, messageId, pinnedNow) => {
    setActionMenu(null);
    const shared = await setSharedPin(messageId, pinnedNow);
    if (shared.error) {
      console.error('Pin could not be saved:', formatSupabaseError(shared.error));
      reportError(userError(pinnedNow ? 'Message not pinned.' : 'Message not unpinned.', shared.error));
      return;
    }
    if (!shared.local) {
      onToastRef.current?.(pinnedNow ? 'Message pinned for everyone in this chat.' : 'Message unpinned.');
      return;
    }
    setChatPrefs((current) => {
      if (!current.userId) return current;
      const list = (current.pins[chatKey] || []).filter((id) => id !== messageId);
      const nextList = pinnedNow ? [...list, messageId].slice(-PIN_LIMIT) : list;
      const pins = { ...current.pins };
      if (nextList.length) pins[chatKey] = nextList;
      else delete pins[chatKey];
      writeStoredJson(pinStorageKey(current.userId), pins);
      return { ...current, pins };
    });
    onToastRef.current?.(pinnedNow ? 'Message pinned.' : 'Message unpinned.');
  }, [reportError, setSharedPin]);

  const copyMessage = useCallback(async (message) => {
    setActionMenu(null);
    const copied = await copyToClipboard(message.body || '');
    if (copied) onToastRef.current?.('Message copied.');
    else reportError('Message could not be copied. Try again.');
  }, [reportError]);

  const startReply = useCallback((message) => {
    setActionMenu(null);
    setEditingMessageId('');
    setEditDraft('');
    setReplyMessage(message);
    keepEndInView(messageListRef.current);
    window.setTimeout(() => composerInputRef.current?.focus(), 0);
  }, []);

  const startEdit = useCallback((message) => {
    setActionMenu(null);
    setReplyMessage(null);
    setEditingMessageId(message.id);
    setEditDraft(message.body || '');
    window.setTimeout(() => composerInputRef.current?.focus(), 0);
  }, []);

  const openMessageActions = useCallback((message, anchor) => {
    // Closes the keyboard so the menu has the whole screen.
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
    setThreadMenuOpen(false);
    setActionMenu((current) => (current?.id === message.id ? current : { id: message.id, anchor }));
  }, []);
  const closeMessageActions = useCallback(() => setActionMenu(null), []);

  // Scrolls to a message (a pin, a search match or the message a reply points at) and flashes it.
  // False when it isn't on screen (further back than the loaded messages).
  const jumpToMessage = useCallback((messageId) => {
    const node = messageListRef.current?.querySelector(`[data-message-id="${CSS.escape(messageId)}"]`);
    if (!node) return false;
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setHighlightedMessageId('');
    window.requestAnimationFrame(() => setHighlightedMessageId(messageId));
    window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => setHighlightedMessageId(''), 1400);
    return true;
  }, []);
  useEffect(() => () => window.clearTimeout(highlightTimerRef.current), []);

  // Replies look up their parent by id instead of scanning the whole chat for every message.
  const messagesById = useMemo(() => new Map(messages.map((message) => [message.id, message])), [messages]);

  const openMessageImage = useCallback(async (message) => {
    if (message.is_view_once && !message.viewed_at) {
      const { error: viewedError } = await supabase.from('direct_messages').update({ viewed_at: new Date().toISOString() }).eq('id', message.id).eq('recipient_id', userId);
      if (viewedError) setError(userError(`View-once media could not be updated.`, viewedError));
      else setMessages((previous) => previous.map((item) => item.id === message.id ? { ...item, viewed_at: new Date().toISOString() } : item));
    }
    setLightbox({
      url: message.media_url,
      type: message.media_type === 'video' ? 'video' : 'image',
      caption: message.body && message.body !== 'Shared media' ? message.body : ''
    });
  }, [supabase, userId]);

  const markVideoViewed = useCallback(async (message, mine) => {
    if (message.is_view_once && !mine && !message.viewed_at) {
      const viewedAt = new Date().toISOString();
      const { error: viewedError } = await supabase.from('direct_messages').update({ viewed_at: viewedAt }).eq('id', message.id).eq('recipient_id', userId);
      if (viewedError) setError(userError(`View-once media could not be updated.`, viewedError));
      else setMessages((previous) => previous.map((item) => item.id === message.id ? { ...item, viewed_at: viewedAt } : item));
    }
  }, [supabase, userId]);

  const uploadMedia = useCallback(async (file) => {
    if (file.type.startsWith('video/') && file.size > MAX_VIDEO_BYTES) {
      setMediaFile(null);
      setError('Choose a video under 25 MB');
      return;
    }
    if (!isMediaFile(file)) {
      const { error: documentError } = documentInfo(file);
      if (documentError) {
        setError(documentError);
        return;
      }
    }
    setError('');
    setMediaFile(file);
  }, []);

  // The recorder finishes after the chat may have re-rendered: it sends through the newest sendMessage.
  const sendMessageRef = useRef(null);
  useEffect(() => { sendMessageRef.current = sendMessage; }, [sendMessage]);

  const toggleRecording = useCallback(async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      recorderRef.current = await startVoiceRecording({ onRecorded: (file, waveform) => void sendMessageRef.current?.(null, { file, waveform }) });
      setRecording(true);
    } catch (recordError) {
      setError(recordError.unsupported ? recordError.message : `Microphone access failed. ${recordError.message}`);
    }
  }, [recording]);

  const publishSignal = useCallback(async (targetId, payload) => {
    const channel = supabase.channel(`call-inbox-${targetId}`, { config: { private: true } });
    try {
      await new Promise((resolve, reject) => {
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED') resolve();
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(new Error(`Call signaling channel ${status.toLowerCase()}.`));
        });
      });
      const result = await channel.send({ type: 'broadcast', event: 'signal', payload: { ...payload, from_id: userId, to_id: targetId } });
      if (result !== 'ok') throw new Error('Call signal could not be delivered.');
    } finally {
      await supabase.removeChannel(channel);
    }
  }, [supabase, userId]);

  const createPeerConnection = useCallback((partnerId, callId) => {
    const connection = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pcRef.current = connection;
    remoteStreamRef.current = new MediaStream();
    connection.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((track) => remoteStreamRef.current?.addTrack(track));
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStreamRef.current;
    };
    connection.onicecandidate = (event) => {
      if (event.candidate) {
        void publishSignal(partnerId, { kind: 'ice', call_id: callId, candidate: event.candidate })
          .catch((signalError) => setCallError(userError(`Call network signal failed.`, signalError)));
      }
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'failed') setCallError('The call connection failed. Check your network and try again.');
    };
    localStreamRef.current?.getTracks().forEach((track) => connection.addTrack(track, localStreamRef.current));
    return connection;
  }, [publishSignal]);

  const startCall = useCallback(async (type) => {
    if (!activeUserId || blockedIds.includes(activeUserId) || !activeProfile
      || (activeProfile.blocked_users || []).includes(userId)) {
      setCallError('Calls are unavailable for this account.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      setCallError('WebRTC calling is not supported on this device.');
      return;
    }
    const target = activeProfile;
    const privacy = target?.privacy_settings || {};
    const callPrivacy = privacy.who_can_call || privacy.call_privacy || 'everyone';
    let allowedByFollow = true;
    if (['people_you_follow', 'following'].includes(callPrivacy)) {
      const { data: targetFollowsCaller, error: followError } = await supabase.from('follows')
        .select('follower_id').eq('follower_id', activeUserId).eq('following_id', userId)
        .eq('status', 'accepted').maybeSingle();
      if (followError) {
        setCallError(userError(`Could not check call privacy.`, followError));
        return;
      }
      allowedByFollow = Boolean(targetFollowsCaller);
    }
    if (callPrivacy === 'no_one' || callPrivacy === 'nobody'
      || !allowedByFollow) {
      setCallError('This person’s call privacy settings do not allow your call.');
      return;
    }
    const limitUntil = privacy.limit_interactions_until;
    const limitIsActive = Boolean(privacy.limit_interactions)
      && (!limitUntil || new Date(limitUntil).getTime() > Date.now());
    if (limitIsActive) {
      const { data: callerFollow, error: limitFollowError } = await supabase.from('follows')
        .select('created_at').eq('follower_id', userId).eq('following_id', activeUserId)
        .eq('status', 'accepted').maybeSingle();
      if (limitFollowError) {
        setCallError(userError(`Could not check interaction limits.`, limitFollowError));
        return;
      }
      const days = Math.min(30, Math.max(1, Number(privacy.limit_interactions_days) || 7));
      if (!callerFollow || new Date(callerFollow.created_at).getTime() > Date.now() - days * 86_400_000) {
        setCallError('This person is temporarily limiting calls from non-followers and recent followers.');
        return;
      }
    }
    setCallError('');
    const callId = crypto.randomUUID();
    let callLogId = '';
    try {
      const { data: callLog, error: logError } = await supabase.from('call_logs').insert({
        call_id: callId,
        caller_id: userId,
        recipient_id: activeUserId,
        call_type: type,
        status: 'started'
      }).select('id').single();
      if (logError) throw logError;
      callLogId = callLog.id;
      localStreamRef.current = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === 'video' ? { facingMode: 'user' } : false
      });
      if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
      const connection = createPeerConnection(activeUserId, callId);
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      const call = { callId, partnerId: activeUserId, type, status: 'calling', logId: callLog.id };
      activeCallRef.current = call;
      setActiveCall(call);
      await publishSignal(activeUserId, { kind: 'offer', call_id: callId, call_type: type, log_id: callLog.id, sdp: offer });
    } catch (callStartError) {
      console.error('Call start error:', callStartError.message);
      setCallError(userError(`Call could not start.`, callStartError));
      if (callLogId) {
        const { error: logUpdateError } = await supabase.from('call_logs')
          .update({ status: 'failed', ended_at: new Date().toISOString() }).eq('id', callLogId);
        if (logUpdateError) console.error('Failed call log update error:', logUpdateError.message);
      }
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      pcRef.current?.close();
      pcRef.current = null;
    }
  }, [activeProfile, activeUserId, blockedIds, createPeerConnection, publishSignal, supabase, userId]);

  const acceptCall = useCallback(async () => {
    if (!pendingCall || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const call = pendingCall;
      localStreamRef.current = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: call.call_type === 'video' ? { facingMode: 'user' } : false
      });
      if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
      const connection = createPeerConnection(call.from_id, call.call_id);
      await connection.setRemoteDescription(new RTCSessionDescription(call.sdp));
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      pendingIceRef.current.forEach((candidate) => void connection.addIceCandidate(candidate));
      pendingIceRef.current = [];
      const { error: logError } = await supabase.from('call_logs')
        .update({ status: 'answered' }).eq('id', call.log_id).eq('recipient_id', userId);
      if (logError) throw logError;
      const nextCall = { callId: call.call_id, partnerId: call.from_id, type: call.call_type, status: 'connected', logId: call.log_id };
      activeCallRef.current = nextCall;
      setActiveCall(nextCall);
      setPendingCall(null);
      await publishSignal(call.from_id, { kind: 'answer', call_id: call.call_id, sdp: answer });
    } catch (acceptError) {
      setCallError(userError(`Could not accept call.`, acceptError));
    }
  }, [createPeerConnection, pendingCall, publishSignal, supabase, userId]);

  const endCall = useCallback(async (status = 'ended') => {
    const call = activeCallRef.current;
    if (call) {
      try {
        await publishSignal(call.partnerId, { kind: 'hangup', call_id: call.callId });
        if (call.logId) {
          const { error: updateError } = await supabase.from('call_logs')
            .update({ status, ended_at: new Date().toISOString() }).eq('id', call.logId);
          if (updateError) console.error('Call log update error:', updateError.message);
        }
      } catch (signalError) {
        console.error('Call end signal error:', signalError.message);
      }
    }
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    remoteStreamRef.current?.getTracks().forEach((track) => track.stop());
    remoteStreamRef.current = null;
    activeCallRef.current = null;
    setActiveCall(null);
    setPendingCall(null);
    setWatchOpen(false);
    setWatchItem(null);
    setMicMuted(false);
    setCameraEnabled(true);
  }, [publishSignal, supabase]);

  const declineCall = useCallback(async () => {
    if (pendingCall?.from_id) {
      await publishSignal(pendingCall.from_id, { kind: 'decline', call_id: pendingCall.call_id });
    }
    setPendingCall(null);
  }, [pendingCall, publishSignal]);

  const toggleMic = useCallback(() => {
    const next = !micMuted;
    localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setMicMuted(next);
  }, [micMuted]);

  const toggleCamera = useCallback(() => {
    const next = !cameraEnabled;
    localStreamRef.current?.getVideoTracks().forEach((track) => { track.enabled = next; });
    setCameraEnabled(next);
  }, [cameraEnabled]);

  const switchCamera = useCallback(async () => {
    const existing = localStreamRef.current?.getVideoTracks()[0];
    if (!existing) return;
    try {
      const currentFacing = existing.getSettings().facingMode;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: currentFacing === 'environment' ? 'user' : 'environment' }
      });
      const nextTrack = stream.getVideoTracks()[0];
      await pcRef.current?.getSenders().find((sender) => sender.track?.kind === 'video')?.replaceTrack(nextTrack);
      existing.stop();
      localStreamRef.current.removeTrack(existing);
      localStreamRef.current.addTrack(nextTrack);
      stream.getAudioTracks().forEach((track) => track.stop());
      if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
    } catch (switchError) {
      setCallError(`Could not switch camera. ${switchError.message}`);
    }
  }, []);

  const loadWatchItems = useCallback(async () => {
    setWatchOpen(true);
    if (watchItems.length) return;
    const [postsResult, reelsResult] = await Promise.all([
      supabase.from('posts').select('id,user_id,username,media_paths,caption,location,created_at')
        .order('created_at', { ascending: false }).limit(100),
      supabase.from('reels').select('id,user_id,username,media_paths,video_path,cover_path,caption,location,created_at')
        .order('created_at', { ascending: false }).limit(100)
    ]);
    if (postsResult.error || reelsResult.error) {
      setError(userError('Could not load posts to watch together.', postsResult.error || reelsResult.error));
      return;
    }
    const allItems = [
      ...(postsResult.data || []).map((post) => ({
        ...post,
        type: 'post',
        mediaUrl: post.media_paths?.[0]
          ? supabase.storage.from(MEDIA_BUCKET).getPublicUrl(post.media_paths[0]).data.publicUrl
          : ''
      })),
      ...(reelsResult.data || []).map((reel) => {
        const path = reel.cover_path || reel.media_paths?.[0] || reel.video_path;
        return {
          ...reel,
          type: 'reel',
            coverUrl: reel.cover_path ? supabase.storage.from('reels').getPublicUrl(reel.cover_path).data.publicUrl : '',
            mediaUrl: (reel.video_path || reel.media_paths?.[0])
              ? supabase.storage.from('reels').getPublicUrl(reel.video_path || reel.media_paths[0]).data.publicUrl
              : path ? supabase.storage.from('reels').getPublicUrl(path).data.publicUrl : ''
        };
      })
    ];
    const owners = [...new Set(allItems.map((item) => item.user_id))];
    const { data: ownerProfiles, error: ownerError } = owners.length
      ? await supabase.from('profiles').select('id,is_private,blocked_users').in('id', owners)
      : { data: [], error: null };
    if (ownerError) {
      setError(userError('Could not check who can see this post.', ownerError));
      return;
    }
    const profileMap = new Map((ownerProfiles || []).map((profile) => [profile.id, profile]));
    setWatchItems(allItems.filter((item) => {
      const owner = profileMap.get(item.user_id);
      return owner && (item.user_id === userId || (!owner.is_private && !blockedIds.includes(item.user_id)
        && !(owner.blocked_users || []).includes(userId)));
    }));
  }, [blockedIds, supabase, userId, watchItems.length]);

  const selectWatchItem = useCallback(async (item) => {
    setWatchItem(item);
    setWatchOpen(false);
    if (activeCallRef.current) {
      await publishSignal(activeCallRef.current.partnerId, {
        kind: 'watch',
        call_id: activeCallRef.current.callId,
        item: { id: item.id, type: item.type, mediaUrl: item.mediaUrl, caption: item.caption, username: item.username }
      });
    }
  }, [publishSignal]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- intentional: starts the load and shows its loading state.
    void loadInbox({ mode: 'initial' });
  }, [loadInbox]);

  // Back online (App bumps refreshToken once the connection has settled): quietly refresh the
  // inbox and fetch whatever the open chat missed. Neither shows loading or an error.
  useEffect(() => {
    if (refreshTokenRef.current === refreshToken) return;
    refreshTokenRef.current = refreshToken;
    // oxlint-disable-next-line react/set-state-in-effect -- intentional: a quiet refresh; state only changes after the fetch.
    void loadInbox();
    // oxlint-disable-next-line react/set-state-in-effect -- intentional: a quiet catch-up; state only changes after the fetch.
    if (activeUserId || activeGroupId) void catchUpConversation(activeUserId, activeGroupId);
  }, [activeGroupId, activeUserId, catchUpConversation, loadInbox, refreshToken]);

  useEffect(() => {
    openChatRef.current = activeGroupId ? `group:${activeGroupId}` : activeUserId ? `user:${activeUserId}` : '';
  }, [activeGroupId, activeUserId]);

  useEffect(() => {
    const keyChanged = Boolean(initialRecipientKey) && initialRecipientKeyRef.current !== initialRecipientKey;
    if (keyChanged || initialRecipientRef.current !== initialRecipientId) {
      initialRecipientKeyRef.current = initialRecipientKey;
      initialRecipientRef.current = initialRecipientId;
      setActiveGroupId('');
      setActiveUserId(initialRecipientId);
      setDraft('');
      resetThreadUi();
    }
  }, [initialRecipientId, initialRecipientKey, resetThreadUi]);

  // Open (or find) the 1-on-1 thread: loads the other person even if they are outside the
  // inbox's profile list, and learns up front whether you may send.
  useEffect(() => {
    if (!userId || !activeUserId) return undefined;
    let active = true;
    (async () => {
      let thread;
      try {
        thread = await openDmThread(supabase, { userId, targetId: activeUserId });
      } catch (openError) {
        thread = { canMessage: true, reason: null, isRequest: false, other: null, profileError: openError };
      }
      if (!active) return;
      const other = thread.other;
      if (other?.username || other?.account_state) {
        setProfiles((previous) => (previous.some((profile) => profile.id === other.id) ? previous : [...previous, other]));
      }
      if (thread.profileError && !other && thread.reason !== 'blocked') {
        // Shown as a note; the message box stays available.
        setSendFailure({
          chatKey: `user:${activeUserId}`,
          ...describeDmError(thread.profileError),
          title: 'Could not load this person’s profile (you can still send)'
        });
      }
      setThreadStatus({
        userId: activeUserId,
        status: 'ready',
        canMessage: thread.canMessage,
        reason: thread.reason,
        isRequest: thread.isRequest
      });
    })();
    return () => { active = false; };
  }, [activeUserId, supabase, userId]);

  // Trip group chats are opened from the Trips tab and the Journey tracker.
  // A new key means "open this group now", even when it is the same group as last time.
  useEffect(() => {
    if (!initialGroupId || !initialGroupKey || initialGroupKeyRef.current === initialGroupKey) return;
    initialGroupKeyRef.current = initialGroupKey;
    setTab('Groups');
    openGroupChat(initialGroupId);
    void loadInbox();
  }, [initialGroupId, initialGroupKey, loadInbox, openGroupChat]);

  // Back on screen (app reopened, tab shown, window focused, network back): live updates may have
  // paused meanwhile, so the inbox and the open chat sync at once. After a pause the live channels
  // below are rebuilt too (resumeKey), as the old connection may be dead without knowing it.
  const syncOnWake = useCallback(() => {
    void loadInbox();
    const openChat = openChatRef.current;
    if (openChat.startsWith('user:')) void catchUpConversation(openChat.slice(5));
    else if (openChat.startsWith('group:')) void catchUpConversation('', openChat.slice(6));
  }, [catchUpConversation, loadInbox]);
  const resumeKey = useLiveResume(syncOnWake, supabase);

  useEffect(() => {
    let joinedBefore = false;
    const channel = supabase.channel(`messages-inbox-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_messages' }, (payload) => {
        const row = payload.new || payload.old;
        if (row && [row.sender_id, row.recipient_id].includes(userId)) void loadInbox();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: `user_id=eq.${userId}` }, () => {
        void loadInbox();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_activity_status' }, (payload) => {
        const row = payload.new?.user_id ? payload.new : null;
        const statusUserId = row?.user_id || payload.old?.user_id;
        const profile = presencePoolRef.current.enabled ? presencePoolRef.current.byId.get(statusUserId) : null;
        if (!profile || statusUserId === userId) return;
        const online = row?.is_online === true;
        setOnlinePals((previous) => {
          const listed = previous.some((pal) => pal.id === statusUserId);
          if (listed === online) return previous;
          return online ? [...previous, profile] : previous.filter((pal) => pal.id !== statusUserId);
        });
      })
      .subscribe((status, subscribeError) => {
        if (status === 'SUBSCRIBED') {
          // Rejoined after a dropped connection: messages sent meanwhile were never pushed.
          if (joinedBefore) void loadInbox();
          joinedBefore = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`Messages inbox: live updates interrupted (${status}), reconnecting.`, subscribeError?.message || '');
        }
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadInbox, resumeKey, supabase, userId]);

  // Closing a chat clears its messages.
  const conversationOpen = Boolean(activeUserId || activeGroupId);
  const [conversationWasOpen, setConversationWasOpen] = useState(conversationOpen);
  if (conversationWasOpen !== conversationOpen) {
    setConversationWasOpen(conversationOpen);
    if (!conversationOpen) setMessages([]);
  }
  // Edit permission depends on message age, so the open chat keeps a ticking clock.
  const now = useNow(30_000, conversationOpen);

  // An open chat goes full screen: the app hides its header and tab bar while this is true.
  useEffect(() => {
    if (typeof onThreadOpenChangeRef.current === 'function') onThreadOpenChangeRef.current(conversationOpen);
  }, [conversationOpen]);
  useEffect(() => () => {
    if (typeof onThreadOpenChangeRef.current === 'function') onThreadOpenChangeRef.current(false);
  }, []);
  const openChatKey = activeGroupId ? `group:${activeGroupId}` : activeUserId ? `user:${activeUserId}` : '';
  useEffect(() => {
    if (typeof onActiveChatChangeRef.current === 'function') onActiveChatChangeRef.current(openChatKey);
  }, [openChatKey]);
  useEffect(() => () => {
    if (typeof onActiveChatChangeRef.current === 'function') onActiveChatChangeRef.current('');
  }, []);

  // Android back: closes the chat actions sheet or an open menu first, then the chat (back to the inbox).
  const chatSheetOpen = Boolean(chatSheet);
  useEffect(() => {
    backActionRef.current = () => {
      if (lightbox) setLightbox(null);
      else if (richSheet) { if (!richBusy) setRichSheet(null); }
      else if (wallpaperOpen) setWallpaperOpen(false);
      else if (composerRef.current?.closePanel()) { /* the emoji panel closed */ }
      else if (groupInfoOpen) groupInfoBackRef.current?.();
      else if (directInfoOpen) directInfoBackRef.current?.();
      else if (chatSheet) { if (!chatSheetBusy) setChatSheet(null); }
      else if (actionMenu) setActionMenu(null);
      else if (threadMenuOpen) setThreadMenuOpen(false);
      else if (chatSearch !== null) setChatSearch(null);
      else if (conversationOpen) closeConversation();
    };
  });
  useEffect(() => {
    if (!(conversationOpen || chatSheetOpen) || !Capacitor.isNativePlatform()) return undefined;
    const listener = CapApp.addListener('backButton', () => backActionRef.current?.());
    return () => { void listener.then((handle) => handle.remove()); };
  }, [chatSheetOpen, conversationOpen]);

  useEffect(() => {
    if (!activeUserId && !activeGroupId) {
      loadedChatRef.current = '';
      return undefined;
    }
    // oxlint-disable-next-line react/set-state-in-effect -- intentional: opening a chat loads it and shows its loading state.
    void loadConversation(activeUserId, activeGroupId);
    // Inserts, updates (votes, reactions, edits, seen) and deletes, merged by id.
    const conversationChannel = supabase.channel(`dm-room-${activeConversationKey}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: activeGroupId ? 'group_messages' : 'direct_messages'
      }, (payload) => {
        // Live changes are merged by id: no refetch, no skeleton, no jump.
        if (payload.eventType === 'DELETE') {
          const removedId = payload.old?.id;
          if (removedId) {
            setMessages((previous) => (
              previous.some((message) => message.id === removedId) ? previous.filter((message) => message.id !== removedId) : previous
            ));
          }
          return;
        }
        const row = payload.new;
        const belongs = activeGroupId
          ? row?.group_id === activeGroupId && !blockedIds.includes(row.sender_id)
          : [row?.sender_id, row?.recipient_id].includes(userId)
            && [row?.sender_id, row?.recipient_id].includes(activeUserId);
        if (!belongs || !row.id) return;
        setMessages((previous) => upsertMessages(previous, [row]));
        if (!activeGroupId && readReceiptsEnabled !== false && row.recipient_id === userId && !row.read_at) {
          void markConversationRead([row.id]);
        }
      })
      .subscribe((status, subscribeError) => {
        // Joined (or rejoined after a drop): fetch whatever was sent before live updates resumed.
        if (status === 'SUBSCRIBED') void catchUpConversation(activeUserId, activeGroupId);
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`Chat: live updates interrupted (${status}), reconnecting.`, subscribeError?.message || '');
        }
      });
    return () => {
      void supabase.removeChannel(conversationChannel);
    };
  }, [activeConversationKey, activeGroupId, activeUserId, blockedIds, catchUpConversation, loadConversation, markConversationRead, readReceiptsEnabled, resumeKey, supabase, userId]);

  // A failed load is retried the moment the sign-in is usable again: Supabase announces it when
  // the app wakes up and whenever it renews the token.
  useEffect(() => {
    if (!userId) return undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if ((event !== 'SIGNED_IN' && event !== 'TOKEN_REFRESHED') || !inboxRetry.pending) return;
      // Supabase calls this inside its auth lock, which a query started here would wait on.
      window.setTimeout(() => { void loadInboxRef.current?.(); }, 0);
    });
    return () => subscription.unsubscribe();
  }, [inboxRetry, supabase, userId]);

  // Safety net while a chat is open and on screen: if live updates are blocked or silently stop,
  // new messages, voice notes, votes and reactions still appear within about 2.5 seconds.
  useEffect(() => {
    if (!userId || (!activeUserId && !activeGroupId)) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void catchUpConversation(activeUserId, activeGroupId);
    }, ACTIVE_SYNC_MS);
    return () => window.clearInterval(timer);
  }, [activeGroupId, activeUserId, catchUpConversation, userId]);

  // Clearing the search clears the people results.
  if ((!userId || !search.trim()) && profileResults.length > 0) setProfileResults([]);

  useEffect(() => {
    if (!userId || !search.trim()) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      const term = search.trim().replace(/^@/, '').replace(/[\\%_]/g, '\\$&');
      const pattern = `%${term}%`;
      const [usernameResult, fullNameResult] = await Promise.all([
        supabase.from('profiles').select('id,username,full_name,avatar_url,blocked_users')
          .neq('id', userId).ilike('username', pattern).limit(30),
        supabase.from('profiles').select('id,username,full_name,avatar_url,blocked_users')
          .neq('id', userId).ilike('full_name', pattern).limit(30)
      ]);
      if (!active) return;
      const queryError = usernameResult.error || fullNameResult.error;
      if (queryError) {
        setError(userError(`Could not search accounts.`, queryError));
        setProfileResults([]);
        return;
      }
      const found = new Map();
      [...(usernameResult.data || []), ...(fullNameResult.data || [])].forEach((profile) => {
        if (!blockedIds.includes(profile.id) && !(profile.blocked_users || []).includes(userId)) found.set(profile.id, profile);
      });
      setProfileResults([...found.values()]);
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [blockedIds, search, supabase, userId]);

  useEffect(() => {
    if (!activeGroupId && !activeUserId) return undefined;
    const cleanupVanish = async () => {
      const result = activeGroupId
        ? await supabase.from('group_messages').delete().eq('group_id', activeGroupId).eq('is_vanish', true)
        : await supabase.from('direct_messages').delete().eq('is_vanish', true)
          .or(`and(sender_id.eq.${userId},recipient_id.eq.${activeUserId}),and(sender_id.eq.${activeUserId},recipient_id.eq.${userId})`);
      if (result.error) console.error('Vanish mode cleanup error:', result.error.message);
    };
    return () => { void cleanupVanish(); };
  }, [activeGroupId, activeUserId, supabase, userId]);

  // Scroll when a message is added at the bottom, not on every refresh or reaction.
  const lastMessageKey = messages.length ? `${messages.length}:${messages[messages.length - 1].id}` : '';
  useEffect(() => {
    if (lastMessageKey) scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lastMessageKey]);

  useEffect(() => {
    // Calls are switched off for v1 (see featureFlags.js), so don't listen for call signals.
    if (!userId || !FEATURES.calls) return undefined;
    const channel = supabase.channel(`call-inbox-${userId}`, { config: { private: true } })
      .on('broadcast', { event: 'signal' }, async ({ payload }) => {
        if (payload?.to_id !== userId || blockedIds.includes(payload.from_id)) return;
        if (payload.kind === 'offer') {
          setPendingCall(payload);
          void loadInbox();
          return;
        }
        if (payload.kind === 'ice' && !activeCallRef.current) {
          pendingIceRef.current.push(new RTCIceCandidate(payload.candidate));
          return;
        }
        if (payload.call_id !== activeCallRef.current?.callId) return;
        if (payload.kind === 'answer' && pcRef.current?.signalingState === 'have-local-offer') {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          pendingIceRef.current.forEach((candidate) => void pcRef.current?.addIceCandidate(candidate));
          pendingIceRef.current = [];
          setActiveCall((call) => call ? { ...call, status: 'connected' } : call);
          activeCallRef.current = { ...activeCallRef.current, status: 'connected' };
        } else if (payload.kind === 'ice') {
          const candidate = new RTCIceCandidate(payload.candidate);
          if (pcRef.current?.remoteDescription) void pcRef.current.addIceCandidate(candidate);
          else pendingIceRef.current.push(candidate);
        } else if (payload.kind === 'hangup' || payload.kind === 'decline') {
          await endCall(payload.kind === 'decline' ? 'declined' : 'ended');
        } else if (payload.kind === 'watch') {
          setWatchItem(payload.item);
          setWatchOpen(false);
        } else if (payload.kind === 'watch-play' && watchVideoRef.current) {
          remoteWatchControlRef.current = true;
          if (payload.action === 'pause') watchVideoRef.current.pause();
          else {
            watchVideoRef.current.currentTime = payload.current_time || 0;
            void watchVideoRef.current.play();
          }
          window.setTimeout(() => { remoteWatchControlRef.current = false; }, 250);
        }
      })
      .subscribe();
    rtcInboxRef.current = channel;
    return () => {
      rtcInboxRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [blockedIds, endCall, loadInbox, supabase, userId]);

  useEffect(() => {
    if (!pendingCall) return undefined;
    const interval = window.setInterval(() => {
      try {
        const context = new window.AudioContext();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = 660;
        gain.gain.value = 0.045;
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.18);
        oscillator.onended = () => void context.close();
      } catch (ringError) {
        console.error('Incoming call ringtone error:', ringError);
      }
    }, 1200);
    return () => window.clearInterval(interval);
  }, [pendingCall]);

  useEffect(() => {
    if (activeCall) {
      if (localVideoRef.current && localStreamRef.current) localVideoRef.current.srcObject = localStreamRef.current;
      if (remoteVideoRef.current && remoteStreamRef.current) remoteVideoRef.current.srcObject = remoteStreamRef.current;
      if (remoteAudioRef.current && remoteStreamRef.current) remoteAudioRef.current.srcObject = remoteStreamRef.current;
    }
  }, [activeCall]);

  useEffect(() => () => {
    // Leaving mid-recording throws the recording away.
    sendMessageRef.current = null;
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    pcRef.current?.close();
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    remoteStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  // Primary: deleted chats stay gone until a newer message arrives; pinned chats come first, the
  // latest pin on top, then everything else newest first. Requests are kept apart (see below).
  const primaryChats = useMemo(() => threads
    .filter((thread) => toMs(thread.created_at) > (inbox.cleared[`user:${thread.partnerId}`] || 0))
    .map((thread, index) => ({ thread, index, pinnedAt: inbox.pinned[`user:${thread.partnerId}`] || 0 }))
    .sort((first, second) => second.pinnedAt - first.pinnedAt || first.index - second.index)
    .map(({ thread }) => thread), [inbox, threads]);
  const primaryThreads = useMemo(() => primaryChats.filter((thread) => (
    `${thread.profile?.username || ''} ${thread.profile?.full_name || ''}`.toLowerCase().includes(search.toLowerCase())
  )), [primaryChats, search]);
  // The quick-chat strip above the search: only people you have a Primary chat with, in the same order,
  // with their note or the green online ring when they share them. Deleting the chat drops them too.
  const quickChats = useMemo(() => {
    const notes = new Map(activeNotes.map((profile) => [profile.id, profile]));
    const online = new Set(onlinePals.map((profile) => profile.id));
    return primaryChats.map((thread) => ({
      id: thread.partnerId,
      profile: thread.profile || notes.get(thread.partnerId) || null,
      note: notes.get(thread.partnerId)?.profile_note || '',
      online: online.has(thread.partnerId)
    }));
  }, [activeNotes, onlinePals, primaryChats]);
  const visibleGroups = useMemo(() => groups.filter((group) => (
    `${group.name} ${group.members.map((member) => member.profile?.username || '').join(' ')}`.toLowerCase().includes(search.toLowerCase())
  )), [groups, search]);
  // Requests deleted on this device stay gone until that person writes again.
  const pendingRequests = useMemo(() => requests.filter((request) => (
    toMs(request.created_at) > (inbox.cleared[`user:${request.partnerId}`] || 0)
  )), [inbox, requests]);
  const visibleRequests = useMemo(() => pendingRequests.filter((request) => (
    `${request.profile?.username || ''} ${request.profile?.full_name || ''}`.toLowerCase().includes(search.toLowerCase())
  )), [pendingRequests, search]);
  const openRequest = !activeGroupId && activeUserId ? pendingRequests.find((request) => request.partnerId === activeUserId) : null;
  // New group suggestions: recent chats, then people you follow, then your followers.
  const groupCandidates = useMemo(() => {
    const byId = new Map(profiles.map((profile) => [profile.id, profile]));
    threads.forEach((thread) => { if (thread.profile && !byId.has(thread.partnerId)) byId.set(thread.partnerId, thread.profile); });
    const following = new Set(relations.following);
    const followers = new Set(relations.followers);
    const seen = new Set();
    const list = [];
    [...threads.map((thread) => thread.partnerId), ...relations.following, ...relations.followers].forEach((id) => {
      const person = byId.get(id);
      if (!id || seen.has(id) || id === userId || blockedIds.includes(id) || !person?.username) return;
      seen.add(id);
      const relation = following.has(id) && followers.has(id) ? 'You follow each other'
        : followers.has(id) ? 'Follows you' : following.has(id) ? 'Following' : 'Recent chat';
      list.push({ ...person, relation });
    });
    return list;
  }, [blockedIds, profiles, relations, threads, userId]);
  const currentUsername = currentUser?.username || currentUser?.user_metadata?.username || '';

  // The open chat as you see it: without messages you deleted for yourself, nor anything from
  // before you deleted or cleared the chat (a message still sending is always new).
  const clearedUpTo = inbox.cleared[activeChatKey] || 0;
  const visibleMessages = useMemo(() => (
    hiddenIds.size || clearedUpTo
      ? messages.filter((message) => !hiddenIds.has(message.id)
        && !(clearedUpTo && !message.localStatus && toMs(message.created_at) <= clearedUpTo))
      : messages
  ), [clearedUpTo, hiddenIds, messages]);
  // Matches for the in-chat search, newest first (only messages loaded in this chat).
  const findInChat = useCallback((value) => {
    const term = String(value || '').trim().toLowerCase();
    if (!term) return [];
    return visibleMessages
      .filter((message) => !message.localStatus && String(message.body || '').toLowerCase().includes(term))
      .map((message) => message.id)
      .reverse();
  }, [visibleMessages]);
  const chatSearchMatches = useMemo(() => findInChat(chatSearch), [chatSearch, findInChat]);
  const chatSearchAt = Math.min(chatSearchIndex, Math.max(0, chatSearchMatches.length - 1));
  const searchChat = (value) => {
    setChatSearch(value);
    setChatSearchIndex(0);
    const found = findInChat(value);
    if (found.length) jumpToMessage(found[0]);
  };
  const stepChatSearch = (step) => {
    if (!chatSearchMatches.length) return;
    const next = (chatSearchAt + step + chatSearchMatches.length) % chatSearchMatches.length;
    setChatSearchIndex(next);
    jumpToMessage(chatSearchMatches[next]);
  };
  const openChatSearch = () => {
    setThreadMenuOpen(false);
    setGroupInfoOpen(false);
    setDirectInfoOpen(false);
    setChatSearchIndex(0);
    setChatSearch('');
  };
  // Pins, oldest first: shared ones, or this device's before the shared pins update.
  const activePinIds = chatPins.mode === 'shared' ? chatPins.ids
    : chatPins.mode === 'local' ? chatPrefs.pins[activeChatKey] || NO_PINS : NO_PINS;
  const pinnedIds = useMemo(() => new Set(activePinIds), [activePinIds]);
  // A pin further back than the loaded messages is read on its own, for the banner.
  const [pinnedExtra, setPinnedExtra] = useState({});
  const missingPinIds = loadingMessages ? '' : activePinIds.filter((id) => !messagesById.has(id) && !pinnedExtra[id]).join(',');
  useEffect(() => {
    if (!missingPinIds) return undefined;
    let alive = true;
    const ids = missingPinIds.split(',');
    const request = activeGroupId
      ? selectGroupMessages((columns) => supabase.from('group_messages').select(columns).eq('group_id', activeGroupId).in('id', ids))
      : selectDirectMessages((columns) => supabase.from('direct_messages').select(columns).in('id', ids)
        .or(`and(sender_id.eq.${userId},recipient_id.eq.${activeUserId}),and(sender_id.eq.${activeUserId},recipient_id.eq.${userId})`));
    void request.then(({ data }) => {
      if (!alive) return;
      const found = Object.fromEntries((data || []).map((row) => [row.id, row]));
      // Gone ones are remembered as such, so they are not asked for again.
      ids.forEach((id) => { if (!found[id]) found[id] = { id, gone: true }; });
      setPinnedExtra((current) => ({ ...current, ...found }));
    });
    return () => { alive = false; };
  }, [activeGroupId, activeUserId, missingPinIds, supabase, userId]);
  // Newest first, for the banner.
  const pinnedMessages = [...activePinIds].reverse()
    .map((id) => messagesById.get(id) || pinnedExtra[id])
    .filter((message) => message && !message.gone && !hiddenIds.has(message.id) && !(clearedUpTo && toMs(message.created_at) <= clearedUpTo));
  const pinBanner = pinnedMessages.map((message) => ({ id: message.id, snippet: messageSnippet(message) || 'Message' }));
  // Chat info's shared media leaves out what you deleted for yourself or cleared.
  const isHiddenInChat = useCallback((row) => hiddenIds.has(row.id) || Boolean(clearedUpTo && toMs(row.created_at) <= clearedUpTo), [clearedUpTo, hiddenIds]);
  // "Show in chat" from chat info: back to the chat, at that message.
  const showMessageFromInfo = (messageId) => {
    setGroupInfoOpen(false);
    setDirectInfoOpen(false);
    window.setTimeout(() => { if (!jumpToMessage(messageId)) toast('This message is further back in the chat.'); }, 60);
  };
  const menuMessage = actionMenu && !hiddenIds.has(actionMenu.id) ? messagesById.get(actionMenu.id) || null : null;
  const menuMine = menuMessage?.sender_id === userId;
  const editingMessage = editingMessageId ? messagesById.get(editingMessageId) || null : null;
  const composerHasContent = editingMessage ? Boolean(editDraft.trim()) : Boolean(draft.trim() || mediaFile);
  const groupTitle = activeGroup
    ? activeGroup.name || activeGroup.members.map((member) => member.profile?.username).filter(Boolean).join(', ')
    : '';
  const chatTitle = isGroupChat ? groupTitle || 'Group chat' : activeProfile?.full_name || profileLabel(activeProfile);
  const chatSubtitle = isGroupChat
    ? [activeGroup ? `${activeGroup.members.length} ${activeGroup.members.length === 1 ? 'member' : 'members'}` : '', activeGroup?.members.map((member) => member.profile?.username || 'member').join(', ')].filter(Boolean).join(' · ')
    : [activeProfile?.full_name && activeProfile?.username ? activeProfile.username : '', isOnlineVisible ? 'Active now' : ''].filter(Boolean).join(' · ');
  // Who is typing: in the open chat (header and the bubble at the end of the list), and in the
  // first Primary chats of the inbox, whose rows say "typing…" instead of the last message.
  const typingNow = useTypingWatch(supabase, [
    activeTypingTopic,
    ...primaryChats.slice(0, INBOX_TYPING_ROWS).map((thread) => dmTypingTopic(userId, thread.partnerId))
  ], userId);
  const activeTypers = (typingNow[activeTypingTopic] || []).filter((typer) => !blockedIds.includes(typer.userId) && (
    isGroupChat
      ? !activeGroup || activeGroup.members.some((member) => member.user_id === typer.userId)
      : typer.userId === activeUserId
  ));
  const groupSenderName = (id) => activeGroup?.members.find((member) => member.user_id === id)?.profile?.username
    || profiles.find((profile) => profile.id === id)?.username || 'Traveller';
  const typingText = typingLabel(activeTypers, {
    direct: !isGroupChat,
    nameOf: (id) => activeGroup?.members.find((member) => member.user_id === id)?.profile?.username || ''
  });
  const someoneTyping = activeTypers.length > 0;
  // The bubble comes into view when it appears, if you were reading the latest messages.
  useEffect(() => {
    if (someoneTyping) keepEndInView(messageListRef.current);
  }, [someoneTyping]);
  const replySender = replyMessage && replyMessage.sender_id !== userId
    ? profiles.find((profile) => profile.id === replyMessage.sender_id)
      || activeGroup?.members.find((member) => member.user_id === replyMessage.sender_id)?.profile
      || (isGroupChat ? null : activeProfile)
    : null;
  const replyTarget = !replyMessage ? ''
    : replyMessage.sender_id === userId ? 'Replying to yourself'
      : replySender ? `Replying to ${profileLabel(replySender)}` : 'Replying';

  return (
    <section className="relative flex h-full min-h-0 flex-col overflow-hidden bg-black text-white">
      {activeCall && (
        <div className="cp-keep-dark fixed inset-0 z-[120] flex flex-col bg-zinc-950">
          <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black">
            {activeCall.type === 'video' && (
              <>
                <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full object-contain" />
                <video ref={localVideoRef} autoPlay muted playsInline className="absolute bottom-5 right-5 h-32 w-24 rounded-xl bg-zinc-800 object-cover" />
              </>
            )}
            {activeCall.type === 'audio' && <><audio ref={remoteAudioRef} autoPlay playsInline /><div className="text-center"><div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-zinc-800"><Phone size={35} /></div><p className="mt-4 text-lg font-semibold">Audio call</p></div></>}
            <div className="absolute left-4 top-4 rounded-full bg-black/50 px-3 py-1 text-sm">{activeCall.status === 'calling' ? 'Calling…' : profileLabel(activeProfile)}</div>
            {watchItem && (
              <div className="cp-keep-dark absolute inset-0 z-10 flex flex-col bg-black">
                <header className="flex items-center justify-between p-3"><span className="truncate text-sm">{watchItem.caption || 'Watch together'}</span><button aria-label="Close shared media" onClick={() => setWatchItem(null)}><X size={20} /></button></header>
                <div className="flex min-h-0 flex-1 items-center justify-center">
                  {watchItem.type === 'reel' ? <video ref={watchVideoRef} src={watchItem.mediaUrl} controls playsInline className="max-h-full max-w-full" onPlay={(event) => { if (!remoteWatchControlRef.current) void publishSignal(activeCall.partnerId, { kind: 'watch-play', call_id: activeCall.callId, action: 'play', current_time: event.currentTarget.currentTime }); }} onPause={(event) => { if (!remoteWatchControlRef.current) void publishSignal(activeCall.partnerId, { kind: 'watch-play', call_id: activeCall.callId, action: 'pause', current_time: event.currentTarget.currentTime }); }} /> : <img decoding="async" src={watchItem.mediaUrl} alt={watchItem.caption || ''} className="max-h-full max-w-full object-contain" />}
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center justify-center gap-4 p-5">
            <button aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'} onClick={toggleMic} className="rounded-full bg-zinc-800 p-4"><Mic size={21} className={micMuted ? 'text-rose-400' : ''} /></button>
            {activeCall.type === 'video' && <button aria-label={cameraEnabled ? 'Turn camera off' : 'Turn camera on'} onClick={toggleCamera} className="rounded-full bg-zinc-800 p-4"><Camera size={21} /></button>}
            {activeCall.type === 'video' && <button aria-label="Switch camera" onClick={() => void switchCamera()} className="rounded-full bg-zinc-800 p-4"><Video size={21} /></button>}
            <button aria-label="Watch together" onClick={() => void loadWatchItems()} className="rounded-full bg-zinc-800 p-4"><ImagePlus size={21} /></button>
            <button aria-label="End call" onClick={() => void endCall()} className="rounded-full bg-rose-600 p-4"><Phone size={21} /></button>
          </div>
          {watchOpen && (
            <div className="absolute inset-x-0 bottom-20 z-20 max-h-[60%] overflow-y-auto rounded-t-[20px] border border-white/[0.08] bg-zinc-950 p-4">
              <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Watch together</h3><button type="button" onClick={() => setWatchOpen(false)} aria-label="Close watch together" className="cp-hit rounded-full text-cp-sub"><X size={18} /></button></div>
              <input value={watchSearch} onChange={(event) => setWatchSearch(event.target.value)} placeholder="Search public posts and Reels" className="mb-3 h-10 w-full rounded-lg bg-zinc-900 px-3 text-sm outline-none" />
              {watchItems.filter((item) => `${item.caption || ''} ${item.username || ''} ${item.location || ''}`.toLowerCase().includes(watchSearch.toLowerCase())).map((item) => (
                <button key={`${item.type}-${item.id}`} onClick={() => void selectWatchItem(item)} className="flex w-full items-center gap-3 border-b border-zinc-900 py-2 text-left">
                  {(item.coverUrl || item.mediaUrl) && <img src={item.coverUrl || item.mediaUrl} alt="" loading="lazy" decoding="async" className="h-12 w-12 rounded object-cover" />}
                  <span className="min-w-0 flex-1 truncate text-sm">{item.type === 'reel' ? 'Reel' : 'Post'} · {item.username || 'member'} · {item.caption}</span>
                </button>
              ))}
            </div>
          )}
          {callError && <p role="alert" className="px-4 pb-3 text-center text-xs text-rose-300">{callError}</p>}
        </div>
      )}

      {pendingCall && !activeCall && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/80 p-6">
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-zinc-800">{pendingCall.call_type === 'video' ? <Video /> : <Phone />}</div>
            <h2 className="mt-4 font-semibold">Incoming {pendingCall.call_type} call</h2>
            <p className="mt-1 text-sm text-zinc-400">{profiles.find((profile) => profile.id === pendingCall.from_id)?.username || 'Account'}</p>
            <div className="mt-5 flex justify-center gap-3"><button onClick={() => void declineCall()} className="rounded-lg bg-zinc-800 px-5 py-2 text-sm cp-hit">Decline</button><button onClick={() => void acceptCall()} className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold cp-hit">Accept</button></div>
          </div>
        </div>
      )}

      {!conversationOpen && (
        <header className="flex h-14 shrink-0 items-center justify-between px-4">
          <h1 className="m-0 min-w-0 truncate text-xl font-bold tracking-[-0.02em]">{currentUsername || 'Messages'}</h1>
        </header>
      )}

      {!activeUserId && !activeGroupId && (
        <>
          {quickChats.length > 0 && (
            <div data-quick-chats="" role="group" aria-label="Your chats" className="no-scrollbar flex shrink-0 items-start gap-4 overflow-x-auto overscroll-x-contain px-4 pb-2 pt-1">
              {quickChats.map(({ id, profile, note, online }) => (
                <button key={id} type="button" data-quick-chat={id} onClick={() => openDirectChat(id)} className="w-16 shrink-0 text-center">
                  <span className={`relative mx-auto flex h-14 w-14 items-center justify-center overflow-hidden rounded-full bg-cp-raised text-sm font-semibold ${note ? 'ring-2 ring-[#2563EB]/70 ring-offset-2 ring-offset-cp-bg' : online ? 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-cp-bg' : ''}`}>
                    {profile?.avatar_url
                      ? <img src={profile.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      : (profile?.username || profile?.full_name || '?').slice(0, 1).toUpperCase()}
                  </span>
                  {note && <span className="mt-1.5 block truncate text-[11px]">{note}</span>}
                  <span className={`block truncate text-[11px] ${note ? 'text-cp-faint' : 'mt-1.5 text-cp-sub'}`}>{profileLabel(profile)}</span>
                </button>
              ))}
            </div>
          )}
          <label className="relative mx-4 mb-2 mt-1 block shrink-0">
            <Search size={16} strokeWidth={1.75} className="absolute left-3.5 top-3 text-cp-faint" />
            <input id="cp-inbox-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" aria-label="Search people and chats" className="cp-input h-10 w-full rounded-full pl-10 pr-4 text-[15px]" />
          </label>
          {search && profileResults.length > 0 && (
            <div className="max-h-44 shrink-0 overflow-y-auto border-b border-cp-line">
              {profileResults.map((profile) => (
                <div key={profile.id} className="flex items-center gap-2 px-4 py-2">
                  <button onClick={() => openDirectChat(profile.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-zinc-800">{profile.avatar_url ? <img src={profile.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : profile.username?.slice(0, 1).toUpperCase()}</span>
                    <span className="truncate text-sm">{profileLabel(profile)}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
          {search && profileResults.length === 0 && <p className="px-4 pb-2 text-xs text-cp-faint">No accounts match.</p>}
          <div className="flex shrink-0 border-b border-cp-line">
            {['Primary', 'Groups', 'Requests'].map((filter) => (
              <button key={filter} onClick={() => setTab(filter)} className={`relative min-h-11 flex-1 py-3 text-[13px] font-semibold transition-colors ${tab === filter ? 'text-cp-ink' : 'text-cp-faint'}`}>
                {filter}
                <span aria-hidden className={`absolute inset-x-6 bottom-0 h-0.5 rounded-full bg-cp-ink transition-opacity ${tab === filter ? 'opacity-100' : 'opacity-0'}`} />
                {filter === 'Requests' && pendingRequests.length > 0 && (
                  <span data-requests-badge="" aria-label={`${pendingRequests.length} new`} className="ml-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#2563EB] px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums text-white">{pendingRequests.length}</span>
                )}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="flex min-h-0 flex-1">
        {(!activeUserId && !activeGroupId) && (
          <aside className="min-h-0 w-full overflow-y-auto">
            {tab === 'Primary' && pendingRequests.length > 0 && (
              <button type="button" onClick={() => setTab('Requests')} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-white/[0.04]">
                <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-cp-raised text-cp-ink"><MessagesIcon size={22} strokeWidth={1.75} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-white">Message requests</span>
                  <span className="block truncate text-[13px] text-cp-sub">{pendingRequests.length === 1 ? '1 new request' : `${pendingRequests.length} new requests`}</span>
                </span>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#2563EB]" aria-hidden />
              </button>
            )}
            {tab === 'Primary' && primaryThreads.map((thread) => {
              const chatKey = `user:${thread.partnerId}`;
              return (
                <InboxThreadRow
                  key={thread.partnerId}
                  thread={thread}
                  online={onlinePals.some((profile) => profile.id === thread.partnerId)}
                  unread={unreadByChat ? unreadByChat[chatKey] > 0 : thread.unread}
                  pinned={Boolean(inbox.pinned[chatKey])}
                  muted={inbox.muted.has(chatKey)}
                  typing={Boolean(typingNow[dmTypingTopic(userId, thread.partnerId)]?.some((typer) => typer.userId === thread.partnerId))}
                  onOpen={openDirectChat}
                  onActions={openChatSheet}
                />
              );
            })}
            {tab === 'Groups' && (
              <button type="button" data-new-group="" onClick={() => setGroupComposerOpen(true)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-white/5 active:bg-white/[0.07]">
                <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-cp-raised text-cp-ink"><Plus size={22} strokeWidth={1.75} /></span>
                <span className="min-w-0 flex-1 text-[15px] font-semibold text-white">New group</span>
              </button>
            )}
            {tab === 'Groups' && visibleGroups.map((group) => (
              <button key={group.id} data-group-row={group.id} onClick={() => openGroupChat(group.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/5 active:bg-white/[0.04]">
                <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-cp-raised">{group.avatar_url ? <img src={group.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <Users size={21} strokeWidth={1.75} />}</span>
                <span className="min-w-0 flex-1"><span className={`block truncate text-[15px] ${unreadByChat?.[`group:${group.id}`] > 0 ? 'font-bold' : 'font-semibold'}`}>{group.name || group.members.map((member) => member.profile?.username).filter(Boolean).join(', ')}</span><span className="block truncate text-[13px] text-cp-sub">{(group.lastMessage && !hiddenIds.has(group.lastMessage.id) && toMs(group.lastMessage.created_at) > (inbox.cleared[`group:${group.id}`] || 0) && richSnippet(group.lastMessage)) || `${group.members.length} members`}</span></span>
                {inbox.muted.has(`group:${group.id}`) && <BellOff size={14} strokeWidth={2} role="img" aria-label="Muted" className="shrink-0 text-zinc-500" />}
                {unreadByChat?.[`group:${group.id}`] > 0 && <span aria-label="Unread" className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#2563EB]" />}
              </button>
            ))}
            {tab === 'Requests' && visibleRequests.map((request) => (
              <article key={request.id} data-request-row={request.profile?.username || request.partnerId} className="border-b border-cp-line px-4 py-3">
                <button type="button" onClick={() => openDirectChat(request.partnerId)} aria-label={`Open request from ${profileLabel(request.profile)}`} className="flex w-full items-center gap-3 text-left">
                  <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-cp-raised">{request.profile?.avatar_url ? <img src={request.profile.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : request.profile?.username?.slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{profileLabel(request.profile)}</span><span className="block truncate text-[13px] text-cp-sub">{request.body || 'Sent you a message'}</span></span>
                </button>
                <div className="mt-3 flex gap-2">
                  <button onClick={() => void acceptRequest(request)} className="h-9 flex-1 rounded-full bg-[#2563EB] text-[13px] font-semibold text-white">Accept</button>
                  <button onClick={() => deleteRequest(request)} className="h-9 flex-1 rounded-full bg-cp-raised text-[13px] font-semibold">Delete</button>
                  <button onClick={() => void blockChatPartner(request.partnerId, request.profile)} className="h-9 flex-1 rounded-full bg-cp-raised text-[13px] font-semibold text-rose-400">Block</button>
                </div>
              </article>
            ))}
            {loading && <SkeletonGroup label="Loading messages"><ListRowSkeleton rows={6} /></SkeletonGroup>}
            {!loading && inboxError && (tab === 'Primary' ? primaryThreads : tab === 'Groups' ? visibleGroups : visibleRequests).length === 0 && (
              <EmptyState
                icon={MessagesIcon}
                title="Couldn't load messages"
                description={inboxError}
                actionLabel="Try again"
                onAction={() => void loadInbox({ mode: 'explicit' })}
              />
            )}
            {!loading && !inboxError && inboxWaiting && (
              <EmptyState
                icon={WifiOff}
                title="Still connecting…"
                description="Your chats appear once you're back online."
                actionLabel="Try again"
                onAction={() => void loadInbox({ mode: 'explicit' })}
              />
            )}
            {!loading && !inboxError && !inboxWaiting && tab === 'Primary' && primaryThreads.length === 0 && (
              <EmptyState
                icon={MessagesIcon}
                title="No messages yet"
                description="Search for a traveller to start a conversation."
                actionLabel="Find people"
                onAction={() => document.getElementById('cp-inbox-search')?.focus()}
              />
            )}
            {!loading && !inboxError && !inboxWaiting && tab === 'Groups' && visibleGroups.length === 0 && (
              <div className="px-6 py-10 text-center">
                <p className="text-sm text-cp-faint">{search ? 'No groups match.' : 'No group chats yet.'}</p>
                <button type="button" onClick={() => setGroupComposerOpen(true)} className="mt-4 rounded-full bg-[#2563EB] px-5 py-2.5 text-xs font-bold text-white transition active:scale-95">Create group</button>
              </div>
            )}
            {!loading && !inboxError && !inboxWaiting && tab === 'Requests' && visibleRequests.length === 0 && <p className="px-6 py-12 text-center text-sm text-cp-faint">No message requests.</p>}
          </aside>
        )}

        {conversationOpen && (
          <section aria-label="Conversation" data-bubble-theme={chatTheme.id} className="flex min-h-0 w-full flex-col">
            <header className="cp-chat-top relative z-20 flex shrink-0 items-center gap-1 border-b border-white/[0.06] bg-black pb-2 pl-1 pr-1.5">
              <button type="button" aria-label="Back to inbox" onClick={closeConversation} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 active:bg-white/15 cp-hit"><ArrowLeft size={22} /></button>
              <button
                type="button"
                disabled={isGroupChat && !activeGroup}
                onClick={() => (isGroupChat ? setGroupInfoOpen(true) : setDirectInfoOpen(true))}
                aria-label={isGroupChat ? `${chatTitle}: group info` : `${chatTitle}: chat info`}
                data-chat-header-target=""
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-0.5 pr-2 text-left disabled:cursor-default"
              >
                <span className="relative shrink-0">
                  <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-sm font-semibold">
                    {isGroupChat ? (activeGroup?.avatar_url ? <img src={activeGroup.avatar_url} alt="" decoding="async" className="h-full w-full object-cover" /> : <Users size={17} />) : activeProfile?.avatar_url
                      ? <img src={activeProfile.avatar_url} alt="" decoding="async" className="h-full w-full object-cover" />
                      : (activeProfile?.username || activeProfile?.full_name || '?').slice(0, 1).toUpperCase()}
                  </span>
                  {isOnlineVisible && <i className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-black bg-emerald-500" />}
                </span>
                <span className="min-w-0">
                  <span data-chat-title="true" className="block truncate text-[15px] font-semibold leading-tight text-white">{chatTitle}</span>
                  {typingText
                    ? <span data-chat-typing="true" className="cp-typing-text block truncate text-xs font-medium leading-tight text-cp-link-soft">{typingText}</span>
                    : chatSubtitle && <span data-chat-subtitle="true" className="block truncate text-xs leading-tight text-zinc-400">{chatSubtitle}</span>}
                </span>
              </button>
              {FEATURES.calls && !isGroupChat && <><button aria-label="Start audio call" onClick={() => void startCall('audio')} className="p-2"><Phone size={19} /></button><button aria-label="Start video call" onClick={() => void startCall('video')} className="p-2"><Video size={20} /></button></>}
              <div className="relative shrink-0">
                <button type="button" aria-label="More chat options" aria-haspopup="menu" aria-expanded={threadMenuOpen} onClick={() => setThreadMenuOpen((open) => !open)} className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${threadMenuOpen ? 'bg-white/10 text-white' : 'text-zinc-200'} cp-hit`}><MoreHorizontal size={22} /></button>
                {threadMenuOpen && (
                  <>
                    <div aria-hidden="true" className="fixed inset-0 z-30" onClick={() => setThreadMenuOpen(false)} />
                    <div role="menu" aria-label="Chat options" className="cp-pop-in absolute right-0 top-full z-40 mt-1 w-56 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-[0_12px_40px_rgba(0,0,0,0.6)]" style={{ transformOrigin: 'top right' }}>
                      {isGroupChat && activeGroup && (
                        <button type="button" role="menuitem" onClick={() => { setThreadMenuOpen(false); setGroupInfoOpen(true); }} className="flex w-full items-center justify-between px-4 py-3 text-left text-[15px] text-zinc-100 hover:bg-white/[0.06]">
                          <span>Group info</span><Info size={18} strokeWidth={1.9} className="text-zinc-300" />
                        </button>
                      )}
                      {!isGroupChat && (
                        <button type="button" role="menuitem" data-menu-chat-info="" onClick={() => { setThreadMenuOpen(false); setDirectInfoOpen(true); }} className="flex w-full items-center justify-between px-4 py-3 text-left text-[15px] text-zinc-100 hover:bg-white/[0.06]">
                          <span>Chat info</span><Info size={18} strokeWidth={1.9} className="text-zinc-300" />
                        </button>
                      )}
                      {!isGroupChat && typeof onOpenProfile === 'function' && (
                        <button type="button" role="menuitem" onClick={() => { setThreadMenuOpen(false); onOpenProfile(activeUserId); }} className="flex w-full items-center justify-between px-4 py-3 text-left text-[15px] text-zinc-100 hover:bg-white/[0.06]">
                          <span>View profile</span><UserRound size={18} strokeWidth={1.9} className="text-zinc-300" />
                        </button>
                      )}
                      <button type="button" role="menuitem" data-menu-search="" onClick={openChatSearch} className="flex w-full items-center justify-between px-4 py-3 text-left text-[15px] text-zinc-100 hover:bg-white/[0.06]">
                        <span>Search in chat</span><Search size={18} strokeWidth={1.9} className="text-zinc-300" />
                      </button>
                      <button type="button" role="menuitem" data-menu-wallpaper="" onClick={() => { setThreadMenuOpen(false); setWallpaperOpen(true); }} className="flex w-full items-center justify-between px-4 py-3 text-left text-[15px] text-zinc-100 hover:bg-white/[0.06]">
                        <span>Theme & wallpaper</span><Palette size={18} strokeWidth={1.9} className="text-zinc-300" />
                      </button>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={inbox.muted.has(activeChatKey)}
                        onClick={() => {
                          setThreadMenuOpen(false);
                          setChatMuted(activeChatKey, !inbox.muted.has(activeChatKey), isGroupChat ? chatTitle : profileLabel(activeProfile));
                        }}
                        className="flex w-full items-center justify-between px-4 py-3 text-left text-[15px] text-zinc-100 hover:bg-white/[0.06]"
                      >
                        <span>Mute notifications</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${inbox.muted.has(activeChatKey) ? 'bg-[#2563EB] text-white' : 'bg-zinc-800 text-zinc-400'}`}>{inbox.muted.has(activeChatKey) ? 'On' : 'Off'}</span>
                      </button>
                      <button type="button" role="menuitemcheckbox" aria-checked={vanishMode} onClick={() => { setVanishMode((value) => !value); setThreadMenuOpen(false); }} className="flex w-full items-center justify-between px-4 py-3 text-left text-[15px] text-zinc-100 hover:bg-white/[0.06]">
                        <span>Vanish mode</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${vanishMode ? 'bg-violet-600 text-white' : 'bg-zinc-800 text-zinc-400'}`}>{vanishMode ? 'On' : 'Off'}</span>
                      </button>
                      {!isGroupChat && (
                        <>
                          <button type="button" role="menuitem" onClick={() => { setThreadMenuOpen(false); setChatSheet({ partnerId: activeUserId, view: 'block' }); }} className="flex w-full items-center justify-between px-4 py-3 text-left text-[15px] text-zinc-100 hover:bg-white/[0.06]">
                            <span>Block</span><Ban size={18} strokeWidth={1.9} className="text-zinc-300" />
                          </button>
                          <button type="button" role="menuitem" onClick={() => { setThreadMenuOpen(false); setChatSheet({ partnerId: activeUserId, view: 'delete' }); }} className="flex w-full items-center justify-between px-4 py-3 text-left text-[15px] font-semibold text-rose-400 hover:bg-white/[0.06]">
                            <span>Delete chat</span><Trash2 size={18} strokeWidth={1.9} className="text-rose-400" />
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            </header>
            {chatSearch !== null && (
              <div data-chat-search="" className="flex shrink-0 items-center gap-1 border-b border-white/[0.06] bg-black py-1.5 pl-3.5 pr-1.5">
                <Search size={16} aria-hidden className="shrink-0 text-zinc-500" />
                <input
                  autoFocus
                  value={chatSearch}
                  onChange={(event) => searchChat(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') { event.preventDefault(); stepChatSearch(1); }
                    if (event.key === 'Escape') { event.preventDefault(); setChatSearch(null); }
                  }}
                  placeholder="Search in this chat"
                  aria-label="Search in this chat"
                  className="min-w-0 flex-1 bg-transparent px-1.5 py-1.5 text-sm text-white outline-none placeholder:text-zinc-500"
                />
                <span aria-live="polite" data-chat-search-count="" className="shrink-0 px-1 text-xs tabular-nums text-zinc-400">
                  {chatSearchMatches.length ? `${chatSearchAt + 1} of ${chatSearchMatches.length}` : chatSearch.trim() ? 'No results' : ''}
                </span>
                <button type="button" aria-label="Older match" disabled={!chatSearchMatches.length} onClick={() => stepChatSearch(1)} className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 disabled:opacity-30 cp-hit"><ChevronUp size={18} /></button>
                <button type="button" aria-label="Newer match" disabled={!chatSearchMatches.length} onClick={() => stepChatSearch(-1)} className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 disabled:opacity-30 cp-hit"><ChevronDown size={18} /></button>
                <button type="button" aria-label="Close search" onClick={() => setChatSearch(null)} className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 cp-hit"><X size={17} /></button>
              </div>
            )}
            <PinnedBanner key={activeChatKey} pins={pinBanner} onJump={(id) => { if (!jumpToMessage(id)) toast('This message is further back in the chat.'); }} />
            {vanishMode && <p className="shrink-0 bg-violet-950/50 px-3 py-1.5 text-center text-[10px] text-violet-200">Vanish mode is on. Messages are cleared when you leave this chat.</p>}
            {chatFailure && (
              <div role="alert" className="shrink-0 border-b border-rose-400 bg-rose-600 px-3 py-2.5 text-xs text-white">
                <div className="flex items-start gap-2">
                  <p className="min-w-0 flex-1 text-[13px] font-bold">{chatFailure.title || 'Message not sent'}</p>
                  <button type="button" aria-label="Dismiss error" onClick={() => setSendFailure(null)} className="-m-1 shrink-0 p-1 text-white"><X size={16} /></button>
                </div>
                <p className="mt-1 break-words font-mono text-[11px] font-semibold">
                  {chatFailure.code ? `${chatFailure.code}: ` : ''}{chatFailure.message}
                </p>
                {chatFailure.details && <p className="mt-0.5 break-words font-mono text-[11px] text-rose-50">Details: {chatFailure.details}</p>}
                {chatFailure.hint && <p className="mt-0.5 break-words font-mono text-[11px] text-rose-50">Hint: {chatFailure.hint}</p>}
                {chatFailure.help && <p className="mt-1 text-[11px] text-rose-50">{chatFailure.help}</p>}
              </div>
            )}
            <div ref={messageListRef} data-message-list="true" data-wallpaper={chatWallpaper?.scope} style={wallpaperStyle(chatWallpaper, chatWallpaperUrl)} className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-3">
              {loadingMessages && visibleMessages.length === 0 && (
                <SkeletonGroup label="Loading conversation" className="space-y-3">
                  <Skeleton className="h-10 w-3/5 rounded-2xl rounded-bl-md" />
                  <Skeleton className="ml-auto h-10 w-1/2 rounded-2xl rounded-br-md" />
                  <Skeleton className="h-14 w-2/3 rounded-2xl rounded-bl-md" />
                </SkeletonGroup>
              )}
              {!loadingMessages && visibleMessages.length === 0 && <EmptyState icon={MessagesIcon} title="No messages yet" description={sendBlocked ? 'You can’t start a chat here right now.' : 'Say hi. Ask about dates, budget, or how they’re getting there.'} className="py-10" />}
              {visibleMessages.map((message, index) => {
                const mine = message.sender_id === userId;
                const parent = message.reply_to_id ? messagesById.get(message.reply_to_id) : null;
                const reply = parent && !hiddenIds.has(parent.id) ? parent : null;
                // In a group, who wrote it, above the first of their messages in a row.
                const startsRun = index === 0 || visibleMessages[index - 1].sender_id !== message.sender_id;
                const senderName = isGroupChat && !mine && startsRun ? groupSenderName(message.sender_id) : '';
                return (
                  <ChatMessage
                    key={message.id}
                    message={message}
                    mine={mine}
                    reply={reply}
                    replyIsMine={reply?.sender_id === userId}
                    editing={editingMessageId === message.id}
                    pinned={pinnedIds.has(message.id)}
                    highlighted={highlightedMessageId === message.id}
                    senderName={senderName}
                    readReceiptsEnabled={readReceiptsEnabled}
                    userId={userId}
                    votePending={votingId === message.id}
                    onVotePoll={votePoll}
                    onOpenTrip={onOpenTrip}
                    onOpenImage={openMessageImage}
                    onVideoPlay={markVideoViewed}
                    onRetry={retryMessage}
                    onDiscard={discardMessage}
                    onOpenActions={openMessageActions}
                    onJumpToMessage={jumpToMessage}
                    onSwipeReply={openRequest || sendBlocked ? null : startReply}
                    storyThumb={message.story_id ? storyThumbs[message.story_id] || null : null}
                  />
                );
              })}
              {someoneTyping && <TypingBubble label={isGroupChat ? typingText : `${chatTitle} is typing`} />}
              <div ref={scrollRef} />
            </div>
            <div className="cp-chat-bottom shrink-0 bg-black px-2 pt-1.5">
              {error && !chatFailure && <p role="alert" className="px-2 pb-1.5 text-xs text-rose-300">{error}</p>}
              {replyMessage && !editingMessage && (
                <div data-reply-bar="true" className="cp-quote mb-1.5 flex items-center gap-2.5 rounded-2xl bg-zinc-900 px-3 py-2">
                  <CornerUpLeft size={16} className="cp-bubble-accent shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-zinc-200">{replyTarget}</p>
                    <p className="truncate text-xs text-zinc-400">{messageSnippet(replyMessage)}</p>
                  </div>
                  <button type="button" onClick={() => setReplyMessage(null)} aria-label="Cancel reply" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 cp-hit"><X size={16} /></button>
                </div>
              )}
              {editingMessage && (
                <div data-edit-bar="true" className="mb-1.5 flex items-center gap-2.5 rounded-2xl bg-zinc-900 px-3 py-2">
                  <Pencil size={15} className="shrink-0 text-amber-300" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-zinc-200">Editing message</p>
                    <p className="truncate text-xs text-zinc-400">{editingMessage.body}</p>
                  </div>
                  <button type="button" onClick={cancelEdit} aria-label="Cancel editing" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 cp-hit"><X size={16} /></button>
                </div>
              )}
              {openRequest ? (
                <div data-request-bar="" role="group" aria-label="Message request" className="px-2 pb-1 pt-1.5">
                  <p className="px-2 text-center text-[13px] font-semibold text-white">{profileLabel(openRequest.profile)} wants to message you</p>
                  <p className="mt-0.5 px-2 text-center text-[11px] leading-snug text-zinc-400">Accept to reply and move this chat to Primary. Delete removes it from your requests.</p>
                  <div className="mt-2.5 flex gap-2">
                    <button type="button" onClick={() => void blockChatPartner(openRequest.partnerId, openRequest.profile)} className="h-10 flex-1 rounded-xl bg-zinc-900 text-xs font-bold text-rose-300 transition active:scale-95">Block</button>
                    <button type="button" onClick={() => deleteRequest(openRequest)} className="h-10 flex-1 rounded-xl bg-zinc-900 text-xs font-bold text-white transition active:scale-95">Delete</button>
                    <button type="button" onClick={() => void acceptRequest(openRequest)} className="h-10 flex-1 rounded-xl bg-[#2563EB] text-xs font-bold text-white transition active:scale-95">Accept</button>
                  </div>
                </div>
              ) : sendBlocked ? (
                <p role="status" className="px-4 py-3 text-center text-xs text-zinc-400">
                  {dmUnavailableText(activeThread.reason, activeProfile)}
                </p>
              ) : (
                <ChatComposer
                  ref={composerRef}
                  inputRef={composerInputRef}
                  value={editingMessage ? editDraft : draft}
                  onChange={(text) => {
                    if (editingMessage) {
                      setEditDraft(text);
                      return;
                    }
                    setDraft(text);
                    if (typingIndicatorRef.current !== false && !sendBlocked) typingDraft(text);
                  }}
                  onBlur={stopTyping}
                  onSubmit={(event) => {
                    if (editingMessage) {
                      event.preventDefault();
                      void editMessage(editingMessage);
                    } else {
                      void sendMessage(event);
                    }
                  }}
                  ariaLabel={editingMessage ? 'Edit message' : 'Message'}
                  placeholder={editingMessage ? 'Edit message…' : recording ? 'Recording voice note…' : mediaFile ? 'Add a caption…' : 'Message…'}
                  canSend={composerHasContent}
                  sending={sending}
                  editing={Boolean(editingMessage)}
                  recording={recording}
                  onToggleRecording={() => void toggleRecording()}
                  pending={mediaFile ? { file: mediaFile, kind: pendingKindOf(mediaFile) } : null}
                  pendingExtra={!activeGroupId && mediaFile && /^(image|video)\//.test(mediaFile.type) ? (
                    <label className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-zinc-300"><input type="checkbox" checked={viewOnce} onChange={(event) => setViewOnce(event.target.checked)} />View once</label>
                  ) : null}
                  onClearPending={() => { setMediaFile(null); setViewOnce(false); }}
                  onFile={(picked) => void uploadMedia(picked)}
                  onOpenAttachments={() => setRichSheet('attach')}
                />
              )}
            </div>
          </section>
        )}
        {menuMessage && (
          <MessageActionsOverlay
            key={menuMessage.id}
            message={menuMessage}
            anchor={actionMenu.anchor}
            mine={menuMine}
            myReaction={Object.entries(menuMessage.reactions || {}).find(([, voters]) => (voters || []).includes(userId))?.[0] || ''}
            canCopy={Boolean(menuMessage.body) && menuMessage.media_type !== 'audio'}
            canEdit={menuMine && Boolean(menuMessage.body) && !['poll', 'location', 'trip', 'file'].includes(menuMessage.message_type) && !['audio', 'file'].includes(menuMessage.media_type) && now - new Date(menuMessage.created_at).getTime() <= EDIT_WINDOW_MS}
            canDeleteForEveryone={menuMine}
            pinned={pinnedIds.has(menuMessage.id)}
            timeLabel={formatMessageMoment(menuMessage.created_at, now)}
            bubbleTheme={chatTheme.id}
            senderLabel={isGroupChat && !menuMine ? groupSenderName(menuMessage.sender_id) : ''}
            onReact={(emoji) => void updateReaction(menuMessage, emoji)}
            onReply={() => startReply(menuMessage)}
            onCopy={() => void copyMessage(menuMessage)}
            onEdit={() => startEdit(menuMessage)}
            onTogglePin={() => togglePin(activeChatKey, menuMessage.id, !pinnedIds.has(menuMessage.id))}
            onDeleteForYou={() => deleteForYou(menuMessage)}
            onDeleteForEveryone={() => void deleteForEveryone(menuMessage)}
            onClose={closeMessageActions}
          />
        )}
        {chatSheet && (() => {
          const { partnerId, view } = chatSheet;
          const chatKey = `user:${partnerId}`;
          const thread = threads.find((item) => item.partnerId === partnerId) || null;
          const profile = thread?.profile || profiles.find((item) => item.id === partnerId) || null;
          const unread = unreadByChat ? unreadByChat[chatKey] > 0 : Boolean(thread?.unread);
          const closeSheet = () => { if (!chatSheetBusy) setChatSheet(null); };
          return (
            <ChatActionsSheet
              profile={profile}
              view={view}
              busy={chatSheetBusy}
              pinned={Boolean(inbox.pinned[chatKey])}
              muted={inbox.muted.has(chatKey)}
              unread={unread}
              onView={(next) => setChatSheet({ partnerId, view: next })}
              onTogglePin={() => {
                const on = !inbox.pinned[chatKey];
                inbox.setPinned(chatKey, on);
                setChatSheet(null);
                toast(on ? 'Chat pinned.' : 'Chat unpinned.');
              }}
              onToggleMute={() => {
                setChatSheet(null);
                setChatMuted(chatKey, !inbox.muted.has(chatKey), profileLabel(profile));
              }}
              onToggleUnread={() => {
                setChatSheet(null);
                if (unread) {
                  inbox.setUnread(chatKey, false);
                  onMarkChatRead?.(chatKey);
                } else {
                  inbox.setUnread(chatKey, true);
                }
              }}
              onDelete={() => deleteChat(partnerId)}
              onBlock={() => void blockChatPartner(partnerId, profile)}
              onClose={closeSheet}
            />
          );
        })()}
      </div>
      {callError && !activeCall && <p role="alert" className="shrink-0 px-4 py-1 text-center text-xs text-rose-300">{callError}</p>}
      {groupInfoOpen && isGroupChat && activeGroup && (
        <GroupInfoScreen
          key={activeGroup.id}
          supabase={supabase}
          userId={userId}
          group={activeGroup}
          title={chatTitle}
          candidates={groupCandidates}
          blockedIds={blockedIds}
          muted={inbox.muted.has(activeChatKey)}
          vanishMode={vanishMode}
          backRef={groupInfoBackRef}
          wallpaperLabel={appearanceSummary(chatWallpaper, chatTheme)}
          onOpenWallpaper={() => setWallpaperOpen(true)}
          sharedSection={(
            <SharedChatContent
              supabase={supabase}
              chat={{ kind: 'group', id: activeGroup.id }}
              isHidden={isHiddenInChat}
              onShowMessage={showMessageFromInfo}
              onOpenTrip={typeof onOpenTrip === 'function' ? (tripId) => { setGroupInfoOpen(false); onOpenTrip(tripId); } : null}
            />
          )}
          onToggleVanish={() => {
            const on = !vanishMode;
            setVanishMode(on);
            toast(on ? 'Disappearing messages on. They clear when you leave the chat.' : 'Disappearing messages off.');
          }}
          onSearch={openChatSearch}
          onMessageMember={(profileId) => openDirectChat(profileId)}
          onClearChat={() => {
            const chatKey = activeChatKey;
            let upTo = toMs(activeGroup.lastMessage?.created_at);
            messages.forEach((message) => { if (!message.localStatus) upTo = Math.max(upTo, toMs(message.created_at)); });
            inbox.clearChat(chatKey, upTo);
            onMarkChatRead?.(chatKey);
            toast('Chat cleared.');
          }}
          onClose={() => setGroupInfoOpen(false)}
          onToggleMute={() => setChatMuted(activeChatKey, !inbox.muted.has(activeChatKey), chatTitle)}
          onOpenProfile={typeof onOpenProfile === 'function' ? (profileId) => { setGroupInfoOpen(false); onOpenProfile(profileId); } : null}
          onGroupChanged={(change) => {
            const groupId = activeGroup.id;
            setGroups((previous) => previous.map((group) => (group.id === groupId ? change(group) : group)));
            void loadInbox();
          }}
          onGone={(kind) => {
            const groupId = activeGroup.id;
            setGroups((previous) => previous.filter((group) => group.id !== groupId));
            closeConversation();
            setTab('Groups');
            toast(kind === 'deleted' ? `“${chatTitle}” was deleted.` : `You left “${chatTitle}”.`);
            void loadInbox();
          }}
          onToast={(text, type) => toast(text, type)}
        />
      )}
      {directInfoOpen && conversationOpen && !isGroupChat && activeUserId && (
        <DirectChatInfo
          key={activeUserId}
          supabase={supabase}
          userId={userId}
          partnerId={activeUserId}
          profile={activeProfile}
          online={isOnlineVisible}
          muted={inbox.muted.has(activeChatKey)}
          vanishMode={vanishMode}
          appearance={appearanceSummary(chatWallpaper, chatTheme)}
          backRef={directInfoBackRef}
          isHidden={isHiddenInChat}
          onClose={() => setDirectInfoOpen(false)}
          onViewProfile={typeof onOpenProfile === 'function' ? () => { setDirectInfoOpen(false); onOpenProfile(activeUserId); } : null}
          onSearch={openChatSearch}
          onToggleMute={() => setChatMuted(activeChatKey, !inbox.muted.has(activeChatKey), profileLabel(activeProfile))}
          onToggleVanish={() => {
            const on = !vanishMode;
            setVanishMode(on);
            toast(on ? 'Vanish mode on. Messages clear when you leave the chat.' : 'Vanish mode off.');
          }}
          onOpenTheme={() => setWallpaperOpen(true)}
          onBlock={() => { setDirectInfoOpen(false); setChatSheet({ partnerId: activeUserId, view: 'block' }); }}
          onDelete={() => { setDirectInfoOpen(false); setChatSheet({ partnerId: activeUserId, view: 'delete' }); }}
          onShowMessage={showMessageFromInfo}
          onOpenTrip={typeof onOpenTrip === 'function' ? (tripId) => { setDirectInfoOpen(false); onOpenTrip(tripId); } : null}
        />
      )}
      {wallpaperOpen && conversationOpen && (
        <ChatWallpaperSheet userId={userId} chatKey={activeChatKey} onClose={() => setWallpaperOpen(false)} onToast={(text) => toast(text)} />
      )}
      {richSheet === 'attach' && <AttachmentSheet onPick={pickAttachment} onClose={() => setRichSheet(null)} />}
      {richSheet === 'poll' && <PollBuilderSheet busy={richBusy} onSubmit={(poll) => void sendPoll(poll)} onClose={() => setRichSheet(null)} />}
      {richSheet === 'location' && <LocationSheet busy={richBusy} onSend={(place) => void sendLocation(place)} onClose={() => setRichSheet(null)} />}
      {richSheet === 'trip' && <TripPickerSheet supabase={supabase} userId={userId} busy={richBusy} onPick={(trip) => void sendTrip(trip)} onClose={() => setRichSheet(null)} />}
      {lightbox && <MediaLightbox media={lightbox} onClose={() => setLightbox(null)} />}
      {groupComposerOpen && (
        <CreateGroupSheet
          supabase={supabase}
          userId={userId}
          candidates={groupCandidates}
          blockedIds={blockedIds}
          busy={sending}
          onClose={() => setGroupComposerOpen(false)}
          onCreate={createGroup}
        />
      )}
    </section>
  );
}
