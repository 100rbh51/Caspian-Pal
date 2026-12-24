-- Reel categories for a travel app: Travel, Mountains, Beach, Trekking, Solo Trip, Road Trip,
-- Food & Cafes, Nature & Wildlife, City & Culture, Photography and Lifestyle. The same keys are used by
-- the Reel composer and Edit Reel, the Reels feed filter and Customize feed, and the Search grid, so a
-- Reel posted as Mountains shows under Mountains everywhere.
--
-- The older categories (educational, tech, comedy, music, gaming) stay valid, so existing Reels and
-- older app versions keep working; the app no longer offers them for new Reels.
--
--   1. reels.category and Reels preferences accept the new keys.
--   2. caspian_reel_category_for_topic maps a topic to the new keys (for older app versions that send
--      only a topic), and caspian_reel_category_topic gives a key its readable topic.
--   3. get_reels_feed filters by any of the keys (only its category line changes).
--   4. update_reel_details takes any valid key and sets the readable topic.
--   5. caspian_explore_chip: every category has a Search chip that covers Reels in that category and
--      posts or Reels whose words, place or hashtags match it. Older chip names still work.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Allowed values
-- ---------------------------------------------------------------------------

alter table public.reels drop constraint if exists reels_category_valid;
alter table public.reels add constraint reels_category_valid check (category in (
  'travel', 'mountains', 'beach', 'trekking', 'solo_trip', 'road_trip', 'food_cafes', 'nature_wildlife', 'city_culture', 'photography', 'lifestyle', 'educational', 'tech', 'comedy', 'music', 'gaming'
));

alter table public.user_reel_preferences drop constraint if exists user_reel_preferences_categories_valid;
alter table public.user_reel_preferences add constraint user_reel_preferences_categories_valid check (
  preferred_categories <@ array['travel', 'mountains', 'beach', 'trekking', 'solo_trip', 'road_trip', 'food_cafes', 'nature_wildlife', 'city_culture', 'photography', 'lifestyle', 'educational', 'tech', 'comedy', 'music', 'gaming']::text[]
  and hidden_categories <@ array['travel', 'mountains', 'beach', 'trekking', 'solo_trip', 'road_trip', 'food_cafes', 'nature_wildlife', 'city_culture', 'photography', 'lifestyle', 'educational', 'tech', 'comedy', 'music', 'gaming']::text[]
);

-- ---------------------------------------------------------------------------
-- 2. Topics and categories
-- ---------------------------------------------------------------------------

