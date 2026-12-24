-- Home travel and social add-ons: quick travel polls, quote posts, post views, "Not interested",
-- and the Trips and Communities streams on Home.
--
-- 1. posts gains has_poll, quote_kind, quoted_post_id, quoted_trip_id and views_count. A post
--    still needs 1 to 10 photos, except a poll or a quote, which may be words only (with a
--    caption). What a post quotes is fixed when it is shared: only your own posts and trips, or
--    ones from public accounts, never across a block. A quote whose original is deleted stays,
--    showing that the original is gone. Anyone reading a quote sees the original only if they
--    may see it themselves (the read policies decide), so a quote never leaks a post.
-- 2. Travel polls: post_poll_options (2 to 4 per post, added once with caspian_set_post_poll)
--    and post_poll_votes (one vote per member and poll, which they can switch or take back with
--    caspian_vote_post_poll). Votes are private: members read only their own, and everyone sees
--    the counts kept on each option, live through realtime. caspian_post_polls reads several
--    polls at once.
-- 3. post_views: one row per member who saw a post on screen; posts.views_count counts the
--    people other than the author.
-- 4. post_feedback: "Not interested in this post". The post leaves that member's Home, and
--    posts, Reels and trips from the same author, place or hashtags rank a little lower.
-- 5. get_home_feed gains two modes:
--      trips        open trips that still have dates ahead, with posts linked to a trip, from
--                   people you follow and public creators who allow suggestions; ranked.
--      communities  posts, Reels and open trips from members of the travel communities you are
--                   in; newest first.
--    and new columns: has_poll, quote_kind, quoted_post_id, quoted_trip_id, trip_request_status
--    (yours for a trip: pending, accepted, rejected or member). Posts now carry views_count.
--
-- Safe to run more than once. Run after 20261231120000_home_smart_feed.sql.

-- ---------------------------------------------------------------------------------------------
-- 1. Posts: polls, quotes and views
-- ---------------------------------------------------------------------------------------------

alter table public.posts
  add column if not exists has_poll boolean not null default false,
  add column if not exists quote_kind text,
  add column if not exists quoted_post_id uuid references public.posts(id) on delete set null,
  add column if not exists quoted_trip_id uuid references public.trips(id) on delete set null,
  add column if not exists views_count integer not null default 0;

alter table public.posts drop constraint if exists posts_quote_shape_check;
alter table public.posts add constraint posts_quote_shape_check check (
  (quote_kind is null and quoted_post_id is null and quoted_trip_id is null)
  or (quote_kind = 'post' and quoted_trip_id is null and quoted_post_id is distinct from id)
  or (quote_kind = 'trip' and quoted_post_id is null)
);

alter table public.posts drop constraint if exists posts_views_count_check;
alter table public.posts add constraint posts_views_count_check check (views_count >= 0);

-- Photos stay required, except for polls and quotes that say something.
alter table public.posts drop constraint if exists posts_media_paths_check;
alter table public.posts add constraint posts_media_paths_check check (
  cardinality(media_paths) between 1 and 10
  or (
    cardinality(media_paths) = 0
    and (has_poll or quote_kind is not null)
    and char_length(btrim(coalesce(caption, ''))) > 0
  )
);

create index if not exists posts_quoted_post_idx on public.posts (quoted_post_id) where quoted_post_id is not null;
create index if not exists posts_quoted_trip_idx on public.posts (quoted_trip_id) where quoted_trip_id is not null;
create index if not exists posts_trip_recent_idx on public.posts (created_at desc) where trip_id is not null;

-- May the signed-in member quote this post? Their own, or one from a public account, never
-- across a block.
create or replace function public.caspian_can_quote_post(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.posts q
    join public.profiles o on o.id = q.user_id
    where q.id = p_post_id
      and (
        q.user_id = auth.uid()
        or (not coalesce(o.is_private, false) and not public.caspian_blocked_with_me(q.user_id))
      )
  );
$$;

