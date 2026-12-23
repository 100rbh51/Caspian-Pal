-- Caspian Pal Reels, phase 1: your feed, your interests, your control.
--
-- Extends the existing Reels tables in place (no table is dropped or rewritten, no data is lost):
--   1. reels: video and cover URLs, category, duration, trim points, visibility, audio labels,
--      hashtags and share and save counts. A trigger fills the new columns for older app
--      versions, so they keep posting.
--   2. Visibility: public, followers only or private, on top of blocks, private accounts and
--      trial reels. Old catch-all policies that let any member read every reel and like, and
--      upload anywhere in their own folder, are removed.
--   3. reel_views keeps watch time and completion (caspian_record_reel_view).
--   4. New tables: user_reel_preferences, reel_feedback (not interested, hide topic, mute
--      creator) and reel_shares.
--   5. get_reels_feed(mode, category, duration, limit, offset): For you, Following and Fresh.
--   6. Reports can name a reel.
--   7. The reels storage bucket: 40 MB per file, MP4, WebM and QuickTime videos and JPEG or
--      WebP covers, uploads only inside the member's own folder.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Reels columns
-- ---------------------------------------------------------------------------

-- The feed categories, from the topics older app versions used.
create or replace function public.caspian_reel_category_for_topic(p_topic text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select case lower(btrim(coalesce(p_topic, '')))
    when 'travel' then 'travel'
    when 'mountains' then 'travel'
    when 'beach' then 'travel'
    when 'trekking' then 'travel'
    when 'road trip' then 'travel'
    when 'heritage' then 'travel'
    when 'educational' then 'educational'
    when 'tech' then 'tech'
    when 'comedy' then 'comedy'
    when 'entertainment' then 'comedy'
    when 'music' then 'music'
    when 'gaming' then 'gaming'
    else 'lifestyle'
  end;
$$;

-- Hashtags: the ones given plus the ones in the caption, lowercase, without '#', each once,
-- in the order they first appear, at most 30.
create or replace function public.caspian_reel_hashtags(p_caption text, p_tags text[])
returns text[]
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(array_agg(picked.tag order by picked.first_at), '{}'::text[])
  from (
    select all_tags.tag, min(all_tags.position) as first_at
    from (
      select lower(regexp_replace(btrim(given.tag), '^#+', '')) as tag, given.position
      from unnest(coalesce(p_tags, '{}'::text[])) with ordinality as given(tag, position)
      union all
      select lower(found.match[1]), 1000 + found.position
      from regexp_matches(coalesce(p_caption, ''), '#([[:alnum:]_]{1,50})', 'g') with ordinality as found(match, position)
    ) all_tags
    where all_tags.tag ~ '^[[:alnum:]_]{1,50}$'
    group by all_tags.tag
    order by min(all_tags.position)
    limit 30
  ) picked;
$$;

alter table public.reels
  add column if not exists video_url text,
  add column if not exists thumbnail_url text,
  add column if not exists category text,
  add column if not exists duration_sec numeric(5, 1),
  add column if not exists trim_start_sec numeric(5, 1) not null default 0,
  add column if not exists trim_end_sec numeric(5, 1),
  add column if not exists visibility text not null default 'public',
  add column if not exists audio_name text,
  add column if not exists audio_artist text,
  add column if not exists audio_url text,
  add column if not exists is_original_audio boolean not null default true,
  add column if not exists hashtags text[] not null default '{}',
  add column if not exists shares_count integer not null default 0,
  add column if not exists saves_count integer not null default 0;

-- Fill the new columns for reels posted before this update.
update public.reels
set category = public.caspian_reel_category_for_topic(topic)
where category is null;

-- Older reels saved the words 'Original audio' as their track name when they used their own sound.
update public.reels
set audio_name = left(btrim(coalesce(music_title, audio_track)), 120),
    audio_artist = coalesce(audio_artist, nullif(left(btrim(coalesce(music_artist, '')), 120), '')),
    is_original_audio = false
where audio_name is null
  and nullif(btrim(coalesce(music_title, audio_track, '')), '') is not null
  and (music_title is not null or audio_path is not null or lower(btrim(audio_track)) <> 'original audio');

-- And puts right any reel an earlier run of this file labelled that way.
update public.reels
set audio_name = null,
    is_original_audio = true
where lower(btrim(audio_name)) = 'original audio'
  and music_title is null
  and audio_path is null
  and audio_url is null;

update public.reels
set hashtags = public.caspian_reel_hashtags(caption, hashtags)
where hashtags = '{}'::text[] and caption like '%#%';

update public.reels r
set saves_count = counted.total
from (
  select reel.id, (select count(*) from public.reel_saves s where s.reel_id = reel.id)::integer as total
  from public.reels reel
) counted
where counted.id = r.id and r.saves_count is distinct from counted.total;

-- New reels get their category from the trigger below when an older app sends only a topic.
alter table public.reels alter column category drop default;
alter table public.reels alter column category set not null;

do $$
declare
  wanted record;
begin
  for wanted in
    select * from (values
      ('reels_category_valid',
       'check (category in (''travel'', ''educational'', ''tech'', ''comedy'', ''music'', ''gaming'', ''lifestyle''))'),
      ('reels_visibility_valid', 'check (visibility in (''public'', ''followers'', ''private''))'),
      ('reels_duration_valid', 'check (duration_sec is null or (duration_sec > 0 and duration_sec <= 90))'),
      ('reels_trim_valid',
       'check (trim_start_sec >= 0 and trim_start_sec <= 600 and (trim_end_sec is null or (trim_end_sec > trim_start_sec and trim_end_sec <= 600)))'),
      ('reels_hashtags_valid', 'check (cardinality(hashtags) <= 30)'),
      ('reels_audio_labels_valid',
       'check (char_length(coalesce(audio_name, '''')) <= 120 and char_length(coalesce(audio_artist, '''')) <= 120)'),
      ('reels_links_valid',
       'check (char_length(coalesce(video_url, '''')) <= 1000 and char_length(coalesce(thumbnail_url, '''')) <= 1000 and (audio_url is null or (audio_url ~* ''^https://'' and char_length(audio_url) <= 1000)))'),
      ('reels_share_save_counts_valid', 'check (shares_count >= 0 and saves_count >= 0)')
    ) as items(name, definition)
  loop
    if not exists (
      select 1 from pg_constraint
      where conrelid = 'public.reels'::regclass and conname = wanted.name
    ) then
      execute format('alter table public.reels add constraint %I %s', wanted.name, wanted.definition);
    end if;
  end loop;
end;
$$;

create index if not exists reels_category_created_idx on public.reels (category, created_at desc);
create index if not exists reels_hashtags_idx on public.reels using gin (hashtags);

-- Fills and checks the new columns on every new reel. Counts always start at zero.
create or replace function public.caspian_prepare_reel()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.category := coalesce(nullif(lower(btrim(coalesce(new.category, ''))), ''), public.caspian_reel_category_for_topic(new.topic));
  new.visibility := coalesce(nullif(lower(btrim(coalesce(new.visibility, ''))), ''), 'public');
  new.hashtags := public.caspian_reel_hashtags(new.caption, new.hashtags);
  -- 'Original audio' is the label older app versions use for the reel's own sound.
  if lower(btrim(coalesce(new.audio_name, new.audio_track, ''))) = 'original audio'
     and new.music_title is null and new.audio_path is null and new.audio_url is null then
    new.audio_name := null;
    new.audio_track := null;
  end if;
  new.audio_name := nullif(left(btrim(coalesce(new.audio_name, new.music_title, new.audio_track, '')), 120), '');
  new.audio_artist := nullif(left(btrim(coalesce(new.audio_artist, new.music_artist, '')), 120), '');
  if new.audio_name is not null or new.audio_path is not null or new.audio_url is not null then
    new.is_original_audio := false;
  end if;
  -- Home and Search show audio_track, so every reel names its sound there too.
  new.audio_track := coalesce(nullif(btrim(coalesce(new.audio_track, '')), ''), new.audio_name, 'Original audio');
  new.trim_start_sec := coalesce(new.trim_start_sec, 0);
  new.shares_count := 0;
  new.saves_count := 0;

  -- The app plays a reel from its storage paths; the URL copies must name the same files.
  if new.video_url is not null and new.video_url is distinct from
     substring(new.video_url from '^https?://[^/?#]+') || '/storage/v1/object/public/reels/' || new.video_path then
    raise exception 'The video link must point at this reel''s own video.' using errcode = '22023';
  end if;
  if new.thumbnail_url is not null and new.thumbnail_url is distinct from
     substring(new.thumbnail_url from '^https?://[^/?#]+') || '/storage/v1/object/public/reels/' || new.cover_path then
    raise exception 'The cover link must point at this reel''s own cover.' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_prepare_reel on public.reels;
create trigger caspian_prepare_reel
  before insert on public.reels
  for each row execute function public.caspian_prepare_reel();

-- ---------------------------------------------------------------------------
-- 2. Who can see a reel
-- ---------------------------------------------------------------------------

-- The owner always. Nobody else when either side blocked the other or the reel is private.
-- Followers only, or any reel of a private account: accepted followers. Trial reels are
-- shown to people who don't follow the creator yet.
create or replace function public.caspian_can_view_reel(p_owner uuid, p_visibility text, p_trial boolean)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and (
    p_owner = auth.uid()
    or (
      coalesce(p_visibility, 'public') <> 'private'
      and not public.caspian_blocked_with_me(p_owner)
      and exists (
        select 1
        from public.profiles owner_profile
        cross join lateral (
          select exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid()
              and f.following_id = p_owner
              and f.status = 'accepted'
          ) as follows_owner
        ) follow_state
        where owner_profile.id = p_owner
          and case
            when coalesce(owner_profile.is_private, false) or p_visibility = 'followers' then follow_state.follows_owner
            else not coalesce(p_trial, false) or not follow_state.follows_owner
          end
      )
    )
  );
