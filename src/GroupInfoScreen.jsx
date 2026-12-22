// "Group info" for an open group chat: photo, name and description, members (admins can make admin
// or remove), Add members, mute, Leave group and Delete group. Full height inside the app frame.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft, Bell, BellOff, Camera, ChevronRight, Loader2, LogOut, ShieldCheck, ShieldOff, Trash2, UserMinus, UserPlus, UserRound, Users
} from 'lucide-react';
import { APP_FRAME } from './appFrame';
import { TravellerAvatar } from './travelUi';
import { ui } from './travelTheme';
import CreateGroupSheet from './CreateGroupSheet';
import {
  MAX_GROUP_DESCRIPTION, MAX_GROUP_NAME, MAX_GROUP_PEOPLE, addGroupMembers, deleteGroupChat, groupErrorText, leaveGroupChat,
  removeGroupMember, removeUploadedPhoto, setGroupMemberRole, updateGroupChat, uploadGroupPhoto
} from './groupApi';

const nameOf = (member) => member.profile?.full_name || (member.profile?.username ? `@${member.profile.username}` : 'Traveller');
const logError = (label, error) => console.error(`${label}:`, error?.code ? `${error.code}: ${error.message}` : error?.message || error, error?.details || '', error?.hint || '');

// A bottom sheet over Group info: a member's actions, or a confirmation. Rendered into the body, since
// the app frame is transformed on wide screens and would offset a fixed sheet nested inside it.
function GroupSheet({ label, busy = false, onClose, children }) {
  return createPortal(
    <div className={`${APP_FRAME} z-[150] flex items-end`}>
      <div data-sheet-backdrop="true" className="cp-fade-in absolute inset-0 bg-black/60" onClick={() => { if (!busy) onClose(); }} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="cp-sheet-up relative w-full overflow-hidden rounded-t-[22px] border border-white/[0.08] bg-cp-card text-cp-ink shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-white/20" />
        {children}
      </section>
    </div>,
    document.body
  );
}

