-- Story likes: the heart next to "Reply to story…".
--
-- A like is a ❤️ row in public.story_reactions, the table that held the old emoji reactions.
-- Liking already works: the table allowed adding and changing a reaction. Two things were missing:
--   * taking a like back: nobody could delete from the table;
--   * telling the story's owner: nothing turned a like into a notification.
--
-- After this, people can remove their own reactions, and a like gives the owner a "liked your
-- story" notification (type 'story_like'), live like every other notification. It respects the
-- owner's "Pause all" and "Likes" settings and blocks, and the liker's activity setting, like post
-- likes do. One notification per person per story; taking the like back removes it.
--
-- Run it after 20261226000000_follow_notifications.sql: both replace the notification type
-- check, and this one includes 'follow'. Safe to run more than once.

drop policy if exists "Users can remove their own story reactions" on public.story_reactions;
create policy "Users can remove their own story reactions"
  on public.story_reactions for delete to authenticated
  using (user_id = auth.uid());

grant delete on public.story_reactions to authenticated;

alter table public.notifications
  add column if not exists story_id uuid references public.stories(id) on delete cascade;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications drop constraint if exists notifications_target_present;

alter table public.notifications
  add constraint notifications_type_check
    check (type in ('like', 'comment', 'follow', 'story_like', 'trip_request', 'trip_request_accepted', 'trip_request_declined')),
  add constraint notifications_target_present
    check (
      (type in ('like', 'comment') and post_id is not null)
      or (type = 'follow' and actor_id is not null)
      or (type = 'story_like' and story_id is not null)
      or (type in ('trip_request', 'trip_request_accepted', 'trip_request_declined') and trip_id is not null)
    );

create unique index if not exists notifications_story_like_once_idx
  on public.notifications (story_id, actor_id)
  where type = 'story_like';

create or replace function public.caspian_notify_story_like()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  heart constant text := U&'\2764\FE0F';
  story_owner_id uuid;
  recipient_settings jsonb;
  recipient_blocked uuid[];
  actor_settings jsonb;
  actor_username text;
  actor_avatar text;
begin
  -- A like taken back (deleted, or changed to another emoji) takes its notification with it.
  if tg_op <> 'INSERT' and old.emoji = heart and (tg_op = 'DELETE' or new.emoji <> heart) then
    delete from public.notifications n
    where n.type = 'story_like' and n.story_id = old.story_id and n.actor_id = old.user_id;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.emoji <> heart or (tg_op = 'UPDATE' and old.emoji = heart) then
    return new;
  end if;

  select s.user_id into story_owner_id
  from public.stories s where s.id = new.story_id;
  if story_owner_id is null or story_owner_id = new.user_id then
    return new;
  end if;
  select p.privacy_settings into actor_settings
  from public.profiles p where p.id = new.user_id;
  if coalesce(actor_settings ->> 'activity_feed', 'true') = 'false' then
    return new;
  end if;
  select p.privacy_settings, p.blocked_users into recipient_settings, recipient_blocked
  from public.profiles p where p.id = story_owner_id;
  if coalesce(recipient_settings -> 'notifications' ->> 'paused', 'false') = 'true'
    or coalesce(recipient_settings -> 'notifications' ->> 'likes', 'true') = 'false'
    or new.user_id = any(coalesce(recipient_blocked, '{}'::uuid[])) then
    return new;
  end if;
  select nullif(trim(p.username), ''), p.avatar_url
    into actor_username, actor_avatar
    from public.profiles p where p.id = new.user_id;
  actor_username := coalesce(actor_username, 'member_' || left(replace(new.user_id::text, '-', ''), 12));
  insert into public.notifications (
    recipient_id, actor_id, actor_username, actor_avatar, type, story_id, "text"
  ) values (
    story_owner_id, new.user_id, actor_username, actor_avatar, 'story_like', new.story_id, 'liked your story'
  )
  on conflict (story_id, actor_id) where type = 'story_like' do nothing;
  return new;
end;
$$;

revoke all on function public.caspian_notify_story_like() from public, anon, authenticated;

drop trigger if exists caspian_notify_story_like on public.story_reactions;
create trigger caspian_notify_story_like
  after insert or update of emoji or delete on public.story_reactions
  for each row execute function public.caspian_notify_story_like();

notify pgrst, 'reload schema';
