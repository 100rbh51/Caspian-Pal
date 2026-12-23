-- Caspian Pal Reels, phase 2: watch history, saved collections, comment replies and likes,
-- audio pages and creator analytics.
--
-- Extends the existing tables in place (nothing is dropped or rewritten, no data is lost):
--   1. Comments: one level of replies (parent_id), likes (reel_comment_likes and likes_count),
--      reply counts, and controls for the creator of a reel: hide, unhide or delete any comment
--      on their own reels. Comments from blocked accounts are not shown.
--   2. Saved collections: reel_collections, and reel_saves.collection_id ("All saved" when empty).
--   3. Watch history: members can remove reels from their history or clear it. Creators keep
--      their numbers: a removed view is not taken back, and watch time and completions are kept
--      on the reel itself (plays_count, watch_seconds_total, completions_count).
--   4. get_creator_reel_analytics(): totals and per-reel numbers for the signed-in creator.
--   5. get_reels_by_audio(name, limit, offset, artist): public reels that use the same sound.
--
-- Safe to run more than once. Run after 20261231070000_reels_phase1.sql.

-- ---------------------------------------------------------------------------
-- 1. Comments: replies, likes and creator controls
-- ---------------------------------------------------------------------------

alter table public.reel_comments
  add column if not exists parent_id uuid references public.reel_comments(id) on delete cascade,
  add column if not exists likes_count integer not null default 0,
  add column if not exists replies_count integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.reel_comments'::regclass and conname = 'reel_comments_counts_valid'
  ) then
    alter table public.reel_comments
      add constraint reel_comments_counts_valid check (likes_count >= 0 and replies_count >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.reel_comments'::regclass and conname = 'reel_comments_parent_not_self'
  ) then
    alter table public.reel_comments
      add constraint reel_comments_parent_not_self check (parent_id is distinct from id);
  end if;
end;
$$;

create index if not exists reel_comments_parent_idx
  on public.reel_comments (parent_id, created_at)
  where parent_id is not null;

-- The owner's hidden words only check new or edited text, so a like, a new reply or the
-- creator unhiding a comment never hides it again.
drop trigger if exists caspian_hide_reel_comments_with_hidden_words on public.reel_comments;
create trigger caspian_hide_reel_comments_with_hidden_words
  before insert or update of body on public.reel_comments
  for each row execute function public.caspian_hide_reel_comments_with_hidden_words();

-- Replies stay one level deep and on the same reel, and counts start at zero. It runs as the
-- member, so you can only reply to a comment you can see.
create or replace function public.caspian_prepare_reel_comment()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  parent_reel uuid;
  parent_parent uuid;
begin
  new.likes_count := 0;
  new.replies_count := 0;
  if new.parent_id is not null then
    select c.reel_id, c.parent_id into parent_reel, parent_parent
    from public.reel_comments c
    where c.id = new.parent_id;
    if parent_reel is null then
      raise exception 'That comment is no longer here.' using errcode = '23503';
    end if;
    if parent_reel <> new.reel_id then
      raise exception 'Replies must be on the same Reel.' using errcode = '22023';
    end if;
    if parent_parent is not null then
      new.parent_id := parent_parent;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_prepare_reel_comment on public.reel_comments;
create trigger caspian_prepare_reel_comment
  before insert on public.reel_comments
  for each row execute function public.caspian_prepare_reel_comment();

-- Members read their own comments, creators read every comment on their reels (hidden ones
-- too, so they can unhide them), and everyone else reads comments that are not hidden, not
-- restricted by the creator and not from someone blocked either way. The reels policy already
-- leaves out reels the member can't see.
drop policy if exists "Authenticated users can read reel comments" on public.reel_comments;
create policy "Authenticated users can read reel comments"
  on public.reel_comments for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.reels r
      where r.id = reel_comments.reel_id and r.user_id = auth.uid()
    )
    or (
      not is_hidden
      and not public.caspian_blocked_with_me(reel_comments.user_id)
      and exists (
        select 1 from public.reels r
        where r.id = reel_comments.reel_id
          and not coalesce(
            (select p.restricted_users @> array[reel_comments.user_id]
             from public.profiles p where p.id = r.user_id),
            false
          )
      )
    )
  );

drop policy if exists "Creators can remove comments on their reels" on public.reel_comments;
create policy "Creators can remove comments on their reels"
  on public.reel_comments for delete to authenticated
  using (
    exists (
      select 1 from public.reels r
      where r.id = reel_comments.reel_id and r.user_id = auth.uid()
    )
  );

