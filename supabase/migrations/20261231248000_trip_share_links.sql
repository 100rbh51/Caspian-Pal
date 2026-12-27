-- Shareable trip links: caspianpal.me/t/<trip code>.
--
-- Trip codes run in order (CP-TRIP-0001, 0002, ...), so a code on its own must not open a preview:
-- anyone could step through every trip. A trip gets a public preview only after its host or one of
-- its companions shares it (caspian_share_trip), recorded here. The preview returns the trip's
-- public facts and the host's first name and verified badge, never a member, message or id.

create table if not exists public.trip_shares (
  trip_id uuid primary key references public.trips(id) on delete cascade,
  shared_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Only the two functions below read or write it.
alter table public.trip_shares enable row level security;
revoke all on public.trip_shares from public, anon, authenticated;

create or replace function public.caspian_share_trip(p_trip_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to share a trip.' using errcode = '42501';
  end if;
  select * into v_trip from public.trips t where t.id = p_trip_id;
  if v_trip.id is null then
    raise exception 'This trip is no longer available.' using errcode = '22023';
  end if;
  if v_trip.creator_id <> v_uid and not exists (
    select 1 from public.trip_members m where m.trip_id = v_trip.id and m.user_id = v_uid
  ) then
    raise exception 'Only the host and companions can share this trip.' using errcode = '42501';
  end if;
  if v_trip.status <> 'Planning' then
    raise exception 'This trip is no longer taking companions.' using errcode = '22023';
  end if;
  insert into public.trip_shares (trip_id, shared_by) values (v_trip.id, v_uid)
  on conflict (trip_id) do nothing;
  return v_trip.trip_code;
end;
$$;

revoke all on function public.caspian_share_trip(uuid) from public, anon;
grant execute on function public.caspian_share_trip(uuid) to authenticated;

-- One shared, open, upcoming trip by its code, or no row. Text the host typed is left out when it
-- looks like a phone number, an email address or a link.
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
    join public.trip_shares s on s.trip_id = t.id
    join public.profiles p on p.id = t.creator_id
   where t.trip_code = upper(btrim(coalesce(p_trip_code, '')))
     and t.status = 'Planning'
     and coalesce(t.end_date, t.start_date) >= public.caspian_today()
     and p.account_status = 'active'
     and t.destination !~* '[0-9]{5}|@|https?:|www\.'
     and (auth.uid() is null or not public.caspian_blocked_with_me(t.creator_id));
$$;

revoke all on function public.get_shared_trip_preview(text) from public;
grant execute on function public.get_shared_trip_preview(text) to anon, authenticated;

notify pgrst, 'reload schema';
