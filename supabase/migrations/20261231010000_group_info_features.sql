-- Group info: a group photo and description, adding people later, admins, group permissions,
-- leaving and deleting.
--
-- Adds group_chats.avatar_url, description, admins_only_edit and admins_only_add, and these
-- functions (all check who is asking, so the app never needs wider table rights):
--   * caspian_update_group_chat(group, name, description, avatar_url)  members (admins if admins_only_edit)
--   * caspian_add_group_members(group, people)                         members (admins if admins_only_add);
--                                                                      returns how many joined
--   * caspian_set_group_permissions(group, admins_only_edit, admins_only_add)  admins
--   * caspian_set_group_member_role(group, person, 'admin' | 'member') admins
--   * caspian_remove_group_member(group, person)                       admins
--   * caspian_leave_group_chat(group)                                  you; if you were the last admin, the
--                                                                      longest-standing member becomes admin,
--                                                                      and an empty group is deleted
--   * caspian_delete_group_chat(group)                                 admins (the creator is one while in it)
-- A group holds up to 50 people. Nobody can add someone they have blocked or who has blocked them,
-- and the creator can't be removed or lose admin.
--
-- Group photos upload to the existing social-media bucket under <your id>/avatars/, which its
-- upload policy already allows. Direct updates of group_chats are narrowed to the three editable
-- columns. Needs public.caspian_blocked_with_me (DM migrations, already on the live database).
-- Independent of the other pending migrations; safe to run more than once (also over an earlier
-- version of this file).

alter table public.group_chats
  add column if not exists avatar_url text,
  add column if not exists description text not null default '',
  add column if not exists admins_only_edit boolean not null default false,
  add column if not exists admins_only_add boolean not null default false;

revoke update on public.group_chats from authenticated;
grant update (name, description, avatar_url) on public.group_chats to authenticated;

