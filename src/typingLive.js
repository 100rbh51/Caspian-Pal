// "typing…" in direct messages, group chats and travel communities, live and without touching the
// database. Each chat has a Realtime broadcast topic:
//   typing:dm:<the two user ids, sorted, joined by ":">, typing:group:<group id>, typing:community:<community id>
// Someone typing sends `typing` at most every TYPING_SEND_EVERY_MS and `stop_typing` the moment
// the draft is empty, the composer loses focus or the message is sent. Everyone else shows them as
// typing until `stop_typing` or TYPING_EXPIRES_MS of silence, so an indicator can never get stuck.
//
// The topics are private channels: realtime.messages policies in
// 20261231040000_realtime_typing_and_private_communities.sql let only the two people in a DM and
// the members of a group or community join. Until that migration runs, the server refuses private
// joins, and each topic falls back to a public channel so typing still works.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export const TYPING_SEND_EVERY_MS = 1200;
export const TYPING_EXPIRES_MS = 3000;

export const dmTypingTopic = (first, second) => (first && second && first !== second ? `typing:dm:${[first, second].sort().join(':')}` : '');
export const groupTypingTopic = (groupId) => (groupId ? `typing:group:${groupId}` : '');
export const communityTypingTopic = (communityId) => (communityId ? `typing:community:${communityId}` : '');

// One live channel per topic, shared by everything on screen that uses it (an inbox row and the
// open chat watch the same DM), since the Realtime client keeps one channel per topic anyway.
const rooms = new Map();
// Topics the server would not open privately this session: they rejoin as public channels.
const publicTopics = new Set();
const REFUSED = /unauthori[sz]ed|permission/i;

function joinRoom(room) {
  const { supabase, topic } = room;
  const isPrivate = !publicTopics.has(topic);
  const channel = supabase.channel(topic, { config: { private: isPrivate, broadcast: { self: false } } });
  room.channel = channel;
  room.joined = false;
  const deliver = (event) => ({ payload }) => {
    if (room.channel !== channel) return;
    room.listeners.forEach((listener) => listener(event, payload || {}));
  };
  channel
    .on('broadcast', { event: 'typing' }, deliver('typing'))
    .on('broadcast', { event: 'stop_typing' }, deliver('stop_typing'))
    .subscribe((state, error) => {
      if (room.channel !== channel) return;
      room.joined = state === 'SUBSCRIBED';
      if (state !== 'CHANNEL_ERROR' || !isPrivate || !REFUSED.test(error?.message || '')) return;
      // Refused as a private channel (the policies are not on the server yet): rejoin as public.
      publicTopics.add(topic);
      room.channel = null;
      void supabase.removeChannel(channel).catch(() => {}).then(() => {
        if (rooms.get(topic) === room && !room.channel) joinRoom(room);
      });
    });
}

/** Listens to a chat's typing topic; `listener(event, payload)` may be null. Returns the release. */
function watchTyping(supabase, topic, listener) {
  let room = rooms.get(topic);
  if (!room || room.supabase !== supabase) {
    room = { supabase, topic, refs: 0, listeners: new Set(), channel: null, joined: false };
    rooms.set(topic, room);
    joinRoom(room);
  }
  room.refs += 1;
  if (listener) room.listeners.add(listener);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (listener) room.listeners.delete(listener);
    room.refs -= 1;
    if (room.refs > 0 || rooms.get(topic) !== room) return;
    rooms.delete(topic);
    const { channel } = room;
    room.channel = null;
    if (channel) void supabase.removeChannel(channel).catch(() => {});
  };
}

function sendTypingEvent(topic, event, payload) {
  const room = rooms.get(topic);
  if (!room?.channel || !room.joined) return false;
  void room.channel.send({ type: 'broadcast', event, payload }).catch(() => {});
  return true;
}

/**
 * Who is typing in each of `topics` right now, other than `selfId`:
 * `{ [topic]: [{ userId, username }] }`, in the order they started.
 */