export default function GroupInfoScreen({
  supabase, userId, group, title, candidates, blockedIds, muted, backRef,
  onClose, onToggleMute, onOpenProfile, onGroupChanged, onGone, onToast
}) {
  const [nameDraft, setNameDraft] = useState(group.name || '');
  const [descriptionDraft, setDescriptionDraft] = useState(group.description || '');
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [memberSheet, setMemberSheet] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const photoInputRef = useRef(null);
  const toast = (text, type) => onToast?.(text, type);

  const me = group.members.find((member) => member.user_id === userId) || null;
  const isAdmin = me?.role === 'admin';
  const memberIds = useMemo(() => group.members.map((member) => member.user_id), [group.members]);
  // You first, then admins, then everyone else by name.
  const members = useMemo(() => [...group.members].sort((first, second) => {
    const rank = (member) => (member.user_id === userId ? 0 : member.role === 'admin' ? 1 : 2);
    return rank(first) - rank(second) || nameOf(first).localeCompare(nameOf(second));
  }), [group.members, userId]);
  const dirty = nameDraft.trim() !== (group.name || '') || descriptionDraft.trim() !== (group.description || '');
  const full = group.members.length >= MAX_GROUP_PEOPLE;

  // Android back and Escape close the top sheet first, then Group info.
  useEffect(() => {
    backRef.current = () => {
      if (confirm) { if (!actionBusy) setConfirm(null); }
      else if (memberSheet) setMemberSheet(null);
      else if (addOpen) { if (!addBusy) setAddOpen(false); }
      else onClose();
    };
  });
  useEffect(() => () => { backRef.current = null; }, [backRef]);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !event.defaultPrevented) backRef.current?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [backRef]);

  const saveDetails = async (event) => {
    event.preventDefault();
    if (!dirty || saving) return;
    const values = { name: nameDraft.trim(), description: descriptionDraft.trim(), avatarUrl: group.avatar_url || '' };
    setSaving(true);
    const result = await updateGroupChat(supabase, group, values);
    setSaving(false);
    if (result.error) {
      logError('Group details save error', result.error);
      toast(groupErrorText('Group details could not be saved.', result.error, result.migrationPending), 'err');
      return;
    }
    setNameDraft(values.name);
    setDescriptionDraft(values.description);
    onGroupChanged((current) => ({ ...current, name: values.name, description: values.description }));
    toast('Group details saved.');
  };

  const changePhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || photoBusy) return;
    setPhotoBusy(true);
    let failure = null;
    let pending = false;
    try {
      const uploaded = await uploadGroupPhoto(supabase, { userId, groupId: group.id, file });
      const result = await updateGroupChat(supabase, group, {
        name: group.name || '', description: group.description || '', avatarUrl: uploaded.url
      });
      if (result.error) {
        failure = result.error;
        pending = result.migrationPending;
        await removeUploadedPhoto(supabase, uploaded.path);
      } else {
        onGroupChanged((current) => ({ ...current, avatar_url: uploaded.url }));
        toast('Group photo updated.');
      }
    } catch (error) {
      failure = error;
    } finally {
      setPhotoBusy(false);
    }
    if (failure) {
      logError('Group photo error', failure);
      toast(groupErrorText('Group photo could not be changed.', failure, pending), 'err');
    }
  };

  const addMembers = async (_name, ids, people = []) => {
    if (!ids.length || addBusy) return;
    setAddBusy(true);
    const result = await addGroupMembers(supabase, group.id, ids);
    setAddBusy(false);
    if (result.error) {
      logError('Add group members error', result.error);
      toast(groupErrorText(ids.length === 1 ? 'Traveller could not be added.' : 'Travellers could not be added.', result.error, result.migrationPending), 'err');
      return;
    }
    setAddOpen(false);
    const joined = people.filter((person) => ids.includes(person.id) && !memberIds.includes(person.id));
    onGroupChanged((current) => ({
      ...current,
      members: [...current.members, ...joined.map((person) => ({ group_id: group.id, user_id: person.id, role: 'member', profile: person }))]
    }));
    toast(ids.length === 1 ? `${joined[0]?.username ? `@${joined[0].username}` : 'Traveller'} added to the group.` : `${ids.length} travellers added to the group.`);
  };

  const changeRole = async (member, role) => {
    setActionBusy(true);
    const result = await setGroupMemberRole(supabase, group.id, member.user_id, role);
    setActionBusy(false);
    setMemberSheet(null);
    if (result.error) {
      logError('Group role error', result.error);
      toast(groupErrorText(role === 'admin' ? 'Could not make them an admin.' : 'Could not dismiss them as admin.', result.error, result.migrationPending), 'err');
      return;
    }
    onGroupChanged((current) => ({
      ...current,
      members: current.members.map((item) => (item.user_id === member.user_id ? { ...item, role } : item))
    }));
    toast(role === 'admin' ? `${nameOf(member)} is now an admin.` : `${nameOf(member)} is no longer an admin.`);
  };

  const runConfirmed = async () => {
    if (!confirm || actionBusy) return;
    setActionBusy(true);
    if (confirm.kind === 'remove') {
      const { member } = confirm;
      const result = await removeGroupMember(supabase, group.id, member.user_id);
      setActionBusy(false);
      setConfirm(null);
      if (result.error) {
        logError('Remove group member error', result.error);
        toast(groupErrorText(`${nameOf(member)} could not be removed.`, result.error, result.migrationPending), 'err');
        return;
      }
      onGroupChanged((current) => ({ ...current, members: current.members.filter((item) => item.user_id !== member.user_id) }));
      toast(`${nameOf(member)} was removed from the group.`);
      return;
    }
    const leaving = confirm.kind === 'leave';
    const result = leaving ? await leaveGroupChat(supabase, group.id, userId) : await deleteGroupChat(supabase, group.id);
    setActionBusy(false);
    if (result.error) {
      setConfirm(null);
      logError(leaving ? 'Leave group error' : 'Delete group error', result.error);
      toast(groupErrorText(leaving ? 'Could not leave the group.' : 'Group could not be deleted.', result.error, result.migrationPending), 'err');
      return;
    }
    onGone(leaving ? 'left' : 'deleted');
  };

  const onlyAdmin = isAdmin && group.members.filter((member) => member.role === 'admin').length === 1 && group.members.length > 1;
  const confirmCopy = !confirm ? null
    : confirm.kind === 'leave' ? {
      title: `Leave “${title}”?`,
      body: `You’ll stop getting messages from this group. ${onlyAdmin ? 'The longest-standing member becomes admin. ' : ''}Members can add you back.`,
      action: 'Leave group', busyAction: 'Leaving…', Icon: LogOut
    }
      : confirm.kind === 'delete' ? {
        title: `Delete “${title}”?`,
        body: 'The group and all of its messages are deleted for everyone. This can’t be undone.',
        action: 'Delete group', busyAction: 'Deleting…', Icon: Trash2
      }
        : {
          title: `Remove ${nameOf(confirm.member)}?`,
          body: 'They’ll stop getting messages from this group. You can add them back later.',
          action: 'Remove', busyAction: 'Removing…', Icon: UserMinus
        };

  const sheetMember = memberSheet ? group.members.find((member) => member.user_id === memberSheet) || null : null;
  const sheetMemberIsCreator = sheetMember?.user_id === group.created_by;
  const sheetAction = (label, Icon, onSelect, { danger = false } = {}) => (
    <button
      type="button"
      role="menuitem"
      disabled={actionBusy}
      onClick={onSelect}
      className={`flex w-full items-center gap-3.5 px-5 py-3.5 text-left text-[15px] transition-colors hover:bg-white/[0.05] active:bg-white/10 disabled:opacity-50 ${danger ? 'font-semibold text-rose-400' : 'text-zinc-100'}`}
    >
      <Icon size={20} strokeWidth={1.9} aria-hidden className={danger ? 'text-rose-400' : 'text-zinc-300'} />
      <span>{label}</span>
    </button>
  );

  return createPortal(
    <div className={`${APP_FRAME} z-[140] flex flex-col bg-black text-white`} data-group-info="">
      <header className="cp-chat-top flex shrink-0 items-center gap-1 border-b border-white/[0.06] bg-black pb-2 pl-1 pr-3">
        <button type="button" aria-label="Back to chat" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 active:bg-white/15"><ArrowLeft size={22} /></button>
        <h1 className="m-0 min-w-0 flex-1 truncate text-[17px] font-bold tracking-[-0.01em]">Group info</h1>
      </header>

      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto" style={{ paddingBottom: 'max(1.25rem, var(--cp-safe-bottom))' }}>
        <section className="flex flex-col items-center px-5 pb-5 pt-6 text-center">
          <div className="relative">
            <span data-group-photo="" className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-zinc-300">
              {group.avatar_url ? <img src={group.avatar_url} alt="" decoding="async" className="h-full w-full object-cover" /> : <Users size={40} strokeWidth={1.6} />}
              {photoBusy && <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/55"><Loader2 size={26} className="animate-spin text-white" aria-label="Uploading photo" /></span>}
            </span>
            {me && (
              <button
                type="button"
                aria-label="Change group photo"
                disabled={photoBusy}
                onClick={() => photoInputRef.current?.click()}
                className="absolute -bottom-0.5 -right-0.5 flex h-9 w-9 items-center justify-center rounded-full border-[3px] border-black bg-[#2563EB] text-white transition active:scale-90 disabled:opacity-60"
              >
                <Camera size={16} strokeWidth={2.2} />
              </button>
            )}
            <input ref={photoInputRef} type="file" accept="image/*" className="hidden" data-group-photo-input="" onChange={(event) => void changePhoto(event)} />
          </div>
          <h2 data-group-info-title="" className="m-0 mt-3.5 max-w-full break-words text-xl font-bold leading-tight tracking-[-0.02em]">{title}</h2>
          <p className="m-0 mt-1 text-[13px] text-zinc-400">Group · {group.members.length} {group.members.length === 1 ? 'member' : 'members'}</p>
          {group.description && <p data-group-description="" className="m-0 mt-2 max-w-full whitespace-pre-line break-words text-sm leading-snug text-zinc-300">{group.description}</p>}
        </section>

        {me && (
          <form onSubmit={(event) => void saveDetails(event)} aria-label="Group details" className="mx-4 space-y-3 rounded-2xl border border-white/[0.06] bg-cp-card p-4">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-cp-sub">Group name</span>
              <input
                value={nameDraft}
                maxLength={MAX_GROUP_NAME}
                onChange={(event) => setNameDraft(event.target.value)}
                placeholder="e.g. Spiti Roadtrip"
                data-group-name-input=""
                className="cp-input h-11 w-full rounded-xl px-3.5 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 flex items-center justify-between text-xs font-semibold text-cp-sub">
                <span>Description</span>
                <span className="font-normal text-cp-faint">{descriptionDraft.length}/{MAX_GROUP_DESCRIPTION}</span>
              </span>
              <textarea
                value={descriptionDraft}
                maxLength={MAX_GROUP_DESCRIPTION}
                rows={2}
                onChange={(event) => setDescriptionDraft(event.target.value)}
                placeholder="What is this group for? Dates, route, budget…"
                data-group-description-input=""
                className="cp-input w-full resize-none rounded-xl px-3.5 py-2.5 text-sm leading-snug"
              />
            </label>
            <button type="submit" disabled={!dirty || saving} className="flex h-10 w-full items-center justify-center rounded-full bg-[#2563EB] text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-40">
              {saving ? 'Saving…' : 'Save'}
            </button>
          </form>
        )}

        <section aria-label="Members" className="mt-5">
          <div className="flex items-center justify-between px-5 pb-2">
            <h3 className="m-0 text-[13px] font-bold uppercase tracking-[0.06em] text-zinc-400">{group.members.length} {group.members.length === 1 ? 'member' : 'members'}</h3>
          </div>
          {me && (
            <div className="px-4 pb-2">
              <button
                type="button"
                data-add-members=""
                disabled={full}
                onClick={() => setAddOpen(true)}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#2563EB] text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-45"
              >
                <UserPlus size={18} strokeWidth={2.2} aria-hidden />{full ? 'Group is full (50 people)' : 'Add members'}
              </button>
            </div>
          )}
          <ul className="m-0 list-none p-0">
            {members.map((member) => {
              const isMe = member.user_id === userId;
              const content = (
                <>
                  <TravellerAvatar profile={member.profile} size="h-11 w-11" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-semibold text-white">{isMe ? 'You' : nameOf(member)}</span>
                      {member.role === 'admin' && <span data-admin-pill="" className="shrink-0 rounded-full bg-[#2563EB]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-cp-link">Admin</span>}
                    </span>
                    {member.profile?.username && <span className="block truncate text-xs text-zinc-400">@{member.profile.username}</span>}
                  </span>
                </>
              );
              const canOpen = !isMe && (isAdmin || typeof onOpenProfile === 'function');
              return (
                <li key={member.user_id} data-group-member={member.profile?.username || member.user_id}>
                  {canOpen ? (
                    <button
                      type="button"
                      onClick={() => (isAdmin ? setMemberSheet(member.user_id) : onOpenProfile(member.user_id))}
                      aria-label={isAdmin ? `${nameOf(member)}: member options` : `Open ${nameOf(member)} profile`}
                      className="flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-white/[0.04] active:bg-white/[0.08]"
                    >
                      {content}
                      <ChevronRight size={17} aria-hidden className="shrink-0 text-zinc-600" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-3 px-5 py-2.5">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-label="Group controls" className="mx-4 mt-5 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.06] bg-cp-card">
          <button type="button" role="switch" aria-checked={muted} data-group-mute="" onClick={onToggleMute} className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left text-[15px] text-cp-ink transition-colors hover:bg-white/[0.04]">
            {muted ? <BellOff size={20} strokeWidth={1.9} aria-hidden className="text-zinc-300" /> : <Bell size={20} strokeWidth={1.9} aria-hidden className="text-zinc-300" />}
            <span className="flex-1">Mute notifications</span>
            <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${muted ? 'bg-[#2563EB]' : 'bg-zinc-700'}`}>
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${muted ? 'left-[22px]' : 'left-0.5'}`} />
            </span>
          </button>
          {me && (
            <button type="button" data-leave-group="" onClick={() => setConfirm({ kind: 'leave' })} className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left text-[15px] font-semibold text-rose-400 transition-colors hover:bg-white/[0.04]">
              <LogOut size={20} strokeWidth={1.9} aria-hidden />Leave group
            </button>
          )}
          {isAdmin && (
            <button type="button" data-delete-group="" onClick={() => setConfirm({ kind: 'delete' })} className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left text-[15px] font-semibold text-rose-400 transition-colors hover:bg-white/[0.04]">
              <Trash2 size={20} strokeWidth={1.9} aria-hidden />Delete group
            </button>
          )}
        </section>
      </div>

      {addOpen && (
        <CreateGroupSheet
          mode="add"
          supabase={supabase}
          userId={userId}
          candidates={candidates}
          blockedIds={blockedIds}
          existingIds={memberIds}
          busy={addBusy}
          onClose={() => setAddOpen(false)}
          onCreate={addMembers}
        />
      )}

      {sheetMember && (
        <GroupSheet label={`${nameOf(sheetMember)} options`} busy={actionBusy} onClose={() => setMemberSheet(null)}>
          <header className="flex items-center gap-3 border-b border-white/[0.06] px-5 pb-3.5 pt-3">
            <TravellerAvatar profile={sheetMember.profile} size="h-11 w-11" />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold">{nameOf(sheetMember)}</span>
              {sheetMember.profile?.username && <span className="block truncate text-xs text-zinc-400">@{sheetMember.profile.username}</span>}
            </span>
          </header>
          <div role="menu" aria-label={`${nameOf(sheetMember)} options`} className="py-1">
            {typeof onOpenProfile === 'function' && sheetAction('View profile', UserRound, () => { setMemberSheet(null); onOpenProfile(sheetMember.user_id); })}
            {sheetMember.role !== 'admin' && sheetAction('Make admin', ShieldCheck, () => void changeRole(sheetMember, 'admin'))}
            {sheetMember.role === 'admin' && !sheetMemberIsCreator && sheetAction('Dismiss as admin', ShieldOff, () => void changeRole(sheetMember, 'member'))}
            {!sheetMemberIsCreator && sheetAction('Remove from group', UserMinus, () => { setMemberSheet(null); setConfirm({ kind: 'remove', member: sheetMember }); }, { danger: true })}
          </div>
        </GroupSheet>
      )}

      {confirmCopy && (
        <GroupSheet label={confirmCopy.title} busy={actionBusy} onClose={() => setConfirm(null)}>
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
