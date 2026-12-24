-- Home and feed upgrade: safer notifications, post editing, threaded post comments with likes,
-- reporting posts and comments, tagging people, linking a trip, hiding posts and muting from the
-- feed, story viewers, and phone pushes for every kind of activity.
--
-- 1. Notifications are written only by database triggers. Members can't insert them (the old
--    "notify others" policy goes) and can only mark their own as read.
-- 2. Activity triggers:
--      like          someone liked your post (taken back when they unlike it)
--      comment       someone commented on your post
--      post_reply    someone replied to your comment on a post
--      post_mention  someone mentioned you in a post's caption or in a comment
--      post_tag      someone tagged you in a post
--      comment_like  someone liked your comment on a post (taken back when they unlike it)
--      story_like    someone liked your story
--      follow        someone followed you
--    Nobody is told about their own actions, or across a block, or about someone they muted, or
--    while notifications are paused or that kind is turned off. Likes and comments respect the
--    actor's "Share likes and comments as activity"; mentions and tags respect "Who can tag and
--    mention you"; people are only told about posts they can see.
-- 3. Every new notification (posts, comments, stories, follows, trips, Reels) goes to the phone
--    through the existing send-push Edge Function; caspian_push_activity_targets picks the phones.
-- 4. Posts: the owner edits caption, location and the linked trip (update_post_details). A post
--    can link a trip its author created or joined.
-- 5. Post comments: one level of replies, likes with counts, and the post owner can hide or
--    delete any comment on their post.
-- 6. Reports can point at a post or a comment.
-- 7. Tags: only the post owner tags people, following the tagged person's "Who can tag and
--    mention you" and "Approve tags first"; tagged people can approve or remove their tag.
-- 8. Feed: hidden posts and Reels are saved per account (hidden_feed_items), and
--    caspian_set_muted mutes or unmutes an account in one step.
-- 9. Stories: their owner sees who viewed and liked them.
-- 10. Likes, saves and reposts only for posts (and Reels) you can see; reposts are only shown
--     when you can see what was reposted and nobody is blocked.
-- 11. Indexes for reposts and notifications; two duplicate indexes go.
--
-- Safe to run more than once. Run after 20261231100000_search_and_username.sql.

-- ---------------------------------------------------------------------------------------------
-- 1. Who can see a post (any member), for the triggers below
-- ---------------------------------------------------------------------------------------------

create or replace function public.caspian_post_visible_to(p_viewer uuid, p_post uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select p.user_id = p_viewer or (
      not public.caspian_users_blocked(p_viewer, p.user_id)
      and (
        not coalesce(o.is_private, false)
        or exists (
          select 1 from public.follows f
          where f.follower_id = p_viewer and f.following_id = p.user_id and f.status = 'accepted'
        )
      )
    )
    from public.posts p
    join public.profiles o on o.id = p.user_id
    where p.id = p_post and p_viewer is not null
  ), false);
$$;

revoke all on function public.caspian_post_visible_to(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Posts: linked trip, edited time and editing
-- ---------------------------------------------------------------------------------------------

alter table public.posts
  add column if not exists trip_id uuid references public.trips(id) on delete set null,
  add column if not exists edited_at timestamptz;

create index if not exists posts_trip_idx on public.posts (trip_id) where trip_id is not null;

-- A post can link a trip its author created or joined. New posts start unedited.
create or replace function public.caspian_prepare_post()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.edited_at := null;
  end if;
  if new.trip_id is not null and (tg_op = 'INSERT' or new.trip_id is distinct from old.trip_id) then
    if not exists (
      select 1 from public.trips t
      where t.id = new.trip_id
        and (
          t.creator_id = new.user_id
          or exists (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = new.user_id)
        )
    ) then
      raise exception 'You can link trips you created or joined.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.caspian_prepare_post() from public, anon, authenticated;

drop trigger if exists caspian_prepare_post on public.posts;
create trigger caspian_prepare_post
  before insert or update of trip_id on public.posts
  for each row execute function public.caspian_prepare_post();

-- Posts change only through update_post_details.
revoke update on public.posts from anon, authenticated;

create or replace function public.update_post_details(
  p_post_id uuid, p_caption text, p_location text, p_trip_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_post public.posts%rowtype;
  v_caption text;
  v_location text;
begin
  if v_user is null then
    raise exception 'Sign in to edit this post.' using errcode = '42501';
  end if;
  select * into v_post from public.posts where id = p_post_id for update;
  if not found or v_post.user_id <> v_user then
    raise exception 'You can only edit your own posts.' using errcode = '42501';
  end if;
  v_caption := btrim(coalesce(p_caption, ''));
  if char_length(v_caption) > 2200 then
    raise exception 'Captions can be up to 2,200 characters.' using errcode = '22023';
  end if;
  v_location := nullif(btrim(coalesce(p_location, '')), '');
  if char_length(coalesce(v_location, '')) > 120 then
    raise exception 'Locations can be up to 120 characters.' using errcode = '22023';
  end if;

  if v_caption is distinct from v_post.caption
    or v_location is distinct from v_post.location
    or p_trip_id is distinct from v_post.trip_id then
    update public.posts
    set caption = v_caption,
        location = v_location,
        trip_id = p_trip_id,
        edited_at = now()
    where id = p_post_id
    returning * into v_post;
  end if;

  return jsonb_build_object(
    'id', v_post.id,
    'caption', v_post.caption,
    'location', v_post.location,
    'trip_id', v_post.trip_id,
    'edited_at', v_post.edited_at
  );
end;
$$;

revoke all on function public.update_post_details(uuid, text, text, uuid) from public, anon;
grant execute on function public.update_post_details(uuid, text, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Likes, saves and reposts only for what you can see
-- ---------------------------------------------------------------------------------------------

-- A database built only from these files (not the live one) can still have the first reposts
-- table, for posts only; bring it to the live shape.
alter table public.reposts
  add column if not exists reel_id uuid references public.reels(id) on delete cascade;
alter table public.reposts alter column post_id drop not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.reposts'::regclass and conname = 'reposts_exactly_one_target'
  ) then
    alter table public.reposts
      add constraint reposts_exactly_one_target check ((post_id is null) <> (reel_id is null));
  end if;
end;
$$;

-- The subqueries run with the member's own rights, so the posts and reels policies decide.
drop policy if exists "Users can like posts as themselves" on public.post_likes;
drop policy if exists "Users can like posts they can see" on public.post_likes;
create policy "Users can like posts they can see"
  on public.post_likes for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.posts p where p.id = post_likes.post_id)
  );

