-- Tag people in a Reel (with an in-app and push notice) and link a Reel to one of your trips.
-- Additive. Reel tags follow the same rules as post tags.

create table if not exists public.reel_tags (
  reel_id uuid not null references public.reels(id) on delete cascade,
  tagged_user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  status text not null default 'accepted' check (status in ('accepted', 'pending')),
  created_at timestamptz not null default now(),
  primary key (reel_id, tagged_user_id)
);
create index if not exists reel_tags_user_idx on public.reel_tags (tagged_user_id, created_at desc);

create or replace function public.caspian_prepare_reel_tag()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null then
    new.created_by := auth.uid();
  end if;
  new.created_at := now();
  new.status := case
    when exists (select 1 from public.profiles t where t.id = new.tagged_user_id
      and coalesce(t.privacy_settings ->> 'manual_tag_approval', 'false') = 'true') then 'pending'
    else 'accepted'
  end;
  if (select count(*) from public.reel_tags rt where rt.reel_id = new.reel_id) >= 20 then
    raise exception 'You can tag up to 20 people in a Reel.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.caspian_prepare_reel_tag() from public, anon, authenticated;
drop trigger if exists caspian_prepare_reel_tag on public.reel_tags;
create trigger caspian_prepare_reel_tag before insert on public.reel_tags
  for each row execute function public.caspian_prepare_reel_tag();

-- Only the Reel's owner tags, only people who allow it, never across a block, and only people
-- who can watch the Reel.
create or replace function public.caspian_reel_tag_ok(p_reel uuid, p_person uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and p_person <> auth.uid()
    and exists (select 1 from public.reels r where r.id = p_reel and r.user_id = auth.uid())
    and not public.caspian_users_blocked(p_person, auth.uid())
    and public.caspian_mention_allowed(p_person, auth.uid())
    and public.caspian_reel_visible_to(p_person, p_reel);
$$;
revoke all on function public.caspian_reel_tag_ok(uuid, uuid) from public, anon;
grant execute on function public.caspian_reel_tag_ok(uuid, uuid) to authenticated;

alter table public.reel_tags enable row level security;
revoke all on public.reel_tags from public, anon, authenticated;
grant select, insert, delete on public.reel_tags to authenticated;
grant update (status) on public.reel_tags to authenticated;

drop policy if exists "Members read reel tags" on public.reel_tags;
create policy "Members read reel tags" on public.reel_tags for select to authenticated
  using (exists (select 1 from public.reels r where r.id = reel_tags.reel_id)
    and (status = 'accepted' or tagged_user_id = auth.uid() or created_by = auth.uid()));
drop policy if exists "Reel owners tag people" on public.reel_tags;
create policy "Reel owners tag people" on public.reel_tags for insert to authenticated
  with check (created_by = auth.uid() and public.caspian_reel_tag_ok(reel_id, tagged_user_id));
drop policy if exists "Remove reel tags" on public.reel_tags;
create policy "Remove reel tags" on public.reel_tags for delete to authenticated
  using (created_by = auth.uid() or tagged_user_id = auth.uid());
drop policy if exists "Tagged people approve reel tags" on public.reel_tags;
create policy "Tagged people approve reel tags" on public.reel_tags for update to authenticated
  using (tagged_user_id = auth.uid()) with check (tagged_user_id = auth.uid() and status = 'accepted');

-- ---- Notice
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'like', 'comment', 'follow', 'story_like', 'trip_request', 'trip_request_accepted', 'trip_request_declined',
  'reel_like', 'reel_comment', 'reel_reply', 'reel_mention', 'reel_new', 'post_reply', 'post_mention',
  'post_tag', 'comment_like', 'verification_approved', 'verification_rejected', 'verification_revoked',
  'verification_submitted', 'reel_tag'
]));
alter table public.notifications drop constraint if exists notifications_target_present;
alter table public.notifications add constraint notifications_target_present check (
  (type = any (array['like', 'comment', 'post_mention', 'post_tag']) and post_id is not null)
  or (type = any (array['post_reply', 'comment_like']) and post_id is not null and post_comment_id is not null)
  or (type = 'follow' and actor_id is not null)
  or (type = 'story_like' and story_id is not null)
  or (type = any (array['trip_request', 'trip_request_accepted', 'trip_request_declined']) and trip_id is not null)
  or (type = any (array['reel_like', 'reel_new', 'reel_mention', 'reel_tag']) and reel_id is not null)
  or (type = any (array['reel_comment', 'reel_reply']) and reel_id is not null and reel_comment_id is not null)
  or (type = any (array['verification_approved', 'verification_rejected', 'verification_revoked', 'verification_submitted']))
);
create unique index if not exists notifications_reel_tag_once_idx
  on public.notifications (reel_id, recipient_id) where type = 'reel_tag';
drop policy if exists "Reel tag notices come only from the database" on public.notifications;
create policy "Reel tag notices come only from the database" on public.notifications
  as restrictive for insert to anon, authenticated with check (type <> 'reel_tag');