$$;

revoke all on function public.caspian_can_view_reel(uuid, text, boolean) from public, anon;
grant execute on function public.caspian_can_view_reel(uuid, text, boolean) to authenticated;

-- Catch-all policies from an early version (not in these migrations) that ignore every rule.
drop policy if exists reels_read on public.reels;
drop policy if exists reels_create_own on public.reels;
drop policy if exists reels_delete_own on public.reels;
drop policy if exists reel_likes_read on public.reel_likes;
drop policy if exists reel_likes_create_own on public.reel_likes;
drop policy if exists reel_likes_delete_own on public.reel_likes;

drop policy if exists "Authenticated users can read reels" on public.reels;
create policy "Authenticated users can read reels"
  on public.reels for select to authenticated
  using (public.caspian_can_view_reel(user_id, visibility, trial_reel));

-- Likes, saves and views only for reels the member can see. (The reels table's own read
-- rule applies inside these checks.)
drop policy if exists "Authenticated users can read reel likes" on public.reel_likes;
create policy "Authenticated users can read reel likes"
  on public.reel_likes for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.reels r where r.id = reel_likes.reel_id));

drop policy if exists "Users can like reels as themselves" on public.reel_likes;
create policy "Users can like reels as themselves"
  on public.reel_likes for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.reels r where r.id = reel_likes.reel_id));