drop policy if exists "Users can save posts as themselves" on public.post_saves;
drop policy if exists "Users can save posts they can see" on public.post_saves;
create policy "Users can save posts they can see"
  on public.post_saves for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.posts p where p.id = post_saves.post_id)
  );

drop policy if exists "Users can create their own reposts" on public.reposts;
create policy "Users can create their own reposts"
  on public.reposts for insert to authenticated
  with check (
    user_id = auth.uid()
    and ((post_id is null) <> (reel_id is null))
    and (post_id is null or exists (select 1 from public.posts p where p.id = reposts.post_id))
    and (reel_id is null or exists (select 1 from public.reels r where r.id = reposts.reel_id))
  );

drop policy if exists "Authenticated users can read reposts" on public.reposts;
drop policy if exists "Authenticated users can view reposts" on public.reposts;
create policy "Authenticated users can view reposts"
  on public.reposts for select to authenticated
  using (
    user_id = auth.uid()
    or (
      not public.caspian_blocked_with_me(reposts.user_id)
      and (post_id is null or exists (select 1 from public.posts p where p.id = reposts.post_id))
      and (reel_id is null or exists (select 1 from public.reels r where r.id = reposts.reel_id))
    )
  );

create index if not exists reposts_post_created_idx
  on public.reposts (post_id, created_at desc) where post_id is not null;
create index if not exists reposts_reel_idx
  on public.reposts (reel_id) where reel_id is not null;

-- ---------------------------------------------------------------------------------------------
-- 4. Post comments: replies, likes and the post owner's controls
-- ---------------------------------------------------------------------------------------------

alter table public.post_comments
  add column if not exists parent_id uuid references public.post_comments(id) on delete cascade,
  add column if not exists likes_count integer not null default 0,
  add column if not exists replies_count integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.post_comments'::regclass and conname = 'post_comments_counts_valid'
  ) then
    alter table public.post_comments
      add constraint post_comments_counts_valid check (likes_count >= 0 and replies_count >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.post_comments'::regclass and conname = 'post_comments_parent_not_self'
  ) then
    alter table public.post_comments
      add constraint post_comments_parent_not_self check (parent_id is distinct from id);
  end if;
end;
$$;

create index if not exists post_comments_parent_idx
  on public.post_comments (parent_id, created_at)
  where parent_id is not null;

-- The owner's hidden words only check new or edited text, so unhiding a comment sticks.
drop trigger if exists caspian_hide_comments_with_hidden_words on public.post_comments;
create trigger caspian_hide_comments_with_hidden_words
  before insert or update of body on public.post_comments
  for each row execute function public.caspian_hide_comments_with_hidden_words();

-- Replies stay one level deep and on the same post, and counts start at zero. It runs as the
-- member, so you can only reply to a comment you can see.
create or replace function public.caspian_prepare_post_comment()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  parent_post uuid;
  parent_parent uuid;
