-- Trip messages the server writes use the trip's name, not its trip ID.
--
-- 1. caspian_trip_label(title, destination, trip_code): the trip as people read it, in curly
--    quotes, the same rule as tripTitleOf in the app. A title that is empty or looks like a
--    trip ID reads "Trip to <place>". When the title does not already name the place, the
--    place follows: “Weekend getaway” in Manali. Only the definer functions below call it.
-- 2. Trip join request notifications (and their pushes, which reuse the text):
--      Asha Verma requested to join your trip “Manali to Solang Valley Escape”
--      Your request to join “Manali to Solang Valley Escape” was accepted. Open the trip chat to connect.
--    The requester is named without an @, and the accepted text ends in a full stop.
--    Otherwise the function is unchanged from 20261222000000.
-- 3. The trip chat welcome: "👋 Welcome kabir to “Manali to Solang Valley Escape”".
--    Otherwise the function is unchanged from 20261231160000.
--
-- Notifications and chat messages written before this file keep their old text.
-- Safe to run more than once.

create or replace function public.caspian_trip_label(p_title text, p_destination text, p_trip_code text)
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
  ), named as (
    select
      case
        when title is null or title ~* '^cp-trip-[0-9]+$' or upper(title) = code then null
        else title
      end as title,
      place
    from parts
  )
  select case
    when title is null then '“' || coalesce('Trip to ' || place, 'Untitled trip') || '”'
    when place is null or strpos(lower(title), lower(place)) > 0 then '“' || title || '”'
    else '“' || title || '” in ' || place
  end
  from named;
$$;

revoke all on function public.caspian_trip_label(text, text, text) from public, anon, authenticated;

create or replace function public.caspian_notify_trip_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  trip_row public.trips%rowtype;
  recipient_settings jsonb;
  actor_full_name text;
  actor_avatar text;
  actor_handle text;
  trip_label text;
  outcome text;
  v_message text;
begin
  select * into trip_row from public.trips t where t.id = new.trip_id;
  if not found then
    return new;
  end if;
  trip_label := public.caspian_trip_label(trip_row.title, trip_row.destination, trip_row.trip_code);

  if tg_op = 'INSERT' then
    if new.status <> 'pending' or new.requester_id = trip_row.creator_id then
      return new;
    end if;
    select p.privacy_settings into recipient_settings from public.profiles p where p.id = trip_row.creator_id;
    if coalesce(recipient_settings -> 'notifications' ->> 'paused', 'false') = 'true'
      or coalesce(recipient_settings -> 'notifications' ->> 'trip_requests', 'true') = 'false' then
      return new;
    end if;
    select nullif(trim(p.full_name), ''), p.avatar_url into actor_full_name, actor_avatar
    from public.profiles p where p.id = new.requester_id;
    actor_handle := public.caspian_member_handle(new.requester_id);
    insert into public.notifications (
      recipient_id, actor_id, actor_username, actor_avatar, type, trip_id, trip_request_id, "text", created_at
    ) values (
      trip_row.creator_id, new.requester_id, actor_handle, actor_avatar, 'trip_request', new.trip_id, new.id,
      left(coalesce(actor_full_name, actor_handle) || ' requested to join your trip ' || trip_label, 300),
      coalesce(new.created_at, now())
    )
    on conflict (trip_request_id, type) where trip_request_id is not null do nothing;
    return new;
  end if;

  -- UPDATE OF status: only a pending request getting an answer notifies the requester
  -- (removing an accepted member also sets 'rejected', but that is not an answer).
  if old.status is not distinct from new.status or old.status <> 'pending' then
    return new;
  end if;
  if new.status = 'accepted' then
    outcome := 'accepted';
  elsif new.status in ('rejected', 'declined') then
    outcome := 'declined';
  else
    return new;
  end if;

  -- The host has answered, so their own "requested to join" notification is done.
  update public.notifications
  set is_read = true
  where trip_request_id = new.id and type = 'trip_request' and not is_read;

  select p.privacy_settings into recipient_settings from public.profiles p where p.id = new.requester_id;
  if coalesce(recipient_settings -> 'notifications' ->> 'paused', 'false') = 'true' then
    return new;
  end if;

  select p.avatar_url into actor_avatar from public.profiles p where p.id = trip_row.creator_id;
  actor_handle := public.caspian_member_handle(trip_row.creator_id);
  v_message := case
    when outcome = 'accepted' then
      'Your request to join ' || trip_label || ' was accepted. Open the trip chat to connect.'
    when trip_row.status <> 'Planning' then
      'Your request to join ' || trip_label || ' was declined. The host has closed this trip to new companions.'
    else
      'Your request to join ' || trip_label || ' was declined.'
  end;
  insert into public.notifications (
    recipient_id, actor_id, actor_username, actor_avatar, type, trip_id, trip_request_id, "text"
  ) values (
    new.requester_id, trip_row.creator_id, actor_handle, actor_avatar, 'trip_request_' || outcome,
    new.trip_id, new.id, left(v_message, 300)
  )
  on conflict (trip_request_id, type) where trip_request_id is not null do nothing;
  return new;
end;
$$;

revoke all on function public.caspian_notify_trip_request() from public, anon, authenticated;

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

  update public.trips
  set companions_count = companions_count + 1
  where id = new.trip_id
  returning * into trip_row;

  chat_id := public.caspian_ensure_trip_group_chat(new.trip_id);
  if chat_id is not null then
    insert into public.group_members (group_id, user_id, role)
    values (chat_id, new.user_id, 'member')
    on conflict (group_id, user_id) do nothing;

    select username into member_username from public.profiles where id = new.user_id;
    insert into public.group_messages (group_id, sender_id, body, message_type)
    values (
      chat_id,
      trip_row.creator_id,
      '👋 Welcome ' || coalesce(nullif(member_username, ''), 'companion') || ' to '
        || public.caspian_trip_label(trip_row.title, trip_row.destination, trip_row.trip_code),
      'text'
    );
  end if;
  return new;
end;
$$;

revoke all on function public.caspian_after_trip_member_insert() from public, anon, authenticated;
