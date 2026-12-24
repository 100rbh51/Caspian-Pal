-- Smart Home feed: one ranked stream of posts, Reels and trips, and stricter post privacy.
--
-- 1. caspian_can_see_member_content: may the signed-in member see what p_owner shares? Never
--    across a block (either way, profile lists and blocked_users), and a private account only
--    for its accepted followers. Your own content is always yours to see.
-- 2. Posts: the read policy now also honours private accounts (it used to check blocks only),
--    so a private account's posts reach only its followers everywhere: Home, Search, profiles,
--    comments and tags (their policies look through posts). A person can only be tagged in a
--    post they can see, so tags keep working.
-- 3. get_home_feed(p_mode, p_limit, p_offset, p_as_of): the Home feed in one call.
--      for_you    recent posts and Reels from people you follow and your own come first, then
--                 what is doing well (likes, comments, reposts and views, fading with age),
--                 blended with fresh travel content and open trips from public creators who
--                 allow suggestions. One creator never fills a page, and trips are spread out.
--      following  newest first: people you follow plus your own posts and Reels, and open
--                 trips from people you follow.
--      favorites  newest first: only the people on your favorites list.
--    Every mode leaves out blocked people (either way), private accounts you don't follow,
--    muted people (profile mutes and "Mute creator" on Reels), Reels marked "Not interested",
--    posts and Reels you hid, and Reels you are not allowed to see (followers-only, trial).
--    Runs as the caller, so the read policies on posts, Reels and trips apply too.
--    p_as_of pins the feed to a moment so paging never shows a post twice or skips one when
--    new posts arrive; each row says which moment it used (feed_as_of).
--
-- Safe to run more than once. Run after 20261231110000_home_pro_upgrade.sql.

-- ---------------------------------------------------------------------------------------------
-- 1. Who can see a member's posts
-- ---------------------------------------------------------------------------------------------

create or replace function public.caspian_can_see_member_content(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and p_owner is not null
    and (
      p_owner = auth.uid()
      or (
        not public.caspian_blocked_with_me(p_owner)
        and exists (
          select 1
          from public.profiles o
          where o.id = p_owner
            and (
              not coalesce(o.is_private, false)
              or exists (
                select 1 from public.follows f
                where f.follower_id = auth.uid()
                  and f.following_id = p_owner
                  and f.status = 'accepted'
              )
            )
        )
      )
    );
$$;

revoke all on function public.caspian_can_see_member_content(uuid) from public, anon;
grant execute on function public.caspian_can_see_member_content(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Posts: private accounts are for their followers
-- ---------------------------------------------------------------------------------------------

drop policy if exists "Authenticated users can read posts" on public.posts;
create policy "Authenticated users can read posts"
  on public.posts for select to authenticated
  using (public.caspian_can_see_member_content(user_id));

-- ---------------------------------------------------------------------------------------------
-- 3. The Home feed
-- ---------------------------------------------------------------------------------------------

drop function if exists public.get_home_feed(text, integer, integer);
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
  feed_as_of timestamptz
)
language sql
stable
set search_path = public, pg_temp
as $$
  with viewer as (
    select
      auth.uid() as me,
      case when p_mode in ('following', 'favorites') then p_mode else 'for_you' end as mode,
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
      ), '{}'::uuid[]) as favorites
    where auth.uid() is not null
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
      order by p.created_at desc, p.id desc
      limit case when v.mode = 'for_you' then 600 else v.skip + v.size end
    ) p
  ),
  reel_pool as (
    select r.*, (r.user_id = v.me or r.user_id = any (v.followed)) as followed_owner
    from viewer v
    cross join lateral (
      select r.*
      from public.reels r
      join public.profiles o on o.id = r.user_id
      where r.created_at <= v.as_of
        and case v.mode
          when 'favorites' then r.user_id = any (v.favorites)
          when 'following' then r.user_id = v.me or r.user_id = any (v.followed)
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
  -- Open trips that still have dates ahead: from people you follow, and in for_you also from
  -- public creators who allow suggestions and keep their trips public.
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
          else t.creator_id = any (v.followed)
            or (
              not coalesce(o.is_private, false)
              and coalesce(o.privacy_settings ->> 'account_suggestions', 'true') <> 'false'
              and coalesce(o.privacy_settings ->> 'trips_private', 'false') <> 'true'
            )
        end
      order by t.created_at desc, t.id desc
      limit case when v.mode = 'for_you' then 200 else v.skip + v.size end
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
      coalesce(rc.reposts, 0)::bigint as reposts_count, 0::bigint as views_count,
      p.followed_owner, 0::double precision as watched, 0::double precision as trip_bonus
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
      0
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
      )::double precision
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
        -- A small daily shuffle so equal items don't always sit in the same order.
        + 0.3 * ((hashtext(s.id::text || (select v.me::text from viewer v)
            || ((select v.as_of from viewer v) at time zone 'Asia/Kolkata')::date::text) & 1023) / 1023.0)
      )::double precision as score
    from scored s
  ),
  spread as (
    select
      b.*,
      b.score
        - 0.7 * (row_number() over (partition by b.user_id order by b.score desc, b.created_at desc) - 1)
        - case when b.kind = 'trip'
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
          case when (select v.mode from viewer v) = 'for_you' then sp.final_score end desc nulls last,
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
    v.as_of as feed_as_of
  from ordered o
  cross join viewer v
  where o.position > v.skip
  order by o.position
  limit (select v2.size from viewer v2);
$$;

revoke all on function public.get_home_feed(text, integer, integer, timestamptz) from public, anon;
grant execute on function public.get_home_feed(text, integer, integer, timestamptz) to authenticated;

notify pgrst, 'reload schema';