begin
  new.likes_count := 0;
  new.replies_count := 0;
  if new.parent_id is not null then
    select c.post_id, c.parent_id into parent_post, parent_parent
    from public.post_comments c
    where c.id = new.parent_id;
    if parent_post is null then
      raise exception 'That comment is no longer here.' using errcode = '23503';
    end if;
    if parent_post <> new.post_id then
      raise exception 'Replies must be on the same post.' using errcode = '22023';
    end if;
    if parent_parent is not null then
      new.parent_id := parent_parent;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_prepare_post_comment on public.post_comments;
create trigger caspian_prepare_post_comment
  before insert on public.post_comments
  for each row execute function public.caspian_prepare_post_comment();

-- Members read their own comments, post owners read every comment on their posts (hidden ones
-- too, so they can show them again), and everyone else reads comments that are not hidden, not
-- restricted by the owner and not from someone blocked either way. The posts policy already
-- leaves out posts the member can't see.
drop policy if exists "Authenticated users can read post comments" on public.post_comments;
create policy "Authenticated users can read post comments"
  on public.post_comments for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.posts p
      where p.id = post_comments.post_id and p.user_id = auth.uid()
    )
    or (
      not is_hidden
      and not public.caspian_blocked_with_me(post_comments.user_id)
      and exists (
        select 1 from public.posts p
        where p.id = post_comments.post_id
          and not coalesce(
            (select o.restricted_users @> array[post_comments.user_id]
             from public.profiles o where o.id = p.user_id),
            false
          )
      )
    )
  );

drop policy if exists "Post owners can remove comments on their posts" on public.post_comments;
create policy "Post owners can remove comments on their posts"
  on public.post_comments for delete to authenticated
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_comments.post_id and p.user_id = auth.uid()
    )
  );

-- Comments are never edited from the app; hiding goes through caspian_set_post_comment_hidden.
revoke update on public.post_comments from anon, authenticated;

create or replace function public.caspian_set_post_comment_hidden(p_comment_id uuid, p_hidden boolean default true)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  post_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to manage comments.' using errcode = '42501';
  end if;
  select p.user_id into post_owner
  from public.post_comments c
  join public.posts p on p.id = c.post_id
  where c.id = p_comment_id;
  if post_owner is null then
    raise exception 'That comment is no longer here.' using errcode = 'P0002';
  end if;
  if post_owner <> auth.uid() then
    raise exception 'Only the owner of this post can hide its comments.' using errcode = '42501';
  end if;
  update public.post_comments set is_hidden = coalesce(p_hidden, true) where id = p_comment_id;
  return coalesce(p_hidden, true);
end;
$$;

revoke all on function public.caspian_set_post_comment_hidden(uuid, boolean) from public, anon;
grant execute on function public.caspian_set_post_comment_hidden(uuid, boolean) to authenticated;

create table if not exists public.post_comment_likes (
  comment_id uuid not null references public.post_comments(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create index if not exists post_comment_likes_user_idx on public.post_comment_likes (user_id, created_at desc);

alter table public.post_comment_likes enable row level security;
revoke all on public.post_comment_likes from anon, authenticated;
grant select, delete on public.post_comment_likes to authenticated;
grant insert (comment_id) on public.post_comment_likes to authenticated;

-- Your own likes only: everyone sees the count on the comment.
drop policy if exists "Members read their post comment likes" on public.post_comment_likes;
create policy "Members read their post comment likes"
  on public.post_comment_likes for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members like post comments they can see" on public.post_comment_likes;
create policy "Members like post comments they can see"
  on public.post_comment_likes for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.post_comments c
      where c.id = post_comment_likes.comment_id and not c.is_hidden
    )
  );

drop policy if exists "Members take back their post comment likes" on public.post_comment_likes;
create policy "Members take back their post comment likes"
  on public.post_comment_likes for delete to authenticated
  using (user_id = auth.uid());

-- Like and reply counts on post comments.
create or replace function public.caspian_update_post_comment_counts()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_name = 'post_comment_likes' then
    if tg_op = 'INSERT' then
      update public.post_comments set likes_count = likes_count + 1 where id = new.comment_id;
      return new;
    end if;
    update public.post_comments set likes_count = greatest(likes_count - 1, 0) where id = old.comment_id;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.parent_id is not null then
      update public.post_comments set replies_count = replies_count + 1 where id = new.parent_id;
    end if;
    return new;
  end if;
  if old.parent_id is not null then
    update public.post_comments set replies_count = greatest(replies_count - 1, 0) where id = old.parent_id;
  end if;
  return old;
end;
$$;

revoke all on function public.caspian_update_post_comment_counts() from public, anon, authenticated;

drop trigger if exists caspian_post_comment_like_count on public.post_comment_likes;
create trigger caspian_post_comment_like_count
  after insert or delete on public.post_comment_likes
  for each row execute function public.caspian_update_post_comment_counts();

drop trigger if exists caspian_post_comment_reply_count on public.post_comments;
create trigger caspian_post_comment_reply_count
  after insert or delete on public.post_comments
  for each row execute function public.caspian_update_post_comment_counts();

