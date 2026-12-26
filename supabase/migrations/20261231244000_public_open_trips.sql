-- Open trips on the caspianpal.me home page, for visitors who aren't signed in.
--
-- trips can be read by signed-in members only. caspian_public_open_trips() returns a short list of
-- upcoming open trips with nothing that names the host: the place, the starting city, the dates,
-- seats left, the price per person, who can join and whether the host has a verified ID. The
-- Privacy Policy ("Who can see what") says open trips can appear on the website this way.
--   * Open trips only: still Planning, starting today or later (India time), with a seat left.
--   * Hosts with an active account only, like the "Hidden accounts: trips" policy: trips by
--     deactivated accounts and accounts waiting to be deleted never show. A signed-in caller
--     also never sees trips by someone they blocked or who blocked them.
--   * Never the host's name, username, photo or id, and never the trip's id, code, title,
--     description, chat, costs or members. Hosts write titles themselves and can put names in
--     them, so the page shows the place. A place or city that looks like a phone number, an email
--     address or a web link is left out.
--   * At most 6 trips, soonest first. total_open counts every trip that matches.
-- Read only, and safe to run more than once.

create or replace function public.caspian_public_open_trips()
returns table (
  destination text,
  origin_city text,
  start_date date,
  end_date date,
  seats_left integer,
  budget_per_person integer,
  gender_preference text,
  host_verified boolean,
  total_open integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select btrim(t.destination),
         case
           when coalesce(btrim(t.origin_city), '') = '' then null
           when t.origin_city ~* '[0-9]{5}|@|https?:|www\.' then null
           else btrim(t.origin_city)
         end,
         t.start_date,
         t.end_date,
         (coalesce(t.max_companions, 0) - coalesce(t.companions_count, 0))::integer,
         case when coalesce(t.budget_per_person, 0) > 0 then t.budget_per_person else null end,
         coalesce(t.gender_preference, 'Anyone'),
         coalesce(p.is_verified, false),
         (count(*) over ())::integer
    from public.trips t
    join public.profiles p on p.id = t.creator_id
   where t.status = 'Planning'
     and t.start_date >= public.caspian_today()
     and coalesce(t.end_date, t.start_date) >= t.start_date
     and coalesce(t.max_companions, 0) - coalesce(t.companions_count, 0) > 0
     and p.account_status = 'active'
     and length(btrim(coalesce(t.destination, ''))) between 2 and 80
     and t.destination !~* '[0-9]{5}|@|https?:|www\.'
     and (auth.uid() is null or not public.caspian_blocked_with_me(t.creator_id))
   order by t.start_date, t.created_at
   limit 6;
$$;

revoke all on function public.caspian_public_open_trips() from public;
grant execute on function public.caspian_public_open_trips() to anon, authenticated;
