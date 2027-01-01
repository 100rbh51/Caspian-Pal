-- Open trips on the caspianpal.me home page, for visitors who aren't signed in.
-- Applied to the live project on 2027-01-01.
--
-- The trips table stays closed to signed-out visitors. caspian_public_open_trips() returns at most
-- six upcoming trips with only: the trip code (for its link), title, start city, place, dates,
-- price per person, seats, cover photo, the host's first name and Verified badge.
--   * Verified hosts with an active account, trips still Planning, starting today or later (India
--     time), with a seat left.
--   * Never Girls Only or trusted-only trips: those are seen by people outside the app only if
--     someone on the trip shares the link.
--   * Text that looks like a phone number, an email address or a web link is left out.
-- A listed trip's /t/<code> preview opens without being shared first.
create or replace function public.caspian_trip_is_listed(t public.trips, p public.profiles)
returns boolean language sql stable set search_path = public, pg_temp as $$
  select t.status = 'Planning'
     and coalesce(p.is_verified, false)
     and p.account_status = 'active'
     and coalesce(t.gender_preference, 'Anyone') <> 'Girls Only'
     and not coalesce(t.trusted_only, false)
     and t.start_date >= public.caspian_today()
     and coalesce(t.max_companions, 0) - coalesce(t.companions_count, 0) > 0
     and t.destination !~* '[0-9]{5}|@|https?:|www\.';
$$;
revoke all on function public.caspian_trip_is_listed(public.trips, public.profiles) from public, anon, authenticated;

create or replace function public.caspian_public_open_trips()
returns table (
  trip_code text, title text, origin text, destination text, start_date date, end_date date,
  budget_per_person integer, seats_total integer, seats_filled integer, cover_photo text,
  host_first_name text, host_verified boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.trip_code,
         case when t.title ~* '[0-9]{7}|[0-9]{5}[ -][0-9]{5}|@|https?:|www\.' then null else btrim(t.title) end,
         case when coalesce(btrim(t.origin_city), '') = '' or t.origin_city ~* '[0-9]{5}|@|https?:|www\.' then null
              else btrim(t.origin_city) end,
         btrim(t.destination), t.start_date, t.end_date,
         case when coalesce(t.budget_per_person, 0) > 0 then t.budget_per_person end,
         t.max_companions, t.companions_count, t.cover_url,
         case when coalesce(btrim(p.full_name), '') = '' or p.full_name ~* '[0-9]{5}|@|https?:|www\.' then null
              else left(split_part(btrim(regexp_replace(p.full_name, '\s+', ' ', 'g')), ' ', 1), 30) end,
         true
    from public.trips t
    join public.profiles p on p.id = t.creator_id
   where public.caspian_trip_is_listed(t, p)
     and (auth.uid() is null or not public.caspian_blocked_with_me(t.creator_id))
   order by t.start_date, t.created_at
   limit 6;
$$;
revoke all on function public.caspian_public_open_trips() from public;
grant execute on function public.caspian_public_open_trips() to anon, authenticated;

create or replace function public.get_shared_trip_preview(p_trip_code text)
returns table (
  trip_code text,
  title text,
  origin text,
  destination text,
  start_date date,
  end_date date,
  budget_per_person integer,
  seats_left integer,
  cover_photo text,
  host_first_name text,
  host_verified boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.trip_code,
         case when t.title ~* '[0-9]{7}|[0-9]{5}[ -][0-9]{5}|@|https?:|www\.' then null else btrim(t.title) end,
         case
           when coalesce(btrim(t.origin_city), '') = '' then null
           when t.origin_city ~* '[0-9]{5}|@|https?:|www\.' then null
           else btrim(t.origin_city)
         end,
         btrim(t.destination),
         t.start_date,
         t.end_date,
         case when coalesce(t.budget_per_person, 0) > 0 then t.budget_per_person else null end,
         greatest(coalesce(t.max_companions, 0) - coalesce(t.companions_count, 0), 0),
         t.cover_url,
         case
           when coalesce(btrim(p.full_name), '') = '' or p.full_name ~* '[0-9]{5}|@|https?:|www\.' then null
           else left(split_part(btrim(regexp_replace(p.full_name, '\s+', ' ', 'g')), ' ', 1), 30)
         end,
         coalesce(p.is_verified, false)
    from public.trips t
    join public.profiles p on p.id = t.creator_id
   where t.trip_code = upper(btrim(coalesce(p_trip_code, '')))
     and (exists (select 1 from public.trip_shares s where s.trip_id = t.id) or public.caspian_trip_is_listed(t, p))
     and t.status = 'Planning'
     and coalesce(t.end_date, t.start_date) >= public.caspian_today()
     and p.account_status = 'active'
     and t.destination !~* '[0-9]{5}|@|https?:|www\.'
     and (auth.uid() is null or not public.caspian_blocked_with_me(t.creator_id));
$$;

revoke all on function public.get_shared_trip_preview(text) from public;
grant execute on function public.get_shared_trip_preview(text) to anon, authenticated;

notify pgrst, 'reload schema';