-- And this trip? Their own, or an open or finished trip from a public account that keeps its
-- trips public, never across a block.
create or replace function public.caspian_can_quote_trip(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.trips t
    join public.profiles o on o.id = t.creator_id
    where t.id = p_trip_id
      and (
        t.creator_id = auth.uid()
        or (
          t.status in ('Planning', 'Companions Locked', 'Trip Completed')
          and not coalesce(o.is_private, false)
          and coalesce(o.privacy_settings ->> 'trips_private', 'false') <> 'true'
          and not public.caspian_blocked_with_me(t.creator_id)
        )
      )
  );
$$;

revoke all on function public.caspian_can_quote_post(uuid) from public, anon;
revoke all on function public.caspian_can_quote_trip(uuid) from public, anon;
grant execute on function public.caspian_can_quote_post(uuid) to authenticated;
grant execute on function public.caspian_can_quote_trip(uuid) to authenticated;

-- A new post: no edit time, no views yet, a linked trip you created or joined, and a quote you
-- may share (same rules as 20261231110000 for the trip link).
create or replace function public.caspian_prepare_post()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.edited_at := null;
    new.views_count := 0;
    if new.quote_kind is null then
      new.quoted_post_id := null;
      new.quoted_trip_id := null;
    elsif new.quote_kind = 'post' then
      if new.quoted_post_id is null or not public.caspian_can_quote_post(new.quoted_post_id) then
        raise exception 'You can quote your own posts and posts from public accounts.' using errcode = '22023';
      end if;
    elsif new.quote_kind = 'trip' then
      if new.quoted_trip_id is null or not public.caspian_can_quote_trip(new.quoted_trip_id) then
        raise exception 'You can quote your own trips and public trips.' using errcode = '22023';
      end if;
    else
      raise exception 'A post can quote a post or a trip.' using errcode = '22023';
    end if;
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

-- Editing a post without photos keeps a caption (the same function as 20261231110000, with that
-- one rule added before the update).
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
  if v_caption = '' and cardinality(v_post.media_paths) = 0 then
    raise exception 'A post without photos needs a caption.' using errcode = '22023';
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
-- 2. Travel polls
-- ---------------------------------------------------------------------------------------------

create table if not exists public.post_poll_options (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 60),
  position smallint not null check (position between 0 and 3),
  votes_count integer not null default 0 check (votes_count >= 0),
  created_at timestamptz not null default now(),
  constraint post_poll_options_position_key unique (post_id, position),
  constraint post_poll_options_post_option_key unique (post_id, id)
);

create table if not exists public.post_poll_votes (
  post_id uuid not null references public.posts(id) on delete cascade,
  option_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id),
  constraint post_poll_votes_option_fkey foreign key (post_id, option_id)
    references public.post_poll_options (post_id, id) on delete cascade
);

create index if not exists post_poll_votes_option_idx on public.post_poll_votes (option_id);

alter table public.post_poll_options enable row level security;
alter table public.post_poll_votes enable row level security;

-- Options are for whoever can see the post. They are added only through caspian_set_post_poll.
drop policy if exists "Poll options follow their post" on public.post_poll_options;
create policy "Poll options follow their post"
  on public.post_poll_options for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_poll_options.post_id));

-- A vote is private to the voter; a vote needs a poll you can see.
drop policy if exists "Members read their own poll votes" on public.post_poll_votes;
create policy "Members read their own poll votes"
  on public.post_poll_votes for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members vote on polls they can see" on public.post_poll_votes;
create policy "Members vote on polls they can see"
  on public.post_poll_votes for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.posts p where p.id = post_poll_votes.post_id and p.has_poll)
  );

drop policy if exists "Members switch their own poll votes" on public.post_poll_votes;
create policy "Members switch their own poll votes"
  on public.post_poll_votes for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.posts p where p.id = post_poll_votes.post_id and p.has_poll)
  );

drop policy if exists "Members take back their own poll votes" on public.post_poll_votes;
create policy "Members take back their own poll votes"
  on public.post_poll_votes for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.post_poll_options from anon;
revoke all on public.post_poll_votes from anon;
revoke insert, update, delete on public.post_poll_options from authenticated;
grant select on public.post_poll_options to authenticated;
grant select, insert, update, delete on public.post_poll_votes to authenticated;

