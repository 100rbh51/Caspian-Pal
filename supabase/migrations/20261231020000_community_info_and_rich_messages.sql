-- Community info, groups inside a community, and rich chat messages (photos and videos, voice notes,
-- documents, locations, polls and trips) in direct messages, group chats and travel communities.
--
--   * travel_communities gains a photo (avatar_url) and two permissions: admins_only_edit (on by
--     default, so a public community is renamed by its admins) and admins_only_add. Members can be
--     made admin (role owner, admin or member); the owner (creator) is never demoted or removed.
--     caspian_update_community, caspian_add_community_members, caspian_set_community_permissions,
--     caspian_set_community_member_role and caspian_remove_community_member check who is asking.
--     Admins may now leave a community; the owner deletes it instead.
--   * Groups inside a community: group_chats.community_id. caspian_community_groups lists them for
--     members, caspian_create_community_group and caspian_join_community_group start and join them.
--     Leaving (or being removed from) a community also leaves its groups; deleting a community
--     deletes its groups.
--   * Rich messages: group_messages gains metadata; direct_messages gains message_type, metadata,
--     poll_options and poll_votes; travel_community_messages gains message_type, metadata, media_url,
--     media_type, poll_options, poll_votes and is_vanish. message_type is text, media, poll, location,
--     trip or file (a document: media_type 'file', with its name, size and type in metadata). A trip
--     card is filled in from public.trips (you can share trips you created or joined); locations,
--     documents, voice-note waveforms and poll settings are cleaned up on insert.
--   * Documents (PDF, Word, Excel, PowerPoint, text, CSV, boarding passes, calendar files) can be
--     uploaded to the social-media bucket, in your own messages folder like photos. Like every file
--     in that bucket they are public to anyone who has the link.
--   * Votes go through caspian_vote_dm_poll, caspian_vote_group_poll and caspian_vote_community_poll:
--     one option, or several in a multiple-choice poll, and nobody can change anyone else's vote.
--
-- Run after 20261230000000_travel_communities.sql and the group chat migrations
-- (20261231000000_fix_group_chat_create.sql, 20261231010000_group_info_features.sql).
-- Safe to run more than once, also over an earlier copy of this file.

-- ---------------------------------------------------------------------------------------------
-- Community photo, permissions and admins
-- ---------------------------------------------------------------------------------------------

alter table public.travel_communities
  add column if not exists avatar_url text,
  add column if not exists admins_only_edit boolean not null default true,
  add column if not exists admins_only_add boolean not null default false;

alter table public.travel_community_members drop constraint if exists travel_community_members_role_check;
alter table public.travel_community_members
  add constraint travel_community_members_role_check check (role in ('owner', 'admin', 'member'));

create or replace function public.caspian_is_community_admin(p_community_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.travel_community_members m
    where m.community_id = p_community_id and m.user_id = auth.uid() and m.role in ('owner', 'admin')
  );
$$;

-- Members and admins leave; the owner deletes the community instead.
drop policy if exists "Members can leave communities" on public.travel_community_members;
create policy "Members can leave communities"
  on public.travel_community_members for delete to authenticated
  using (user_id = auth.uid() and role <> 'owner');

