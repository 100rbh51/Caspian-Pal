-- Direct-message threads and trip-request notifications. Safe to run more than once.
--
-- 1. Direct messages
--    Caspian has no conversation table: a 1-on-1 thread is the pair of users in
--    public.direct_messages (sender_id, recipient_id), in either direction. Starting a
--    chat therefore inserts nothing and duplicate threads cannot exist.
--    get_or_create_dm_thread(target_user_id) returns that thread's key, the other
--    member's profile and whether the caller may send, using the same rule as the
--    insert policy (caspian_dm_can_send), so the app and RLS always agree.
--    Fix: you can always reply to someone who messaged you first, even when their own
--    "who can message me" or "limit interactions" settings would not let you start a chat.
--
-- 2. Trip-request notifications
--    SECURITY DEFINER triggers on public.trip_requests write public.notifications rows:
--      - a new join request notifies the trip host ('trip_request');
--      - a pending request being accepted or declined notifies the requester
--        ('trip_request_accepted' / 'trip_request_declined');
--      - a pending request withdrawn by its sender removes the host's notification.
--    Clients still cannot insert notifications themselves.

-- ---------------------------------------------------------------------------
-- 1. Direct messages
-- ---------------------------------------------------------------------------

-- Whether the signed-in user may send a direct message to p_recipient.
create or replace function public.caspian_dm_can_send(p_recipient uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_sender uuid := auth.uid();
  recipient_profile public.profiles%rowtype;
  settings jsonb;
  message_rule text;
  limit_until text;
  limit_days integer;
begin
  if v_sender is null or p_recipient is null or p_recipient = v_sender then
    return false;
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_sender) then
    return false;
  end if;
  select * into recipient_profile from public.profiles p where p.id = p_recipient;
  if not found then
    return false;
  end if;
  if public.caspian_blocked_with_me(p_recipient) then
    return false;
  end if;

  -- Replies are always allowed once the other person has written to you.
  if exists (
    select 1 from public.direct_messages dm
    where dm.sender_id = p_recipient and dm.recipient_id = v_sender
  ) then
    return true;
  end if;

  settings := coalesce(recipient_profile.privacy_settings, '{}'::jsonb);
  message_rule := coalesce(settings ->> 'who_can_message', 'everyone');
  if message_rule = 'people_you_follow' then
    if not exists (
      select 1 from public.follows f
      where f.follower_id = p_recipient and f.following_id = v_sender and f.status = 'accepted'
    ) then
      return false;
    end if;
  elsif message_rule <> 'everyone' then
    return false;
  end if;

  if coalesce(settings ->> 'limit_interactions', 'false') = 'true' then
    limit_until := settings ->> 'limit_interactions_until';
    if limit_until is null
      or limit_until > to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') then
      limit_days := case
        when coalesce(settings ->> 'limit_interactions_days', '') ~ '^[0-9]{1,3}$'
          then (settings ->> 'limit_interactions_days')::integer
        else 7
      end;
      limit_days := greatest(1, least(30, limit_days));
      if not exists (
        select 1 from public.follows f
        where f.follower_id = v_sender
          and f.following_id = p_recipient
          and f.status = 'accepted'
          and f.created_at <= now() - make_interval(days => limit_days)
      ) then
        return false;
      end if;
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.caspian_dm_can_send(uuid) from public, anon;
grant execute on function public.caspian_dm_can_send(uuid) to authenticated;

-- Opens the 1-on-1 thread with target_user_id. Nothing is inserted (see the header),
-- so calling it any number of times, from either side, always returns the same thread.
create or replace function public.get_or_create_dm_thread(target_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  target public.profiles%rowtype;
  is_blocked boolean;
  can_send boolean;
  reason text;
  message_rule text;
  i_follow boolean;
  they_follow boolean;
  they_wrote boolean;
  has_history boolean;
begin
  if me is null then
    raise exception 'Sign in to send messages.' using errcode = '42501';
  end if;
  if target_user_id is null or target_user_id = me then
    raise exception 'Choose someone else to message.' using errcode = '22023';
  end if;
  select * into target from public.profiles p where p.id = target_user_id;
  if not found then
    raise exception 'This account no longer exists.' using errcode = 'P0002';
  end if;

  is_blocked := public.caspian_blocked_with_me(target_user_id);
  can_send := not is_blocked and public.caspian_dm_can_send(target_user_id);
  i_follow := exists (
    select 1 from public.follows f
    where f.follower_id = me and f.following_id = target_user_id and f.status = 'accepted'
  );
  they_follow := exists (
    select 1 from public.follows f
    where f.follower_id = target_user_id and f.following_id = me and f.status = 'accepted'
  );
  they_wrote := exists (
    select 1 from public.direct_messages dm where dm.sender_id = target_user_id and dm.recipient_id = me
  );
  has_history := they_wrote or exists (
    select 1 from public.direct_messages dm where dm.sender_id = me and dm.recipient_id = target_user_id
  );

  if is_blocked then
    reason := 'blocked';
  elsif not can_send then
    message_rule := coalesce(target.privacy_settings ->> 'who_can_message', 'everyone');
    reason := case
      when message_rule = 'people_you_follow' and not they_follow then 'people_you_follow'
      when message_rule not in ('everyone', 'people_you_follow') then 'no_one'
      else 'limited'
    end;
  end if;

  return jsonb_build_object(
    'thread_key', least(me, target_user_id)::text || '-' || greatest(me, target_user_id)::text,
    'other_user', case
      when is_blocked then jsonb_build_object('id', target.id)
      else jsonb_build_object(
        'id', target.id,
        'username', target.username,
        'full_name', target.full_name,
        'avatar_url', target.avatar_url,
        'privacy_settings', jsonb_build_object(
          'who_can_message', coalesce(target.privacy_settings ->> 'who_can_message', 'everyone')
        )
      )
    end,
    'can_message', can_send,
    'reason', reason,
    'is_request', not (i_follow or they_follow or they_wrote),
    'has_history', has_history
  );
end;
$$;

revoke all on function public.get_or_create_dm_thread(uuid) from public, anon;
grant execute on function public.get_or_create_dm_thread(uuid) to authenticated;

-- One rule for sending, shared with get_or_create_dm_thread().
drop policy if exists "Users can send direct messages" on public.direct_messages;
create policy "Users can send direct messages"
  on public.direct_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and recipient_id <> auth.uid()
    and char_length(trim(body)) between 1 and 2000
    and public.caspian_dm_can_send(recipient_id)
  );

