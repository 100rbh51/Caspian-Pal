// Group chats: create, load, edit, members and roles, leave and delete.
//
// Every change goes through a database function (see supabase/migrations/20261231000000_fix_group_chat_create.sql
// and 20261231010000_group_info_features.sql) that checks who is asking. Until those are applied, changes the old
// tables already allow (an admin renaming, adding, removing or deleting; anyone leaving) use them directly, and
// the rest say a database update is needed.

import { newMessageId } from './dmApi';
import { prepareMediaForUpload } from './mediaUploadUtils';
import { errorReason } from './userMessages';

export const GROUP_INFO_MIGRATION = 'supabase/migrations/20261231010000_group_info_features.sql';
export const MAX_GROUP_PEOPLE = 50;
export const MAX_GROUP_NAME = 80;
export const MAX_GROUP_DESCRIPTION = 200;
const MEDIA_BUCKET = 'social-media';
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

const BASE_COLUMNS = 'id,name,created_by,created_at';
const INFO_COLUMNS = `${BASE_COLUMNS},avatar_url,description`;
// Codes PostgREST and Postgres return when a database function or column is not there yet.
const MISSING_FUNCTION_CODES = ['PGRST202', '42883'];
const MISSING_SCHEMA_CODES = ['42P01', '42703', 'PGRST202', 'PGRST204', 'PGRST205'];
const isMissingFunction = (error) => Boolean(error) && MISSING_FUNCTION_CODES.includes(error.code);
const isMissingColumn = (error) => Boolean(error) && ['42703', 'PGRST204'].includes(error.code);
// An action the database quietly skipped (row-level security hides the row instead of refusing).
const refused = (message) => new Error(message);

let infoColumns = true;
/** Whether group_chats has avatar_url and description (the group info migration is applied). */
export const groupInfoColumnsReady = () => infoColumns;

/** Your groups by id, with photo and description once the database has them. */
export async function selectGroupChats(supabase, groupIds) {
  if (infoColumns) {
    const result = await supabase.from('group_chats').select(INFO_COLUMNS).in('id', groupIds);
    if (!isMissingColumn(result.error)) return result;
    infoColumns = false;
  }
  return supabase.from('group_chats').select(BASE_COLUMNS).in('id', groupIds);
}

/**
 * Runs a group database function. While it is not installed, runs `fallback` (the same change through the
 * old tables) when there is one. Resolves to { data, error, migrationPending }.
 */
async function callGroupFunction(supabase, name, args, fallback = null) {
  const result = await supabase.rpc(name, args);
  if (!result.error) return { data: result.data, error: null, migrationPending: false };
  if (!isMissingFunction(result.error)) return { data: null, error: result.error, migrationPending: false };
  if (!fallback) return { data: null, error: result.error, migrationPending: true };
  const old = await fallback();
  return { data: old.data ?? null, error: old.error || null, migrationPending: Boolean(old.error) };
}

/**
 * Creates a group chat with you as admin and memberIds as members; resolves to { groupId, error, migrationPending }.
 *
 * Uses caspian_create_group_chat (one step, all or nothing). Until that migration is applied it creates the
 * group in two steps and never asks for the new row back: groups are readable by their members only, and you
 * are not a member until the second step, so a read-back made the database refuse the whole insert.
 */
export async function createGroupChat(supabase, { userId, name, memberIds }) {
  const viaFunction = await supabase.rpc('caspian_create_group_chat', { p_name: name, p_member_ids: memberIds });
  if (!viaFunction.error) return { groupId: String(viaFunction.data || ''), error: null, migrationPending: false };
  if (!isMissingFunction(viaFunction.error)) return { groupId: '', error: viaFunction.error, migrationPending: false };
  const groupId = newMessageId();
  const created = await supabase.from('group_chats').insert({ id: groupId, name, created_by: userId });
  if (created.error) return { groupId: '', error: created.error, migrationPending: true };
  const joined = await supabase.from('group_members').insert([
    { group_id: groupId, user_id: userId, role: 'admin' },
    ...memberIds.map((id) => ({ group_id: groupId, user_id: id, role: 'member' }))
  ]);
  if (joined.error) {
    // Don't leave an empty group behind (creators may delete their groups).
    await supabase.from('group_chats').delete().eq('id', groupId);
    return { groupId: '', error: joined.error, migrationPending: true };
  }
  return { groupId, error: null, migrationPending: false };
}

