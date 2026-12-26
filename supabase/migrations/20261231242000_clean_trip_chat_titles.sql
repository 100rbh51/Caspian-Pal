-- Trip group chats are named after the trip, not its trip ID.
--
-- 1. caspian_trip_name(title, destination, trip_code): the trip's name as people read it, the
--    same rule as tripTitleOf in the app. A title that has no letters (like "10000"), looks like
--    a trip ID or is empty reads "<Place> getaway" (the destination before its first comma).
-- 2. caspian_trip_label (20261231241000) now uses it, so notifications and the trip chat
--    welcome follow the same rule: “Manali getaway”, “Weekend away” in Manali.
-- 3. New trip chats are named "Manali to Solang Valley Escape" instead of "CP-TRIP-001 · Manali".
-- 4. Existing trip chats that still have their automatic "CP-TRIP-001 · Manali" name get the
--    trip's name. Chats the host renamed are left alone.
-- 5. When a host changes a trip's title or destination, its chat follows, but only while the
--    chat still has the automatic name for the old title.
--
-- Safe to run more than once.

create or replace function public.caspian_trip_name(p_title text, p_destination text, p_trip_code text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  with parts as (
    select
      nullif(btrim(coalesce(p_title, '')), '') as title,
      nullif(btrim(split_part(coalesce(p_destination, ''), ',', 1)), '') as place,
      upper(btrim(coalesce(p_trip_code, ''))) as code
  )
  select case
    when title is not null
      and title ~ '[[:alpha:]]'
      and title !~* '^cp-trip-[0-9]+$'
      and upper(title) <> code then title
    when place is not null then upper(left(place, 1)) || substr(place, 2) || ' getaway'
    else 'Untitled trip'
  end
  from parts;
$$;

revoke all on function public.caspian_trip_name(text, text, text) from public, anon, authenticated;

create or replace function public.caspian_trip_label(p_title text, p_destination text, p_trip_code text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  with parts as (
    select
      public.caspian_trip_name(p_title, p_destination, p_trip_code) as name,
      nullif(btrim(split_part(coalesce(p_destination, ''), ',', 1)), '') as place
  )
  select case
    when place is null or strpos(lower(name), lower(place)) > 0 then '“' || name || '”'
    else '“' || name || '” in ' || upper(left(place, 1)) || substr(place, 2)
  end
  from parts;
$$;

revoke all on function public.caspian_trip_label(text, text, text) from public, anon, authenticated;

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
  values (left(public.caspian_trip_name(trip_row.title, trip_row.destination, trip_row.trip_code), 80), trip_row.creator_id)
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

-- Existing trip chats that still carry the automatic name.
update public.group_chats g
set name = left(public.caspian_trip_name(t.title, t.destination, t.trip_code), 80)
from public.trips t
where t.group_chat_id = g.id
  and g.name = left(t.trip_code || ' · ' || t.destination, 80);

-- A renamed or moved trip renames its chat while the chat still has the automatic name.
create or replace function public.caspian_sync_trip_chat_name()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.group_chat_id is null then
    return new;
  end if;
  update public.group_chats g
  set name = left(public.caspian_trip_name(new.title, new.destination, new.trip_code), 80)
  where g.id = new.group_chat_id
    and g.name in (
      left(public.caspian_trip_name(old.title, old.destination, old.trip_code), 80),
      left(old.trip_code || ' · ' || old.destination, 80)
    )
    and g.name is distinct from left(public.caspian_trip_name(new.title, new.destination, new.trip_code), 80);
  return new;
end;
$$;

revoke all on function public.caspian_sync_trip_chat_name() from public, anon, authenticated;

drop trigger if exists caspian_sync_trip_chat_name on public.trips;
create trigger caspian_sync_trip_chat_name
  after update of title, destination on public.trips
  for each row
  when (old.title is distinct from new.title or old.destination is distinct from new.destination)
  execute function public.caspian_sync_trip_chat_name();
