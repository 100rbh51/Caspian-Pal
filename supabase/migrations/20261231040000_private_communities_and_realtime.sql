-- Private travel communities, and live updates that carry every change to an open chat.
--
--   * Communities are private. A community and its chat are visible only to its members (and its
--     creator). There is no directory: a traveller sees a community once they create it or a member
--     adds them from Community info (caspian_add_community_members, which checks who is asking).
--   * Nobody joins on their own. A traveller may insert only their own owner row, for a community they
--     created (the creator is added as owner by a trigger anyway); everyone else is added through
--     caspian_add_community_members.
--   * Community names no longer have to be unique across Caspian Pal: with private communities, a
--     "that name is taken" answer would give away that someone else's community exists.
--   * Community chat: reading and posting need membership, as before, restated here so the rules hold
--     whatever ran earlier.
--   * Live updates: direct_messages, group_messages and travel_community_messages send the whole row
--     on every change (replica identity full) and are in the supabase_realtime publication, so votes,
--     reactions, edits and voice notes reach open chats as they happen.
--
-- Every earlier rule that lets someone read a community, add a member row or read or post in a
-- community chat is replaced (whatever its name), so none of them can keep a door open.
--
-- Run after 20261230000000_travel_communities.sql, 20261231020000_community_info_and_rich_messages.sql
-- and 20261231030000_community_message_replies.sql. Safe to run more than once.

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
         (tablename = 'travel_communities' and cmd in ('SELECT', 'ALL'))
         or (tablename = 'travel_community_members' and cmd in ('SELECT', 'INSERT', 'ALL'))
         or (tablename = 'travel_community_messages' and cmd in ('SELECT', 'INSERT', 'ALL'))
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
  foreach target in array array['direct_messages', 'group_messages', 'travel_community_messages'] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = target
    ) then
      execute format('alter publication supabase_realtime add table public.%I', target);
    end if;
  end loop;
end
$$;