export function useTypingWatch(supabase, topics, selfId) {
  // Sorted, so opening a chat that is also an inbox row changes nothing.
  const key = [...new Set(topics.filter(Boolean))].sort().join(',');
  const [typing, setTyping] = useState({});
  // The topics listened to now (topic -> release) and the 3 s timers ("<topic> <user id>" -> timer).
  const watchRef = useRef(null);

  useEffect(() => {
    if (!supabase) return undefined;
    const subscriptions = new Map();
    const timers = new Map();
    const drop = (topic, userId) => setTyping((previous) => {
      if (!previous[topic]?.some((typer) => typer.userId === userId)) return previous;
      const rest = previous[topic].filter((typer) => typer.userId !== userId);
      const next = { ...previous };
      if (rest.length) next[topic] = rest;
      else delete next[topic];
      return next;
    });
    const forget = (topic) => timers.forEach((timer, timerKey) => {
      const [timerTopic, userId] = timerKey.split(' ');
      if (topic && timerTopic !== topic) return;
      window.clearTimeout(timer);
      timers.delete(timerKey);
      drop(timerTopic, userId);
    });
    const listen = (topic) => (event, payload) => {
      const userId = typeof payload.user_id === 'string' ? payload.user_id : '';
      if (!userId || userId === selfId) return;
      const timerKey = `${topic} ${userId}`;
      window.clearTimeout(timers.get(timerKey));
      timers.delete(timerKey);
      if (event !== 'typing') {
        drop(topic, userId);
        return;
      }
      timers.set(timerKey, window.setTimeout(() => {
        timers.delete(timerKey);
        drop(topic, userId);
      }, TYPING_EXPIRES_MS));
      const typer = {
        userId,
        username: typeof payload.username === 'string' ? payload.username.slice(0, 40) : ''
      };
      setTyping((previous) => (previous[topic]?.some((entry) => entry.userId === userId)
        ? previous
        : { ...previous, [topic]: [...(previous[topic] || []), typer] }));
    };
    watchRef.current = { supabase, subscriptions, listen, forget };
    return () => {
      subscriptions.forEach((release) => release());
      forget('');
      watchRef.current = null;
    };
  }, [selfId, supabase]);

  // Only topics that came or went change: the others keep their channel and who is typing there.
  useEffect(() => {
    const watch = watchRef.current;
    if (!watch) return;
    const wanted = new Set(key ? key.split(',') : []);
    watch.subscriptions.forEach((release, topic) => {
      if (wanted.has(topic)) return;
      release();
      watch.subscriptions.delete(topic);
      watch.forget(topic);
    });
    wanted.forEach((topic) => {
      if (!watch.subscriptions.has(topic)) watch.subscriptions.set(topic, watchTyping(watch.supabase, topic, watch.listen(topic)));
    });
  }, [key, selfId, supabase]);

  return useMemo(() => {
    const watched = new Set(key.split(','));
    return Object.fromEntries(Object.entries(typing).filter(([topic]) => watched.has(topic)));
  }, [key, typing]);
}

/**
 * Tells the others in `topic` you are typing. `onDraft(text)` on every change of the draft;
 * `stop()` when the composer loses focus or the message is sent. Nothing is sent while `enabled`
 * is false (typing indicators off, a blocked chat, a request not yet accepted).
 */
export function useTypingSender(supabase, topic, self, enabled) {
  const selfRef = useRef(self);
  useEffect(() => { selfRef.current = self; });
  // What this composer last told `topic`: when it last said `typing`, and whether it still is.
  const sentRef = useRef({ topic: '', at: 0, typing: false });
  const live = Boolean(supabase && topic && enabled);

  useEffect(() => {
    if (!live) return undefined;
    sentRef.current = { topic, at: 0, typing: false };
    const release = watchTyping(supabase, topic, null);
    return () => {
      const sent = sentRef.current;
      if (sent.topic === topic && sent.typing) sendTypingEvent(topic, 'stop_typing', { user_id: selfRef.current?.user_id || '' });
      sentRef.current = { topic: '', at: 0, typing: false };
      release();
    };
  }, [live, supabase, topic]);

  const stop = useCallback(() => {
    const sent = sentRef.current;
    if (!sent.topic || !sent.typing) return;
    sent.typing = false;
    sent.at = 0;
    sendTypingEvent(sent.topic, 'stop_typing', { user_id: selfRef.current?.user_id || '' });
  }, []);

  const onDraft = useCallback((text) => {
    const sent = sentRef.current;
    if (!sent.topic) return;
    if (!String(text || '').trim()) {
      stop();
      return;
    }
    const now = Date.now();
    if (sent.typing && now - sent.at < TYPING_SEND_EVERY_MS) return;
    const me = selfRef.current || {};
    if (!me.user_id) return;
    if (sendTypingEvent(sent.topic, 'typing', { user_id: me.user_id, username: me.username || '' })) {
      sent.typing = true;
      sent.at = now;
    }
  }, [stop]);

  return { onDraft, stop };
}

/** "typing…" for a DM, "@kabir is typing…" or "2 people are typing…" for a group or community. */
export function typingLabel(typers, { direct = false, nameOf = null } = {}) {
  if (!typers?.length) return '';
  if (direct) return 'typing…';
  if (typers.length > 1) return `${typers.length} people are typing…`;
  const [typer] = typers;
  const username = nameOf?.(typer.userId) || typer.username;
  return username ? `@${username} is typing…` : 'Someone is typing…';
}
