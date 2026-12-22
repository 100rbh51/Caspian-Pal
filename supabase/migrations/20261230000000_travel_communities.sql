-- Travel communities: private group chats around a place or an interest ("Himalayan Treks", "Solo
-- women in Kerala") in the Community tab, next to the Global Travellers Lounge.
--
--   * public.travel_communities: name, region or interest tag, short description, and an optional
--     verified-only rule. Private: only its members (and its creator) can see a community. There
--     is no directory, and names don't have to be unique.
--   * public.travel_community_members: who is in it. The creator joins as owner automatically;
--     nobody joins on their own (members add people with caspian_add_community_members, from
--     20261231020000). Members can leave, except the owner, who can delete the community instead.
--   * public.travel_community_messages: the community's chat. Only members can read or post,
--     and the sender name is taken from the poster's profile, never from the app.
--
-- member_count is kept by triggers. Messages arrive live through supabase_realtime.
-- Independent of the four earlier pending migrations; safe to run more than once.

create table if not exists public.travel_communities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 60),
  tag text not null default '' check (char_length(tag) <= 40),
  description text not null default '' check (char_length(description) <= 280),
  verified_only boolean not null default false,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  member_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists travel_communities_popular_idx
  on public.travel_communities (member_count desc, created_at desc);

create table if not exists public.travel_community_members (
  community_id uuid not null references public.travel_communities(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (community_id, user_id)
);

create index if not exists travel_community_members_user_idx
  on public.travel_community_members (user_id);

create table if not exists public.travel_community_messages (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.travel_communities(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sender_name text not null default '' check (char_length(sender_name) <= 120),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists travel_community_messages_recent_idx
  on public.travel_community_messages (community_id, created_at desc);

-- Membership check used by the policies. Security definer so a policy on the members table can
-- ask it without recursing into that table's own policies.
create or replace function public.caspian_is_community_member(p_community_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.travel_community_members m
    where m.community_id = p_community_id and m.user_id = auth.uid()
  );
$$;

revoke all on function public.caspian_is_community_member(uuid) from public, anon;
grant execute on function public.caspian_is_community_member(uuid) to authenticated;

-- The creator joins as owner.
create or replace function public.caspian_community_add_owner()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.travel_community_members (community_id, user_id, role)
  values (new.id, new.created_by, 'owner')
  on conflict (community_id, user_id) do update set role = 'owner';
  return new;
end;
$$;

drop trigger if exists travel_communities_add_owner on public.travel_communities;
create trigger travel_communities_add_owner
  after insert on public.travel_communities
  for each row execute function public.caspian_community_add_owner();

-- member_count follows joins and leaves.
create or replace function public.caspian_community_count_members()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    update public.travel_communities set member_count = member_count + 1 where id = new.community_id;
    return new;
  end if;
  update public.travel_communities set member_count = greatest(member_count - 1, 0) where id = old.community_id;
  return old;
end;
$$;

drop trigger if exists travel_community_members_count on public.travel_community_members;
create trigger travel_community_members_count
  after insert or delete on public.travel_community_members
  for each row execute function public.caspian_community_count_members();

-- A message carries the poster's id and profile name, whatever the app sent.
create or replace function public.caspian_community_message_sender()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  display_name text;
begin
  new.user_id := auth.uid();
  select coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.username), ''), 'Traveller')
    into display_name
    from public.profiles p where p.id = auth.uid();
  new.sender_name := left(coalesce(display_name, 'Traveller'), 120);
  new.body := btrim(new.body);
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists travel_community_messages_sender on public.travel_community_messages;
create trigger travel_community_messages_sender
  before insert on public.travel_community_messages
  for each row execute function public.caspian_community_message_sender();

revoke all on function public.caspian_community_add_owner() from public, anon, authenticated;
revoke all on function public.caspian_community_count_members() from public, anon, authenticated;
revoke all on function public.caspian_community_message_sender() from public, anon, authenticated;

alter table public.travel_communities enable row level security;
alter table public.travel_community_members enable row level security;
alter table public.travel_community_messages enable row level security;

-- Communities: members only (an earlier copy of this file let everyone browse them)
drop policy if exists "Travellers can browse communities" on public.travel_communities;
drop policy if exists "Members can see their communities" on public.travel_communities;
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

drop policy if exists "Travellers can create communities" on public.travel_communities;
create policy "Travellers can create communities"
  on public.travel_communities for insert to authenticated
  with check (created_by = auth.uid());

drop policy if exists "Owners can delete their communities" on public.travel_communities;
create policy "Owners can delete their communities"
  on public.travel_communities for delete to authenticated
  using (created_by = auth.uid());

-- Members
drop policy if exists "Travellers can see their memberships and fellow members" on public.travel_community_members;
drop policy if exists "Members can see their fellow members" on public.travel_community_members;
create policy "Members can see their fellow members"
  on public.travel_community_members for select to authenticated
  using (user_id = auth.uid() or public.caspian_is_community_member(community_id));

-- Only the creator's own owner row (an earlier copy of this file let anyone join).
drop policy if exists "Travellers can join communities" on public.travel_community_members;
drop policy if exists "Creators join their own communities as owner" on public.travel_community_members;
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

drop policy if exists "Members can leave communities" on public.travel_community_members;
create policy "Members can leave communities"
  on public.travel_community_members for delete to authenticated
  using (user_id = auth.uid() and role = 'member');

-- Chat
drop policy if exists "Members can read community chat" on public.travel_community_messages;
create policy "Members can read community chat"
  on public.travel_community_messages for select to authenticated
  using (public.caspian_is_community_member(community_id));

drop policy if exists "Members can post in community chat" on public.travel_community_messages;
create policy "Members can post in community chat"
  on public.travel_community_messages for insert to authenticated
  with check (user_id = auth.uid() and public.caspian_is_community_member(community_id));

drop policy if exists "Travellers can delete their community messages" on public.travel_community_messages;
create policy "Travellers can delete their community messages"
  on public.travel_community_messages for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.travel_communities from anon;
revoke all on public.travel_community_members from anon;
revoke all on public.travel_community_messages from anon;

grant select, delete on public.travel_communities to authenticated;
grant insert (name, tag, description, verified_only) on public.travel_communities to authenticated;
grant select, delete on public.travel_community_members to authenticated;
grant insert (community_id, user_id, role) on public.travel_community_members to authenticated;
grant select, delete on public.travel_community_messages to authenticated;
grant insert (community_id, body) on public.travel_community_messages to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.travel_community_messages;
exception
  when duplicate_object then null;  -- already enabled
  when undefined_object then null;  -- no supabase_realtime publication in this database
end
$$;

notify pgrst, 'reload schema';

-- Optional check, run separately afterwards:
--   select tablename, policyname, cmd from pg_policies
--   where schemaname = 'public' and tablename like 'travel_communit%' order by 1, 2;