-- Comments are never edited from the app; hiding goes through caspian_set_reel_comment_hidden.
revoke update on public.reel_comments from anon, authenticated;

create or replace function public.caspian_set_reel_comment_hidden(p_comment_id uuid, p_hidden boolean default true)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  reel_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to manage comments.' using errcode = '42501';
  end if;
  select r.user_id into reel_owner
  from public.reel_comments c
  join public.reels r on r.id = c.reel_id
  where c.id = p_comment_id;
  if reel_owner is null then
    raise exception 'That comment is no longer here.' using errcode = 'P0002';
  end if;
  if reel_owner <> auth.uid() then
    raise exception 'Only the creator of this Reel can hide its comments.' using errcode = '42501';
  end if;
  update public.reel_comments set is_hidden = coalesce(p_hidden, true) where id = p_comment_id;
  return coalesce(p_hidden, true);
end;
$$;

revoke all on function public.caspian_set_reel_comment_hidden(uuid, boolean) from public, anon;
grant execute on function public.caspian_set_reel_comment_hidden(uuid, boolean) to authenticated;

create table if not exists public.reel_comment_likes (
  comment_id uuid not null references public.reel_comments(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create index if not exists reel_comment_likes_user_idx on public.reel_comment_likes (user_id, created_at desc);

alter table public.reel_comment_likes enable row level security;
revoke all on public.reel_comment_likes from anon, authenticated;
grant select, delete on public.reel_comment_likes to authenticated;
grant insert (comment_id) on public.reel_comment_likes to authenticated;

-- Your own likes only: everyone sees the count on the comment.
drop policy if exists "Members read their comment likes" on public.reel_comment_likes;
create policy "Members read their comment likes"
  on public.reel_comment_likes for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members like comments they can see" on public.reel_comment_likes;
create policy "Members like comments they can see"
  on public.reel_comment_likes for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.reel_comments c
      where c.id = reel_comment_likes.comment_id and not c.is_hidden
    )
  );

drop policy if exists "Members take back their comment likes" on public.reel_comment_likes;
create policy "Members take back their comment likes"
  on public.reel_comment_likes for delete to authenticated
  using (user_id = auth.uid());

-- Like and reply counts on comments.
create or replace function public.caspian_update_reel_comment_counts()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_name = 'reel_comment_likes' then
    if tg_op = 'INSERT' then
      update public.reel_comments set likes_count = likes_count + 1 where id = new.comment_id;
      return new;
    end if;
    update public.reel_comments set likes_count = greatest(likes_count - 1, 0) where id = old.comment_id;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.parent_id is not null then
      update public.reel_comments set replies_count = replies_count + 1 where id = new.parent_id;
    end if;
    return new;
  end if;
  if old.parent_id is not null then
    update public.reel_comments set replies_count = greatest(replies_count - 1, 0) where id = old.parent_id;
  end if;
  return old;
end;
$$;

drop trigger if exists caspian_reel_comment_like_count on public.reel_comment_likes;
create trigger caspian_reel_comment_like_count
  after insert or delete on public.reel_comment_likes
  for each row execute function public.caspian_update_reel_comment_counts();

drop trigger if exists caspian_reel_comment_reply_count on public.reel_comments;
create trigger caspian_reel_comment_reply_count
  after insert or delete on public.reel_comments
  for each row execute function public.caspian_update_reel_comment_counts();

-- Counts for comments posted before this update.
update public.reel_comments c
set replies_count = counted.total
from (
  select parent.id, (select count(*) from public.reel_comments reply where reply.parent_id = parent.id)::integer as total
  from public.reel_comments parent
) counted
where counted.id = c.id and c.replies_count is distinct from counted.total;

update public.reel_comments c
set likes_count = counted.total
from (
  select comment.id, (select count(*) from public.reel_comment_likes l where l.comment_id = comment.id)::integer as total
  from public.reel_comments comment
) counted
where counted.id = c.id and c.likes_count is distinct from counted.total;

-- ---------------------------------------------------------------------------
-- 2. Saved collections
-- ---------------------------------------------------------------------------

create table if not exists public.reel_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reel_collections_name_valid check (char_length(btrim(name)) between 1 and 40)
);

create unique index if not exists reel_collections_user_name_key
  on public.reel_collections (user_id, lower(btrim(name)));