-- ---------------------------------------------------------------------------
-- 2. Trip-request notifications
-- ---------------------------------------------------------------------------

alter table public.notifications
  add column if not exists trip_id uuid references public.trips(id) on delete cascade,
  add column if not exists trip_request_id uuid references public.trip_requests(id) on delete set null;

alter table public.notifications alter column post_id drop not null;

-- Replace the like/comment-only type check (its generated name varies between databases).
do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%type%'
  loop
    execute format('alter table public.notifications drop constraint %I', constraint_row.conname);
  end loop;
end
$$;

alter table public.notifications
  add constraint notifications_type_check
    check (type in ('like', 'comment', 'trip_request', 'trip_request_accepted', 'trip_request_declined')),
  add constraint notifications_target_present
    check (
      (type in ('like', 'comment') and post_id is not null)
      or (type in ('trip_request', 'trip_request_accepted', 'trip_request_declined') and trip_id is not null)
    );

-- At most one notification of each kind per request, even if a trigger fires twice.
create unique index if not exists notifications_trip_request_once_idx
  on public.notifications (trip_request_id, type)
  where trip_request_id is not null;

create index if not exists notifications_trip_idx
  on public.notifications (trip_id)
  where trip_id is not null;

create or replace function public.caspian_member_handle(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select nullif(trim(p.username), '') from public.profiles p where p.id = p_user_id),
    'member_' || left(replace(p_user_id::text, '-', ''), 12)
  );
$$;

revoke all on function public.caspian_member_handle(uuid) from public, anon, authenticated;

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
  trip_label := trip_row.destination || ' (' || trip_row.trip_code || ')';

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
      left(coalesce(actor_full_name, actor_handle) || ' (@' || actor_handle || ') requested to join your trip ' || trip_label, 300),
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
      'Your request to join ' || trip_label || ' was accepted! Open Trip Chat to connect.'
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

drop trigger if exists caspian_notify_trip_request_insert on public.trip_requests;
create trigger caspian_notify_trip_request_insert
  after insert on public.trip_requests
  for each row execute function public.caspian_notify_trip_request();

drop trigger if exists caspian_notify_trip_request_status on public.trip_requests;
create trigger caspian_notify_trip_request_status
  after update of status on public.trip_requests
  for each row execute function public.caspian_notify_trip_request();

-- A withdrawn (deleted) pending request takes the host's notification with it.
-- BEFORE DELETE so trip_request_id is still set (the foreign key nulls it afterwards).
create or replace function public.caspian_cleanup_trip_request_notification()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.status = 'pending' then
    delete from public.notifications
    where trip_request_id = old.id and type = 'trip_request';
  end if;
  return old;
end;
$$;

revoke all on function public.caspian_cleanup_trip_request_notification() from public, anon, authenticated;

drop trigger if exists caspian_cleanup_trip_request_notification on public.trip_requests;
create trigger caspian_cleanup_trip_request_notification
  before delete on public.trip_requests
  for each row execute function public.caspian_cleanup_trip_request_notification();

-- Backfill: hosts get a notification for requests that were already waiting.
insert into public.notifications (
  recipient_id, actor_id, actor_username, actor_avatar, type, trip_id, trip_request_id, "text", created_at
)
select
  t.creator_id,
  r.requester_id,
  public.caspian_member_handle(r.requester_id),
  p.avatar_url,
  'trip_request',
  r.trip_id,
  r.id,
  left(
    coalesce(nullif(trim(p.full_name), ''), public.caspian_member_handle(r.requester_id))
      || ' (@' || public.caspian_member_handle(r.requester_id) || ') requested to join your trip '
      || t.destination || ' (' || t.trip_code || ')',
    300
  ),
  r.created_at
from public.trip_requests r
join public.trips t on t.id = r.trip_id
left join public.profiles p on p.id = r.requester_id
left join public.profiles host on host.id = t.creator_id
where r.status = 'pending'
  and r.requester_id <> t.creator_id
  and coalesce(host.privacy_settings -> 'notifications' ->> 'paused', 'false') <> 'true'
  and coalesce(host.privacy_settings -> 'notifications' ->> 'trip_requests', 'true') <> 'false'
on conflict (trip_request_id, type) where trip_request_id is not null do nothing;

-- notifications is already in supabase_realtime (20261209233000); make sure on older setups.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end
$$;
