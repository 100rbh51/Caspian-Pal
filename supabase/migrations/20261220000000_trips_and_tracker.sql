-- Caspian Pal · Trips, join requests, companions and the CP-TRIP journey tracker.
--
-- Safe to re-run: every object uses IF NOT EXISTS, CREATE OR REPLACE or DROP ... IF EXISTS.
--
-- Security model
--   * Every new table has row-level security enabled and table privileges revoked
--     from anon/authenticated; only the columns a client may write are granted back.
--   * Changes that must stay consistent across tables (accepting a request, moving a
--     journey stage) go through SECURITY DEFINER functions that check auth.uid().
--   * Client-facing guards treat a request as "from the app" when current_user is
--     'authenticated' or 'anon'. The service role, the SQL editor and the SECURITY
--     DEFINER functions below run as other roles and are not limited by them.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Profile safety fields
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists gender text,
  add column if not exists is_verified boolean not null default false,
  add column if not exists travel_interests text[] not null default '{}',
  add column if not exists visited_places text[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_gender_check' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles add constraint profiles_gender_check
      check (gender is null or gender in ('Male', 'Female', 'Other', 'Prefer not to say'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_travel_lists_check' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles add constraint profiles_travel_lists_check
      check (cardinality(travel_interests) <= 20 and cardinality(visited_places) <= 60);
  end if;
end
$$;

-- is_verified is granted by Caspian Pal (service role / dashboard) after a safety check.
-- gender can be set once; after that it is locked so nobody can switch it to get into a
-- Boys Only / Girls Only trip. Support can still correct it with the service role.
create or replace function public.caspian_guard_profile_safety_fields()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.is_verified := false;
    return new;
  end if;

  if new.is_verified is distinct from old.is_verified then
    raise exception 'Verification status is managed by Caspian Pal and cannot be changed from the app.'
      using errcode = '42501';
  end if;

  if old.gender is not null and new.gender is distinct from old.gender then
    raise exception 'Gender is locked after onboarding to keep Boys Only and Girls Only trips safe. Contact support to correct it.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists caspian_guard_profile_safety_fields on public.profiles;
create trigger caspian_guard_profile_safety_fields
  before insert or update on public.profiles
  for each row execute function public.caspian_guard_profile_safety_fields();

-- ---------------------------------------------------------------------------
-- 2. Shared helpers
-- ---------------------------------------------------------------------------

-- Trips are planned in Indian dates, so "today" is computed in IST rather than UTC.
create or replace function public.caspian_today()
returns date
language sql
stable
set search_path = public, pg_temp
as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;

create or replace function public.caspian_trip_stage_index(p_stage text)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select array_position(
    array['Planning', 'Companions Locked', 'Trip Started', 'Reached Destination', 'Trip Completed']::text[],
    p_stage
  );
$$;

-- Whether a host of this gender may create a trip with this preference
-- (a Girls Only trip must be hosted by a woman, a Boys Only trip by a man).
create or replace function public.caspian_trip_host_gender_ok(p_host_gender text, p_preference text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select case p_preference
    when 'Girls Only' then coalesce(p_host_gender, '') = 'Female'
    when 'Boys Only' then coalesce(p_host_gender, '') = 'Male'
    else true
  end;
$$;

-- True when the signed-in user and p_other have blocked each other in either direction.
create or replace function public.caspian_blocked_with_me(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and p_other is not null
    and p_other <> auth.uid()
    and (
      exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked_users @> array[p_other])
      or exists (select 1 from public.profiles p where p.id = p_other and p.blocked_users @> array[auth.uid()])
      or exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = p_other)
           or (b.user_id = p_other and b.blocked_user_id = auth.uid())
      )
    );
$$;

revoke all on function public.caspian_blocked_with_me(uuid) from public, anon;
grant execute on function public.caspian_blocked_with_me(uuid) to authenticated;
grant execute on function public.caspian_today() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Tables
-- ---------------------------------------------------------------------------

create sequence if not exists public.caspian_trip_code_seq;

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  trip_code text not null unique,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  destination text not null,
  origin_city text,
  start_date date not null,
  end_date date not null,
  budget_per_person integer not null,
  max_companions integer not null,
  gender_preference text not null default 'Anyone',
  verified_only boolean not null default false,
  description text not null default '',
  status text not null default 'Planning',
  budget_spent integer not null default 0,
  companions_count integer not null default 0,
  group_chat_id uuid references public.group_chats(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trips_title_length check (char_length(trim(title)) between 3 and 80),
  constraint trips_destination_length check (char_length(trim(destination)) between 2 and 80),
  constraint trips_origin_length check (origin_city is null or char_length(trim(origin_city)) between 2 and 80),
  constraint trips_dates_valid check (end_date >= start_date and end_date - start_date <= 90),
  constraint trips_budget_range check (budget_per_person between 0 and 10000000),
  constraint trips_companions_range check (max_companions between 1 and 30),
  constraint trips_companions_count_valid check (companions_count between 0 and max_companions),
  constraint trips_gender_preference_valid check (gender_preference in ('Anyone', 'Boys Only', 'Girls Only')),
  constraint trips_description_length check (char_length(description) <= 1000),
  constraint trips_status_valid check (status in ('Planning', 'Companions Locked', 'Trip Started', 'Reached Destination', 'Trip Completed')),
  constraint trips_budget_spent_range check (budget_spent between 0 and 100000000)
);

create table if not exists public.trip_requests (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  intro_note text not null default '',
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint trip_requests_trip_requester_key unique (trip_id, requester_id),
  constraint trip_requests_intro_length check (char_length(intro_note) <= 300),
  constraint trip_requests_status_valid check (status in ('pending', 'accepted', 'rejected'))
);

create table if not exists public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  constraint trip_members_trip_user_key unique (trip_id, user_id),
  constraint trip_members_role_valid check (role in ('creator', 'member'))
);

create table if not exists public.journey_updates (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  updated_by uuid references public.profiles(id) on delete set null,
  stage text not null,
  note text not null default '',
  budget_spent_snapshot integer not null default 0,
  created_at timestamptz not null default now(),
  constraint journey_updates_stage_valid check (stage in ('Planning', 'Companions Locked', 'Trip Started', 'Reached Destination', 'Trip Completed')),
  constraint journey_updates_note_length check (char_length(note) <= 500),
  constraint journey_updates_budget_range check (budget_spent_snapshot between 0 and 100000000)
);

-- Post-trip companion ratings (1–5). Only companions of a completed trip can rate each other.
create table if not exists public.trip_ratings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  rater_id uuid not null references public.profiles(id) on delete cascade,
  ratee_id uuid not null references public.profiles(id) on delete cascade,
  score smallint not null,
  created_at timestamptz not null default now(),
  constraint trip_ratings_unique_pair unique (trip_id, rater_id, ratee_id),
  constraint trip_ratings_not_self check (rater_id <> ratee_id),
  constraint trip_ratings_score_range check (score between 1 and 5)
);

