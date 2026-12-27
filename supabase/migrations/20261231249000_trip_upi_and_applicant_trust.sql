-- UPI IDs for settling trip expenses, and the facts a host sees about a join request.
-- Money never passes through Caspian Pal: the app only opens a upi:// link on the payer's phone.

-- One optional UPI ID per member. No direct table access: only the functions below read it.
create table if not exists public.caspian_upi_ids (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  upi_id text not null,
  updated_at timestamptz not null default now(),
  constraint caspian_upi_ids_format check (upi_id ~ '^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,63}$')
);

alter table public.caspian_upi_ids enable row level security;
revoke all on public.caspian_upi_ids from public, anon, authenticated;

-- Saves the caller's UPI ID; an empty value removes it. Returns what is now stored.
create or replace function public.caspian_set_upi_id(p_upi_id text)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_id text := lower(btrim(coalesce(p_upi_id, '')));
begin
  if v_uid is null then
    raise exception 'Sign in to save a UPI ID.' using errcode = '42501';
  end if;
  if v_id = '' then
    delete from public.caspian_upi_ids where user_id = v_uid;
    return '';
  end if;
  if v_id !~ '^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,63}$' then
    raise exception 'Enter a UPI ID like name@bank.' using errcode = '22023';
  end if;
  insert into public.caspian_upi_ids (user_id, upi_id)
  values (v_uid, v_id)
  on conflict (user_id) do update set upi_id = excluded.upi_id, updated_at = now();
  return v_id;
end;
$$;

create or replace function public.caspian_my_upi_id()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select u.upi_id from public.caspian_upi_ids u where u.user_id = auth.uid()), '');
$$;

-- The UPI ID of someone the caller still owes on this trip, or '' (none saved, or nothing owed).
create or replace function public.caspian_trip_payee_upi(p_trip_id uuid, p_payee uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select u.upi_id
    from public.caspian_upi_ids u
    where u.user_id = p_payee
      and exists (select 1 from public.trip_members m where m.trip_id = p_trip_id and m.user_id = auth.uid())
      and exists (select 1 from public.trip_members m where m.trip_id = p_trip_id and m.user_id = p_payee)
      and exists (
        select 1
        from public.trip_expense_shares s
        join public.trip_expenses e on e.id = s.expense_id
        where e.trip_id = p_trip_id and e.paid_by = p_payee and s.user_id = auth.uid()
          and s.user_id <> p_payee and not s.is_settled and s.share_amount > 0
      )
  ), '');
$$;

-- What a host sees before answering a pending request on their own trip: counted facts only.
-- "Mutual companions" are people who finished a trip with the host and also one with the applicant.
create or replace function public.caspian_applicant_trust(p_request_id uuid)
returns table (
  id_verified boolean,
  completed_trips integer,
  average_rating numeric,
  ratings_count integer,
  mutual_count integer,
  mutual_names text[]
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_applicant uuid;
begin
  select r.requester_id into v_applicant
  from public.trip_requests r
  join public.trips t on t.id = r.trip_id
  where r.id = p_request_id and r.status = 'pending' and t.creator_id = v_uid;
  if v_uid is null or v_applicant is null then
    raise exception 'Only the host can see this request.' using errcode = '42501';
  end if;

  return query
  with done as (
    select m.trip_id, m.user_id
    from public.trip_members m
    join public.trips t on t.id = m.trip_id
    where t.status = 'Trip Completed'
  ),
  mine as (
    select distinct other.user_id
    from done me join done other on other.trip_id = me.trip_id
    where me.user_id = v_uid and other.user_id not in (v_uid, v_applicant)
  ),
  theirs as (
    select distinct other.user_id
    from done me join done other on other.trip_id = me.trip_id
    where me.user_id = v_applicant and other.user_id not in (v_uid, v_applicant)
  ),
  mutual as (
    select p.username
    from mine
    join theirs using (user_id)
    join public.profiles p on p.id = mine.user_id
    where coalesce(p.account_status, 'active') = 'active'
      and not public.caspian_blocked_with_me(p.id)
  )
  select
    coalesce((select p.is_verified from public.profiles p where p.id = v_applicant), false),
    (select count(*)::integer from done where done.user_id = v_applicant),
    (select round(avg(g.score)::numeric, 1) from public.trip_ratings g where g.ratee_id = v_applicant),
    (select count(*)::integer from public.trip_ratings g where g.ratee_id = v_applicant),
    (select count(*)::integer from mutual),
    coalesce((select array_agg(x.username) from (select username from mutual order by username limit 3) x), '{}'::text[]);
end;
$$;

revoke all on function public.caspian_set_upi_id(text) from public, anon;
revoke all on function public.caspian_my_upi_id() from public, anon;
revoke all on function public.caspian_trip_payee_upi(uuid, uuid) from public, anon;
revoke all on function public.caspian_applicant_trust(uuid) from public, anon;
grant execute on function public.caspian_set_upi_id(text) to authenticated;
grant execute on function public.caspian_my_upi_id() to authenticated;
grant execute on function public.caspian_trip_payee_upi(uuid, uuid) to authenticated;
grant execute on function public.caspian_applicant_trust(uuid) to authenticated;

notify pgrst, 'reload schema';
