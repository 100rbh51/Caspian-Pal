// New group chat: a name, then travellers ticked from your followers, people you follow and recent
// chats (or anyone found by username). Opens as a bottom sheet inside the app frame.
// With mode="add" it is Group info's "Add members": no name, and people already in the group
// (existingIds, you included) are left out. Communities pass maxPeople={Infinity}.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search, X } from 'lucide-react';
import { APP_FRAME } from './appFrame';
import { SheetHandle, TravellerAvatar, VerifiedBadge } from './travelUi';
import { useSheetDrag } from './useSheetDrag';

const PERSON_COLUMNS = 'id,username,full_name,avatar_url,blocked_users';
// A group holds up to 50 people, you included (the database enforces the same limit).
const MAX_PEOPLE = 50;
// Stable default, so the search effect below does not re-run on every render.
const NO_IDS = [];
const nameOf = (person) => person?.full_name || person?.username || 'Traveller';

export default function CreateGroupSheet({
  supabase, userId, candidates, blockedIds, busy = false, onClose, onCreate, mode = 'create', existingIds = NO_IDS, maxPeople = MAX_PEOPLE
}) {
  const adding = mode === 'add';
  const title = adding ? 'Add members' : 'New group';
  // Room left for others: the group's current members (you among them) or just you.
  const room = Math.max(0, maxPeople - (adding ? existingIds.length : 1));
  const panelRef = useRef(null);
  const scrimRef = useRef(null);
  const dragProps = useSheetDrag(panelRef, { onClose, disabled: busy, scrimRef });
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState([]);
  const [found, setFound] = useState({ term: '', rows: [] });
  const term = query.trim().replace(/^@/, '').toLowerCase();

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  // Anyone on Caspian Pal, by username or name, once two letters are typed.
  useEffect(() => {
    if (term.length < 2 || !userId) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      const [byUsername, byName] = await Promise.all([
        supabase.from('profiles').select(PERSON_COLUMNS).neq('id', userId).ilike('username', pattern).limit(20),
        supabase.from('profiles').select(PERSON_COLUMNS).neq('id', userId).ilike('full_name', pattern).limit(20)
      ]);
      if (!active) return;
      const queryError = byUsername.error || byName.error;
      if (queryError) console.warn('Group member search failed:', queryError.message);
      const rows = new Map();
      [...(byUsername.data || []), ...(byName.data || [])].forEach((person) => {
        if (!blockedIds.includes(person.id) && !(person.blocked_users || []).includes(userId) && !existingIds.includes(person.id)) rows.set(person.id, person);
      });
      setFound({ term, rows: [...rows.values()] });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [blockedIds, existingIds, supabase, term, userId]);

  const available = useMemo(() => candidates.filter((person) => !existingIds.includes(person.id)), [candidates, existingIds]);
  const rows = useMemo(() => {
    if (!term) return available;
    const matches = (person) => `${person.username || ''} ${person.full_name || ''}`.toLowerCase().includes(term);
    const local = available.filter(matches);
    const localIds = new Set(local.map((person) => person.id));
    const remote = found.term === term ? found.rows.filter((person) => !localIds.has(person.id)) : [];
    return [...local, ...remote];
  }, [available, found, term]);

  const selectedIds = new Set(selected.map((person) => person.id));
  const toggle = (person) => setSelected((current) => (
    current.some((item) => item.id === person.id) ? current.filter((item) => item.id !== person.id)
      : current.length >= room ? current : [...current, person]
  ));
  const submit = (event) => {
    event.preventDefault();
    if (!selected.length || busy) return;
    void onCreate(adding ? '' : name.trim(), selected.map((person) => person.id), selected);
  };
  const count = selected.length;
  const submitLabel = busy ? (adding ? 'Adding…' : 'Creating…')
    : !room ? `This group is full (${maxPeople} people)`
      : !count ? 'Choose at least one traveller'
        : adding ? `Add ${count} ${count === 1 ? 'traveller' : 'travellers'}` : `Create group (${count + 1} people)`;

  return createPortal(
    <div className={`${APP_FRAME} z-[150] flex items-end`} data-create-group={mode}>
      <div ref={scrimRef} className="cp-fade-in absolute inset-0 bg-black/60" onClick={() => { if (!busy) onClose(); }} />
      <form
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={submit}
        className="cp-sheet-up relative box-border flex max-h-[min(82dvh,82%)] w-full flex-col overflow-hidden rounded-t-[22px] bg-cp-card text-cp-ink shadow-[0_-1px_0_var(--cp-line),0_-12px_32px_rgba(0,0,0,0.35)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div data-sheet-grab="" {...dragProps} className="shrink-0 touch-none select-none pb-1 pt-2"><SheetHandle /></div>
        <header className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-1">
          <h2 className="m-0 min-w-0 flex-1 text-[17px] font-semibold tracking-[-0.02em]">{title}</h2>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full text-cp-sub transition hover:bg-white/[0.06] active:scale-90 cp-hit"><X size={19} /></button>
        </header>

        <div className="shrink-0 space-y-2.5 px-4 pb-2">
          {!adding && (
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-cp-sub">Group name</span>
              <input
                value={name}
                maxLength={60}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Spiti in March"
                className="cp-input h-11 w-full rounded-xl px-3.5 text-sm"
              />
            </label>
          )}
          <label className="relative block">
            <Search size={16} aria-hidden className="absolute left-3.5 top-3 text-cp-faint" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search travellers"
              aria-label="Search travellers"
              className="cp-input h-10 w-full rounded-full pl-10 pr-3.5 text-sm"
            />
          </label>
          {selected.length > 0 && (
            <div className="native-scrollbar-hidden flex gap-2 overflow-x-auto pb-0.5" aria-label="Added to the group">
              {selected.map((person) => (
                <button key={person.id} type="button" onClick={() => toggle(person)} aria-label={`Remove ${nameOf(person)}`} className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#2563EB]/15 py-1 pl-1 pr-2.5 text-xs font-semibold text-cp-ink cp-hit">
                  <TravellerAvatar profile={person} size="h-6 w-6" />
                  <span className="max-w-[96px] truncate">{person.username || nameOf(person)}</span>
                  <X size={12} aria-hidden />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="native-scrollbar-hidden min-h-[160px] flex-1 overflow-y-auto border-t border-white/[0.06]" role="group" aria-label="Choose travellers">
          {!term && available.length > 0 && <p className="px-4 pb-1 pt-3 text-[13px] font-bold">Suggested</p>}
          {rows.map((person) => {
            const checked = selectedIds.has(person.id);
            return (
              <label key={person.id} data-group-candidate={person.username || person.id} className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition hover:bg-white/[0.03] active:bg-white/[0.06]">
                <TravellerAvatar profile={person} size="h-10 w-10" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-sm font-semibold"><span className="truncate">{nameOf(person)}</span><VerifiedBadge verified={person.is_verified} size={13} /></span>
                  <span className="block truncate text-xs text-cp-sub">{[person.username, person.relation].filter(Boolean).join(' · ')}</span>
                </span>
                <input type="checkbox" checked={checked} onChange={() => toggle(person)} className="peer sr-only" aria-label={`Add ${nameOf(person)}`} />
                <span aria-hidden className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[#2563EB]/50 ${checked ? 'border-[#2563EB] bg-[#2563EB]' : 'border-zinc-600'}`}>
                  {checked && <Check size={13} strokeWidth={3.2} className="text-white" />}
                </span>
              </label>
            );
          })}
          {!rows.length && (
            <p className="px-6 py-10 text-center text-sm text-cp-sub">
              {term ? (term.length < 2 ? 'Keep typing a username.' : `No travellers match “${query.trim()}”.`)
                : adding && candidates.length ? 'Everyone you follow or chat with is already in this group. Search by username to add someone else.'
                  : 'Follow travellers or chat with them, and they’ll show up here. You can also search by username.'}
            </p>
          )}
        </div>

        <div className="shrink-0 border-t border-white/[0.06] px-4 pt-3">
          <button type="submit" disabled={!count || busy} className="flex h-11 w-full items-center justify-center rounded-full bg-[#2563EB] text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-45">
            {submitLabel}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
