create extension if not exists pgcrypto;

alter table public.direct_messages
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

create index if not exists direct_messages_recipient_request_idx
  on public.direct_messages (recipient_id, is_request, created_at desc);
create index if not exists direct_messages_conversation_latest_idx
  on public.direct_messages (sender_id, recipient_id, created_at desc);

drop policy if exists "DM participants can update supported message fields" on public.direct_messages;
create policy "DM participants can update supported message fields"
  on public.direct_messages for update to authenticated
  using (
    sender_id = auth.uid() or recipient_id = auth.uid()
  )
  with check (
    sender_id = auth.uid() or recipient_id = auth.uid()
  );

drop policy if exists "DM participants can delete vanish messages or own messages" on public.direct_messages;
create policy "DM participants can delete vanish messages or own messages"
  on public.direct_messages for delete to authenticated
  using (
    sender_id = auth.uid()
    or (recipient_id = auth.uid() and (is_vanish or is_request))
  );

drop policy if exists "Users can send direct messages" on public.direct_messages;
create policy "Users can send direct messages"
  on public.direct_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and recipient_id <> auth.uid()
    and char_length(trim(body)) between 1 and 2000
    and exists (
      select 1
      from public.profiles sender_profile, public.profiles recipient_profile
      where sender_profile.id = auth.uid()
        and recipient_profile.id = recipient_id
        and not (
          sender_profile.blocked_users @> array[recipient_id]
          or recipient_profile.blocked_users @> array[auth.uid()]
          or exists (
            select 1 from public.blocked_users b
            where (b.user_id = auth.uid() and b.blocked_user_id = recipient_id)
               or (b.user_id = recipient_id and b.blocked_user_id = auth.uid())
          )
        )
    )
  );

grant select, insert on public.direct_messages to authenticated;
grant update (read_at, media_url, media_type, viewed_at, is_vanish, reply_to_id, reactions, edited_at, is_request, body)
  on public.direct_messages to authenticated;
grant delete on public.direct_messages to authenticated;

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

