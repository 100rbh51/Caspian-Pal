// Unread chats and live alerts for new messages, for the whole app (not just the Messages tab).
//
// One live connection listens for direct messages sent to you and for messages in your trip and
// group chats. Each new message from someone else, in a chat that is not open on screen, is
// counted as unread and reported through onAlert (the app shows a banner or a phone notification).
// What counts as unread is re-read from the server when live updates (re)connect, when the app
// comes back to the foreground and when the network returns, so nothing missed meanwhile is lost.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NETWORK_SETTLE_MS, createRetryPacer, readyToLoad } from './backgroundRetry';
import { chatKeyFor, chatTrackingSince, markChatSeen, readChatSeen, readHiddenMessageIds, toMs } from './chatReadState';

const SCAN_LIMIT = 300;
const GROUP_LIMIT = 200;
const DM_COLUMNS = 'id,sender_id,recipient_id,body,read_at,shared_post_id,media_type,is_view_once,is_request,created_at';
const GROUP_COLUMNS = 'id,group_id,sender_id,body,media_type,message_type,created_at';

/** A new message in a few words, for banners and phone notifications. */
export function messagePreview(row) {
  if (row?.message_type === 'poll') return 'Sent a poll';
  if (row?.media_type === 'audio') return 'Sent a voice note';
  if (row?.media_type === 'video') return 'Sent a video';
  if (row?.media_type === 'image') return row?.is_view_once ? 'Sent a view once photo' : 'Sent a photo';
  if (row?.shared_post_id) return 'Shared a post';
  const text = String(row?.body || '').replace(/\s+/g, ' ').trim();
  return text || 'Sent a message';
}

export const senderName = (profile) => (
  profile?.full_name?.trim() || (profile?.username ? profile.username : 'Traveller')
);

const sameKeys = (first, second) => first.size === second.size && [...first.keys()].every((key) => second.has(key));

