-- Reels phase 3: activity notifications, editing a Reel after posting, @mention suggestions and
-- trending hashtags and audio.
--
-- 1. Reel notifications. Database triggers write them into public.notifications:
--      reel_like     someone liked your Reel (removed again if they unlike it)
--      reel_comment  someone commented on your Reel
--      reel_reply    someone replied to your comment
--      reel_mention  someone mentioned you in a Reel's caption or in a comment
--      reel_new      someone you follow posted a new Reel
--    Nobody is told about their own actions. Nothing is sent between people who blocked each
--    other, to someone who muted the person, to someone who muted the creator's Reels (for new
--    Reels), or while notifications are paused or that kind is turned off. Hidden comments and
--    comments from people the creator restricted notify no one. Likes and comments respect the
--    actor's "Share likes and comments as activity" setting, and mentions respect the mentioned
--    person's "Who can tag and mention you". Only the database can write these types.
-- 2. Phones get them as push notifications through the existing send-push Edge Function: one
--    call per statement with the new notification ids, and caspian_push_activity_targets picks
--    the phones (service role only).
-- 3. update_reel_details: the owner edits caption (hashtags follow it), category and visibility.
--    Private accounts always post for followers only.
-- 4. caspian_mention_suggestions for @ autocomplete, get_reels_trending for discovery chips.
-- 5. Drops get_reel_vote_results, which nothing uses.
--
-- Safe to run more than once. Run after 20261231080000_reels_phase2.sql.

-- ---------------------------------------------------------------------------------------------
-- 1. Notification columns and types
-- ---------------------------------------------------------------------------------------------

alter table public.notifications
  add column if not exists reel_id uuid references public.reels(id) on delete cascade,
  add column if not exists reel_comment_id uuid references public.reel_comments(id) on delete cascade;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications drop constraint if exists notifications_target_present;

alter table public.notifications
  add constraint notifications_type_check
    check (type in (
      'like', 'comment', 'follow', 'story_like', 'trip_request', 'trip_request_accepted', 'trip_request_declined',
      'reel_like', 'reel_comment', 'reel_reply', 'reel_mention', 'reel_new'
    )),
  add constraint notifications_target_present
    check (
      (type in ('like', 'comment') and post_id is not null)
      or (type = 'follow' and actor_id is not null)
      or (type = 'story_like' and story_id is not null)
      or (type in ('trip_request', 'trip_request_accepted', 'trip_request_declined') and trip_id is not null)
      or (type in ('reel_like', 'reel_new', 'reel_mention') and reel_id is not null)
      or (type in ('reel_comment', 'reel_reply') and reel_id is not null and reel_comment_id is not null)
    );

create index if not exists notifications_reel_idx
  on public.notifications (reel_id) where reel_id is not null;
create index if not exists notifications_reel_comment_idx
  on public.notifications (reel_comment_id) where reel_comment_id is not null;
-- One like notice per person and Reel; one notice per comment and person; one "new Reel" and one
-- caption mention per Reel and person.
create unique index if not exists notifications_reel_like_once_idx
  on public.notifications (reel_id, actor_id) where type = 'reel_like';
create unique index if not exists notifications_reel_comment_once_idx
  on public.notifications (reel_comment_id, recipient_id) where reel_comment_id is not null;
create unique index if not exists notifications_reel_once_idx
  on public.notifications (reel_id, recipient_id, type)
  where type in ('reel_new', 'reel_mention') and reel_comment_id is null;

-- Members can't write Reel notifications themselves, whatever other insert policies allow.
drop policy if exists "Reel notifications come only from the database" on public.notifications;
create policy "Reel notifications come only from the database"
  on public.notifications as restrictive for insert to anon, authenticated
  with check (type not in ('reel_like', 'reel_comment', 'reel_reply', 'reel_mention', 'reel_new'));

-- ---------------------------------------------------------------------------------------------
-- 2. Rules for who is told
-- ---------------------------------------------------------------------------------------------

