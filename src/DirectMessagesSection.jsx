import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Search, Send, CheckCheck } from 'lucide-react';
import { supabase as defaultSupabase } from './supabase';

const DirectMessagesSection = ({ currentUser = null, supabase = defaultSupabase, initialRecipientId = '' }) => {
  const [threads, setThreads] = useState([]);
  const [activeUserId, setActiveUserId] = useState(initialRecipientId);
  const [threadMessages, setThreadMessages] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(Boolean(initialRecipientId));
  const [sending, setSending] = useState(false);
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(true);
  const [blockedIds, setBlockedIds] = useState([]);
  const [error, setError] = useState('');
  const scrollRef = useRef(null);
  const userId = currentUser?.id || '';

  const loadThreads = useCallback(async () => {
    if (!userId || !supabase) {
      return;
    }
    const { data: rows, error: loadError } = await supabase.from('direct_messages')
      .select('id,sender_id,recipient_id,body,read_at,shared_post_id,created_at')
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
      .order('created_at', { ascending: false })
      .limit(500);
    if (loadError) {
      setError(`Could not load direct messages. ${loadError.message}`);
      setThreads([]);
      setLoadingThreads(false);
      return;
    }
    const latestByUser = new Map();
    for (const row of rows || []) {
      const partnerId = row.sender_id === userId ? row.recipient_id : row.sender_id;
      if (!latestByUser.has(partnerId)) latestByUser.set(partnerId, { ...row, partnerId });
    }
    const partnerIds = [...latestByUser.keys()];
    const { data: profiles, error: profilesError } = partnerIds.length
      ? await supabase.from('profiles').select('id,username,full_name,avatar_url,blocked_users').in('id', partnerIds)
      : { data: [], error: null };
    if (profilesError) {
      setError(`Could not load message contacts. ${profilesError.message}`);
      setLoadingThreads(false);
      return;
    }
    const profileMap = new Map((profiles || []).map((profile) => [profile.id, profile]));
    setThreads([...latestByUser.values()]
      .filter((row) => !blockedIds.includes(row.partnerId) && profileMap.has(row.partnerId)
        && !(profileMap.get(row.partnerId)?.blocked_users || []).includes(userId))
      .map((row) => ({ ...row, profile: profileMap.get(row.partnerId) })));
    setLoadingThreads(false);
  }, [blockedIds, supabase, userId]);

  const loadThread = useCallback(async (partnerId) => {
    if (!userId || !partnerId) return;
    const { data, error: loadError } = await supabase.from('direct_messages')
      .select('id,sender_id,recipient_id,body,read_at,shared_post_id,created_at')
      .or(`and(sender_id.eq.${userId},recipient_id.eq.${partnerId}),and(sender_id.eq.${partnerId},recipient_id.eq.${userId})`)
      .order('created_at', { ascending: true })
      .limit(500);
    if (loadError) {
      setError(`Could not load this conversation. ${loadError.message}`);
      setThreadMessages([]);
      setLoadingMessages(false);
      return;
    }
    const messages = data || [];
    setThreadMessages(messages);
    const unreadIds = readReceiptsEnabled
      ? messages.filter((message) => message.recipient_id === userId && !message.read_at).map((message) => message.id)
      : [];
    if (unreadIds.length) {
      const { error: readError } = await supabase.from('direct_messages')
        .update({ read_at: new Date().toISOString() })
        .eq('recipient_id', userId)
        .in('id', unreadIds);
      if (readError) {
        setError(`Could not mark messages as read. ${readError.message}`);
      } else {
        setThreadMessages((previous) => previous.map((message) => (
          unreadIds.includes(message.id) ? { ...message, read_at: new Date().toISOString() } : message
        )));
      }
    }
    setLoadingMessages(false);
    void loadThreads();
  }, [loadThreads, readReceiptsEnabled, supabase, userId]);

  const sendMessage = useCallback(async (event) => {
    event?.preventDefault();
    const body = draft.trim();
    if (!body || body.length > 2000 || !userId || !activeUserId || sending) return;
    setSending(true);
    setError('');
    const { data, error: sendError } = await supabase.from('direct_messages')
      .insert({ sender_id: userId, recipient_id: activeUserId, body })
      .select('id,sender_id,recipient_id,body,read_at,shared_post_id,created_at')
      .single();
    setSending(false);
    if (sendError) {
      setError(`Message could not be sent. ${sendError.message}`);
      return;
    }
    setThreadMessages((previous) => [...previous, data]);
    setDraft('');
    void loadThreads();
  }, [activeUserId, draft, loadThreads, sending, supabase, userId]);

  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      if (!userId) return;
      const { data, error: settingsError } = await supabase.from('profiles')
        .select('privacy_settings,blocked_users,muted_users').eq('id', userId).maybeSingle();
      if (!active) return;
      if (settingsError) {
        setError(`Could not load message privacy settings. ${settingsError.message}`);
        return;
      }
      setReadReceiptsEnabled(data?.privacy_settings?.read_receipts !== false);
      setBlockedIds([...new Set([...(data?.blocked_users || []), ...(data?.muted_users || [])])]);
    };
    void loadSettings();
    void loadThreads();
    return () => { active = false; };
  }, [loadThreads, supabase, userId]);

  useEffect(() => {
    if (!activeUserId || !userId) return undefined;
    void loadThread(activeUserId);
    const channel = supabase.channel(`direct-messages-${userId}-${activeUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_messages' }, (payload) => {
        const row = payload.new || payload.old;
        if (row && [row.sender_id, row.recipient_id].includes(userId)
          && [row.sender_id, row.recipient_id].includes(activeUserId)) {
          void loadThread(activeUserId);
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [activeUserId, loadThread, supabase, userId]);

  useEffect(() => {
    if (!userId || search.trim().length < 2) {
      return undefined;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      const term = search.trim().replace(/^@/, '');
      const { data, error: searchError } = await supabase.from('profiles')
        .select('id,username,full_name,avatar_url,blocked_users')
        .neq('id', userId)
        .ilike('username', `%${term}%`)
        .limit(20);
      if (!active) return;
      if (searchError) {
        setError(`Could not search message contacts. ${searchError.message}`);
        setContacts([]);
        return;
      }
      setContacts((data || []).filter((profile) => !blockedIds.includes(profile.id)
        && !(profile.blocked_users || []).includes(userId)));
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [blockedIds, search, supabase, userId]);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [threadMessages]);

  const activeProfile = threads.find((thread) => thread.partnerId === activeUserId)?.profile
    || contacts.find((profile) => profile.id === activeUserId);
  const visibleContacts = search.trim().length >= 2 ? contacts : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-zinc-900 px-4 py-3">
        <div>
          <h2 className="text-sm font-bold">Direct messages</h2>
          <p className="text-xs text-zinc-500">{readReceiptsEnabled ? 'Read receipts are on' : 'Read receipts are off'}</p>
        </div>
        <MessageCircle size={20} className="text-zinc-300" />
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(160px,35%)_1fr]">
        <aside className={`${activeUserId ? 'hidden md:block' : ''} min-h-0 overflow-y-auto border-r border-zinc-900`}>
          <label className="relative m-3 block">
            <Search size={16} className="absolute left-3 top-3 text-zinc-500" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search people" className="h-10 w-full rounded-lg bg-zinc-900 pl-9 pr-3 text-sm outline-none focus:ring-1 focus:ring-zinc-600" />
          </label>
          {visibleContacts.map((profile) => (
            <button key={profile.id} onClick={() => { setLoadingMessages(true); setError(''); setActiveUserId(profile.id); setSearch(''); setContacts([]); }} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-sm font-bold">
                {profile.avatar_url ? <img src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : (profile.username || 'M').slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">@{profile.username || profile.full_name || 'Member'}</span>
              <span className="text-xs text-sky-400">Message</span>
            </button>
          ))}
          {loadingThreads && <p className="px-4 py-5 text-xs text-zinc-500">Loading conversations…</p>}
          {!loadingThreads && threads.length === 0 && !visibleContacts.length && <p className="px-5 py-8 text-center text-xs text-zinc-500">Search for a Pal to start a conversation.</p>}
          {threads.map((thread) => (
            <button key={thread.partnerId} onClick={() => { setLoadingMessages(true); setError(''); setActiveUserId(thread.partnerId); }} className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/5 ${activeUserId === thread.partnerId ? 'bg-white/10' : ''}`}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-sm font-bold">
                {thread.profile?.avatar_url ? <img src={thread.profile.avatar_url} alt="" className="h-full w-full object-cover" /> : (thread.profile?.username || 'M').slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">@{thread.profile?.username || thread.profile?.full_name || 'Member'}</span>
                <span className="block truncate text-xs text-zinc-500">{thread.body}</span>
              </span>
            </button>
          ))}
        </aside>
        <section className={`${activeUserId ? 'flex' : 'hidden md:flex'} min-h-0 flex-col`}>
          {activeUserId ? (
            <>
              <header className="flex items-center gap-3 border-b border-zinc-900 px-4 py-3">
                <button className="md:hidden" onClick={() => setActiveUserId('')} aria-label="Back to conversations">‹</button>
                <span className="min-w-0 truncate text-sm font-bold">@{activeProfile?.username || activeProfile?.full_name || 'Conversation'}</span>
              </header>
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {loadingMessages && <p className="text-center text-xs text-zinc-500">Loading messages…</p>}
                {threadMessages.map((message) => {
                  const mine = message.sender_id === userId;
                  return <div key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${mine ? 'bg-sky-500 text-white' : 'bg-zinc-800 text-zinc-100'}`}>
                      <p className="whitespace-pre-wrap break-words">{message.body}</p>
                      <p className={`mt-1 flex items-center gap-1 text-[10px] ${mine ? 'justify-end text-white/70' : 'text-zinc-500'}`}>
                        {new Date(message.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                        {mine && readReceiptsEnabled && message.read_at && <><CheckCheck size={12} />Seen</>}
                      </p>
                    </div>
                  </div>;
                })}
                <div ref={scrollRef} />
              </div>
              <form onSubmit={sendMessage} className="flex gap-2 border-t border-zinc-900 p-3">
                <input value={draft} maxLength={2000} onChange={(event) => setDraft(event.target.value)} placeholder="Message…" className="h-11 min-w-0 flex-1 rounded-full border border-zinc-800 bg-zinc-950 px-4 text-sm outline-none focus:border-zinc-600" />
                <button type="submit" disabled={sending || !draft.trim()} aria-label="Send message" className="flex h-11 w-11 items-center justify-center rounded-full bg-sky-500 disabled:opacity-40"><Send size={17} /></button>
              </form>
            </>
          ) : <div className="flex flex-1 flex-col items-center justify-center text-center text-zinc-500"><MessageCircle size={42} strokeWidth={1.3} /><p className="mt-3 text-sm">Your messages</p><p className="mt-1 text-xs">Choose a conversation or search for a Pal.</p></div>}
        </section>
      </div>
      {error && <p role="alert" className="border-t border-rose-900/60 px-4 py-2 text-xs text-rose-300">{error}</p>}
    </div>
  );
};

export default DirectMessagesSection;