/**
 * Saves the name, description and photo together. `group` is the saved group, so a rename alone can still
 * go through the old update rule (admins only) before the migration.
 */
export function updateGroupChat(supabase, group, { name, description, avatarUrl }) {
  const nameOnly = (description || '') === (group.description || '') && (avatarUrl || '') === (group.avatar_url || '');
  return callGroupFunction(supabase, 'caspian_update_group_chat', {
    p_group_id: group.id, p_name: name, p_description: description || '', p_avatar_url: avatarUrl || ''
  }, nameOnly ? async () => {
    const result = await supabase.from('group_chats').update({ name }).eq('id', group.id).select('id');
    if (result.error) return result;
    return result.data?.length ? result : { error: refused('Only group admins can rename this group for now.') };
  } : null);
}

export function addGroupMembers(supabase, groupId, memberIds) {
  return callGroupFunction(supabase, 'caspian_add_group_members', { p_group_id: groupId, p_member_ids: memberIds },
    async () => {
      const result = await supabase.from('group_members')
        .insert(memberIds.map((id) => ({ group_id: groupId, user_id: id, role: 'member' })));
      return result.error ? result : { data: memberIds.length, error: null };
    });
}

export function setGroupMemberRole(supabase, groupId, memberId, role) {
  return callGroupFunction(supabase, 'caspian_set_group_member_role', { p_group_id: groupId, p_user_id: memberId, p_role: role });
}

export function removeGroupMember(supabase, groupId, memberId) {
  return callGroupFunction(supabase, 'caspian_remove_group_member', { p_group_id: groupId, p_user_id: memberId },
    async () => {
      const result = await supabase.from('group_members').delete().eq('group_id', groupId).eq('user_id', memberId).select('user_id');
      if (result.error) return result;
      return result.data?.length ? result : { error: refused('Only group admins can remove people.') };
    });
}

export function leaveGroupChat(supabase, groupId, userId) {
  return callGroupFunction(supabase, 'caspian_leave_group_chat', { p_group_id: groupId },
    () => supabase.from('group_members').delete().eq('group_id', groupId).eq('user_id', userId));
}

export function deleteGroupChat(supabase, groupId) {
  return callGroupFunction(supabase, 'caspian_delete_group_chat', { p_group_id: groupId },
    async () => {
      const result = await supabase.from('group_chats').delete().eq('id', groupId).select('id');
      if (result.error) return result;
      return result.data?.length ? result : { error: refused('Only the group creator can delete this group for now.') };
    });
}

/** Uploads a group photo to your own avatars folder; resolves to { url, path }. */
export async function uploadGroupPhoto(supabase, { userId, groupId, file }) {
  if (!file?.type?.startsWith('image/')) throw new Error('Choose a photo for the group.');
  if (file.size > MAX_PHOTO_BYTES) throw new Error('Choose a photo under 10 MB.');
  const upload = await prepareMediaForUpload(file);
  const extension = (upload.name?.split('.').pop() || 'jpg').toLowerCase();
  const path = `${userId}/avatars/group-${groupId}-${newMessageId()}.${extension}`;
  const bucket = supabase.storage.from(MEDIA_BUCKET);
  const { error } = await bucket.upload(path, upload, { contentType: upload.type, upsert: false });
  if (error) throw error;
  return { url: bucket.getPublicUrl(path).data.publicUrl, path };
}

export async function removeUploadedPhoto(supabase, path) {
  if (!path) return;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).remove([path]);
  if (error) console.error('Group photo cleanup error:', error.message);
}

/**
 * Banner text for a failed group action: the database's own words when they are meant for people, or that a
 * database update is needed (with the code) while the group migrations are pending.
 */
export function groupErrorText(firstSentence, error, migrationPending = false) {
  const reason = errorReason(error);
  if (reason !== 'Please try again.') return `${firstSentence} ${reason}`;
  const code = error?.code || '';
  if (migrationPending && (code === '42501' || MISSING_SCHEMA_CODES.includes(code))) {
    return `${firstSentence} Group chats need a database update (error ${code}).`;
  }
  return code ? `${firstSentence} Please try again (error ${code}).` : `${firstSentence} Please try again.`;
}

export const groupCreateErrorText = (error, migrationPending = false) => groupErrorText('Group chat could not be created.', error, migrationPending);
