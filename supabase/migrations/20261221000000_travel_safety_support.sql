-- Caspian Pal: saved trips, safety & trust, support, and travel privacy settings.
--
-- Adds (all additive, safe to re-run):
--   * saved_trips            - members bookmark trips ("Saved Trips & Reels")
--   * user_reports           - report a traveller or a trip; members see their own report history
--   * verification_requests  - free safety verification requests (approved by the team)
--   * support_messages       - in-app "Contact Us" queries and feedback
--   * user_safety_settings   - owner-only emergency contact, safety check-in, location sharing
-- Updates:
--   * Join-request eligibility honours the host's "Who can send trip join requests" setting
--     (profiles.privacy_settings ->> 'trip_requests_from' = 'verified').
--   * Traveller stats are hidden for members who made their trips private
--     (profiles.privacy_settings ->> 'trips_private' = 'true').
--
-- Requires 20261220000000_trips_and_tracker.sql.

-- ---------------------------------------------------------------------------
-- 1. Saved trips
-- ---------------------------------------------------------------------------
create table if not exists public.saved_trips (
  user_id uuid not null references public.profiles(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, trip_id)
);

create index if not exists saved_trips_user_created_idx on public.saved_trips (user_id, created_at desc);

alter table public.saved_trips enable row level security;

drop policy if exists "Members see their saved trips" on public.saved_trips;
create policy "Members see their saved trips"
  on public.saved_trips for select to authenticated
  using (user_id = auth.uid());

-- The trips subquery runs with the member's own row-level security, so only
-- trips they can currently see can be saved.
drop policy if exists "Members save visible trips" on public.saved_trips;
create policy "Members save visible trips"
  on public.saved_trips for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.trips t where t.id = trip_id)
  );

drop policy if exists "Members unsave trips" on public.saved_trips;
create policy "Members unsave trips"
  on public.saved_trips for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.saved_trips from anon, authenticated;
grant select, delete on public.saved_trips to authenticated;
grant insert (user_id, trip_id) on public.saved_trips to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Reports (traveller or trip) and report history
-- ---------------------------------------------------------------------------
create table if not exists public.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_user_id uuid references public.profiles(id) on delete set null,
  trip_id uuid references public.trips(id) on delete set null,
  reason text not null,
  details text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint user_reports_reason_valid check (reason in (
    'Fake profile', 'Harassment or abuse', 'Unsafe behaviour', 'Scam or fraud',
    'Inappropriate content', 'Misleading trip', 'Other'
  )),
  constraint user_reports_details_length check (char_length(details) <= 1000),
  constraint user_reports_status_valid check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  constraint user_reports_not_self check (reported_user_id is distinct from reporter_id)
);

create index if not exists user_reports_reporter_created_idx on public.user_reports (reporter_id, created_at desc);

-- A report must point at someone or something when it is filed. (The target can later
-- become NULL if that account or trip is deleted, so this is checked on insert only.)
create or replace function public.caspian_prepare_user_report()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recent_count integer;
begin
  new.details := btrim(coalesce(new.details, ''));
  new.status := 'open';
  new.created_at := now();
  new.reviewed_at := null;

  if new.reported_user_id is null and new.trip_id is null then
    raise exception 'Choose a traveller or a trip to report.' using errcode = '22023';
  end if;

  select count(*) into recent_count
  from public.user_reports
  where reporter_id = new.reporter_id and created_at > now() - interval '24 hours';
  if recent_count >= 20 then
    raise exception 'You have sent a lot of reports today. Contact us if something urgent is happening.' using errcode = '22023';
  end if;

  return new;
end;
$$;

drop trigger if exists caspian_prepare_user_report on public.user_reports;
create trigger caspian_prepare_user_report
  before insert on public.user_reports
  for each row execute function public.caspian_prepare_user_report();

alter table public.user_reports enable row level security;

drop policy if exists "Members see their own reports" on public.user_reports;
create policy "Members see their own reports"
  on public.user_reports for select to authenticated
  using (reporter_id = auth.uid());