-- Each option keeps its own count, so nobody needs to read other people's votes.
create or replace function public.caspian_count_poll_vote()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op in ('DELETE', 'UPDATE') then
    update public.post_poll_options
    set votes_count = greatest(votes_count - 1, 0)
    where id = old.option_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    update public.post_poll_options
    set votes_count = votes_count + 1
    where id = new.option_id;
  end if;
  return null;
end;
$$;

revoke all on function public.caspian_count_poll_vote() from public, anon, authenticated;

drop trigger if exists caspian_count_poll_vote on public.post_poll_votes;
create trigger caspian_count_poll_vote
  after insert or delete or update of option_id on public.post_poll_votes
  for each row execute function public.caspian_count_poll_vote();

-- Polls for up to 100 posts at once: options in order with their counts, the total and your vote.
create or replace function public.caspian_post_polls(p_post_ids uuid[])
returns table (post_id uuid, options jsonb, total_votes bigint, my_option uuid)
language sql
stable
set search_path = public, pg_temp
as $$
  select
    o.post_id,
    jsonb_agg(
      jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position, 'votes', o.votes_count)
      order by o.position
    ),
    sum(o.votes_count)::bigint,
    (select v.option_id from public.post_poll_votes v where v.post_id = o.post_id and v.user_id = auth.uid())
  from public.post_poll_options o
  where o.post_id = any ((coalesce(p_post_ids, '{}'::uuid[]))[1:100])
  group by o.post_id;
$$;

revoke all on function public.caspian_post_polls(uuid[]) from public, anon;
grant execute on function public.caspian_post_polls(uuid[]) to authenticated;

-- The author adds 2 to 4 options once, right after sharing the post as a poll.
create or replace function public.caspian_set_post_poll(p_post_id uuid, p_labels text[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_post public.posts%rowtype;
  v_labels text[];
begin
  if v_user is null then
    raise exception 'Sign in to add a poll.' using errcode = '42501';
  end if;
  select * into v_post from public.posts where id = p_post_id for update;
  if not found or v_post.user_id <> v_user then
    raise exception 'You can add a poll only to your own post.' using errcode = '42501';
  end if;
  if not v_post.has_poll then
    raise exception 'This post was not shared as a poll.' using errcode = '22023';
  end if;
  if exists (select 1 from public.post_poll_options o where o.post_id = p_post_id) then
    raise exception 'This post already has a poll.' using errcode = '22023';
  end if;
  select coalesce(array_agg(btrim(u.label) order by u.n), '{}'::text[])
  into v_labels
  from unnest(coalesce(p_labels, '{}'::text[])) with ordinality as u(label, n)
  where btrim(coalesce(u.label, '')) <> '';
  if cardinality(v_labels) < 2 or cardinality(v_labels) > 4 then
    raise exception 'A poll needs 2 to 4 options.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_labels) as l(label) where char_length(l.label) > 60) then
    raise exception 'Each option can be up to 60 characters.' using errcode = '22023';
  end if;
  if (select count(distinct lower(l.label)) from unnest(v_labels) as l(label)) <> cardinality(v_labels) then
    raise exception 'Each option needs to be different.' using errcode = '22023';
  end if;
  insert into public.post_poll_options (post_id, label, position)
  select p_post_id, u.label, (u.n - 1)::smallint
  from unnest(v_labels) with ordinality as u(label, n);
  return (select to_jsonb(x) from public.caspian_post_polls(array[p_post_id]) x);
end;
$$;

-- Live counts: a vote anywhere updates the option row, which reaches everyone who can see the
-- post (realtime applies the read policy above).
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'No supabase_realtime publication in this database: live poll counts skipped.';
    return;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'post_poll_options'
  ) then
    alter publication supabase_realtime add table public.post_poll_options;
  end if;
end;
$$;

revoke all on function public.caspian_set_post_poll(uuid, text[]) from public, anon;
grant execute on function public.caspian_set_post_poll(uuid, text[]) to authenticated;

-- Vote, switch your vote, or take it back (p_option_id null). Runs as the caller, so the vote
-- policies above decide; returns the poll as it stands now.
create or replace function public.caspian_vote_post_poll(p_post_id uuid, p_option_id uuid)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to vote.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.posts p where p.id = p_post_id and p.has_poll) then
    raise exception 'This poll is no longer available.' using errcode = '42501';
  end if;
  if p_option_id is null then
    delete from public.post_poll_votes v where v.post_id = p_post_id and v.user_id = auth.uid();
  else
    if not exists (
      select 1 from public.post_poll_options o where o.id = p_option_id and o.post_id = p_post_id
    ) then
      raise exception 'That option is not part of this poll.' using errcode = '22023';
    end if;
    insert into public.post_poll_votes as v (post_id, option_id, user_id)
    values (p_post_id, p_option_id, auth.uid())
    on conflict (post_id, user_id) do update
      set option_id = excluded.option_id, created_at = now()
      where v.option_id is distinct from excluded.option_id;
  end if;
  return (select to_jsonb(x) from public.caspian_post_polls(array[p_post_id]) x);
