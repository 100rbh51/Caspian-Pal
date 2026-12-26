// "Group info" for an open group chat, and "Community info" for a travel community, full height inside
// the app frame: identity (photo, name, members, description) with edits in small sheets, four quick
// actions (Message, Search, Add, Share), what was shared (Media, Trips & posts, Files & links), an
// optional extra section (a community's groups), Members, settings (permissions, mute, disappearing
// messages, theme and wallpaper), then Clear chat, Leave and Delete, and who created it. What it
// changes goes through `api` (groupInfoApi or communityInfoApi).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignLeft, ArrowLeft, Bell, BellOff, Camera, Check, ChevronRight, Compass, Eraser, Loader2, LogOut, MoreHorizontal,
  Palette, Pencil, Search, Share2, ShieldCheck, ShieldOff, Timer, Trash2, UserMinus, UserPlus, UserRound, Users, X
} from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import { APP_FRAME } from './appFrame';
import { ListRowSkeleton, SkeletonGroup, TravellerAvatar } from './travelUi';
import { ui } from './travelTheme';
import CreateGroupSheet from './CreateGroupSheet';
import { groupInfoApi } from './groupApi';

const nameOf = (member) => member.profile?.full_name || member.profile?.username || 'Traveller';
const logError = (label, error) => console.error(`${label}:`, error?.code ? `${error.code}: ${error.message}` : error?.message || error, error?.details || '', error?.hint || '');
const isAdminRole = (role) => role === 'admin' || role === 'owner';
const createdOn = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};

// A bottom sheet over Group info. Rendered into the body, since the app frame is transformed on wide
// screens and would offset a fixed sheet nested inside it.
function GroupSheet({ label, busy = false, onClose, children, data = '' }) {
  return createPortal(
    <div className={`${APP_FRAME} z-[150] flex items-end`} data-group-sheet={data}>
      <div data-sheet-backdrop="true" className="cp-fade-in absolute inset-0 bg-black/60" onClick={() => { if (!busy) onClose(); }} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="cp-sheet-up relative box-border max-h-[min(82dvh,82%)] w-full overflow-y-auto overscroll-contain rounded-t-[20px] border border-white/[0.08] bg-cp-card text-cp-ink shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-white/20" />
        {children}
      </section>
    </div>,
    document.body
  );
}

