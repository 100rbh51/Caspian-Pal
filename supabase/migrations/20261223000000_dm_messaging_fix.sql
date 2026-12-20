-- Direct messages: complete, self-contained repair. Safe to run more than once.
-- Run the whole file in the Supabase SQL Editor (it ends by reloading the API schema cache).
--
-- How Caspian stores DMs: one table, public.direct_messages. A 1-on-1 chat is the pair
-- (sender_id, recipient_id) in either direction, so there is no conversations table and
-- starting a chat never creates rows. (The older public.conversations / public.messages
-- tables are not used by the Messages screen and are left untouched.)
--
-- This file:
--   1. creates public.direct_messages (and public.blocked_users) if missing and adds every
--      column the app reads or writes;
--   2. resets the direct_messages grants, RLS policies and update guard;
--   3. replaces any existing get_or_create_dm_thread / caspian_dm_can_send (whatever their
--      signature or return type) with the versions the app expects;
--   4. reloads PostgREST's schema cache.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Tables and columns
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists blocked_users uuid[] not null default '{}',
  add column if not exists muted_users uuid[] not null default '{}',
  add column if not exists privacy_settings jsonb not null default '{}'::jsonb,
  add column if not exists hidden_words text[] not null default '{}';

create table if not exists public.blocked_users (
  user_id uuid not null references auth.users(id) on delete cascade,
  blocked_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_user_id),
  check (user_id <> blocked_user_id)
);

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  shared_post_id uuid references public.posts(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

alter table public.direct_messages
  add column if not exists shared_post_id uuid references public.posts(id) on delete set null,
  add column if not exists read_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists media_url text,
  add column if not exists media_type text,
  add column if not exists is_view_once boolean not null default false,
  add column if not exists viewed_at timestamptz,
  add column if not exists is_vanish boolean not null default false,
  add column if not exists reply_to_id uuid references public.direct_messages(id) on delete set null,
  add column if not exists reactions jsonb not null default '{}'::jsonb,
  add column if not exists waveform jsonb,
  add column if not exists edited_at timestamptz,
  add column if not exists is_request boolean not null default false;

create index if not exists direct_messages_sender_created_idx
  on public.direct_messages (sender_id, created_at desc);
create index if not exists direct_messages_recipient_created_idx
  on public.direct_messages (recipient_id, created_at desc);
create index if not exists direct_messages_conversation_latest_idx
  on public.direct_messages (sender_id, recipient_id, created_at desc);
create index if not exists direct_messages_recipient_request_idx
  on public.direct_messages (recipient_id, is_request, created_at desc);

-- ---------------------------------------------------------------------------
-- 2. Grants and the update guard
-- ---------------------------------------------------------------------------

alter table public.direct_messages enable row level security;

grant select, insert, delete on public.direct_messages to authenticated;
grant update (read_at, media_url, media_type, viewed_at, is_vanish, reply_to_id, reactions, edited_at, is_request, body)
  on public.direct_messages to authenticated;

-- Senders may only edit their own text (within 15 minutes); recipients may only mark read.
create or replace function public.caspian_guard_direct_message_update()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if auth.uid() = old.sender_id then
    if new.sender_id is distinct from old.sender_id
      or new.recipient_id is distinct from old.recipient_id
      or new.shared_post_id is distinct from old.shared_post_id
      or new.media_url is distinct from old.media_url
      or new.media_type is distinct from old.media_type
      or new.is_view_once is distinct from old.is_view_once
      or new.is_vanish is distinct from old.is_vanish
      or new.reply_to_id is distinct from old.reply_to_id
      or new.read_at is distinct from old.read_at
      or new.viewed_at is distinct from old.viewed_at
      or new.is_request is distinct from old.is_request then
      raise exception 'Direct message fields cannot be changed by the sender.';
    end if;
    if new.body is distinct from old.body
      and (old.created_at <= now() - interval '15 minutes' or new.edited_at is null) then
      raise exception 'Direct messages can only be edited by their sender within 15 minutes.';
    end if;
    if new.edited_at is distinct from old.edited_at and new.body is not distinct from old.body then
      raise exception 'A message can only be marked edited when its body changes.';
    end if;
  elsif auth.uid() = old.recipient_id then
    if new.read_at is distinct from old.read_at
      and coalesce(
        (select p.privacy_settings ->> 'read_receipts' from public.profiles p where p.id = auth.uid()),
        'true'
      ) = 'false' then
      raise exception 'Read receipts are disabled for this account.';
    end if;
    if new.sender_id is distinct from old.sender_id
      or new.recipient_id is distinct from old.recipient_id
      or new.body is distinct from old.body
      or new.shared_post_id is distinct from old.shared_post_id
      or new.media_url is distinct from old.media_url
      or new.media_type is distinct from old.media_type
      or new.is_view_once is distinct from old.is_view_once
      or new.is_vanish is distinct from old.is_vanish
      or new.reply_to_id is distinct from old.reply_to_id
      or new.edited_at is distinct from old.edited_at then
      raise exception 'Direct message content can only be changed by its sender.';
    end if;
  else
    raise exception 'Only direct message participants can update a message.';
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_guard_direct_message_update on public.direct_messages;
create trigger caspian_guard_direct_message_update
  before update on public.direct_messages
  for each row execute function public.caspian_guard_direct_message_update();

-- ---------------------------------------------------------------------------
-- 3. Functions (replacing any earlier or different versions)
-- ---------------------------------------------------------------------------

-- The insert policy depends on caspian_dm_can_send, so it goes first.
drop policy if exists "Users can send direct messages" on public.direct_messages;

do $$
declare
  fn record;
begin
  for fn in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('get_or_create_dm_thread', 'caspian_dm_can_send')
  loop
    execute format('drop function %s', fn.signature);
  end loop;
end
$$;

-- Whether the signed-in user and p_other have blocked each other (either way).
create or replace function public.caspian_blocked_with_me(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and p_other is not null and p_other <> auth.uid()
    and (
      exists (select 1 from public.profiles p where p.id = auth.uid() and p.blocked_users @> array[p_other])
      or exists (select 1 from public.profiles p where p.id = p_other and p.blocked_users @> array[auth.uid()])
      or exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = p_other)
           or (b.user_id = p_other and b.blocked_user_id = auth.uid())
      )
    );