end;
$$;

revoke all on function public.caspian_vote_post_poll(uuid, uuid) from public, anon;
grant execute on function public.caspian_vote_post_poll(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Post views
-- ---------------------------------------------------------------------------------------------

create table if not exists public.post_views (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.post_views enable row level security;

drop policy if exists "Members read their own post views" on public.post_views;
create policy "Members read their own post views"
  on public.post_views for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members record posts they saw" on public.post_views;
create policy "Members record posts they saw"
  on public.post_views for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.posts p where p.id = post_views.post_id)
  );

revoke all on public.post_views from anon;
revoke update, delete on public.post_views from authenticated;
grant select, insert on public.post_views to authenticated;

create or replace function public.caspian_count_post_view()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.posts
  set views_count = views_count + 1
  where id = new.post_id and user_id <> new.user_id;
  return null;
end;
$$;

revoke all on function public.caspian_count_post_view() from public, anon, authenticated;

drop trigger if exists caspian_count_post_view on public.post_views;
create trigger caspian_count_post_view
  after insert on public.post_views
  for each row execute function public.caspian_count_post_view();

-- ---------------------------------------------------------------------------------------------
-- 4. "Not interested in this post"
-- ---------------------------------------------------------------------------------------------

create table if not exists public.post_feedback (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  reason text not null default 'not_interested' check (reason in ('not_interested')),
  created_at timestamptz not null default now(),
  primary key (user_id, post_id, reason)
);

alter table public.post_feedback enable row level security;

drop policy if exists "Members read their own post feedback" on public.post_feedback;
create policy "Members read their own post feedback"
  on public.post_feedback for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members give feedback on posts they see" on public.post_feedback;
create policy "Members give feedback on posts they see"
  on public.post_feedback for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.posts p where p.id = post_feedback.post_id)
  );

drop policy if exists "Members take back their own post feedback" on public.post_feedback;
create policy "Members take back their own post feedback"
  on public.post_feedback for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.post_feedback from anon;
revoke update on public.post_feedback from authenticated;
grant select, insert, delete on public.post_feedback to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. The Home feed, with Trips and Communities
-- ---------------------------------------------------------------------------------------------

drop function if exists public.get_home_feed(text, integer, integer, timestamptz);

