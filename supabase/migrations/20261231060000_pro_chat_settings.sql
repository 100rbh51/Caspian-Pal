-- Pro chat settings: shared pinned messages and the "Companions & followers" message rule.
-- Safe to run more than once. Run it after 20261231050000_push_notifications.sql.
--
-- 1. Who can message you (profiles.privacy_settings ->> 'who_can_message'):
--      everyone              anyone can start a chat; people you aren't connected to land in
--                            Message requests (the app decides that on your side)
--      companions_followers  only trip companions, your followers and people you follow
--      no_one                nobody new
--    The older values (verified, companions, people_you_follow) keep working for anyone who
--    still has them. Blocks always win, and a reply is always allowed once the other person
--    has written to you. Only public.caspian_dm_can_send changes: the direct_messages insert
--    policy and get_or_create_dm_thread already call it.
--
-- 2. Pinned messages: up to 3 per chat, shared by everyone in it.
--      chat_key  dm:<user id>:<user id>   (the two ids sorted, lower first)
--                group:<group id>
--                community:<community id>
--    Everyone in a chat can see its pins (a DM: both people unless one blocked the other; a
--    group or community: its members). Anyone in a DM or group can pin; in a community only
--    the owner and admins can. All changes go through public.caspian_set_message_pin, which
--    checks the message really belongs to that chat; pinning a fourth unpins the oldest.
--    Deleting a message removes its pin. chat_pins is in the supabase_realtime publication so
--    a pin shows up for everyone in the chat as it happens.
--
-- Read receipts need nothing here: the app already reads privacy_settings ->> 'read_receipts'.

-- ---------------------------------------------------------------------------------------------
-- 1. Who can message you
-- ---------------------------------------------------------------------------------------------

-- Whether you and p_other share a trip (as host or companion).
create or replace function public.caspian_shares_trip_with(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and p_other is not null and (
    exists (
      select 1
      from public.trip_members mine
      join public.trip_members theirs on theirs.trip_id = mine.trip_id
      where mine.user_id = auth.uid() and theirs.user_id = p_other
    ) or exists (
      select 1
      from public.trips t
      join public.trip_members m on m.trip_id = t.id
      where (t.creator_id = auth.uid() and m.user_id = p_other)
         or (t.creator_id = p_other and m.user_id = auth.uid())
    )
  );
$$;

revoke all on function public.caspian_shares_trip_with(uuid) from public, anon;
grant execute on function public.caspian_shares_trip_with(uuid) to authenticated;

create or replace function public.caspian_dm_can_send(p_recipient uuid)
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
      exists (
        select 1 from public.direct_messages dm
        where dm.sender_id = p_recipient and dm.recipient_id = auth.uid()
      )
      or case coalesce(
        (select p.privacy_settings ->> 'who_can_message' from public.profiles p where p.id = p_recipient),
        'everyone'
      )
        when 'no_one' then false
        when 'verified' then coalesce(
          (select p.is_verified from public.profiles p where p.id = auth.uid()),
          false
        )
        when 'companions' then public.caspian_shares_trip_with(p_recipient)
        when 'companions_followers' then exists (
          select 1 from public.follows f
          where f.status = 'accepted'
            and ((f.follower_id = auth.uid() and f.following_id = p_recipient)
              or (f.follower_id = p_recipient and f.following_id = auth.uid()))
        ) or public.caspian_shares_trip_with(p_recipient)
        else true
      end
    );
$$;

