import React, { useEffect, useMemo, useState } from 'react';
import { Check, Link2, Search, Share2, Users } from 'lucide-react';
import { supabase } from '../supabase';
import { Sheet } from '../travelUi';
import { ui } from '../travelTheme';
import { userError } from '../userMessages';
import { buildDirectMessageRow, dmUnavailableText, insertDirectMessage, insertMessageRow, newMessageId, openDmThread } from '../dmApi';
import { selectGroupChats } from '../groupApi';
import { listCommunities, sendCommunityMessage } from '../communitiesApi';
import { recordReelShare, reelLink } from './reelsApi';

const TABS = [
  { id: 'dm', label: 'Chats' },
  { id: 'group', label: 'Groups' },
  { id: 'community', label: 'Communities' }
];

async function loadPeople(userId) {
  const [recent, following] = await Promise.all([
    supabase.from('direct_messages').select('sender_id,recipient_id,created_at')
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
      .order('created_at', { ascending: false }).limit(80),
    supabase.from('follows').select('following_id').eq('follower_id', userId).eq('status', 'accepted').limit(200)
  ]);
  const ids = [];
  (recent.data || []).forEach((row) => {
    const other = row.sender_id === userId ? row.recipient_id : row.sender_id;
    if (other && other !== userId && !ids.includes(other)) ids.push(other);
  });
  (following.data || []).forEach((row) => { if (row.following_id && !ids.includes(row.following_id)) ids.push(row.following_id); });
  if (!ids.length) return { items: [], error: recent.error || following.error };
  const profiles = await supabase.from('profiles').select('id,username,full_name,avatar_url').in('id', ids.slice(0, 120));
  const byId = new Map((profiles.data || []).map((row) => [row.id, row]));
  return {
    items: ids.map((id) => byId.get(id)).filter(Boolean).map((row) => ({
      id: row.id, name: row.username || row.full_name || 'Member', sub: row.full_name && row.username ? row.full_name : '', avatar: row.avatar_url, profile: row
    })),
    error: profiles.error
  };
}

async function loadGroups(userId) {
  const mine = await supabase.from('group_members').select('group_id').eq('user_id', userId).limit(200);
  if (mine.error) return { items: [], error: mine.error };
  const ids = [...new Set((mine.data || []).map((row) => row.group_id))];
  if (!ids.length) return { items: [], error: null };
  const groups = await selectGroupChats(supabase, ids);
  return {
    items: (groups.data || []).map((row) => ({ id: row.id, name: row.name || 'Group', sub: '', avatar: row.avatar_url || '' })),
    error: groups.error
  };
}

async function loadCommunities(userId) {
  const { communities, error } = await listCommunities(supabase, userId);
  return { items: communities.map((row) => ({ id: row.id, name: row.name, sub: row.tag || '', avatar: row.avatar_url || '' })), error };
}

const LOADERS = { dm: loadPeople, group: loadGroups, community: loadCommunities };

