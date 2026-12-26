// Message requests: which people's chats wait in Requests instead of Primary. One rule for the inbox
// (MessagesSection) and for the dock's Messages badge (App), which leaves requests out because the
// Requests tab already counts them.
import { useEffect, useMemo, useRef, useState } from 'react';

const COMPANIONS_TTL_MS = 5 * 60 * 1000;

// The ids of your trip companions (anyone on a trip with you, host or member), cached in `cacheRef`
// for five minutes. Never rejects; a failed read is an empty set.
export async function loadCompanionIds(supabase, userId, cacheRef) {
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

/**
 * A chat from `senderId` is a request when you aren't connected: neither of you follows the other,
 * you share no trip, you have never written to them and haven't accepted them. When the follow lists
 * couldn't be read (`relationsKnown` false), only messages the sender's app marked as requests count,
 * so a bad connection never moves friends out of Primary.
 */
export const isRequestSender = ({ senderId, marked, follows, followers, companions, wroteTo, accepted, relationsKnown }) => (
  !follows.has(senderId) && !followers.has(senderId) && !companions.has(senderId)
  && !wroteTo.has(senderId) && !accepted.has(senderId)
  && Boolean(marked || relationsKnown)
);

const EMPTY = new Set();
const dmPartner = (chatKey) => (chatKey.startsWith('user:') ? chatKey.slice(5) : '');

/**
 * The chat keys (user:<id>) among `unreadKeys` that are message requests, for leaving them out of
 * the Messages badge.
 * - `reported`: the inbox's own list of people waiting in Requests (partner ids), or null while the
 *   inbox isn't loaded. When given it is used as is, so the badge and the Requests tab always agree.
 * - Otherwise each unread sender is checked with the same rule as the inbox. Until that answer is
 *   in, a chat counts as a request only if the sender's app marked it as one (`markedKeys`).
 */
export function useRequestChats({ supabase, userId, unreadKeys, markedKeys = EMPTY, accepted = null, reported = null, refreshKey = 0 }) {
  const senders = useMemo(() => [...new Set(unreadKeys.map(dmPartner).filter(Boolean))].sort(), [unreadKeys]);
  const sendersKey = senders.join(',');
  const acceptedList = useMemo(() => (Array.isArray(accepted) ? accepted.filter(Boolean).map(String) : []), [accepted]);
  const acceptedKey = [...acceptedList].sort().join(',');
  const markedKey = [...markedKeys].sort().join(',');
  // { userId, checked: Set of sender ids answered, requests: Set of those that are requests }
  const [answer, setAnswer] = useState({ userId: '', checked: EMPTY, requests: EMPTY });
  const companionsRef = useRef({ userId: '', at: 0, ids: EMPTY });
  const inboxReady = Array.isArray(reported);

  useEffect(() => {
    if (!userId || !supabase || inboxReady || !sendersKey) return undefined;
    let cancelled = false;
    const ids = sendersKey.split(',');
    const marked = new Set(markedKey ? markedKey.split(',') : []);
    const acceptedIds = new Set(acceptedKey ? acceptedKey.split(',') : []);
    void (async () => {
      const [followResult, followerResult, wroteResult, companions] = await Promise.all([
        supabase.from('follows').select('following_id,status').eq('follower_id', userId).in('following_id', ids),
        supabase.from('follows').select('follower_id,status').eq('following_id', userId).in('follower_id', ids),
        supabase.from('direct_messages').select('recipient_id').eq('sender_id', userId).in('recipient_id', ids).limit(1000),
        loadCompanionIds(supabase, userId, companionsRef)
      ]);
      if (cancelled) return;
      const follows = new Set((followResult.data || []).filter((row) => row.status === 'accepted').map((row) => row.following_id));
      const followers = new Set((followerResult.data || []).filter((row) => row.status === 'accepted').map((row) => row.follower_id));
      const wroteTo = new Set((wroteResult.data || []).map((row) => row.recipient_id));
      // Not knowing whether you wrote to them is as unsure as not knowing who follows whom.
      const relationsKnown = !followResult.error && !followerResult.error && !wroteResult.error;
      const requests = new Set(ids.filter((id) => isRequestSender({
        senderId: id, marked: marked.has(`user:${id}`), follows, followers, companions, wroteTo, accepted: acceptedIds, relationsKnown
      })));
      setAnswer({ userId, checked: new Set(ids), requests });
    })();
    return () => { cancelled = true; };
  }, [acceptedKey, inboxReady, markedKey, refreshKey, sendersKey, supabase, userId]);

  return useMemo(() => {
    if (inboxReady) return new Set(reported.map((id) => `user:${id}`));
    const acceptedIds = new Set(acceptedList);
    const mine = answer.userId === userId;
    return new Set(senders
      .filter((id) => !acceptedIds.has(id) && (mine && answer.checked.has(id) ? answer.requests.has(id) : markedKeys.has(`user:${id}`)))
      .map((id) => `user:${id}`));
  }, [acceptedList, answer, inboxReady, markedKeys, reported, senders, userId]);
}
