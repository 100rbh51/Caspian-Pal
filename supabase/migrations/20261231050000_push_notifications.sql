-- Android push notifications (Firebase Cloud Messaging) for new messages in direct messages, group
-- chats and travel communities, while the app is in the background or closed.
--
-- * public.user_push_tokens: one row per phone (its FCM token), owned by the signed-in account.
--   The app saves it through caspian_register_push_token after sign-in, with the chats muted on
--   that phone and whether its alerts are silent, and deletes it on sign-out.
-- * After each new message, caspian_dispatch_push calls the send-push Edge Function through
--   pg_net with only { table, id }. It does nothing until two Vault secrets exist:
--   send_push_url (the function's URL) and send_push_secret (shared with the function).
-- * The function asks caspian_push_targets (service role only) who to tell, sends through FCM,
--   then reports back with caspian_push_report: dead tokens are deleted, and phones that got a
--   push are marked (last_push_at) so the app stops posting its own duplicate alerts there.
--
-- Safe to run more than once.

-- pg_net sends the calls (Database → Extensions in the dashboard). Without it the triggers skip push.
do $$
begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise warning 'pg_net could not be turned on (%), so pushes will not be sent until it is.', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Tokens

create table if not exists public.user_push_tokens (
  token text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'android',
  muted_chats text[] not null default '{}',
  silent boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_push_at timestamptz
);

alter table public.user_push_tokens
  add column if not exists platform text not null default 'android',
  add column if not exists muted_chats text[] not null default '{}',
  add column if not exists silent boolean not null default false,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists last_push_at timestamptz;

alter table public.user_push_tokens drop constraint if exists user_push_tokens_token_length;
alter table public.user_push_tokens
  add constraint user_push_tokens_token_length check (char_length(token) between 20 and 4096);
alter table public.user_push_tokens drop constraint if exists user_push_tokens_platform_known;
alter table public.user_push_tokens
  add constraint user_push_tokens_platform_known check (platform in ('android', 'ios', 'web'));
alter table public.user_push_tokens drop constraint if exists user_push_tokens_muted_limit;
alter table public.user_push_tokens
  add constraint user_push_tokens_muted_limit check (cardinality(muted_chats) <= 1000);

create index if not exists user_push_tokens_user_idx on public.user_push_tokens (user_id);

alter table public.user_push_tokens enable row level security;

-- Only these policies: you can see and delete your own phones' tokens. Writes go through
-- caspian_register_push_token, so nobody sets last_push_at or claims a row by hand.
do $$
declare
  policy record;
begin
  for policy in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'user_push_tokens'
  loop
    execute format('drop policy if exists %I on public.user_push_tokens', policy.policyname);
  end loop;
end;
$$;

create policy "Own push tokens: read" on public.user_push_tokens
  for select to authenticated using (user_id = auth.uid());
create policy "Own push tokens: delete" on public.user_push_tokens
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.user_push_tokens from public, anon, authenticated;
grant select, delete on public.user_push_tokens to authenticated;
grant all on public.user_push_tokens to service_role;

-- Saves this phone's token for the signed-in account, with the chats muted on this phone and
-- whether its alerts are silent. A phone belongs to one account at a time, so the token moves to
-- whoever registers it last. Keeps an account's 10 most recently seen phones. Returns when a push
-- last reached this phone (null: never yet).
create or replace function public.caspian_register_push_token(
  p_token text,
  p_platform text default 'android',
  p_muted_chats text[] default '{}',
  p_silent boolean default false
)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_token text := btrim(coalesce(p_token, ''));
  v_platform text := coalesce(nullif(btrim(p_platform), ''), 'android');
  v_muted text[];
  v_last timestamptz;
begin
  if v_user is null then
    raise exception 'Sign in to get notifications.' using errcode = '42501';
  end if;
  if char_length(v_token) not between 20 and 4096 then
    raise exception 'This is not a push token.' using errcode = '22023';
  end if;
  if v_platform not in ('android', 'ios', 'web') then
    raise exception 'Unknown platform.' using errcode = '22023';
  end if;

  select coalesce(array_agg(key order by key), '{}')
    into v_muted
    from (
      select distinct lower(key) as key
      from unnest(coalesce(p_muted_chats, '{}')) as key
      where key ~* '^(user|group|community):[0-9a-f-]{36}$'
      limit 1000
    ) keys;

  delete from public.user_push_tokens where token = v_token and user_id <> v_user;

  insert into public.user_push_tokens as t (token, user_id, platform, muted_chats, silent, updated_at)
  values (v_token, v_user, v_platform, v_muted, coalesce(p_silent, false), now())
  on conflict (token) do update
    set platform = excluded.platform,
        muted_chats = excluded.muted_chats,
        silent = excluded.silent,
        updated_at = now()
  returning t.last_push_at into v_last;

  delete from public.user_push_tokens
  where user_id = v_user
    and token in (
      select token from public.user_push_tokens
      where user_id = v_user
      order by updated_at desc
      offset 10
    );

  return v_last;
end;
$$;

revoke all on function public.caspian_register_push_token(text, text, text[], boolean) from public, anon;
grant execute on function public.caspian_register_push_token(text, text, text[], boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Who to tell (called by the send-push Edge Function with the service role)

-- A new message in a few words, like the app's own alerts (messagePreview in useChatAlerts.js).
create or replace function public.caspian_push_preview(p_row jsonb)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_row->>'message_type' = 'poll' then 'Sent a poll'
    when p_row->>'message_type' = 'location' then 'Shared a location'
    when p_row->>'message_type' = 'trip' then 'Shared a trip'
    when p_row->>'message_type' = 'file' or p_row->>'media_type' = 'file' then 'Sent a document'
    when p_row->>'media_type' = 'audio' then 'Sent a voice note'
    when p_row->>'media_type' = 'video' then 'Sent a video'
    when p_row->>'media_type' = 'image' then
      case when coalesce(p_row->>'is_view_once', 'false') = 'true' then 'Sent a view once photo' else 'Sent a photo' end
    when nullif(p_row->>'shared_post_id', '') is not null then 'Shared a post'
    else coalesce(
      nullif(left(regexp_replace(btrim(coalesce(p_row->>'body', '')), '\s+', ' ', 'g'), 180), ''),
      'Sent a message'
    )
  end;
$$;

-- The phones to notify about one new message, with what to show. Skips the sender; people who
-- paused notifications or turned Messages off; people who blocked or muted the sender; phones
-- where this chat is muted; and messages older than 10 minutes (a retried or replayed call).
-- Names come from profiles (full name, else username), never from the account's email.
create or replace function public.caspian_push_targets(p_table text, p_id uuid)
returns table (token text, user_id uuid, chat_key text, title text, body text, channel text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_row jsonb;
  v_sender uuid;
  v_sender_name text;
  v_chat_key text;
  v_title text;
  v_body text;
  v_recipients uuid[];
begin
  if p_table = 'direct_messages' then
    select to_jsonb(m) into v_row from public.direct_messages m where m.id = p_id;
  elsif p_table = 'group_messages' then
    select to_jsonb(m) into v_row from public.group_messages m where m.id = p_id;
  elsif p_table = 'travel_community_messages' then
    select to_jsonb(m) into v_row from public.travel_community_messages m where m.id = p_id;
  else
    return;
  end if;
  if v_row is null or (v_row->>'created_at')::timestamptz < now() - interval '10 minutes' then
    return;
  end if;

  v_sender := coalesce(v_row->>'sender_id', v_row->>'user_id')::uuid;
  select coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.username), ''))
    into v_sender_name
    from public.profiles p where p.id = v_sender;
  v_sender_name := left(coalesce(v_sender_name, 'Traveller'), 60);
  v_body := public.caspian_push_preview(v_row);

  if p_table = 'direct_messages' then
    v_recipients := array[(v_row->>'recipient_id')::uuid];
    v_chat_key := 'user:' || v_sender;
    v_title := v_sender_name;
    if coalesce(v_row->>'is_request', 'false') = 'true' then
      v_body := 'Message request: ' || v_body;
    end if;
  elsif p_table = 'group_messages' then
    select array_agg(gm.user_id) into v_recipients
      from public.group_members gm where gm.group_id = (v_row->>'group_id')::uuid;
    select nullif(btrim(g.name), '') into v_title
      from public.group_chats g where g.id = (v_row->>'group_id')::uuid;
    v_chat_key := 'group:' || (v_row->>'group_id');
    v_title := coalesce(v_title, 'Group chat');
    v_body := v_sender_name || ': ' || v_body;
  else
    select array_agg(cm.user_id) into v_recipients
      from public.travel_community_members cm where cm.community_id = (v_row->>'community_id')::uuid;
    select nullif(btrim(c.name), '') into v_title
      from public.travel_communities c where c.id = (v_row->>'community_id')::uuid;
    v_chat_key := 'community:' || (v_row->>'community_id');
    v_title := coalesce(v_title, 'Community');
    v_body := v_sender_name || ': ' || v_body;
  end if;

  return query
    select t.token, t.user_id, v_chat_key, left(v_title, 120), left(v_body, 240),
           case when t.silent then 'messages_quiet' else 'messages' end
    from public.user_push_tokens t
    join public.profiles p on p.id = t.user_id
    where t.user_id = any(coalesce(v_recipients, '{}'))
      and t.user_id <> v_sender
      and not (v_chat_key = any(t.muted_chats))
      and coalesce(p.privacy_settings->'notifications'->>'paused', 'false') <> 'true'
      and coalesce(p.privacy_settings->'notifications'->>'direct_messages', 'true') <> 'false'
      and not (v_sender = any(coalesce(p.blocked_users, '{}')))
      and not (v_sender = any(coalesce(p.muted_users, '{}')))
    order by t.user_id, t.token;
