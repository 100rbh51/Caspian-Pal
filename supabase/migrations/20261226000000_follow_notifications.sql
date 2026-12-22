-- "New follower" notifications.
--
-- Following a public account inserts an accepted row into public.follows; the person followed now
-- gets a notification (type 'follow'), live like every other notification. Requests to follow a
-- private account are not included: they already show in the notification panel as requests.
--
-- Respects the recipient's "Pause all" and "New followers" settings and the follower's activity
-- setting, like the like and comment notifications. Each person is notified about the same
-- follower once, so unfollowing and following again does not notify again.

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications drop constraint if exists notifications_target_present;

alter table public.notifications
  add constraint notifications_type_check
    check (type in ('like', 'comment', 'follow', 'trip_request', 'trip_request_accepted', 'trip_request_declined')),
  add constraint notifications_target_present
    check (
      (type in ('like', 'comment') and post_id is not null)
      or (type = 'follow' and actor_id is not null)
      or (type in ('trip_request', 'trip_request_accepted', 'trip_request_declined') and trip_id is not null)
    );

create unique index if not exists notifications_follow_once_idx
  on public.notifications (recipient_id, actor_id)
  where type = 'follow';

create or replace function public.caspian_notify_new_follower()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recipient_settings jsonb;
  recipient_blocked uuid[];
  actor_settings jsonb;
  actor_username text;
  actor_avatar text;
begin
  if coalesce(new.status, 'accepted') <> 'accepted' or new.follower_id = new.following_id then
    return new;
  end if;
  select p.privacy_settings into actor_settings
  from public.profiles p where p.id = new.follower_id;
  if coalesce(actor_settings ->> 'activity_feed', 'true') = 'false' then
    return new;
  end if;
  select p.privacy_settings, p.blocked_users into recipient_settings, recipient_blocked
  from public.profiles p where p.id = new.following_id;
  if coalesce(recipient_settings -> 'notifications' ->> 'paused', 'false') = 'true'
    or coalesce(recipient_settings -> 'notifications' ->> 'new_followers', 'true') = 'false'
    or new.follower_id = any(coalesce(recipient_blocked, '{}'::uuid[])) then
    return new;
  end if;
  select nullif(trim(p.username), ''), p.avatar_url
    into actor_username, actor_avatar
    from public.profiles p where p.id = new.follower_id;
  actor_username := coalesce(actor_username, 'member_' || left(replace(new.follower_id::text, '-', ''), 12));
  insert into public.notifications (
    recipient_id, actor_id, actor_username, actor_avatar, type, "text"
  ) values (
    new.following_id, new.follower_id, actor_username, actor_avatar, 'follow', 'started following you'
  )
  on conflict (recipient_id, actor_id) where type = 'follow' do nothing;
  return new;
end;
$$;

revoke all on function public.caspian_notify_new_follower() from public, anon, authenticated;

drop trigger if exists caspian_notify_new_follower on public.follows;
create trigger caspian_notify_new_follower
  after insert on public.follows
  for each row execute function public.caspian_notify_new_follower();

notify pgrst, 'reload schema';