drop policy if exists "Users can unlike their reel likes" on public.reel_likes;
create policy "Users can unlike their reel likes"
  on public.reel_likes for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can save reels as themselves" on public.reel_saves;
create policy "Users can save reels as themselves"
  on public.reel_saves for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.reels r where r.id = reel_saves.reel_id));

-- ---------------------------------------------------------------------------
-- 3. Watch time
-- ---------------------------------------------------------------------------

alter table public.reel_views
  add column if not exists watch_duration_sec numeric(6, 1) not null default 0,
  add column if not exists completed boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.reel_views'::regclass and conname = 'reel_views_watch_valid'
  ) then
    alter table public.reel_views
      add constraint reel_views_watch_valid check (watch_duration_sec >= 0 and watch_duration_sec <= 3600);
  end if;
end;
$$;

create index if not exists reel_views_user_viewed_idx on public.reel_views (user_id, viewed_at desc);
create index if not exists reel_likes_user_created_idx on public.reel_likes (user_id, created_at desc);
create index if not exists reel_saves_user_created_idx on public.reel_saves (user_id, created_at desc);

drop policy if exists "Users can record their own reel views" on public.reel_views;
create policy "Users can record their own reel views"
  on public.reel_views for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.reels r where r.id = reel_views.reel_id));

drop policy if exists "Users can update their own reel views" on public.reel_views;
create policy "Users can update their own reel views"
  on public.reel_views for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant update (watch_duration_sec, completed, viewed_at) on public.reel_views to authenticated;

-- One row per member and reel: the first view counts towards views_count, later ones keep
-- the longest watch time and whether it was ever watched to the end.
create or replace function public.caspian_record_reel_view(p_reel_id uuid, p_watch_sec numeric default 0, p_completed boolean default false)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to watch reels.' using errcode = '42501';
  end if;
  insert into public.reel_views (reel_id, user_id, watch_duration_sec, completed, viewed_at)
  values (p_reel_id, auth.uid(), least(greatest(coalesce(p_watch_sec, 0), 0), 3600), coalesce(p_completed, false), now())
  on conflict (reel_id, user_id) do update
    set watch_duration_sec = greatest(public.reel_views.watch_duration_sec, excluded.watch_duration_sec),
        completed = public.reel_views.completed or excluded.completed,
        viewed_at = now();
end;
$$;