drop policy if exists "Members file reports" on public.user_reports;
create policy "Members file reports"
  on public.user_reports for insert to authenticated
  with check (reporter_id = auth.uid());

revoke all on public.user_reports from anon, authenticated;
grant select on public.user_reports to authenticated;
grant insert (reporter_id, reported_user_id, trip_id, reason, details) on public.user_reports to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Free safety verification requests
--    The team reviews requests with the service role; approving one marks the
--    profile verified:
--      update public.verification_requests
--      set status = 'approved' where id = '<request id>';
-- ---------------------------------------------------------------------------
create table if not exists public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  note text not null default '',
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint verification_requests_note_length check (char_length(note) <= 300),
  constraint verification_requests_status_valid check (status in ('pending', 'approved', 'rejected'))
);

create unique index if not exists verification_requests_one_pending_idx
  on public.verification_requests (user_id) where status = 'pending';
create index if not exists verification_requests_user_created_idx
  on public.verification_requests (user_id, created_at desc);

create or replace function public.caspian_prepare_verification_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.note := btrim(coalesce(new.note, ''));
  new.status := 'pending';
  new.created_at := now();
  new.reviewed_at := null;
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.is_verified) then
    raise exception 'Your profile is already verified.' using errcode = '22023';
  end if;
  if exists (select 1 from public.verification_requests v where v.user_id = new.user_id and v.status = 'pending') then
    raise exception 'Your verification request is already being reviewed.' using errcode = '23505';
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_prepare_verification_request on public.verification_requests;
create trigger caspian_prepare_verification_request
  before insert on public.verification_requests
  for each row execute function public.caspian_prepare_verification_request();

-- Approving a request (service role / SQL editor) verifies the profile.
create or replace function public.caspian_apply_verification_decision()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status then
    new.reviewed_at := coalesce(new.reviewed_at, now());
    if new.status = 'approved' then
      update public.profiles set is_verified = true where id = new.user_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_apply_verification_decision on public.verification_requests;
create trigger caspian_apply_verification_decision
  before update on public.verification_requests
  for each row execute function public.caspian_apply_verification_decision();

alter table public.verification_requests enable row level security;

drop policy if exists "Members see their verification requests" on public.verification_requests;
create policy "Members see their verification requests"
  on public.verification_requests for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members request verification" on public.verification_requests;
create policy "Members request verification"
  on public.verification_requests for insert to authenticated
  with check (user_id = auth.uid());

revoke all on public.verification_requests from anon, authenticated;
grant select on public.verification_requests to authenticated;
grant insert (user_id, note) on public.verification_requests to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Contact Us / feedback messages
-- ---------------------------------------------------------------------------
create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null default 'Other',
  message text not null,
  status text not null default 'new',
  created_at timestamptz not null default now(),
  constraint support_messages_category_valid check (category in (
    'Trip guidance', 'Safety concern', 'Bug or problem', 'Feedback', 'Other'
  )),
  constraint support_messages_message_length check (char_length(message) between 5 and 2000),
  constraint support_messages_status_valid check (status in ('new', 'in_progress', 'resolved'))
);

create index if not exists support_messages_user_created_idx on public.support_messages (user_id, created_at desc);

create or replace function public.caspian_prepare_support_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recent_count integer;
begin
  new.message := btrim(coalesce(new.message, ''));
  new.status := 'new';
  new.created_at := now();
  select count(*) into recent_count
  from public.support_messages
  where user_id = new.user_id and created_at > now() - interval '24 hours';
  if recent_count >= 10 then
    raise exception 'You have sent 10 messages today. If it is urgent, call us or use Chat with us.' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_prepare_support_message on public.support_messages;
create trigger caspian_prepare_support_message
  before insert on public.support_messages
  for each row execute function public.caspian_prepare_support_message();

alter table public.support_messages enable row level security;

