create extension if not exists pgcrypto;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  actor_username text not null,
  actor_avatar text,
  type text not null check (type in ('like', 'comment')),
  post_id uuid not null references public.posts(id) on delete cascade,
  "text" text not null check (char_length("text") <= 300),
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_recipient_created_idx
  on public.notifications (recipient_id, created_at desc);

create index if not exists notifications_unread_recipient_idx
  on public.notifications (recipient_id)
  where is_read = false;

alter table public.notifications enable row level security;

drop policy if exists "Users can read their own notifications" on public.notifications;
create policy "Users can read their own notifications"
  on public.notifications for select to authenticated
  using (recipient_id = auth.uid());

drop policy if exists "Users can mark their own notifications read" on public.notifications;
create policy "Users can mark their own notifications read"
  on public.notifications for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (is_read) on public.notifications to authenticated;

create or replace function public.caspian_notify_post_activity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  post_owner_id uuid;
  actor_username text;
  actor_avatar text;
  activity_type text;
  activity_text text;
begin
  select p.user_id
    into post_owner_id
    from public.posts p
    where p.id = new.post_id;

  if post_owner_id is null or post_owner_id = new.user_id then
    return new;
  end if;

  select nullif(trim(p.username), ''), p.avatar_url
    into actor_username, actor_avatar
    from public.profiles p
    where p.id = new.user_id;

  actor_username := coalesce(
    actor_username,
    'member_' || left(replace(new.user_id::text, '-', ''), 12)
  );

  if tg_table_name = 'post_likes' then
    activity_type := 'like';
    activity_text := 'liked your post';
  else
    activity_type := 'comment';
    activity_text := 'commented: ' || left(coalesce(to_jsonb(new) ->> 'body', ''), 260);
  end if;

  insert into public.notifications (
    recipient_id,
    actor_id,
    actor_username,
    actor_avatar,
    type,
    post_id,
    "text"
  ) values (
    post_owner_id,
    new.user_id,
    actor_username,
    actor_avatar,
    activity_type,
    new.post_id,
    activity_text
  );

  return new;
end;
$$;

revoke all on function public.caspian_notify_post_activity() from public, anon, authenticated;

drop trigger if exists caspian_post_like_notification on public.post_likes;
create trigger caspian_post_like_notification
  after insert on public.post_likes
  for each row execute function public.caspian_notify_post_activity();

drop trigger if exists caspian_post_comment_notification on public.post_comments;
create trigger caspian_post_comment_notification
  after insert on public.post_comments
  for each row execute function public.caspian_notify_post_activity();

do $$
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) and not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end
$$;
