// src/ConnectSection.jsx
import { useEffect, useMemo, useState, useCallback } from 'react';
import { supabase } from './supabase';
import { TRAVEL_INTERESTS } from './tripUtils';
import { T, toggleFollow } from './socialHelpers';
import UserLink from './UserLink';

// Caspian Pal is travel-only: interests and buddy modes are travel styles.
export const INTERESTS = TRAVEL_INTERESTS;
export const BUDDY_MODES = ['Travel Buddy', 'Trek Partner', 'Road Trip Crew'];
const TABS = ['For You (Mutual)', ...BUDDY_MODES, 'Communities'];

/**
 * Props
 *  me             - auth user ({ id })
 *  onOpenProfile  - (userId) => void
 *  onMessage      - (userId) => void
 *  onOpenGroup    - (conversationId) => void   (optional: opens the group chat in MessagesSection)
 */
export default function ConnectSection({ me, onOpenProfile, onMessage, onOpenGroup }) {
  const [myInterests, setMyInterests] = useState([]);
  const [myModes, setMyModes] = useState([]);
  const [editing, setEditing] = useState(false);
  const [draftInterests, setDraftInterests] = useState([]);
  const [draftModes, setDraftModes] = useState([]);
  const [saving, setSaving] = useState(false);

  const [tab, setTab] = useState(TABS[0]);
  const [people, setPeople] = useState([]);
  const [followingIds, setFollowingIds] = useState(new Set());
  const [groups, setGroups] = useState([]);
  const [joinedIds, setJoinedIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  /* ---- load my own interests / modes ---- */
  useEffect(() => {
    (async () => {
      const { data, error: e } = await supabase
        .from(T.profiles)
        .select('interests, buddy_modes')
        .eq('id', me.id)
        .single();
      if (e) return setError(e.message);
      const i = data?.interests || [];
      const m = data?.buddy_modes || [];
      setMyInterests(i);
      setMyModes(m);
      setDraftInterests(i);
      setDraftModes(m);
      if (!i.length && !m.length) setEditing(true);
    })();
  }, [me.id]);

  /* ---- load real users + my follows ---- */
  const loadPeople = useCallback(async () => {
    const { data, error: e } = await supabase
      .from(T.profiles)
      .select('id, username, full_name, avatar_url, bio, interests, buddy_modes')
      .neq('id', me.id)
      .limit(300);
    if (e) return setError(e.message);
    setPeople(data || []);

    const { data: f } = await supabase.from(T.follows).select('following_id').eq('follower_id', me.id);
    setFollowingIds(new Set((f || []).map((r) => r.following_id)));
  }, [me.id]);

  /* ---- load real groups + my memberships ---- */
  const loadGroups = useCallback(async () => {
    const { data: g, error: e } = await supabase
      .from(T.conversations)
      .select('id, name, description, interest, created_at')
      .eq('is_group', true)
      .order('created_at', { ascending: false });
    if (e) return setError(e.message);

    const ids = (g || []).map((x) => x.id);
    let counts = {};
    if (ids.length) {
      const { data: m } = await supabase.from(T.members).select('conversation_id, user_id').in('conversation_id', ids);
      (m || []).forEach((r) => {
        counts[r.conversation_id] = (counts[r.conversation_id] || 0) + 1;
      });
      setJoinedIds(new Set((m || []).filter((r) => r.user_id === me.id).map((r) => r.conversation_id)));
    } else {
      setJoinedIds(new Set());
    }
    setGroups((g || []).map((x) => ({ ...x, members: counts[x.id] || 0 })));
  }, [me.id]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await Promise.all([loadPeople(), loadGroups()]);
      setLoading(false);
    })();
  }, [loadPeople, loadGroups]);

  /* ---- save interests + buddy modes into profiles ---- */
  const save = async () => {
    setSaving(true);
    setError('');
    const { error: e } = await supabase
      .from(T.profiles)
      .update({ interests: draftInterests, buddy_modes: draftModes })
      .eq('id', me.id);
    setSaving(false);
    if (e) return setError(e.message);
    setMyInterests(draftInterests);
    setMyModes(draftModes);
    setEditing(false);
  };

  const toggle = (list, setList, v) =>
    setList(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  /* ---- Mutual Interest Match % = shared interests / my selected interests ---- */
  const ranked = useMemo(() => {
    const mine = new Set(myInterests);
    return people
      .map((p) => {
        const shared = (p.interests || []).filter((i) => mine.has(i));
        const pct = mine.size ? Math.round((shared.length / mine.size) * 100) : 0;
        return { ...p, shared, pct };
      })
      .sort((a, b) => b.pct - a.pct || (a.username || '').localeCompare(b.username || ''));
  }, [people, myInterests]);

  const visiblePeople = useMemo(() => {
    if (tab === 'For You (Mutual)') return ranked.filter((p) => p.pct > 0);
    return ranked.filter((p) => (p.buddy_modes || []).includes(tab));
  }, [ranked, tab]);

  const follow = async (p) => {
    try {
      const was = followingIds.has(p.id);
      const now = await toggleFollow(me.id, p.id, was);
      setFollowingIds((s) => {
        const n = new Set(s);
        now ? n.add(p.id) : n.delete(p.id);
        return n;
      });
    } catch (e) {
      setError(e.message);
    }
  };

  const joinGroup = async (g) => {
    const { error: e } = await supabase.from(T.members).insert({ conversation_id: g.id, user_id: me.id });
    if (e) return setError(e.message);
    setJoinedIds((s) => new Set(s).add(g.id));
    setGroups((arr) => arr.map((x) => (x.id === g.id ? { ...x, members: x.members + 1 } : x)));
  };

  const createCommunity = async ({ name, description, interest }) => {
    const { data: convo, error: e } = await supabase
      .from(T.conversations)
      .insert({ is_group: true, name, description, interest, created_by: me.id })
      .select('id')
      .single();
    if (e) throw e;
    const { error: e2 } = await supabase.from(T.members).insert({ conversation_id: convo.id, user_id: me.id });
    if (e2) throw e2;
    await loadGroups();
  };

  return (
    <div className="min-h-screen bg-white pb-24">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-100 pt-[max(env(safe-area-inset-top),28px)] pb-2 px-4 flex items-center justify-between">
        <h1 className="text-lg font-bold">Connect</h1>
        <button onClick={() => setEditing((v) => !v)} className="text-sm font-semibold text-indigo-600">
          {editing ? 'Close' : 'My interests'}
        </button>
      </header>

      {error && <p className="m-4 text-sm text-red-600">{error}</p>}

      {editing && (
        <section className="m-4 p-4 rounded-xl border border-gray-200 space-y-4">
          <div>
            <p className="font-semibold text-sm mb-2">Your interests</p>
            <div className="flex flex-wrap gap-2">
              {INTERESTS.map((i) => (
                <Chip key={i} on={draftInterests.includes(i)} onClick={() => toggle(draftInterests, setDraftInterests, i)}>
                  {i}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <p className="font-semibold text-sm mb-2">Buddy modes</p>
            <div className="flex flex-wrap gap-2">
              {BUDDY_MODES.map((m) => (
                <Chip key={m} on={draftModes.includes(m)} onClick={() => toggle(draftModes, setDraftModes, m)}>
                  {m}
                </Chip>
              ))}
            </div>
          </div>
          <button onClick={save} disabled={saving} className="w-full py-2 rounded-lg bg-indigo-600 text-white font-semibold text-sm">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </section>
      )}

      <nav className="flex gap-2 overflow-x-auto px-4 py-3 no-scrollbar">
        {TABS.map((t) => (
          <Chip key={t} on={tab === t} onClick={() => setTab(t)}>
            {t}
          </Chip>
        ))}
      </nav>

      {loading && <p className="p-6 text-center text-[#8A8A8A]">Loading…</p>}

      {!loading && tab !== 'Communities' && (
        <ul className="px-4 space-y-3">
          {tab === 'For You (Mutual)' && !myInterests.length && (
            <p className="text-sm text-[#8A8A8A] py-6 text-center">Pick your interests to see people who match you.</p>
          )}
          {visiblePeople.map((p) => (
            <li key={p.id} className="flex items-center gap-3 p-3 rounded-xl border border-gray-100">
              <UserLink user={p} onOpenProfile={onOpenProfile} part="avatar" size={48} />
              <div className="flex-1 min-w-0">
                <UserLink user={p} onOpenProfile={onOpenProfile} part="name" />
                <p className="text-xs text-indigo-600 font-semibold">{p.pct}% match</p>
                {p.shared.length > 0 && <p className="text-xs text-[#8A8A8A] truncate">{p.shared.join(', ')}</p>}
                <div className="flex gap-2 mt-2">
                  <button onClick={() => onOpenProfile?.(p.id)} className="px-3 py-1 rounded-md bg-gray-100 text-xs font-semibold">
                    View Profile
                  </button>
                  <button
                    onClick={() => follow(p)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold ${
                      followingIds.has(p.id) ? 'bg-gray-100' : 'bg-indigo-600 text-white'
                    }`}
                  >
                    {followingIds.has(p.id) ? 'Following' : 'Connect / Follow'}
                  </button>
                  <button onClick={() => onMessage?.(p.id)} className="px-3 py-1 rounded-md bg-gray-100 text-xs font-semibold">
                    Message
                  </button>
                </div>
              </div>
            </li>
          ))}
          {!visiblePeople.length && myInterests.length > 0 && (
            <p className="text-sm text-[#8A8A8A] py-6 text-center">No one matches here yet.</p>
          )}
        </ul>
      )}

      {!loading && tab === 'Communities' && (
        <section className="px-4 space-y-3">
          <button onClick={() => setShowCreate(true)} className="w-full py-2 rounded-lg border border-dashed border-indigo-400 text-indigo-600 font-semibold text-sm">
            + Create Community
          </button>
          {groups.map((g) => (
            <div key={g.id} className="p-3 rounded-xl border border-gray-100 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{g.name}</p>
                {g.interest && <p className="text-xs text-indigo-600">{g.interest}</p>}
                {g.description && <p className="text-xs text-[#8A8A8A] line-clamp-2">{g.description}</p>}
                <p className="text-xs text-gray-400 mt-1">{g.members} member{g.members === 1 ? '' : 's'}</p>
              </div>
              {joinedIds.has(g.id) ? (
                <button onClick={() => onOpenGroup?.(g.id)} className="px-3 py-1.5 rounded-md bg-gray-100 text-xs font-semibold">
                  Open
                </button>
              ) : (
                <button onClick={() => joinGroup(g)} className="px-3 py-1.5 rounded-md bg-indigo-600 text-white text-xs font-semibold">
                  Join Group
                </button>
              )}
            </div>
          ))}
          {!groups.length && <p className="text-sm text-[#8A8A8A] py-6 text-center">No communities yet. Create the first one.</p>}
        </section>
      )}

      {showCreate && <CreateModal onClose={() => setShowCreate(false)} onCreate={createCommunity} />}
    </div>
  );
}

function Chip({ on, onClick, children }) {
  return (
    <button
      onClick={onClick}
      className={`whitespace-nowrap px-3 py-1.5 rounded-full text-sm border ${
        on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-200'
      }`}
    >
      {children}
    </button>
  );
}

function CreateModal({ onClose, onCreate }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [interest, setInterest] = useState(INTERESTS[0]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async () => {
    if (!name.trim()) return setErr('Give your community a name.');
    setBusy(true);
    try {
      await onCreate({ name: name.trim(), description: description.trim(), interest });
      onClose();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div
        className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl p-4 pb-[max(env(safe-area-inset-bottom),16px)] space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-bold">Create Community</h2>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Community name" className="w-full border rounded-lg px-3 py-2 text-sm" />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is it about?" rows={3} className="w-full border rounded-lg px-3 py-2 text-sm" />
        <select value={interest} onChange={(e) => setInterest(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm">
          {INTERESTS.map((i) => (
            <option key={i}>{i}</option>
          ))}
        </select>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 py-2 rounded-lg bg-gray-100 text-sm font-semibold">Cancel</button>
          <button onClick={submit} disabled={busy} className="flex-1 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold">
            {busy ? 'Creating…' : 'Create'}
          </button>
        </div>
      </div>
    </div>
  );
}