/** Share a reel: send it into a chat, group or community, copy its link, or use the phone's share menu. */
export default function ReelShareSheet({ reel, userId, onShared, onClose, notify }) {
  const [tab, setTab] = useState('dm');
  const [lists, setLists] = useState({});
  const [query, setQuery] = useState('');
  const [sending, setSending] = useState('');
  const [sent, setSent] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (lists[tab]) return undefined;
    let cancelled = false;
    void LOADERS[tab](userId).then(({ items, error: loadError }) => {
      if (cancelled) return;
      setLists((current) => ({ ...current, [tab]: { items, error: loadError && !items.length ? userError('Could not load this list.', loadError) : '' } }));
    });
    return () => { cancelled = true; };
  }, [lists, tab, userId]);

  const list = lists[tab];
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase().replace(/^@/, '');
    const items = list?.items || [];
    return needle ? items.filter((item) => `${item.name} ${item.sub}`.toLowerCase().includes(needle)) : items;
  }, [list, query]);

  const body = `Shared a Reel from @${reel.username || 'member'}${reel.caption ? `: ${reel.caption}` : ''}`.slice(0, 500);
  const mediaUrl = reel.isVideo ? reel.videoSrc : reel.imageSrcs[0] || '';
  const mediaType = reel.isVideo ? 'video' : 'image';

  const counted = async (target) => {
    const isNew = await recordReelShare(reel.id, target);
    onShared(reel.id, isNew);
  };

  const send = async (item) => {
    const key = `${tab}:${item.id}`;
    if (sending || sent.includes(key)) return;
    setSending(key);
    setError('');
    try {
      if (tab === 'dm') {
        const thread = await openDmThread(supabase, { userId, targetId: item.id });
        if (thread.canMessage === false) throw new Error(dmUnavailableText(thread.reason, item.profile));
        const { error: sendError } = await insertDirectMessage(supabase, buildDirectMessageRow({
          id: newMessageId(), senderId: userId, recipientId: item.id, body, mediaUrl, mediaType, isRequest: Boolean(thread.isRequest)
        }));
        if (sendError) throw sendError;
      } else if (tab === 'group') {
        const { error: sendError } = await insertMessageRow(supabase, 'group_messages', {
          id: newMessageId(), group_id: item.id, sender_id: userId, body, message_type: 'media', media_url: mediaUrl, media_type: mediaType
        });
        if (sendError) throw sendError;
      } else {
        const { error: sendError } = await sendCommunityMessage(supabase, item.id, body, { type: 'media', mediaUrl, mediaType });
        if (sendError) throw sendError;
      }
      setSent((current) => [...current, key]);
      void counted(tab);
    } catch (sendError) {
      setError(sendError instanceof Error && !sendError.code ? sendError.message : userError(`Could not send to ${item.name}.`, sendError));
    } finally {
      setSending('');
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(reelLink(reel.id));
      notify('Link copied.');
      void counted('link');
    } catch {
      notify('Could not copy the link. Check clipboard permissions.');
    }
  };

  const shareOut = async () => {
    if (!navigator.share) {
      void copyLink();
      return;
    }
    try {
      await navigator.share({ title: 'Caspian Pal Reel', text: reel.caption ? reel.caption.slice(0, 200) : `A Reel from @${reel.username || 'member'}`, url: reelLink(reel.id) });
      void counted('system');
    } catch (shareError) {
      if (shareError?.name !== 'AbortError') notify('Sharing did not work on this device.');
    }
  };

  return (
    <Sheet title="Share Reel" onClose={onClose}>
      <div className="grid grid-cols-2 gap-2 pb-3">
        <button type="button" onClick={() => void copyLink()} className={`${ui.secondary} h-11 text-sm`}><Link2 size={17} /> Copy link</button>
        <button type="button" onClick={() => void shareOut()} className={`${ui.secondary} h-11 text-sm`}><Share2 size={17} /> More options</button>
      </div>

      <div role="tablist" aria-label="Send to" className="flex gap-1 rounded-xl bg-white/[0.04] p-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => { setTab(item.id); setQuery(''); setError(''); }}
            className={`h-9 flex-1 rounded-lg text-[13px] font-semibold transition-colors ${tab === item.id ? 'bg-[#2563EB] text-white' : 'text-cp-sub'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <label className="relative mt-3 block">
        <span className="sr-only">Search</span>
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-cp-faint" aria-hidden />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" className={`${ui.input} pl-9`} />
      </label>

      {error && <p role="alert" className="m-0 mt-3 text-xs text-rose-300">{error}</p>}

      <ul className="m-0 mt-2 list-none p-0" aria-busy={!list}>
        {!list && [0, 1, 2].map((item) => <li key={item} className="my-2 h-12 animate-pulse rounded-xl bg-white/[0.04]" />)}
        {list?.error && <li className="py-6 text-center text-sm text-rose-300">{list.error}</li>}
        {list && !list.error && shown.length === 0 && (
          <li className="py-8 text-center text-sm text-cp-sub">
            {query ? 'No matches.' : tab === 'dm' ? 'No chats yet.' : tab === 'group' ? 'You are not in any groups yet.' : 'You have not joined any communities yet.'}
          </li>
        )}
        {shown.map((item) => {
          const key = `${tab}:${item.id}`;
          const done = sent.includes(key);
          return (
            <li key={item.id} className="flex items-center gap-3 py-2">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-sm font-bold text-white">
                {item.avatar ? <img src={item.avatar} alt="" className="h-full w-full object-cover" /> : tab === 'dm' ? item.name.slice(0, 1).toUpperCase() : <Users size={18} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-cp-ink">{item.name}</span>
                {item.sub && <span className="block truncate text-xs text-cp-sub">{item.sub}</span>}
              </span>
              <button
                type="button"
                disabled={Boolean(sending) || done}
                onClick={() => void send(item)}
                aria-label={done ? `Sent to ${item.name}` : `Send to ${item.name}`}
                className={`${done ? ui.secondary : ui.primary} h-8 min-w-[72px] px-3 text-xs`}
              >
                {done ? <><Check size={14} /> Sent</> : sending === key ? 'Sending…' : 'Send'}
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