revoke all on function public.caspian_record_reel_view(uuid, numeric, boolean) from public, anon;
grant execute on function public.caspian_record_reel_view(uuid, numeric, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Preferences, feedback and shares
-- ---------------------------------------------------------------------------

create table if not exists public.user_reel_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  preferred_categories text[] not null default '{}',
  hidden_categories text[] not null default '{}',
  data_saver boolean not null default false,
  daily_limit_minutes integer not null default 0,
  history_reset_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint user_reel_preferences_categories_valid check (
    preferred_categories <@ array['travel', 'educational', 'tech', 'comedy', 'music', 'gaming', 'lifestyle']::text[]
    and hidden_categories <@ array['travel', 'educational', 'tech', 'comedy', 'music', 'gaming', 'lifestyle']::text[]
  ),
  constraint user_reel_preferences_limit_valid check (daily_limit_minutes between 0 and 600)
);

-- Each category once; a hidden category is no longer an interest.
create or replace function public.caspian_prepare_reel_preferences()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.hidden_categories := coalesce(array(select distinct c from unnest(new.hidden_categories) c where c is not null order by c), '{}'::text[]);
  new.preferred_categories := coalesce(array(
    select distinct c from unnest(new.preferred_categories) c
    where c is not null and not (c = any(new.hidden_categories))
    order by c
  ), '{}'::text[]);
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists caspian_prepare_reel_preferences on public.user_reel_preferences;
create trigger caspian_prepare_reel_preferences
  before insert or update on public.user_reel_preferences
  for each row execute function public.caspian_prepare_reel_preferences();

alter table public.user_reel_preferences enable row level security;

drop policy if exists "Members read their reel preferences" on public.user_reel_preferences;
create policy "Members read their reel preferences"
  on public.user_reel_preferences for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members create their reel preferences" on public.user_reel_preferences;
create policy "Members create their reel preferences"
  on public.user_reel_preferences for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Members change their reel preferences" on public.user_reel_preferences;
create policy "Members change their reel preferences"
  on public.user_reel_preferences for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Members delete their reel preferences" on public.user_reel_preferences;
create policy "Members delete their reel preferences"
  on public.user_reel_preferences for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.user_reel_preferences from anon, authenticated;
grant select, insert, update, delete on public.user_reel_preferences to authenticated;

-- "Not interested", "Hide this category" and "Mute creator". The reel's category and
-- creator are copied in, so muting outlives the reel.
create table if not exists public.reel_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reel_id uuid references public.reels(id) on delete set null,
  feedback_type text not null,
  category text,
  creator_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint reel_feedback_type_valid check (feedback_type in ('not_interested', 'hide_topic', 'mute_creator')),
  constraint reel_feedback_unique unique (user_id, reel_id, feedback_type)
);

create index if not exists reel_feedback_user_type_idx on public.reel_feedback (user_id, feedback_type);

create or replace function public.caspian_prepare_reel_feedback()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  reel_owner uuid;
  reel_category text;
begin
  select r.user_id, r.category into reel_owner, reel_category
  from public.reels r
  where r.id = new.reel_id and public.caspian_can_view_reel(r.user_id, r.visibility, r.trial_reel);
  if reel_owner is null then
    raise exception 'This reel is no longer available.' using errcode = '22023';
  end if;
  if new.feedback_type = 'mute_creator' and reel_owner = auth.uid() then
    raise exception 'You can''t mute yourself.' using errcode = '22023';
  end if;
  new.user_id := auth.uid();
  new.category := reel_category;
  new.creator_id := reel_owner;
  new.created_at := now();

  if new.feedback_type = 'hide_topic' then
    insert into public.user_reel_preferences (user_id, hidden_categories)
    values (auth.uid(), array[reel_category])
    on conflict (user_id) do update
      set hidden_categories = public.user_reel_preferences.hidden_categories || excluded.hidden_categories;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_prepare_reel_feedback on public.reel_feedback;
create trigger caspian_prepare_reel_feedback
  before insert on public.reel_feedback
  for each row execute function public.caspian_prepare_reel_feedback();

alter table public.reel_feedback enable row level security;

drop policy if exists "Members read their reel feedback" on public.reel_feedback;
create policy "Members read their reel feedback"
  on public.reel_feedback for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members give reel feedback" on public.reel_feedback;
create policy "Members give reel feedback"
  on public.reel_feedback for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Members take back reel feedback" on public.reel_feedback;
create policy "Members take back reel feedback"
  on public.reel_feedback for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.reel_feedback from anon, authenticated;
grant select, delete on public.reel_feedback to authenticated;
grant insert (reel_id, feedback_type) on public.reel_feedback to authenticated;

-- Shares to a chat, a group, a community, a copied link or the system share sheet.
-- Each member counts once per kind of share.
create table if not exists public.reel_shares (
  id uuid primary key default gen_random_uuid(),
  reel_id uuid not null references public.reels(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target text not null,
  created_at timestamptz not null default now(),
  constraint reel_shares_target_valid check (target in ('dm', 'group', 'community', 'link', 'system')),
  constraint reel_shares_unique unique (reel_id, user_id, target)
);

alter table public.reel_shares enable row level security;

drop policy if exists "Members read their reel shares" on public.reel_shares;
create policy "Members read their reel shares"
  on public.reel_shares for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members share reels they can see" on public.reel_shares;
create policy "Members share reels they can see"
  on public.reel_shares for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.reels r where r.id = reel_shares.reel_id));

