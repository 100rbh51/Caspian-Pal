-- Live location sharing between trip companions, for Caspian Pal.
--
-- * trip_live_locations holds at most one row per traveller per trip: their last shared point,
--   its accuracy in metres, whether they are sharing now, and when it was sent (set by the
--   database, so nobody can fake how fresh a point is).
-- * Only the trip's companions (accepted members and the host) can read the rows, and only while
--   the trip is not finished. Strangers never can. Travellers write only their own row, and only
--   while they are on the trip.
-- * Stopping keeps the row but clears the point (is_sharing false, no coordinates). That is why
--   lat and lng may be empty: a stopped row keeps no location at all. Clearing by update rather
--   than delete also keeps the change private, because live updates for deleted rows cannot be
--   checked against these rules and would reach every subscriber.
-- * The point is cleared for everyone when the trip is marked Trip Completed, and for a traveller
--   when they leave (or are removed from) the trip. A cancelled trip is deleted, and its rows go
--   with it.
-- * upsert_trip_live_location and stop_trip_live_location are what the app calls. The upsert
--   checks the point and the traveller's place on the trip, and skips a write that comes less
--   than 4 seconds after the last one, so a noisy GPS cannot flood companions' maps.
-- * The table is added to the supabase_realtime publication so companions' pins move without
--   polling.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------

create table if not exists public.trip_live_locations (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  lat double precision,
  lng double precision,
  accuracy double precision,
  is_sharing boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (trip_id, user_id),
  constraint trip_live_locations_point_valid check (
    (is_sharing and lat is not null and lng is not null
      and lat between -90 and 90 and lng between -180 and 180)
    or (not is_sharing and lat is null and lng is null and accuracy is null)
  ),
  constraint trip_live_locations_accuracy_range check (accuracy is null or accuracy between 0 and 100000)
);

create index if not exists trip_live_locations_user_sharing_idx
  on public.trip_live_locations (user_id) where is_sharing;

-- The time is always the database's own.
create or replace function public.caspian_touch_trip_live_location()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists caspian_touch_trip_live_location on public.trip_live_locations;
create trigger caspian_touch_trip_live_location
  before insert or update on public.trip_live_locations
  for each row execute function public.caspian_touch_trip_live_location();

-- ---------------------------------------------------------------------------
-- 2. Who may see and share
-- ---------------------------------------------------------------------------

-- True when the signed-in traveller is on this trip (host or accepted member) and the trip is not
-- finished. Security definer so it can read the roster and the trip whatever their own rules say.
create or replace function public.caspian_trip_live_allowed(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.trips t
    where t.id = p_trip_id
      and t.status <> 'Trip Completed'
      and (
        t.creator_id = auth.uid()
        or exists (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = auth.uid())
      )
  );
$$;

alter table public.trip_live_locations enable row level security;

drop policy if exists "Trip companions see live locations" on public.trip_live_locations;
create policy "Trip companions see live locations"
  on public.trip_live_locations for select to authenticated
  using (public.caspian_trip_live_allowed(trip_id));

drop policy if exists "Travellers add their own live location" on public.trip_live_locations;
create policy "Travellers add their own live location"
  on public.trip_live_locations for insert to authenticated
  with check (user_id = auth.uid() and public.caspian_trip_live_allowed(trip_id));

drop policy if exists "Travellers change their own live location" on public.trip_live_locations;
create policy "Travellers change their own live location"
  on public.trip_live_locations for update to authenticated
  using (user_id = auth.uid() and public.caspian_trip_live_allowed(trip_id))
  with check (user_id = auth.uid() and public.caspian_trip_live_allowed(trip_id));

drop policy if exists "Travellers remove their own live location" on public.trip_live_locations;
create policy "Travellers remove their own live location"
  on public.trip_live_locations for delete to authenticated
  using (user_id = auth.uid() and public.caspian_trip_live_allowed(trip_id));

revoke all on public.trip_live_locations from anon, authenticated;
grant select, delete on public.trip_live_locations to authenticated;
grant insert (trip_id, user_id, lat, lng, accuracy, is_sharing) on public.trip_live_locations to authenticated;
grant update (lat, lng, accuracy, is_sharing) on public.trip_live_locations to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Sharing and stopping
-- ---------------------------------------------------------------------------

