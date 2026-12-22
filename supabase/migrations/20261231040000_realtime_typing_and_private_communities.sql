-- Private travel communities, live updates that carry every change to an open chat, and live
-- "typing…" in direct messages, group chats and communities.
--
--   * Communities are private. A community and its chat are visible only to its members (and its
--     creator). There is no directory: a traveller sees a community once they create it or a member
--     adds them from Community info (caspian_add_community_members, which checks who is asking).
--   * Nobody joins on their own. A traveller may insert only their own owner row, for a community they
--     created (the creator is added as owner by a trigger anyway); everyone else is added through
--     caspian_add_community_members.
--   * Community names no longer have to be unique across Caspian Pal: with private communities, a
--     "that name is taken" answer would give away that someone else's community exists.
--   * Community chat: reading, posting and deleting need membership. Edits, votes and settings go
--     through functions that check membership themselves (travellers cannot update these tables).
--   * Live updates: direct_messages, group_messages and travel_community_messages send the whole row
--     on every change (replica identity full). They and the member tables (group_members,
--     travel_community_members) are in the supabase_realtime publication, so votes, reactions, edits,
--     voice notes and being added to a group or community reach the app as they happen. Realtime
--     still applies the select rules above to every insert and update it sends.
--   * Typing: the app sends "typing" and "stop_typing" over private Realtime broadcast channels,
--     never through a table. typing:dm:<user id>:<user id> is open to those two people (unless one
--     blocked the other), typing:group:<group id> to the group's members and
--     typing:community:<community id> to the community's members. Until this runs the server refuses
--     private channels and the app falls back to public ones.
--
-- Every earlier rule that lets someone read a community, add a member row, or read, post or delete
-- in a community chat is replaced (whatever its name), so none of them can keep a door open.
--
-- This replaces 20261231040000_private_communities_and_realtime.sql (the same version, renamed and
-- extended). Run after 20261230000000_travel_communities.sql,
-- 20261231020000_community_info_and_rich_messages.sql and 20261231030000_community_message_replies.sql.
-- Safe to run more than once, and after the earlier copy of this file.

-- ---------------------------------------------------------------------------------------------
-- Clear out the old rules
-- ---------------------------------------------------------------------------------------------

do $$
declare
  rule record;
begin
  for rule in
    select tablename, policyname
      from pg_policies
     where schemaname = 'public'
       and (
         (tablename = 'travel_communities' and cmd in ('SELECT', 'UPDATE', 'ALL'))
         or (tablename = 'travel_community_members' and cmd in ('SELECT', 'INSERT', 'UPDATE', 'ALL'))
         or (tablename = 'travel_community_messages' and cmd in ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'ALL'))
       )
  loop
    execute format('drop policy %I on public.%I', rule.policyname, rule.tablename);
  end loop;
end
$$;

alter table public.travel_communities enable row level security;
alter table public.travel_community_members enable row level security;
alter table public.travel_community_messages enable row level security;

-- ---------------------------------------------------------------------------------------------
-- Communities: members only
-- ---------------------------------------------------------------------------------------------

create policy "Members can see their communities"
  on public.travel_communities for select to authenticated
  using (
    created_by = auth.uid()
    or exists (
      select 1 from public.travel_community_members m
       where m.community_id = travel_communities.id
         and m.user_id = auth.uid()
    )
  );

-- A name can be used again by another traveller's community.
drop index if exists public.travel_communities_name_key;

-- ---------------------------------------------------------------------------------------------
-- Members
-- ---------------------------------------------------------------------------------------------

create policy "Members can see their fellow members"
  on public.travel_community_members for select to authenticated
  using (user_id = auth.uid() or public.caspian_is_community_member(community_id));

-- Only the creator's own owner row; everyone else comes in through caspian_add_community_members.
create policy "Creators join their own communities as owner"
  on public.travel_community_members for insert to authenticated
  with check (
    user_id = auth.uid()
    and role = 'owner'
    and exists (
      select 1 from public.travel_communities c
       where c.id = travel_community_members.community_id
         and c.created_by = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------------------------
-- Community chat: members only
-- ---------------------------------------------------------------------------------------------

create policy "Members can read community chat"
  on public.travel_community_messages for select to authenticated
  using (public.caspian_is_community_member(community_id));

create policy "Members can post in community chat"
  on public.travel_community_messages for insert to authenticated
  with check (user_id = auth.uid() and public.caspian_is_community_member(community_id));

create policy "Members can delete their community messages"
  on public.travel_community_messages for delete to authenticated
  using (user_id = auth.uid() and public.caspian_is_community_member(community_id));

create policy "Members can clear disappearing community messages"
  on public.travel_community_messages for delete to authenticated
  using (is_vanish and public.caspian_is_community_member(community_id));

-- ---------------------------------------------------------------------------------------------
-- Live updates for every chat
-- ---------------------------------------------------------------------------------------------

alter table public.direct_messages replica identity full;
alter table public.group_messages replica identity full;
alter table public.travel_community_messages replica identity full;

do $$
declare
  target text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'No supabase_realtime publication in this database: live updates skipped.';
    return;
  end if;
  foreach target in array array[
    'direct_messages', 'group_messages', 'travel_community_messages', 'group_members', 'travel_community_members'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = target
    ) then
      execute format('alter publication supabase_realtime add table public.%I', target);
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Typing: who may join a chat's private broadcast channel
-- ---------------------------------------------------------------------------------------------

-- Whether the signed-in traveller belongs to the chat a typing topic names. Anything that is not
-- exactly one of the three shapes (lower-case ids) is refused.
create or replace function public.caspian_typing_allowed(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  parts text[] := string_to_array(coalesce(p_topic, ''), ':');
  id_shape constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if me is null or parts[1] is distinct from 'typing' then
    return false;
  end if;
  if parts[2] = 'dm' and cardinality(parts) = 4
    and parts[3] ~ id_shape and parts[4] ~ id_shape and parts[3] <> parts[4]
    and me::text in (parts[3], parts[4]) then
    return not public.caspian_blocked_with_me((case when parts[3] = me::text then parts[4] else parts[3] end)::uuid);
  end if;
  if parts[2] = 'group' and cardinality(parts) = 3 and parts[3] ~ id_shape then
    return exists (select 1 from public.group_members m where m.group_id = parts[3]::uuid and m.user_id = me);
  end if;
  if parts[2] = 'community' and cardinality(parts) = 3 and parts[3] ~ id_shape then
    return exists (select 1 from public.travel_community_members m where m.community_id = parts[3]::uuid and m.user_id = me);
  end if;
  return false;
end;
$$;

revoke all on function public.caspian_typing_allowed(text) from public, anon;
grant execute on function public.caspian_typing_allowed(text) to authenticated;

-- Realtime checks these when a traveller joins a private channel (receive) and sends on it (send).
-- They only add access to typing topics; other private channels keep their own rules.
do $$
begin
  if to_regclass('realtime.messages') is null or to_regprocedure('realtime.topic()') is null then
    raise notice 'No Realtime authorization in this database: typing channels stay public.';
    return;
  end if;
  execute 'drop policy if exists "Chat members can receive typing" on realtime.messages';
  execute $policy$
    create policy "Chat members can receive typing"
      on realtime.messages for select to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and public.caspian_typing_allowed((select realtime.topic()))
      )
  $policy$;
  execute 'drop policy if exists "Chat members can send typing" on realtime.messages';
  execute $policy$
    create policy "Chat members can send typing"
      on realtime.messages for insert to authenticated
      with check (
        realtime.messages.extension = 'broadcast'
        and public.caspian_typing_allowed((select realtime.topic()))
      )
  $policy$;
end
$$;