create or replace function public.caspian_notice_pref(p_type text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select case p_type
    when 'like' then 'likes'
    when 'story_like' then 'likes'
    when 'comment_like' then 'likes'
    when 'reel_like' then 'likes'
    when 'comment' then 'comments'
    when 'post_reply' then 'comments'
    when 'reel_comment' then 'comments'
    when 'reel_reply' then 'comments'
    when 'post_mention' then 'mentions'
    when 'post_tag' then 'mentions'
    when 'reel_mention' then 'mentions'
    when 'reel_tag' then 'mentions'
    when 'follow' then 'new_followers'
    when 'reel_new' then 'new_reels'
    when 'trip_request' then 'trip_requests'
    when 'trip_request_accepted' then 'trip_requests'
    when 'trip_request_declined' then 'trip_requests'
  end;
$$;

create or replace function public.caspian_push_activity_targets(p_ids uuid[])
returns table (token text, user_id uuid, tag text, title text, body text, channel text, data jsonb)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.token, t.user_id, 'notification:' || n.id,
         case
           when n.type in ('like', 'reel_like', 'story_like', 'comment_like') then 'New like'
           when n.type in ('comment', 'reel_comment') then 'New comment'
           when n.type in ('post_reply', 'reel_reply') then 'New reply'
           when n.type in ('post_mention', 'reel_mention') then 'New mention'
           when n.type in ('post_tag', 'reel_tag') then 'New tag'
           when n.type = 'follow' then 'New follower'
           when n.type = 'reel_new' then 'New Reel'
           when n.type = 'trip_request' then 'Trip join request'
           when n.type = 'trip_request_accepted' then 'Trip request accepted'
           when n.type = 'trip_request_declined' then 'Trip request declined'
           else 'Caspian'
         end,
         left(
           case when n.type like 'trip\_%' then n."text" else n.actor_username || ' ' || n."text" end,
           240
         ),
         'activity',
         jsonb_build_object(
           'kind', 'notification',
           'id', n.id::text,
           'type', n.type,
           'post_id', coalesce(n.post_id::text, ''),
           'post_comment_id', coalesce(n.post_comment_id::text, ''),
           'story_id', coalesce(n.story_id::text, ''),
           'trip_id', coalesce(n.trip_id::text, ''),
           'reel_id', coalesce(n.reel_id::text, ''),
           'reel_comment_id', coalesce(n.reel_comment_id::text, ''),
           'actor_id', n.actor_id::text
         )
  from public.notifications n
  join public.profiles p on p.id = n.recipient_id
  join public.user_push_tokens t on t.user_id = n.recipient_id
  where n.id = any(coalesce(p_ids, '{}'))
    and not n.is_read
    and n.created_at >= now() - interval '10 minutes'
    and public.caspian_reel_notice_allowed(n.recipient_id, n.actor_id, public.caspian_notice_pref(n.type))
    and (
      n.type in ('reel_new', 'trip_request', 'trip_request_accepted', 'trip_request_declined')
      or (
        (
          coalesce(p.privacy_settings -> 'notifications' ->> 'only_verified', 'false') <> 'true'
          or exists (select 1 from public.profiles a where a.id = n.actor_id and coalesce(a.is_verified, false))
        )
        and (
          coalesce(p.privacy_settings -> 'notifications' ->> 'only_following', 'false') <> 'true'
          or exists (
            select 1 from public.follows f
            where f.follower_id = n.recipient_id and f.following_id = n.actor_id and f.status = 'accepted'
          )
        )
      )
    )
  order by n.created_at, t.token
  limit 2000;
$$;

create or replace function public.caspian_notify_reel_tag()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    if public.caspian_reel_notice_allowed(new.tagged_user_id, new.created_by, 'mentions') then
      perform public.caspian_add_reel_notice(new.tagged_user_id, new.created_by, 'reel_tag', new.reel_id, null,
        'tagged you in a Reel');
    end if;
  exception when others then
    raise warning 'Reel tag notice was skipped: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.caspian_notify_reel_tag() from public, anon, authenticated;
drop trigger if exists caspian_notify_reel_tag on public.reel_tags;
create trigger caspian_notify_reel_tag after insert on public.reel_tags
  for each row execute function public.caspian_notify_reel_tag();

-- A removed tag takes its notice with it.
create or replace function public.caspian_unnotify_reel_tag()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.notifications n
  where n.type = 'reel_tag' and n.reel_id = old.reel_id and n.recipient_id = old.tagged_user_id;
  return old;
end;
$$;
revoke all on function public.caspian_unnotify_reel_tag() from public, anon, authenticated;
drop trigger if exists caspian_unnotify_reel_tag on public.reel_tags;
create trigger caspian_unnotify_reel_tag after delete on public.reel_tags
  for each row execute function public.caspian_unnotify_reel_tag();

-- ---- A Reel's linked trip: one the author created or joined.
alter table public.reels add column if not exists trip_id uuid references public.trips(id) on delete set null;

create or replace function public.caspian_check_reel_trip()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.trip_id is not null and (tg_op = 'INSERT' or new.trip_id is distinct from old.trip_id) and not exists (
    select 1 from public.trips t where t.id = new.trip_id and (t.creator_id = new.user_id
      or exists (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = new.user_id))
  ) then
    raise exception 'You can link a trip you created or joined.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.caspian_check_reel_trip() from public, anon, authenticated;
drop trigger if exists caspian_check_reel_trip on public.reels;
create trigger caspian_check_reel_trip before insert or update of trip_id on public.reels
  for each row execute function public.caspian_check_reel_trip();

notify pgrst, 'reload schema';