create or replace function public.get_home_feed(
  p_mode text default 'for_you',
  p_limit integer default 15,
  p_offset integer default 0,
  p_as_of timestamptz default null
)
returns table (
  kind text,
  id uuid,
  user_id uuid,
  username text,
  avatar_url text,
  created_at timestamptz,
  caption text,
  location text,
  media_paths text[],
  media_type text,
  video_path text,
  cover_path text,
  topic text,
  audio_track text,
  trial_reel boolean,
  duration_sec numeric,
  music_title text,
  music_artist text,
  music_cover text,
  music_preview_url text,
  music_start_sec integer,
  music_duration integer,
  media_edits jsonb,
  trip_id uuid,
  edited_at timestamptz,
  trip_title text,
  trip_destination text,
  trip_origin text,
  trip_start date,
  trip_end date,
  trip_status text,
  trip_code text,
  trip_budget integer,
  trip_max_companions integer,
  trip_companions integer,
  likes_count bigint,
  comments_count bigint,
  reposts_count bigint,
  views_count bigint,
  is_following boolean,
  is_mutual_follow boolean,
  is_liked boolean,
  is_saved boolean,
  is_reposted boolean,
  rank_score double precision,
  rank_position integer,
  feed_as_of timestamptz,
  has_poll boolean,
  quote_kind text,
  quoted_post_id uuid,
  quoted_trip_id uuid,
  trip_request_status text
)
language sql
stable
set search_path = public, pg_temp
as $$
  with viewer as (
    select
      auth.uid() as me,
      case when p_mode in ('following', 'favorites', 'trips', 'communities') then p_mode else 'for_you' end as mode,
      least(greatest(coalesce(p_limit, 15), 1), 40) as size,
      least(greatest(coalesce(p_offset, 0), 0), 1000) as skip,
      least(coalesce(p_as_of, now()), now()) as as_of,
      coalesce((select p.muted_users from public.profiles p where p.id = auth.uid()), '{}'::uuid[])
        || coalesce((
          select array_agg(distinct fb.creator_id)
          from public.reel_feedback fb
          where fb.user_id = auth.uid() and fb.feedback_type = 'mute_creator' and fb.creator_id is not null
        ), '{}'::uuid[]) as muted,
      coalesce((
        select array_agg(f.following_id)
        from public.follows f
        where f.follower_id = auth.uid() and f.status = 'accepted'
      ), '{}'::uuid[]) as followed,
      coalesce((
        select array_agg(uf.favorite_id)
        from public.user_favorites uf
        where uf.user_id = auth.uid()
      ), '{}'::uuid[]) as favorites,
      -- People who share a travel community with you.
      coalesce((
        select array_agg(distinct other.user_id)
        from public.travel_community_members mine
        join public.travel_community_members other
          on other.community_id = mine.community_id and other.user_id <> mine.user_id
        where mine.user_id = auth.uid()
      ), '{}'::uuid[]) as co_members
    where auth.uid() is not null
  ),
  -- What you marked "Not interested" lately (posts and Reels): their authors, places and
  -- hashtags rank a little lower.
  not_for_me as (
    select p.user_id, p.location, p.caption, null::text as topic
    from public.post_feedback pf
    join public.posts p on p.id = pf.post_id
    where pf.user_id = auth.uid() and pf.reason = 'not_interested' and pf.created_at > now() - interval '90 days'
    union all
    select r.user_id, r.location, r.caption, r.topic
    from public.reel_feedback fb
    join public.reels r on r.id = fb.reel_id
    where fb.user_id = auth.uid() and fb.feedback_type = 'not_interested' and fb.created_at > now() - interval '90 days'
  ),
  dislikes as (
    select
      coalesce(array_agg(distinct n.user_id), '{}'::uuid[]) as authors,
      coalesce(
        array_agg(distinct lower(btrim(n.location))) filter (where btrim(coalesce(n.location, '')) <> ''),
        '{}'::text[]
      ) as places,
      coalesce(array_agg(distinct n.topic) filter (where n.topic is not null), '{}'::text[]) as topics,
      coalesce((
        select array_agg(distinct tag)
        from not_for_me n2
        cross join lateral unnest(public.caspian_text_hashtags(n2.caption)) as tag
      ), '{}'::text[]) as tags
    from not_for_me n
  ),
  -- Who each mode draws from (own content counts as followed in for_you and following).
  post_pool as (
    select p.*, (p.user_id = v.me or p.user_id = any (v.followed)) as followed_owner
    from viewer v
    cross join lateral (
      select p.*
      from public.posts p
      join public.profiles o on o.id = p.user_id
      where p.created_at <= v.as_of
        and case v.mode
          when 'favorites' then p.user_id = any (v.favorites)
          when 'following' then p.user_id = v.me or p.user_id = any (v.followed)
          when 'communities' then p.user_id = any (v.co_members)
          when 'trips' then p.trip_id is not null and (
            p.user_id = v.me
            or p.user_id = any (v.followed)
            or coalesce(o.privacy_settings ->> 'account_suggestions', 'true') <> 'false'
          )
          else p.user_id = v.me
            or p.user_id = any (v.followed)
            or coalesce(o.privacy_settings ->> 'account_suggestions', 'true') <> 'false'
        end
        and (p.user_id = v.me or not (p.user_id = any (v.muted)))
        and public.caspian_can_see_member_content(p.user_id)
        and not exists (
          select 1 from public.hidden_feed_items h
          where h.user_id = v.me and h.post_id = p.id
        )
        and not exists (
          select 1 from public.post_feedback pf
          where pf.user_id = v.me and pf.post_id = p.id and pf.reason = 'not_interested'
        )
      order by p.created_at desc, p.id desc
      limit case when v.mode in ('for_you', 'trips') then 600 else v.skip + v.size end
    ) p
  ),
  reel_pool as (
    select r.*, (r.user_id = v.me or r.user_id = any (v.followed)) as followed_owner
    from viewer v
    cross join lateral (
      select r.*
      from public.reels r
      join public.profiles o on o.id = r.user_id
      where v.mode <> 'trips'
        and r.created_at <= v.as_of
        and case v.mode
          when 'favorites' then r.user_id = any (v.favorites)
          when 'following' then r.user_id = v.me or r.user_id = any (v.followed)
          when 'communities' then r.user_id = any (v.co_members)
          else r.user_id = v.me
            or r.user_id = any (v.followed)
            or coalesce(o.privacy_settings ->> 'account_suggestions', 'true') <> 'false'
        end
        and (r.user_id = v.me or not (r.user_id = any (v.muted)))
        and public.caspian_can_view_reel(r.user_id, r.visibility, r.trial_reel)
        and not exists (
          select 1 from public.hidden_feed_items h
          where h.user_id = v.me and h.reel_id = r.id
        )
        and not exists (
          select 1 from public.reel_feedback fb
          where fb.user_id = v.me and fb.reel_id = r.id and fb.feedback_type = 'not_interested'
        )
      order by r.created_at desc, r.id desc
      limit case when v.mode = 'for_you' then 600 else v.skip + v.size end
    ) r
  ),
  -- Open trips that still have dates ahead: from people you follow, and in for_you and trips
  -- also from public creators who allow suggestions and keep their trips public; in communities
  -- from fellow members.
  trip_pool as (
    select t.*, (t.creator_id = any (v.followed)) as followed_owner
    from viewer v
    cross join lateral (
      select t.*
      from public.trips t
      join public.profiles o on o.id = t.creator_id
      where t.created_at <= v.as_of
        and t.creator_id <> v.me
        and t.status in ('Planning', 'Companions Locked')
        and t.end_date >= (v.as_of at time zone 'Asia/Kolkata')::date
        and not (t.creator_id = any (v.muted))
        and public.caspian_can_see_member_content(t.creator_id)
        and case v.mode
          when 'favorites' then t.creator_id = any (v.favorites)
          when 'following' then t.creator_id = any (v.followed)
          when 'communities' then t.creator_id = any (v.co_members)
          else t.creator_id = any (v.followed)
            or (
              not coalesce(o.is_private, false)
              and coalesce(o.privacy_settings ->> 'account_suggestions', 'true') <> 'false'
              and coalesce(o.privacy_settings ->> 'trips_private', 'false') <> 'true'
            )
        end
      order by t.created_at desc, t.id desc
      limit case v.mode when 'for_you' then 200 when 'trips' then 400 else v.skip + v.size end
    ) t
  ),
  repost_counts as (
    select rp.post_id, rp.reel_id, count(*) as reposts
    from public.reposts rp
    where rp.post_id in (select pp.id from post_pool pp)
       or rp.reel_id in (select rr.id from reel_pool rr)
    group by rp.post_id, rp.reel_id
  ),
  items as (
    select
      'post'::text as kind, p.id, p.user_id, p.username::text as username, p.avatar_url::text as avatar_url,
      p.created_at, p.caption::text as caption, p.location::text as location, p.media_paths::text[] as media_paths,
      null::text as media_type, null::text as video_path, null::text as cover_path, null::text as topic,
      null::text as audio_track, false as trial_reel, null::numeric as duration_sec,
      p.music_title::text as music_title, p.music_artist::text as music_artist, p.music_cover::text as music_cover,
      p.music_preview_url::text as music_preview_url, p.music_start_sec::integer as music_start_sec,
      p.music_duration::integer as music_duration, p.media_edits::jsonb as media_edits, p.trip_id, p.edited_at,
      lt.title::text as trip_title, lt.destination::text as trip_destination, null::text as trip_origin,
      null::date as trip_start, null::date as trip_end, null::text as trip_status, null::text as trip_code,
      null::integer as trip_budget, null::integer as trip_max_companions, null::integer as trip_companions,
      coalesce(p.likes_count, 0)::bigint as likes_count, coalesce(p.comments_count, 0)::bigint as comments_count,
      coalesce(rc.reposts, 0)::bigint as reposts_count, coalesce(p.views_count, 0)::bigint as views_count,
      p.followed_owner, 0::double precision as watched, 0::double precision as trip_bonus,
      coalesce(p.has_poll, false) as has_poll, p.quote_kind::text as quote_kind, p.quoted_post_id, p.quoted_trip_id,
      null::text as trip_request_status
    from post_pool p
    left join public.trips lt on lt.id = p.trip_id
    left join repost_counts rc on rc.post_id = p.id
    union all
    select
      'reel', r.id, r.user_id, r.username::text, r.avatar_url::text,
      r.created_at, r.caption::text, r.location::text, r.media_paths::text[],
      r.media_type::text, r.video_path::text, r.cover_path::text, r.topic::text,
      r.audio_track::text, coalesce(r.trial_reel, false), r.duration_sec::numeric,
      null, null, null, null, null, null, null, null, null,
      null, null, null, null, null, null, null, null, null, null,
      coalesce(r.likes_count, 0)::bigint, coalesce(r.comments_count, 0)::bigint,
      coalesce(rc.reposts, 0)::bigint, coalesce(r.views_count, 0)::bigint,
      r.followed_owner,
      coalesce((
        select case when bool_or(rv.completed) then 2.0 else 1.2 end
        from public.reel_views rv
        where rv.reel_id = r.id and rv.user_id = (select v.me from viewer v)
      ), 0)::double precision,
      0,
      false, null, null, null, null
    from reel_pool r
    left join repost_counts rc on rc.reel_id = r.id
    union all
    select
      'trip', t.id, t.creator_id, o.username::text, o.avatar_url::text,
      t.created_at, t.description::text, t.destination::text, null::text[],
      null, null, null, null, null, false, null,
      null, null, null, null, null, null, null, t.id, null,
      t.title::text, t.destination::text, t.origin_city::text, t.start_date, t.end_date, t.status::text,
      t.trip_code::text, t.budget_per_person::integer, t.max_companions::integer,
      coalesce(t.companions_count, 0)::integer,
      0, 0, 0, 0,
      t.followed_owner,
      0,
      (
        0.8 * greatest(0, least(1,
          (coalesce(t.max_companions, 0) - coalesce(t.companions_count, 0))::double precision
          / greatest(coalesce(t.max_companions, 0), 1)
        ))
        + case when t.start_date <= (now() at time zone 'Asia/Kolkata')::date + 30 then 0.4 else 0 end
      )::double precision,
      false, null, null, null,
      case
        when public.caspian_is_trip_member(t.id) then 'member'
        else (
          select tr.status::text
          from public.trip_requests tr
          where tr.trip_id = t.id and tr.requester_id = (select v.me from viewer v)
          limit 1
        )
      end
    from trip_pool t
    join public.profiles o on o.id = t.creator_id
  ),
  scored as (
    select
      i.*,
      greatest(extract(epoch from ((select v.as_of from viewer v) - i.created_at)) / 3600.0, 0)::double precision as age_h
    from items i
  ),
  base as (
    select
      s.*,
      (
        case
          when s.followed_owner then 4.0 * exp(-least(s.age_h / 30.0, 60)) + 0.5
          else 0.6 * exp(-least(s.age_h / 24.0, 60))
        end
        + 1.6 * ln(1 + s.likes_count + 2 * s.comments_count + 3 * s.reposts_count + 0.05 * s.views_count)
          * exp(-least(s.age_h / 120.0, 60))
        + 1.2 * exp(-least(s.age_h / 48.0, 60))
        - s.watched
        + s.trip_bonus
        -- A little lower when it is like something you said you are not interested in.
        - case when s.user_id <> v.me and s.user_id = any (d.authors) then 0.6 else 0 end
        - case when btrim(coalesce(s.location, '')) <> '' and lower(btrim(s.location)) = any (d.places) then 0.4 else 0 end
        - case when s.topic is not null and s.topic = any (d.topics) then 0.4 else 0 end
        - case
            when cardinality(d.tags) = 0 then 0
            when public.caspian_text_hashtags(s.caption) && d.tags then 0.3
            else 0
          end
        -- A small daily shuffle so equal items don't always sit in the same order.
        + 0.3 * ((hashtext(s.id::text || v.me::text
            || (v.as_of at time zone 'Asia/Kolkata')::date::text) & 1023) / 1023.0)
      )::double precision as score
    from scored s
    cross join viewer v
    cross join dislikes d
  ),
  spread as (
    select
      b.*,
      b.score
        - 0.7 * (row_number() over (partition by b.user_id order by b.score desc, b.created_at desc) - 1)
        - case when b.kind = 'trip' and (select v.mode from viewer v) = 'for_you'
            then 1.0 * (row_number() over (partition by (b.kind = 'trip') order by b.score desc, b.created_at desc) - 1)
            else 0 end
        as final_score
    from base b
  ),
  ordered as (
    select
      sp.*,
      row_number() over (
        order by
          case when (select v.mode from viewer v) in ('for_you', 'trips') then sp.final_score end desc nulls last,
          sp.created_at desc,
          sp.id desc
      ) as position
    from spread sp
  )
  select
    o.kind, o.id, o.user_id, o.username, o.avatar_url, o.created_at, o.caption, o.location, o.media_paths,
    o.media_type, o.video_path, o.cover_path, o.topic, o.audio_track, o.trial_reel, o.duration_sec,
    o.music_title, o.music_artist, o.music_cover, o.music_preview_url, o.music_start_sec, o.music_duration,
    o.media_edits, o.trip_id, o.edited_at,
    o.trip_title, o.trip_destination, o.trip_origin, o.trip_start, o.trip_end, o.trip_status, o.trip_code,
    o.trip_budget, o.trip_max_companions, o.trip_companions,
    o.likes_count, o.comments_count, o.reposts_count, o.views_count,
    (o.user_id = v.me or o.user_id = any (v.followed)) as is_following,
    (
      o.user_id <> v.me
      and o.user_id = any (v.followed)
      and exists (
        select 1 from public.follows back
        where back.follower_id = o.user_id and back.following_id = v.me and back.status = 'accepted'
      )
    ) as is_mutual_follow,
    case o.kind
      when 'post' then exists (select 1 from public.post_likes l where l.post_id = o.id and l.user_id = v.me)
      when 'reel' then exists (select 1 from public.reel_likes l where l.reel_id = o.id and l.user_id = v.me)
      else false
    end as is_liked,
    case o.kind
      when 'post' then exists (select 1 from public.post_saves s where s.post_id = o.id and s.user_id = v.me)
      when 'reel' then exists (select 1 from public.reel_saves s where s.reel_id = o.id and s.user_id = v.me)
      else false
    end as is_saved,
    case o.kind
      when 'post' then exists (select 1 from public.reposts rp where rp.post_id = o.id and rp.user_id = v.me)
      when 'reel' then exists (select 1 from public.reposts rp where rp.reel_id = o.id and rp.user_id = v.me)
      else false
    end as is_reposted,
    round(o.final_score::numeric, 4)::double precision as rank_score,
    o.position::integer as rank_position,
    v.as_of as feed_as_of,
    o.has_poll, o.quote_kind, o.quoted_post_id, o.quoted_trip_id, o.trip_request_status
  from ordered o
  cross join viewer v
  where o.position > v.skip
  order by o.position
  limit (select v2.size from viewer v2);
$$;

revoke all on function public.get_home_feed(text, integer, integer, timestamptz) from public, anon;
grant execute on function public.get_home_feed(text, integer, integer, timestamptz) to authenticated;

notify pgrst, 'reload schema';
