import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BarChart3, Bookmark, EyeOff, Flag, FolderPlus, History, Hourglass, Link2, PencilLine, RotateCcw, SlidersHorizontal, Trash2, UserX, X } from 'lucide-react';
import ReelsIcon from './ReelsIcon';
import { supabase } from './supabase';
import { EmptyState, Sheet, Skeleton, SkeletonGroup } from './travelUi';
import { ui } from './travelTheme';
import { userError } from './userMessages';
import { useDevicePrefs } from './devicePrefs';
import ReelCard from './reels/ReelCard';
import { CustomizeFeedSheet, ReelsTopBar } from './reels/ReelsFeedControls';
import {
  REEL_PAGE_SIZE, categoryLabel, deleteOwnReel, fetchReelCards, fetchReelsFeed, isReelId, profileIdByUsername,
  recordQualifiedReelView, recordReelShare, recordReelView, reelLink, resetRecommendations, sendReelFeedback, setFollow, setReelLike,
  setReelRepost, setReelSave, undoReelFeedback, unmuteCreator
} from './reels/reelsApi';
import { useDailyWatch, usePageVisible, useReelPrefs } from './reels/reelsHooks';
import { useBackLayer } from './backStack';
import { useHiddenAuthors } from './hiddenAuthors';
import { AD_PLACEMENTS, slotsBefore, useSponsoredCards, withSponsoredSlots } from './monetization/AdSlotConfig';
import NativeAdCard from './monetization/NativeAdCard';

import ReelCompanion from './reels/ReelCompanion';
import { useWideLayout } from './desktop/wide';

const ReelCommentsSheet = lazy(() => import('./reels/ReelCommentsSheet'));
const ReelShareSheet = lazy(() => import('./reels/ReelShareSheet'));
const ReelUploadSheet = lazy(() => import('./reels/ReelUploadSheet'));
const ReportSheet = lazy(() => import('./ReportSheet'));
const ReelSaveSheet = lazy(() => import('./reels/ReelSaved').then((module) => ({ default: module.ReelSaveSheet })));
const ReelSavedPanel = lazy(() => import('./reels/ReelSaved').then((module) => ({ default: module.ReelSavedPanel })));
const ReelHistorySheet = lazy(() => import('./reels/ReelHistorySheet'));
const ReelAudioSheet = lazy(() => import('./reels/ReelAudioSheet'));
const CreatorStudio = lazy(() => import('./reels/CreatorStudio'));
const ReelEditSheet = lazy(() => import('./reels/ReelEditSheet'));

const MUTED_KEY = 'caspian.reels.muted';
const NO_FILTERS = Object.freeze({ category: 'all', duration: 'all', hashtag: '' });
// The empty state's hint names only the filters that are on.
const noMatchNote = (filters) => {
  const parts = [filters.hashtag && 'hashtag', filters.category !== 'all' && 'category', filters.duration !== 'all' && 'length'].filter(Boolean);
  const which = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} or ${parts.at(-1)}` : parts[0];
  const tagged = !filters.hashtag ? '' : parts.length > 1
    ? `No Reels tagged #${filters.hashtag} match the other filters. `
    : `No Reels tagged #${filters.hashtag} here yet. `;
  return `${tagged}Try another ${which}, or clear the filters.`;
};
const LOADING = Object.freeze({ key: '', items: [], status: 'loading', error: '', hasMore: true, loadingMore: false });
const readMuted = () => {
  try {
    return window.sessionStorage.getItem(MUTED_KEY) !== 'false';
  } catch {
    return true;
  }
};

const EMPTY = {
  for_you: { title: 'No Reels yet', note: 'Be the first to post a short clip from your last trip.' },
  following: { title: 'Nothing from people you follow', note: 'When people you follow post Reels, they show up here.' },
  fresh: { title: 'Nothing fresh right now', note: 'New Reels from the last two weeks show up here.' }
};

// Puts removed reels back where they were.
const restoreInto = (items, removed) => {
  const next = [...items];
  removed.forEach(({ reel, index }) => {
    if (!next.some((item) => item.id === reel.id)) next.splice(Math.min(index, next.length), 0, reel);
  });
  return next;
};

const MenuRow = ({ icon: Icon, label, note = '', danger = false, onClick }) => (
  <button type="button" onClick={onClick} className={`flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left transition-colors active:bg-white/[0.06] ${danger ? 'text-rose-300' : 'text-cp-ink'}`}>
    <Icon size={20} className={danger ? 'text-rose-300' : 'text-cp-sub'} aria-hidden />
    <span className="min-w-0">
      <span className="block text-[15px] font-semibold">{label}</span>
      {note && <span className="block text-xs text-cp-sub">{note}</span>}
    </span>
  </button>
);

/**
 * The Reels tab: a full-screen vertical feed (For you, Following, Fresh) with filters and
 * "Your control" actions, comments with replies, sharing into chats, posting and drafts,
 * saved collections, watch history, audio pages and Creator studio. A notification opens a Reel
 * through focusReelId/focusToken, with its comments when focusComments is set.
 *
 * With a playlist ({ ids, startId, token, title }) it is a player for Reels picked elsewhere (a
 * Search grid): those Reels in that order, starting at startId, with Back (or the Android back
 * button) calling onClose. A tag or category tapped there goes to onBrowseTag / onBrowseCategory.
 */