create table if not exists public.group_chats (
  id uuid primary key default gen_random_uuid(),
  name text not null default '',
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.group_chats
  add column if not exists name text not null default '',
  add column if not exists created_by uuid references auth.users(id) on delete cascade,
  add column if not exists created_at timestamptz not null default now();

create table if not exists public.group_members (
  group_id uuid not null references public.group_chats(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

alter table public.group_members
  add column if not exists role text not null default 'member',
  add column if not exists joined_at timestamptz not null default now();

create or replace function public.caspian_is_group_member(target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.group_members
    where group_id = target_group_id and user_id = auth.uid()
  );
$$;

create or replace function public.caspian_is_group_admin(target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.group_members
    where group_id = target_group_id and user_id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.caspian_is_group_creator(target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.group_chats
    where id = target_group_id and created_by = auth.uid()
  );
$$;

grant execute on function public.caspian_is_group_member(uuid) to authenticated;
grant execute on function public.caspian_is_group_admin(uuid) to authenticated;
grant execute on function public.caspian_is_group_creator(uuid) to authenticated;

create table if not exists public.group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.group_chats(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null default '',
  created_at timestamptz not null default now()
);

alter table public.group_messages
  add column if not exists media_url text,
  add column if not exists media_type text,
  add column if not exists is_vanish boolean not null default false,
  add column if not exists reply_to_id uuid references public.group_messages(id) on delete set null,
  add column if not exists reactions jsonb not null default '{}'::jsonb,
  add column if not exists waveform jsonb,
  add column if not exists edited_at timestamptz,
  add column if not exists message_type text not null default 'text',
  add column if not exists poll_options jsonb not null default '[]'::jsonb,
  add column if not exists poll_votes jsonb not null default '{}'::jsonb;

create index if not exists group_members_user_idx on public.group_members (user_id, joined_at desc);
create index if not exists group_messages_latest_idx on public.group_messages (group_id, created_at desc);

alter table public.group_chats enable row level security;
alter table public.group_members enable row level security;
alter table public.group_messages enable row level security;

drop policy if exists "Group members can read their groups" on public.group_chats;
create policy "Group members can read their groups"
  on public.group_chats for select to authenticated
  using (public.caspian_is_group_member(id));
drop policy if exists "Users can create groups" on public.group_chats;
create policy "Users can create groups"
  on public.group_chats for insert to authenticated
  with check (created_by = auth.uid());
drop policy if exists "Group admins can update groups" on public.group_chats;
create policy "Group admins can update groups"
  on public.group_chats for update to authenticated
  using (public.caspian_is_group_admin(id))
  with check (public.caspian_is_group_admin(id));
drop policy if exists "Group creators can delete groups" on public.group_chats;
create policy "Group creators can delete groups"
  on public.group_chats for delete to authenticated
  using (created_by = auth.uid());

drop policy if exists "Group members can read membership" on public.group_members;
create policy "Group members can read membership"
  on public.group_members for select to authenticated
  using (public.caspian_is_group_member(group_id));
drop policy if exists "Group admins can add members" on public.group_members;
create policy "Group admins can add members"
  on public.group_members for insert to authenticated
  with check (
    public.caspian_is_group_admin(group_id)
    or public.caspian_is_group_creator(group_id)
  );
drop policy if exists "Members can leave or admins can remove members" on public.group_members;
create policy "Members can leave or admins can remove members"
  on public.group_members for delete to authenticated
  using (
    user_id = auth.uid()
    or public.caspian_is_group_admin(group_id)
  );
drop policy if exists "Group members can read messages" on public.group_messages;
create policy "Group members can read messages"
  on public.group_messages for select to authenticated
  using (public.caspian_is_group_member(group_id));
drop policy if exists "Group members can send messages" on public.group_messages;
create policy "Group members can send messages"
  on public.group_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.caspian_is_group_member(group_id)
    and (
      (message_type = 'poll' and jsonb_typeof(poll_options) = 'array')
      or (message_type = 'text' and char_length(trim(body)) between 1 and 2000)
      or (media_url is not null and message_type = 'media')
    )
  );
drop policy if exists "Senders can update recent group messages" on public.group_messages;
create policy "Senders can update recent group messages"
  on public.group_messages for update to authenticated
  using (
    public.caspian_is_group_member(group_id)
  )
  with check (
    public.caspian_is_group_member(group_id)
  );
drop policy if exists "Members can delete vanish messages or own group messages" on public.group_messages;
create policy "Members can delete vanish messages or own group messages"
  on public.group_messages for delete to authenticated
  using (
    sender_id = auth.uid()
    or (is_vanish and public.caspian_is_group_member(group_id))
  );

grant select, insert, update, delete on public.group_chats to authenticated;
grant select, insert, delete on public.group_members to authenticated;
grant select, insert, delete on public.group_messages to authenticated;
grant update (body, edited_at, reactions, poll_votes) on public.group_messages to authenticated;

create or replace function public.caspian_guard_group_message_update()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if new.group_id is distinct from old.group_id
    or new.sender_id is distinct from old.sender_id
    or new.media_url is distinct from old.media_url
    or new.media_type is distinct from old.media_type
    or new.is_vanish is distinct from old.is_vanish
    or new.reply_to_id is distinct from old.reply_to_id
    or new.message_type is distinct from old.message_type
    or new.poll_options is distinct from old.poll_options
    or new.created_at is distinct from old.created_at then
    raise exception 'Group message fields cannot be changed.';
  end if;
  if auth.uid() = old.sender_id then
    if new.body is distinct from old.body
      and (old.created_at <= now() - interval '15 minutes' or new.edited_at is null) then
      raise exception 'Group messages can only be edited by their sender within 15 minutes.';
    end if;
    if new.edited_at is distinct from old.edited_at and new.body is not distinct from old.body then
      raise exception 'A message can only be marked edited when its body changes.';
    end if;
  else
    if new.body is distinct from old.body or new.edited_at is distinct from old.edited_at then
      raise exception 'Only the message sender can edit a group message.';
    end if;
    if old.message_type <> 'poll' and new.poll_votes is distinct from old.poll_votes then
      raise exception 'Only poll messages can have votes.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_guard_group_message_update on public.group_messages;
create trigger caspian_guard_group_message_update
  before update on public.group_messages
  for each row execute function public.caspian_guard_group_message_update();

create table if not exists public.call_logs (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null unique default gen_random_uuid(),
  caller_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  call_type text not null check (call_type in ('audio', 'video')),
  status text not null default 'started' check (status in ('started', 'answered', 'declined', 'missed', 'ended', 'failed')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  check (caller_id <> recipient_id)
);

alter table public.call_logs
  add column if not exists call_id uuid not null default gen_random_uuid(),
  add column if not exists caller_id uuid references auth.users(id) on delete cascade,
  add column if not exists recipient_id uuid references auth.users(id) on delete cascade,
  add column if not exists call_type text not null default 'audio',
  add column if not exists status text not null default 'started',
  add column if not exists started_at timestamptz not null default now(),
  add column if not exists ended_at timestamptz;

create unique index if not exists call_logs_call_id_unique_idx on public.call_logs (call_id);

alter table public.call_logs enable row level security;
drop policy if exists "Call participants can read logs" on public.call_logs;
create policy "Call participants can read logs"
  on public.call_logs for select to authenticated
  using (caller_id = auth.uid() or recipient_id = auth.uid());
drop policy if exists "Users can log calls they initiate" on public.call_logs;
create policy "Users can log calls they initiate"
  on public.call_logs for insert to authenticated
  with check (caller_id = auth.uid() and recipient_id <> auth.uid());
drop policy if exists "Call participants can update call logs" on public.call_logs;
create policy "Call participants can update call logs"
  on public.call_logs for update to authenticated
  using (caller_id = auth.uid() or recipient_id = auth.uid())
  with check (caller_id = auth.uid() or recipient_id = auth.uid());
grant select, insert on public.call_logs to authenticated;
grant update (status, ended_at) on public.call_logs to authenticated;

create or replace function public.caspian_guard_call_log_insert()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  sender_profile public.profiles%rowtype;
  receiver_profile public.profiles%rowtype;
  call_privacy text;
begin
  if new.caller_id <> auth.uid() then
    raise exception 'Only the caller can create a call log.';
  end if;
  select * into sender_profile from public.profiles where id = new.caller_id;
  select * into receiver_profile from public.profiles where id = new.recipient_id;
  if sender_profile.id is null or receiver_profile.id is null then
    raise exception 'Call participant profile not found.';
  end if;
  if sender_profile.blocked_users @> array[new.recipient_id]
    or receiver_profile.blocked_users @> array[new.caller_id] then
    raise exception 'Calls are unavailable for blocked accounts.';
  end if;
  call_privacy := coalesce(receiver_profile.privacy_settings ->> 'who_can_call',
    receiver_profile.privacy_settings ->> 'call_privacy', 'everyone');
  if call_privacy in ('no_one', 'nobody') then
    raise exception 'This account does not accept calls.';
  end if;
  if call_privacy in ('people_you_follow', 'following')
    and not exists (
      select 1 from public.follows
      where follower_id = new.recipient_id
        and following_id = new.caller_id
        and status = 'accepted'
    ) then
    raise exception 'This account does not accept calls from you.';
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_guard_call_log_insert on public.call_logs;
create trigger caspian_guard_call_log_insert
  before insert on public.call_logs
  for each row execute function public.caspian_guard_call_log_insert();

create or replace function public.caspian_guard_call_log_update()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if new.caller_id is distinct from old.caller_id
    or new.recipient_id is distinct from old.recipient_id
    or new.call_type is distinct from old.call_type
    or new.started_at is distinct from old.started_at then
    raise exception 'Call participants and call type cannot be changed.';
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_guard_call_log_update on public.call_logs;
create trigger caspian_guard_call_log_update
  before update on public.call_logs
  for each row execute function public.caspian_guard_call_log_update();

update storage.buckets
set file_size_limit = greatest(coalesce(file_size_limit, 0), 52428800),
    allowed_mime_types = array(
      select distinct media_type
      from unnest(coalesce(allowed_mime_types, '{}'::text[]) || array[
        'image/jpeg', 'image/png', 'image/webp', 'image/gif',
        'video/mp4', 'video/webm', 'video/quicktime',
        'audio/mpeg', 'audio/mp4', 'audio/webm', 'audio/wav', 'audio/x-wav', 'audio/ogg'
      ]) as allowed(media_type)
    )
where id = 'social-media';

drop policy if exists "Users can upload their own social media" on storage.objects;
create policy "Users can upload their own social media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'social-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] in ('posts', 'stories', 'avatars', 'highlights', 'messages')
  );

do $$
declare
  table_name text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach table_name in array array['direct_messages', 'group_chats', 'group_members', 'group_messages', 'call_logs']
    loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = table_name
      ) then
        execute format('alter publication supabase_realtime add table public.%I', table_name);
      end if;
    end loop;
  end if;
end
$$;
