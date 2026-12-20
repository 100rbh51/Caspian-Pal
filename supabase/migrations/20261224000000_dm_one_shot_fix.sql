-- Direct messages: one-shot fix. Safe to run more than once.
-- Paste the whole file into the Supabase SQL Editor and run it.
--
-- Afterwards any signed-in user can message any other user, except:
--   * across a block, in either direction (profiles.blocked_users or public.blocked_users);
--   * someone whose "Who can message me" is "No one" -- unless they wrote to you first.
-- Both people can read their conversation, and new messages reach the recipient live.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Tables, columns and safe defaults
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists blocked_users uuid[] not null default '{}',
  add column if not exists privacy_settings jsonb not null default '{}'::jsonb;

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

-- Defaults on columns that already existed (each one on its own, so none can stop the script).
do $$
declare
  item record;
begin
  for item in
    select * from (values
      ('id', 'gen_random_uuid()'),
      ('created_at', 'now()'),
      ('reactions', '''{}''::jsonb'),
      ('is_view_once', 'false'),
      ('is_vanish', 'false'),
      ('is_request', 'false')
    ) as defaults(column_name, default_sql)
  loop
    begin
      execute format('alter table public.direct_messages alter column %I set default %s', item.column_name, item.default_sql);
    exception when others then
      raise notice 'direct_messages.%: default left unchanged (%)', item.column_name, sqlerrm;
    end;
  end loop;
end
$$;

create index if not exists direct_messages_sender_created_idx
  on public.direct_messages (sender_id, created_at desc);
create index if not exists direct_messages_recipient_created_idx
  on public.direct_messages (recipient_id, created_at desc);
create index if not exists direct_messages_conversation_latest_idx
  on public.direct_messages (sender_id, recipient_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 2. Remove every old policy and every BEFORE INSERT trigger on direct_messages
-- ---------------------------------------------------------------------------

do $$
declare
  old_policy record;
begin
  for old_policy in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'direct_messages'
  loop
    execute format('drop policy %I on public.direct_messages', old_policy.policyname);
    raise notice 'Dropped policy "%"', old_policy.policyname;
  end loop;
end
$$;

do $$
declare
  old_trigger record;
begin
  for old_trigger in
    select t.tgname
    from pg_trigger t
    where t.tgrelid = 'public.direct_messages'::regclass
      and not t.tgisinternal
      and (t.tgtype & 2) = 2  -- BEFORE
      and (t.tgtype & 4) = 4  -- INSERT
  loop
    execute format('drop trigger %I on public.direct_messages', old_trigger.tgname);
    raise notice 'Dropped BEFORE INSERT trigger "%"', old_trigger.tgname;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- 3. Permissions and the edit guard
-- ---------------------------------------------------------------------------

alter table public.direct_messages enable row level security;

grant select, insert, delete on public.direct_messages to authenticated;
grant update (read_at, media_url, media_type, viewed_at, is_vanish, reply_to_id, reactions, edited_at, is_request, body)
  on public.direct_messages to authenticated;

-- Updates only (never inserts), unchanged from before: senders may edit their own text within
-- 15 minutes; recipients may mark read (unless read receipts are off), react and accept requests.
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
-- 4. The two rules: "blocked?" and "may I send?"
-- ---------------------------------------------------------------------------

-- Blocked in either direction? (security definer: works whatever profiles' own policies are)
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

-- Replace every earlier version of caspian_dm_can_send, whatever its signature.
do $$
declare
  old_function record;
begin
  for old_function in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'caspian_dm_can_send'
  loop
    execute format('drop function %s', old_function.signature);
  end loop;
end
$$;

-- May I send to p_recipient? Yes unless blocked, or they accept messages from no one and
-- have never written to me.
create function public.caspian_dm_can_send(p_recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and p_recipient is not null
    and p_recipient <> auth.uid()
    and not public.caspian_blocked_with_me(p_recipient)
    and (
      coalesce(
        (select p.privacy_settings ->> 'who_can_message' from public.profiles p where p.id = p_recipient),
        'everyone'
      ) <> 'no_one'
      or exists (
        select 1 from public.direct_messages dm
        where dm.sender_id = p_recipient and dm.recipient_id = auth.uid()
      )
    );
$$;

revoke all on function public.caspian_blocked_with_me(uuid) from public, anon;
revoke all on function public.caspian_dm_can_send(uuid) from public, anon;
grant execute on function public.caspian_blocked_with_me(uuid) to authenticated;
grant execute on function public.caspian_dm_can_send(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Clean policies (functions only, so they can't recurse or depend on profiles' policies)
-- ---------------------------------------------------------------------------

-- Read: both people in the conversation, unless one blocked the other.
create policy "Participants can read direct messages"
  on public.direct_messages for select to authenticated
  using (
    (sender_id = auth.uid() or recipient_id = auth.uid())
    and not public.caspian_blocked_with_me(case when sender_id = auth.uid() then recipient_id else sender_id end)
  );

-- Send: as yourself, 1-2000 characters, to anyone caspian_dm_can_send allows.
create policy "Users can send direct messages"
  on public.direct_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and recipient_id <> auth.uid()
    and char_length(trim(body)) between 1 and 2000
    and public.caspian_dm_can_send(recipient_id)
  );

-- Update: participants only; the guard above decides which fields each side may change.
create policy "DM participants can update supported message fields"
  on public.direct_messages for update to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid())
  with check (sender_id = auth.uid() or recipient_id = auth.uid());

-- Delete: your own messages, and vanish-mode messages or requests sent to you.
create policy "DM participants can delete vanish messages or own messages"
  on public.direct_messages for delete to authenticated
  using (
    sender_id = auth.uid()
    or (recipient_id = auth.uid() and (is_vanish or is_request))
  );

-- ---------------------------------------------------------------------------
-- 6. Live delivery (Realtime) and the API schema cache
-- ---------------------------------------------------------------------------

do $$
begin
  alter publication supabase_realtime add table public.direct_messages;
exception
  when duplicate_object then null;  -- already enabled
  when undefined_object then null;  -- no supabase_realtime publication in this database
end
$$;

-- Optional check, run separately afterwards (should list exactly the 4 policies above, and no
-- BEFORE INSERT trigger):
--   select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'direct_messages';
--   select tgname, tgtype from pg_trigger where tgrelid = 'public.direct_messages'::regclass and not tgisinternal;

notify pgrst, 'reload schema';