export default function ReelsSection({
  currentUser, isActive = true, openStudioToken = 0, openStudioAudio = null, openCreatorStudioToken = 0, focusReelId = '', focusToken = 0,
  focusComments = false, focusCommentId = '', onOpenProfile, playlist = null, onClose, onBrowseTag, onBrowseCategory, onOpenTrip, onExploreTrips
}) {
  const userId = currentUser?.id || '';
  const viewer = Boolean(playlist?.ids?.length);
  const { prefs, ready: prefsReady, update: updatePrefs } = useReelPrefs(userId);
  const { dataSaver: deviceDataSaver } = useDevicePrefs();
  const dataSaver = prefs.dataSaver || deviceDataSaver;
  const pageVisible = usePageVisible();
  const theater = useWideLayout();
  const daily = useDailyWatch(userId, prefs.dailyLimit);

  const [mode, setMode] = useState('for_you');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [reloadToken, setReloadToken] = useState(0);
  const [feed, setFeed] = useState(LOADING);
  const [active, setActive] = useState(0);
  const [pausedId, setPausedId] = useState('');
  const [muted, setMuted] = useState(readMuted);
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState(null);
  const [followBusy, setFollowBusy] = useState('');
  const [focus, setFocus] = useState({ id: '', token: 0, comments: false, commentId: '' });
  const [studioSeen, setStudioSeen] = useState(0);
  const [panel, setPanel] = useState(null);
  const [creatorSeen, setCreatorSeen] = useState(0);
  const [draftsToken, setDraftsToken] = useState(0);

  // A shared link (?reel=<id>) or a notification puts that reel first (closing whatever is open);
  // the app-wide "+" → "Post a Reel" opens the editor.
  if (focusToken && focusToken !== focus.token && isReelId(focusReelId)) {
    setFocus({ id: focusReelId, token: focusToken, comments: Boolean(focusComments), commentId: isReelId(focusCommentId) ? focusCommentId : '' });
    setSheet(null);
    setPanel(null);
  }
  if (openStudioToken && openStudioToken !== studioSeen) {
    setStudioSeen(openStudioToken);
    // "Use this audio" from Search starts the Reel with that track named on it.
    setSheet({ type: 'upload', presetAudio: openStudioAudio?.name ? openStudioAudio : null });
  }
  // Profile → Creator studio.
  if (openCreatorStudioToken && openCreatorStudioToken !== creatorSeen) {
    setCreatorSeen(openCreatorStudioToken);
    setSheet(null);
    setPanel({ type: 'studio' });
  }

  const scrollerRef = useRef(null);
  const loadSeq = useRef(0);
  const viewRef = useRef(LOADING);
  const activeRef = useRef(0);
  const scrollFrame = useRef(0);
  const usedFocus = useRef(0);
  const loadingMore = useRef(false);
  const prefsDirty = useRef(false);
  const toastTimer = useRef(0);
  const openProfileRef = useRef(onOpenProfile);
  useEffect(() => { openProfileRef.current = onOpenProfile; }, [onOpenProfile]);
  const browseRef = useRef({ viewer, tag: onBrowseTag, category: onBrowseCategory });
  useEffect(() => { browseRef.current = { viewer, tag: onBrowseTag, category: onBrowseCategory }; }, [viewer, onBrowseTag, onBrowseCategory]);

  // The feed on screen belongs to the current mode, filters and reload (or the playlist); anything else is still loading.
  const feedKey = viewer
    ? [userId, 'playlist', playlist.token, reloadToken].join('|')
    : [userId, mode, filters.category, filters.duration, filters.hashtag, reloadToken, focus.token].join('|');
  const view = prefsReady && feed.key === feedKey ? feed : LOADING;

  useEffect(() => { viewRef.current = view; }, [view]);

  // Sponsored cards: one after every few Reels in the Reels tab only (never in the Search player),
  // and only while the team has them switched on. The list below is what scrolls; `active` counts
  // its slots, so a Reel's slot is its index plus the sponsored slots before it.
  const sponsored = useSponsoredCards(AD_PLACEMENTS.reels, !viewer && Boolean(userId));
  const slots = useMemo(() => withSponsoredSlots(view.items, sponsored.every, sponsored.cards), [sponsored.cards, sponsored.every, view.items]);
  const slotsRef = useRef({ slots: [], every: 7, active: false });
  useLayoutEffect(() => {
    slotsRef.current = { slots, every: sponsored.every, active: slots.length !== view.items.length };
  }, [slots, sponsored.every, view.items.length]);
  useEffect(() => () => {
    window.clearTimeout(toastTimer.current);
    window.cancelAnimationFrame(scrollFrame.current);
  }, []);

  // Blocking or muting someone anywhere in the app takes their Reels out of this feed at once.
  const { hidden: hiddenAuthors } = useHiddenAuthors();
  useEffect(() => {
    if (!hiddenAuthors.size) return;
    // oxlint-disable-next-line react/set-state-in-effect -- drops Reels by people just blocked or muted elsewhere.
    setFeed((current) => {
      const items = current.items.filter((reel) => reel.user_id === userId || !hiddenAuthors.has(reel.user_id));
      return items.length === current.items.length ? current : { ...current, items };
    });
  }, [hiddenAuthors, userId]);

  // A short message, with an optional action (Undo by default).
  const notify = useCallback((text, action = null, actionLabel = 'Undo') => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, action, actionLabel });
    toastTimer.current = window.setTimeout(() => setToast(null), action ? 6000 : 3200);
  }, []);

  const patchReel = useCallback((id, change) => {
    setFeed((current) => ({ ...current, items: current.items.map((reel) => (reel.id === id ? { ...reel, ...(typeof change === 'function' ? change(reel) : change) } : reel)) }));
  }, []);

  // Removes the reels that match and returns them with their places, for Undo.
  const removeWhere = useCallback((match) => {
    const removed = viewRef.current.items.map((reel, index) => ({ reel, index })).filter(({ reel }) => match(reel));
    setFeed((current) => ({ ...current, items: current.items.filter((reel) => !match(reel)) }));
    return removed;
  }, []);

  // A scroll to make once the list has re-rendered. Scroll snapping keeps the reel you were on
  // in view when others are put back above it, so Undo and a new post scroll there themselves.
  const scrollAfterRender = useRef(-1);
  useLayoutEffect(() => {
    const index = scrollAfterRender.current;
    const scroller = scrollerRef.current;
    if (index < 0 || !scroller) return;
    scrollAfterRender.current = -1;
    scroller.scrollTo({ top: index * scroller.clientHeight });
  }, [feed]);

  // `index` is the Reel's place in the feed; it scrolls to that Reel's slot.
  const showIndex = useCallback((index) => {
    const slot = index + slotsBefore(index, slotsRef.current.every, slotsRef.current.active);
    scrollAfterRender.current = slot;
    activeRef.current = slot;
    setActive(slot);
    setPausedId('');
  }, []);

  const restore = useCallback((removed, showId) => {
    const index = restoreInto(viewRef.current.items, removed).findIndex((reel) => reel.id === showId);
    setFeed((current) => ({ ...current, items: restoreInto(current.items, removed) }));
    if (index >= 0) showIndex(index);
  }, [showIndex]);

  // ---- Loading ----
  useEffect(() => {
    if (!userId || !prefsReady) return;
    const seq = loadSeq.current + 1;
    loadSeq.current = seq;
    loadingMore.current = false;
    if (viewer) {
      const ids = playlist.ids.slice(0, 60);
      void (async () => {
        const { reels, error } = await fetchReelCards(ids);
        if (seq !== loadSeq.current) return;
        const byId = new Map(reels.map((reel) => [reel.id, reel]));
        const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
        if (error && !ordered.length) {
          setFeed({ key: feedKey, items: [], status: 'error', hasMore: false, loadingMore: false, error: userError('Reels could not load.', error) });
          return;
        }
        setFeed({ key: feedKey, items: ordered, status: 'ready', error: '', hasMore: false, loadingMore: false });
        showIndex(Math.max(ordered.findIndex((reel) => reel.id === playlist.startId), 0));
        if (playlist.startId && !byId.has(playlist.startId)) notify('That Reel is not available. It may be private or deleted.');
      })();
      return;
    }
    const focusId = focus.token !== usedFocus.current ? focus.id : '';
    const focusThread = Boolean(focusId) && focus.comments;
    usedFocus.current = focus.token;
    void (async () => {
      const head = focusId ? (await fetchReelCards([focusId])).reels : [];
      const { reels, error, missing } = await fetchReelsFeed({ mode, ...filters, exclude: head.map((reel) => reel.id) });
      if (seq !== loadSeq.current) return;
      activeRef.current = 0;
      setActive(0);
      setPausedId('');
      scrollerRef.current?.scrollTo({ top: 0 });
      if (focusId && !head.length) notify('That Reel is not available. It may be private or deleted.');
      if (error && !head.length) {
        setFeed({
          key: feedKey, items: [], status: 'error', hasMore: false, loadingMore: false,
          error: missing ? 'Reels are being updated. Check back in a few minutes.' : userError('Reels could not load.', error)
        });
        return;
      }
      setFeed({ key: feedKey, items: [...head, ...reels], status: 'ready', error: '', hasMore: !error && reels.length >= REEL_PAGE_SIZE, loadingMore: false });
      if (focusThread && head.length) setSheet({ type: 'comments', reel: head[0], focusCommentId: focus.commentId });
    })();
  }, [feedKey, userId, prefsReady, mode, filters, focus, notify, viewer, playlist, showIndex]);

  // Back online after an error: try again.
  useEffect(() => {
    if (view.status !== 'error') return undefined;
    const retry = () => setReloadToken((value) => value + 1);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [view.status]);

  const loadMore = useCallback(async () => {
    const current = viewRef.current;
    if (current.status !== 'ready' || !current.hasMore || loadingMore.current) return;
    loadingMore.current = true;
    const seq = loadSeq.current;
    setFeed((state) => ({ ...state, loadingMore: true }));
    const exclude = [...current.items].reverse().map((reel) => reel.id);
    const { reels, error } = await fetchReelsFeed({ mode, ...filters, exclude });
    if (seq !== loadSeq.current) return;
    loadingMore.current = false;
    setFeed((state) => {
      const known = new Set(state.items.map((reel) => reel.id));
      const fresh = reels.filter((reel) => !known.has(reel.id));
      return { ...state, loadingMore: false, items: [...state.items, ...fresh], hasMore: !error && fresh.length > 0 && reels.length >= REEL_PAGE_SIZE };
    });
    if (error) notify(userError('More Reels could not load.', error));
  }, [mode, filters, notify]);

  // ---- Scrolling ----
  const onScroll = () => {
    if (scrollFrame.current) return;
    scrollFrame.current = window.requestAnimationFrame(() => {
      scrollFrame.current = 0;
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const index = Math.round(scroller.scrollTop / Math.max(scroller.clientHeight, 1));
      if (index !== activeRef.current) {
        activeRef.current = index;
        setActive(index);
        setPausedId('');
        if (index >= Math.max(slotsRef.current.slots.length, viewRef.current.items.length) - 3) void loadMore();
      }
    });
  };

  const goTo = useCallback((index) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    scroller.scrollTo({ top: index * scroller.clientHeight, behavior: 'smooth' });
  }, []);

  // Hiding a sponsored card moves on to the next Reel rather than showing another card in its place.
  const hideCard = sponsored.hide;
  const hideSponsored = useCallback((id) => {
    hideCard(id);
    window.requestAnimationFrame(() => {
      if (slotsRef.current.slots[activeRef.current]?.kind === 'ad') goTo(activeRef.current + 1);
    });
  }, [goTo, hideCard]);

  // Arrow keys and space on a keyboard (desktop).
  useEffect(() => {
    if (!isActive || sheet || panel) return undefined;
    const onKey = (event) => {
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === 'ArrowDown') { event.preventDefault(); goTo(activeRef.current + 1); }
      if (event.key === 'ArrowUp') { event.preventDefault(); goTo(Math.max(activeRef.current - 1, 0)); }
      const slot = slotsRef.current.slots[activeRef.current];
      if (event.key === ' ' && slot?.kind === 'item') {
        event.preventDefault();
        const id = slot.item.id;
        setPausedId((current) => (current === id ? '' : id));
      }
      if (event.key === 'm') setMuted((value) => !value);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, sheet, panel, goTo]);

  // ---- Card actions (stable, so cards only re-render when their reel changes) ----
  const onToggleMute = useCallback(() => {
    setMuted((value) => {
      try {
        window.sessionStorage.setItem(MUTED_KEY, String(!value));
      } catch {
        // Private mode: the choice lasts until the tab closes anyway.
      }
      return !value;
    });
  }, []);
  const onAutoplayBlocked = useCallback(() => setMuted(true), []);
  const onTogglePause = useCallback((id) => setPausedId((current) => (current === id ? '' : id)), []);
  const onWatchTick = daily.tick;
  const onWatchReport = useCallback((id, seconds, completed) => {
    void recordReelView(id, seconds, completed).then(({ error }) => {
      if (error) console.warn('Reel view could not be recorded:', error.message);
    });
  }, []);
  // A view counts after 10 seconds of watching, once per account; the count goes up when it did.
  const qualifiedIds = useRef(new Set());
  const onQualifiedWatch = useCallback((id, seconds) => {
    if (qualifiedIds.current.has(id)) return;
    qualifiedIds.current.add(id);
    void recordQualifiedReelView(id, seconds).then(({ data, error }) => {
      if (error) {
        qualifiedIds.current.delete(id);
        console.warn('Reel view could not be counted:', error.message);
        return;
      }
      if (data === true) patchReel(id, (current) => ({ views_count: (Number(current.views_count) || 0) + 1 }));
    });
  }, [patchReel]);

  const onLike = useCallback(async (reel, liked) => {
    patchReel(reel.id, (current) => (current.is_liked === liked ? {} : { is_liked: liked, likes_count: Math.max(current.likes_count + (liked ? 1 : -1), 0) }));
    const { error } = await setReelLike(userId, reel.id, liked);
    if (error) {
      patchReel(reel.id, (current) => (current.is_liked !== liked ? {} : { is_liked: !liked, likes_count: Math.max(current.likes_count + (liked ? -1 : 1), 0) }));
      notify(userError(liked ? 'Could not like this Reel.' : 'Could not remove your like.', error));
    }
  }, [patchReel, userId, notify]);

  // A repost goes to your profile's reposts. Your own Reels are already on your profile.
  // One change per Reel at a time, so a quick double tap can't race an insert against a delete.
  const repostPending = useRef(new Set());
  const onRepost = useCallback(async (reel) => {
    if (reel.user_id === userId) {
      notify('Your own Reels are already on your profile.');
      return;
    }
    if (repostPending.current.has(reel.id)) return;
    repostPending.current.add(reel.id);
    const reposted = !reel.is_reposted;
    patchReel(reel.id, (current) => ({ is_reposted: reposted, reposts_count: Math.max(current.reposts_count + (reposted ? 1 : -1), 0) }));
    const { error } = await setReelRepost(userId, reel.id, reposted);
    repostPending.current.delete(reel.id);
    if (error) {
      patchReel(reel.id, (current) => ({ is_reposted: !reposted, reposts_count: Math.max(current.reposts_count + (reposted ? -1 : 1), 0) }));
      notify(userError(reposted ? 'Could not repost this Reel.' : 'Could not remove your repost.', error));
      return;
    }
    notify(reposted ? 'Reposted to your profile.' : 'Repost removed.');
  }, [patchReel, userId, notify]);

  const onSave = useCallback(async (reel) => {
    const saved = !reel.is_saved;
    patchReel(reel.id, (current) => ({ is_saved: saved, saves_count: Math.max(current.saves_count + (saved ? 1 : -1), 0) }));
    const { error } = await setReelSave(userId, reel.id, saved);
    if (error) {
      patchReel(reel.id, (current) => ({ is_saved: !saved, saves_count: Math.max(current.saves_count + (saved ? -1 : 1), 0) }));
      notify(userError(saved ? 'Could not save this Reel.' : 'Could not remove it from saved.', error));
      return;
    }
    if (saved) notify('Saved to All saved.', () => setSheet({ type: 'save', reel }), 'Add to collection');
    else notify('Removed from saved.');
  }, [patchReel, userId, notify]);

  // The Save to sheet or Saved panel saved or unsaved a reel: keep the feed's count in step.
  const onSavedChange = useCallback((id, saved) => {
    patchReel(id, (current) => (current.is_saved === saved ? {} : { is_saved: saved, saves_count: Math.max(current.saves_count + (saved ? 1 : -1), 0) }));
  }, [patchReel]);

  const onFollow = useCallback(async (reel) => {
    if (followBusy || reel.follow_status === 'self') return;
    const follow = reel.follow_status === 'none';
    setFollowBusy(reel.user_id);
    const { status, error } = await setFollow(userId, reel.user_id, follow);
    setFollowBusy('');
    if (error) {
      notify(userError('Follow could not be updated.', error));
      return;
    }
    setFeed((current) => ({ ...current, items: current.items.map((item) => (item.user_id === reel.user_id ? { ...item, follow_status: status } : item)) }));
  }, [followBusy, userId, notify]);

  const onComments = useCallback((reel) => setSheet({ type: 'comments', reel }), []);
  const onShare = useCallback((reel) => setSheet({ type: 'share', reel }), []);
  const onMore = useCallback((reel) => setSheet({ type: 'more', reel }), []);
  // In the Search player a tag or category opens that search instead of filtering a feed.
  const onHashtag = useCallback((tag) => {
    if (browseRef.current.viewer) browseRef.current.tag?.(tag);
    else setFilters((current) => ({ ...current, hashtag: tag }));
  }, []);
  const onCategory = useCallback((category) => {
    if (browseRef.current.viewer) browseRef.current.category?.(category);
    else setFilters((current) => (current.category === category ? current : { ...current, category }));
  }, []);
  const onAudio = useCallback((reel) => setSheet({ type: 'audio', reel }), []);
  const openProfile = useCallback((id) => openProfileRef.current?.(id), []);
  const onMention = useCallback(async (username) => {
    const { id, error } = await profileIdByUsername(username);
    if (error) notify(userError('That profile could not be opened.', error));
    else if (!id) notify(`No member is called ${username}.`);
    else openProfileRef.current?.(id);
  }, [notify]);

  // A reel picked in Saved, Watch history, an audio page or Creator studio plays first in the feed.
  const openReel = useCallback(async (reel) => {
    setSheet(null);
    setPanel(null);
    const { reels } = await fetchReelCards([reel.id]);
    if (!reels.length) {
      notify('That Reel is not available. It may be private or deleted.');
      return;
    }
    setFeed((current) => ({ ...current, status: 'ready', items: [reels[0], ...current.items.filter((item) => item.id !== reels[0].id)] }));
    showIndex(0);
  }, [notify, showIndex]);

  const onCommentCount = useCallback((id, delta) => {
    patchReel(id, (current) => ({ comments_count: Math.max(current.comments_count + delta, 0) }));
  }, [patchReel]);
  const onShared = useCallback((id, isNew) => {
    if (isNew) patchReel(id, (current) => ({ shares_count: current.shares_count + 1 }));
  }, [patchReel]);

  // ---- ⋮ menu ----
  const closeSheet = () => setSheet(null);

  const notInterested = async (reel) => {
    closeSheet();
    const { error } = await sendReelFeedback(reel.id, 'not_interested');
    if (error) {
      notify(userError('Could not update your feed.', error));
      return;
    }
    const removed = removeWhere((item) => item.id === reel.id);
    notify('Got it. You will see fewer Reels like this.', async () => {
      await undoReelFeedback(userId, reel.id, 'not_interested');
      restore(removed, reel.id);
    });
  };

  const hideCategory = async (reel) => {
    closeSheet();
    const category = reel.category;
    const { error } = await sendReelFeedback(reel.id, 'hide_topic');
    if (error) {
      notify(userError('Could not hide this category.', error));
      return;
    }
    void updatePrefs({ hidden: [...new Set([...prefs.hidden, category])], preferred: prefs.preferred.filter((id) => id !== category) });
    const removed = filters.category === category ? [] : removeWhere((item) => item.category === category);
    notify(`${categoryLabel(category)} is hidden. Change it in Customize feed.`, async () => {
      await undoReelFeedback(userId, reel.id, 'hide_topic');
      await updatePrefs({ hidden: prefs.hidden.filter((id) => id !== category) });
      restore(removed, reel.id);
    });
  };

  const muteCreator = async (reel) => {
    closeSheet();
    const { error } = await sendReelFeedback(reel.id, 'mute_creator');
    if (error) {
      notify(userError('Could not mute this creator.', error));
      return;
    }
    const removed = removeWhere((item) => item.user_id === reel.user_id);
    notify(`Muted ${reel.username || 'this creator'}. Their Reels won't show here.`, async () => {
      await unmuteCreator(userId, reel.user_id);
      restore(removed, reel.id);
    });
  };

  const copyLink = async (reel) => {
    closeSheet();
    try {
      await navigator.clipboard.writeText(reelLink(reel.id));
      notify('Link copied.');
      onShared(reel.id, await recordReelShare(reel.id, 'link'));
    } catch {
      notify('Could not copy the link. Check clipboard permissions.');
    }
  };

  const onEdited = (reel, saved) => {
    closeSheet();
    patchReel(reel.id, {
      caption: saved.caption ?? reel.caption,
      hashtags: saved.hashtags || reel.hashtags,
      category: saved.category || reel.category,
      topic: saved.topic || reel.topic,
      visibility: saved.visibility || reel.visibility
    });
    notify('Your Reel is updated.');
  };

  const confirmDelete = async (reel) => {
    setSheet({ type: 'deleting', reel });
    const { error, cleanupError } = await deleteOwnReel(userId, reel);
    if (error) {
      setSheet({ type: 'delete', reel });
      notify(userError('Your Reel could not be deleted.', error));
      return;
    }
    closeSheet();
    removeWhere((item) => item.id === reel.id);
    notify(cleanupError ? 'Reel deleted. Some of its files could not be removed.' : 'Reel deleted.');
  };

  // ---- Customize feed ----
  const onFilters = useCallback((change) => setFilters((current) => ({ ...current, ...change })), []);
  const onPrefs = useCallback((change) => {
    if ('preferred' in change || 'hidden' in change) prefsDirty.current = true;
    void updatePrefs(change).then((error) => {
      if (error) notify(userError('Your feed settings could not be saved.', error));
    });
  }, [updatePrefs, notify]);
  const onReset = useCallback(async () => {
    const { error } = await resetRecommendations();
    if (error) {
      notify(userError('Recommendations could not be reset.', error));
      return false;
    }
    await updatePrefs({ preferred: [] });
    prefsDirty.current = true;
    notify('Recommendations reset. For you starts fresh.');
    return true;
  }, [updatePrefs, notify]);
  const closeCustomize = () => {
    closeSheet();
    if (prefsDirty.current) {
      prefsDirty.current = false;
      setReloadToken((value) => value + 1);
    }
  };

  const onPublished = async (id) => {
    closeSheet();
    setPanel(null);
    setDraftsToken((value) => value + 1);
    notify('Your Reel is live.');
    const { reels } = await fetchReelCards([id]);
    if (!reels.length) {
      setReloadToken((value) => value + 1);
      return;
    }
    setFeed((current) => ({ ...current, status: 'ready', items: [reels[0], ...current.items.filter((item) => item.id !== id)] }));
    showIndex(0);
  };

  const changeMode = (next) => {
    if (next === mode) {
      if (activeRef.current > 0) goTo(0);
      return;
    }
    setMode(next);
  };
  const clearFilter = (key) => setFilters((current) => ({ ...current, [key]: NO_FILTERS[key] }));
  const filtered = filters.category !== 'all' || filters.duration !== 'all' || Boolean(filters.hashtag);

  const onDraftSaved = (draft, leaving) => {
    setDraftsToken((value) => value + 1);
    if (leaving) notify('Draft saved. Find it in Creator studio.', () => setPanel({ type: 'studio', tab: 'drafts' }), 'Open');
  };
  const openHubItem = (next) => {
    setSheet(null);
    if (next === 'upload' || next === 'history') setSheet({ type: next });
    else setPanel({ type: next });
  };

  // Android back and Escape: the open sheet or panel first (comments, share, Creator studio), then,
  // in the Search player, the player. The Reel uploader has its own layer for its steps.
  const uploaderOpen = sheet?.type === 'upload';
  useBackLayer(isActive && (viewer || (Boolean(sheet) && !uploaderOpen) || Boolean(panel)), () => {
    if (sheet?.type === 'deleting' || uploaderOpen) return;
    if (sheet?.type === 'customize') closeCustomize();
    else if (sheet) setSheet(null);
    else if (panel) setPanel(null);
    else if (viewer) onClose?.();
  });

  const covered = Boolean(sheet) || Boolean(panel) || daily.reached;
  const canPlay = isActive && pageVisible && !covered;
  const items = view.items;
  const empty = EMPTY[mode];

  return (
    <section className={`cp-keep-dark relative h-full min-h-0 overflow-hidden bg-black text-white ${theater ? 'flex justify-center gap-6 px-6' : ''}`} aria-label="Reels">
      <div className={theater ? 'relative h-full shrink-0' : 'contents'} style={theater ? { width: 'calc(clamp(300px, (100dvh - 24px) * 0.5625, 460px) + 76px)' } : undefined} data-reel-stage="">
      <div
        ref={scrollerRef}
        onScroll={onScroll}
        className="native-scrollbar-hidden absolute inset-0 snap-y snap-mandatory overflow-y-scroll overscroll-contain"
      >
        {slots.map((slot, index) => {
          if (Math.abs(index - active) > 2) {
            return <div key={slot.kind === 'ad' ? slot.key : slot.item.id} aria-hidden data-sponsored-slot={slot.kind === 'ad' ? '' : undefined} className="h-full w-full snap-start snap-always bg-black" />;
          }
          if (slot.kind === 'ad') return <NativeAdCard key={slot.key} card={slot.card} variant="reel" onHide={hideSponsored} />;
          const reel = slot.item;
          return (
            <ReelCard
              key={reel.id}
              reel={reel}
              playing={canPlay && index === active}
              paused={pausedId === reel.id}
              loadVideo={index === active || (index === active + (slots[active + 1]?.kind === 'ad' ? 2 : 1) && !dataSaver)}
              nearby
              theater={theater}
              onExploreTrips={onExploreTrips}
          onOpenTrip={onOpenTrip}
              dataSaver={dataSaver}
              muted={muted}
              followBusy={followBusy === reel.user_id}
              onTogglePause={onTogglePause}
              onToggleMute={onToggleMute}
              onAutoplayBlocked={onAutoplayBlocked}
              onLike={onLike}
              onComments={onComments}
              onRepost={onRepost}
              onShare={onShare}
              onSave={onSave}
              onMore={onMore}
              onFollow={onFollow}
              onHashtag={onHashtag}
              onCategory={onCategory}
              onWatchTick={onWatchTick}
              onWatchReport={onWatchReport}
              onQualifiedWatch={onQualifiedWatch}
              onAudio={onAudio}
              onMention={onOpenProfile ? onMention : undefined}
              onOpenProfile={onOpenProfile ? openProfile : undefined}
            />
          );
        })}

        {view.status === 'loading' && (
          <SkeletonGroup label="Loading Reels" className="relative h-full snap-start overflow-hidden">
            <Skeleton className="absolute inset-0 rounded-none bg-white/[0.04]" />
            <div className="absolute bottom-8 left-3 right-20 space-y-2.5">
              <div className="flex items-center gap-2.5"><Skeleton className="h-9 w-9 rounded-full bg-white/10" /><Skeleton className="h-3.5 w-28 bg-white/10" /></div>
              <Skeleton className="h-3 w-4/5 bg-white/10" />
              <Skeleton className="h-3 w-1/2 bg-white/10" />
            </div>
            <div className="absolute bottom-8 right-3 space-y-5">
              {[0, 1, 2, 3, 4].map((item) => <Skeleton key={item} className="h-10 w-10 rounded-full bg-white/10" />)}
            </div>
          </SkeletonGroup>
        )}

        {view.status === 'error' && (
          <div role="alert" className="flex h-full snap-start flex-col items-center justify-center gap-4 px-8 text-center">
            <p className="m-0 text-sm text-rose-300">{view.error}</p>
            <button type="button" onClick={() => setReloadToken((value) => value + 1)} className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-black active:scale-95 cp-hit">
              <RotateCcw size={15} /> Try again
            </button>
          </div>
        )}

        {view.status === 'ready' && items.length === 0 && (
          <div className="flex h-full snap-start items-center justify-center pt-16">
            {viewer ? (
              <EmptyState icon={ReelsIcon} title="Nothing to play" description="These Reels are no longer available. They may be private or deleted." actionLabel="Back" onAction={() => onClose?.()} />
            ) : filtered ? (
              <EmptyState icon={SlidersHorizontal} title="No Reels match these filters" description={noMatchNote(filters)} actionLabel="Clear filters" onAction={() => setFilters(NO_FILTERS)} className="[overflow-wrap:anywhere]" />
            ) : mode === 'for_you' ? (
              <EmptyState icon={ReelsIcon} title={empty.title} description={empty.note} actionLabel="Create a Reel" onAction={() => setSheet({ type: 'upload' })} />
            ) : (
              <EmptyState icon={ReelsIcon} title={empty.title} description={empty.note} actionLabel="See For you" onAction={() => setMode('for_you')} />
            )}
          </div>
        )}

        {view.status === 'ready' && items.length > 0 && view.loadingMore && active >= slots.length - 1 && (
          <SkeletonGroup label="Loading more Reels" className="flex h-full snap-start items-center justify-center gap-2">
            {[0, 1, 2].map((dot) => <Skeleton key={dot} className="h-2 w-2 rounded-full bg-white/30" />)}
          </SkeletonGroup>
        )}

        {!viewer && view.status === 'ready' && items.length > 0 && !view.hasMore && !view.loadingMore && (
          <div className="flex h-full snap-start snap-always flex-col items-center justify-center gap-3 px-8 text-center" data-reels-end="">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.08]"><ReelsIcon size={24} /></span>
            <p className="m-0 text-base font-semibold">You're all caught up</p>
            <p className="m-0 max-w-[260px] text-sm text-white/70">{filtered ? 'That is everything for these filters.' : 'Check back later, or change what you see.'}</p>
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => goTo(0)} className="h-10 rounded-full bg-white px-4 text-sm font-bold text-black active:scale-95 cp-hit">Back to top</button>
              <button type="button" onClick={() => setSheet({ type: 'customize' })} className="h-10 rounded-full bg-white/15 px-4 text-sm font-semibold text-white active:scale-95 cp-hit">Customize feed</button>
            </div>
          </div>
        )}
      </div>

      {viewer ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30 px-3" style={{ paddingTop: 'max(calc(0.5rem + var(--cp-safe-top)), 12px)' }}>
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" aria-label="Back" onClick={() => onClose?.()} className="pointer-events-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-md transition active:scale-95 cp-hit">
              <ArrowLeft size={20} aria-hidden />
            </button>
            {playlist.title && (
              <span className="pointer-events-auto min-w-0 truncate rounded-full bg-black/40 px-3.5 py-2 text-[13px] font-semibold text-white backdrop-blur-md">{playlist.title}</span>
            )}
          </div>
        </div>
      ) : (
        <div className={theater ? 'pointer-events-none absolute bottom-0 left-0 right-[76px] top-3' : 'contents'}>
        <ReelsTopBar
          mode={mode}
          onMode={changeMode}
          filters={filters}
          onClearFilter={clearFilter}
          onCustomize={() => setSheet({ type: 'customize' })}
          onHub={() => setSheet({ type: 'hub' })}
        />
        </div>
      )}

      <Suspense fallback={null}>
        {panel?.type === 'saved' && (
          <ReelSavedPanel userId={userId} onBack={() => setPanel(null)} onOpenReel={(reel) => void openReel(reel)} onSavedChange={onSavedChange} />
        )}
        {panel?.type === 'studio' && (
          <CreatorStudio
            key={panel.tab || 'overview'}
            userId={userId}
            initialTab={panel.tab || 'overview'}
            draftsToken={draftsToken}
            onBack={() => setPanel(null)}
            onOpenReel={(reel) => void openReel(reel)}
            onEditDraft={(draft) => setSheet({ type: 'upload', draft })}
            onCreate={() => setSheet({ type: 'upload' })}
          />
        )}
      </Suspense>

      {toast && (
        <div className="pointer-events-none absolute inset-x-0 z-40 flex justify-center px-4" style={panel ? { bottom: '1rem' } : { top: `calc(max(calc(0.5rem + var(--cp-safe-top)), 12px) + ${filtered && !viewer ? 5.5 : 3.25}rem)` }}>
          <div role="status" className="cp-pop-in pointer-events-auto flex max-w-sm items-center gap-3 rounded-2xl bg-zinc-900/95 px-4 py-3 text-sm text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
            <span className="min-w-0">{toast.text}</span>
            {toast.action && (
              <button type="button" onClick={() => { const action = toast.action; setToast(null); void action(); }} className="shrink-0 text-sm font-bold text-[#60A5FA]">{toast.actionLabel}</button>
            )}
          </div>
        </div>
      )}

      {daily.reached && isActive && !sheet && !panel && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/75 px-8" role="dialog" aria-modal="true" aria-label="Daily time limit reached">
          <div className="cp-pop-in w-full max-w-xs rounded-2xl bg-zinc-900 p-5 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#2563EB]/20 text-[#60A5FA]"><Hourglass size={22} /></span>
            <p className="m-0 mt-3 text-base font-semibold">Time for a break</p>
            <p className="m-0 mt-1 text-sm text-white/70">You have reached your daily Reels limit of {prefs.dailyLimit} minutes.</p>
            <div className="mt-4 flex flex-col gap-2">
              <button type="button" onClick={daily.snooze} className={`${ui.primary} h-10 text-sm cp-hit`}>Keep watching for 15 minutes</button>
              <button type="button" onClick={() => setSheet({ type: 'customize' })} className="h-10 rounded-xl text-sm font-semibold text-white/80 cp-hit">Change the limit</button>
            </div>
          </div>
        </div>
      )}

      </div>
      {theater && !panel && (
        <ReelCompanion
          supabase={supabase}
          reel={slots[active] && slots[active].kind !== 'ad' ? slots[active].item : null}
          userId={userId}
          fallbackUsername={currentUser?.username || ''}
          onProfile={onOpenProfile ? openProfile : undefined}
          onOpenComments={onComments}
          onCount={onCommentCount}
          onExploreTrips={onExploreTrips}
          onOpenTrip={onOpenTrip}
        />
      )}

      <Suspense fallback={null}>
        {sheet?.type === 'comments' && (
          <ReelCommentsSheet reel={sheet.reel} userId={userId} fallbackUsername={currentUser?.username || ''} focusCommentId={sheet.focusCommentId || ''} onCountChange={onCommentCount} onOpenProfile={onOpenProfile ? openProfile : undefined} onClose={closeSheet} />
        )}
        {sheet?.type === 'share' && (
          <ReelShareSheet reel={sheet.reel} userId={userId} onShared={onShared} onClose={closeSheet} notify={notify} />
        )}
        {sheet?.type === 'upload' && (
          <ReelUploadSheet
            key={sheet.draft?.id || sheet.presetAudio?.name || 'new'}
            userId={userId}
            fallbackUsername={currentUser?.username || ''}
            draft={sheet.draft || null}
            presetAudio={sheet.presetAudio || null}
            onClose={closeSheet}
            onPublished={(id) => void onPublished(id)}
            onDraftSaved={onDraftSaved}
          />
        )}
        {sheet?.type === 'edit' && (
          <ReelEditSheet reel={sheet.reel} userId={userId} onSaved={(saved) => onEdited(sheet.reel, saved)} onClose={closeSheet} />
        )}
        {sheet?.type === 'report' && (
          <ReportSheet supabase={supabase} currentUser={currentUser} reelId={sheet.reel.id} onClose={closeSheet} />
        )}
        {sheet?.type === 'save' && (
          <ReelSaveSheet reel={sheet.reel} userId={userId} onSavedChange={onSavedChange} onClose={closeSheet} />
        )}
        {sheet?.type === 'history' && (
          <ReelHistorySheet userId={userId} onOpenReel={(reel) => void openReel(reel)} onClose={closeSheet} />
        )}
        {sheet?.type === 'audio' && (
          <ReelAudioSheet
            reel={sheet.reel}
            onOpenReel={(reel) => void openReel(reel)}
            onUseAudio={(audio) => setSheet({ type: 'upload', presetAudio: audio })}
            onClose={closeSheet}
          />
        )}
      </Suspense>

      {sheet?.type === 'customize' && (
        <CustomizeFeedSheet
          userId={userId}
          filters={filters}
          onFilters={onFilters}
          prefs={prefs}
          onPrefs={onPrefs}
          onReset={onReset}
          onUnmuted={() => { prefsDirty.current = true; }}
          onHistory={() => { closeCustomize(); setSheet({ type: 'history' }); }}
          onHashtag={(tag) => { closeCustomize(); onHashtag(tag); }}
          onAudio={(track) => {
            closeCustomize();
            setSheet({ type: 'audio', reel: { id: '', username: '', audio_name: track.name, audio_artist: track.artist || '', is_original_audio: false } });
          }}
          onClose={closeCustomize}
        />
      )}

      {sheet?.type === 'hub' && (
        <Sheet title="Your Reels" onClose={closeSheet}>
          <div className="pb-2">
            <MenuRow icon={ReelsIcon} label="Create a Reel" note="Post a short clip, or finish a draft" onClick={() => openHubItem('upload')} />
            <MenuRow icon={Bookmark} label="Saved" note="All saved and your collections" onClick={() => openHubItem('saved')} />
            <MenuRow icon={History} label="Watch history" note="Reels you have watched" onClick={() => openHubItem('history')} />
            <MenuRow icon={BarChart3} label="Creator studio" note="Views, watch time, engagement and drafts" onClick={() => openHubItem('studio')} />
          </div>
        </Sheet>
      )}

      {sheet?.type === 'more' && (
        <Sheet title="Reel options" onClose={closeSheet}>
          <div className="pb-2">
            <MenuRow icon={FolderPlus} label="Save to collection" onClick={() => setSheet({ type: 'save', reel: sheet.reel })} />
            <MenuRow icon={Link2} label="Copy link" onClick={() => void copyLink(sheet.reel)} />
            {sheet.reel.follow_status === 'self' ? (
              <>
                <MenuRow icon={PencilLine} label="Edit Reel" note="Caption, category and who can watch" onClick={() => setSheet({ type: 'edit', reel: sheet.reel })} />
                <MenuRow icon={Trash2} label="Delete Reel" danger onClick={() => setSheet({ type: 'delete', reel: sheet.reel })} />
              </>
            ) : (
              <>
                <MenuRow icon={EyeOff} label="Not interested" note="See fewer Reels like this" onClick={() => void notInterested(sheet.reel)} />
                <MenuRow icon={X} label={`Hide ${categoryLabel(sheet.reel.category)} Reels`} note="Hide this category from your feed" onClick={() => void hideCategory(sheet.reel)} />
                <MenuRow icon={UserX} label={`Mute ${sheet.reel.username || 'creator'}`} note="Their Reels stop showing up here" onClick={() => void muteCreator(sheet.reel)} />
                <MenuRow icon={Flag} label="Report Reel" danger onClick={() => setSheet({ type: 'report', reel: sheet.reel })} />
              </>
            )}
          </div>
        </Sheet>
      )}

      {(sheet?.type === 'delete' || sheet?.type === 'deleting') && (
        <Sheet title="Delete this Reel?" onClose={closeSheet} busy={sheet.type === 'deleting'}>
          <p className="m-0 text-sm text-cp-sub">It will be removed for everyone, with its likes and comments. This can't be undone.</p>
          <div className="mt-5 flex gap-2 pb-2">
            <button type="button" disabled={sheet.type === 'deleting'} onClick={closeSheet} className={`${ui.secondary} h-11 flex-1 text-sm`}>Cancel</button>
            <button type="button" disabled={sheet.type === 'deleting'} onClick={() => void confirmDelete(sheet.reel)} className={`${ui.danger} h-11 flex-1 text-sm`}>
              {sheet.type === 'deleting' ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </Sheet>
      )}
    </section>
  );
}