revoke all on public.reel_shares from anon, authenticated;
grant select on public.reel_shares to authenticated;
grant insert (reel_id, target) on public.reel_shares to authenticated;

-- Counts for likes, comments, saves, shares and first views.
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

drop trigger if exists caspian_reel_save_count on public.reel_saves;
create trigger caspian_reel_save_count
  after insert or delete on public.reel_saves
  for each row execute function public.caspian_update_reel_count();

drop trigger if exists caspian_reel_share_count on public.reel_shares;
create trigger caspian_reel_share_count
  after insert or delete on public.reel_shares
  for each row execute function public.caspian_update_reel_count();

update public.reels r
set shares_count = counted.total
from (
  select reel.id, (select count(*) from public.reel_shares s where s.reel_id = reel.id)::integer as total
  from public.reels reel
) counted
where counted.id = r.id and r.shares_count is distinct from counted.total;

-- Reset recommendations: forget watch history, likes and saves as signals, interests and
-- "Not interested" choices. Hidden topics, muted creators, data saver and the daily limit stay.
create or replace function public.caspian_reset_reel_recommendations()
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to change your feed.' using errcode = '42501';
  end if;
  insert into public.user_reel_preferences (user_id, preferred_categories, history_reset_at)
  values (auth.uid(), '{}'::text[], now())
  on conflict (user_id) do update
    set preferred_categories = '{}'::text[], history_reset_at = now();
  delete from public.reel_feedback
  where user_id = auth.uid() and feedback_type = 'not_interested';
end;
$$;

revoke all on function public.caspian_reset_reel_recommendations() from public, anon;
grant execute on function public.caspian_reset_reel_recommendations() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The feed
-- ---------------------------------------------------------------------------