-- Tidy names, at most 50 collections each, and a collection stays with its owner.
create or replace function public.caspian_prepare_reel_collection()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  new.name := regexp_replace(btrim(coalesce(new.name, '')), '\s+', ' ', 'g');
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_at := now();
    if (select count(*) from public.reel_collections c where c.user_id = new.user_id) >= 50 then
      raise exception 'You can have up to 50 collections.' using errcode = '23514';
    end if;
  else
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_prepare_reel_collection on public.reel_collections;
create trigger caspian_prepare_reel_collection
  before insert or update on public.reel_collections
  for each row execute function public.caspian_prepare_reel_collection();

alter table public.reel_collections enable row level security;
revoke all on public.reel_collections from anon, authenticated;
grant select, delete on public.reel_collections to authenticated;
grant insert (name), update (name) on public.reel_collections to authenticated;

drop policy if exists "Members read their collections" on public.reel_collections;
create policy "Members read their collections"
  on public.reel_collections for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members create collections" on public.reel_collections;
create policy "Members create collections"
  on public.reel_collections for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Members rename their collections" on public.reel_collections;
create policy "Members rename their collections"
  on public.reel_collections for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Members delete their collections" on public.reel_collections;
create policy "Members delete their collections"
  on public.reel_collections for delete to authenticated
  using (user_id = auth.uid());

-- A saved reel sits in one collection, or in "All saved" only. Deleting a collection keeps
-- its reels saved.
alter table public.reel_saves
  add column if not exists collection_id uuid references public.reel_collections(id) on delete set null;

create index if not exists reel_saves_collection_idx
  on public.reel_saves (collection_id, created_at desc)
  where collection_id is not null;

drop policy if exists "Users can save reels as themselves" on public.reel_saves;
create policy "Users can save reels as themselves"
  on public.reel_saves for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.reels r where r.id = reel_saves.reel_id)
    and (
      collection_id is null
      or exists (
        select 1 from public.reel_collections c
        where c.id = reel_saves.collection_id and c.user_id = auth.uid()
      )
    )
  );

drop policy if exists "Users can move their saved reels" on public.reel_saves;
create policy "Users can move their saved reels"
  on public.reel_saves for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (
      collection_id is null
      or exists (
        select 1 from public.reel_collections c
        where c.id = reel_saves.collection_id and c.user_id = auth.uid()
      )
    )
  );

-- Only the collection of a saved reel can change.
revoke update on public.reel_saves from anon, authenticated;
grant update (collection_id) on public.reel_saves to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Watch history, and watch numbers that stay with the reel
-- ---------------------------------------------------------------------------

alter table public.reels
  add column if not exists plays_count bigint not null default 0,
  add column if not exists watch_seconds_total numeric(14, 1) not null default 0,
  add column if not exists completions_count bigint not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.reels'::regclass and conname = 'reels_watch_totals_valid'
  ) then
    alter table public.reels
      add constraint reels_watch_totals_valid
      check (plays_count >= 0 and watch_seconds_total >= 0 and completions_count >= 0);
  end if;
end;
$$;