$$;

revoke all on function public.caspian_blocked_with_me(uuid) from public, anon;
grant execute on function public.caspian_blocked_with_me(uuid) to authenticated;

-- Whether the signed-in user may send a direct message to p_recipient. Used by the insert
-- policy and by get_or_create_dm_thread, so the app and the database always agree.
--   * never to yourself, to a missing account, or across a block;
--   * always as a reply once the other person has written to you;
--   * otherwise the recipient's "who can message me" and "limit interactions" settings apply.
create function public.caspian_dm_can_send(p_recipient uuid)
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

-- Opens the 1-on-1 thread with target_user_id. Threads are user pairs, so nothing is
-- inserted: any number of calls, from either side, return the same thread_key.
-- Returns jsonb: thread_key, other_user {id, username, full_name, avatar_url},
-- can_message, reason (null | blocked | people_you_follow | no_one | limited),
-- is_request (lands in Requests), has_history.
create function public.get_or_create_dm_thread(target_user_id uuid)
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
        'avatar_url', target.avatar_url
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

-- ---------------------------------------------------------------------------
-- 4. Row-level security policies
-- ---------------------------------------------------------------------------

-- Read: your own conversations, minus blocked people and hidden-word message requests.
drop policy if exists "Participants can read direct messages" on public.direct_messages;
create policy "Participants can read direct messages"
  on public.direct_messages for select to authenticated
  using (
    (auth.uid() = sender_id or auth.uid() = recipient_id)
    and not (
      recipient_id = auth.uid()
      and is_request
      and exists (
        select 1
        from public.profiles recipient_profile,
          unnest(coalesce(recipient_profile.hidden_words, '{}'::text[])) as hidden_word(value)
        where recipient_profile.id = auth.uid()
          and length(trim(hidden_word.value)) > 0
          and position(lower(trim(hidden_word.value)) in lower(body)) > 0
      )
    )
    and not exists (
      select 1
      from public.profiles viewer_profile, public.profiles other_profile
      where viewer_profile.id = auth.uid()
        and other_profile.id = case
          when auth.uid() = sender_id then recipient_id
          else sender_id
        end
        and (
          viewer_profile.blocked_users @> array[other_profile.id]
          or other_profile.blocked_users @> array[auth.uid()]
          or exists (
            select 1 from public.blocked_users blocked
            where (blocked.user_id = auth.uid() and blocked.blocked_user_id = other_profile.id)
               or (blocked.user_id = other_profile.id and blocked.blocked_user_id = auth.uid())
          )
        )
    )
  );

-- Send: as yourself, 1–2000 characters, to someone caspian_dm_can_send allows.
create policy "Users can send direct messages"
  on public.direct_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and recipient_id <> auth.uid()
    and char_length(trim(body)) between 1 and 2000
    and public.caspian_dm_can_send(recipient_id)
  );

-- Update: participants only; which fields each side may change is enforced by the guard.
drop policy if exists "DM participants can update supported message fields" on public.direct_messages;
create policy "DM participants can update supported message fields"
  on public.direct_messages for update to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid())
  with check (sender_id = auth.uid() or recipient_id = auth.uid());

-- Delete: your own messages, and vanish-mode messages or requests sent to you.
drop policy if exists "DM participants can delete vanish messages or own messages" on public.direct_messages;
create policy "DM participants can delete vanish messages or own messages"
  on public.direct_messages for delete to authenticated
  using (
    sender_id = auth.uid()
    or (recipient_id = auth.uid() and (is_vanish or is_request))
  );

-- Live updates in open chats.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'direct_messages'
    ) then
    alter publication supabase_realtime add table public.direct_messages;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 5. Make the API see the new functions and columns immediately
-- ---------------------------------------------------------------------------

notify pgrst, 'reload schema';

-- Optional check after running (should list both functions, returning jsonb and boolean):
--   select p.proname, pg_get_function_identity_arguments(p.oid) as args, pg_get_function_result(p.oid) as returns
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public' and p.proname in ('get_or_create_dm_thread', 'caspian_dm_can_send');