-- Accepted followers of a creator, for Fresh (which favours smaller creators). Follow rows
-- are private to the two people in them, so this counts with the owner's rights.
create or replace function public.caspian_reel_creator_followers(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer from public.follows f
  where f.following_id = p_user and f.status = 'accepted';
$$;

revoke all on function public.caspian_reel_creator_followers(uuid) from public, anon;
grant execute on function public.caspian_reel_creator_followers(uuid) to authenticated;

-- Reel cards in the order given: the reel, its creator, and whether the member liked,
-- saved or follows. Only reels the member can see come back.
-- (Dropped first so a rerun can change the columns it returns.)
drop function if exists public.get_reel_cards(uuid[]);
create function public.get_reel_cards(p_ids uuid[])
returns table (
  id uuid,
  user_id uuid,
  username text,
  full_name text,
  avatar_url text,
  is_verified boolean,
  media_type text,
  video_path text,
  media_paths text[],
  cover_path text,
  video_url text,
  thumbnail_url text,
  caption text,
  category text,
  hashtags text[],
  location text,
  duration_sec numeric,
  trim_start_sec numeric,
  trim_end_sec numeric,
  visibility text,
  audio_name text,
  audio_artist text,
  audio_path text,
  music_preview_url text,
  is_original_audio boolean,
  media_edits jsonb,
  likes_count bigint,
  comments_count bigint,
  shares_count bigint,
  saves_count bigint,
  views_count bigint,
  created_at timestamptz,
  is_liked boolean,
  is_saved boolean,
  follow_status text
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select
    r.id,
    r.user_id,
    coalesce(p.username, r.username),
    p.full_name,
    coalesce(p.avatar_url, r.avatar_url),
    coalesce(p.is_verified, false),
    r.media_type,
    r.video_path,
    r.media_paths,
    r.cover_path,
    r.video_url,
    r.thumbnail_url,
    r.caption,
    r.category,
    r.hashtags,
    r.location,
    r.duration_sec,
    r.trim_start_sec,
    r.trim_end_sec,
    r.visibility,
    r.audio_name,
    r.audio_artist,
    r.audio_path,
    r.music_preview_url,
    r.is_original_audio,
    coalesce(r.media_edits, '{}'::jsonb),
    r.likes_count::bigint,
    r.comments_count::bigint,
    r.shares_count::bigint,
    r.saves_count::bigint,
    r.views_count::bigint,
    r.created_at,
    exists (select 1 from public.reel_likes l where l.reel_id = r.id and l.user_id = auth.uid()),
    exists (select 1 from public.reel_saves s where s.reel_id = r.id and s.user_id = auth.uid()),
    case
      when r.user_id = auth.uid() then 'self'
      when exists (
        select 1 from public.follows f
        where f.follower_id = auth.uid() and f.following_id = r.user_id and f.status = 'accepted'
      ) then 'following'
      when exists (
        select 1 from public.follows f
        where f.follower_id = auth.uid() and f.following_id = r.user_id and f.status = 'pending'
      ) then 'requested'
      else 'none'
    end
  from unnest(coalesce(p_ids, '{}'::uuid[])) with ordinality as wanted(reel_id, position)
  join public.reels r on r.id = wanted.reel_id
  left join public.profiles p on p.id = r.user_id
  order by wanted.position;
$$;

revoke all on function public.get_reel_cards(uuid[]) from public, anon;
grant execute on function public.get_reel_cards(uuid[]) to authenticated;

-- The Reels feed.
--   for_you:   ranked by the member's interests, what they watched to the end, liked and saved,
--              who they follow, how well the reel does for its views, and how new it is.
--              Watched reels sink, skipped ones count against their category, and no category
--              or creator repeats much in a row (including against the last reels shown).
--   following: newest first, only from accounts the member follows.
--   fresh:     the last 14 days from other creators, rising fastest, smaller and newer
--              creators first.
-- Every mode leaves out muted creators, "Not interested" reels, hidden categories (unless
-- that category or a hashtag is picked on purpose), the reels in p_exclude (already shown), and
-- creators who turned off "Suggest my account to others", for people who don't follow them.
-- p_category: all or one category. p_duration: all, short (30 s or less) or medium (over 30 s).
-- (Dropped first so a rerun can change the columns it returns.)
drop function if exists public.get_reels_feed(text, text, text, integer, integer, uuid[], text);
create function public.get_reels_feed(
  p_mode text default 'for_you',
  p_category text default 'all',
  p_duration text default 'all',
  p_limit integer default 10,
  p_offset integer default 0,
  p_exclude uuid[] default '{}',
  p_hashtag text default null
)
returns table (
  id uuid,
  user_id uuid,
  username text,
  full_name text,
  avatar_url text,
  is_verified boolean,
  media_type text,
  video_path text,
  media_paths text[],
  cover_path text,
  video_url text,
  thumbnail_url text,
  caption text,
  category text,
  hashtags text[],
  location text,
  duration_sec numeric,
  trim_start_sec numeric,
  trim_end_sec numeric,
  visibility text,
  audio_name text,
  audio_artist text,
  audio_path text,
  music_preview_url text,
  is_original_audio boolean,
  media_edits jsonb,
  likes_count bigint,
  comments_count bigint,
  shares_count bigint,
  saves_count bigint,
  views_count bigint,
  created_at timestamptz,
  is_liked boolean,
  is_saved boolean,
  follow_status text
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with
  args as (
    select
      case when p_mode in ('for_you', 'following', 'fresh') then p_mode else 'for_you' end as mode,
      case when p_category in ('travel', 'educational', 'tech', 'comedy', 'music', 'gaming', 'lifestyle') then p_category end as category,
      case when p_duration in ('short', 'medium') then p_duration end as duration,
      nullif(lower(regexp_replace(btrim(coalesce(p_hashtag, '')), '^#+', '')), '') as hashtag
  ),
  prefs as (
    select
      coalesce((select up.preferred_categories from public.user_reel_preferences up where up.user_id = auth.uid()), '{}'::text[]) as preferred,
      coalesce((select up.hidden_categories from public.user_reel_preferences up where up.user_id = auth.uid()), '{}'::text[]) as hidden,
      coalesce((select up.history_reset_at from public.user_reel_preferences up where up.user_id = auth.uid()), '-infinity'::timestamptz) as reset_at
  ),
  followed as (
    select f.following_id as creator_id from public.follows f
    where f.follower_id = auth.uid() and f.status = 'accepted'
  ),
  muted as (
    select rf.creator_id from public.reel_feedback rf
    where rf.user_id = auth.uid() and rf.feedback_type = 'mute_creator' and rf.creator_id is not null
    union
    select m.creator_id
    from public.profiles me
    cross join lateral unnest(coalesce(me.muted_users, '{}'::uuid[])) as m(creator_id)
    where me.id = auth.uid() and m.creator_id is not null
  ),
  not_interested as (
    select rf.reel_id, rf.category, rf.creator_id from public.reel_feedback rf
    where rf.user_id = auth.uid() and rf.feedback_type = 'not_interested'
  ),
  history as (
    select v.reel_id, v.watch_duration_sec, v.completed, r.category, r.user_id as creator_id,
           greatest(coalesce(r.duration_sec, 15), 1) as length_sec
    from public.reel_views v
    join public.reels r on r.id = v.reel_id
    where v.user_id = auth.uid() and v.viewed_at > (select prefs.reset_at from prefs)
    order by v.viewed_at desc
    limit 400
  ),
  signals as (
    -- Watched to the end counts 1, part of it counts its share, a skip in under 2 s counts against.
    select h.category, h.creator_id,
           case
             when h.completed then 1.0
             when h.watch_duration_sec < 2 then -0.3
             else least(h.watch_duration_sec / h.length_sec, 1.0)
           end as weight
    from history h
    union all
    select r.category, r.user_id, 1.5
    from public.reel_likes l join public.reels r on r.id = l.reel_id
    where l.user_id = auth.uid() and l.created_at > (select prefs.reset_at from prefs)
    union all
    select r.category, r.user_id, 2.0
    from public.reel_saves s join public.reels r on r.id = s.reel_id
    where s.user_id = auth.uid() and s.created_at > (select prefs.reset_at from prefs)
  ),
  category_affinity as (
    select s.category, sum(s.weight) as total from signals s group by s.category
  ),
  creator_affinity as (
    select s.creator_id, sum(s.weight) as total from signals s group by s.creator_id
  ),
  affinity_scale as (
    select greatest(coalesce(max(ca.total), 0), 1) as top from category_affinity ca
  ),
  recent_categories as (
    -- Categories among the last six reels shown (p_exclude lists the newest first).
    select r.category, count(*) as shown
    from unnest(coalesce(p_exclude, '{}'::uuid[])) with ordinality as e(reel_id, position)
    join public.reels r on r.id = e.reel_id
    where e.position <= 6
    group by r.category
  ),
  candidates as (
    select r.id, r.user_id, r.category, r.created_at,
           r.likes_count, r.comments_count, r.shares_count, r.saves_count, r.views_count,
           greatest(extract(epoch from (now() - r.created_at)) / 3600.0, 0) as age_hours,
           h.reel_id is not null as watched,
           coalesce(h.completed, false) as watched_fully
    from public.reels r
    cross join args a
    cross join prefs pr
    left join history h on h.reel_id = r.id
    where not (r.id = any(coalesce(p_exclude, '{}'::uuid[])))
      and (a.mode <> 'following' or exists (select 1 from followed fo where fo.creator_id = r.user_id))
      and (a.mode <> 'fresh' or (r.user_id <> auth.uid() and r.created_at > now() - interval '14 days'))
      and not exists (select 1 from muted mu where mu.creator_id = r.user_id)
      and not exists (select 1 from not_interested ni where ni.reel_id = r.id)
      -- "Suggest my account to others" off: only followers get this creator's reels.
      and (
        r.user_id = auth.uid()
        or exists (select 1 from followed fo where fo.creator_id = r.user_id)
        or not exists (
          select 1 from public.profiles owner_profile
          where owner_profile.id = r.user_id
            and owner_profile.privacy_settings ->> 'account_suggestions' = 'false'
        )
      )
      and (a.category is not null or a.hashtag is not null or not (r.category = any(pr.hidden)))
      and (a.category is null or r.category = a.category)
      and (
        a.duration is null
        or (a.duration = 'short' and coalesce(r.duration_sec, 0) <= 30)
        or (a.duration = 'medium' and r.duration_sec > 30)
      )
      and (a.hashtag is null or a.hashtag = any(r.hashtags))
  ),
  creator_stats as (
    select c.user_id,
           public.caspian_reel_creator_followers(c.user_id) as followers,
           coalesce((select p.created_at from public.profiles p where p.id = c.user_id), now() - interval '1 year') as joined_at
    from (select distinct candidates.user_id from candidates) c
    where (select args.mode from args) = 'fresh'
  ),
  scored as (
    select c.id, c.user_id, c.category, c.created_at,
      case a.mode
        when 'following' then extract(epoch from c.created_at) / 100000.0
        when 'fresh' then
          4.0 * ln(1 + c.likes_count + 2 * c.comments_count + 2 * c.saves_count + 3 * c.shares_count + 0.05 * c.views_count)
              / power(c.age_hours + 2, 0.8)
          + 1.5 * exp(-c.age_hours / 48.0)
          + case when coalesce(cs.followers, 0) < 50 then 1.0 when cs.followers < 500 then 0.5 else 0 end
          + case when cs.joined_at > now() - interval '60 days' then 0.7 else 0 end
          - case when c.watched_fully then 2.5 when c.watched then 1.5 else 0 end
        else
          2.5 * (case when c.category = any(pr.preferred) then 1 else 0 end)
          + 1.6 * coalesce(ca.total, 0) / sc.top
          + 0.8 * least(greatest(coalesce(cra.total, 0), -1) / 3.0, 1)
          + 1.0 * (case when exists (select 1 from followed fo where fo.creator_id = c.user_id) then 1 else 0 end)
          + 1.4 * least((c.likes_count + 2 * c.comments_count + 3 * c.shares_count + 2 * c.saves_count)::numeric / greatest(c.views_count, 10), 1)
          + 0.25 * ln(1 + c.likes_count + c.comments_count)
          + 1.5 * exp(-c.age_hours / 72.0)
          - case when c.watched_fully then 3.0 when c.watched then 2.0 else 0 end
          - 0.7 * (case when exists (select 1 from not_interested ni where ni.category = c.category) then 1 else 0 end)
          - 0.9 * (case when exists (select 1 from not_interested ni where ni.creator_id = c.user_id) then 1 else 0 end)
          - 0.35 * coalesce(rc.shown, 0)
          - case when c.user_id = auth.uid() then 4.0 else 0 end
      end
      -- A small daily shuffle, the same all day so paging stays stable.
      + case when a.mode = 'following' then 0
             else 0.35 * ((hashtext(c.id::text || coalesce(auth.uid()::text, '') || to_char(now(), 'YYYY-MM-DD'))::bigint + 2147483648) / 4294967295.0)
        end as base_score
    from candidates c
    cross join args a
    cross join prefs pr
    cross join affinity_scale sc
    left join category_affinity ca on ca.category = c.category
    left join creator_affinity cra on cra.creator_id = c.user_id
    left join recent_categories rc on rc.category = c.category
    left join creator_stats cs on cs.user_id = c.user_id
  ),
  diversified as (
    -- The second reel of a category or creator in this list sinks a little, the third more.
    select s.id, s.created_at,
      s.base_score
        - case when (select args.mode from args) = 'following' then 0
               else 0.55 * (row_number() over (partition by s.category order by s.base_score desc) - 1)
                  + 0.9 * (row_number() over (partition by s.user_id order by s.base_score desc) - 1)
          end as final_score
    from scored s
  ),
  page as (
    select d.id, row_number() over (order by d.final_score desc, d.created_at desc, d.id) as position
    from diversified d
    order by d.final_score desc, d.created_at desc, d.id
    limit least(greatest(coalesce(p_limit, 10), 1), 30)
    offset least(greatest(coalesce(p_offset, 0), 0), 1000)
  )
  select cards.*
  from public.get_reel_cards(
    (select coalesce(array_agg(page.id order by page.position), '{}'::uuid[]) from page)
  ) as cards;
$$;

revoke all on function public.get_reels_feed(text, text, text, integer, integer, uuid[], text) from public, anon;
grant execute on function public.get_reels_feed(text, text, text, integer, integer, uuid[], text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Reporting a reel
-- ---------------------------------------------------------------------------

alter table public.user_reports
  add column if not exists reel_id uuid references public.reels(id) on delete set null;

create index if not exists user_reports_reel_idx on public.user_reports (reel_id) where reel_id is not null;

alter table public.user_reports drop constraint if exists user_reports_reason_valid;
alter table public.user_reports add constraint user_reports_reason_valid check (reason in (
  'Fake profile', 'Harassment or abuse', 'Unsafe behaviour', 'Scam or fraud',
  'Inappropriate content', 'Misleading trip', 'Spam', 'Other'
));

-- A report must point at someone or something when it is filed. (The target can later
-- become NULL if that account, trip or reel is deleted, so this is checked on insert only.)
-- A reel report also names the reel's creator for the team.
create or replace function public.caspian_prepare_user_report()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recent_count integer;
  reel_owner uuid;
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

  if new.reported_user_id is null and new.trip_id is null and new.reel_id is null then
    raise exception 'Choose a traveller, trip or reel to report.' using errcode = '22023';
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

grant insert (reporter_id, reported_user_id, trip_id, reel_id, reason, details) on public.user_reports to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Storage
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'reels',
  'reels',
  true,
  41943040,
  array['video/mp4', 'video/webm', 'video/quicktime', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Early duplicates; the first let a member upload anywhere in their own folder.
drop policy if exists reel_video_read on storage.objects;
drop policy if exists reel_video_upload_own_folder on storage.objects;
drop policy if exists reel_video_delete_own_folder on storage.objects;

drop policy if exists "Public can read reel media" on storage.objects;
create policy "Public can read reel media"
  on storage.objects for select to public
  using (bucket_id = 'reels');

drop policy if exists "Users can upload their own reel media" on storage.objects;
create policy "Users can upload their own reel media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'reels'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] in ('media', 'covers', 'audio', 'backgrounds')
  );

drop policy if exists "Users can delete their own reel media" on storage.objects;
create policy "Users can delete their own reel media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'reels'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

notify pgrst, 'reload schema';