-- Numbers for views recorded before this update (creators watching their own reels don't count).
update public.reels r
set plays_count = counted.plays,
    watch_seconds_total = counted.seconds,
    completions_count = counted.completions
from (
  select v.reel_id,
         count(*) as plays,
         coalesce(sum(v.watch_duration_sec), 0) as seconds,
         count(*) filter (where v.completed) as completions
  from public.reel_views v
  join public.reels watched on watched.id = v.reel_id
  where v.user_id <> watched.user_id
  group by v.reel_id
) counted
where counted.reel_id = r.id
  and r.plays_count = 0
  and r.watch_seconds_total = 0;

-- Counts on reels. A view removed from someone's watch history is not taken back, and a
-- creator watching their own reel is not counted.
create or replace function public.caspian_update_reel_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_reel_id uuid;
  count_column text;
begin
  if tg_op = 'DELETE' then
    target_reel_id := old.reel_id;
  else
    target_reel_id := new.reel_id;
  end if;
  if tg_table_name = 'reel_likes' then
    count_column := 'likes_count';
  elsif tg_table_name = 'reel_comments' then
    count_column := 'comments_count';
  elsif tg_table_name = 'reel_saves' then
    count_column := 'saves_count';
  elsif tg_table_name = 'reel_shares' then
    count_column := 'shares_count';
  else
    count_column := 'views_count';
    if tg_op = 'DELETE' then
      return old;
    end if;
    if exists (select 1 from public.reels r where r.id = new.reel_id and r.user_id = new.user_id) then
      return new;
    end if;
  end if;

  if tg_op = 'INSERT' then
    execute format('update public.reels set %I = %I + 1 where id = $1', count_column, count_column)
      using target_reel_id;
    return new;
  end if;

  execute format('update public.reels set %I = greatest(%I - 1, 0) where id = $1', count_column, count_column)
    using target_reel_id;
  return old;
end;
$$;

drop policy if exists "Users can remove reels from their watch history" on public.reel_views;
create policy "Users can remove reels from their watch history"
  on public.reel_views for delete to authenticated
  using (user_id = auth.uid());

-- Watch time is recorded only through caspian_record_reel_view, so it can't be edited by hand.
drop policy if exists "Users can update their own reel views" on public.reel_views;
revoke update on public.reel_views from anon, authenticated;

create index if not exists reel_views_user_viewed_idx on public.reel_views (user_id, viewed_at desc);

-- One watch of a reel: keeps your history (latest time, longest watch, finished or not) and
-- adds the play, its watch time and a first completion to the reel. A watch can't add more
-- time than has passed since your last one.
create or replace function public.caspian_record_reel_view(p_reel_id uuid, p_watch_sec numeric default 0, p_completed boolean default false)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  watched_reel record;
  last_seen timestamptz;
  was_completed boolean;
  watched numeric;
  finished boolean := coalesce(p_completed, false);
begin
  if me is null then
    raise exception 'Sign in to watch reels.' using errcode = '42501';
  end if;
  select r.id, r.user_id, r.visibility, r.trial_reel into watched_reel
  from public.reels r
  where r.id = p_reel_id;
  if watched_reel.id is null
     or not public.caspian_can_view_reel(watched_reel.user_id, watched_reel.visibility, watched_reel.trial_reel) then
    raise exception 'That Reel is not available.' using errcode = '42501';
  end if;

  watched := round(least(greatest(coalesce(p_watch_sec, 0), 0), 3600), 1);
  select v.viewed_at, v.completed into last_seen, was_completed
  from public.reel_views v
  where v.reel_id = p_reel_id and v.user_id = me
  for update;

  if last_seen is not null then
    watched := round(least(watched, greatest(extract(epoch from (now() - last_seen)), 0)), 1);
    update public.reel_views
    set watch_duration_sec = greatest(watch_duration_sec, watched),
        completed = completed or finished,
        viewed_at = now()
    where reel_id = p_reel_id and user_id = me;
  else
    was_completed := false;
    insert into public.reel_views (reel_id, user_id, watch_duration_sec, completed, viewed_at)
    values (p_reel_id, me, watched, finished, now());
  end if;

  if watched_reel.user_id <> me then
    update public.reels
    set plays_count = plays_count + 1,
        watch_seconds_total = watch_seconds_total + watched,
        completions_count = completions_count + case when finished and not was_completed then 1 else 0 end
    where id = p_reel_id;
  end if;
end;
$$;

revoke all on function public.caspian_record_reel_view(uuid, numeric, boolean) from public, anon;
grant execute on function public.caspian_record_reel_view(uuid, numeric, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Creator analytics
-- ---------------------------------------------------------------------------

-- Numbers for the signed-in creator's own reels only. Reach is the number of different
-- people who watched; it never says who they are.
create or replace function public.get_creator_reel_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  result jsonb;
begin
  if me is null then
    raise exception 'Sign in to see your Reel stats.' using errcode = '42501';
  end if;

  with mine as (
    select
      r.id, r.caption, r.category, r.media_type, r.video_path, r.media_paths, r.cover_path,
      r.thumbnail_url, r.duration_sec, r.visibility, r.created_at,
      r.views_count::bigint as views,
      r.plays_count::bigint as plays,
      r.likes_count::bigint as likes,
      r.comments_count::bigint as comments,
      r.shares_count::bigint as shares,
      r.saves_count::bigint as saves,
      r.watch_seconds_total as seconds,
      r.completions_count::bigint as completions
    from public.reels r
    where r.user_id = me
  ),
  totals as (
    select
      count(*) as reels,
      coalesce(sum(views), 0) as views,
      coalesce(sum(plays), 0) as plays,
      coalesce(sum(likes), 0) as likes,
      coalesce(sum(comments), 0) as comments,
      coalesce(sum(shares), 0) as shares,
      coalesce(sum(saves), 0) as saves,
      coalesce(sum(seconds), 0) as seconds,
      coalesce(sum(completions), 0) as completions
    from mine
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'reels', t.reels,
      'views', t.views,
      'plays', t.plays,
      'likes', t.likes,
      'comments', t.comments,
      'shares', t.shares,
      'saves', t.saves,
      'reach', (
        select count(distinct v.user_id)
        from public.reel_views v
        join mine m on m.id = v.reel_id
        where v.user_id <> me
      ),
      'avg_watch_sec', case when t.plays > 0 then round(t.seconds / t.plays, 1) else 0 end,
      'completion_rate', case when t.views > 0 then round(least(t.completions::numeric / t.views, 1), 4) else 0 end,
      'engagement_rate', case when t.views > 0 then round((t.likes + t.comments + t.shares + t.saves)::numeric / t.views, 4) else 0 end
    ),
    'reels', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'caption', m.caption,
        'category', m.category,
        'media_type', m.media_type,
        'video_path', m.video_path,
        'media_paths', m.media_paths,
        'cover_path', m.cover_path,
        'thumbnail_url', m.thumbnail_url,
        'duration_sec', m.duration_sec,
        'visibility', m.visibility,
        'created_at', m.created_at,
        'views', m.views,
        'plays', m.plays,
        'likes', m.likes,
        'comments', m.comments,
        'shares', m.shares,
        'saves', m.saves,
        'avg_watch_sec', case when m.plays > 0 then round(m.seconds / m.plays, 1) else 0 end,
        'completion_rate', case when m.views > 0 then round(least(m.completions::numeric / m.views, 1), 4) else 0 end,
        'engagement_rate', case when m.views > 0 then round((m.likes + m.comments + m.shares + m.saves)::numeric / m.views, 4) else 0 end
      ) order by m.created_at desc)
      from (select * from mine order by created_at desc limit 200) m
    ), '[]'::jsonb),
    'generated_at', now()
  )
  into result
  from totals t;

  return result;
