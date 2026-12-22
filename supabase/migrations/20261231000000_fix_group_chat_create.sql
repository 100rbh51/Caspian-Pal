-- Fix: "Group chat could not be created."
--
-- Creating a group inserted into public.group_chats and asked for the new row back. Postgres only
-- returns rows the reader may select, and the read policy was "members only": the creator is not a
-- member until the next step adds them, so every create failed with 42501 "new row violates
-- row-level security policy for table group_chats".
--
-- This migration:
--   * lets a group's creator read it as well as its members;
--   * adds public.caspian_create_group_chat(p_name, p_member_ids), which creates the group and
--     all its members in one step (all or nothing). It returns the new group's id. You join as
--     admin, the others as members. It refuses an empty group, more than 50 people, names over 60
--     characters, unknown accounts, and anyone you have blocked or who has blocked you.
--
-- The app uses the function when it exists, and otherwise a two-step create that does not need
-- the new row back. Independent of the other pending migrations; safe to run more than once.

drop policy if exists "Group members can read their groups" on public.group_chats;
create policy "Group members can read their groups"
  on public.group_chats for select to authenticated
  using (created_by = auth.uid() or public.caspian_is_group_member(id));

create or replace function public.caspian_create_group_chat(p_name text, p_member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  clean_name text := btrim(coalesce(p_name, ''));
  members uuid[];
  new_group uuid;
begin
  if me is null then
    raise exception 'Please sign in again to create a group.';
  end if;
  if char_length(clean_name) > 60 then
    raise exception 'Group names can be up to 60 characters.';
  end if;

  select coalesce(array_agg(distinct m), '{}'::uuid[]) into members
  from unnest(coalesce(p_member_ids, '{}'::uuid[])) as m
  where m is not null and m <> me;

  if cardinality(members) = 0 then
    raise exception 'Choose at least one traveller for the group.';
  end if;
  if cardinality(members) > 49 then
    raise exception 'A group can have up to 50 people.';
  end if;
  if exists (select 1 from unnest(members) as m where not exists (select 1 from auth.users u where u.id = m)) then
    raise exception 'Some of these travellers could not be found.';
  end if;
  if exists (select 1 from unnest(members) as m where public.caspian_blocked_with_me(m)) then
    raise exception 'Some of these travellers can’t be added to a group.';
  end if;

  insert into public.group_chats (name, created_by)
  values (clean_name, me)
  returning id into new_group;

  insert into public.group_members (group_id, user_id, role)
  values (new_group, me, 'admin');

  insert into public.group_members (group_id, user_id, role)
  select new_group, m, 'member' from unnest(members) as m;

  return new_group;
end;
$$;

revoke all on function public.caspian_create_group_chat(text, uuid[]) from public, anon;
grant execute on function public.caspian_create_group_chat(text, uuid[]) to authenticated;

notify pgrst, 'reload schema';