create index if not exists trips_status_start_idx on public.trips (status, start_date);
create index if not exists trips_creator_idx on public.trips (creator_id, created_at desc);
create index if not exists trips_destination_search_idx on public.trips (lower(destination));
create index if not exists trip_requests_trip_status_idx on public.trip_requests (trip_id, status, created_at desc);
create index if not exists trip_requests_requester_idx on public.trip_requests (requester_id, created_at desc);
create index if not exists trip_members_user_idx on public.trip_members (user_id, joined_at desc);
create index if not exists journey_updates_trip_idx on public.journey_updates (trip_id, created_at desc);
create index if not exists trip_ratings_ratee_idx on public.trip_ratings (ratee_id);

-- ---------------------------------------------------------------------------
-- 4. Membership helpers (SECURITY DEFINER so policies can use them without recursion)
-- ---------------------------------------------------------------------------

create or replace function public.caspian_is_trip_member(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and user_id = auth.uid()
  );
$$;

create or replace function public.caspian_is_trip_creator(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.trips
    where id = p_trip_id and creator_id = auth.uid()
  );
$$;

revoke all on function public.caspian_is_trip_member(uuid) from public, anon;
revoke all on function public.caspian_is_trip_creator(uuid) from public, anon;
grant execute on function public.caspian_is_trip_member(uuid) to authenticated;
grant execute on function public.caspian_is_trip_creator(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Trip code, defaults and update guard
-- ---------------------------------------------------------------------------

create or replace function public.caspian_next_trip_code()
returns text
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  -- CP-TRIP-001 … CP-TRIP-999, then CP-TRIP-1000 and up (never truncated).
  select 'CP-TRIP-' || lpad(next_value.n::text, greatest(3, length(next_value.n::text)), '0')
  from (select nextval('public.caspian_trip_code_seq') as n) as next_value;
$$;

revoke all on function public.caspian_next_trip_code() from public, anon, authenticated;

create or replace function public.caspian_prepare_new_trip()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  host_gender text;
  open_trip_count integer;
begin
  -- Server-owned fields: clients cannot choose these.
  new.status := 'Planning';
  new.budget_spent := 0;
  new.companions_count := 0;
  new.group_chat_id := null;
  new.created_at := now();
  new.updated_at := now();
  new.title := trim(new.title);
  new.destination := trim(new.destination);
  new.origin_city := nullif(trim(coalesce(new.origin_city, '')), '');
  new.description := trim(coalesce(new.description, ''));

  -- Validate everything we can before taking a trip code, so rejected trips
  -- do not leave gaps in the CP-TRIP-### sequence.
  if char_length(new.title) not between 3 and 80 then
    raise exception 'Trip title must be 3–80 characters.' using errcode = '22023';
  end if;
  if char_length(new.destination) not between 2 and 80 then
    raise exception 'Destination must be 2–80 characters.' using errcode = '22023';
  end if;
  if new.end_date < new.start_date or new.end_date - new.start_date > 90 then
    raise exception 'End date must be on or after the start date, and trips can last up to 90 days.' using errcode = '22023';
  end if;
  if new.start_date < public.caspian_today() then
    raise exception 'The start date cannot be in the past.' using errcode = '22023';
  end if;
  if new.start_date > public.caspian_today() + 365 then
    raise exception 'Trips can be planned up to one year ahead.' using errcode = '22023';
  end if;

  select gender into host_gender from public.profiles where id = new.creator_id;
  if not public.caspian_trip_host_gender_ok(host_gender, new.gender_preference) then
    raise exception '% trips can only be hosted by % members.',
      new.gender_preference,
      case new.gender_preference when 'Girls Only' then 'female' else 'male' end
      using errcode = '42501';
  end if;

  select count(*) into open_trip_count
  from public.trips
  where creator_id = new.creator_id and status = 'Planning';
  if open_trip_count >= 5 then
    raise exception 'You can host up to 5 open trips at a time. Lock or complete one first.' using errcode = '54000';
  end if;

  new.trip_code := public.caspian_next_trip_code();
  return new;
end;
$$;

drop trigger if exists caspian_prepare_new_trip on public.trips;
create trigger caspian_prepare_new_trip
  before insert on public.trips
  for each row execute function public.caspian_prepare_new_trip();

create or replace function public.caspian_guard_trip_update()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  host_gender text;
  details_changed boolean;
begin
  new.updated_at := now();

  if new.max_companions is distinct from old.max_companions
    and new.max_companions < new.companions_count then
    raise exception 'Max companions cannot be lower than the % companion(s) already on this trip.', new.companions_count
      using errcode = '22023';
  end if;

  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  details_changed := new.title is distinct from old.title
    or new.destination is distinct from old.destination
    or new.origin_city is distinct from old.origin_city
    or new.start_date is distinct from old.start_date
    or new.end_date is distinct from old.end_date
    or new.budget_per_person is distinct from old.budget_per_person
    or new.max_companions is distinct from old.max_companions
    or new.gender_preference is distinct from old.gender_preference
    or new.verified_only is distinct from old.verified_only
    or new.description is distinct from old.description;

  if details_changed and old.status <> 'Planning' then
    raise exception 'Trip details are locked once companions are locked.' using errcode = '42501';
  end if;

  if new.start_date is distinct from old.start_date and new.start_date < public.caspian_today() then
    raise exception 'The start date cannot be in the past.' using errcode = '22023';
  end if;

  if new.gender_preference is distinct from old.gender_preference then
    if old.companions_count > 0 then
      raise exception 'Who can join cannot change after companions have joined.' using errcode = '42501';
    end if;
    select gender into host_gender from public.profiles where id = new.creator_id;
    if not public.caspian_trip_host_gender_ok(host_gender, new.gender_preference) then
      raise exception '% trips can only be hosted by % members.',
        new.gender_preference,
        case new.gender_preference when 'Girls Only' then 'female' else 'male' end
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists caspian_guard_trip_update on public.trips;
create trigger caspian_guard_trip_update
  before update on public.trips
  for each row execute function public.caspian_guard_trip_update();

-- The creator is always the first member, and every trip starts with a Planning milestone.
create or replace function public.caspian_after_trip_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.trip_members (trip_id, user_id, role)
  values (new.id, new.creator_id, 'creator')
  on conflict (trip_id, user_id) do nothing;

  insert into public.journey_updates (trip_id, updated_by, stage, note, budget_spent_snapshot)
  values (new.id, new.creator_id, 'Planning', 'Trip created', 0);

  return new;
end;
$$;

drop trigger if exists caspian_after_trip_insert on public.trips;
create trigger caspian_after_trip_insert
  after insert on public.trips
  for each row execute function public.caspian_after_trip_insert();

-- ---------------------------------------------------------------------------
-- 6. Trip group chat (reuses the existing group_chats / group_members tables)
-- ---------------------------------------------------------------------------

create or replace function public.caspian_ensure_trip_group_chat(p_trip_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  trip_row public.trips%rowtype;
  new_group_id uuid;
begin
  select * into trip_row from public.trips where id = p_trip_id for update;
  if not found then
    return null;
  end if;

  if trip_row.group_chat_id is not null
    and exists (select 1 from public.group_chats g where g.id = trip_row.group_chat_id) then
    return trip_row.group_chat_id;
  end if;

  insert into public.group_chats (name, created_by)
  values (left(trip_row.trip_code || ' · ' || trip_row.destination, 80), trip_row.creator_id)
  returning id into new_group_id;

  -- Everyone already on the trip joins the chat; the creator administers it.
  insert into public.group_members (group_id, user_id, role)
  select new_group_id, m.user_id, case when m.role = 'creator' then 'admin' else 'member' end
  from public.trip_members m
  where m.trip_id = p_trip_id
  on conflict (group_id, user_id) do nothing;

  update public.trips set group_chat_id = new_group_id where id = p_trip_id;
  return new_group_id;
end;
$$;

revoke all on function public.caspian_ensure_trip_group_chat(uuid) from public, anon, authenticated;

create or replace function public.caspian_after_trip_member_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  trip_row public.trips%rowtype;
  chat_id uuid;
  member_username text;
begin
  if new.role <> 'member' then
    return new;
  end if;

  -- trips_companions_count_valid rejects this update if the trip is already full.
  update public.trips
  set companions_count = companions_count + 1
  where id = new.trip_id
  returning * into trip_row;

  chat_id := public.caspian_ensure_trip_group_chat(new.trip_id);
  if chat_id is not null then
    insert into public.group_members (group_id, user_id, role)
    values (chat_id, new.user_id, 'member')
    on conflict (group_id, user_id) do nothing;

    -- Welcome note in the trip chat, sent as the creator who accepted the request.
    select username into member_username from public.profiles where id = new.user_id;
    insert into public.group_messages (group_id, sender_id, body, message_type)
    values (
      chat_id,
      trip_row.creator_id,
      '👋 Welcome @' || coalesce(nullif(member_username, ''), 'companion') || ' to ' || trip_row.trip_code
        || ' · ' || trip_row.destination || '!',
      'text'
    );
  end if;

  return new;
end;
$$;

drop trigger if exists caspian_after_trip_member_insert on public.trip_members;
create trigger caspian_after_trip_member_insert
  after insert on public.trip_members
  for each row execute function public.caspian_after_trip_member_insert();

create or replace function public.caspian_after_trip_member_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  trip_row public.trips%rowtype;
begin
  if old.role <> 'member' then
    return old;
  end if;

  -- The whole trip is being deleted: its rows cascade on their own.
  select * into trip_row from public.trips where id = old.trip_id;
  if not found then
    return old;
  end if;

  update public.trips
  set companions_count = greatest(companions_count - 1, 0)
  where id = old.trip_id;

  -- The member's account is being deleted: chat membership and requests cascade on their own.
  if not exists (select 1 from public.profiles where id = old.user_id) then
    return old;
  end if;

  if trip_row.group_chat_id is not null then
    delete from public.group_members
    where group_id = trip_row.group_chat_id and user_id = old.user_id;
  end if;

  if auth.uid() = old.user_id then
    -- Left on their own: they may ask to join again later.
    delete from public.trip_requests
    where trip_id = old.trip_id and requester_id = old.user_id;
  else
    -- Removed by the creator: keep a rejected request so they cannot re-request.
    update public.trip_requests
    set status = 'rejected', responded_at = now()
    where trip_id = old.trip_id and requester_id = old.user_id;
  end if;

  return old;
end;
$$;

drop trigger if exists caspian_after_trip_member_delete on public.trip_members;
create trigger caspian_after_trip_member_delete
  after delete on public.trip_members
  for each row execute function public.caspian_after_trip_member_delete();

-- ---------------------------------------------------------------------------
-- 7. Join eligibility (gender preference, verified-only, capacity, blocks)
-- ---------------------------------------------------------------------------

-- Returns NULL when p_user_id may join p_trip_id, otherwise a short reason code.
create or replace function public.caspian_trip_join_block_code(p_trip_id uuid, p_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  trip_row public.trips%rowtype;
  profile_row public.profiles%rowtype;
  pending_count integer;
begin
  if p_user_id is null then
    return 'signed_out';
  end if;

  select * into trip_row from public.trips where id = p_trip_id;
  if not found then
    return 'not_found';
  end if;
  if trip_row.creator_id = p_user_id then
    return 'own_trip';
  end if;
  if exists (select 1 from public.trip_members m where m.trip_id = p_trip_id and m.user_id = p_user_id) then
    return 'already_member';
  end if;
  if trip_row.status <> 'Planning' then
    return 'closed';
  end if;
  if trip_row.start_date < public.caspian_today() then
    return 'started';
  end if;
  if trip_row.companions_count >= trip_row.max_companions then
    return 'full';
  end if;

  if exists (select 1 from public.profiles p where p.id = trip_row.creator_id and p.blocked_users @> array[p_user_id])
    or exists (select 1 from public.profiles p where p.id = p_user_id and p.blocked_users @> array[trip_row.creator_id])
    or exists (
      select 1 from public.blocked_users b
      where (b.user_id = trip_row.creator_id and b.blocked_user_id = p_user_id)
         or (b.user_id = p_user_id and b.blocked_user_id = trip_row.creator_id)
    ) then
    return 'blocked';
  end if;

  select * into profile_row from public.profiles where id = p_user_id;
  if not found then
    return 'no_profile';
  end if;
  if trip_row.gender_preference = 'Girls Only' and coalesce(profile_row.gender, '') <> 'Female' then
    return 'girls_only';
  end if;
  if trip_row.gender_preference = 'Boys Only' and coalesce(profile_row.gender, '') <> 'Male' then
    return 'boys_only';
  end if;
  if trip_row.verified_only and not profile_row.is_verified then
    return 'verified_only';
  end if;

  select count(*) into pending_count
  from public.trip_requests
  where requester_id = p_user_id and status = 'pending' and trip_id <> p_trip_id;
  if pending_count >= 20 then
    return 'too_many_pending';
  end if;

  return null;
end;
$$;

revoke all on function public.caspian_trip_join_block_code(uuid, uuid) from public, anon, authenticated;

-- Requester-facing message for the signed-in user (NULL when they may request to join).
create or replace function public.caspian_trip_join_block_reason(p_trip_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  -- (A searched CASE is needed here: "CASE code WHEN NULL" never matches.)
  select case
    when block.code is null then null
    when block.code = 'signed_out' then 'Sign in to request to join this trip.'
    when block.code = 'not_found' then 'This trip is no longer available.'
    when block.code = 'own_trip' then 'You are hosting this trip.'
    when block.code = 'already_member' then 'You are already on this trip.'
    when block.code = 'closed' then 'This trip is no longer accepting companions.'
    when block.code = 'started' then 'This trip has already started.'
    when block.code = 'full' then 'This trip is full.'
    when block.code = 'no_profile' then 'Complete your profile before requesting to join.'
    when block.code = 'girls_only' then 'This trip is for girls only.'
    when block.code = 'boys_only' then 'This trip is for boys only.'
    when block.code = 'verified_only' then 'Only verified members can request to join this trip.'
    when block.code = 'too_many_pending' then 'You have 20 pending trip requests. Wait for replies or withdraw some first.'
    else 'You cannot request to join this trip.'
  end
  from (select public.caspian_trip_join_block_code(p_trip_id, auth.uid()) as code) as block;
$$;

revoke all on function public.caspian_trip_join_block_reason(uuid) from public, anon;
grant execute on function public.caspian_trip_join_block_reason(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Row-level security
-- ---------------------------------------------------------------------------

alter table public.trips enable row level security;
alter table public.trip_requests enable row level security;
alter table public.trip_members enable row level security;
alter table public.journey_updates enable row level security;
alter table public.trip_ratings enable row level security;

revoke all on public.trips from anon, authenticated;
revoke all on public.trip_requests from anon, authenticated;
revoke all on public.trip_members from anon, authenticated;
revoke all on public.journey_updates from anon, authenticated;
revoke all on public.trip_ratings from anon, authenticated;
revoke all on sequence public.caspian_trip_code_seq from anon, authenticated;

-- trips --------------------------------------------------------------------
-- Signed-in members can browse trips that are open, locked or finished.
-- Live progress (Trip Started / Reached Destination) is visible only to the companions.
drop policy if exists "Members can browse trips" on public.trips;
create policy "Members can browse trips"
  on public.trips for select to authenticated
  using (
    creator_id = auth.uid()
    or public.caspian_is_trip_member(id)
    or (
      status in ('Planning', 'Companions Locked', 'Trip Completed')
      and not public.caspian_blocked_with_me(creator_id)
    )
  );

drop policy if exists "Members create their own trips" on public.trips;
create policy "Members create their own trips"
  on public.trips for insert to authenticated
  with check (creator_id = auth.uid());

drop policy if exists "Creators update their trips" on public.trips;
create policy "Creators update their trips"
  on public.trips for update to authenticated
  using (creator_id = auth.uid())
  with check (creator_id = auth.uid());

drop policy if exists "Creators cancel trips before they start" on public.trips;
create policy "Creators cancel trips before they start"
  on public.trips for delete to authenticated
  using (creator_id = auth.uid() and status in ('Planning', 'Companions Locked'));

grant select, delete on public.trips to authenticated;
grant insert (creator_id, title, destination, origin_city, start_date, end_date, budget_per_person,
  max_companions, gender_preference, verified_only, description) on public.trips to authenticated;
-- status and budget_spent change only through caspian_update_trip_stage().
grant update (title, destination, origin_city, start_date, end_date, budget_per_person,
  max_companions, gender_preference, verified_only, description) on public.trips to authenticated;

-- trip_requests --------------------------------------------------------------
drop policy if exists "Requesters and trip creators read requests" on public.trip_requests;
create policy "Requesters and trip creators read requests"
  on public.trip_requests for select to authenticated
  using (requester_id = auth.uid() or public.caspian_is_trip_creator(trip_id));

drop policy if exists "Eligible members request to join" on public.trip_requests;
create policy "Eligible members request to join"
  on public.trip_requests for insert to authenticated
  with check (
    requester_id = auth.uid()
    and status = 'pending'
    and public.caspian_trip_join_block_reason(trip_id) is null
  );

drop policy if exists "Requesters withdraw pending requests" on public.trip_requests;
create policy "Requesters withdraw pending requests"
  on public.trip_requests for delete to authenticated
  using (requester_id = auth.uid() and status = 'pending');

grant select, delete on public.trip_requests to authenticated;
grant insert (trip_id, requester_id, intro_note) on public.trip_requests to authenticated;
-- Accept / reject only through caspian_respond_to_trip_request().

-- trip_members ---------------------------------------------------------------
drop policy if exists "Companions read the trip roster" on public.trip_members;
create policy "Companions read the trip roster"
  on public.trip_members for select to authenticated
  using (public.caspian_is_trip_member(trip_id));

drop policy if exists "Members leave or creators remove members" on public.trip_members;
create policy "Members leave or creators remove members"
  on public.trip_members for delete to authenticated
  using (
    role = 'member'
    and (user_id = auth.uid() or public.caspian_is_trip_creator(trip_id))
    and exists (
      select 1 from public.trips t
      where t.id = trip_id and t.status <> 'Trip Completed'
    )
  );

grant select, delete on public.trip_members to authenticated;
-- Members are only added by caspian_respond_to_trip_request() and the trip insert trigger.

-- journey_updates ------------------------------------------------------------
drop policy if exists "Companions read journey updates" on public.journey_updates;
create policy "Companions read journey updates"
  on public.journey_updates for select to authenticated
  using (public.caspian_is_trip_member(trip_id));

grant select on public.journey_updates to authenticated;
-- Written only by caspian_update_trip_stage() and the trip insert trigger.

-- trip_ratings ---------------------------------------------------------------
create or replace function public.caspian_can_rate_trip_companion(p_trip_id uuid, p_ratee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and p_ratee_id is not null
    and p_ratee_id <> auth.uid()
    and exists (select 1 from public.trips t where t.id = p_trip_id and t.status = 'Trip Completed')
    and exists (select 1 from public.trip_members m where m.trip_id = p_trip_id and m.user_id = auth.uid())
    and exists (select 1 from public.trip_members m where m.trip_id = p_trip_id and m.user_id = p_ratee_id);
$$;

revoke all on function public.caspian_can_rate_trip_companion(uuid, uuid) from public, anon;
grant execute on function public.caspian_can_rate_trip_companion(uuid, uuid) to authenticated;

drop policy if exists "Raters read their own ratings" on public.trip_ratings;
create policy "Raters read their own ratings"
  on public.trip_ratings for select to authenticated
  using (rater_id = auth.uid());

drop policy if exists "Companions rate each other after a completed trip" on public.trip_ratings;
create policy "Companions rate each other after a completed trip"
  on public.trip_ratings for insert to authenticated
  with check (
    rater_id = auth.uid()
    and public.caspian_can_rate_trip_companion(trip_id, ratee_id)
  );

grant select on public.trip_ratings to authenticated;
grant insert (trip_id, rater_id, ratee_id, score) on public.trip_ratings to authenticated;

-- ---------------------------------------------------------------------------
-- 9. RPCs used by the app
-- ---------------------------------------------------------------------------

-- Accept or reject a join request. Accepting adds the member, creates the trip group
-- chat if needed and adds them to it (see caspian_after_trip_member_insert).
create or replace function public.caspian_respond_to_trip_request(p_request_id uuid, p_accept boolean)
returns public.trip_requests
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  request_row public.trip_requests%rowtype;
  trip_row public.trips%rowtype;
  block_code text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to manage trip requests.' using errcode = '42501';
  end if;

  select * into request_row from public.trip_requests where id = p_request_id for update;
  if not found then
    raise exception 'This request no longer exists.' using errcode = 'P0002';
  end if;

  select * into trip_row from public.trips where id = request_row.trip_id for update;
  if not found or trip_row.creator_id is distinct from auth.uid() then
    raise exception 'Only the trip creator can respond to join requests.' using errcode = '42501';
  end if;

  if request_row.status <> 'pending' then
    raise exception 'This request was already %.', request_row.status using errcode = '22023';
  end if;

  if not coalesce(p_accept, false) then
    update public.trip_requests
    set status = 'rejected', responded_at = now()
    where id = p_request_id
    returning * into request_row;
    return request_row;
  end if;

  block_code := public.caspian_trip_join_block_code(trip_row.id, request_row.requester_id);
  -- The requester's own pending-request limit only applies when they send a request.
  if block_code is not null and block_code <> 'too_many_pending' then
    raise exception '%', case block_code
      when 'full' then 'This trip is already full. Increase max companions or lock the trip.'
      when 'closed' then 'Companions are locked for this trip.'
      when 'started' then 'This trip has already started.'
      when 'already_member' then 'This member is already on the trip.'
      when 'girls_only' then 'This trip is for girls only.'
      when 'boys_only' then 'This trip is for boys only.'
      when 'verified_only' then 'This member is no longer verified, and this trip is for verified members only.'
      else 'This member can no longer join this trip.'
    end using errcode = '22023';
  end if;

  update public.trip_requests
  set status = 'accepted', responded_at = now()
  where id = p_request_id
  returning * into request_row;

  insert into public.trip_members (trip_id, user_id, role)
  values (trip_row.id, request_row.requester_id, 'member')
  on conflict (trip_id, user_id) do nothing;

  return request_row;
end;
$$;

revoke all on function public.caspian_respond_to_trip_request(uuid, boolean) from public, anon;
grant execute on function public.caspian_respond_to_trip_request(uuid, boolean) to authenticated;

-- Move a trip along Planning → Companions Locked → Trip Started → Reached Destination
-- → Trip Completed (forward only; stages may be skipped), or post a milestone note /
-- budget update at the current stage.
create or replace function public.caspian_update_trip_stage(
  p_trip_id uuid,
  p_stage text,
  p_note text default '',
  p_budget_spent integer default null
)
returns public.trips
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  trip_row public.trips%rowtype;
  old_index integer;
  new_index integer;
  clean_note text := left(trim(coalesce(p_note, '')), 500);
begin
  if auth.uid() is null then
    raise exception 'Sign in to update this journey.' using errcode = '42501';
  end if;

  select * into trip_row from public.trips where id = p_trip_id for update;
  if not found or trip_row.creator_id is distinct from auth.uid() then
    raise exception 'Only the trip creator can update the journey.' using errcode = '42501';
  end if;

  old_index := public.caspian_trip_stage_index(trip_row.status);
  new_index := public.caspian_trip_stage_index(p_stage);
  if new_index is null then
    raise exception 'Unknown journey stage: %.', p_stage using errcode = '22023';
  end if;
  if new_index < old_index then
    raise exception 'Journey stages only move forward.' using errcode = '22023';
  end if;
  if p_budget_spent is not null and (p_budget_spent < 0 or p_budget_spent > 100000000) then
    raise exception 'Budget spent must be between ₹0 and ₹10,00,00,000.' using errcode = '22023';
  end if;
  if new_index = old_index
    and clean_note = ''
    and (p_budget_spent is null or p_budget_spent = trip_row.budget_spent) then
    raise exception 'Add a milestone note or a budget update.' using errcode = '22023';
  end if;

  update public.trips
  set status = p_stage,
      budget_spent = coalesce(p_budget_spent, budget_spent)
  where id = p_trip_id
  returning * into trip_row;

  -- Leaving Planning closes the trip to new companions.
  if old_index = 1 and new_index > 1 then
    update public.trip_requests
    set status = 'rejected', responded_at = now()
    where trip_id = p_trip_id and status = 'pending';
  end if;

  insert into public.journey_updates (trip_id, updated_by, stage, note, budget_spent_snapshot)
  values (p_trip_id, auth.uid(), p_stage, clean_note, trip_row.budget_spent);

  return trip_row;
end;
$$;

revoke all on function public.caspian_update_trip_stage(uuid, text, text, integer) from public, anon;
grant execute on function public.caspian_update_trip_stage(uuid, text, text, integer) to authenticated;

-- Public trust signals for trip cards and profiles: trips joined, trips completed,
-- and the average companion rating (individual ratings stay private).
create or replace function public.caspian_traveller_stats(p_user_ids uuid[])
returns table (user_id uuid, trips_count integer, completed_trips integer, average_rating numeric, ratings_count integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with ids as (
    select distinct requested.id
    from unnest(coalesce(p_user_ids[1:200], '{}'::uuid[])) as requested(id)
    where auth.uid() is not null
  )
  select
    ids.id,
    (select count(*)::integer from public.trip_members m where m.user_id = ids.id),
    (select count(*)::integer
       from public.trip_members m
       join public.trips t on t.id = m.trip_id
      where m.user_id = ids.id and t.status = 'Trip Completed'),
    (select round(avg(r.score)::numeric, 1) from public.trip_ratings r where r.ratee_id = ids.id),
    (select count(*)::integer from public.trip_ratings r where r.ratee_id = ids.id)
  from ids;
$$;

revoke all on function public.caspian_traveller_stats(uuid[]) from public, anon;
grant execute on function public.caspian_traveller_stats(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Realtime (row-level security still applies to every subscriber)
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_requests'
    ) then
      alter publication supabase_realtime add table public.trip_requests;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'journey_updates'
    ) then
      alter publication supabase_realtime add table public.journey_updates;
    end if;
  end if;
end
$$;