drop policy if exists "Members see their support messages" on public.support_messages;
create policy "Members see their support messages"
  on public.support_messages for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members send support messages" on public.support_messages;
create policy "Members send support messages"
  on public.support_messages for insert to authenticated
  with check (user_id = auth.uid());

revoke all on public.support_messages from anon, authenticated;
grant select on public.support_messages to authenticated;
grant insert (user_id, category, message) on public.support_messages to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Owner-only safety settings
--    Kept out of profiles because profile rows are readable by other members.
-- ---------------------------------------------------------------------------
create table if not exists public.user_safety_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  emergency_contact_name text not null default '',
  emergency_contact_phone text not null default '',
  safety_checkin boolean not null default false,
  location_sharing boolean not null default false,
  last_checkin_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint user_safety_settings_name_length check (char_length(emergency_contact_name) <= 60),
  constraint user_safety_settings_phone_format check (
    emergency_contact_phone = '' or emergency_contact_phone ~ '^\+?[0-9]{8,15}$'
  )
);

create or replace function public.caspian_touch_safety_settings()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.emergency_contact_name := btrim(coalesce(new.emergency_contact_name, ''));
  new.emergency_contact_phone := regexp_replace(coalesce(new.emergency_contact_phone, ''), '[\s()-]', '', 'g');
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists caspian_touch_safety_settings on public.user_safety_settings;
create trigger caspian_touch_safety_settings
  before insert or update on public.user_safety_settings
  for each row execute function public.caspian_touch_safety_settings();

alter table public.user_safety_settings enable row level security;

drop policy if exists "Members read their safety settings" on public.user_safety_settings;
create policy "Members read their safety settings"
  on public.user_safety_settings for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members create their safety settings" on public.user_safety_settings;
create policy "Members create their safety settings"
  on public.user_safety_settings for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Members update their safety settings" on public.user_safety_settings;
create policy "Members update their safety settings"
  on public.user_safety_settings for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.user_safety_settings from anon, authenticated;
grant select on public.user_safety_settings to authenticated;
grant insert (user_id, emergency_contact_name, emergency_contact_phone, safety_checkin, location_sharing, last_checkin_at)
  on public.user_safety_settings to authenticated;
grant update (emergency_contact_name, emergency_contact_phone, safety_checkin, location_sharing, last_checkin_at)
  on public.user_safety_settings to authenticated;

-- ---------------------------------------------------------------------------
-- 6. "Who can send trip join requests": Everyone / Verified only
-- ---------------------------------------------------------------------------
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
  if not profile_row.is_verified and exists (
    select 1 from public.profiles host
    where host.id = trip_row.creator_id
      and coalesce(host.privacy_settings ->> 'trip_requests_from', 'everyone') = 'verified'
  ) then
    return 'host_verified_only';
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
    when block.code = 'host_verified_only' then 'This host only accepts join requests from verified members. Request free verification in Settings → Safety & Trust.'
    when block.code = 'too_many_pending' then 'You have 20 pending trip requests. Wait for replies or withdraw some first.'
    else 'You cannot request to join this trip.'
  end
  from (select public.caspian_trip_join_block_code(p_trip_id, auth.uid()) as code) as block;
$$;

revoke all on function public.caspian_trip_join_block_reason(uuid) from public, anon;
grant execute on function public.caspian_trip_join_block_reason(uuid) to authenticated;

-- The host's own "verified only" setting decides who may *send* requests; it does not
-- stop the host from accepting a request that was already sent.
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
  if block_code is not null and block_code not in ('too_many_pending', 'host_verified_only') then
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

-- ---------------------------------------------------------------------------
-- 7. Private trips: hide trip stats from everyone except the member
-- ---------------------------------------------------------------------------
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
    join public.profiles p on p.id = requested.id
    where auth.uid() is not null
      and (
        requested.id = auth.uid()
        or coalesce(p.privacy_settings ->> 'trips_private', 'false') <> 'true'
      )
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