end;
$$;

revoke all on function public.get_creator_reel_analytics() from public, anon;
grant execute on function public.get_creator_reel_analytics() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Audio pages
-- ---------------------------------------------------------------------------

create index if not exists reels_audio_name_idx
  on public.reels (lower(btrim(audio_name)))
  where audio_name is not null;

-- Public reels that use a named sound, most liked first, as Reel cards. Runs as the member, so
-- blocks, private accounts and trial reels still apply. The artist, when given, keeps two
-- songs with the same title apart. A reel's own original sound is not a shared track.
drop function if exists public.get_reels_by_audio(text, integer, integer, text);
create function public.get_reels_by_audio(
  p_audio_name text,
  p_limit integer default 24,
  p_offset integer default 0,
  p_audio_artist text default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  wanted text := lower(btrim(coalesce(p_audio_name, '')));
  artist text := nullif(lower(btrim(coalesce(p_audio_artist, ''))), '');
  page_ids uuid[];
  total bigint;
begin
  if auth.uid() is null then
    raise exception 'Sign in to see Reels.' using errcode = '42501';
  end if;
  if wanted = '' or wanted = 'original audio' then
    return jsonb_build_object('total', 0, 'reels', '[]'::jsonb);
  end if;

  select count(*) into total
  from public.reels r
  where r.visibility = 'public'
    and lower(btrim(r.audio_name)) = wanted
    and (artist is null or lower(btrim(coalesce(r.audio_artist, ''))) = artist);

  select coalesce(array_agg(page.id order by page.position), '{}'::uuid[]) into page_ids
  from (
    select r.id, row_number() over (order by r.likes_count desc, r.views_count desc, r.created_at desc) as position
    from public.reels r
    where r.visibility = 'public'
      and lower(btrim(r.audio_name)) = wanted
      and (artist is null or lower(btrim(coalesce(r.audio_artist, ''))) = artist)
    order by r.likes_count desc, r.views_count desc, r.created_at desc
    limit least(greatest(coalesce(p_limit, 24), 1), 60)
    offset least(greatest(coalesce(p_offset, 0), 0), 1000)
  ) page;

  return jsonb_build_object(
    'total', total,
    'reels', coalesce((
      select jsonb_agg(to_jsonb(card) order by array_position(page_ids, card.id))
      from public.get_reel_cards(page_ids) card
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_reels_by_audio(text, integer, integer, text) from public, anon;
grant execute on function public.get_reels_by_audio(text, integer, integer, text) to authenticated;

notify pgrst, 'reload schema';