-- Blocked in either direction, between any two members.
create or replace function public.caspian_users_blocked(p_one uuid, p_two uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_one is not null and p_two is not null and p_one <> p_two
    and (
      exists (select 1 from public.profiles p where p.id = p_one and coalesce(p.blocked_users, '{}') @> array[p_two])
      or exists (select 1 from public.profiles p where p.id = p_two and coalesce(p.blocked_users, '{}') @> array[p_one])
      or exists (
        select 1 from public.blocked_users b
        where (b.user_id = p_one and b.blocked_user_id = p_two)
           or (b.user_id = p_two and b.blocked_user_id = p_one)
      )
    );
$$;

-- caspian_can_view_reel for any member (not only the signed-in one).
create or replace function public.caspian_reel_visible_to(p_viewer uuid, p_reel uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select r.user_id = p_viewer or (
      coalesce(r.visibility, 'public') <> 'private'
      and not public.caspian_users_blocked(p_viewer, r.user_id)
      and case
        when coalesce(o.is_private, false) or r.visibility = 'followers' then follow_state.follows_owner
        else not coalesce(r.trial_reel, false) or not follow_state.follows_owner
      end
    )
    from public.reels r
    join public.profiles o on o.id = r.user_id
    cross join lateral (
      select exists (
        select 1 from public.follows f
        where f.follower_id = p_viewer and f.following_id = r.user_id and f.status = 'accepted'
      ) as follows_owner
    ) follow_state
    where r.id = p_reel and p_viewer is not null
  ), false);
$$;

