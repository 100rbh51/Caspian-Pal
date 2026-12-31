-- Host details and co-travellers: one account can bring others on its own trip.
-- trips.party_size (the host plus co-travellers) is public so every equal share stays right.
-- Names and the contact number live in a table no client reads directly: the RPCs below show them
-- only to the host and to accepted members.

alter table public.trips add column if not exists party_size smallint not null default 1;
alter table public.trips drop constraint if exists trips_party_size_range;
alter table public.trips add constraint trips_party_size_range check (party_size between 1 and 6);

create table if not exists public.trip_host_party (
  trip_id uuid primary key references public.trips(id) on delete cascade,
  host_name text not null,
  phone text,
  co_travellers jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.trip_host_party enable row level security;
revoke all on public.trip_host_party from public, anon, authenticated;

create or replace function public.caspian_set_trip_party(p_trip_id uuid, p_host_name text, p_phone text, p_co_travellers jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips%rowtype;
  v_name text := btrim(regexp_replace(coalesce(p_host_name, ''), '\s+', ' ', 'g'));
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  v_list jsonb := coalesce(p_co_travellers, '[]'::jsonb);
  v_item jsonb;
  v_clean jsonb := '[]'::jsonb;
begin
  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found or auth.uid() is null or v_trip.creator_id <> auth.uid() then
    raise exception 'Only the host can change these details.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 80 then
    raise exception 'Enter your full name (2 to 80 characters).' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{10,15}$' then
    raise exception 'Enter a contact number with 10 to 15 digits.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_list) <> 'array' or jsonb_array_length(v_list) > 5 then
    raise exception 'You can bring up to 5 co-travellers.' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(v_list) loop
    if char_length(btrim(coalesce(v_item->>'name', ''))) not between 2 and 80
      or coalesce(v_item->>'relation', '') not in ('Friend', 'Partner', 'Family', 'Colleague')
      or coalesce(v_item->>'gender', '') not in ('Female', 'Male', 'Other') then
      raise exception 'Add a name, relation and gender for each co-traveller.' using errcode = '22023';
    end if;
    if (v_trip.gender_preference = 'Girls Only' and v_item->>'gender' <> 'Female')
      or (v_trip.gender_preference = 'Boys Only' and v_item->>'gender' <> 'Male') then
      raise exception 'Everyone on a % trip must match it, co-travellers too.', v_trip.gender_preference using errcode = '22023';
    end if;
    v_clean := v_clean || jsonb_build_array(jsonb_build_object(
      'name', btrim(v_item->>'name'), 'relation', v_item->>'relation', 'gender', v_item->>'gender'));
  end loop;
  if v_trip.status <> 'Planning' and jsonb_array_length(v_clean) + 1 <> v_trip.party_size then
    raise exception 'Trip details are locked once companions are locked.' using errcode = '42501';
  end if;

  insert into public.trip_host_party (trip_id, host_name, phone, co_travellers)
  values (p_trip_id, v_name, v_phone, v_clean)
  on conflict (trip_id) do update
    set host_name = excluded.host_name, phone = excluded.phone, co_travellers = excluded.co_travellers, updated_at = now();
  update public.trips set party_size = 1 + jsonb_array_length(v_clean) where id = p_trip_id;
end;
$$;

-- Anyone signed in learns how many are coming with the host and their genders. Names and the number
-- are added only for the host and accepted members.
create or replace function public.caspian_trip_party(p_trip_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.trip_host_party%rowtype;
  v_result jsonb;
begin
  if auth.uid() is null then return null; end if;
  select * into v_row from public.trip_host_party where trip_id = p_trip_id;
  if not found then return null; end if;
  v_result := jsonb_build_object('genders',
    coalesce((select jsonb_agg(value->>'gender') from jsonb_array_elements(v_row.co_travellers)), '[]'::jsonb));
  if public.caspian_is_trip_creator(p_trip_id) or public.caspian_is_trip_member(p_trip_id) then
    v_result := v_result || jsonb_build_object('host_name', v_row.host_name, 'phone', v_row.phone, 'co_travellers', v_row.co_travellers);
  end if;
  return v_result;
end;
$$;

revoke all on function public.caspian_set_trip_party(uuid, text, text, jsonb) from public, anon;
revoke all on function public.caspian_trip_party(uuid) from public, anon;
grant execute on function public.caspian_set_trip_party(uuid, text, text, jsonb) to authenticated;
grant execute on function public.caspian_trip_party(uuid) to authenticated;
