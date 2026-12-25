-- Communities travellers can find and join, by the owner's choice.
--
-- Communities stay private by default (20261231040000): visible only to members, no directory, and
-- members are added by someone already inside. This adds one opt-in on top:
--
--   * travel_communities.is_discoverable (off for every community, old and new). Community admins
--     switch it with caspian_set_community_discoverable.
--   * caspian_suggested_communities(p_limit): discoverable communities you are not in, matched to
--     your trip types first. It returns only what a suggestion card needs (name, region or
--     interest, description, photo, member count, verified only): never members or messages.
--   * caspian_join_community(p_community_id): joins a discoverable community as a member. Verified
--     only communities still need a verified ID, people blocked with the creator can't join, and
--     someone an admin removed can't join again on their own (travel_community_removals) until a
--     member adds them back. Up to 20 joins a day.
--
-- Nothing else changes: the community, its members and its chat stay readable by members only.
-- Safe to run more than once.

alter table public.travel_communities add column if not exists is_discoverable boolean not null default false;

create index if not exists travel_communities_discoverable_idx
  on public.travel_communities (member_count desc, created_at desc)
  where is_discoverable;

-- ---------------------------------------------------------------------------------------------
-- Removed members can't walk back in
-- ---------------------------------------------------------------------------------------------

create table if not exists public.travel_community_removals (
  community_id uuid not null references public.travel_communities(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  removed_at timestamptz not null default now(),
  primary key (community_id, user_id)
);

alter table public.travel_community_removals enable row level security;
revoke all on public.travel_community_removals from anon, authenticated;

-- An admin removing someone (not someone leaving, and not the community being deleted) is noted;
-- being added back clears it.
create or replace function public.caspian_note_community_removal()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null and auth.uid() <> old.user_id
       and exists (select 1 from public.travel_communities c where c.id = old.community_id) then
      insert into public.travel_community_removals (community_id, user_id, removed_at)
      values (old.community_id, old.user_id, now())
      on conflict (community_id, user_id) do update set removed_at = excluded.removed_at;
    end if;
    return old;
  end if;
  delete from public.travel_community_removals r where r.community_id = new.community_id and r.user_id = new.user_id;
  return new;
end;
$$;

drop trigger if exists travel_community_members_removals on public.travel_community_members;
create trigger travel_community_members_removals
  after insert or delete on public.travel_community_members
  for each row execute function public.caspian_note_community_removal();

-- ---------------------------------------------------------------------------------------------
-- Admins choose whether travellers can find it
-- ---------------------------------------------------------------------------------------------

create or replace function public.caspian_set_community_discoverable(p_community_id uuid, p_discoverable boolean)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.caspian_is_community_admin(p_community_id) then
    raise exception 'Only community admins can change who can find this community.' using errcode = 'P0001';
  end if;
  update public.travel_communities c set is_discoverable = coalesce(p_discoverable, false) where c.id = p_community_id;
  return coalesce(p_discoverable, false);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Suggestions
-- ---------------------------------------------------------------------------------------------

create or replace function public.caspian_suggested_communities(p_limit integer default 8)
returns table (
  id uuid, name text, tag text, description text, avatar_url text,
  verified_only boolean, member_count integer, created_at timestamptz, can_join boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with me as (
    select p.id, coalesce(p.is_verified, false) as verified, coalesce(p.travel_interests, '{}'::text[]) as interests
      from public.profiles p
     where p.id = auth.uid()
  )
  select c.id, c.name, c.tag, c.description, c.avatar_url, c.verified_only, c.member_count, c.created_at,
         (not c.verified_only or me.verified) as can_join
    from public.travel_communities c
    cross join me
   where c.is_discoverable
     and not exists (select 1 from public.travel_community_members m where m.community_id = c.id and m.user_id = me.id)
     and not exists (select 1 from public.travel_community_removals r where r.community_id = c.id and r.user_id = me.id)
     and not public.caspian_blocked_with_me(c.created_by)
   order by
     exists (
       select 1 from unnest(me.interests) as interest
        where char_length(btrim(interest)) >= 3 and coalesce(c.tag, '') <> ''
          and (strpos(lower(c.tag), lower(btrim(interest))) > 0 or strpos(lower(btrim(interest)), lower(c.tag)) > 0)
     ) desc,
     c.member_count desc,
     c.created_at desc
   limit least(greatest(coalesce(p_limit, 8), 1), 20);
$$;

-- ---------------------------------------------------------------------------------------------
-- Joining
-- ---------------------------------------------------------------------------------------------

create or replace function public.caspian_join_community(p_community_id uuid)
returns table (
  id uuid, name text, tag text, description text, avatar_url text, verified_only boolean, member_count integer,
  created_by uuid, created_at timestamptz, admins_only_edit boolean, admins_only_add boolean, is_discoverable boolean, role text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  target public.travel_communities;
  recent integer;
begin
  if me is null then
    raise exception 'Sign in to join a community.' using errcode = 'P0001';
  end if;
  select * into target from public.travel_communities c where c.id = p_community_id;
  if not found or not target.is_discoverable
     or exists (select 1 from public.travel_community_removals r where r.community_id = target.id and r.user_id = me)
     or public.caspian_blocked_with_me(target.created_by) then
    raise exception 'This community isn’t open to join. A member can add you.' using errcode = 'P0001';
  end if;
  if target.verified_only and not exists (select 1 from public.profiles p where p.id = me and p.is_verified) then
    raise exception 'This community is for verified travellers. Verify your ID to join.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.travel_community_members m where m.community_id = target.id and m.user_id = me) then
    select count(*) into recent from public.travel_community_members m where m.user_id = me and m.joined_at > now() - interval '24 hours';
    if recent >= 20 then
      raise exception 'You’ve joined 20 communities today. Try again tomorrow.' using errcode = 'P0001';
    end if;
    insert into public.travel_community_members (community_id, user_id, role)
    values (target.id, me, 'member')
    on conflict (community_id, user_id) do nothing;
  end if;
  return query
    select c.id, c.name, c.tag, c.description, c.avatar_url, c.verified_only, c.member_count,
           c.created_by, c.created_at, c.admins_only_edit, c.admins_only_add, c.is_discoverable, m.role
      from public.travel_communities c
      join public.travel_community_members m on m.community_id = c.id and m.user_id = me
     where c.id = target.id;
end;
$$;

revoke all on function public.caspian_note_community_removal() from public, anon, authenticated;
revoke all on function public.caspian_set_community_discoverable(uuid, boolean) from public, anon;
revoke all on function public.caspian_suggested_communities(integer) from public, anon;
revoke all on function public.caspian_join_community(uuid) from public, anon;
grant execute on function public.caspian_set_community_discoverable(uuid, boolean) to authenticated;
grant execute on function public.caspian_suggested_communities(integer) to authenticated;
grant execute on function public.caspian_join_community(uuid) to authenticated;