-- ---------------------------------------------------------------------------------------------
-- 5. Reporting a post or a comment
-- ---------------------------------------------------------------------------------------------

alter table public.user_reports
  add column if not exists post_id uuid references public.posts(id) on delete set null,
  add column if not exists comment_id uuid references public.post_comments(id) on delete set null;

create index if not exists user_reports_post_idx on public.user_reports (post_id) where post_id is not null;
create index if not exists user_reports_comment_idx on public.user_reports (comment_id) where comment_id is not null;

-- A report must point at someone or something when it is filed. (The target can later become
-- NULL if it is deleted, so this is checked on insert only.) A Reel, post or comment report also
-- names its author for the team.
create or replace function public.caspian_prepare_user_report()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recent_count integer;
  reel_owner uuid;
  post_owner uuid;
  comment_row record;
begin
  new.details := btrim(coalesce(new.details, ''));
  new.status := 'open';
  new.created_at := now();
  new.reviewed_at := null;

  if new.reel_id is not null then
    select r.user_id into reel_owner
    from public.reels r
    where r.id = new.reel_id and public.caspian_can_view_reel(r.user_id, r.visibility, r.trial_reel);
    if reel_owner is null then
      raise exception 'This reel is no longer available.' using errcode = '22023';
    end if;
    if reel_owner = new.reporter_id then
      raise exception 'You can''t report your own reel.' using errcode = '22023';
    end if;
    new.reported_user_id := reel_owner;
  end if;

  if new.comment_id is not null then
    select c.id, c.user_id, c.post_id, c.is_hidden into comment_row
    from public.post_comments c
    where c.id = new.comment_id;
    if comment_row.id is null or not public.caspian_post_visible_to(new.reporter_id, comment_row.post_id) then
      raise exception 'This comment is no longer available.' using errcode = '22023';
    end if;
    if comment_row.user_id = new.reporter_id then
      raise exception 'You can''t report your own comment.' using errcode = '22023';
    end if;
    new.post_id := comment_row.post_id;
    new.reported_user_id := comment_row.user_id;
  elsif new.post_id is not null then
    select p.user_id into post_owner
    from public.posts p
    where p.id = new.post_id and public.caspian_post_visible_to(new.reporter_id, p.id);
    if post_owner is null then
      raise exception 'This post is no longer available.' using errcode = '22023';
    end if;
    if post_owner = new.reporter_id then
      raise exception 'You can''t report your own post.' using errcode = '22023';
    end if;
    new.reported_user_id := post_owner;
  end if;

  if new.reported_user_id is null and new.trip_id is null and new.reel_id is null
    and new.post_id is null and new.comment_id is null then
    raise exception 'Choose a traveller, trip, Reel, post or comment to report.' using errcode = '22023';
  end if;

  select count(*) into recent_count
  from public.user_reports
  where reporter_id = new.reporter_id and created_at > now() - interval '24 hours';
  if recent_count >= 20 then
    raise exception 'You have sent a lot of reports today. Contact us if something urgent is happening.' using errcode = '22023';
  end if;

  return new;
end;
$$;

grant insert (reporter_id, reported_user_id, trip_id, reel_id, post_id, comment_id, reason, details)
  on public.user_reports to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 6. Tagging people in a post
-- ---------------------------------------------------------------------------------------------

-- The tag is made by the signed-in member. It waits for approval when the tagged person turned
-- on "Approve tags first". At most 20 people per post.
create or replace function public.caspian_prepare_post_tag()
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
    when exists (
      select 1 from public.profiles t
      where t.id = new.tagged_user_id
        and coalesce(t.privacy_settings ->> 'manual_tag_approval', 'false') = 'true'
    ) then 'pending'
    else 'accepted'
  end;
  if (select count(*) from public.post_tags pt where pt.post_id = new.post_id) >= 20 then
    raise exception 'You can tag up to 20 people in a post.' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function public.caspian_prepare_post_tag() from public, anon, authenticated;

drop trigger if exists caspian_prepare_post_tag on public.post_tags;
create trigger caspian_prepare_post_tag
  before insert on public.post_tags
  for each row execute function public.caspian_prepare_post_tag();