end;
$$;

-- After sending: deletes tokens FCM no longer knows, and marks phones a push reached (at most
-- once an hour per phone).
create or replace function public.caspian_push_report(p_sent text[], p_invalid text[])
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  delete from public.user_push_tokens where token = any(coalesce(p_invalid, '{}'));
  update public.user_push_tokens
     set last_push_at = now()
   where token = any(coalesce(p_sent, '{}'))
     and (last_push_at is null or last_push_at < now() - interval '1 hour');
$$;

revoke all on function public.caspian_push_preview(jsonb) from public, anon, authenticated;
revoke all on function public.caspian_push_targets(text, uuid) from public, anon, authenticated;
revoke all on function public.caspian_push_report(text[], text[]) from public, anon, authenticated;
grant execute on function public.caspian_push_preview(jsonb) to service_role;
grant execute on function public.caspian_push_targets(text, uuid) to service_role;
grant execute on function public.caspian_push_report(text[], text[]) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Calling the function after each new message

-- Queues an HTTP call (pg_net sends it after the insert commits, outside the transaction). Only the
-- table and the message id leave the database; the function reads the rest itself. A missing
-- secret, a missing pg_net or any other problem never blocks the message.
create or replace function public.caspian_dispatch_push()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_secret text;
begin
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'send_push_url' limit 1;
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'send_push_secret' limit 1;
    if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
      return new;
    end if;
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('table', tg_table_name, 'id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
      timeout_milliseconds := 8000
    );
  exception when others then
    raise warning 'Push for % % was skipped: %', tg_table_name, new.id, sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.caspian_dispatch_push() from public, anon, authenticated;

do $$
declare
  target text;
begin
  foreach target in array array['direct_messages', 'group_messages', 'travel_community_messages'] loop
    if to_regclass('public.' || target) is not null then
      execute format('drop trigger if exists caspian_push_on_insert on public.%I', target);
      execute format(
        'create trigger caspian_push_on_insert after insert on public.%I for each row execute function public.caspian_dispatch_push()',
        target
      );
    end if;
  end loop;
end;
$$;