create or replace function public.caspian_reel_category_for_topic(p_topic text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select case lower(btrim(coalesce(p_topic, '')))
    when 'travel' then 'travel'
    when 'mountains' then 'mountains'
    when 'beach' then 'beach'
    when 'trekking' then 'trekking'
    when 'solo trip' then 'solo_trip'
    when 'solo travel' then 'solo_trip'
    when 'road trip' then 'road_trip'
    when 'road trips' then 'road_trip'
    when 'food & cafes' then 'food_cafes'
    when 'food' then 'food_cafes'
    when 'nature & wildlife' then 'nature_wildlife'
    when 'nature' then 'nature_wildlife'
    when 'wildlife' then 'nature_wildlife'
    when 'city & culture' then 'city_culture'
    when 'heritage' then 'city_culture'
    when 'culture' then 'city_culture'
    when 'photography' then 'photography'
    when 'educational' then 'educational'
    when 'tech' then 'tech'
    when 'comedy' then 'comedy'
    when 'entertainment' then 'comedy'
    when 'music' then 'music'
    when 'gaming' then 'gaming'
    else 'lifestyle'
  end;
$$;

create or replace function public.caspian_reel_category_topic(p_category text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select case lower(btrim(coalesce(p_category, '')))
    when 'solo_trip' then 'Solo Trip'
    when 'road_trip' then 'Road Trip'
    when 'food_cafes' then 'Food & Cafes'
    when 'nature_wildlife' then 'Nature & Wildlife'
    when 'city_culture' then 'City & Culture'
    else initcap(lower(btrim(coalesce(p_category, ''))))
  end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Reels feed (the definition from 20261231070000_reels_phase1.sql; only the category line differs)
-- ---------------------------------------------------------------------------

create or replace function public.get_reels_feed(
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
      case when p_category in ('travel', 'mountains', 'beach', 'trekking', 'solo_trip', 'road_trip', 'food_cafes', 'nature_wildlife', 'city_culture', 'photography', 'lifestyle', 'educational', 'tech', 'comedy', 'music', 'gaming') then p_category end as category,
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
-- 4. Edit Reel (the definition from 20261231090000_reels_phase3.sql with the new categories and topic)
-- ---------------------------------------------------------------------------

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
  -- Older app versions still offer the older categories, so every valid key is accepted.
  if v_category not in ('travel', 'mountains', 'beach', 'trekking', 'solo_trip', 'road_trip', 'food_cafes', 'nature_wildlife', 'city_culture', 'photography', 'lifestyle', 'educational', 'tech', 'comedy', 'music', 'gaming') then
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
      topic = public.caspian_reel_category_topic(v_category),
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

revoke all on function public.update_reel_details(uuid, text, text, text) from public, anon;
grant execute on function public.update_reel_details(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Search chips
-- ---------------------------------------------------------------------------

-- What a Search chip covers: Reels in its categories, words (whole words, plural and -ing forms too,
-- and hashtags that start with one), and for Travel anything with a place on it. The key is the chip's
-- label in lowercase, which is also the topic a Reel in that category gets. Unknown chips are For You.
create or replace function public.caspian_explore_chip(p_chip text)
returns table (key text, categories text[], terms text[], any_place boolean, pattern text)
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  with picked as (
    select coalesce(c.key, 'for you') as key, coalesce(c.categories, '{}'::text[]) as categories,
           coalesce(c.terms, '{}'::text[]) as terms, coalesce(c.any_place, false) as any_place
    from (select lower(btrim(coalesce(p_chip, ''))) as wanted) w
    left join (values
      ('travel', array['travel', 'mountains', 'beach', 'trekking', 'solo_trip', 'road_trip'],
        array['travel', 'travelling', 'traveling', 'traveller', 'traveler', 'trip', 'vacation', 'holiday',
        'journey', 'destination', 'wanderlust', 'explore', 'exploring', 'tour', 'getaway', 'backpacking'], true),
      ('mountains', array['mountains'], array['mountain', 'hill', 'himalaya', 'himalayan', 'manali', 'shimla', 'spiti',
        'ladakh', 'leh', 'snow', 'peak', 'valley', 'kasol', 'mussoorie', 'darjeeling', 'sikkim', 'kashmir', 'gulmarg', 'auli'], false),
      ('beach', array['beach'], array['beach', 'goa', 'sea', 'ocean', 'coast', 'island', 'gokarna', 'varkala', 'andaman',
        'pondicherry', 'puducherry', 'surf', 'shore'], false),
      ('trekking', array['trekking'], array['trek', 'trekking', 'trekker', 'hike', 'hiking', 'hiker', 'trail', 'summit',
        'kedarkantha', 'triund', 'hampta', 'basecamp'], false),
      ('solo trip', array['solo_trip'], array['solo', 'solotravel', 'solotrip', 'solo trip', 'solo traveller', 'alone'], false),
      ('road trip', array['road_trip'], array['road trip', 'roadtrip', 'drive', 'driving', 'highway', 'bike trip', 'biking',
        'motorcycle', 'ride', 'riding'], false),
      ('food & cafes', array['food_cafes'], array['food', 'foodie', 'street food', 'cafe', 'coffee', 'chai', 'thali',
        'restaurant', 'cuisine', 'recipe', 'biryani', 'momo', 'dosa', 'chaat', 'dhaba', 'brunch', 'dessert', 'bakery'], false),
      ('nature & wildlife', array['nature_wildlife'], array['nature', 'wildlife', 'forest', 'jungle', 'waterfall', 'lake',
        'river', 'safari', 'tiger', 'elephant', 'bird', 'birding', 'national park', 'sanctuary', 'meadow', 'flower'], false),
      ('city & culture', array['city_culture'], array['city', 'cities', 'culture', 'cultural', 'heritage', 'festival',
        'tradition', 'traditional', 'fort', 'palace', 'museum', 'monument', 'temple', 'market', 'bazaar', 'architecture',
        'old city', 'folk'], false),
      ('photography', array['photography'], array['photo', 'photography', 'photographer', 'shot', 'camera', 'lens',
        'sunset', 'sunrise', 'golden hour', 'portrait', 'landscape', 'drone'], false),
      ('lifestyle', array['lifestyle'], array['lifestyle', 'vlog', 'routine', 'outfit', 'fashion', 'fitness', 'workout',
        'yoga', 'wellness'], false),
      -- The Food & Culture chip of older app versions: both categories and the words it always had.
      ('food & culture', array['food_cafes', 'city_culture'], array['food', 'foodie', 'street food', 'cafe', 'thali',
        'restaurant', 'cuisine', 'recipe', 'culture', 'cultural', 'heritage', 'festival', 'tradition', 'traditional', 'fort',
        'palace', 'museum', 'monument', 'temple', 'market', 'bazaar', 'folk', 'chai', 'biryani', 'momo', 'dosa', 'chaat',
        'dhaba'], false),
      ('educational', array['educational'], array['learn', 'learning', 'lesson', 'tutorial', 'guide', 'tips', 'explained',
        'history', 'facts', 'how to', 'education', 'educational', 'study'], false),
      ('tech', array['tech'], array['tech', 'technology', 'gadget', 'phone', 'camera', 'drone', 'laptop', 'app', 'coding',
        'software', 'setup', 'gear'], false)
    ) as c(key, categories, terms, any_place)
      on c.key = case w.wanted
        when 'road trips' then 'road trip'
        when 'solo' then 'solo trip'
        when 'solo travel' then 'solo trip'
        when 'food' then 'food & cafes'
        when 'food and cafes' then 'food & cafes'
        when 'food and culture' then 'food & culture'
        when 'nature' then 'nature & wildlife'
        when 'wildlife' then 'nature & wildlife'
        when 'nature and wildlife' then 'nature & wildlife'
        when 'city' then 'city & culture'
        when 'culture' then 'city & culture'
        when 'city and culture' then 'city & culture'
        when 'photos' then 'photography'
        else w.wanted
      end
  )
  select key, categories, terms, any_place,
         case when cardinality(terms) = 0 then null
              else '(^|[^[:alnum:]_])(' || array_to_string(terms, '|') || ')(s|es|ing)?($|[^[:alnum:]_])' end
  from picked;
$$;