// Edits the group name or description in a sheet, so the main screen has no open text boxes.
function EditFieldSheet({ field, initial, noun, limits, busy, onSave, onClose }) {
  const [value, setValue] = useState(initial);
  const isName = field === 'name';
  const max = isName ? limits.nameMax : limits.descriptionMax;
  const title = isName ? `Edit ${noun} name` : initial ? 'Edit description' : 'Add description';
  const tooShort = isName && value.trim().length < limits.nameMin;
  const changed = value.trim() !== initial.trim() && !tooShort;
  const inputClass = 'cp-input w-full rounded-xl px-3.5 text-sm';
  return (
    <GroupSheet label={title} busy={busy} onClose={onClose} data={`edit-${field}`}>
      <form className="px-5 pt-3" onSubmit={(event) => { event.preventDefault(); if (changed && !busy) onSave(value.trim()); }}>
        <h2 className="m-0 text-lg font-bold tracking-[-0.02em]">{title}</h2>
        <div className="mt-3">
          {isName ? (
            <input autoFocus value={value} maxLength={max} onChange={(event) => setValue(event.target.value)} placeholder={noun === 'community' ? 'e.g. Himachal Backpackers' : 'e.g. Spiti Road Trip'} aria-label={`${noun === 'community' ? 'Community' : 'Group'} name`} className={`${inputClass} h-11`} />
          ) : (
            <textarea autoFocus value={value} maxLength={max} rows={4} onChange={(event) => setValue(event.target.value)} placeholder={noun === 'community' ? 'Who is it for and what will you talk about?' : 'What is this group for? Dates, route, budget…'} aria-label={`${noun === 'community' ? 'Community' : 'Group'} description`} className={`${inputClass} resize-none py-2.5 leading-snug`} />
          )}
          <p className="m-0 mt-1 flex justify-between gap-2 text-[11px] text-cp-faint"><span>{tooShort ? `At least ${limits.nameMin} characters` : ''}</span><span>{value.length}/{max}</span></p>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 pb-1">
          <button type="button" disabled={busy} onClick={onClose} className={`${ui.secondary} h-11 text-sm`}>Cancel</button>
          <button type="submit" disabled={!changed || busy} className="flex h-11 items-center justify-center rounded-xl bg-[#2563EB] text-sm font-bold text-white transition active:scale-[0.97] disabled:opacity-40">{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </GroupSheet>
  );
}

// A row in the top-right ••• menu.
const MenuItem = ({ label, Icon, onSelect }) => (
  <button type="button" role="menuitem" onClick={onSelect} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[15px] text-zinc-100 hover:bg-white/[0.06]">
    <span>{label}</span><Icon size={18} strokeWidth={1.9} aria-hidden className="text-zinc-300" />
  </button>
);

// An on/off switch drawn inside a row button (the row carries role="switch").
const SwitchKnob = ({ on }) => (
  <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-[#2563EB]' : 'bg-zinc-700'}`}>
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${on ? 'left-[22px]' : 'left-0.5'}`} />
  </span>
);

const permissionsFor = (noun) => [
  { key: 'admins_only_edit', title: `Edit ${noun} info`, hint: 'Name, description and photo' },
  { key: 'admins_only_add', title: 'Add members', hint: `Bring new travellers into the ${noun}` }
];

export default function GroupInfoScreen({
  supabase, userId, group, title, candidates, blockedIds, muted, vanishMode, backRef, api: apiProp = null,
  memberTotal = null, membersLoading = false, sharedSection = null, extraSection = null, wallpaperLabel = '', onOpenWallpaper = null,
  onClose, onToggleMute, onToggleVanish, onSearch, onMessageMember, onOpenProfile, onClearChat, onGroupChanged, onGone, onToast
}) {
  const fallbackApi = useMemo(() => (apiProp ? null : groupInfoApi(supabase, userId, group.id)), [apiProp, group.id, supabase, userId]);
  const api = apiProp || fallbackApi;
  const isCommunity = api.kind === 'community';
  const noun = isCommunity ? 'community' : 'group';
  const Noun = isCommunity ? 'Community' : 'Group';
  const limits = { nameMin: api.nameMin, nameMax: api.nameMax, descriptionMax: api.descriptionMax };
  const [photoBusy, setPhotoBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editBusy, setEditBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [memberSheet, setMemberSheet] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [permissionsBusy, setPermissionsBusy] = useState(false);
  const [discoverBusy, setDiscoverBusy] = useState(false);
  const [memberQuery, setMemberQuery] = useState(null);
  const [creatorProfile, setCreatorProfile] = useState(null);
  const photoInputRef = useRef(null);
  const toast = (text, type) => onToast?.(text, type);

  const me = group.members.find((member) => member.user_id === userId) || null;
  const isAdmin = isAdminRole(me?.role);
  const canEditInfo = Boolean(me) && (isAdmin || !group.admins_only_edit);
  const full = group.members.length >= api.maxPeople;
  // The community's creator deletes it rather than leaving; in a group any admin may delete it.
  const canLeave = Boolean(me) && !(isCommunity && me.role === 'owner');
  const canDelete = isCommunity ? me?.role === 'owner' : isAdmin;
  const canAdd = Boolean(me) && (isAdmin || !group.admins_only_add);
  const memberIds = useMemo(() => group.members.map((member) => member.user_id), [group.members]);
  // You first, then admins, then everyone else by name.
  const members = useMemo(() => [...group.members].sort((first, second) => {
    const rank = (member) => (member.user_id === userId ? 0 : member.role === 'owner' ? 1 : member.role === 'admin' ? 2 : 3);
    return rank(first) - rank(second) || nameOf(first).localeCompare(nameOf(second));
  }), [group.members, userId]);
  const term = (memberQuery || '').trim().replace(/^@/, '').toLowerCase();
  const shownMembers = term
    ? members.filter((member) => `${member.profile?.username || ''} ${member.profile?.full_name || ''}`.toLowerCase().includes(term))
    : members;
  const total = Math.max(memberTotal ?? 0, group.members.length);
  const memberCount = `${total} ${total === 1 ? 'member' : 'members'}`;

  // "Created by name · 22 Dec 2026": the creator's profile comes from the members, or is looked up if they left.
  const creatorMember = group.members.find((member) => member.user_id === group.created_by) || null;
  const creatorInGroup = Boolean(creatorMember);
  useEffect(() => {
    if (creatorInGroup || !group.created_by) return undefined;
    let active = true;
    void supabase.from('profiles').select('id,username,full_name').eq('id', group.created_by).maybeSingle()
      .then(({ data }) => { if (active && data) setCreatorProfile(data); });
    return () => { active = false; };
  }, [creatorInGroup, group.created_by, supabase]);
  const creatorUsername = creatorMember?.profile?.username || creatorProfile?.username || '';
  const createdDate = createdOn(group.created_at);
  const createdBy = group.created_by === userId ? 'you' : creatorUsername || '';
  const footer = [createdBy ? `Created by ${createdBy}` : 'Created', createdDate].filter(Boolean).join(createdBy ? ' · ' : ' ');

  // Android back and Escape close the top layer first, then Group info.
  useEffect(() => {
    backRef.current = () => {
      if (confirm) { if (!actionBusy) setConfirm(null); }
      else if (editing) { if (!editBusy) setEditing(null); }
      else if (memberSheet) setMemberSheet(null);
      else if (permissionsOpen) { if (!permissionsBusy) setPermissionsOpen(false); }
      else if (addOpen) { if (!addBusy) setAddOpen(false); }
      else if (menuOpen) setMenuOpen(false);
      else onClose();
    };
  });
  useEffect(() => () => { backRef.current = null; }, [backRef]);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !event.defaultPrevented) backRef.current?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [backRef]);

  const saveField = async (field, value) => {
    const values = {
      name: field === 'name' ? value : group.name || '',
      description: field === 'description' ? value : group.description || '',
      avatarUrl: group.avatar_url || ''
    };
    setEditBusy(true);
    const result = await api.update(group, values);
    setEditBusy(false);
    if (result.error) {
      logError(`${Noun} details save error`, result.error);
      toast(api.errorText(field === 'name' ? `${Noun} name could not be saved.` : 'Description could not be saved.', result.error, result.migrationPending), 'err');
      return;
    }
    setEditing(null);
    onGroupChanged((current) => ({ ...current, name: values.name, description: values.description }));
    toast(field === 'name' ? `${Noun} name saved.` : values.description ? 'Description saved.' : 'Description removed.');
  };

  const changePhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || photoBusy) return;
    setPhotoBusy(true);
    let failure = null;
    let pending = false;
    try {
      const uploaded = await api.uploadPhoto(file);
      const result = await api.update(group, {
        name: group.name || '', description: group.description || '', avatarUrl: uploaded.url
      });
      if (result.error) {
        failure = result.error;
        pending = result.migrationPending;
        await api.removePhoto(uploaded.path);
      } else {
        onGroupChanged((current) => ({ ...current, avatar_url: uploaded.url }));
        toast(`${Noun} photo updated.`);
      }
    } catch (error) {
      failure = error;
    } finally {
      setPhotoBusy(false);
    }
    if (failure) {
      logError(`${Noun} photo error`, failure);
      toast(api.errorText(`${Noun} photo could not be changed.`, failure, pending), 'err');
    }
  };
  const pickPhoto = () => { setMenuOpen(false); photoInputRef.current?.click(); };

  const shareGroup = async () => {
    setMenuOpen(false);
    const text = api.shareText({ title, description: group.description, members: group.members, total });
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `“${title}” on Caspian Pal`, text });
        toast(`${Noun} details shared.`);
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast(`${Noun} details copied. Paste them anywhere to share.`);
    } catch (error) {
      logError(`${Noun} share error`, error);
      toast(`Could not copy the ${noun} details.`, 'err');
    }
  };

  const addMembers = async (_name, ids, people = []) => {
    if (!ids.length || addBusy) return;
    setAddBusy(true);
    const result = await api.addMembers(ids);
    setAddBusy(false);
    if (result.error) {
      logError(`Add ${noun} members error`, result.error);
      toast(api.errorText(ids.length === 1 ? 'Traveller could not be added.' : 'Travellers could not be added.', result.error, result.migrationPending), 'err');
      return;
    }
    setAddOpen(false);
    const joined = people.filter((person) => ids.includes(person.id) && !memberIds.includes(person.id));
    onGroupChanged((current) => ({
      ...current,
      members: [...current.members, ...joined.map((person) => ({ group_id: group.id, user_id: person.id, role: 'member', profile: person }))]
    }));
    toast(ids.length === 1 ? `${joined[0]?.username || 'Traveller'} added to the ${noun}.` : `${ids.length} travellers added to the ${noun}.`);
  };

  const changeRole = async (member, role) => {
    setActionBusy(true);
    const result = await api.setRole(member.user_id, role);
    setActionBusy(false);
    setMemberSheet(null);
    if (result.error) {
      logError(`${Noun} role error`, result.error);
      toast(api.errorText(role === 'admin' ? `Could not make them a ${noun} admin.` : `Could not dismiss them as ${noun} admin.`, result.error, result.migrationPending), 'err');
      return;
    }
    onGroupChanged((current) => ({
      ...current,
      members: current.members.map((item) => (item.user_id === member.user_id ? { ...item, role } : item))
    }));
    toast(role === 'admin' ? `${nameOf(member)} is now a ${noun} admin.` : `${nameOf(member)} is no longer a ${noun} admin.`);
  };

  const changePermission = async (key, adminsOnly) => {
    if (!isAdmin || permissionsBusy || Boolean(group[key]) === adminsOnly) return;
    const next = { admins_only_edit: Boolean(group.admins_only_edit), admins_only_add: Boolean(group.admins_only_add), [key]: adminsOnly };
    setPermissionsBusy(true);
    const result = await api.setPermissions({ adminsOnlyEdit: next.admins_only_edit, adminsOnlyAdd: next.admins_only_add });
    setPermissionsBusy(false);
    if (result.error) {
      logError(`${Noun} permissions error`, result.error);
      toast(api.errorText(`${Noun} permissions could not be saved.`, result.error, result.migrationPending), 'err');
      return;
    }
    onGroupChanged((current) => ({ ...current, ...next }));
    toast(`${Noun} permissions updated.`);
  };

  // Communities only: "Public community" (admins switch it; see SuggestedCommunities.jsx). Off means
  // members only, which is how every community starts.
  const listed = group.is_discoverable === true;
  const changeDiscoverable = async () => {
    if (discoverBusy || typeof api.setDiscoverable !== 'function') return;
    if (!isAdmin) {
      toast('Only community admins can change this.');
      return;
    }
    const next = !listed;
    setDiscoverBusy(true);
    const result = await api.setDiscoverable(next);
    setDiscoverBusy(false);
    if (result.error) {
      logError('Public community error', result.error);
      toast(api.errorText(next ? 'Couldn’t make it public.' : 'Couldn’t make it members only.', result.error, result.migrationPending), 'err');
      return;
    }
    onGroupChanged((current) => ({ ...current, is_discoverable: next }));
    toast(next ? 'Public now. Any traveller can find and join it.' : 'Members only now. Only people members add can see it.');
  };

  const runConfirmed = async () => {
    if (!confirm || actionBusy) return;
    if (confirm.kind === 'clear') {
      setConfirm(null);
      onClearChat();
      return;
    }
    setActionBusy(true);
    if (confirm.kind === 'remove') {
      const { member } = confirm;
      const result = await api.removeMember(member.user_id);
      setActionBusy(false);
      setConfirm(null);
      if (result.error) {
        logError(`Remove ${noun} member error`, result.error);
        toast(api.errorText(`${nameOf(member)} could not be removed.`, result.error, result.migrationPending), 'err');
        return;
      }
      onGroupChanged((current) => ({ ...current, members: current.members.filter((item) => item.user_id !== member.user_id) }));
      toast(`${nameOf(member)} was removed from the ${noun}.`);
      return;
    }
    const leaving = confirm.kind === 'leave';
    const result = leaving ? await api.leave() : await api.remove();
    setActionBusy(false);
    if (result.error) {
      setConfirm(null);
      logError(leaving ? `Leave ${noun} error` : `Delete ${noun} error`, result.error);
      toast(api.errorText(leaving ? `Could not leave the ${noun}.` : `${Noun} could not be deleted.`, result.error, result.migrationPending), 'err');
      return;
    }
    onGone(leaving ? 'left' : 'deleted');
  };

  const onlyAdmin = !isCommunity && isAdmin && group.members.filter((member) => member.role === 'admin').length === 1 && group.members.length > 1;
  const CONFIRM_COPY = {
    clear: {
      title: 'Clear this chat?',
      body: `Messages up to now disappear from this chat on this device. Everyone else in the ${noun} still sees them.`,
      action: 'Clear chat', busyAction: 'Clearing…', Icon: Eraser
    },
    leave: {
      title: `Leave “${title}”?`,
      body: isCommunity
        ? (listed
          ? 'You’ll leave this community and its groups. You can join again from Public communities.'
          : 'You’ll leave this community and its groups. A member can add you back.')
        : `You’ll stop getting messages from this group. ${onlyAdmin ? 'The longest-standing member becomes group admin. ' : ''}Members can add you back.`,
      action: `Leave ${noun}`, busyAction: 'Leaving…', Icon: LogOut
    },
    delete: {
      title: `Delete “${title}”?`,
      body: isCommunity
        ? 'The community, its groups and all of their messages are deleted for everyone. This can’t be undone.'
        : 'The group and all of its messages are deleted for everyone. This can’t be undone.',
      action: `Delete ${noun}`, busyAction: 'Deleting…', Icon: Trash2
    },
    remove: {
      title: `Remove ${confirm?.member ? nameOf(confirm.member) : ''}?`,
      body: isCommunity ? 'They’ll leave this community and its groups and can’t join again on their own. A member can add them back.' : 'They’ll stop getting messages from this group. You can add them back later.',
      action: 'Remove', busyAction: 'Removing…', Icon: UserMinus
    }
  };
  const confirmCopy = confirm ? CONFIRM_COPY[confirm.kind] : null;

  const sheetMember = memberSheet ? group.members.find((member) => member.user_id === memberSheet) || null : null;
  const sheetMemberIsCreator = sheetMember?.user_id === group.created_by || sheetMember?.role === 'owner';
  const sheetAction = (label, Icon, onSelect, { danger = false } = {}) => (
    <button
      type="button"
      role="menuitem"
      disabled={actionBusy}
      onClick={onSelect}
      className={`flex w-full items-center gap-3.5 px-5 py-3.5 text-left text-[15px] transition-colors hover:bg-white/[0.05] active:bg-white/10 disabled:opacity-50 ${danger ? 'font-semibold text-rose-400' : 'text-cp-ink'}`}
    >
      <Icon size={20} strokeWidth={1.9} aria-hidden className={danger ? 'text-rose-400' : 'text-zinc-300'} />
      <span>{label}</span>
    </button>
  );
  const quickAction = (label, Icon, onSelect, disabled = false) => (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      data-quick-action={label}
      className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/[0.06] bg-cp-card px-1 py-3 text-[12px] font-semibold text-cp-ink transition active:scale-95 disabled:opacity-40"
    >
      <Icon size={21} strokeWidth={2} aria-hidden className="text-cp-link" />
      {label}
    </button>
  );
  const adminPill = `${Noun} admin`;
  const permissionSummary = group.admins_only_edit && group.admins_only_add ? 'Only admins edit info and add members'
    : !group.admins_only_edit && !group.admins_only_add ? 'All members can edit info and add members'
      : group.admins_only_edit ? 'Only admins edit info · All members add' : 'All members edit info · Only admins add';
  const sectionLabel = 'm-0 px-5 pb-2 pt-6 text-[12px] font-bold uppercase tracking-[0.07em] text-zinc-500';
  const rowClass = 'flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.04] active:bg-white/[0.07]';

  return createPortal(
    <div className={`${APP_FRAME} z-[140] flex flex-col bg-black text-white`} data-group-info={noun}>
      <header className="cp-chat-top relative z-10 flex shrink-0 items-center justify-between bg-black pb-1 pl-1 pr-1.5">
        <button type="button" aria-label="Back to chat" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 active:bg-white/15 cp-hit"><ArrowLeft size={22} /></button>
        <h1 className="sr-only">{Noun} info</h1>
        <div className="relative">
          <button type="button" aria-label={`${Noun} options`} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)} className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${menuOpen ? 'bg-white/10' : ''} cp-hit`}><MoreHorizontal size={22} /></button>
          {menuOpen && (
            <>
              <div aria-hidden="true" className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div role="menu" aria-label={`${Noun} options`} className="cp-pop-in absolute right-0 top-full z-40 mt-1 w-60 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-[0_12px_40px_rgba(0,0,0,0.6)]" style={{ transformOrigin: 'top right' }}>
                {canEditInfo && <MenuItem label={`Change ${noun} photo`} Icon={Camera} onSelect={pickPhoto} />}
                {canEditInfo && <MenuItem label={`Edit ${noun} name`} Icon={Pencil} onSelect={() => { setMenuOpen(false); setEditing('name'); }} />}
                {canEditInfo && <MenuItem label={group.description ? 'Edit description' : 'Add description'} Icon={AlignLeft} onSelect={() => { setMenuOpen(false); setEditing('description'); }} />}
                <MenuItem label={`Share ${noun}`} Icon={Share2} onSelect={() => void shareGroup()} />
              </div>
            </>
          )}
        </div>
      </header>

      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto" style={{ paddingBottom: 'max(1.5rem, var(--cp-safe-bottom))' }}>
        <section aria-label={Noun} className="flex flex-col items-center px-6 pb-1 pt-2 text-center">
          <div className="relative">
            <button
              type="button"
              disabled={!canEditInfo || photoBusy}
              onClick={pickPhoto}
              aria-label={canEditInfo ? `Change ${noun} photo` : undefined}
              data-group-photo=""
              className="relative flex h-[104px] w-[104px] items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-zinc-300 disabled:cursor-default"
            >
              {group.avatar_url ? <img src={group.avatar_url} alt="" decoding="async" className="h-full w-full object-cover" /> : <Users size={44} strokeWidth={1.5} />}
              {photoBusy && <span className="absolute inset-0 flex items-center justify-center bg-black/55"><Loader2 size={26} className="animate-spin text-white" aria-label="Uploading photo" /></span>}
            </button>
            {canEditInfo && (
              <span aria-hidden className="pointer-events-none absolute bottom-0.5 right-0.5 flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-black bg-[#2563EB] text-white">
                <Camera size={14} strokeWidth={2.3} />
              </span>
            )}
            <input ref={photoInputRef} type="file" accept="image/*" className="hidden" data-group-photo-input="" onChange={(event) => void changePhoto(event)} />
          </div>
          <div className="mt-3.5 flex max-w-full items-center justify-center gap-1">
            <h2 data-group-info-title="" className="m-0 min-w-0 break-words text-[22px] font-bold leading-tight tracking-[-0.02em]">{title}</h2>
            {canEditInfo && (
              <button type="button" aria-label={`Edit ${noun} name`} onClick={() => setEditing('name')} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white cp-hit">
                <Pencil size={16} strokeWidth={2} />
              </button>
            )}
          </div>
          <p className="m-0 mt-0.5 text-[13px] text-zinc-400" data-info-subtitle="">{Noun} · {memberCount}</p>
          {group.description ? (
            canEditInfo ? (
              <button type="button" data-group-description="" onClick={() => setEditing('description')} aria-label={`Description: ${group.description}. Tap to edit`} className="mt-2.5 max-w-full whitespace-pre-line break-words rounded-xl px-2 py-1 text-sm leading-snug text-zinc-300 transition-colors hover:bg-white/[0.05] cp-hit">
                {group.description}
              </button>
            ) : (
              <p data-group-description="" className="m-0 mt-2.5 max-w-full whitespace-pre-line break-words text-sm leading-snug text-zinc-300">{group.description}</p>
            )
          ) : canEditInfo && (
            <button type="button" data-add-description="" onClick={() => setEditing('description')} className="mt-2 rounded-full px-3 py-1 text-sm font-semibold text-cp-link transition-colors hover:bg-white/[0.05] cp-hit">Add {noun} description</button>
          )}
        </section>

        <div className="mt-5 grid grid-cols-4 gap-2 px-4" data-group-quick-actions="">
          {quickAction('Message', MessagesIcon, onClose)}
          {quickAction('Search', Search, onSearch)}
          {quickAction('Add', UserPlus, () => setAddOpen(true), !canAdd || full)}
          {quickAction('Share', Share2, () => void shareGroup())}
        </div>

        {sharedSection}

        {extraSection}

        <section aria-label="Members" className="mx-4 mt-5 overflow-hidden rounded-2xl border border-white/[0.06] bg-cp-card">
          <div className="flex items-center justify-between pb-1 pl-4 pr-2 pt-2.5">
            <h3 className="m-0 text-[15px] font-bold text-cp-ink">{memberCount}</h3>
            <button type="button" aria-label={memberQuery === null ? 'Search members' : 'Close member search'} aria-pressed={memberQuery !== null} onClick={() => setMemberQuery((current) => (current === null ? '' : null))} className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white cp-hit">
              {memberQuery === null ? <Search size={18} /> : <X size={18} />}
            </button>
          </div>
          {memberQuery !== null && (
            <div className="relative px-4 pb-2">
              <Search size={15} aria-hidden className="absolute left-7 top-3 text-cp-faint" />
              <input autoFocus value={memberQuery} onChange={(event) => setMemberQuery(event.target.value)} placeholder="Search members" aria-label="Search members" data-member-search="" className="cp-input h-10 w-full rounded-full pl-9 pr-3.5 text-sm" />
            </div>
          )}
          {canAdd && !term && (
            <button type="button" data-add-members="" disabled={full} onClick={() => setAddOpen(true)} className={`${rowClass} py-2.5 disabled:opacity-45`}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white"><UserPlus size={20} strokeWidth={2.2} /></span>
              <span className="text-[15px] font-semibold text-cp-link">{full ? `Group is full (${api.maxPeople} people)` : 'Add members'}</span>
            </button>
          )}
          <ul className="m-0 list-none p-0 pb-1">
            {shownMembers.map((member) => {
              const isMe = member.user_id === userId;
              const content = (
                <>
                  <TravellerAvatar profile={member.profile} size="h-11 w-11" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-cp-ink">{isMe ? 'You' : nameOf(member)}</span>
                    {member.profile?.username && <span className="block truncate text-xs text-zinc-400">{member.profile.username}</span>}
                  </span>
                  {isAdminRole(member.role) && <span data-admin-pill="" className="shrink-0 rounded-full bg-[#2563EB]/15 px-2 py-0.5 text-[11px] font-semibold text-cp-link">{adminPill}</span>}
                </>
              );
              return (
                <li key={member.user_id} data-group-member={member.profile?.username || member.user_id}>
                  {isMe ? (
                    <div className="flex items-center gap-3.5 px-4 py-2.5">{content}</div>
                  ) : (
                    <button type="button" onClick={() => setMemberSheet(member.user_id)} aria-label={`${nameOf(member)}: options`} className={`${rowClass} py-2.5`}>{content}</button>
                  )}
                </li>
              );
            })}
          </ul>
          {membersLoading && !term && <SkeletonGroup label="Loading members" className="px-4 pb-3"><ListRowSkeleton rows={3} /></SkeletonGroup>}
          {!membersLoading && total > group.members.length && !term && <p className="m-0 px-4 pb-3 text-center text-xs text-cp-faint">Showing the first {group.members.length} members.</p>}
          {term && !shownMembers.length && <p className="m-0 px-4 pb-4 pt-1 text-center text-sm text-cp-sub">No members match “{memberQuery.trim()}”.</p>}
        </section>

        <h3 className={sectionLabel}>{Noun} settings</h3>
        <section aria-label={`${Noun} settings`} className="mx-4 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.06] bg-cp-card">
          <button type="button" data-group-permissions-row="" onClick={() => setPermissionsOpen(true)} className={rowClass}>
            <ShieldCheck size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] text-cp-ink">{Noun} permissions</span>
              <span className="block truncate text-xs text-zinc-400">{permissionSummary}</span>
            </span>
            <ChevronRight size={17} aria-hidden className="shrink-0 text-zinc-600" />
          </button>
          {isCommunity && typeof api.setDiscoverable === 'function' && (
            <button type="button" role="switch" aria-checked={listed} aria-label="Public community" data-community-discoverable="" disabled={discoverBusy} onClick={() => void changeDiscoverable()} className={rowClass}>
              <Compass size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] text-cp-ink">Public community</span>
                <span className="block text-xs text-zinc-400">
                  {listed ? 'On: any traveller can find it and join' : isAdmin ? 'Off: members only' : 'Off: members only. Only admins can change this'}
                </span>
              </span>
              <SwitchKnob on={listed} />
            </button>
          )}
          <button type="button" role="switch" aria-checked={!muted} aria-label="Notifications" data-group-mute="" onClick={onToggleMute} className={rowClass}>
            {muted ? <BellOff size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" /> : <Bell size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" />}
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] text-cp-ink">Notifications</span>
              <span className="block text-xs text-zinc-400">{muted ? 'Muted on this device' : 'On'}</span>
            </span>
            <SwitchKnob on={!muted} />
          </button>
          <button type="button" role="switch" aria-checked={vanishMode} aria-label="Disappearing messages" data-group-vanish="" onClick={onToggleVanish} className={rowClass}>
            <Timer size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] text-cp-ink">Disappearing messages</span>
              <span className="block text-xs text-zinc-400">{vanishMode ? 'On: cleared when you leave the chat' : 'Off'}</span>
            </span>
            <SwitchKnob on={vanishMode} />
          </button>
          {typeof onOpenWallpaper === 'function' && (
            <button type="button" data-chat-wallpaper-row="" onClick={onOpenWallpaper} className={rowClass}>
              <Palette size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] text-cp-ink">Theme & wallpaper</span>
                <span className="block truncate text-xs text-zinc-400" data-chat-wallpaper-summary="">{wallpaperLabel || 'Default'}</span>
              </span>
              <ChevronRight size={17} aria-hidden className="shrink-0 text-zinc-600" />
            </button>
          )}
        </section>

        <section aria-label="Chat actions" className="mx-4 mt-5 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.06] bg-cp-card">
          <button type="button" data-clear-chat="" onClick={() => setConfirm({ kind: 'clear' })} className={`${rowClass} text-[15px] text-cp-ink`}>
            <Eraser size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" />Clear chat
          </button>
          {canLeave && (
            <button type="button" data-leave-group="" onClick={() => setConfirm({ kind: 'leave' })} className={`${rowClass} text-[15px] font-semibold text-rose-400`}>
              <LogOut size={20} strokeWidth={1.9} aria-hidden className="shrink-0" />Leave {noun}
            </button>
          )}
          {canDelete && (
            <button type="button" data-delete-group="" onClick={() => setConfirm({ kind: 'delete' })} className={`${rowClass} text-[15px] font-semibold text-rose-400`}>
              <Trash2 size={20} strokeWidth={1.9} aria-hidden className="shrink-0" />Delete {noun}
            </button>
          )}
        </section>

        {footer && <p data-group-created="" className="m-0 mt-6 px-6 text-center text-xs text-zinc-500">{footer}</p>}
      </div>

      {addOpen && (
        <CreateGroupSheet
          mode="add"
          supabase={supabase}
          userId={userId}
          candidates={candidates}
          blockedIds={blockedIds}
          existingIds={memberIds}
          maxPeople={api.maxPeople}
          busy={addBusy}
          onClose={() => setAddOpen(false)}
          onCreate={addMembers}
        />
      )}

      {editing && (
        <EditFieldSheet
          field={editing}
          initial={editing === 'name' ? group.name || '' : group.description || ''}
          noun={noun}
          limits={limits}
          busy={editBusy}
          onSave={(value) => void saveField(editing, value)}
          onClose={() => setEditing(null)}
        />
      )}

      {permissionsOpen && (
        <GroupSheet label={`${Noun} permissions`} busy={permissionsBusy} onClose={() => setPermissionsOpen(false)} data="permissions">
          <div className="px-5 pb-1 pt-3">
            <h2 className="m-0 text-lg font-bold tracking-[-0.02em]">{Noun} permissions</h2>
            <p className="m-0 mt-1 text-sm text-cp-sub">{isAdmin ? `Choose who can change the ${noun} and bring new people in.` : `Only ${noun} admins can change these.`}</p>
            {permissionsFor(noun).map((permission) => (
              <div key={permission.key} role="radiogroup" aria-label={permission.title} data-permission={permission.key} className="mt-4">
                <p className="m-0 text-[13px] font-bold text-cp-ink">{permission.title}</p>
                <p className="m-0 mb-1.5 text-xs text-cp-faint">{permission.hint}</p>
                <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08]">
                  {[['All members', false], ['Only admins', true]].map(([label, adminsOnly]) => {
                    const checked = Boolean(group[permission.key]) === adminsOnly;
                    return (
                      <button
                        key={label}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        disabled={!isAdmin || permissionsBusy}
                        onClick={() => void changePermission(permission.key, adminsOnly)}
                        className="flex w-full items-center justify-between px-3.5 py-3 text-left text-[15px] text-cp-ink transition-colors hover:bg-white/[0.04] disabled:cursor-default"
                      >
                        <span>{label}</span>
                        <span aria-hidden className={`flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 ${checked ? 'border-[#2563EB] bg-[#2563EB]' : 'border-zinc-600'}`}>
                          {checked && <Check size={13} strokeWidth={3.2} className="text-white" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setPermissionsOpen(false)} disabled={permissionsBusy} className={`${ui.secondary} mt-4 h-11 w-full text-sm`}>Done</button>
          </div>
        </GroupSheet>
      )}

      {sheetMember && (
        <GroupSheet label={`${nameOf(sheetMember)} options`} busy={actionBusy} onClose={() => setMemberSheet(null)} data="member">
          <header className="flex items-center gap-3 border-b border-white/[0.06] px-5 pb-3.5 pt-3">
            <TravellerAvatar profile={sheetMember.profile} size="h-11 w-11" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold">{nameOf(sheetMember)}</span>
              {sheetMember.profile?.username && <span className="block truncate text-xs text-zinc-400">{sheetMember.profile.username}</span>}
            </span>
            {isAdminRole(sheetMember.role) && <span className="shrink-0 rounded-full bg-[#2563EB]/15 px-2 py-0.5 text-[11px] font-semibold text-cp-link">{adminPill}</span>}
          </header>
          <div role="menu" aria-label={`${nameOf(sheetMember)} options`} className="py-1">
            {typeof onOpenProfile === 'function' && sheetAction('View profile', UserRound, () => { setMemberSheet(null); onOpenProfile(sheetMember.user_id); })}
            {typeof onMessageMember === 'function' && sheetAction(`Message ${sheetMember.profile?.username || nameOf(sheetMember)}`, MessagesIcon, () => { setMemberSheet(null); onMessageMember(sheetMember.user_id); })}
            {isAdmin && !isAdminRole(sheetMember.role) && sheetAction(`Make ${noun} admin`, ShieldCheck, () => void changeRole(sheetMember, 'admin'))}
            {isAdmin && isAdminRole(sheetMember.role) && !sheetMemberIsCreator && sheetAction(`Dismiss as ${noun} admin`, ShieldOff, () => void changeRole(sheetMember, 'member'))}
            {isAdmin && !sheetMemberIsCreator && sheetAction(`Remove from ${noun}`, UserMinus, () => { setMemberSheet(null); setConfirm({ kind: 'remove', member: sheetMember }); }, { danger: true })}
          </div>
        </GroupSheet>
      )}

      {confirmCopy && (
        <GroupSheet label={confirmCopy.title} busy={actionBusy} onClose={() => setConfirm(null)} data={`confirm-${confirm.kind}`}>
          <div className="px-5 pt-3" data-group-confirm={confirm.kind}>
            <h2 className="m-0 break-words text-lg font-bold leading-snug tracking-[-0.02em]">{confirmCopy.title}</h2>
            <div className="space-y-4 pb-2 pt-2">
              <p className="text-sm leading-relaxed text-cp-ink-3">{confirmCopy.body}</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" disabled={actionBusy} onClick={() => setConfirm(null)} className={`${ui.secondary} h-11 text-sm`}>Cancel</button>
                <button type="button" disabled={actionBusy} onClick={() => void runConfirmed()} className={`${ui.danger} h-11 text-sm`}>
                  <confirmCopy.Icon size={16} aria-hidden />{actionBusy ? confirmCopy.busyAction : confirmCopy.action}
                </button>
              </div>
            </div>
          </div>
        </GroupSheet>
      )}
    </div>,
    document.body
  );
}