export function useChatAlerts({
  supabase,
  userId,
  openChatKey = '',
  // Your read receipts setting; null while it is still loading.
  readReceipts = null,
  blockedIds = [],
  mutedIds = [],
  // Chat keys muted from the inbox or the chat menu: still counted as unread, but no alert.
  mutedChats = null,
  alertsOn = true,
  refreshKey = 0,
  onAlert = null
}) {
  // id -> { id, chatKey, created_at }
  const [unreadRows, setUnreadRows] = useState(() => new Map());
  const rowsRef = useRef(unreadRows);
  const optionsRef = useRef({});
  const groupIdsRef = useRef(new Set());
  const liveRowsRef = useRef(null);
  const busyRef = useRef(false);
  const againRef = useRef(false);
  const alertedRef = useRef(new Set());
  // When each chat was last read here, and messages read elsewhere or deleted: an alert still
  // being prepared for them is dropped.
  const readAtRef = useRef(new Map());
  const goneRef = useRef(new Set());
  // The latest refresh, for timers and live callbacks.
  const refreshRef = useRef(null);
  const profileCacheRef = useRef(new Map());
  const groupCacheRef = useRef(new Map());
  const [retry] = useState(createRetryPacer);

  useEffect(() => { rowsRef.current = unreadRows; }, [unreadRows]);
  useEffect(() => {
    optionsRef.current = {
      openChatKey,
      readReceipts,
      blocked: new Set(blockedIds),
      muted: new Set(mutedIds),
      mutedChats: mutedChats instanceof Set ? mutedChats : new Set(mutedChats || []),
      alertsOn,
      onAlert
    };
  });

  // The chat being read right now: open on screen while the app is in the foreground.
  const chatInView = useCallback(() => (
    document.visibilityState === 'visible' ? optionsRef.current.openChatKey || '' : ''
  ), []);

  const countable = useCallback((row, seen, since, hidden) => {
    const me = userId;
    if (!me || !row?.id || !row.sender_id || row.sender_id === me) return false;
    const { blocked, readReceipts: receipts } = optionsRef.current;
    if (blocked?.has(row.sender_id) || hidden.has(row.id)) return false;
    if (row.group_id ? !groupIdsRef.current.has(row.group_id) : row.recipient_id !== me || row.read_at) return false;
    const chatKey = chatKeyFor(row);
    if (chatKey === chatInView()) return false;
    // Only a direct message to someone known to send read receipts can rely on read_at alone.
    const floor = Math.max(toMs(seen[chatKey]), row.group_id || receipts !== true ? since : 0);
    return toMs(row.created_at) > floor;
  }, [chatInView, userId]);

  // `marked`: a direct message the sender's app sent as a message request.
  const slim = (row) => ({ id: row.id, chatKey: chatKeyFor(row), created_at: row.created_at, marked: !row.group_id && Boolean(row.is_request) });

  const refresh = useCallback(async () => {
    const me = userId;
    if (!me) return;
    if (busyRef.current) {
      againRef.current = true;
      return;
    }
    busyRef.current = true;
    liveRowsRef.current = new Map();
    try {
      if (!(await readyToLoad(supabase))) throw Object.assign(new Error('Not connected yet.'), { notReady: true });
      const [dmResult, memberResult] = await Promise.all([
        supabase.from('direct_messages').select(DM_COLUMNS)
          .eq('recipient_id', me).is('read_at', null)
          .order('created_at', { ascending: false }).limit(SCAN_LIMIT),
        supabase.from('group_members').select('group_id').eq('user_id', me)
      ]);
      if (dmResult.error) throw dmResult.error;
      if (memberResult.error) {
        console.warn('Unread messages: trip chats could not be checked:', memberResult.error.message);
      } else {
        groupIdsRef.current = new Set((memberResult.data || []).map((row) => row.group_id).filter(Boolean));
      }
      const seen = readChatSeen(me);
      const since = chatTrackingSince(me);
      const groupIds = [...groupIdsRef.current].slice(0, GROUP_LIMIT);
      let groupRows = [];
      if (groupIds.length) {
        const floor = Math.min(...groupIds.map((id) => Math.max(since, toMs(seen[`group:${id}`]))));
        const { data, error } = await supabase.from('group_messages').select(GROUP_COLUMNS)
          .in('group_id', groupIds).neq('sender_id', me)
          .gt('created_at', new Date(floor).toISOString())
          .order('created_at', { ascending: false }).limit(SCAN_LIMIT);
        if (error) console.warn('Unread messages: trip chats could not be checked:', error.message);
        else groupRows = data || [];
      }
      const hidden = readHiddenMessageIds(me);
      const next = new Map();
      [...(dmResult.data || []), ...groupRows, ...liveRowsRef.current.values()].forEach((row) => {
        if (countable(row, seen, since, hidden)) next.set(row.id, slim(row));
      });
      // Already shown or older than this check: never alert for them again.
      next.forEach((_, id) => alertedRef.current.add(id));
      setUnreadRows((previous) => (sameKeys(previous, next) ? previous : next));
      retry.succeeded();
    } catch (error) {
      if (!error?.notReady) console.warn('Unread messages could not be checked, trying again shortly:', error?.message || error);
      retry.failed(() => { void refreshRef.current?.(); });
    } finally {
      busyRef.current = false;
      liveRowsRef.current = null;
      if (againRef.current) {
        againRef.current = false;
        void refreshRef.current?.();
      }
    }
  }, [countable, retry, supabase, userId]);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);

  const profileFor = useCallback(async (id) => {
    const cache = profileCacheRef.current;
    if (cache.has(id)) return cache.get(id);
    const { data } = await supabase.from('profiles').select('id,username,full_name,avatar_url').eq('id', id).maybeSingle();
    if (data) cache.set(id, data);
    return data || null;
  }, [supabase]);

  const groupFor = useCallback(async (id) => {
    const cache = groupCacheRef.current;
    if (cache.has(id)) return cache.get(id);
    const { data } = await supabase.from('group_chats').select('id,name').eq('id', id).maybeSingle();
    if (data) cache.set(id, data);
    return data || null;
  }, [supabase]);

  const announce = useCallback(async (row, receivedAt) => {
    const { alertsOn: on, muted, mutedChats: quiet, onAlert: report } = optionsRef.current;
    if (!on || muted?.has(row.sender_id) || quiet?.has(chatKeyFor(row)) || typeof report !== 'function') return;
    const [sender, group] = await Promise.all([
      profileFor(row.sender_id).catch(() => null),
      row.group_id ? groupFor(row.group_id).catch(() => null) : null
    ]);
    // Read in the meantime (opened, or read on another device) or deleted: nothing to say.
    if ((readAtRef.current.get(chatKeyFor(row)) || 0) >= receivedAt || goneRef.current.has(row.id)) return;
    const name = senderName(sender);
    const preview = messagePreview(row);
    report({
      id: row.id,
      chatKey: chatKeyFor(row),
      kind: row.group_id ? 'group' : 'dm',
      senderId: row.sender_id,
      groupId: row.group_id || '',
      title: row.group_id ? group?.name?.trim() || 'Trip chat' : name,
      body: row.group_id ? `${name}: ${preview}` : preview,
      avatarUrl: sender?.avatar_url || '',
      isRequest: Boolean(row.is_request),
      createdAt: row.created_at
    });
  }, [groupFor, profileFor]);

  const markRead = useCallback((chatKey) => {
    const me = userId;
    if (!me || !chatKey) return;
    let latest = Date.now();
    rowsRef.current.forEach((row) => {
      if (row.chatKey === chatKey) latest = Math.max(latest, toMs(row.created_at));
    });
    markChatSeen(me, chatKey, latest);
    readAtRef.current.set(chatKey, Date.now());
    setUnreadRows((previous) => {
      if (![...previous.values()].some((row) => row.chatKey === chatKey)) return previous;
      return new Map([...previous].filter(([, row]) => row.chatKey !== chatKey));
    });
  }, [userId]);

  // A new message: unread unless its chat is on screen; then an alert.
  const receive = useCallback((row) => {
    const me = userId;
    if (!me || !row?.id || row.sender_id === me) return;
    liveRowsRef.current?.set(row.id, row);
    const chatKey = chatKeyFor(row);
    if (chatKey === chatInView()) {
      markChatSeen(me, chatKey, Math.max(Date.now(), toMs(row.created_at)));
      return;
    }
    if (!countable(row, readChatSeen(me), chatTrackingSince(me), readHiddenMessageIds(me))) return;
    setUnreadRows((previous) => {
      if (previous.has(row.id)) return previous;
      const next = new Map(previous);
      next.set(row.id, slim(row));
      return next;
    });
    if (alertedRef.current.has(row.id)) return;
    alertedRef.current.add(row.id);
    void announce(row, Date.now());
  }, [announce, chatInView, countable, userId]);

  const forget = useCallback((id) => {
    if (!id) return;
    goneRef.current.add(id);
    setUnreadRows((previous) => {
      if (!previous.has(id)) return previous;
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!userId) {
      // oxlint-disable-next-line react/set-state-in-effect -- signing out clears the counts.
      setUnreadRows((previous) => (previous.size ? new Map() : previous));
      groupIdsRef.current = new Set();
      alertedRef.current = new Set();
      return undefined;
    }
    let joinedBefore = false;
    const channel = supabase.channel(`chat-alerts-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `recipient_id=eq.${userId}` }, (payload) => {
        receive(payload.new);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages', filter: `recipient_id=eq.${userId}` }, (payload) => {
        // Read here or on another device.
        if (payload.new?.read_at) forget(payload.new.id);
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'direct_messages' }, (payload) => {
        forget(payload.old?.id);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, (payload) => {
        receive(payload.new);
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'group_messages' }, (payload) => {
        forget(payload.old?.id);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: `user_id=eq.${userId}` }, () => {
        void refreshRef.current?.();
      })
      .subscribe((status, subscribeError) => {
        if (status === 'SUBSCRIBED') {
          // The first join loads everything; a rejoin catches up on what was missed while away.
          if (joinedBefore) void refreshRef.current?.();
          joinedBefore = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`Unread messages: live updates interrupted (${status}), reconnecting.`, subscribeError?.message || '');
        }
      });
    void refreshRef.current?.();

    let settleTimer = 0;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const open = optionsRef.current.openChatKey;
      if (open) markRead(open);
      void refreshRef.current?.();
    };
    const onOnline = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => { void refreshRef.current?.(); }, NETWORK_SETTLE_MS);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearTimeout(settleTimer);
      retry.cancel();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      void supabase.removeChannel(channel);
    };
  }, [forget, markRead, receive, retry, supabase, userId]);

  // The app's own "came back" signal (wake-up, reconnect).
  useEffect(() => {
    if (refreshKey) void refreshRef.current?.();
  }, [refreshKey]);

  // Opening a chat (or a new message arriving in the open chat) reads it.
  const openUnread = openChatKey ? [...unreadRows.values()].filter((row) => row.chatKey === openChatKey).length : 0;
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the chat on screen is read; its count drops to zero.
    if (openChatKey && document.visibilityState === 'visible') markRead(openChatKey);
  }, [markRead, openChatKey, openUnread]);

  // A newly blocked person's messages stop counting at once, and the read receipts setting (which
  // decides whether old messages without a read mark count) is applied once it has loaded.
  const settingsKey = `${readReceipts}|${blockedIds.join(',')}`;
  const settingsKeyRef = useRef(settingsKey);
  useEffect(() => {
    if (settingsKeyRef.current === settingsKey) return;
    settingsKeyRef.current = settingsKey;
    void refreshRef.current?.();
  }, [settingsKey]);

  const unreadByChat = useMemo(() => {
    const counts = {};
    unreadRows.forEach((row) => { counts[row.chatKey] = (counts[row.chatKey] || 0) + 1; });
    return counts;
  }, [unreadRows]);
  // Unread direct chats whose sender marked a message as a request (a first guess for the badge).
  const markedChats = useMemo(() => {
    const keys = new Set();
    unreadRows.forEach((row) => { if (row.marked) keys.add(row.chatKey); });
    return keys;
  }, [unreadRows]);

  return {
    unreadByChat,
    unreadChatCount: Object.keys(unreadByChat).length,
    markedChats,
    markRead,
    refresh
  };
}