create or replace function public.upsert_trip_live_location(
  p_trip_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision default null
)
returns public.trip_live_locations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
  v_accuracy double precision;
  v_row public.trip_live_locations;
begin
  if v_uid is null then
    raise exception 'Sign in to share your location.' using errcode = '42501';
  end if;
  -- NaN and infinity fall outside these ranges too.
  if p_trip_id is null or p_lat is null or p_lng is null
    or not (p_lat between -90 and 90) or not (p_lng between -180 and 180) then
    raise exception 'That location could not be read. Try again.' using errcode = '22023';
  end if;
  v_accuracy := case when p_accuracy between 0 and 100000 then round(p_accuracy::numeric, 1)::double precision end;

  select t.status into v_status
  from public.trips t
  where t.id = p_trip_id
    and (t.creator_id = v_uid
      or exists (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = v_uid));
  if not found then
    -- The same answer whether the trip exists or not, so strangers learn nothing.
    raise exception 'Only companions on this trip can share their location here.' using errcode = '42501';
  end if;
  if v_status = 'Trip Completed' then
    raise exception 'This trip has finished, so live location is off.' using errcode = '22023';
  end if;

  select * into v_row from public.trip_live_locations
  where trip_id = p_trip_id and user_id = v_uid
  for update;
  if found and v_row.is_sharing and v_row.updated_at > now() - interval '4 seconds' then
    return v_row;
  end if;

  insert into public.trip_live_locations as l (trip_id, user_id, lat, lng, accuracy, is_sharing)
  values (p_trip_id, v_uid, p_lat, p_lng, v_accuracy, true)
  on conflict (trip_id, user_id) do update
    set lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy, is_sharing = true
  returning l.* into v_row;
  return v_row;
end;
$$;

-- Clears the point and stops sharing. Works even after leaving the trip, so a traveller can always
-- take their location back. Returns true when something was shared before.
create or replace function public.stop_trip_live_location(p_trip_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Sign in to change location sharing.' using errcode = '42501';
  end if;
  update public.trip_live_locations
  set is_sharing = false, lat = null, lng = null, accuracy = null
  where trip_id = p_trip_id and user_id = v_uid and is_sharing;
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Clearing when a trip ends or a traveller leaves
-- ---------------------------------------------------------------------------

create or replace function public.caspian_clear_live_locations_on_trip_end()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.trip_live_locations
  set is_sharing = false, lat = null, lng = null, accuracy = null
  where trip_id = new.id and is_sharing;
  return null;
end;
$$;

drop trigger if exists caspian_clear_live_locations_on_trip_end on public.trips;
create trigger caspian_clear_live_locations_on_trip_end
  after update of status on public.trips
  for each row
  when (new.status = 'Trip Completed' and old.status is distinct from new.status)
  execute function public.caspian_clear_live_locations_on_trip_end();

create or replace function public.caspian_clear_live_location_on_leave()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.trip_live_locations
  set is_sharing = false, lat = null, lng = null, accuracy = null
  where trip_id = old.trip_id and user_id = old.user_id and is_sharing;
  return null;
end;
$$;

drop trigger if exists caspian_clear_live_location_on_leave on public.trip_members;
create trigger caspian_clear_live_location_on_leave
  after delete on public.trip_members
  for each row execute function public.caspian_clear_live_location_on_leave();

-- ---------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------

revoke all on function public.caspian_touch_trip_live_location() from public, anon, authenticated;
revoke all on function public.caspian_clear_live_locations_on_trip_end() from public, anon, authenticated;
revoke all on function public.caspian_clear_live_location_on_leave() from public, anon, authenticated;
revoke all on function public.caspian_trip_live_allowed(uuid) from public, anon;
revoke all on function public.upsert_trip_live_location(uuid, double precision, double precision, double precision) from public, anon;
revoke all on function public.stop_trip_live_location(uuid) from public, anon;
grant execute on function public.caspian_trip_live_allowed(uuid) to authenticated;
grant execute on function public.upsert_trip_live_location(uuid, double precision, double precision, double precision) to authenticated;
grant execute on function public.stop_trip_live_location(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Live updates
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_live_locations'
    ) then
    alter publication supabase_realtime add table public.trip_live_locations;
  end if;
end;
$$;

notify pgrst, 'reload schema';