-- The tag policy's check for the signed-in member tagging p_person: their "Who can tag and
-- mention you" allows it and they can see the post.
create or replace function public.caspian_post_tag_target_ok(p_post uuid, p_person uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and public.caspian_mention_allowed(p_person, auth.uid())
    and public.caspian_post_visible_to(p_person, p_post);
$$;

revoke all on function public.caspian_post_tag_target_ok(uuid, uuid) from public, anon;
grant execute on function public.caspian_post_tag_target_ok(uuid, uuid) to authenticated;

-- Only the post's owner tags, only people whose "Who can tag and mention you" allows it, never
-- across a block, and only people who can see the post.
drop policy if exists "Users can create post tags" on public.post_tags;
create policy "Users can create post tags"
  on public.post_tags for insert to authenticated
  with check (
    created_by = auth.uid()
    and tagged_user_id <> auth.uid()
    and exists (select 1 from public.posts p where p.id = post_tags.post_id and p.user_id = auth.uid())
    and not public.caspian_blocked_with_me(tagged_user_id)
    and public.caspian_post_tag_target_ok(post_id, tagged_user_id)
  );

-- Tags show with their post; a tag waiting for approval only to the post's owner and the tagged
-- person.
drop policy if exists "Authenticated users can read post tags" on public.post_tags;
create policy "Authenticated users can read post tags"
  on public.post_tags for select to authenticated
  using (
    exists (select 1 from public.posts p where p.id = post_tags.post_id)
    and (status = 'accepted' or tagged_user_id = auth.uid() or created_by = auth.uid())
  );

-- The tagged person approves a waiting tag.
drop policy if exists "Tagged people approve their tags" on public.post_tags;
create policy "Tagged people approve their tags"
  on public.post_tags for update to authenticated
  using (tagged_user_id = auth.uid())
  with check (tagged_user_id = auth.uid() and status = 'accepted');

revoke update on public.post_tags from anon, authenticated;
grant update (status) on public.post_tags to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 7. Hidden posts and Reels, and muting from the feed
-- ---------------------------------------------------------------------------------------------

create table if not exists public.hidden_feed_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  reel_id uuid references public.reels(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint hidden_feed_items_one_target check ((post_id is null) <> (reel_id is null))
);

create unique index if not exists hidden_feed_items_post_idx
  on public.hidden_feed_items (user_id, post_id) where post_id is not null;
create unique index if not exists hidden_feed_items_reel_idx
  on public.hidden_feed_items (user_id, reel_id) where reel_id is not null;
create index if not exists hidden_feed_items_user_created_idx
  on public.hidden_feed_items (user_id, created_at desc);

alter table public.hidden_feed_items enable row level security;
revoke all on public.hidden_feed_items from anon, authenticated;
grant select, delete on public.hidden_feed_items to authenticated;
grant insert (post_id, reel_id) on public.hidden_feed_items to authenticated;

drop policy if exists "Members read what they hid" on public.hidden_feed_items;
create policy "Members read what they hid"
  on public.hidden_feed_items for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members hide posts and Reels" on public.hidden_feed_items;
create policy "Members hide posts and Reels"
  on public.hidden_feed_items for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Members unhide posts and Reels" on public.hidden_feed_items;
create policy "Members unhide posts and Reels"
  on public.hidden_feed_items for delete to authenticated
  using (user_id = auth.uid());

-- Mutes or unmutes an account for the signed-in member, in one step (no lost updates).
create or replace function public.caspian_set_muted(p_target uuid, p_muted boolean default true)
returns uuid[]
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_muted uuid[];
begin
  if v_user is null then
    raise exception 'Sign in to mute accounts.' using errcode = '42501';
  end if;
  if p_target is null or p_target = v_user then
    raise exception 'Choose someone else to mute.' using errcode = '22023';
  end if;
  update public.profiles p
  set muted_users = case
    when coalesce(p_muted, true) then array(select distinct x from unnest(coalesce(p.muted_users, '{}') || p_target) as x)
    else array_remove(coalesce(p.muted_users, '{}'), p_target)
  end
  where p.id = v_user
  returning p.muted_users into v_muted;
  return coalesce(v_muted, '{}');
end;
$$;

revoke all on function public.caspian_set_muted(uuid, boolean) from public, anon;
grant execute on function public.caspian_set_muted(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 8. Story viewers for the story's owner
-- ---------------------------------------------------------------------------------------------

drop policy if exists "Story owners see who viewed" on public.story_views;
create policy "Story owners see who viewed"
  on public.story_views for select to authenticated
  using (exists (select 1 from public.stories s where s.id = story_views.story_id and s.user_id = auth.uid()));

drop policy if exists "Story owners see who liked" on public.story_reactions;
create policy "Story owners see who liked"
  on public.story_reactions for select to authenticated
  using (exists (select 1 from public.stories s where s.id = story_reactions.story_id and s.user_id = auth.uid()));

create index if not exists story_views_story_viewed_idx on public.story_views (story_id, viewed_at desc);

-- ---------------------------------------------------------------------------------------------
-- 9. Notifications: only the database writes them
-- ---------------------------------------------------------------------------------------------

do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'notifications' and cmd = 'INSERT'
  loop
    execute format('drop policy if exists %I on public.notifications', pol.policyname);
  end loop;
end;
$$;

-- Belt and braces: even with a grant, no member insert passes this.
create policy "Notifications come only from the database"
  on public.notifications as restrictive for insert to anon, authenticated
  with check (false);

revoke insert on public.notifications from anon, authenticated;
revoke update on public.notifications from anon, authenticated;
grant update (is_read) on public.notifications to authenticated;

alter table public.notifications
  add column if not exists post_comment_id uuid references public.post_comments(id) on delete cascade;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications drop constraint if exists notifications_target_present;

alter table public.notifications
  add constraint notifications_type_check
    check (type in (
      'like', 'comment', 'follow', 'story_like', 'trip_request', 'trip_request_accepted', 'trip_request_declined',
      'reel_like', 'reel_comment', 'reel_reply', 'reel_mention', 'reel_new',
      'post_reply', 'post_mention', 'post_tag', 'comment_like'
    )),
  add constraint notifications_target_present
    check (
      (type in ('like', 'comment', 'post_mention', 'post_tag') and post_id is not null)
      or (type in ('post_reply', 'comment_like') and post_id is not null and post_comment_id is not null)
      or (type = 'follow' and actor_id is not null)
      or (type = 'story_like' and story_id is not null)
      or (type in ('trip_request', 'trip_request_accepted', 'trip_request_declined') and trip_id is not null)
      or (type in ('reel_like', 'reel_new', 'reel_mention') and reel_id is not null)
      or (type in ('reel_comment', 'reel_reply') and reel_id is not null and reel_comment_id is not null)
    );

-- One like notice per person and post (older repeats go first).
delete from public.notifications n
using public.notifications newer
where n.type = 'like' and newer.type = 'like'
  and n.post_id = newer.post_id and n.actor_id = newer.actor_id
  and (newer.created_at, newer.id) > (n.created_at, n.id);

create index if not exists notifications_post_idx
  on public.notifications (post_id) where post_id is not null;
create index if not exists notifications_story_idx
  on public.notifications (story_id) where story_id is not null;
create index if not exists notifications_post_comment_idx
  on public.notifications (post_comment_id) where post_comment_id is not null;
create unique index if not exists notifications_post_like_once_idx
  on public.notifications (post_id, actor_id) where type = 'like';
create unique index if not exists notifications_comment_like_once_idx
  on public.notifications (post_comment_id, actor_id) where type = 'comment_like';
create unique index if not exists notifications_post_comment_once_idx
  on public.notifications (post_comment_id, recipient_id)
  where post_comment_id is not null and type in ('comment', 'post_reply', 'post_mention');
create unique index if not exists notifications_post_once_idx
  on public.notifications (post_id, recipient_id, type)
  where type in ('post_mention', 'post_tag') and post_comment_id is null;

-- The notification setting for each kind (Settings → Notifications).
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
    when 'follow' then 'new_followers'
    when 'reel_new' then 'new_reels'
    when 'trip_request' then 'trip_requests'
    when 'trip_request_accepted' then 'trip_requests'
    when 'trip_request_declined' then 'trip_requests'
  end;
$$;

-- Writes one post, comment or tag notification, named after the actor's profile (never their
-- email). Repeats are skipped.
create or replace function public.caspian_add_post_notice(
  p_recipient uuid, p_actor uuid, p_type text, p_post uuid, p_comment uuid, p_text text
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
    recipient_id, actor_id, actor_username, actor_avatar, type, post_id, post_comment_id, "text"
  ) values (
    p_recipient, p_actor, coalesce(v_name, 'member_' || left(replace(p_actor::text, '-', ''), 12)), v_avatar,
    p_type, p_post, p_comment, left(p_text, 300)
  )
  on conflict do nothing;
end;
$$;

revoke all on function public.caspian_add_post_notice(uuid, uuid, text, uuid, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 10. Activity triggers
-- ---------------------------------------------------------------------------------------------

drop trigger if exists caspian_post_like_notification on public.post_likes;
drop trigger if exists caspian_post_comment_notification on public.post_comments;
drop function if exists public.caspian_notify_post_activity();

-- A like tells the post's owner; an unlike takes that notice back. A problem here never blocks
-- the like.
create or replace function public.caspian_notify_post_like()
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
      where n.type = 'like' and n.post_id = old.post_id and n.actor_id = old.user_id;
      return old;
    end if;
    select p.user_id into v_owner from public.posts p where p.id = new.post_id;
    if v_owner is not null
      and public.caspian_activity_shared(new.user_id)
      and public.caspian_reel_notice_allowed(v_owner, new.user_id, 'likes') then
      perform public.caspian_add_post_notice(v_owner, new.user_id, 'like', new.post_id, null, 'liked your post');
    end if;
  exception when others then
    raise warning 'Post like notification was skipped: %', sqlerrm;
  end;
  return coalesce(new, old);
end;
$$;

revoke all on function public.caspian_notify_post_like() from public, anon, authenticated;

drop trigger if exists caspian_notify_post_like on public.post_likes;
create trigger caspian_notify_post_like
  after insert or delete on public.post_likes
  for each row execute function public.caspian_notify_post_like();

-- A comment tells the author of the comment it replies to, the post's owner, and the people it
-- mentions: each person once, in that order. Hidden comments and comments from people the owner
-- restricted tell no one.
create or replace function public.caspian_notify_post_comment()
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
    select p.user_id into v_owner from public.posts p where p.id = new.post_id;
    if v_owner is null then
      return new;
    end if;
    if exists (
      select 1 from public.profiles o
      where o.id = v_owner and coalesce(o.restricted_users, '{}') @> array[new.user_id]
    ) then
      return new;
    end if;
    v_body := coalesce(public.caspian_notice_excerpt(new.body, 200), '');

    if new.parent_id is not null then
      select c.user_id into v_parent_author from public.post_comments c where c.id = new.parent_id;
      if v_parent_author is not null and v_parent_author <> new.user_id then
        if public.caspian_reel_notice_allowed(v_parent_author, new.user_id, 'comments')
          and public.caspian_post_visible_to(v_parent_author, new.post_id) then
          perform public.caspian_add_post_notice(v_parent_author, new.user_id, 'post_reply', new.post_id, new.id,
            'replied to your comment: ' || v_body);
        end if;
        -- A reply starts with @their name; that mention is the reply itself.
        v_told := v_told || v_parent_author;
      end if;
    end if;

    if v_owner <> new.user_id and not (v_owner = any(v_told)) then
      if public.caspian_reel_notice_allowed(v_owner, new.user_id, 'comments') then
        perform public.caspian_add_post_notice(v_owner, new.user_id, 'comment', new.post_id, new.id,
          'commented on your post: ' || v_body);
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
        and public.caspian_post_visible_to(v_target, new.post_id) then
        perform public.caspian_add_post_notice(v_target, new.user_id, 'post_mention', new.post_id, new.id,
          'mentioned you in a comment: ' || v_body);
        v_told := v_told || v_target;
      end if;
    end loop;
  exception when others then
    raise warning 'Post comment notification was skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.caspian_notify_post_comment() from public, anon, authenticated;

drop trigger if exists caspian_notify_post_comment on public.post_comments;
create trigger caspian_notify_post_comment
  after insert on public.post_comments
  for each row execute function public.caspian_notify_post_comment();

-- A like on a comment tells its author; taking the like back takes the notice back.
create or replace function public.caspian_notify_post_comment_like()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_comment record;
begin
  begin
    if tg_op = 'DELETE' then
      delete from public.notifications n
      where n.type = 'comment_like' and n.post_comment_id = old.comment_id and n.actor_id = old.user_id;
      return old;
    end if;
    select c.user_id, c.post_id, c.body into v_comment from public.post_comments c where c.id = new.comment_id;
    if v_comment.user_id is not null
      and public.caspian_activity_shared(new.user_id)
      and public.caspian_reel_notice_allowed(v_comment.user_id, new.user_id, 'likes')
      and public.caspian_post_visible_to(v_comment.user_id, v_comment.post_id) then
      perform public.caspian_add_post_notice(v_comment.user_id, new.user_id, 'comment_like', v_comment.post_id, new.comment_id,
        'liked your comment: ' || coalesce(public.caspian_notice_excerpt(v_comment.body, 200), ''));
    end if;
  exception when others then
    raise warning 'Comment like notification was skipped: %', sqlerrm;
  end;
  return coalesce(new, old);
end;
$$;

revoke all on function public.caspian_notify_post_comment_like() from public, anon, authenticated;

drop trigger if exists caspian_notify_post_comment_like on public.post_comment_likes;
create trigger caspian_notify_post_comment_like
  after insert or delete on public.post_comment_likes
  for each row execute function public.caspian_notify_post_comment_like();

-- People mentioned in a post's caption, when it is posted or when an edit adds them.
create or replace function public.caspian_notify_post_mentions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_target uuid;
  v_before text[] := '{}';
begin
  begin
    if tg_op = 'UPDATE' then
      if new.caption is not distinct from old.caption then
        return new;
      end if;
      v_before := public.caspian_mentioned_usernames(old.caption);
    end if;
    for v_target in
      select p.id from public.profiles p
      where lower(btrim(p.username)) = any(public.caspian_mentioned_usernames(new.caption))
        and not (lower(btrim(p.username)) = any(v_before))
    loop
      if v_target <> new.user_id
        and public.caspian_reel_notice_allowed(v_target, new.user_id, 'mentions')
        and public.caspian_mention_allowed(v_target, new.user_id)
        and public.caspian_post_visible_to(v_target, new.id) then
        perform public.caspian_add_post_notice(v_target, new.user_id, 'post_mention', new.id, null, 'mentioned you in a post');
      end if;
    end loop;
  exception when others then
    raise warning 'Post mention notification was skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.caspian_notify_post_mentions() from public, anon, authenticated;

drop trigger if exists caspian_notify_post_mentions on public.posts;
create trigger caspian_notify_post_mentions
  after insert or update of caption on public.posts
  for each row execute function public.caspian_notify_post_mentions();

-- A tag tells the tagged person (asking them to approve it when they review tags first).
create or replace function public.caspian_notify_post_tag()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    if public.caspian_reel_notice_allowed(new.tagged_user_id, new.created_by, 'mentions') then
      perform public.caspian_add_post_notice(new.tagged_user_id, new.created_by, 'post_tag', new.post_id, null,
        case when new.status = 'pending'
          then 'tagged you in a post. Approve it to show it on your profile.'
          else 'tagged you in a post' end);
    end if;
  exception when others then
    raise warning 'Post tag notification was skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.caspian_notify_post_tag() from public, anon, authenticated;

drop trigger if exists caspian_notify_post_tag on public.post_tags;
create trigger caspian_notify_post_tag
  after insert on public.post_tags
  for each row execute function public.caspian_notify_post_tag();

-- Removing a tag takes its notice back.
create or replace function public.caspian_forget_post_tag()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.notifications n
  where n.type = 'post_tag' and n.post_id = old.post_id and n.recipient_id = old.tagged_user_id;
  return old;
end;
$$;

revoke all on function public.caspian_forget_post_tag() from public, anon, authenticated;

drop trigger if exists caspian_forget_post_tag on public.post_tags;
create trigger caspian_forget_post_tag
  after delete on public.post_tags
  for each row execute function public.caspian_forget_post_tag();

-- A story like: now also respects mutes and blocks kept in blocked_users.
create or replace function public.caspian_notify_story_like()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  heart constant text := U&'\2764\FE0F';
  story_owner_id uuid;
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
  if story_owner_id is null or story_owner_id = new.user_id
    or not public.caspian_activity_shared(new.user_id)
    or not public.caspian_reel_notice_allowed(story_owner_id, new.user_id, 'likes') then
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

-- A new follower: now also respects mutes and blocks kept in blocked_users.
create or replace function public.caspian_notify_new_follower()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_username text;
  actor_avatar text;
begin
  if coalesce(new.status, 'accepted') <> 'accepted' or new.follower_id = new.following_id then
    return new;
  end if;
  if not public.caspian_activity_shared(new.follower_id)
    or not public.caspian_reel_notice_allowed(new.following_id, new.follower_id, 'new_followers') then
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

-- ---------------------------------------------------------------------------------------------
-- 11. Phone pushes for every kind of activity
-- ---------------------------------------------------------------------------------------------

-- The phones to tell about new notifications, with what to show and what a tap opens. Skips
-- notices already read or older than 10 minutes, and applies the same rules as the app: pause,
-- each kind's setting, mutes and blocks, and the "only verified" and "only people you follow"
-- filters (not for trips, which always come through, or new Reels, which come from people you
-- follow).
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
           when n.type = 'post_tag' then 'New tag'
           when n.type = 'follow' then 'New follower'
           when n.type = 'reel_new' then 'New Reel'
           when n.type = 'trip_request' then 'Trip join request'
           when n.type = 'trip_request_accepted' then 'Trip request accepted'
           when n.type = 'trip_request_declined' then 'Trip request declined'
           else 'Caspian'
         end,
         left(
           case when n.type like 'trip\_%' then n."text" else '@' || n.actor_username || ' ' || n."text" end,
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

revoke all on function public.caspian_push_activity_targets(uuid[]) from public, anon, authenticated;
grant execute on function public.caspian_push_activity_targets(uuid[]) to service_role;

-- Queues one call to send-push per statement (in batches of 500 ids) for every new notification.
-- Does nothing until the Vault secrets exist and never blocks the insert.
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
    where not added.is_read;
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

revoke all on function public.caspian_dispatch_activity_push() from public, anon, authenticated;

drop trigger if exists caspian_push_on_insert on public.notifications;
create trigger caspian_push_on_insert
  after insert on public.notifications
  referencing new table as caspian_added_notifications
  for each statement execute function public.caspian_dispatch_activity_push();

-- ---------------------------------------------------------------------------------------------
-- 12. Duplicate indexes
-- ---------------------------------------------------------------------------------------------

-- Each repeats its table's primary key. Only dropped when no constraint owns it.
do $$
declare
  v_index text;
begin
  foreach v_index in array array['archived_posts_pair_unique_idx', 'saved_posts_id_unique_idx'] loop
    if to_regclass('public.' || v_index) is not null
      and not exists (select 1 from pg_constraint c where c.conindid = to_regclass('public.' || v_index)) then
      execute format('drop index if exists public.%I', v_index);
    end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