-- Members edit the name, description and photo (only admins when the group says so).
create or replace function public.caspian_update_group_chat(
  p_group_id uuid, p_name text, p_description text, p_avatar_url text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  clean_name text := btrim(coalesce(p_name, ''));
  clean_description text := btrim(coalesce(p_description, ''));
  clean_avatar text := nullif(btrim(coalesce(p_avatar_url, '')), '');
begin
  if auth.uid() is null or not public.caspian_is_group_member(p_group_id) then
    raise exception 'Only members of this group can change it.';
  end if;
  if exists (select 1 from public.group_chats where id = p_group_id and admins_only_edit)
    and not public.caspian_is_group_admin(p_group_id) then
    raise exception 'Only group admins can edit group info.';
  end if;
  if char_length(clean_name) > 80 then
    raise exception 'Group names can be up to 80 characters.';
  end if;
  if char_length(clean_description) > 200 then
    raise exception 'Group descriptions can be up to 200 characters.';
  end if;
  if clean_avatar is not null and (char_length(clean_avatar) > 1000 or clean_avatar !~* '^https?://') then
    raise exception 'That group photo could not be used.';
  end if;
  update public.group_chats
  set name = clean_name, description = clean_description, avatar_url = clean_avatar
  where id = p_group_id;
end;
$$;

-- Members add people (only admins when the group says so). People already in the group are skipped.
create or replace function public.caspian_add_group_members(p_group_id uuid, p_member_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  newcomers uuid[];
  added integer := 0;
begin
  if auth.uid() is null or not public.caspian_is_group_member(p_group_id) then
    raise exception 'Only members of this group can add people.';
  end if;
  if exists (select 1 from public.group_chats where id = p_group_id and admins_only_add)
    and not public.caspian_is_group_admin(p_group_id) then
    raise exception 'Only group admins can add members.';
  end if;

  select coalesce(array_agg(distinct m), '{}'::uuid[]) into newcomers
  from unnest(coalesce(p_member_ids, '{}'::uuid[])) as m
  where m is not null
    and not exists (select 1 from public.group_members gm where gm.group_id = p_group_id and gm.user_id = m);

  if cardinality(newcomers) = 0 then
    return 0;
  end if;
  if (select count(*) from public.group_members where group_id = p_group_id) + cardinality(newcomers) > 50 then
    raise exception 'A group can have up to 50 people.';
  end if;
  if exists (select 1 from unnest(newcomers) as m where not exists (select 1 from auth.users u where u.id = m)) then
    raise exception 'Some of these travellers could not be found.';
  end if;
  if exists (select 1 from unnest(newcomers) as m where public.caspian_blocked_with_me(m)) then
    raise exception 'Some of these travellers can’t be added to a group.';
  end if;

  insert into public.group_members (group_id, user_id, role)
  select p_group_id, m, 'member' from unnest(newcomers) as m
  on conflict (group_id, user_id) do nothing;
  get diagnostics added = row_count;
  return added;
end;
$$;

-- Admins choose who may edit group info and who may add members: everyone, or admins only.
create or replace function public.caspian_set_group_permissions(
  p_group_id uuid, p_admins_only_edit boolean, p_admins_only_add boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.caspian_is_group_admin(p_group_id) then
    raise exception 'Only group admins can change group permissions.';
  end if;
  update public.group_chats
  set admins_only_edit = coalesce(p_admins_only_edit, false),
      admins_only_add = coalesce(p_admins_only_add, false)
  where id = p_group_id;
end;
$$;

-- Admins make others admin, or dismiss them as admin.
create or replace function public.caspian_set_group_member_role(p_group_id uuid, p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.caspian_is_group_admin(p_group_id) then
    raise exception 'Only group admins can change who is an admin.';
  end if;
  if p_role is null or p_role not in ('admin', 'member') then
    raise exception 'That role is not available.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You can’t change your own role.';
  end if;
  if p_role = 'member' and exists (select 1 from public.group_chats where id = p_group_id and created_by = p_user_id) then
    raise exception 'The group creator stays an admin.';
  end if;
  update public.group_members set role = p_role
  where group_id = p_group_id and user_id = p_user_id;
  if not found then
    raise exception 'This traveller is no longer in the group.';
  end if;
end;
$$;

-- Admins remove people (not the creator). Removing yourself is leaving.
create or replace function public.caspian_remove_group_member(p_group_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.caspian_is_group_admin(p_group_id) then
    raise exception 'Only group admins can remove people.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Use Leave group to leave.';
  end if;
  if exists (select 1 from public.group_chats where id = p_group_id and created_by = p_user_id) then
    raise exception 'The group creator can’t be removed.';
  end if;
  delete from public.group_members where group_id = p_group_id and user_id = p_user_id;
  if not found then
    raise exception 'This traveller is no longer in the group.';
  end if;
end;
$$;

-- You leave. The group never ends up without an admin, and an empty group is deleted.
create or replace function public.caspian_leave_group_chat(p_group_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  heir uuid;
begin
  if me is null then
    raise exception 'Please sign in again to leave this group.';
  end if;
  delete from public.group_members where group_id = p_group_id and user_id = me;
  if not found then
    return;
  end if;
  if not exists (select 1 from public.group_members where group_id = p_group_id) then
    delete from public.group_chats where id = p_group_id;
    return;
  end if;
  if not exists (select 1 from public.group_members where group_id = p_group_id and role = 'admin') then
    select user_id into heir from public.group_members
    where group_id = p_group_id
    order by joined_at, user_id
    limit 1;
    update public.group_members set role = 'admin' where group_id = p_group_id and user_id = heir;
  end if;
end;
$$;

-- Admins delete the group for everyone (its members and messages go with it). The creator is an
-- admin for as long as they stay in the group.
create or replace function public.caspian_delete_group_chat(p_group_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.caspian_is_group_admin(p_group_id) then
    raise exception 'Only group admins can delete this group.';
  end if;
  delete from public.group_chats where id = p_group_id;
end;
$$;

revoke all on function public.caspian_update_group_chat(uuid, text, text, text) from public, anon;
revoke all on function public.caspian_add_group_members(uuid, uuid[]) from public, anon;
revoke all on function public.caspian_set_group_permissions(uuid, boolean, boolean) from public, anon;
revoke all on function public.caspian_set_group_member_role(uuid, uuid, text) from public, anon;
revoke all on function public.caspian_remove_group_member(uuid, uuid) from public, anon;
revoke all on function public.caspian_leave_group_chat(uuid) from public, anon;
revoke all on function public.caspian_delete_group_chat(uuid) from public, anon;
grant execute on function public.caspian_update_group_chat(uuid, text, text, text) to authenticated;
grant execute on function public.caspian_add_group_members(uuid, uuid[]) to authenticated;
grant execute on function public.caspian_set_group_permissions(uuid, boolean, boolean) to authenticated;
grant execute on function public.caspian_set_group_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.caspian_remove_group_member(uuid, uuid) to authenticated;
grant execute on function public.caspian_leave_group_chat(uuid) to authenticated;
grant execute on function public.caspian_delete_group_chat(uuid) to authenticated;

notify pgrst, 'reload schema';