-- The notification setting for each Reel notification type.
create or replace function public.caspian_reel_notice_pref(p_type text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select case p_type
    when 'reel_like' then 'likes'
    when 'reel_comment' then 'comments'
    when 'reel_reply' then 'comments'
    when 'reel_mention' then 'mentions'
    when 'reel_new' then 'new_reels'
  end;
$$;

-- May this person be told about something the actor did? Not about their own actions, not while
-- paused or with that kind turned off, not about someone they muted, not across a block.
create or replace function public.caspian_reel_notice_allowed(p_recipient uuid, p_actor uuid, p_pref text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_recipient is not null and p_actor is not null and p_recipient <> p_actor
    and exists (
      select 1 from public.profiles r
      where r.id = p_recipient
        and coalesce(r.privacy_settings -> 'notifications' ->> 'paused', 'false') <> 'true'
        and (p_pref is null or coalesce(r.privacy_settings -> 'notifications' ->> p_pref, 'true') <> 'false')
        and not (coalesce(r.muted_users, '{}') @> array[p_actor])
    )
    and not public.caspian_users_blocked(p_recipient, p_actor);
$$;

-- Settings → Privacy → Who can tag and mention you.
create or replace function public.caspian_mention_allowed(p_recipient uuid, p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles r
    where r.id = p_recipient
      and case coalesce(r.privacy_settings ->> 'tagging', 'everyone')
        when 'everyone' then true
        when 'people_you_follow' then exists (
          select 1 from public.follows f
          where f.follower_id = p_recipient and f.following_id = p_actor and f.status = 'accepted'
        )
        else false
      end
  );
$$;

-- Settings → Privacy → Share likes and comments as activity.
create or replace function public.caspian_activity_shared(p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select p.privacy_settings ->> 'activity_feed' from public.profiles p where p.id = p_actor), 'true') <> 'false';
$$;

-- The @usernames in a text, lowercase, each once, in order, at most 10. Same rule as the app:
-- an @ right after a letter, digit, _, . or @ is not a mention, and trailing dots are dropped.
create or replace function public.caspian_mentioned_usernames(p_text text)
returns text[]
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(array_agg(picked.name order by picked.first_at), '{}'::text[])
  from (
    select names.name, min(names.position) as first_at
    from (
      select lower(regexp_replace(found.match[2], '\.+$', '')) as name, found.position
      from regexp_matches(coalesce(p_text, ''), '(^|[^[:alnum:]_.@])@([[:alnum:]_.]{1,50})', 'g')
        with ordinality as found(match, position)
    ) names
    where names.name <> ''
    group by names.name
    order by min(names.position)
    limit 10
  ) picked;
$$;

-- Writes one Reel notification, named after the actor's profile (never their email).
create or replace function public.caspian_add_reel_notice(
  p_recipient uuid, p_actor uuid, p_type text, p_reel uuid, p_comment uuid, p_text text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_avatar text;
begin
  select nullif(btrim(p.username), ''), p.avatar_url into v_name, v_avatar
  from public.profiles p where p.id = p_actor;
  insert into public.notifications (
    recipient_id, actor_id, actor_username, actor_avatar, type, reel_id, reel_comment_id, "text"
  ) values (
    p_recipient, p_actor, coalesce(v_name, 'member_' || left(replace(p_actor::text, '-', ''), 12)), v_avatar,
    p_type, p_reel, p_comment, left(p_text, 300)
  )
  on conflict do nothing;
end;
$$;

-- A comment or caption in a line, for notification text.
create or replace function public.caspian_notice_excerpt(p_text text, p_length integer)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select nullif(left(regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g'), p_length), '');
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Triggers
-- ---------------------------------------------------------------------------------------------

-- A like tells the creator; an unlike takes that notice back. A problem here never blocks the like.
create or replace function public.caspian_notify_reel_like()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
begin
  begin
    if tg_op = 'DELETE' then
      delete from public.notifications n
      where n.type = 'reel_like' and n.reel_id = old.reel_id and n.actor_id = old.user_id;
      return old;
    end if;
    select r.user_id into v_owner from public.reels r where r.id = new.reel_id;
    if v_owner is not null
      and public.caspian_activity_shared(new.user_id)
      and public.caspian_reel_notice_allowed(v_owner, new.user_id, 'likes') then
      perform public.caspian_add_reel_notice(v_owner, new.user_id, 'reel_like', new.reel_id, null, 'liked your Reel');
    end if;
  exception when others then
    raise warning 'Reel like notification was skipped: %', sqlerrm;
  end;
  return coalesce(new, old);
end;
$$;

drop trigger if exists caspian_notify_reel_like on public.reel_likes;
create trigger caspian_notify_reel_like
  after insert or delete on public.reel_likes
  for each row execute function public.caspian_notify_reel_like();

-- A comment tells the author of the comment it replies to, the creator, and the people it
-- mentions: each person once, in that order.
create or replace function public.caspian_notify_reel_comment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_parent_author uuid;
  v_body text;
  v_told uuid[] := '{}';
  v_target uuid;
begin
  begin
    if coalesce(new.is_hidden, false) or not public.caspian_activity_shared(new.user_id) then
      return new;
    end if;
    select r.user_id into v_owner from public.reels r where r.id = new.reel_id;
    if v_owner is null then
      return new;
    end if;
    -- Restricted by the creator: only the writer and the creator see it, and nobody is told.
    if exists (
      select 1 from public.profiles o
      where o.id = v_owner and coalesce(o.restricted_users, '{}') @> array[new.user_id]
    ) then
      return new;
    end if;
    v_body := coalesce(public.caspian_notice_excerpt(new.body, 200), '');

    if new.parent_id is not null then
      select c.user_id into v_parent_author from public.reel_comments c where c.id = new.parent_id;
      if v_parent_author is not null and v_parent_author <> new.user_id then
        if public.caspian_reel_notice_allowed(v_parent_author, new.user_id, 'comments')
          and public.caspian_reel_visible_to(v_parent_author, new.reel_id) then
          perform public.caspian_add_reel_notice(v_parent_author, new.user_id, 'reel_reply', new.reel_id, new.id,
            'replied to your comment: ' || v_body);
        end if;
        -- A reply starts with @their name; that mention is the reply itself.
        v_told := v_told || v_parent_author;
      end if;
    end if;

    if v_owner <> new.user_id and not (v_owner = any(v_told)) then
      if public.caspian_reel_notice_allowed(v_owner, new.user_id, 'comments') then
        perform public.caspian_add_reel_notice(v_owner, new.user_id, 'reel_comment', new.reel_id, new.id,
          'commented on your Reel: ' || v_body);
      end if;
      v_told := v_told || v_owner;
    end if;

    for v_target in
      select p.id from public.profiles p
      where lower(btrim(p.username)) = any(public.caspian_mentioned_usernames(new.body))
    loop
      if v_target <> new.user_id and not (v_target = any(v_told))
        and public.caspian_reel_notice_allowed(v_target, new.user_id, 'mentions')
        and public.caspian_mention_allowed(v_target, new.user_id)
        and public.caspian_reel_visible_to(v_target, new.reel_id) then
        perform public.caspian_add_reel_notice(v_target, new.user_id, 'reel_mention', new.reel_id, new.id,
          'mentioned you in a comment: ' || v_body);
        v_told := v_told || v_target;
      end if;
    end loop;
  exception when others then
    raise warning 'Reel comment notification was skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists caspian_notify_reel_comment on public.reel_comments;
create trigger caspian_notify_reel_comment
  after insert on public.reel_comments
  for each row execute function public.caspian_notify_reel_comment();

-- A new Reel tells the people its caption mentions, then the creator's followers (newest 2,000)
-- unless they muted the creator's Reels. Trial Reels go to non-followers, so followers aren't
-- told; private Reels tell no one. An edited caption tells only people newly mentioned.
create or replace function public.caspian_notify_reel_post()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_excerpt text;
  v_names text[];
  v_target uuid;
  v_name text;
  v_avatar text;
begin
  begin
    if coalesce(new.visibility, 'public') = 'private' then
      return new;
    end if;
    if tg_op = 'UPDATE' and new.caption is not distinct from old.caption then
      return new;
    end if;
    v_excerpt := public.caspian_notice_excerpt(new.caption, 120);
    v_names := public.caspian_mentioned_usernames(new.caption);
    if tg_op = 'UPDATE' then
      v_names := array(
        select name from unnest(v_names) as name
        where not (name = any(public.caspian_mentioned_usernames(old.caption)))
      );
    end if;

    for v_target in
      select p.id from public.profiles p where lower(btrim(p.username)) = any(v_names)
    loop
      if public.caspian_reel_notice_allowed(v_target, new.user_id, 'mentions')
        and public.caspian_mention_allowed(v_target, new.user_id)
        and public.caspian_reel_visible_to(v_target, new.id) then
        perform public.caspian_add_reel_notice(v_target, new.user_id, 'reel_mention', new.id, null,
          'mentioned you in a Reel' || coalesce(': ' || v_excerpt, ''));
      end if;
    end loop;

    if tg_op = 'INSERT' and not coalesce(new.trial_reel, false) then
      select nullif(btrim(p.username), ''), p.avatar_url into v_name, v_avatar
      from public.profiles p where p.id = new.user_id;
      insert into public.notifications (recipient_id, actor_id, actor_username, actor_avatar, type, reel_id, "text")
      select f.follower_id, new.user_id,
             coalesce(v_name, 'member_' || left(replace(new.user_id::text, '-', ''), 12)), v_avatar,
             'reel_new', new.id, left('posted a new Reel' || coalesce(': ' || v_excerpt, ''), 300)
      from public.follows f
      where f.following_id = new.user_id
        and f.status = 'accepted'
        and f.follower_id <> new.user_id
        and public.caspian_reel_notice_allowed(f.follower_id, new.user_id, 'new_reels')
        and not exists (
          select 1 from public.reel_feedback rf
          where rf.user_id = f.follower_id and rf.feedback_type = 'mute_creator' and rf.creator_id = new.user_id
        )
        and not exists (
          select 1 from public.notifications n where n.reel_id = new.id and n.recipient_id = f.follower_id
        )
      order by f.created_at desc
      limit 2000
      on conflict do nothing;
    end if;
  exception when others then
    raise warning 'New Reel notification was skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists caspian_notify_reel_post on public.reels;
create trigger caspian_notify_reel_post
  after insert or update of caption on public.reels
  for each row execute function public.caspian_notify_reel_post();

-- ---------------------------------------------------------------------------------------------
-- 4. Push for Reel notifications (send-push Edge Function)
-- ---------------------------------------------------------------------------------------------

-- The phones to tell about new Reel notifications, with what to show and what a tap opens.
-- Skips notices already read or older than 10 minutes, and applies the same rules as the app:
-- pause, each kind's setting, mutes and blocks, and the "only verified" and "only people you
-- follow" filters (new Reels always come from people you follow).
create or replace function public.caspian_push_activity_targets(p_ids uuid[])
returns table (token text, user_id uuid, tag text, title text, body text, channel text, data jsonb)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.token, t.user_id, 'notification:' || n.id,
         case n.type
           when 'reel_like' then 'New like'
           when 'reel_comment' then 'New comment'
           when 'reel_reply' then 'New reply'
           when 'reel_mention' then 'New mention'
           else 'New Reel'
         end,
         left('@' || n.actor_username || ' ' || n."text", 240),
         'activity',
         jsonb_build_object(
           'kind', 'notification',
           'id', n.id::text,
           'type', n.type,
           'reel_id', coalesce(n.reel_id::text, ''),
           'reel_comment_id', coalesce(n.reel_comment_id::text, ''),
           'actor_id', n.actor_id::text
         )
  from public.notifications n
  join public.profiles p on p.id = n.recipient_id
  join public.user_push_tokens t on t.user_id = n.recipient_id
  where n.id = any(coalesce(p_ids, '{}'))
    and n.type in ('reel_like', 'reel_comment', 'reel_reply', 'reel_mention', 'reel_new')
    and not n.is_read
    and n.created_at >= now() - interval '10 minutes'
    and public.caspian_reel_notice_allowed(n.recipient_id, n.actor_id, public.caspian_reel_notice_pref(n.type))
    and (
      n.type = 'reel_new'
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

-- Queues one call to send-push per statement (in batches of 500 ids) for new Reel notifications.
-- Like caspian_dispatch_push, it does nothing until the Vault secrets exist and never blocks
-- the insert.
create or replace function public.caspian_dispatch_activity_push()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
  v_url text;
  v_secret text;
  v_from integer := 1;
begin
  begin
    select array_agg(added.id order by added.created_at, added.id) into v_ids
    from caspian_added_notifications added
    where added.type in ('reel_like', 'reel_comment', 'reel_reply', 'reel_mention', 'reel_new');
    if v_ids is null then
      return null;
    end if;
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'send_push_url' limit 1;
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'send_push_secret' limit 1;
    if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
      return null;
    end if;
    while v_from <= cardinality(v_ids) loop
      perform net.http_post(
        url := v_url,
        body := jsonb_build_object('table', 'notifications', 'ids', to_jsonb(v_ids[v_from:v_from + 499])),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
        timeout_milliseconds := 8000
      );
      v_from := v_from + 500;
    end loop;
  exception when others then
    raise warning 'Push for new notifications was skipped: %', sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists caspian_push_on_insert on public.notifications;
create trigger caspian_push_on_insert
  after insert on public.notifications
  referencing new table as caspian_added_notifications
  for each statement execute function public.caspian_dispatch_activity_push();

-- ---------------------------------------------------------------------------------------------
-- 5. Editing a Reel after posting
-- ---------------------------------------------------------------------------------------------

-- Only the owner. Hashtags follow the caption: tags written in the old caption go when they are
-- removed from it, and tags added separately when posting stay. Private accounts post for
-- followers only; an "Only me" Reel from an older version can stay that way.
create or replace function public.update_reel_details(
  p_reel_id uuid, p_caption text, p_category text, p_visibility text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_reel public.reels%rowtype;
  v_caption text;
  v_category text;
  v_visibility text;
  v_kept_tags text[];
begin
  if v_user is null then
    raise exception 'Sign in to edit this Reel.' using errcode = '42501';
  end if;
  select * into v_reel from public.reels where id = p_reel_id for update;
  if not found or v_reel.user_id <> v_user then
    raise exception 'You can only edit your own Reels.' using errcode = '42501';
  end if;

  v_caption := btrim(coalesce(p_caption, ''));
  if char_length(v_caption) > 2200 then
    raise exception 'Captions can be up to 2,200 characters.' using errcode = '22023';
  end if;
  v_category := lower(btrim(coalesce(p_category, v_reel.category)));
  if v_category not in ('travel', 'educational', 'tech', 'comedy', 'music', 'gaming', 'lifestyle') then
    raise exception 'Pick one of the Reel categories.' using errcode = '22023';
  end if;
  v_visibility := lower(btrim(coalesce(p_visibility, v_reel.visibility)));
  if v_visibility not in ('public', 'followers') and not (v_visibility = 'private' and v_reel.visibility = 'private') then
    raise exception 'A Reel can be for everyone or for followers only.' using errcode = '22023';
  end if;
  if v_visibility = 'public' and exists (
    select 1 from public.profiles p where p.id = v_user and coalesce(p.is_private, false)
  ) then
    v_visibility := 'followers';
  end if;

  v_kept_tags := array(
    select tag from unnest(coalesce(v_reel.hashtags, '{}')) as tag
    where not (tag = any(public.caspian_reel_hashtags(v_reel.caption, '{}')))
  );

  update public.reels
  set caption = v_caption,
      hashtags = public.caspian_reel_hashtags(v_caption, v_kept_tags),
      category = v_category,
      topic = initcap(v_category),
      visibility = v_visibility
  where id = p_reel_id
  returning * into v_reel;

  return jsonb_build_object(
    'id', v_reel.id,
    'caption', v_reel.caption,
    'hashtags', to_jsonb(v_reel.hashtags),
    'category', v_reel.category,
    'topic', v_reel.topic,
    'visibility', v_reel.visibility
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. @mention suggestions and trending
-- ---------------------------------------------------------------------------------------------

-- Members whose username or name starts with the text after @ (just @: people you follow or who
-- follow you). People you follow come first, then your followers. Leaves out you, anyone blocked
-- either way and anyone whose "Who can tag and mention you" doesn't include you.
create or replace function public.caspian_mention_suggestions(p_query text, p_limit integer default 6)
returns table (id uuid, username text, full_name text, avatar_url text, is_verified boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with me as (
    select auth.uid() as id
  ), wanted as (
    select lower(regexp_replace(btrim(coalesce(p_query, '')), '^@+', '')) as text
  ), people as (
    select p.*,
           exists (select 1 from public.follows f where f.follower_id = me.id and f.following_id = p.id and f.status = 'accepted') as i_follow,
           exists (select 1 from public.follows f where f.follower_id = p.id and f.following_id = me.id and f.status = 'accepted') as follows_me
    from public.profiles p, me, wanted
    where me.id is not null
      and p.id <> me.id
      and nullif(btrim(p.username), '') is not null
      and char_length(wanted.text) <= 50
      and (
        wanted.text = ''
        or left(lower(btrim(p.username)), char_length(wanted.text)) = wanted.text
        or left(lower(btrim(coalesce(p.full_name, ''))), char_length(wanted.text)) = wanted.text
      )
  )
  select people.id, btrim(people.username), people.full_name, people.avatar_url, coalesce(people.is_verified, false)
  from people, me, wanted
  where (wanted.text <> '' or people.i_follow or people.follows_me)
    and not public.caspian_users_blocked(me.id, people.id)
    and public.caspian_mention_allowed(people.id, me.id)
  order by people.i_follow desc, people.follows_me desc,
           (lower(btrim(people.username)) = wanted.text) desc,
           char_length(btrim(people.username)), lower(btrim(people.username))
  limit least(greatest(coalesce(p_limit, 6), 1), 10);
$$;

-- The hashtags and tracks used most in Reels you can see from the last p_days days (1 to 90),
-- busiest first. Runs as you, so other people's private and followers-only Reels don't count.
create or replace function public.get_reels_trending(p_days integer default 30, p_limit integer default 8)
returns jsonb
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with settings as (
    select least(greatest(coalesce(p_days, 30), 1), 90) as days,
           least(greatest(coalesce(p_limit, 8), 1), 20) as size
  ), recent as (
    select r.hashtags, r.audio_name, r.audio_artist, r.is_original_audio, r.created_at,
           coalesce(r.views_count, 0) + 3 * coalesce(r.likes_count, 0)
             + 5 * (coalesce(r.comments_count, 0) + coalesce(r.shares_count, 0)) as score
    from public.reels r, settings
    where auth.uid() is not null
      and r.created_at >= now() - make_interval(days => settings.days)
    order by r.created_at desc
    limit 2000
  ), tags as (
    select tag, count(*)::integer as reels, sum(score) as score, max(created_at) as latest
    from recent cross join lateral unnest(coalesce(recent.hashtags, '{}')) as tag
    group by tag
    order by count(*) desc, sum(score) desc, max(created_at) desc, tag
    limit (select size from settings)
  ), tracks as (
    select (array_agg(btrim(audio_name) order by created_at desc))[1] as name,
           (array_agg(nullif(btrim(coalesce(audio_artist, '')), '') order by created_at desc))[1] as artist,
           count(*)::integer as reels, sum(score) as score, max(created_at) as latest
    from recent
    where not coalesce(is_original_audio, false)
      and nullif(btrim(coalesce(audio_name, '')), '') is not null
      and lower(btrim(audio_name)) <> 'original audio'
    group by lower(btrim(audio_name)), lower(btrim(coalesce(audio_artist, '')))
    order by count(*) desc, sum(score) desc, max(created_at) desc
    limit (select size from settings)
  )
  select jsonb_build_object(
    'days', (select days from settings),
    'hashtags', coalesce((
      select jsonb_agg(jsonb_build_object('tag', tag, 'reels', reels) order by reels desc, score desc, latest desc, tag)
      from tags
    ), '[]'::jsonb),
    'audio', coalesce((
      select jsonb_agg(jsonb_build_object('name', name, 'artist', artist, 'reels', reels) order by reels desc, score desc, latest desc)
      from tracks
    ), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Cleanup and access
-- ---------------------------------------------------------------------------------------------

drop function if exists public.get_reel_vote_results(uuid[]);

revoke all on function public.caspian_users_blocked(uuid, uuid) from public, anon, authenticated;
revoke all on function public.caspian_reel_visible_to(uuid, uuid) from public, anon, authenticated;
revoke all on function public.caspian_reel_notice_pref(text) from public, anon, authenticated;
revoke all on function public.caspian_reel_notice_allowed(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.caspian_mention_allowed(uuid, uuid) from public, anon, authenticated;
revoke all on function public.caspian_activity_shared(uuid) from public, anon, authenticated;
revoke all on function public.caspian_mentioned_usernames(text) from public, anon, authenticated;
revoke all on function public.caspian_add_reel_notice(uuid, uuid, text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.caspian_notice_excerpt(text, integer) from public, anon, authenticated;
revoke all on function public.caspian_notify_reel_like() from public, anon, authenticated;
revoke all on function public.caspian_notify_reel_comment() from public, anon, authenticated;
revoke all on function public.caspian_notify_reel_post() from public, anon, authenticated;
revoke all on function public.caspian_dispatch_activity_push() from public, anon, authenticated;
revoke all on function public.caspian_push_activity_targets(uuid[]) from public, anon, authenticated;
grant execute on function public.caspian_push_activity_targets(uuid[]) to service_role;

revoke all on function public.update_reel_details(uuid, text, text, text) from public, anon;
revoke all on function public.caspian_mention_suggestions(text, integer) from public, anon;
revoke all on function public.get_reels_trending(integer, integer) from public, anon;
grant execute on function public.update_reel_details(uuid, text, text, text) to authenticated;
grant execute on function public.caspian_mention_suggestions(text, integer) to authenticated;
grant execute on function public.get_reels_trending(integer, integer) to authenticated;

notify pgrst, 'reload schema';