-- Members edit the name, description and photo (only admins while admins_only_edit is on).
create or replace function public.caspian_update_community(
  p_community_id uuid, p_name text, p_description text, p_avatar_url text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  clean_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  clean_description text := btrim(coalesce(p_description, ''));
  clean_avatar text := nullif(btrim(coalesce(p_avatar_url, '')), '');
begin
  if auth.uid() is null or not public.caspian_is_community_member(p_community_id) then
    raise exception 'Only members of this community can change it.';
  end if;
  if exists (select 1 from public.travel_communities where id = p_community_id and admins_only_edit)
    and not public.caspian_is_community_admin(p_community_id) then
    raise exception 'Only community admins can edit community info.';
  end if;
  if char_length(clean_name) not between 3 and 60 then
    raise exception 'Community names need 3 to 60 characters.';
  end if;
  if char_length(clean_description) > 280 then
    raise exception 'Community descriptions can be up to 280 characters.';
  end if;
  if clean_avatar is not null and (char_length(clean_avatar) > 1000 or clean_avatar !~* '^https?://') then
    raise exception 'That community photo could not be used.';
  end if;
  update public.travel_communities
  set name = clean_name, description = clean_description, avatar_url = clean_avatar
  where id = p_community_id;
end;
$$;

-- Members add people (only admins while admins_only_add is on). People already in are skipped.
create or replace function public.caspian_add_community_members(p_community_id uuid, p_member_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  newcomers uuid[];
  added integer := 0;
  verified_only_community boolean := false;
begin
  if auth.uid() is null or not public.caspian_is_community_member(p_community_id) then
    raise exception 'Only members of this community can add people.';
  end if;
  if exists (select 1 from public.travel_communities where id = p_community_id and admins_only_add)
    and not public.caspian_is_community_admin(p_community_id) then
    raise exception 'Only community admins can add members.';
  end if;
  select c.verified_only into verified_only_community from public.travel_communities c where c.id = p_community_id;

  select coalesce(array_agg(distinct m), '{}'::uuid[]) into newcomers
  from unnest(coalesce(p_member_ids, '{}'::uuid[])) as m
  where m is not null
    and not exists (
      select 1 from public.travel_community_members cm where cm.community_id = p_community_id and cm.user_id = m
    );

  if cardinality(newcomers) = 0 then
    return 0;
  end if;
  if cardinality(newcomers) > 50 then
    raise exception 'Add up to 50 travellers at a time.';
  end if;
  if exists (select 1 from unnest(newcomers) as m where not exists (select 1 from auth.users u where u.id = m)) then
    raise exception 'Some of these travellers could not be found.';
  end if;
  if exists (select 1 from unnest(newcomers) as m where public.caspian_blocked_with_me(m)) then
    raise exception 'Some of these travellers can’t be added to this community.';
  end if;
  if coalesce(verified_only_community, false) and exists (
    select 1 from unnest(newcomers) as m
    where not exists (select 1 from public.profiles p where p.id = m and p.is_verified)
  ) then
    raise exception 'This community is for verified travellers only.';
  end if;

  insert into public.travel_community_members (community_id, user_id, role)
  select p_community_id, m, 'member' from unnest(newcomers) as m
  on conflict (community_id, user_id) do nothing;
  get diagnostics added = row_count;
  return added;
end;
$$;

-- Admins choose who may edit community info and who may add members.
create or replace function public.caspian_set_community_permissions(
  p_community_id uuid, p_admins_only_edit boolean, p_admins_only_add boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.caspian_is_community_admin(p_community_id) then
    raise exception 'Only community admins can change community permissions.';
  end if;
  update public.travel_communities
  set admins_only_edit = coalesce(p_admins_only_edit, true),
      admins_only_add = coalesce(p_admins_only_add, false)
  where id = p_community_id;
end;
$$;

-- Admins make others admin, or dismiss them as admin. The owner stays an admin.
create or replace function public.caspian_set_community_member_role(p_community_id uuid, p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.caspian_is_community_admin(p_community_id) then
    raise exception 'Only community admins can change who is an admin.';
  end if;
  if p_role is null or p_role not in ('admin', 'member') then
    raise exception 'That role is not available.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You can’t change your own role.';
  end if;
  if exists (
    select 1 from public.travel_community_members
    where community_id = p_community_id and user_id = p_user_id and role = 'owner'
  ) then
    raise exception 'The community creator stays an admin.';
  end if;
  update public.travel_community_members set role = p_role
  where community_id = p_community_id and user_id = p_user_id;
  if not found then
    raise exception 'This traveller is no longer in the community.';
  end if;
end;
$$;

-- Admins remove people (never the owner). Removing yourself is leaving.
create or replace function public.caspian_remove_community_member(p_community_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.caspian_is_community_admin(p_community_id) then
    raise exception 'Only community admins can remove people.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Use Leave community to leave.';
  end if;
  if exists (
    select 1 from public.travel_community_members
    where community_id = p_community_id and user_id = p_user_id and role = 'owner'
  ) then
    raise exception 'The community creator can’t be removed.';
  end if;
  delete from public.travel_community_members where community_id = p_community_id and user_id = p_user_id;
  if not found then
    raise exception 'This traveller is no longer in the community.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Groups inside a community
-- ---------------------------------------------------------------------------------------------

alter table public.group_chats
  add column if not exists avatar_url text,
  add column if not exists community_id uuid references public.travel_communities(id) on delete cascade;

create index if not exists group_chats_community_idx on public.group_chats (community_id) where community_id is not null;

-- Only members of a community can tie a group to it.
create or replace function public.caspian_guard_group_community()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.community_id is not null
    and auth.uid() is not null
    and (tg_op = 'INSERT' or new.community_id is distinct from old.community_id)
    and not public.caspian_is_community_member(new.community_id) then
    raise exception 'Only community members can start groups in it.';
  end if;
  return new;
end;
$$;

drop trigger if exists group_chats_guard_community on public.group_chats;
create trigger group_chats_guard_community
  before insert or update of community_id on public.group_chats
  for each row execute function public.caspian_guard_group_community();

-- A community's groups, oldest first, with their size and whether you are in them. Members only.
create or replace function public.caspian_community_groups(p_community_id uuid)
returns table (
  id uuid, name text, avatar_url text, member_count integer, is_member boolean, created_by uuid, created_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select g.id, g.name, g.avatar_url,
    (select count(*)::integer from public.group_members gm where gm.group_id = g.id),
    exists (select 1 from public.group_members gm where gm.group_id = g.id and gm.user_id = auth.uid()),
    g.created_by, g.created_at
  from public.group_chats g
  where g.community_id = p_community_id
    and auth.uid() is not null
    and public.caspian_is_community_member(p_community_id)
  order by g.created_at, g.id;
$$;

-- A community member starts a group in it ("General", "Weekend batch", "Ride share") as its admin.
create or replace function public.caspian_create_community_group(p_community_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  clean_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  new_id uuid;
begin
  if me is null or not public.caspian_is_community_member(p_community_id) then
    raise exception 'Join this community to start a group in it.';
  end if;
  if char_length(clean_name) not between 1 and 80 then
    raise exception 'Give the group a name of up to 80 characters.';
  end if;
  if (select count(*) from public.group_chats where community_id = p_community_id) >= 30 then
    raise exception 'A community can have up to 30 groups.';
  end if;
  if exists (select 1 from public.group_chats where community_id = p_community_id and lower(name) = lower(clean_name)) then
    raise exception 'This community already has a group with that name.';
  end if;
  insert into public.group_chats (name, created_by, community_id)
  values (clean_name, me, p_community_id)
  returning id into new_id;
  insert into public.group_members (group_id, user_id, role) values (new_id, me, 'admin');
  return new_id;
end;
$$;

-- A community member joins one of its groups.
create or replace function public.caspian_join_community_group(p_group_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  parent uuid;
begin
  select g.community_id into parent from public.group_chats g where g.id = p_group_id;
  if me is null or parent is null or not public.caspian_is_community_member(parent) then
    raise exception 'Join the community first to join its groups.';
  end if;
  if exists (select 1 from public.group_members where group_id = p_group_id and user_id = me) then
    return;
  end if;
  if (select count(*) from public.group_members where group_id = p_group_id) >= 50 then
    raise exception 'This group is full (50 people).';
  end if;
  insert into public.group_members (group_id, user_id, role) values (p_group_id, me, 'member')
  on conflict (group_id, user_id) do nothing;
end;
$$;

-- Leaving a community (or being removed) also leaves its groups. A group left empty is deleted, and a
-- group left without an admin gets its longest-standing member as admin.
create or replace function public.caspian_community_member_left()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  left_group uuid;
  heir uuid;
begin
  for left_group in
    select gm.group_id from public.group_members gm
    join public.group_chats gc on gc.id = gm.group_id
    where gc.community_id = old.community_id and gm.user_id = old.user_id
  loop
    delete from public.group_members where group_id = left_group and user_id = old.user_id;
    if not exists (select 1 from public.group_members where group_id = left_group) then
      delete from public.group_chats where id = left_group;
    elsif not exists (select 1 from public.group_members where group_id = left_group and role = 'admin') then
      select user_id into heir from public.group_members
      where group_id = left_group
      order by joined_at, user_id
      limit 1;
      update public.group_members set role = 'admin' where group_id = left_group and user_id = heir;
    end if;
  end loop;
  return old;
end;
$$;

drop trigger if exists travel_community_members_left on public.travel_community_members;
create trigger travel_community_members_left
  after delete on public.travel_community_members
  for each row execute function public.caspian_community_member_left();

-- ---------------------------------------------------------------------------------------------
-- Rich messages
-- ---------------------------------------------------------------------------------------------

alter table public.group_messages
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.travel_community_messages
  add column if not exists message_type text not null default 'text',
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists media_url text,
  add column if not exists media_type text,
  add column if not exists poll_options jsonb not null default '[]'::jsonb,
  add column if not exists poll_votes jsonb not null default '{}'::jsonb,
  add column if not exists is_vanish boolean not null default false;

-- Direct messages: photos, videos and voice notes keep using media_url, media_type and waveform.
alter table public.direct_messages
  add column if not exists message_type text not null default 'text',
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists poll_options jsonb not null default '[]'::jsonb,
  add column if not exists poll_votes jsonb not null default '{}'::jsonb;

alter table public.group_messages drop constraint if exists group_messages_metadata_valid;
alter table public.group_messages add constraint group_messages_metadata_valid
  check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 4096);

alter table public.direct_messages drop constraint if exists direct_messages_rich_valid;
alter table public.direct_messages add constraint direct_messages_rich_valid check (
  message_type in ('text', 'media', 'poll', 'location', 'trip', 'file')
  and jsonb_typeof(metadata) = 'object'
  and pg_column_size(metadata) <= 4096
  and jsonb_typeof(poll_votes) = 'object'
  and jsonb_typeof(poll_options) = 'array'
  and (message_type <> 'poll' or jsonb_array_length(poll_options) between 2 and 4)
  and (message_type <> 'file' or coalesce(media_url ~* '^https?://' and char_length(media_url) <= 1000 and media_type = 'file', false))
);

alter table public.travel_community_messages drop constraint if exists travel_community_messages_rich_valid;
alter table public.travel_community_messages add constraint travel_community_messages_rich_valid check (
  message_type in ('text', 'media', 'poll', 'location', 'trip', 'file')
  and jsonb_typeof(metadata) = 'object'
  and pg_column_size(metadata) <= 4096
  and jsonb_typeof(poll_votes) = 'object'
  and case
    when message_type = 'media' then coalesce(media_url ~* '^https?://' and char_length(media_url) <= 1000 and media_type in ('image', 'video', 'audio'), false)
    when message_type = 'file' then coalesce(media_url ~* '^https?://' and char_length(media_url) <= 1000 and media_type = 'file', false)
    else media_url is null
  end
  and case
    when jsonb_typeof(poll_options) <> 'array' then false
    when message_type = 'poll' then jsonb_array_length(poll_options) between 2 and 4
    else true
  end
);

-- Cleans up what the app sent before a rich message is saved: a trip card is filled in from the trip
-- itself, a location keeps its coordinates and a short label, a document keeps its name, size and type
-- (and must be a file in this app's storage), a voice note keeps up to 64 waveform bars, and a poll gets
-- 2 to 4 options, no votes yet and its single or multiple choice setting. Only polls have options.
create or replace function public.caspian_rich_message_fill()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  trip record;
  lat numeric;
  lng numeric;
  accuracy numeric;
  options jsonb;
  bars jsonb;
  trip_key text;
begin
  if jsonb_typeof(new.metadata) is distinct from 'object' then
    new.metadata := '{}'::jsonb;
  end if;

  if new.message_type = 'trip' then
    trip_key := new.metadata->>'trip_id';
    if trip_key is null or trip_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'That trip could not be shared.';
    end if;
    select t.id, t.creator_id, t.title, t.destination, t.start_date, t.end_date, t.status, t.trip_code
      into trip
      from public.trips t
      where t.id = trip_key::uuid;
    if not found then
      raise exception 'That trip could not be shared.';
    end if;
    if trip.creator_id is distinct from auth.uid()
      and not exists (select 1 from public.trip_members m where m.trip_id = trip.id and m.user_id = auth.uid()) then
      raise exception 'You can share trips you created or joined.';
    end if;
    new.metadata := jsonb_build_object(
      'trip_id', trip.id, 'title', trip.title, 'destination', trip.destination,
      'start_date', trip.start_date, 'end_date', trip.end_date, 'status', trip.status, 'trip_code', trip.trip_code
    );
  elsif new.message_type = 'location' then
    if jsonb_typeof(new.metadata->'lat') is distinct from 'number' or jsonb_typeof(new.metadata->'lng') is distinct from 'number' then
      raise exception 'That location could not be shared.';
    end if;
    lat := (new.metadata->>'lat')::numeric;
    lng := (new.metadata->>'lng')::numeric;
    if lat not between -90 and 90 or lng not between -180 and 180 then
      raise exception 'That location could not be shared.';
    end if;
    accuracy := case when jsonb_typeof(new.metadata->'accuracy') = 'number'
      then least(greatest((new.metadata->>'accuracy')::numeric, 0), 100000) end;
    new.metadata := jsonb_strip_nulls(jsonb_build_object(
      'lat', round(lat, 6),
      'lng', round(lng, 6),
      'label', nullif(left(btrim(coalesce(new.metadata->>'label', '')), 120), ''),
      'accuracy', round(accuracy)
    ));
  elsif new.message_type = 'poll' then
    select coalesce(jsonb_agg(jsonb_build_object('id', left(e.item->>'id', 64), 'label', left(btrim(e.item->>'label'), 80)) order by e.idx), '[]'::jsonb)
      into options
      from jsonb_array_elements(case when jsonb_typeof(new.poll_options) = 'array' then new.poll_options else '[]'::jsonb end)
        with ordinality as e(item, idx)
      where jsonb_typeof(e.item) = 'object'
        and coalesce(e.item->>'id', '') <> ''
        and coalesce(btrim(e.item->>'label'), '') <> ''
        and e.idx <= 4;
    if jsonb_array_length(options) < 2 then
      raise exception 'A poll needs 2 to 4 options.';
    end if;
    new.poll_options := options;
    new.poll_votes := '{}'::jsonb;
    new.metadata := jsonb_build_object('multiple', coalesce(new.metadata->'multiple' = 'true'::jsonb, false));
  elsif new.message_type = 'file' then
    if new.media_url is null or new.media_url !~* '^https?://' or char_length(new.media_url) > 1000
      or position('/storage/v1/object/public/social-media/' in new.media_url) = 0 then
      raise exception 'That document could not be shared.';
    end if;
    new.media_type := 'file';
    new.metadata := jsonb_strip_nulls(jsonb_build_object(
      'name', coalesce(nullif(left(btrim(regexp_replace(coalesce(new.metadata->>'name', ''), '[[:cntrl:]]', '', 'g')), 200), ''), 'Document'),
      'size', case when jsonb_typeof(new.metadata->'size') = 'number'
        then least(greatest(round((new.metadata->>'size')::numeric), 0), 104857600) end,
      'mime', nullif(left(btrim(coalesce(new.metadata->>'mime', '')), 120), '')
    ));
  elsif new.message_type = 'media' and new.media_type = 'audio' then
    select coalesce(jsonb_agg(to_jsonb(round(least(greatest((w.bar #>> '{}')::numeric, 0), 1), 3)) order by w.idx), '[]'::jsonb)
      into bars
      from jsonb_array_elements(case when jsonb_typeof(new.metadata->'waveform') = 'array' then new.metadata->'waveform' else '[]'::jsonb end)
        with ordinality as w(bar, idx)
      where jsonb_typeof(w.bar) = 'number'
        and w.idx <= 64;
    new.metadata := case when jsonb_array_length(bars) > 0 then jsonb_build_object('waveform', bars) else '{}'::jsonb end;
  else
    new.metadata := '{}'::jsonb;
  end if;
  if new.message_type is distinct from 'poll' then
    new.poll_options := '[]'::jsonb;
    new.poll_votes := '{}'::jsonb;
  end if;
  return new;
end;
$$;

drop trigger if exists group_messages_rich_fill on public.group_messages;
create trigger group_messages_rich_fill
  before insert on public.group_messages
  for each row execute function public.caspian_rich_message_fill();

drop trigger if exists travel_community_messages_rich_fill on public.travel_community_messages;
create trigger travel_community_messages_rich_fill
  before insert on public.travel_community_messages
  for each row execute function public.caspian_rich_message_fill();

drop trigger if exists direct_messages_rich_fill on public.direct_messages;
create trigger direct_messages_rich_fill
  before insert on public.direct_messages
  for each row execute function public.caspian_rich_message_fill();

-- Group chats accept locations, trips and documents as well.
drop policy if exists "Group members can send messages" on public.group_messages;
create policy "Group members can send messages"
  on public.group_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.caspian_is_group_member(group_id)
    and (
      (message_type = 'poll' and jsonb_typeof(poll_options) = 'array')
      or (message_type = 'text' and char_length(trim(body)) between 1 and 2000)
      or (media_url is not null and message_type = 'media')
      or (message_type = 'location' and jsonb_typeof(metadata->'lat') = 'number' and jsonb_typeof(metadata->'lng') = 'number')
      or (message_type = 'trip' and jsonb_typeof(metadata->'trip_id') = 'string')
      or (message_type = 'file' and media_url is not null)
    )
  );

-- Poll votes without one person's: { option id: [voter ids, sorted] }, options nobody else chose left out.
create or replace function public.caspian_poll_votes_without(p_votes jsonb, p_user uuid)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_object_agg(v.option_id, v.voters), '{}'::jsonb)
  from (
    select e.key as option_id, jsonb_agg(elems.voter order by elems.voter) as voters
    from jsonb_each(case when jsonb_typeof(p_votes) = 'object' then p_votes else '{}'::jsonb end) as e
    cross join lateral jsonb_array_elements_text(case when jsonb_typeof(e.value) = 'array' then e.value else '[]'::jsonb end) as elems(voter)
    where elems.voter <> coalesce(p_user::text, '')
    group by e.key
  ) as v;
$$;

-- Group messages: fields stay as sent, the sender edits within 15 minutes, and a vote only ever
-- changes the voter's own choices.
create or replace function public.caspian_guard_group_message_update()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if new.group_id is distinct from old.group_id
    or new.sender_id is distinct from old.sender_id
    or new.media_url is distinct from old.media_url
    or new.media_type is distinct from old.media_type
    or new.waveform is distinct from old.waveform
    or new.is_vanish is distinct from old.is_vanish
    or new.reply_to_id is distinct from old.reply_to_id
    or new.message_type is distinct from old.message_type
    or new.poll_options is distinct from old.poll_options
    or new.metadata is distinct from old.metadata
    or new.created_at is distinct from old.created_at then
    raise exception 'Group message fields cannot be changed.';
  end if;
  if new.poll_votes is distinct from old.poll_votes then
    if old.message_type <> 'poll' then
      raise exception 'Only poll messages can have votes.';
    end if;
    if public.caspian_poll_votes_without(new.poll_votes, auth.uid())
      is distinct from public.caspian_poll_votes_without(old.poll_votes, auth.uid()) then
      raise exception 'You can only change your own vote.';
    end if;
  end if;
  if auth.uid() = old.sender_id then
    if new.body is distinct from old.body
      and (old.created_at <= now() - interval '15 minutes' or new.edited_at is null) then
      raise exception 'Group messages can only be edited by their sender within 15 minutes.';
    end if;
    if new.edited_at is distinct from old.edited_at and new.body is not distinct from old.body then
      raise exception 'A message can only be marked edited when its body changes.';
    end if;
  elsif new.body is distinct from old.body or new.edited_at is distinct from old.edited_at then
    raise exception 'Only the message sender can edit a group message.';
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_guard_group_message_update on public.group_messages;
create trigger caspian_guard_group_message_update
  before update on public.group_messages
  for each row execute function public.caspian_guard_group_message_update();

-- Votes in a group poll: p_option_ids is your whole choice (empty takes your vote back).
create or replace function public.caspian_vote_group_poll(p_message_id uuid, p_option_ids text[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  poll record;
  chosen text[];
  votes jsonb;
  choice text;
begin
  if me is null then
    raise exception 'Please sign in again to vote.';
  end if;
  select m.id, m.group_id, m.message_type, m.poll_options, m.poll_votes, m.metadata
    into poll
    from public.group_messages m
    where m.id = p_message_id
    for update;
  if not found or poll.message_type <> 'poll' or jsonb_typeof(poll.poll_options) <> 'array' then
    raise exception 'This poll is no longer available.';
  end if;
  if not public.caspian_is_group_member(poll.group_id) then
    raise exception 'Only members of this group can vote.';
  end if;
  select coalesce(array_agg(distinct c), '{}'::text[]) into chosen
  from unnest(coalesce(p_option_ids, '{}'::text[])) as c
  where c in (select o.item->>'id' from jsonb_array_elements(poll.poll_options) as o(item));
  if cardinality(chosen) > 1 and not coalesce(poll.metadata->'multiple' = 'true'::jsonb, false) then
    raise exception 'Pick one option in this poll.';
  end if;
  votes := public.caspian_poll_votes_without(poll.poll_votes, me);
  foreach choice in array chosen loop
    votes := jsonb_set(votes, array[choice], coalesce(votes->choice, '[]'::jsonb) || to_jsonb(me::text));
  end loop;
  update public.group_messages set poll_votes = votes where id = p_message_id;
  return votes;
end;
$$;

-- Votes in a community poll, the same way.
create or replace function public.caspian_vote_community_poll(p_message_id uuid, p_option_ids text[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  poll record;
  chosen text[];
  votes jsonb;
  choice text;
begin
  if me is null then
    raise exception 'Please sign in again to vote.';
  end if;
  select m.id, m.community_id, m.message_type, m.poll_options, m.poll_votes, m.metadata
    into poll
    from public.travel_community_messages m
    where m.id = p_message_id
    for update;
  if not found or poll.message_type <> 'poll' or jsonb_typeof(poll.poll_options) <> 'array' then
    raise exception 'This poll is no longer available.';
  end if;
  if not public.caspian_is_community_member(poll.community_id) then
    raise exception 'Join this community to vote.';
  end if;
  select coalesce(array_agg(distinct c), '{}'::text[]) into chosen
  from unnest(coalesce(p_option_ids, '{}'::text[])) as c
  where c in (select o.item->>'id' from jsonb_array_elements(poll.poll_options) as o(item));
  if cardinality(chosen) > 1 and not coalesce(poll.metadata->'multiple' = 'true'::jsonb, false) then
    raise exception 'Pick one option in this poll.';
  end if;
  votes := public.caspian_poll_votes_without(poll.poll_votes, me);
  foreach choice in array chosen loop
    votes := jsonb_set(votes, array[choice], coalesce(votes->choice, '[]'::jsonb) || to_jsonb(me::text));
  end loop;
  update public.travel_community_messages set poll_votes = votes where id = p_message_id;
  return votes;
end;
$$;

-- Direct messages, as in 20261224000000 (senders edit their own text within 15 minutes; recipients mark
-- read unless read receipts are off, react and accept requests), and now: a poll, location, trip or
-- document stays as sent, a voice note keeps its waveform, and a vote only changes the voter's own choice.
create or replace function public.caspian_guard_direct_message_update()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is distinct from old.sender_id and auth.uid() is distinct from old.recipient_id then
    raise exception 'Only direct message participants can update a message.';
  end if;
  if new.message_type is distinct from old.message_type
    or new.metadata is distinct from old.metadata
    or new.poll_options is distinct from old.poll_options
    or new.waveform is distinct from old.waveform
    or new.created_at is distinct from old.created_at then
    raise exception 'Direct message fields cannot be changed.';
  end if;
  if new.poll_votes is distinct from old.poll_votes then
    if old.message_type <> 'poll' then
      raise exception 'Only poll messages can have votes.';
    end if;
    if public.caspian_poll_votes_without(new.poll_votes, auth.uid())
      is distinct from public.caspian_poll_votes_without(old.poll_votes, auth.uid()) then
      raise exception 'You can only change your own vote.';
    end if;
  end if;
  if auth.uid() = old.sender_id then
    if new.sender_id is distinct from old.sender_id
      or new.recipient_id is distinct from old.recipient_id
      or new.shared_post_id is distinct from old.shared_post_id
      or new.media_url is distinct from old.media_url
      or new.media_type is distinct from old.media_type
      or new.is_view_once is distinct from old.is_view_once
      or new.is_vanish is distinct from old.is_vanish
      or new.reply_to_id is distinct from old.reply_to_id
      or new.read_at is distinct from old.read_at
      or new.viewed_at is distinct from old.viewed_at
      or new.is_request is distinct from old.is_request then
      raise exception 'Direct message fields cannot be changed by the sender.';
    end if;
    if new.body is distinct from old.body
      and (old.created_at <= now() - interval '15 minutes' or new.edited_at is null) then
      raise exception 'Direct messages can only be edited by their sender within 15 minutes.';
    end if;
    if new.edited_at is distinct from old.edited_at and new.body is not distinct from old.body then
      raise exception 'A message can only be marked edited when its body changes.';
    end if;
  else
    if new.read_at is distinct from old.read_at
      and coalesce(
        (select p.privacy_settings ->> 'read_receipts' from public.profiles p where p.id = auth.uid()),
        'true'
      ) = 'false' then
      raise exception 'Read receipts are disabled for this account.';
    end if;
    if new.sender_id is distinct from old.sender_id
      or new.recipient_id is distinct from old.recipient_id
      or new.body is distinct from old.body
      or new.shared_post_id is distinct from old.shared_post_id
      or new.media_url is distinct from old.media_url
      or new.media_type is distinct from old.media_type
      or new.is_view_once is distinct from old.is_view_once
      or new.is_vanish is distinct from old.is_vanish
      or new.reply_to_id is distinct from old.reply_to_id
      or new.edited_at is distinct from old.edited_at then
      raise exception 'Direct message content can only be changed by its sender.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_guard_direct_message_update on public.direct_messages;
create trigger caspian_guard_direct_message_update
  before update on public.direct_messages
  for each row execute function public.caspian_guard_direct_message_update();

-- Votes in a direct-message poll: either person in the chat, unless one has blocked the other.
create or replace function public.caspian_vote_dm_poll(p_message_id uuid, p_option_ids text[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  poll record;
  chosen text[];
  votes jsonb;
  choice text;
begin
  if me is null then
    raise exception 'Please sign in again to vote.';
  end if;
  select m.id, m.sender_id, m.recipient_id, m.message_type, m.poll_options, m.poll_votes, m.metadata
    into poll
    from public.direct_messages m
    where m.id = p_message_id
    for update;
  if not found or me not in (poll.sender_id, poll.recipient_id)
    or poll.message_type <> 'poll' or jsonb_typeof(poll.poll_options) <> 'array' then
    raise exception 'This poll is no longer available.';
  end if;
  if public.caspian_blocked_with_me(case when me = poll.sender_id then poll.recipient_id else poll.sender_id end) then
    raise exception 'You can not vote in this chat.';
  end if;
  select coalesce(array_agg(distinct c), '{}'::text[]) into chosen
  from unnest(coalesce(p_option_ids, '{}'::text[])) as c
  where c in (select o.item->>'id' from jsonb_array_elements(poll.poll_options) as o(item));
  if cardinality(chosen) > 1 and not coalesce(poll.metadata->'multiple' = 'true'::jsonb, false) then
    raise exception 'Pick one option in this poll.';
  end if;
  votes := public.caspian_poll_votes_without(poll.poll_votes, me);
  foreach choice in array chosen loop
    votes := jsonb_set(votes, array[choice], coalesce(votes->choice, '[]'::jsonb) || to_jsonb(me::text));
  end loop;
  update public.direct_messages set poll_votes = votes where id = p_message_id;
  return votes;
end;
$$;

-- Documents in the shared media bucket (photos, videos and voice notes stay allowed).
update storage.buckets
set allowed_mime_types = array(
      select distinct allowed.mime
      from unnest(coalesce(allowed_mime_types, '{}'::text[]) || array[
        'application/pdf', 'text/plain', 'text/csv', 'text/calendar',
        'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.apple.pkpass'
      ]) as allowed(mime)
    )
where id = 'social-media' and allowed_mime_types is not null;

-- Disappearing community messages: any member may clear them, as in group chats.
drop policy if exists "Members can clear disappearing community messages" on public.travel_community_messages;
create policy "Members can clear disappearing community messages"
  on public.travel_community_messages for delete to authenticated
  using (is_vanish and public.caspian_is_community_member(community_id));

grant insert (community_id, body, message_type, metadata, media_url, media_type, poll_options, is_vanish)
  on public.travel_community_messages to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------------------------

revoke all on function public.caspian_guard_group_community() from public, anon, authenticated;
revoke all on function public.caspian_community_member_left() from public, anon, authenticated;
revoke all on function public.caspian_rich_message_fill() from public, anon, authenticated;
revoke all on function public.caspian_guard_direct_message_update() from public, anon, authenticated;

revoke all on function public.caspian_is_community_admin(uuid) from public, anon;
revoke all on function public.caspian_update_community(uuid, text, text, text) from public, anon;
revoke all on function public.caspian_add_community_members(uuid, uuid[]) from public, anon;
revoke all on function public.caspian_set_community_permissions(uuid, boolean, boolean) from public, anon;
revoke all on function public.caspian_set_community_member_role(uuid, uuid, text) from public, anon;
revoke all on function public.caspian_remove_community_member(uuid, uuid) from public, anon;
revoke all on function public.caspian_community_groups(uuid) from public, anon;
revoke all on function public.caspian_create_community_group(uuid, text) from public, anon;
revoke all on function public.caspian_join_community_group(uuid) from public, anon;
revoke all on function public.caspian_poll_votes_without(jsonb, uuid) from public, anon;
revoke all on function public.caspian_vote_group_poll(uuid, text[]) from public, anon;
revoke all on function public.caspian_vote_community_poll(uuid, text[]) from public, anon;
revoke all on function public.caspian_vote_dm_poll(uuid, text[]) from public, anon;

grant execute on function public.caspian_is_community_admin(uuid) to authenticated;
grant execute on function public.caspian_update_community(uuid, text, text, text) to authenticated;
grant execute on function public.caspian_add_community_members(uuid, uuid[]) to authenticated;
grant execute on function public.caspian_set_community_permissions(uuid, boolean, boolean) to authenticated;
grant execute on function public.caspian_set_community_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.caspian_remove_community_member(uuid, uuid) to authenticated;
grant execute on function public.caspian_community_groups(uuid) to authenticated;
grant execute on function public.caspian_create_community_group(uuid, text) to authenticated;
grant execute on function public.caspian_join_community_group(uuid) to authenticated;
grant execute on function public.caspian_poll_votes_without(jsonb, uuid) to authenticated;
grant execute on function public.caspian_vote_group_poll(uuid, text[]) to authenticated;
grant execute on function public.caspian_vote_community_poll(uuid, text[]) to authenticated;
grant execute on function public.caspian_vote_dm_poll(uuid, text[]) to authenticated;

notify pgrst, 'reload schema';