revoke all on function public.caspian_dm_can_send(uuid) from public, anon;
grant execute on function public.caspian_dm_can_send(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Pinned messages
-- ---------------------------------------------------------------------------------------------

create table if not exists public.chat_pins (
  chat_key text not null,
  message_id uuid not null,
  pinned_by uuid references auth.users(id) on delete set null,
  pinned_at timestamptz not null default now(),
  primary key (chat_key, message_id)
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chat_pins_chat_key_shape' and conrelid = 'public.chat_pins'::regclass
  ) then
    alter table public.chat_pins add constraint chat_pins_chat_key_shape check (
      chat_key ~ '^(dm:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(group|community):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'
    );
  end if;
end
$$;

create index if not exists chat_pins_message_idx on public.chat_pins (message_id);
create index if not exists chat_pins_recent_idx on public.chat_pins (chat_key, pinned_at desc);

alter table public.chat_pins enable row level security;

-- Whether you are in the chat a key names. Anything malformed is false.
create or replace function public.caspian_in_chat(p_chat_key text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  parts text[] := string_to_array(coalesce(p_chat_key, ''), ':');
  id_shape constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if me is null then
    return false;
  end if;
  if parts[1] = 'dm' and cardinality(parts) = 3
    and parts[2] ~ id_shape and parts[3] ~ id_shape and parts[2] < parts[3]
    and me::text in (parts[2], parts[3]) then
    return not public.caspian_blocked_with_me((case when parts[2] = me::text then parts[3] else parts[2] end)::uuid);
  end if;
  if parts[1] = 'group' and cardinality(parts) = 2 and parts[2] ~ id_shape then
    return exists (select 1 from public.group_members m where m.group_id = parts[2]::uuid and m.user_id = me);
  end if;
  if parts[1] = 'community' and cardinality(parts) = 2 and parts[2] ~ id_shape then
    return exists (select 1 from public.travel_community_members m where m.community_id = parts[2]::uuid and m.user_id = me);
  end if;
  return false;
end;
$$;

revoke all on function public.caspian_in_chat(text) from public, anon;
grant execute on function public.caspian_in_chat(text) to authenticated;

drop policy if exists "Chat members can read pins" on public.chat_pins;
create policy "Chat members can read pins"
  on public.chat_pins for select to authenticated
  using (public.caspian_in_chat(chat_key));

-- No insert, update or delete rules: changes go through caspian_set_message_pin.
revoke all on public.chat_pins from anon;
revoke insert, update, delete, truncate on public.chat_pins from authenticated;
grant select on public.chat_pins to authenticated;

-- Pins or unpins one message and returns the chat's pins, newest first.
create or replace function public.caspian_set_message_pin(p_chat_key text, p_message_id uuid, p_pinned boolean)
returns setof public.chat_pins
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  parts text[] := string_to_array(coalesce(p_chat_key, ''), ':');
  belongs boolean := false;
begin
  if me is null then
    raise exception 'Sign in to pin messages.' using errcode = '28000';
  end if;
  if p_message_id is null or not public.caspian_in_chat(p_chat_key) then
    raise exception 'You can only pin messages in your own chats.' using errcode = '42501';
  end if;

  if parts[1] = 'dm' then
    select exists (
      select 1 from public.direct_messages dm
      where dm.id = p_message_id
        and ((dm.sender_id::text = parts[2] and dm.recipient_id::text = parts[3])
          or (dm.sender_id::text = parts[3] and dm.recipient_id::text = parts[2]))
    ) into belongs;
  elsif parts[1] = 'group' then
    select exists (
      select 1 from public.group_messages gm where gm.id = p_message_id and gm.group_id = parts[2]::uuid
    ) into belongs;
  elsif parts[1] = 'community' then
    if not public.caspian_is_community_admin(parts[2]::uuid) then
      raise exception 'Only community admins can pin messages.' using errcode = '42501';
    end if;
    select exists (
      select 1 from public.travel_community_messages cm where cm.id = p_message_id and cm.community_id = parts[2]::uuid
    ) into belongs;
  end if;

  if coalesce(p_pinned, true) then
    if not belongs then
      raise exception 'That message isn''t in this chat.' using errcode = 'P0002';
    end if;
    insert into public.chat_pins (chat_key, message_id, pinned_by)
    values (p_chat_key, p_message_id, me)
    on conflict (chat_key, message_id) do update set pinned_by = excluded.pinned_by, pinned_at = now();
    -- Three at most: the oldest goes.
    delete from public.chat_pins p
    where p.chat_key = p_chat_key
      and (p.chat_key, p.message_id) not in (
        select k.chat_key, k.message_id from public.chat_pins k
        where k.chat_key = p_chat_key
        order by k.pinned_at desc, k.message_id
        limit 3
      );
  else
    delete from public.chat_pins p where p.chat_key = p_chat_key and p.message_id = p_message_id;
  end if;

  return query
    select p.* from public.chat_pins p where p.chat_key = p_chat_key order by p.pinned_at desc, p.message_id;
end;
$$;

revoke all on function public.caspian_set_message_pin(text, uuid, boolean) from public, anon;
grant execute on function public.caspian_set_message_pin(text, uuid, boolean) to authenticated;

-- A deleted message takes its pin with it.
create or replace function public.caspian_unpin_deleted_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.chat_pins where message_id = old.id;
  return old;
end;
$$;

revoke all on function public.caspian_unpin_deleted_message() from public, anon, authenticated;

do $$
declare
  target text;
begin
  foreach target in array array['direct_messages', 'group_messages', 'travel_community_messages'] loop
    if to_regclass('public.' || target) is not null then
      execute format('drop trigger if exists caspian_unpin_deleted_message on public.%I', target);
      execute format(
        'create trigger caspian_unpin_deleted_message after delete on public.%I for each row execute function public.caspian_unpin_deleted_message()',
        target
      );
    end if;
  end loop;
end
$$;

-- Live pins.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'No supabase_realtime publication in this database: live pins skipped.';
    return;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_pins'
  ) then
    alter publication supabase_realtime add table public.chat_pins;
  end if;
end
$$;

notify pgrst, 'reload schema';
